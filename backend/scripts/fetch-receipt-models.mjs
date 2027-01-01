#!/usr/bin/env node
// Downloads the models that read receipt photos once, so reading never reaches the internet.
// Usage: node scripts/fetch-receipt-models.mjs [dir]   (default: ./ocr-models)
// The backend reads <dir>/<model>/ through RECEIPT_OCR_MODELS_PATH (see
// src/common/utils/photo-reader). These are PaddlePaddle's own ONNX exports of PP-OCR,
// each at a pinned revision and pinned by the SHA-256 of every file.
import { createHash } from 'node:crypto';
import { access, mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** By model: the revision on Hugging Face and the SHA-256 of each file fetched from it. */
export const RECEIPT_MODELS = {
  'PP-OCRv6_small_det': {
    revision: '28fe5895c24fd108c19eb3e8479f4ab385fbfc62',
    files: {
      'inference.onnx': 'd73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e',
    },
  },
  'PP-OCRv6_small_rec': {
    revision: 'b8f84f0b80c529de40b4fbb3544b84fa7233a513',
    files: {
      'inference.onnx': '5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634',
      'inference.yml': 'ab078671bb49f06228eadccd34f1bb501e157f7a047095ffb943ba81512c77d1',
    },
  },
  'eslav_PP-OCRv5_mobile_rec': {
    revision: '9a32171fc5718746875e1a261818884517975013',
    files: {
      'inference.onnx': 'b3018ef2b09a0250b6e0c8e871c927098363e5fd4df890cc68e8358eb0aaf1bd',
      'inference.yml': '025039bac23eb4a308efcefa4d58eab3af440767815c6ba6938468bf6353ee5a',
    },
  },
  'cyrillic_PP-OCRv5_mobile_rec': {
    revision: '2cef88145434beb8afa9dd82d77d799eb1ad7b29',
    files: {
      'inference.onnx': '5371ee1ddaa7983cc62d0818d99e982b6804638c85e4f960d59a574094e172e5',
      'inference.yml': '5c76cc91fa98410178a09f498db10050d0ec1634a660053d3005ab7be581f501',
    },
  },
};

const sourceUrl = (model, revision, file) =>
  `https://huggingface.co/PaddlePaddle/${model}_onnx/resolve/${revision}/${file}`;

const exists = file =>
  access(file).then(
    () => true,
    () => false,
  );

async function fetchFile(url, sha256, target) {
  if (await exists(target)) {
    return false;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== sha256) {
    throw new Error(`${url}: SHA-256 ${actual} does not match the pinned ${sha256}`);
  }
  // Written under a temporary name first, so an interrupted run never leaves a half file behind.
  await writeFile(`${target}.part`, bytes);
  await rename(`${target}.part`, target);
  return true;
}

export async function fetchReceiptModels(dir) {
  for (const [model, { revision, files }] of Object.entries(RECEIPT_MODELS)) {
    await mkdir(path.join(dir, model), { recursive: true });
    for (const [file, sha256] of Object.entries(files)) {
      const fetched = await fetchFile(
        sourceUrl(model, revision, file),
        sha256,
        path.join(dir, model, file),
      );
      console.log(`${fetched ? 'fetched' : 'already there'}: ${model}/${file}`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = path.resolve(process.argv[2] ?? 'ocr-models');
  fetchReceiptModels(dir).catch(error => {
    console.error(`Receipt photo models: ${error.message}`);
    process.exit(1);
  });
}
