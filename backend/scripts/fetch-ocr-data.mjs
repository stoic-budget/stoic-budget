#!/usr/bin/env node
// Downloads the OCR language data once, so OCR never reaches the internet at runtime.
// Usage: node scripts/fetch-ocr-data.mjs [dir]   (default: ./tessdata)
// The backend reads <dir>/<lang>.traineddata through OCR_LANG_PATH (see ocr-worker.util.ts).
// These are the exact files tesseract.js 7 would fetch on first use (LSTM, best_int),
// pinned by SHA-256 of the gzipped file as published in the @tesseract.js-data npm packages.
import { createHash } from 'node:crypto';
import { access, mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const OCR_DATA_VERSION = '1.0.0';

/** Every language OcrService can be asked for, with the SHA-256 of its .traineddata.gz. */
export const OCR_LANGUAGES = {
  ara: 'f4746c44b02342dd5b3d4f0198000f47d7c49f1a229e63e0f436c0592dcd9639',
  ces: '1ea33a8b6f9a9c18a6aae44a71eda06bbfdc206fe53cf1fc8121fb74def99166',
  chi_sim: 'b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c',
  deu: '306c4280d0cbed46fbff727486bd43b92730181bae80f56941a091f363bdf28b',
  eng: '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91',
  fra: 'd611139672b3752c7097e671e4a1d9209dfd37f2aeb081ef6487fba3351e9255',
  heb: '9c70b524200dae77fb25e3567566eee600ccbcae9aeb89722990ccae0e84e805',
  hin: 'f3b6a0d320df38d886178cdd727b90dbf9df3db053adb32bd9cf73f0463cda07',
  ita: 'f702fcfad297ce028ede3626d1467b67939f23ff23595f9badd54681cf25a4d3',
  jpn: '2b63ebfbf1484de4a08ce53b29ef98a1c17658a93cbd38acb665d7d316d0be88',
  kor: '78c21276ab14c9bb734d83be1055d9fe5469a4e7e977c51ad385be5737e61126',
  pol: 'a20fdec4ff99d8f8e84c708da3e42a4e935c26863055a0ed88aef5c66a59b91b',
  por: 'dacebc1386ddaaf8389f81094236cca0d690897cde693d48cbdaa881c86e2b4c',
  rus: 'f51f5edc992249ff9b70a227b22f242dfa47b2b1bbc7ae0ea74908640c101f6a',
  spa: '40be52f97b5d4eb7460073dc1f94cd546b27150333c0bf854ed7e7132db6bceb',
  tur: '384ba0dc28040451b7818d7d60e0a88df0d3003fa5a01d713a468779bc3d8c04',
};

const sourceUrl = lang =>
  `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${lang}@${OCR_DATA_VERSION}/4.0.0_best_int/${lang}.traineddata.gz`;

const exists = file =>
  access(file).then(
    () => true,
    () => false,
  );

async function fetchLanguage(lang, sha256, dir) {
  const target = path.join(dir, `${lang}.traineddata`);
  if (await exists(target)) {
    return false;
  }
  const response = await fetch(sourceUrl(lang), { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) {
    throw new Error(`${lang}: HTTP ${response.status} from ${sourceUrl(lang)}`);
  }
  const gzipped = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(gzipped).digest('hex');
  if (actual !== sha256) {
    throw new Error(`${lang}: SHA-256 ${actual} does not match the pinned ${sha256}`);
  }
  // Written under a temporary name first, so an interrupted run never leaves a half file behind.
  await writeFile(`${target}.part`, gunzipSync(gzipped));
  await rename(`${target}.part`, target);
  return true;
}

export async function fetchOcrData(dir) {
  await mkdir(dir, { recursive: true });
  for (const [lang, sha256] of Object.entries(OCR_LANGUAGES)) {
    const fetched = await fetchLanguage(lang, sha256, dir);
    console.log(`${fetched ? 'fetched' : 'already there'}: ${lang}.traineddata`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = path.resolve(process.argv[2] ?? 'tessdata');
  fetchOcrData(dir).catch(error => {
    console.error(`OCR language data: ${error.message}`);
    process.exit(1);
  });
}
