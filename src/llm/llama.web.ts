import type { initLlama as InitLlama } from 'llama.rn';

/** Web stand-in: llama.rn is native-only, so importing it would break the web bundle. */
export type { LlamaContext } from 'llama.rn';

export const LLAMA_SUPPORTED = false;

export const initLlama: typeof InitLlama = async () => {
  throw new Error('On-device inference is only available in the iOS / Android app.');
};

export const releaseAllLlama = async () => {};
