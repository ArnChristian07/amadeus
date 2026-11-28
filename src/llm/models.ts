/**
 * On-device model catalog. Files are Unsloth's quantization-aware-trained (QAT) Gemma 4 builds at
 * UD-Q4_K_XL, served anonymously from Hugging Face (Gemma 4 is Apache-2.0): near-bf16 quality at
 * ~15% less size than plain Q4_K_M. Sizes are exact byte counts, used for the free-space check and
 * as a progress fallback when the server omits Content-Length.
 */
export type ModelId = 'gemma-4-e4b' | 'gemma-4-e2b';

export type ModelSpec = {
  id: ModelId;
  label: string;
  /** Short tag for the mono UI. */
  tag: string;
  file: string;
  url: string;
  bytes: number;
  /** Device RAM (GiB) at which this model is the recommended default. */
  recommendedRamGiB: number;
  blurb: string;
};

const hf = (repo: string, file: string) => `https://huggingface.co/${repo}/resolve/main/${file}`;

export const MODELS: Record<ModelId, ModelSpec> = {
  'gemma-4-e4b': {
    id: 'gemma-4-e4b',
    label: 'Gemma 4 E4B QAT',
    tag: 'E4B · QAT Q4',
    file: 'gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf',
    url: hf('unsloth/gemma-4-E4B-it-qat-GGUF', 'gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf'),
    bytes: 4_215_695_776,
    recommendedRamGiB: 11,
    blurb: 'Sharper wit, steadier persona. Needs a 12 GB phone.',
  },
  'gemma-4-e2b': {
    id: 'gemma-4-e2b',
    label: 'Gemma 4 E2B QAT',
    tag: 'E2B · QAT Q4',
    file: 'gemma-4-E2B-it-qat-UD-Q4_K_XL.gguf',
    url: hf('unsloth/gemma-4-E2B-it-qat-GGUF', 'gemma-4-E2B-it-qat-UD-Q4_K_XL.gguf'),
    bytes: 2_620_370_976,
    recommendedRamGiB: 0,
    blurb: 'Lighter and faster. Runs on 6–8 GB phones.',
  },
};

export const MODEL_LIST: ModelSpec[] = [MODELS['gemma-4-e4b'], MODELS['gemma-4-e2b']];

/** Below this much RAM even the small model is likely to be killed by the OS. */
export const MIN_RAM_GIB = 5.5;

const GiB = 1024 ** 3;

export const ramGiB = (totalMemory: number | null) => (totalMemory ? totalMemory / GiB : null);

/** Largest model the device comfortably fits; E2B when RAM is unknown. */
export function recommendedModel(totalMemory: number | null): ModelSpec {
  const ram = ramGiB(totalMemory);
  if (ram == null) return MODELS['gemma-4-e2b'];
  return MODEL_LIST.find((m) => ram >= m.recommendedRamGiB) ?? MODELS['gemma-4-e2b'];
}

export const formatGB = (bytes: number) => `${(bytes / 1e9).toFixed(2)} GB`;
