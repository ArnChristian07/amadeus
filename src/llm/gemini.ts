import { fetch } from 'expo/fetch';

import type { ChatMessage } from './persona';

/**
 * Gemini over the Interactions API (stateless: full history each call, `store: false`).
 * Streams SSE and reports text deltas as they arrive.
 */

const API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY ?? '';
const MODEL = process.env.EXPO_PUBLIC_GEMINI_MODEL || 'gemini-3.5-flash-lite';
const URL = 'https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse';

export const GEMINI_MODEL = MODEL;
export const GEMINI_CONFIGURED = API_KEY.length > 0;

/** A request Gemini refused or couldn't fulfil. `status` is the HTTP status, when there was one. */
export class GeminiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export type GeminiOpts = {
  maxTokens: number;
  onText?: (delta: string) => void;
  /** Aborts the request. Checked between chunks too, in case the platform fetch ignores it. */
  signal?: AbortSignal;
};

/** One completion. Resolves with the full text; rejects on HTTP, stream or network errors. */
export async function geminiComplete(messages: ChatMessage[], { maxTokens, onText, signal }: GeminiOpts): Promise<string> {
  if (!GEMINI_CONFIGURED) throw new GeminiError('No Gemini API key configured.');

  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const input = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      type: m.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: m.content }],
    }));

  const res = await fetch(URL, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'x-goog-api-key': API_KEY,
      'Api-Revision': '2026-05-20',
    },
    body: JSON.stringify({
      model: MODEL,
      input,
      ...(system ? { system_instruction: system } : {}),
      stream: true,
      store: false,
      // Output budget includes thinking tokens, so keep thinking near-off for a snappy voice reply.
      generation_config: { max_output_tokens: maxTokens, thinking_level: 'minimal' },
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new GeminiError(`Gemini HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ''}`, res.status);
  }
  if (!res.body) throw new GeminiError('Gemini returned no stream.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let text = '';
  try {
    while (true) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      // SSE events are separated by a blank line.
      let sep: number;
      while ((sep = buf.search(/\r?\n\r?\n/)) !== -1) {
        const event = buf.slice(0, sep);
        buf = buf.slice(sep).replace(/^\r?\n\r?\n/, '');
        const data = event
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trimStart())
          .join('\n');
        if (!data || data === '[DONE]') continue;
        let ev: any;
        try {
          ev = JSON.parse(data);
        } catch {
          continue;
        }
        if (ev.event_type === 'error') throw new GeminiError(ev.error?.message ?? 'Gemini stream error.');
        if (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && typeof ev.delta.text === 'string') {
          text += ev.delta.text;
          onText?.(ev.delta.text);
        }
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  // A 200 with no text is still a refusal: safety block, failed/incomplete interaction, etc.
  if (!text.trim()) throw new GeminiError('Gemini returned no text (blocked or incomplete).');
  return text;
}
