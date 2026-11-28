import { Directory, File, Paths, type DownloadTask } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { TTS_SUPPORTED, createStreamingTTS, extractArchive, fileModelPath, type StreamingTtsEngine } from './sherpa';
import { VOICES, voiceUrl, type VoiceId, type VoiceSpec } from './voices';

/**
 * On-device voice: Piper (VITS) through sherpa-onnx, fed while the LLM is still streaming.
 *
 * Latency comes from three things:
 *  - The reply is cut into phrases as tokens arrive. The first cut is short (first comma, or
 *    ~7 words), so the first audio is ready almost immediately.
 *  - Synthesis runs ahead of playback. Phrase N+1 is generated while phrase N plays.
 *  - Audio goes to the native PCM player in ~100 ms slices, paced by wall clock. The native
 *    write blocks, so writing a whole sentence at once would stall the next synthesis call
 *    behind it. Pacing it here also tells us exactly when each phrase is audible, so the
 *    subtitles are revealed in step with the voice (see `Utterance.revealed`).
 *
 * Pitch: the player runs at `sampleRate × 2^(semitones/12)`, which raises pitch and tempo
 * together. The model's `lengthScale` is stretched by the same factor, so tempo stays put.
 */

/** Download / install progress. Tracked apart from loading, so one never hides the other. */
export type VoicePhase =
  | 'unsupported' // web
  | 'idle'
  | 'downloading'
  | 'extracting'
  | 'error';

/** The voice in memory. */
export type VoiceLoadPhase = 'idle' | 'loading' | 'ready' | 'error';

export type VoiceState = {
  phase: VoicePhase;
  /** Voice being downloaded (or whose download failed). */
  voiceId: VoiceId | null;
  received: number;
  total: number;
  error: string | null;
  /** Bumped when files on disk change, so install checks re-render. */
  disk: number;
  loadPhase: VoiceLoadPhase;
  /** Voice loading or loaded into memory. */
  loadedId: VoiceId | null;
  loadError: string | null;
};

/** Audio scheduled ahead of real time. Enough to ride out JS hiccups, small enough to cancel fast. */
const LEAD_MS = 300;
const SLICE_MS = 100;
const PUMP_MS = 40;
/** Rough output latency of the platform audio path, so subtitles don't lead the sound. */
const OUTPUT_LATENCY_MS = 80;
/** Fallback speaking rate used to pace subtitles before a phrase's audio length is known. */
const CHARS_PER_SEC = 15;

/* ── state ─────────────────────────────────────────────────────────────── */

let state: VoiceState = {
  phase: TTS_SUPPORTED ? 'idle' : 'unsupported',
  voiceId: null,
  received: 0,
  total: 0,
  error: null,
  disk: 0,
  loadPhase: 'idle',
  loadedId: null,
  loadError: null,
};
const listeners = new Set<() => void>();

function set(patch: Partial<VoiceState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const getVoice = () => state;

export function useVoice(): VoiceState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getVoice,
    getVoice,
  );
}

/* ── files ─────────────────────────────────────────────────────────────── */

const voicesDir = () => new Directory(Paths.document, 'voices');
const voiceDir = (v: VoiceSpec) => new Directory(voicesDir(), v.archive);
/** Written after a successful extraction; a folder without it is a partial unpack. */
const marker = (v: VoiceSpec) => new File(voiceDir(v), '.installed');
const archiveFile = (v: VoiceSpec) => new File(Paths.cache, `${v.archive}.tar.bz2`);

/** Native code wants plain paths, not `file://` URIs. */
const toPath = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, '')).replace(/\/$/, '');

export const isVoiceInstalled = (id: VoiceId) => TTS_SUPPORTED && marker(VOICES[id]).exists;

/* ── download ──────────────────────────────────────────────────────────── */

let download: DownloadTask | null = null;

