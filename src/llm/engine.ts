import * as Device from 'expo-device';
import { Directory, File, Paths, type DownloadTask } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { parseMoodTag, type Mood } from '@/constants/moods';

import { LLAMA_SUPPORTED, initLlama, type LlamaContext } from './llama';
import { LEGACY_MODEL_FILES, MODELS, MODEL_LIST, type ModelId, type ModelSpec } from './models';
import { REPLY_GRAMMAR, type ChatMessage } from './persona';

/**
 * On-device inference engine: model download, load, and streamed generation via llama.rn.
 * A module-level singleton (one model in memory at a time) exposed to React with `useEngine()`.
 */

export type EnginePhase =
  | 'unsupported' // web, or a platform llama.cpp can't run on
  | 'missing' // no model on disk
  | 'downloading'
  | 'installed' // on disk, not in memory
  | 'loading'
  | 'ready'
  | 'error';

export type EngineState = {
  phase: EnginePhase;
  /** Installed (or downloading) model. */
  modelId: ModelId | null;
  received: number;
  total: number;
  /** 0–1 while loading into memory. */
  loadProgress: number;
  error: string | null;
  gpu: boolean;
  /** Decode speed of the last reply, tokens/s. */
  tps: number | null;
};

export type ReplyChunk = { mood: Mood; text: string };

const CTX_TOKENS = 4096;
const MAX_REPLY_TOKENS = 200;
/** Qwen3 (ChatML) end-of-turn tokens. */
const STOP = ['<|im_end|>', '<|endoftext|>'];

/**
 * Qwen3 is a hybrid reasoner. Thinking is off for every call: `enable_thinking: false` makes the
 * template emit an empty think block, and the `/no_think` soft switch on the last user turn backs
 * that up, so tokens go straight to the spoken reply instead of hidden reasoning.
 */
function noThink(messages: ChatMessage[]): ChatMessage[] {
  const i = messages.findLastIndex((m) => m.role === 'user');
  if (i < 0) return messages;
  return messages.map((m, j) => (j === i ? { ...m, content: `${m.content} /no_think` } : m));
}

/* ── state ─────────────────────────────────────────────────────────────── */

let state: EngineState = {
  phase: LLAMA_SUPPORTED ? 'missing' : 'unsupported',
  modelId: null,
  received: 0,
  total: 0,
  loadProgress: 0,
  error: null,
  gpu: false,
  tps: null,
};
const listeners = new Set<() => void>();

function set(patch: Partial<EngineState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const getEngine = () => state;

export function useEngine(): EngineState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getEngine,
    getEngine,
  );
}

/* ── files ─────────────────────────────────────────────────────────────── */

const modelsDir = () => new Directory(Paths.document, 'models');
const modelFile = (m: ModelSpec) => new File(modelsDir(), m.file);
const partFile = (m: ModelSpec) => new File(modelsDir(), `${m.file}.part`);
const activeFile = () => new File(modelsDir(), 'active.txt');

function readActive(): ModelId | null {
  try {
    const f = activeFile();
    if (!f.exists) return null;
    const id = f.textSync().trim();
    return id in MODELS ? (id as ModelId) : null;
  } catch {
    return null;
  }
}

function writeActive(id: ModelId) {
  const f = activeFile();
  if (!f.exists) f.create();
  f.write(id);
}

/** Find what's on disk. Call once at app start; cheap and synchronous. */
export function scanInstalled() {
  if (!LLAMA_SUPPORTED || state.phase === 'downloading' || state.phase === 'loading' || state.phase === 'ready') return;
  try {
    modelsDir().create({ idempotent: true, intermediates: true });
    // A download that died with the app leaves a multi-GB `.part` behind.
    for (const m of MODEL_LIST) {
      const part = partFile(m);
      if (part.exists) part.delete();
    }
    // Models dropped from the catalog would otherwise sit on disk forever, unreachable from the UI.
    for (const name of LEGACY_MODEL_FILES) {
      for (const f of [new File(modelsDir(), name), new File(modelsDir(), `${name}.part`)]) if (f.exists) f.delete();
    }
    const preferred = readActive();
    const onDisk = MODEL_LIST.filter((m) => modelFile(m).exists);
    const pick = onDisk.find((m) => m.id === preferred) ?? onDisk[0];
    set(pick ? { phase: 'installed', modelId: pick.id, error: null } : { phase: 'missing', modelId: null });
  } catch (e) {
    set({ phase: 'error', error: message(e) });
  }
}

