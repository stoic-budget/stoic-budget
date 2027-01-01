/** What the reading process is asked, besides the photo itself (on its standard input). */
export type PhotoJob = {
  /** The folder with the models. */
  models: string;
  threads: number;
};

/** One line of text: its corners (top-left, top-right, bottom-right, bottom-left), text, confidence. */
export type TextBox = { q: number[][]; t: string; c: number };

/** What came of it, answered on file descriptor 3. */
export type PhotoResult =
  | { kind: 'read'; height: number; boxes: TextBox[] }
  | { kind: 'unsupported' }
  | { kind: 'blank' }
  | { kind: 'unavailable' | 'failed'; reason: string };

/** With the most memory the process held. */
export type PhotoAnswer = PhotoResult & { peakMemoryKb: number };
