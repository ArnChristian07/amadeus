import { useSyncExternalStore } from 'react';

import { parseMoodTag, type Mood } from '@/constants/moods';

import * as local from './engine';
import { GEMINI_CONFIGURED, GeminiError, geminiComplete } from './gemini';
import { isOnline, useOnline } from './network';
import type { ChatMessage } from './persona';

/**
 * Picks where each reply is computed: Gemini when the device is online and a key is configured,
 * the on-device model otherwise. A cloud failure (timeout, HTTP error, dropped connection) falls
 * back to the local model when one is installed, so a flaky network never ends the call.
 */

export type Backend = 'cloud' | 'local';
export type ReplyChunk = local.ReplyChunk;

const MAX_REPLY_TOKENS = 200;
/** No first token from the cloud within this long → give up and answer locally. */
const FIRST_TOKEN_TIMEOUT_MS = 8000;

/**
 * After Gemini rejects a request, stay local for a while instead of paying for a doomed round
 * trip on every turn. Auth failures (bad/revoked key) won't fix themselves, so they last longer.
 */
const COOLDOWN_MS = { auth: 30 * 60_000, quota: 60_000, other: 15_000 };
let coolingDown = false;
let cooldownTimer: ReturnType<typeof setTimeout> | undefined;
const cooldownListeners = new Set<() => void>();

function setCoolingDown(v: boolean) {
  coolingDown = v;
  cooldownListeners.forEach((l) => l());
}

function noteRejection(e: unknown) {
  const status = e instanceof GeminiError ? e.status : undefined;
  const ms = status === 401 || status === 403 ? COOLDOWN_MS.auth : status === 429 ? COOLDOWN_MS.quota : COOLDOWN_MS.other;
  clearTimeout(cooldownTimer);
  cooldownTimer = setTimeout(() => setCoolingDown(false), ms);
  setCoolingDown(true);
}

export const pickBackend = (): Backend => (GEMINI_CONFIGURED && isOnline() && !coolingDown ? 'cloud' : 'local');

export function useBackend(): Backend {
  const online = useOnline();
  const cooling = useSyncExternalStore(
    (l) => {
      cooldownListeners.add(l);
      return () => cooldownListeners.delete(l);
    },
    () => coolingDown,
    () => coolingDown,
  );
  return GEMINI_CONFIGURED && online && !cooling ? 'cloud' : 'local';
}

/** True when the local model has something on disk to fall back to. */
const localAvailable = () => {
  const { phase } = local.getEngine();
  return phase !== 'unsupported' && phase !== 'missing';
};

/** Whether the next reply needs the local model in memory first (drives the LOADING stage). */
export const needsLocalLoad = () => pickBackend() === 'local' && local.getEngine().phase !== 'ready';

/**
 * Without a sampling grammar the cloud can stray from the "[mood] line" contract: keep the first
 * line, drop stage directions and any extra tags, so the UI gets the same shape as local output.
 */
function sanitize(raw: string) {
  const s = raw.trimStart();
  const tag = /^\[[a-z]+\]\s*/i.exec(s)?.[0] ?? '';
  const line = s
    .slice(tag.length)
    .split('\n')[0]
    .replace(/\*[^*]*\*?/g, '')
    .replace(/\[[^\]]*\]?/g, '')
    .replace(/\s{2,}/g, ' ');
  return tag + line;
}

/** In-flight cloud requests, aborted by `stopGeneration()`. */
const inflight = new Set<AbortController>();

async function cloudReply(messages: ChatMessage[], onChunk?: (c: ReplyChunk) => void, onFirstToken?: () => void) {
  const ctrl = new AbortController();
  inflight.add(ctrl);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, FIRST_TOKEN_TIMEOUT_MS);
  let raw = '';
  let first = true;
  try {
    const text = await geminiComplete(messages, {
      maxTokens: MAX_REPLY_TOKENS,
      signal: ctrl.signal,
      onText: (d) => {
        if (first) {
          first = false;
          clearTimeout(timer);
          onFirstToken?.();
        }
        raw += d;
        const clean = sanitize(raw);
        // Wait for the tag to close, unless the model skipped the tag entirely.
        if (onChunk && (clean.includes(']') || !clean.startsWith('['))) onChunk(parseMoodTag(clean));
      },
    });
    const out = parseMoodTag(sanitize(text || raw));
    return out.text ? out : { mood: 'neutral' as Mood, text: '…' };
  } catch (e) {
    // A user stop is not a failure: don't retry it locally.
    if (ctrl.signal.aborted && !timedOut) throw e;
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { fallback: true });
  } finally {
    clearTimeout(timer);
    inflight.delete(ctrl);
  }
}

/** Generate one in-character reply on the best backend available right now. */
export async function generate(messages: ChatMessage[], onChunk?: (c: ReplyChunk) => void, onFirstToken?: () => void): Promise<ReplyChunk> {
  if (pickBackend() === 'local') return local.generate(messages, onChunk, onFirstToken);
  try {
    return await cloudReply(messages, onChunk, onFirstToken);
  } catch (e) {
    if (!(e as { fallback?: boolean }).fallback) throw e; // user stop
    noteRejection(e);
    if (__DEV__) console.warn('[brain] Gemini rejected the request, using local model:', (e as Error).message);
    if (localAvailable()) return local.generate(messages, onChunk, onFirstToken);
    throw new Error('Gemini rejected the request and no local model is installed.', { cause: e });
  }
}

/**
 * Low-priority completion (memory extraction). Online it runs in the cloud; offline it only uses
 * the local model if already in memory. Resolves `null` when skipped or failed, so callers retry.
 */
export async function completeInBackground(messages: ChatMessage[], opts: { grammar: string; maxTokens: number }): Promise<string | null> {
  if (pickBackend() === 'local') return local.completeInBackground(messages, opts);
  const ctrl = new AbortController();
  inflight.add(ctrl);
  try {
    return await geminiComplete(messages, { maxTokens: opts.maxTokens, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) return null; // stopped: retry later rather than racing the next reply
    noteRejection(e);
    return local.completeInBackground(messages, opts);
  } finally {
    inflight.delete(ctrl);
  }
}

export async function stopGeneration() {
  inflight.forEach((c) => c.abort());
  inflight.clear();
  await local.stopGeneration();
}