export async function downloadVoice(id: VoiceId) {
  if (!TTS_SUPPORTED || state.phase === 'downloading' || state.phase === 'extracting') return;
  const v = VOICES[id];
  if (isVoiceInstalled(id)) return;
  // The archive and its unpacked copy both sit on disk briefly.
  if (Paths.availableDiskSpace < v.bytes * 3 + 100e6) {
    set({ phase: 'error', voiceId: id, error: `Not enough storage. ${v.tag} needs ${((v.bytes * 3) / 1e6).toFixed(0)} MB free.` });
    return;
  }

  voicesDir().create({ idempotent: true, intermediates: true });
  const archive = archiveFile(v);
  if (archive.exists) archive.delete();
  set({ phase: 'downloading', voiceId: id, received: 0, total: v.bytes, error: null });

  let lastEmit = 0;
  download = File.createDownloadTask(voiceUrl(v), archive, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      const t = Date.now();
      if (t - lastEmit < 200) return;
      lastEmit = t;
      set({ received: bytesWritten, total: totalBytes > 0 ? totalBytes : v.bytes });
    },
  });

  try {
    const out = await download.downloadAsync();
    if (!out) throw new Error('Download paused.');
    set({ phase: 'extracting', received: 0, total: 1 });
    const dir = voiceDir(v);
    if (dir.exists) dir.delete();
    // The archive holds a top-level `<archive>/` folder, so unpack into the parent.
    await extractArchive(
      { modelId: v.archive, archivePath: toPath(archive.uri), format: 'tar.bz2' },
      toPath(voicesDir().uri),
      { force: true, onProgress: (e) => set({ received: e.percent, total: 100 }) },
    );
    marker(v).create();
    set({ phase: 'idle', error: null, disk: state.disk + 1 });
  } catch (e) {
    const cancelled = download?.state === 'cancelled';
    const dir = voiceDir(v);
    if (dir.exists) dir.delete();
    set({ phase: cancelled ? 'idle' : 'error', error: cancelled ? null : `Voice download failed: ${message(e)}` });
  } finally {
    if (archive.exists) archive.delete();
    download = null;
  }
}

export function cancelVoiceDownload() {
  download?.cancel();
}

export async function deleteVoice(id: VoiceId) {
  if (loaded?.id === id) await unloadVoice();
  const dir = voiceDir(VOICES[id]);
  if (dir.exists) dir.delete();
  set({ disk: state.disk + 1 });
}

/* ── load ──────────────────────────────────────────────────────────────── */

type Loaded = { id: VoiceId; pitch: number; engine: StreamingTtsEngine; rate: number; speed: number };

let loaded: Loaded | null = null;
let loading: Promise<Loaded> | null = null;
let loadingKey = '';

const keyOf = (id: VoiceId, pitch: number) => `${id}@${pitch}`;

/**
 * Load a voice into memory and start its audio output (idempotent per voice + pitch).
 * `pitch` is in semitones relative to the voice's natural pitch.
 */
export function loadVoice(id: VoiceId, pitch: number): Promise<Loaded> {
  const key = keyOf(id, pitch);
  if (loaded && keyOf(loaded.id, loaded.pitch) === key) return Promise.resolve(loaded);
  if (loading && loadingKey === key) return loading;
  if (!TTS_SUPPORTED) return Promise.reject(new Error('On-device voice is not available on this platform.'));
  if (!isVoiceInstalled(id)) return Promise.reject(new Error('Voice not installed.'));

  const v = VOICES[id];
  const factor = 2 ** (pitch / 12);
  loadingKey = key;
  set({ loadPhase: 'loading', loadedId: id, loadError: null });

  const run = async (): Promise<Loaded> => {
    await unloadVoice();
    const engine = await createStreamingTTS({
      modelPath: fileModelPath(toPath(voiceDir(v).uri)),
      modelType: 'vits',
      // Two threads leave the remaining cores to llama.cpp, which is generating at the same time.
      numThreads: 2,
      modelOptions: { vits: { noiseScale: 0.6, noiseScaleW: 0.7, lengthScale: factor } },
    });
    const rate = Math.round((await engine.getSampleRate()) * factor);
    await engine.startPcmPlayer(rate, 1);
    const l: Loaded = { id, pitch, engine, rate, speed: v.speed };
    // Warm-up: the first inference pays one-time graph/allocator setup. Do it now, silently.
    await new Promise<void>((resolve) => {
      engine
        .generateSpeechStream('Ready.', { sid: 0, speed: v.speed }, { onEnd: () => resolve(), onError: () => resolve() })
        .catch(() => resolve());
    });
    return l;
  };

  const p = run()
    .then((l) => {
      if (loadingKey !== key) {
        // Superseded by another load while this one ran.
        l.engine.destroy().catch(() => {});
        throw new Error('Voice load superseded.');
      }
      loaded = l;
      set({ loadPhase: 'ready', loadedId: id });
      return l;
    })
    .catch((e) => {
      if (loadingKey === key) set({ loadPhase: 'error', loadError: `Voice failed to load: ${message(e)}` });
      throw e;
    })
    .finally(() => {
      if (loadingKey === key) loading = null;
    });
  loading = p;
  return p;
}

