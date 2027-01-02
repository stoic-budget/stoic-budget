/** The models by the folder they are in: PP-OCR from PaddlePaddle (see THIRD_PARTY_NOTICES.md). */
export const DETECTOR = 'PP-OCRv6_small_det';
export const LATIN = 'PP-OCRv6_small_rec';
export const CYRILLIC = ['eslav_PP-OCRv5_mobile_rec', 'cyrillic_PP-OCRv5_mobile_rec'];

/** Every file a read may need; `scripts/fetch-receipt-models.mjs` fetches them. */
export const MODEL_FILES = [
  `${DETECTOR}/inference.onnx`,
  ...[LATIN, ...CYRILLIC].flatMap(name => [`${name}/inference.onnx`, `${name}/inference.yml`]),
];
