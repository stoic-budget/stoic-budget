#!/usr/bin/env python3
"""
Lightweight PDF extractor powered by pdfplumber.
Returns:
{
  "text": "<full document text>",
  "rows": [ { "page": 1, "y": 123.4, "text": "line text", "items": [...] }, ... ],
  "tables": [
    {
      "page": 1,
      "strategy": "lines" | "text",  # how pdfplumber found the table
      "data": [["col1", "col2"], ...],
      "structured": [ { "page": 1, "y": 120.5, "columns": [...], "cells": [{ "text": "...", "x": 10.2 }, ...] } ]
    }
  ]
}
"""

import collections
import io
import json
import mmap
import re
import pathlib
import sys
from types import SimpleNamespace
from typing import List, Dict, Any

try:
    import pdfplumber  # type: ignore
    from pdfminer.layout import LTChar, LTContainer, LTCurve  # type: ignore
    from pdfminer.pdfdocument import (  # type: ignore
        PDFEncryptionError,
        PDFPasswordIncorrect,
        PDFXRef,
        PDFXRefStream,
    )
    from pdfminer.pdfparser import PDFParser  # type: ignore
    from pdfminer.psexceptions import PSException  # type: ignore
    from pdfminer.utils import nunpack  # type: ignore
except Exception as exc:  # pragma: no cover - surfaced to caller
    sys.stderr.write(f"pdfplumber is required: {exc}\n")
    sys.exit(1)

# The file does not open without its password: no reading, OCR included, can get anything from it.
EXIT_PASSWORD_REQUIRED = 10
# The file is cut short or is not a PDF: no reading can get the whole statement from it.
EXIT_DAMAGED = 11
# The file is whole, but neither pdfminer nor PDFium can open it: a PDF viewer may, and can
# print it to a new PDF that reads.
EXIT_UNREADABLE = 12

# An object a later part of the file starts with ("12 0 obj"), on a line with no % before it: one
# in a comment ("% 1 0 obj", or on the %%EOF line itself) is not one. A whole PDF has none after
# its last %%EOF; what may follow it (a newline, an HTML page a server added, NULs) is no PDF. A
# download cut inside a later part (an update added to the file, the rest of a linearized file)
# ends with that part's objects after an earlier part's %%EOF. The digit lookbehind and the
# possessive quantifiers keep the search linear: a run of digits or spaces is consumed once.
OBJECT = re.compile(rb"(?<=[\r\n])[^%\r\n]*?(?<![0-9])[0-9]++\s++[0-9]++\s++obj\b")
# A file whose last part is whole but for its final %%EOF ends with that part's `startxref`, and
# the offset there leads to a cross-reference table or stream; one cut inside the offset does not.
ENDS_WITH_STARTXREF = re.compile(rb"startxref\s++([0-9]++)\s*+\Z")
TABLE = re.compile(rb"\s*+(?:xref\b|[0-9]++\s++[0-9]++\s++obj\b)")
STARTXREF = re.compile(rb"startxref\s++([0-9]++)")
# Where a cross-reference section starts: the `xref` of a table, alone on its line, or the /XRef
# of a stream. An `xref` anywhere in a line would read that line once for each one in it.
SECTION = re.compile(rb"(?<=[\r\n])xref[ \t]*+(?=[\r\n])|/XRef\b")
# How many sections from the end are tried for one that lists an object: a whole file needs two or
# three, and each may be read to the end of the file.
SECTIONS_TRIED = 8
HEADER = re.compile(rb"(?<![0-9])[0-9]++\s++[0-9]++\s++obj\b")
# How far before its /XRef a cross-reference stream's "N G obj" is looked for.
DICT_BYTES = 4096
# What stands between a linearization dictionary and the first page's table that follows it.
FIRST_PAGE_TABLE = re.compile(rb"\s*+endobj\s*+")
# The first bytes of a linearized ("Fast Web View") PDF, where its dictionary is.
HEAD_BYTES = 1024


class PdfDamaged(Exception):
    """The file is cut short or is not a PDF: there is no whole document to read."""


class PdfUnreadable(Exception):
    """The file is whole, but neither pdfminer nor PDFium can open it."""


