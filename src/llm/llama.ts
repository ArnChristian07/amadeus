/** Native binding (iOS / Android). `llama.web.ts` stands in on web, where llama.cpp can't run. */
export { initLlama, releaseAllLlama, type LlamaContext } from 'llama.rn';

export const LLAMA_SUPPORTED = true;