export async function unloadVoice() {
  current?.cancel();
  const l = loaded;
  loaded = null;
  if (!l) return;
  try {
    await l.engine.stopPcmPlayer();
  } catch {}
  await l.engine.destroy().catch(() => {});
  if (state.loadPhase === 'ready') set({ loadPhase: 'idle', loadedId: null });
}

/* ── speaking ──────────────────────────────────────────────────────────── */

type Segment = {
  text: string;
  /** Char range in the full line. */
  start: number;
  end: number;
  /** Wall-clock ms when this phrase becomes audible. */
  startAt?: number;
  /** Playback ms scheduled so far. */
  dur: number;
  synthDone: boolean;
};

type Pending = { seg: Segment; samples: number[]; offset: number };

/**
 * Where to cut the next phrase out of `s` (text not yet sent to TTS), or -1 to wait for more.
 * The first cut is eager so audio starts quickly; later ones prefer whole sentences.
 */
function nextCut(s: string, first: boolean): number {
  const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
  const re = /[.!?…]+["')\]]?\s|[,;:—–]\s/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const end = m.index + m[0].length;
    const strong = /[.!?…]/.test(m[0]);
    const n = words(s.slice(0, end));
    if (strong && n >= 1) return end;
    if (!strong && n >= (first ? 2 : 10)) return end;
  }
  // No punctuation yet: on the first phrase, don't wait past ~7 words.
  if (first && words(s) >= 8) {
    const lastSpace = s.trimEnd().lastIndexOf(' ');
    if (lastSpace > 0) return lastSpace + 1;
  }
  return -1;
}

/** Native allows one stream per engine; each synthesis waits for the previous one to end. */
let gate: Promise<void> = Promise.resolve();
/** A stream that never reports back (shouldn't happen) mustn't wedge the voice forever. */
const STREAM_TIMEOUT_MS = 15000;

function synthesize(l: Loaded, text: string, onSamples: (s: number[]) => void, skip: () => boolean): Promise<void> {
  const once = () =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('TTS stream timed out.')), STREAM_TIMEOUT_MS);
      const settle = (e?: Error) => {
        clearTimeout(t);
        if (e) reject(e);
        else resolve();
      };
      l.engine
        .generateSpeechStream(
          text,
          { sid: 0, speed: l.speed },
          {
            onChunk: (c) => c.samples.length && onSamples(c.samples),
            onEnd: () => settle(),
            onError: (e) => settle(new Error(e.message)),
          },
        )
        .catch((e: unknown) => settle(e instanceof Error ? e : new Error(String(e))));
    });
  const run = async () => {
    // Interrupted while queued behind another stream: don't spend CPU on it.
    if (skip() || loaded !== l) return;
    try {
      await once();
    } catch (e) {
      // The native "running" flag can trail the previous stream's end event by a moment.
      if (!/in progress/i.test(message(e))) throw e;
      await new Promise((r) => setTimeout(r, 30));
      await once();
    }
  };
  const p = gate.then(run, run);
  gate = p.catch(() => {});
  return p;
}

export type Utterance = {
  /** Pass the whole line so far (cumulative), as the LLM streams it. */
  feed(text: string): void;
  /** No more text is coming. */
  finish(): void;
  /** Number of chars of the line that should be visible now, in step with the audio. */
  revealed(): number;
  /** All audio has been played (only after `finish`). */
  done(): boolean;
  cancel(): void;
};

let current: Utterance | null = null;

/**
 * Start speaking a new line, interrupting any line in progress. The voice must already be loaded
 * (`loadVoice`); if it isn't, the returned utterance is silent and reveals text immediately.
 */