def caused_by(error: BaseException, kind: type) -> bool:
    """
    pdfplumber wraps pdfminer's error in its own, as its argument or its cause:
    look through the wrapping. Not through the context: pdfminer rebuilds a
    broken cross-reference table inside an `except` for its own syntax error,
    so whatever fails during that rebuild (memory, recursion, a bug) carries
    that error as its context without being caused by it.
    """
    seen: Any = error
    while seen is not None:
        if isinstance(seen, kind) or any(isinstance(arg, kind) for arg in getattr(seen, "args", ())):
            return True
        seen = seen.__cause__
    return False


def is_password_error(error: BaseException) -> bool:
    return caused_by(error, PDFPasswordIncorrect)


def is_damage(error: BaseException) -> bool:
    """
    pdfminer's own syntax errors (an unexpected end, no cross-reference table,
    no /Root). Not a lock or a security handler pdfminer does not know: those
    files are whole, and say so their own way.
    """
    return caused_by(error, PSException) and not caused_by(error, PDFEncryptionError)


def rewritten_by_pdfium(file_path: pathlib.Path, damage: Exception) -> io.BytesIO:
    """
    pdfminer could not find the document's structure. A wrong or missing
    `startxref` stops it, while PDFium (Chrome's PDF engine, which pdfplumber
    installs) finds the objects themselves: PDFium writes the file out anew,
    the same objects with a table that is right, and that copy is read. A
    file PDFium cannot open either is unreadable here; one it asks a password
    for is locked. Any other PDFium failure is a server problem (exit 1).
    Only a file that ends whole and whose offsets hold comes here: PDFium also
    opens what is left of a damaged one.
    """
    # Loaded only here: a PDFium that fails to load stops this rare case (exit 1), not every PDF.
    import pypdfium2 as pdfium  # type: ignore
    import pypdfium2.raw as pdfium_raw  # type: ignore

    try:
        document = pdfium.PdfDocument(str(file_path))
    except pdfium.PdfiumError as exc:
        if exc.err_code == pdfium_raw.FPDF_ERR_PASSWORD:
            raise PDFPasswordIncorrect() from damage
        if exc.err_code == pdfium_raw.FPDF_ERR_FORMAT:
            raise PdfUnreadable(str(damage)) from damage
        raise
    copy = io.BytesIO()
    try:
        document.save(copy, flags=pdfium_raw.FPDF_NO_INCREMENTAL)
    finally:
        document.close()
    copy.seek(0)
    return copy


def ending(file_path: pathlib.Path) -> str:
    """
    How the file ends: "whole" (%%EOF, and no object after it), "cut" (an
    object after its last %%EOF: a later part of it cut short), or "none" (no
    %%EOF at all: a file cut short, or not a PDF). A file that ends with
    `startxref <offset>`, the offset leading to its table, lacks only its
    final %%EOF and is whole otherwise.
    """
    size = file_path.stat().st_size
    if size == 0:
        return "none"
    with open(file_path, "rb") as handle, mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as data:
        last = data.rfind(b"%%EOF")
        if last < 0:
            return "none"
        marker = ENDS_WITH_STARTXREF.search(data[max(last, size - 64):])
        if marker and TABLE.match(data[int(marker.group(1)):int(marker.group(1)) + 64]):
            return "whole"
        return "cut" if OBJECT.search(data, last + len(b"%%EOF")) else "whole"


def section_offsets(handle: Any, data: mmap.mmap, found: "re.Match[bytes]") -> Dict[int, int]:
    """Where one cross-reference section says its objects are, read by pdfminer's own loaders."""
    parser = PDFParser(handle)
    # It reads a stream only for a document; a cross-reference stream is never encrypted.
    parser.set_document(SimpleNamespace(decipher=None))
    if found.group().startswith(b"xref"):
        parser.seek(found.start())
        parser.nexttoken()
        parser.nextline()
        section: Any = PDFXRef()
    else:
        start = max(0, found.start() - DICT_BYTES)
        headers = list(HEADER.finditer(data[start:found.start()]))
        if not headers:
            return {}
        parser.seek(start + headers[-1].start())
        section = PDFXRefStream()
    section.load(parser)
    if isinstance(section, PDFXRefStream):
        return stream_offsets(section)
    offsets = {}
    for objid in section.get_objids():
        _, offset, _ = section.get_pos(objid)
        if offset:
            offsets[objid] = offset
    return offsets