export const isInstalled = (id: ModelId) => LLAMA_SUPPORTED && modelFile(MODELS[id]).exists;

export const freeDiskBytes = () => Paths.availableDiskSpace;

/* ── download ──────────────────────────────────────────────────────────── */

let download: DownloadTask | null = null;

export async function downloadModel(id: ModelId) {
  if (!LLAMA_SUPPORTED || state.phase === 'downloading') return;
  const m = MODELS[id];
  const final = modelFile(m);

  if (final.exists) {
    writeActive(id);
    await unload();
    set({ phase: 'installed', modelId: id, error: null });
    return;
  }
  // Leave ~300 MB headroom for the OS and the app's own writes.
  if (Paths.availableDiskSpace < m.bytes + 300e6) {
    set({ error: `Not enough storage. ${m.label} needs ${(m.bytes / 1e9).toFixed(1)} GB free.` });
    return;
  }

  const previous = state.phase === 'ready' || state.phase === 'installed' ? state.modelId : null;
  modelsDir().create({ idempotent: true, intermediates: true });
  const part = partFile(m);
  if (part.exists) part.delete();

  set({ phase: 'downloading', modelId: id, received: 0, total: m.bytes, error: null });
  let lastEmit = 0;
  download = File.createDownloadTask(m.url, part, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      const t = Date.now();
      if (t - lastEmit < 200) return; // keep re-renders cheap
      lastEmit = t;
      set({ received: bytesWritten, total: totalBytes > 0 ? totalBytes : m.bytes });
    },
  });

  try {
    const out = await download.downloadAsync();
    if (!out) throw new Error('Download paused.');
    part.move(final);
    writeActive(id);
    await unload();
    set({ phase: 'installed', modelId: id, received: m.bytes, error: null });
  } catch (e) {
    if (part.exists) part.delete();
    const cancelled = download?.state === 'cancelled';
    set({
      phase: ctx ? 'ready' : previous ? 'installed' : 'missing',
      modelId: previous,
      error: cancelled ? null : `Download failed: ${message(e)}`,
    });
  } finally {
    download = null;
  }
}

export function cancelDownload() {
  download?.cancel();
}

export async function deleteModel(id: ModelId) {
  if (state.modelId === id) await unload();
  const f = modelFile(MODELS[id]);
  if (f.exists) f.delete();
  scanInstalled();
}

/* ── load ──────────────────────────────────────────────────────────────── */

let ctx: LlamaContext | null = null;
let loading: Promise<LlamaContext> | null = null;

