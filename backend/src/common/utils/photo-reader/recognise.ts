// Crops -> text. The Latin model reads by default; a Cyrillic one takes over when it reads
// its own script on the longest lines, surely and more surely than the Latin one.
import { readFileSync } from 'node:fs';
import { crop, cropSize, type Image, type Point, resize } from './image';
import { CYRILLIC, LATIN } from './models';
import { type Ort, openSession, type Session } from './session';

export type Read = { t: string; c: number };
type Model = { session: Session; chars: string[] };

/** The `character_dict:` list of the model's inference.yml. */
export function dictionary(yml: string): string[] {
  const lines = yml.slice(yml.indexOf('character_dict:')).split('\n').slice(1);
  const out: string[] = [];
  for (const line of lines) {
    const m = /^\s*- (.*)$/u.exec(line);
    if (!m) {
      break;
    }
    const v = m[1];
    if (v.startsWith("'")) {
      out.push(v.slice(1, -1).replaceAll("''", "'"));
    } else if (v.startsWith('"')) {
      out.push(JSON.parse(v.replace(/\\x([0-9A-Fa-f]{2})/g, '\\u00$1')));
    } else {
      out.push(v);
    }
  }
  return out;
}

export class Recogniser {
  constructor(
    private readonly ort: Ort,
    private readonly dir: string,
    private readonly threads: number,
  ) {}

  private async open(name: string): Promise<Model> {
    const chars = [
      '',
      ...dictionary(readFileSync(`${this.dir}/${name}/inference.yml`, 'utf8')),
      ' ',
    ];
    return {
      chars,
      session: await openSession(this.ort, `${this.dir}/${name}/inference.onnx`, this.threads),
    };
  }

  private async one(m: Model, img: Image): Promise<Read> {
    const w = Math.max(16, Math.ceil((48 * img.w) / img.h));
    const small = resize(img, w, 48);
    const width = Math.max(320, w);
    const x = new Float32Array(3 * 48 * width);
    for (let c = 0; c < 3; c += 1) {
      for (let y = 0; y < 48; y += 1) {
        for (let i = 0; i < w; i += 1) {
          x[(c * 48 + y) * width + i] = small.data[(y * w + i) * 3 + 2 - c] / 127.5 - 1;
        }
      }
    }
    const tensor = new this.ort.Tensor('float32', x, [1, 3, 48, width]);
    const out = (await m.session.run({ [m.session.inputNames[0]]: tensor }))[
      m.session.outputNames[0]
    ];
    const [, steps, classes] = out.dims;
    const p = out.data as Float32Array;
    let text = '';
    let sum = 0;
    let n = 0;
    let previous = -1;
    for (let s = 0; s < steps; s += 1) {
      let best = 0;
      for (let k = 1; k < classes; k += 1) {
        if (p[s * classes + k] > p[s * classes + best]) {
          best = k;
        }
      }
      if (best && best !== previous && best < m.chars.length) {
        text += m.chars[best];
        sum += p[s * classes + best];
        n += 1;
      }
      previous = best;
    }
    return { t: text, c: n ? sum / n : 0 };
  }

  private async all(name: string, img: Image, quads: Point[][]): Promise<Read[]> {
    const model = await this.open(name);
    const out: Read[] = [];
    for (const q of quads) {
      out.push(await this.one(model, crop(img, q)));
    }
    await model.session.release();
    return out;
  }

  /** Reads every quad with one model, chosen by probing the longest lines. */
  async read(img: Image, quads: Point[][]): Promise<Read[]> {
    const ratio = (q: Point[]) => cropSize(q).w / cropSize(q).h;
    const probe = [...quads].sort((a, b) => ratio(b) - ratio(a)).slice(0, 16);
    const latin = await this.all(LATIN, img, probe);
    let best = { name: LATIN, wins: 0, mean: 0 };
    for (const name of CYRILLIC) {
      const reads = await this.all(name, img, probe);
      const wins =
        reads.filter((r, i) => {
          const letters = r.t.match(/\p{L}/gu)?.length ?? 0;
          const own = r.t.match(/[\u0400-\u04ff]/g)?.length ?? 0;
          return letters >= 3 && own / letters > 0.6 && r.c > 0.8 && r.c > latin[i].c;
        }).length / Math.max(1, probe.length);
      const mean = reads.reduce((s, r) => s + r.c, 0) / Math.max(1, reads.length);
      if (wins >= 0.25 && (wins > best.wins || (wins === best.wins && mean > best.mean))) {
        best = { name, wins, mean };
      }
    }
    return this.all(best.name, img, quads);
  }
}

/**
 * Whether the text was read surely enough to be used: the recogniser's confidence averaged over
 * the letters it read. On the receipts it was measured on, Latin and Cyrillic ones gave 0.82 and
 * up, Hebrew ones (a script no model here knows) 0.78 and down: such a script reads as unsure
 * noise, and is never handed on as text.
 */
export function trust(reads: Read[]): 'read' | 'unsupported' | 'blank' {
  let letters = 0;
  let sum = 0;
  for (const r of reads) {
    const n = r.t.match(/\p{L}/gu)?.length ?? 0;
    letters += n;
    sum += n * r.c;
  }
  if (letters < 12) {
    return 'blank';
  }
  return sum / letters >= 0.8 ? 'read' : 'unsupported';
}