def stream_offsets(section: Any) -> Dict[int, int]:
    """
    The offsets a cross-reference stream gives, its entries read once each, in
    order: pdfminer's get_objids and get_pos take quadratic time on many index
    ranges, and go on past the data for a range longer than it.
    """
    size = section.entlen
    if size <= 0 or sum(count for _, count in section.ranges) * size > len(section.data):
        raise PdfDamaged("its cross-reference stream holds fewer entries than it lists")
    offsets = {}
    at = 0
    for first, count in section.ranges:
        for objid in range(first, first + count):
            entry = section.data[at : at + size]
            at += size
            # Type 1 is an object at an offset; one inside an object stream has none of its own.
            if nunpack(entry[: section.fl1], 1) == 1:
                offset = nunpack(entry[section.fl1 : section.fl1 + section.fl2])
                if offset:
                    offsets[objid] = offset
    return offsets


def offsets_hold(file_path: pathlib.Path) -> Any:
    """
    Whether the file's last cross-reference section still leads to the objects
    it names: False when bytes were lost or changed in the middle (a hole, line
    endings converted), which a wrong or missing `startxref` alone does not do.
    None when there is no section to check, so nothing says the file is whole.
    """
    with open(file_path, "rb") as handle, mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as data:
        # Offsets count from the header, which junk may precede.
        base = max(data.find(b"%PDF-", 0, HEAD_BYTES), 0)
        found_all = SECTION.finditer(data, 0, data.rfind(b"%%EOF"))
        sections = collections.deque(found_all, maxlen=SECTIONS_TRIED)
        # An empty table (an update that only points at a stream) says nothing: the one before does.
        for found in reversed(sections):
            try:
                offsets = section_offsets(handle, data, found)
            except (MemoryError, RecursionError):
                raise  # the server's failure, not the file's
            except PdfDamaged:
                return False
            except Exception:
                return None
            if not offsets:
                continue
            for objid, offset in offsets.items():
                named = re.compile(rb"\s*+0*+%d\s++[0-9]++\s++obj\b" % objid)
                if not any(named.match(data[at : at + 64]) for at in (offset, offset + base)):
                    return False
            return True
    return None


def saved_again(data: mmap.mmap, dictionary_end: int) -> bool:
    """
    The last `startxref` leads to a table of a later save: not to the one a
    linearized file has right after its dictionary, for its first page (a
    file that lost bytes further on still leads there).
    """
    last = data.rfind(b"startxref")
    marker = STARTXREF.match(data[last : last + 64]) if last >= 0 else None
    if not marker:
        return False
    offset = int(marker.group(1))
    first_page = FIRST_PAGE_TABLE.fullmatch(data[dictionary_end:offset])
    return bool(TABLE.match(data[offset : offset + 64])) and not first_page


def before_main_table(file_path: pathlib.Path) -> bool:
    """
    A linearized file that ends before its main cross-reference table (/T,
    near its end): cut short, here just after the first page's %%EOF. Not the
    length it gives (/L): a tool that saved the file again may have kept a
    stale one, and a file whose `startxref` line was lost is short of it, and
    both are whole. A tool may keep a stale /T too, in a file smaller than it:
    one saved again is whole. A linearized file cut after its first page ends
    with `startxref 0`.
    """
    with open(file_path, "rb") as handle:
        head = handle.read(HEAD_BYTES)
    linearized = re.search(rb"<<[^>]*/Linearized\b[^>]*>>", head)
    table = linearized and re.search(rb"/T\s+(\d+)", linearized.group(0))
    if not table or file_path.stat().st_size > int(table.group(1)):
        return False
    with open(file_path, "rb") as handle, mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as data:
        return not saved_again(data, linearized.end())