/** Load the installed model into memory (idempotent; concurrent callers share one load). */
export function ensureLoaded(): Promise<LlamaContext> {
  if (ctx && state.phase === 'ready') return Promise.resolve(ctx);
  if (loading) return loading;
  if (state.phase === 'downloading') {
    // `modelId` already names the model being downloaded; keep talking with the one in memory.
    return ctx ? Promise.resolve(ctx) : Promise.reject(new Error('The neural model is still downloading.'));
  }
  if (state.phase === 'missing' || state.phase === 'error') scanInstalled();
  const id = state.modelId;
  if (!LLAMA_SUPPORTED) return Promise.reject(new Error('On-device inference is not available on this platform.'));
  if (!id || state.phase === 'missing') return Promise.reject(new Error('No neural model installed.'));

  const m = MODELS[id];
  set({ phase: 'loading', loadProgress: 0, error: null });
  // Two models in memory at once gets the app killed, so free any previous context first.
  const previous = ctx;
  ctx = null;
  loading = (previous ? previous.release().catch(() => {}) : Promise.resolve())
    .then(() =>
      initLlama(
        {
          model: modelFile(m).uri,
          n_ctx: CTX_TOKENS,
          // Metal on iOS. Android's OpenCL path only accelerates Q4_0/Q6_K, so the Q4_K_XL quants stay on the CPU.
          n_gpu_layers: Platform.OS === 'ios' ? 99 : 0,
          use_mlock: false,
          flash_attn_type: 'auto',
        },
        (p) => set({ loadProgress: p / 100 }),
      ),
    )
    .then((c) => {
      ctx = c;
      set({ phase: 'ready', loadProgress: 1, gpu: c.gpu });
      return c;
    })
    .catch((e) => {
      set({ phase: 'error', error: `Model failed to load: ${message(e)}` });
      throw e;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Start loading in the background if a model is installed (e.g. during boot). */
export function warmUp() {
  scanInstalled();
  if (state.phase === 'installed') ensureLoaded().catch(() => {});
}

export async function unload() {
  if (loading) await loading.catch(() => {});
  if (ctx) {
    // Releasing a context mid-completion crashes natively: stop it and let the queue drain.
    await stopGeneration();
    await busy;
  }
  const c = ctx;
  ctx = null;
  if (c) await c.release();
  if (state.phase === 'ready' || state.phase === 'loading') set({ phase: 'installed' });
}

/* ── generate ──────────────────────────────────────────────────────────── */

let busy: Promise<unknown> = Promise.resolve();

/**
 * Generate one in-character reply. `onChunk` fires as tokens stream in, once the mood tag has
 * closed, with the line so far. Calls are serialized; `stopGeneration()` ends the current one early.
 */
export function generate(messages: ChatMessage[], onChunk?: (c: ReplyChunk) => void, onFirstToken?: () => void): Promise<ReplyChunk> {
  // A reply always wins over background work: stop it now rather than queueing behind it.
  preemptBackground();
  const run = async () => {
    const c = await ensureLoaded();
    let raw = '';
    let first = true;
    const res = await c.completion(
      {
        messages: noThink(messages),
        jinja: true,
        enable_thinking: false,
        reasoning_format: 'none',
        grammar: REPLY_GRAMMAR,
        n_predict: MAX_REPLY_TOKENS,
        // Qwen3 model-card sampling for non-thinking mode.
        temperature: 0.7,
        top_p: 0.8,
        top_k: 20,
        min_p: 0.0,
        penalty_repeat: 1.05,
        penalty_last_n: 128,
        stop: STOP,
      },
      ({ token }) => {
        if (first) {
          first = false;
          onFirstToken?.();
        }
        raw += token;
        if (onChunk && raw.includes(']')) onChunk(parseMoodTag(raw));
      },
    );
    set({ tps: res.timings?.predicted_per_second ?? null });
    const out = parseMoodTag(res.text || raw);
    return out.text ? out : { mood: 'neutral' as Mood, text: '…' };
  };
  const p = busy.then(run, run);
  busy = p.catch(() => {});
  return p;
}

/* ── background ────────────────────────────────────────────────────────── */

type BackgroundJob = { preempted: boolean; running: boolean };
let background: BackgroundJob | null = null;

function preemptBackground() {
  const job = background;
  if (!job) return;
  job.preempted = true;
  background = null;
  if (!job.running || !ctx) return;
  try {
    // May return void rather than a Promise (see stopGeneration).
    Promise.resolve(ctx.stopCompletion()).catch(() => {});
  } catch {}
}

/**
 * Low-priority completion for housekeeping (e.g. memory extraction). Only runs when the model is
 * already in memory: it never triggers a multi-GB load on its own. Resolves `null` if it was
 * skipped or preempted by a reply or `stopGeneration()`, so the caller can retry later.
 */
export function completeInBackground(
  messages: ChatMessage[],
  opts: { grammar: string; maxTokens: number },
): Promise<string | null> {
  preemptBackground();
  const job: BackgroundJob = { preempted: false, running: false };
  background = job;
  const run = async () => {
    if (job.preempted || !ctx || state.phase !== 'ready') return null;
    job.running = true;
    try {
      const res = await ctx.completion({
        messages: noThink(messages),
        jinja: true,
        enable_thinking: false,
        reasoning_format: 'none',
        grammar: opts.grammar,
        n_predict: opts.maxTokens,
        // Extraction wants the most likely reading, not personality.
        temperature: 0.2,
        top_p: 0.9,
        top_k: 40,
        stop: STOP,
      });
      return job.preempted ? null : res.text;
    } finally {
      job.running = false;
      if (background === job) background = null;
    }
  };
  const p = busy.then(run, run);
  busy = p.catch(() => {});
  return p.catch(() => null);
}

export async function stopGeneration() {
  preemptBackground();
  if (!ctx) return;
  try {
    // stopCompletion() may return void rather than a Promise, so don't chain .catch on it.
    await ctx.stopCompletion();
  } catch {}
}

/* ── device ────────────────────────────────────────────────────────────── */

export const deviceMemory = () => Device.totalMemory;

function message(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
