// Types only: the library itself is loaded in photo-reader.child.ts and handed over.
import type * as OrtModule from 'onnxruntime-node';

export type Ort = typeof OrtModule;
export type Session = OrtModule.InferenceSession;

export function openSession(ort: Ort, path: string, threads: number): Promise<Session> {
  return ort.InferenceSession.create(path, {
    executionProviders: ['cpu'],
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
  });
}
