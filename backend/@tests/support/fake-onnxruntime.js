// Preloaded into the photo reader's child process in place of `onnxruntime-node`, whose models are
// not in the repository. The picture says what is read: every dark bar on white is a line of text,
// and its grey (10, 30, 50…) says which of FAKE_ORT.texts it holds. FAKE_ORT.then breaks the read.
const fs = require('node:fs');
const Module = require('node:module');

const { then, missing, texts = [], sure = 0.95, log } = JSON.parse(process.env.FAKE_ORT);
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,-';

const detect = ({ data, dims: [, , h, w] }) => {
  const prob = new Float32Array(w * h);
  // White comes out above 2.2 in the first channel after the detector's normalisation.
  for (let i = 0; i < prob.length; i += 1) prob[i] = data[i] < 1.9 ? 1 : 0;
  return { dims: [1, 1, h, w], data: prob };
};

const recognise = ({ data, dims: [, , h, w] }) => {
  // Past the crop's own width the input is padded with exact zeroes.
  const row = data.slice((h / 2) * w, (h / 2 + 1) * w).filter(value => value !== 0);
  const dark = row[Math.floor(row.length / 2)];
  const text = texts[Math.round(((dark + 1) * 127.5 - 10) / 20)] ?? '';
  const classes = CHARS.length + 2;
  const steps = text.length * 2 + 1;
  const out = new Float32Array(steps * classes);
  for (let s = 0; s < steps; s += 1) {
    const char = s % 2 ? text[(s - 1) / 2] : null;
    const k = char === null ? 0 : char === ' ' ? classes - 1 : CHARS.indexOf(char) + 1;
    out[s * classes + k] = sure;
  }
  return { dims: [1, steps, classes], data: out };
};

const fake = {
  Tensor: class {
    constructor(_type, data, dims) {
      Object.assign(this, { data, dims });
    }
  },
  InferenceSession: {
    create: async file => ({
      inputNames: ['x'],
      outputNames: ['y'],
      release: async () => undefined,
      run: async ({ x }) => {
        if (then === 'hang') await new Promise(resolve => setTimeout(resolve, 600_000));
        if (then === 'die') process.kill(process.pid, 'SIGKILL');
        if (then === 'crash') process.abort();
        if (then === 'exit') process.exit(0);
        if (then === 'throw') throw new Error('bad allocation');
        return { y: file.includes('_det') ? detect(x) : recognise(x) };
      },
    }),
  },
};

const load = Module._load;
Module._load = function (name, ...rest) {
  if (name !== 'onnxruntime-node') return load.call(this, name, ...rest);
  if (missing) throw Object.assign(new Error('no such build'), { code: 'ERR_DLOPEN_FAILED' });
  // What the real library would find when it loads.
  const oomScoreAdj = fs.existsSync('/proc/self/oom_score_adj')
    ? fs.readFileSync('/proc/self/oom_score_adj', 'utf8').trim()
    : undefined;
  if (log) fs.writeFileSync(log, JSON.stringify({ ...process.env, oomScoreAdj }));
  return fake;
};
module.exports = { CHARS };