def open_pdf(file_path: pathlib.Path) -> Any:
    """
    The document. A syntax error here means pdfminer cannot read the file's
    structure; a failure later, on one page, is not that. A file cut short is
    stopped before anything reads it where its ending shows it: pdfminer
    reads an earlier part of a file cut inside a later one, or no page of a
    cut linearized file, and PDFium reads the pages that arrived.
    """
    end = ending(file_path)
    if end == "cut":
        raise PdfDamaged("PDF objects after its last %%EOF: cut short")
    if before_main_table(file_path):
        raise PdfDamaged("ends before its main cross-reference table (/T): cut short")
    try:
        return pdfplumber.open(str(file_path))
    except Exception as exc:
        if not is_damage(exc):
            raise
        damage = exc
    if end != "whole":
        raise PdfDamaged(str(damage)) from damage
    # PDFium rebuilds a file from whatever objects are left: only a file that lost none may go to it.
    holds = offsets_hold(file_path)
    if holds is False:
        raise PdfDamaged("its cross-reference table does not lead to its objects") from damage
    if holds is None:
        raise PdfUnreadable(str(damage)) from damage
    return pdfplumber.open(rewritten_by_pdfium(file_path, damage))


def normalize_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (int, float)):
        return str(value)
    return str(value).replace("\n", " ").strip()


def is_horizontal(obj: Dict[str, Any]) -> bool:
    """Watermarks and margin notes are printed rotated; table text never is."""
    if obj.get("object_type") != "char":
        return True
    a, b, c, d = (obj.get("matrix") or (1, 0, 0, 1))[:4]
    # A flipped glyph matrix ("0.24 0 0 -0.24", Type 3 fonts) is still horizontal text.
    return abs(b) < 1e-3 and abs(c) < 1e-3 and a > 0 and (d > 0 or obj.get("upright", False))


LEADER = re.compile(r"\.{4,}")