export function speak(): Utterance {
  current?.cancel();
  const l = loaded;

  let full = '';
  let consumed = 0;
  let finished = false;
  let cancelled = false;
  let failed = !l;
  const segs: Segment[] = [];
  const queue: Pending[] = [];
  let playhead = 0;
  let wrote = false;
  let synthRunning = false;
  let pump: ReturnType<typeof setInterval> | null = null;

  const push = (end: number) => {
    const text = full.slice(consumed, end);
    if (text.trim()) segs.push({ text: text.trim(), start: consumed, end, dur: 0, synthDone: false });
    consumed = end;
  };

  const cut = () => {
    for (;;) {
      const i = nextCut(full.slice(consumed), segs.length === 0);
      if (i < 0) return;
      push(consumed + i);
    }
  };

  const synthNext = async () => {
    if (!l || synthRunning || cancelled || failed) return;
    const seg = segs.find((s) => !s.synthDone);
    if (!seg) return;
    synthRunning = true;
    startPump();
    try {
      await synthesize(
        l,
        seg.text,
        (samples) => {
          if (!cancelled) queue.push({ seg, samples, offset: 0 });
        },
        () => cancelled,
      );
    } catch {
      if (!cancelled) failed = true;
    } finally {
      seg.synthDone = true;
      synthRunning = false;
    }
    synthNext();
  };

  const tick = () => {
    if (!l || cancelled) return;
    const now = Date.now();
    if (playhead < now) playhead = now;
    while (queue.length && playhead - now < LEAD_MS) {
      const p = queue[0];
      const n = Math.min(p.samples.length - p.offset, Math.round((l.rate * SLICE_MS) / 1000));
      const slice = p.samples.slice(p.offset, p.offset + n);
      p.offset += n;
      if (p.offset >= p.samples.length) queue.shift();
      if (p.seg.startAt == null) p.seg.startAt = playhead + OUTPUT_LATENCY_MS;
      const ms = (n / l.rate) * 1000;
      playhead += ms;
      p.seg.dur += ms;
      wrote = true;
      l.engine.writePcmChunk(slice).catch(() => {});
    }
    if (finished && !queue.length && segs.every((s) => s.synthDone) && now >= playhead + OUTPUT_LATENCY_MS) stopPump();
  };

  const startPump = () => {
    if (!pump) pump = setInterval(tick, PUMP_MS);
  };
  const stopPump = () => {
    if (pump) clearInterval(pump);
    pump = null;
  };

  const u: Utterance = {
    feed(text) {
      if (cancelled || finished) return;
      full = text;
      cut();
      synthNext();
    },
    finish() {
      if (cancelled || finished) return;
      finished = true;
      push(full.length);
      synthNext();
    },
    revealed() {
      if (failed || cancelled) return full.length;
      const now = Date.now();
      for (const s of segs) {
        if (s.startAt == null || now < s.startAt) return s.start;
        const pending = !s.synthDone || queue.some((p) => p.seg === s);
        const est = (s.text.length / CHARS_PER_SEC / (l?.speed ?? 1)) * 1000;
        const total = pending ? Math.max(s.dur, est) : s.dur;
        const f = (now - s.startAt) / Math.max(total, 1);
        if (f < 1) return s.start + Math.floor(f * (s.end - s.start));
      }
      return finished ? full.length : consumed;
    },
    done() {
      if (cancelled) return true;
      if (!finished) return false;
      if (failed) return true;
      return !queue.length && segs.every((s) => s.synthDone) && Date.now() >= playhead + OUTPUT_LATENCY_MS;
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      stopPump();
      queue.length = 0;
      if (current === u) current = null;
      if (!l) return;
      // Not controller.cancel(): that also drops the listeners, so `onEnd` would never settle
      // the stream gate. This stops generation and still delivers `onEnd`.
      if (synthRunning) l.engine.cancelSpeechStream().catch(() => {});
      // Flush what the device already has buffered by restarting the player.
      if (wrote && Date.now() < playhead + OUTPUT_LATENCY_MS && loaded === l) {
        l.engine
          .stopPcmPlayer()
          .then(() => (loaded === l ? l.engine.startPcmPlayer(l.rate, 1) : undefined))
          .catch(() => {});
      }
    },
  };
  current = u;
  return u;
}

/** Stop whatever is being said right now. */
export function stopSpeaking() {
  current?.cancel();
}

function message(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
