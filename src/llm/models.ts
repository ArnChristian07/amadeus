/**
 * On-device model catalog. Files are Unsloth's Qwen3 dynamic quants at UD-Q4_K_XL, served
 * anonymously from Hugging Face (Qwen3 is Apache-2.0). Sizes are exact byte counts, used for the
 * free-space check and as a progress fallback when the server omits Content-Length.
 */
export type ModelId = 'qwen3-4b' | 'qwen3-1.7b';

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
  'qwen3-4b': {
    id: 'qwen3-4b',
    label: 'Qwen3 4B',
    tag: '4B · QUALITY',
    file: 'Qwen3-4B-UD-Q4_K_XL.gguf',
    url: hf('unsloth/Qwen3-4B-GGUF', 'Qwen3-4B-UD-Q4_K_XL.gguf'),
    bytes: 2_546_341_152,
    recommendedRamGiB: 7,
    blurb: 'Quality. Sharper wit, steadier persona. Best on 8 GB+ phones.',
  },
  'qwen3-1.7b': {
    id: 'qwen3-1.7b',
    label: 'Qwen3 1.7B',
    tag: '1.7B · FAST',
    file: 'Qwen3-1.7B-UD-Q4_K_XL.gguf',
    url: hf('unsloth/Qwen3-1.7B-GGUF', 'Qwen3-1.7B-UD-Q4_K_XL.gguf'),
    bytes: 1_132_952_128,
    recommendedRamGiB: 0,
    blurb: 'Fast. Quicker replies, lighter on memory. Runs on 4–6 GB phones.',
  },
};

export const MODEL_LIST: ModelSpec[] = [MODELS['qwen3-4b'], MODELS['qwen3-1.7b']];

/** Files from earlier catalogs. Deleted on scan so a model switch doesn't strand GBs on disk. */
export const LEGACY_MODEL_FILES = ['gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf', 'gemma-4-E2B-it-qat-UD-Q4_K_XL.gguf'];

/** Below this much RAM even the small model is likely to be killed by the OS. */
export const MIN_RAM_GIB = 3.5;

const GiB = 1024 ** 3;

export const ramGiB = (totalMemory: number | null) => (totalMemory ? totalMemory / GiB : null);

/** Largest model the device comfortably fits; the fast model when RAM is unknown. */
export function recommendedModel(totalMemory: number | null): ModelSpec {
  const ram = ramGiB(totalMemory);
  if (ram == null) return MODELS['qwen3-1.7b'];
  return MODEL_LIST.find((m) => ram >= m.recommendedRamGiB) ?? MODELS['qwen3-1.7b'];
}

export const formatGB = (bytes: number) => `${(bytes / 1e9).toFixed(2)} GB`;