def without_leaders(words: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    A dot leader runs a row's text out to its amount, glued to both at times
    ("Interest.........2.57", "..........1,620.00"): those dots are no text,
    and each piece around them stands where its own characters do.
    """
    out = []
    for word in words:
        text = word.get("text", "")
        chars = word.get("chars") or []
        # Dots alone are a rule between parts of the page: they stay.
        if not LEADER.search(text) or LEADER.fullmatch(text) or len(chars) != len(text):
            out.append(word)
            continue
        start = 0
        for match in list(LEADER.finditer(text)) + [None]:
            end = match.start() if match else len(text)
            if end > start:
                piece = chars[start:end]
                out.append({**word, "text": text[start:end], "x0": piece[0]["x0"], "x1": piece[-1]["x1"]})
            start = match.end() if match else end
    return out


def build_rows(words: List[Dict[str, Any]], page_number: int, tolerance: float = 2.5) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for word in sorted(words, key=lambda w: (float(w.get("top", 0)), float(w.get("x0", 0)))):
        text = normalize_text(word.get("text"))
        if not text:
            continue

        x0 = float(word.get("x0", 0.0))
        x1 = float(word.get("x1", x0))
        top = float(word.get("top", 0.0))
        bottom = float(word.get("bottom", top))

        row = next((r for r in rows if abs(r["y"] - top) <= tolerance), None)
        if row is None:
            row = {"page": page_number, "y": top, "items": []}
            rows.append(row)

        row["items"].append(
            {
                "text": text,
                "x": x0,
                "y": top,
                "width": x1 - x0,
                "height": bottom - top,
                "page": page_number,
            }
        )

    rows = join_stray_amounts(rows, tolerance)
    for row in rows:
        row["items"] = join_touching_digits(sorted(row["items"], key=lambda i: i["x"]))
        row["text"] = " ".join([i["text"] for i in row["items"] if i.get("text")])

    return sorted(rows, key=lambda r: (r["page"], -r["y"]))


DIGITS = re.compile(r"^[\d.,]+$")


def join_touching_digits(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Digits drawn out of order split one number into words that touch ("202"
    and "5" of a year, no gap between them): they are one word again.
    """
    out: List[Dict[str, Any]] = []
    for item in items:
        last = out[-1] if out else None
        if (
            last is not None
            and DIGITS.match(last["text"])
            and DIGITS.match(item["text"])
            and abs(item["x"] - (last["x"] + last["width"])) < 0.5
        ):
            last["text"] += item["text"]
            last["width"] = item["x"] + item["width"] - last["x"]
            continue
        out.append(dict(item))
    return out


AMOUNT_WORD = re.compile(r"^[-+(]?[£$€]?\d[\d,. ]*[.,]\d{2}\)?-?$")


def join_stray_amounts(rows: List[Dict[str, Any]], tolerance: float) -> List[Dict[str, Any]]:
    """
    A row of amounts alone set a little off its line ("3,550.00" 3 points above
    the date, text and balance it belongs to) joins the nearest row within
    twice the tolerance that holds amounts and words both (a transaction's
    line, not a text line beside a summary box), when no word of that row
    stands where it does.
    """
    def amounts_only(row):
        return all(AMOUNT_WORD.match(item["text"]) for item in row["items"])

    kept = []
    for row in rows:
        if not amounts_only(row):
            kept.append(row)
            continue
        near = [
            other for other in rows
            if other is not row and abs(other["y"] - row["y"]) <= 2 * tolerance
            and not amounts_only(other)
            and any(AMOUNT_WORD.match(item["text"]) for item in other["items"])
        ]
        target = min(near, key=lambda other: abs(other["y"] - row["y"]), default=None)
        clear = target is not None and not any(
            item["x"] < mine["x"] + mine["width"] and mine["x"] < item["x"] + item["width"]
            for item in target["items"] for mine in row["items"]
        )
        if clear:
            target["items"].extend(row["items"])
        else:
            kept.append(row)
    return kept


def build_structured_rows(data: List[List[str]], bbox: List[float], page_number: int) -> List[Dict[str, Any]]:
    if not data:
        return []

    max_cols = max(len(row) for row in data) if data else 0
    if max_cols == 0:
        return []

    left, top, right, bottom = bbox
    row_height = (bottom - top) / max(1, len(data))
    col_width = (right - left) / max_cols if max_cols else 0

    structured: List[Dict[str, Any]] = []
    for row_index, row in enumerate(data):
        row_y = bottom - (row_index + 0.5) * row_height if row_height else bottom
        cells = []
        for col_index in range(max_cols):
            cell_text = normalize_text(row[col_index]) if col_index < len(row) else ""
            cell_x = left + (col_index + 0.5) * col_width if col_width else left
            cells.append({"text": cell_text, "x": cell_x})

        structured.append({"page": page_number, "y": row_y, "columns": [normalize_text(c) for c in row], "cells": cells})

    return structured


def extract_tables(page: "pdfplumber.page.Page", page_number: int) -> List[Dict[str, Any]]:
    tables_out: List[Dict[str, Any]] = []
    seen_signatures = set()

    settings_variants = [
        {
          "vertical_strategy": "lines",
          "horizontal_strategy": "lines",
          "snap_tolerance": 3,
          "join_tolerance": 3,
          "edge_min_length": 15,
        },
        {
          "vertical_strategy": "text",
          "horizontal_strategy": "text",
          "snap_tolerance": 3,
          "join_tolerance": 3,
          "edge_min_length": 3,
        },
    ]

    for settings in settings_variants:
        try:
            tables = page.find_tables(table_settings=settings)
        except Exception:
            continue

        for table in tables or []:
            try:
                data = table.extract()
            except Exception:
                continue

            if not data:
                continue

            normalized = [[normalize_text(cell) for cell in (row or [])] for row in data]
            signature = "|".join([",".join(row) for row in normalized])
            if signature in seen_signatures:
                continue
            seen_signatures.add(signature)

            bbox = list(getattr(table, "bbox", [0, 0, page.width, page.height]))
            structured = build_structured_rows(normalized, bbox, page_number)
            tables_out.append({
                "page": page_number,
                "strategy": settings["vertical_strategy"],
                "data": normalized,
                "structured": structured,
            })

    return tables_out


def on_page(page: "pdfplumber.page.Page"):
    """Keeps the characters that sit on the page: a statement may print its own
    reference numbers past the right edge, where no reader sees them. A glyph
    the font has no character for ("(cid:856)", an ellipsis) is no text, and its
    width and height would throw the line it sits in off its neighbours."""
    left, _, right, _ = page.bbox
    return lambda obj: obj.get("object_type") != "char" or (
        obj["x0"] < right and obj["x1"] > left and not str(obj.get("text", "")).startswith("(cid:")
    )


def is_white(color: Any) -> bool:
    values = color if isinstance(color, (list, tuple)) else (color,)
    try:
        return tuple(float(v) for v in values) in ((1.0,), (1.0, 1.0, 1.0), (0.0, 0.0, 0.0, 0.0))
    except (TypeError, ValueError):
        return False


def hidden_chars(page: "pdfplumber.page.Page") -> set:
    """Characters a white fill drawn after them covers: an editor that paints
    over text to write new text on top leaves the old text underneath, where no
    reader sees it. Returned as the ids of the page's char objects, which come
    in the order the page draws them."""
    covered: set = set()
    drawn: List[Any] = []

    def walk(objects) -> None:
        for obj in objects:
            if isinstance(obj, LTChar):
                drawn.append(obj)
            elif isinstance(obj, LTCurve) and obj.fill and is_white(obj.non_stroking_color):
                for index, char in enumerate(drawn):
                    x, y = (char.x0 + char.x1) / 2, (char.y0 + char.y1) / 2
                    if obj.x0 <= x <= obj.x1 and obj.y0 <= y <= obj.y1:
                        covered.add(index)
            elif isinstance(obj, LTContainer):
                walk(obj)

    walk(page.layout)
    chars = page.chars
    if not covered or len(chars) != len(drawn):
        return set()
    return {id(chars[index]) for index in covered}


# Text below this size set over other text is no print a reader can make out.
SMUDGE_SIZE = 4.0


def upright(char: Dict[str, Any]) -> bool:
    matrix = char.get("matrix") or (1, 0, 0, 1)
    return abs(matrix[1]) < 1e-6 and abs(matrix[2]) < 1e-6


def smudges(chars: List[Dict[str, Any]]) -> set:
    """Characters under 4pt set over an upright character at least twice their
    size, most of their box inside its box: no reader can make them out, as an
    editor's leftovers drawn over the text it wrote ("01 Jul" at 3.75pt over
    "01 Feb" at 9pt). A watermark is turned, and the text under it is read."""
    found: set = set()
    by_line: Dict[int, List[Dict[str, Any]]] = {}
    for char in chars:
        by_line.setdefault(int(char["top"] // 10), []).append(char)
    for char in chars:
        area = (char["x1"] - char["x0"]) * (char["bottom"] - char["top"])
        if area <= 0 or char["size"] >= SMUDGE_SIZE or not char["text"].strip():
            continue
        line = int(char["top"] // 10)
        for other in by_line.get(line - 1, []) + by_line.get(line, []) + by_line.get(line + 1, []):
            if other["size"] < 2 * char["size"] or not upright(other) or not other["text"].strip():
                continue
            width = min(char["x1"], other["x1"]) - max(char["x0"], other["x0"])
            height = min(char["bottom"], other["bottom"]) - max(char["top"], other["top"])
            if width > 0 and height > 0 and width * height > area / 2:
                found.add(id(char))
                break
    return found


WHITE = {(1.0,), (1.0, 1.0, 1.0), (0.0, 0.0, 0.0, 0.0), (1,), (1, 1, 1), (0, 0, 0, 0)}


def white_twins(page) -> set:
    """
    White copies of visible characters, drawn at the same spot: a white "3"
    under the black "3". Same font and size, so dedupe_chars would keep both
    for their colour and the line reads "3300 JJaann". White text on a dark
    fill has no black twin and stays.
    """
    by_spot: Dict[Any, List[Dict[str, Any]]] = {}
    for char in page.chars:
        by_spot.setdefault((char["text"], round(char["x0"]), round(char["top"])), []).append(char)
    found = set()
    for twins in by_spot.values():
        colours = [tuple(char.get("non_stroking_color") or ()) in WHITE for char in twins]
        if any(colours) and not all(colours):
            found.update(id(char) for char, white in zip(twins, colours) if white)
    return found


def straighten(page) -> None:
    """
    Type 3 fonts draw horizontal text through a flipped matrix ("0.24 0 0 -0.24"):
    pdfminer calls those glyphs not upright and reads each as a line of its own.
    A glyph neither rotated nor mirrored left to right is upright.
    """
    for char in page.chars:
        a, b, c, _d, _e, _f = char["matrix"]
        if not char["upright"] and b == 0 and c == 0 and a > 0:
            char["upright"] = True


def underscore_rules(page) -> set:
    """
    Underscores set in a row as a rule ("_DATE___DESCRIPTION___BALANCE $__"):
    two or more side by side are a line, not text. A lone "_" in a name stays.
    """
    marks = sorted((char for char in page.chars if char["text"] == "_"), key=lambda c: (round(c["top"]), c["x0"]))
    found = set()
    for left, right in zip(marks, marks[1:]):
        if round(left["top"]) == round(right["top"]) and right["x0"] - left["x1"] < 1:
            found.update((id(left), id(right)))
    return found


def unreadable(page) -> set:
    """
    Characters set under 1pt: labels for screen readers ("Column", "Date",
    "Money In (£) blank.") that an accessible statement writes beside every
    cell, interleaved with the cell's own text ("D0ate", "520.87Money").
    """
    # Type 3 fonts report a glyph-space size ("0.24") for full-width letters: their width says otherwise.
    return {id(char) for char in page.chars if char["size"] <= 1 and char["x1"] - char["x0"] < 1}


def visible(hidden: set):
    return lambda obj: obj.get("object_type") != "char" or id(obj) not in hidden


def parse_pdf(file_path: pathlib.Path) -> Dict[str, Any]:
    full_text: List[str] = []
    rows: List[Dict[str, Any]] = []
    tables: List[Dict[str, Any]] = []

    with open_pdf(file_path) as pdf:
        for page_number, raw_page in enumerate(pdf.pages, start=1):
            # Text painted over goes first: the text written on top at the same
            # spot would otherwise be dropped as its duplicate.
            straighten(raw_page)
            hidden = hidden_chars(raw_page) | white_twins(raw_page) | unreadable(raw_page) | underscore_rules(raw_page)
            page = raw_page.filter(visible(hidden)) if hidden else raw_page
            # Bold drawn twice at the same spot reads "PPaaggee" otherwise.
            page = page.dedupe_chars()
            page = page.filter(on_page(page))
            smudged = smudges(page.chars)
            if smudged:
                page = page.filter(visible(smudged))
            # The same gap splits words as in the rows below: at the default 3pt
            # a statement that sets words 2pt apart reads "Beginningbalance".
            page_text = page.extract_text(x_tolerance=1.5) or ""
            full_text.append(page_text)

            words = page.filter(is_horizontal).extract_words(
                x_tolerance=1.5,
                y_tolerance=2.0,
                keep_blank_chars=False,
                use_text_flow=True,
                return_chars=True,
            ) or []
            rows.extend(build_rows(without_leaders(words), page_number))
            tables.extend(extract_tables(page, page_number))

    return {
        "text": "\n".join(full_text),
        "rows": rows,
        "tables": tables,
    }


def main() -> None:  # pragma: no cover - invoked from Node
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: pdfplumber_parser.py <file_path>\n")
        sys.exit(1)

    file_path = pathlib.Path(sys.argv[1])
    if not file_path.exists():
        sys.stderr.write(f"File not found: {file_path}\n")
        sys.exit(1)

    try:
        result = parse_pdf(file_path)
        json.dump(result, sys.stdout, ensure_ascii=False)
    except Exception as exc:
        if is_password_error(exc):
            sys.stderr.write("PDF is locked with a password\n")
            sys.exit(EXIT_PASSWORD_REQUIRED)
        if isinstance(exc, PdfDamaged):
            sys.stderr.write(f"PDF is damaged: {exc}\n")
            sys.exit(EXIT_DAMAGED)
        if isinstance(exc, PdfUnreadable):
            sys.stderr.write(f"PDF can't be read here: {exc}\n")
            sys.exit(EXIT_UNREADABLE)
        sys.stderr.write(f"Failed to parse PDF with pdfplumber: {exc}\n")
        sys.exit(1)


if __name__ == "__main__":
    main()
