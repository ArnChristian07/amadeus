import { File, Paths } from 'expo-file-system';
import { createContext, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';

import { MOOD_NAMES, type Mood } from '@/constants/moods';
import { completeInBackground, generate } from '@/llm/brain';
import { buildChat, buildExtraction, cleanName, nameFromFacts, EXTRACT_GRAMMAR, EXTRACT_MAX_TOKENS, parseExtraction, type ExtractedFact } from '@/llm/persona';
import { DEFAULT_VOICE, VOICES, type VoiceId } from '@/tts/voices';

export type MemoryTag = 'NAME' | 'DATE' | 'PREF' | 'EVENT';

export type MemoryEntry = {
  id: string; // e.g. "0409"
  tag: MemoryTag;
  text: string;
  ts: string;
  source: string;
  lastRecalled: string;
  recalls: number;
  confidence: number;
  links?: string[];
};

export type Message =
  | { k: string; who: 'user' | 'ai'; t: string; text: string; mood?: Mood; fresh?: boolean }
  | { k: string; who: 'div'; text: string };

export type Settings = {
  /** What Amadeus calls the user. Empty until they set it or tell her. */
  userName: string;
  language: 'ENGLISH' | 'JAPANESE';
  notification: 'CALL' | 'BANNER' | 'SILENT';
  textSpeed: number; // characters per second
  subtitles: boolean;
  onDeviceOnly: boolean;
  /** Speak replies aloud (needs the voice downloaded). */
  voice: boolean;
  voiceId: VoiceId;
  /** Semitones relative to the voice's natural pitch. */
  voicePitch: number;
};

export const ARCHIVE_CAPACITY = 2000;

const DEFAULT_SETTINGS: Settings = {
  userName: '',
  language: 'ENGLISH',
  notification: 'CALL',
  textSpeed: 40,
  subtitles: true,
  onDeviceOnly: true,
  voice: true,
  voiceId: DEFAULT_VOICE,
  voicePitch: VOICES[DEFAULT_VOICE].pitch,
};

/* ── persistence ───────────────────────────────────────────────────────── */

type Saved = {
  /** 2: default pitch became 0 ST; v1 saves drop their stored pitch so they pick it up. */
  v: 2;
  messages: Message[];
  memories: MemoryEntry[];
  settings: Partial<Settings>;
  /** Key of the last message already mined for memories. */
  memCursor?: string | null;
  /** Epoch ms of the last message; drives "it has been a while" check-in calls. */
  lastTalk?: number | null;
};

const stateFile = () => new File(Paths.document, 'amadeus-state.json');
const SAVE_DEBOUNCE_MS = 500;

/** Read the saved app state. Synchronous so the first render already has it; null on web or first launch. */
function loadSaved(): Saved | null {
  try {
    const f = stateFile();
    if (!f.exists) return null;
    const s = JSON.parse(f.textSync()) as Omit<Saved, 'v'> & { v: number };
    if (s?.v === 1) {
      const { voicePitch: _old, ...settings } = s.settings ?? {};
      return { ...s, v: 2, settings };
    }
    return s?.v === 2 ? (s as Saved) : null;
  } catch {
    return null;
  }
}

function writeSaved(s: Saved) {
  try {
    const f = stateFile();
    if (!f.exists) f.create();
    f.write(JSON.stringify(s));
  } catch {
    // Web, or the disk is full: the session still works, it just won't survive a restart.
  }
}

function restoreSettings(s: Partial<Settings> | undefined): Settings {
  const out = { ...DEFAULT_SETTINGS, ...s };
  out.userName = typeof out.userName === 'string' ? cleanName(out.userName) : '';
  if (!(out.voiceId in VOICES)) {
    out.voiceId = DEFAULT_VOICE;
    out.voicePitch = VOICES[DEFAULT_VOICE].pitch;
  }
  return out;
}

/* ── memory extraction ─────────────────────────────────────────────────── */

type Turn = Extract<Message, { who: 'user' | 'ai' }>;
const isTurn = (m: Message): m is Turn => m.who !== 'div';

/** Wait this long after the last message, so extraction doesn't compete with the reply or its voice. */
const EXTRACT_IDLE_MS = 8000;
/** Turns read per extraction pass (3 exchanges): enough context, small enough to stay quick. */
const EXTRACT_BATCH_TURNS = 6;
/** Known facts shown to the extractor so it doesn't repeat them. */
const EXTRACT_KNOWN = 20;
const NEW_MEMORY_CONFIDENCE = 0.8;

/**
 * The next batch of unmined turns: from the cursor, at most EXTRACT_BATCH_TURNS, ending on a
 * reply so a user line is only read once its answer is in. Null when there's nothing to mine.
 */
function nextBatch(messages: Message[], cursor: string | null): { turns: Turn[]; last: string } | null {
  const from = cursor ? messages.findIndex((m) => m.k === cursor) + 1 : 0;
  const turns = messages.slice(from).filter(isTurn).slice(0, EXTRACT_BATCH_TURNS);
  let end = turns.length;
  while (end > 0 && turns[end - 1].who !== 'ai') end--;
  // A full batch with no reply at all (failed turns) is read as-is, or the cursor would never move.
  if (end === 0 && turns.length === EXTRACT_BATCH_TURNS) end = turns.length;
  const batch = turns.slice(0, end);
  if (!batch.length) return null;
  const last = batch[batch.length - 1].k;
  return { turns: batch.some((t) => t.who === 'user') ? batch : [], last };
}

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2),
  );

/** Word-overlap (Jaccard) check, so a reworded repeat bumps the old entry instead of adding one. */
function similar(a: string, b: string) {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  let shared = 0;
  x.forEach((w) => y.has(w) && shared++);
  return shared / (x.size + y.size - shared) >= 0.6;
}

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} · ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Fold extracted facts into the archive: repeats raise confidence, new facts go first (newest first). */
function mergeFacts(memories: MemoryEntry[], facts: ExtractedFact[], source: string): MemoryEntry[] {
  let next = memories;
  let seq = memories.reduce((n, m) => Math.max(n, Number.parseInt(m.id, 10) || 0), 0);
  const added: MemoryEntry[] = [];
  for (const f of facts) {
    const dup = next.find((m) => similar(m.text, f.text)) ?? added.find((m) => similar(m.text, f.text));
    if (dup) {
      next = next.map((m) => (m.id === dup.id ? { ...m, confidence: Math.min(0.99, m.confidence + 0.05) } : m));
      continue;
    }
    if (next.length + added.length >= ARCHIVE_CAPACITY) break;
    seq++;
    added.push({
      id: String(seq).padStart(4, '0'),
      tag: f.tag,
      text: f.text,
      ts: stamp(),
      source,
      lastRecalled: '—',
      recalls: 0,
      confidence: NEW_MEMORY_CONFIDENCE,
    });
  }
  // Facts learned together are related: link them so the entry screen can cross-reference.
  if (added.length > 1) for (const a of added) a.links = added.filter((b) => b !== a).map((b) => b.id);
  return added.length ? [...added.reverse(), ...next] : next;
}

const restoreMessages = (ms: Message[] | undefined): Message[] =>
  (ms ?? []).map((m) => (m.who === 'div' ? m : { ...m, fresh: false, mood: m.mood && MOOD_NAMES.includes(m.mood) ? m.mood : undefined }));

/* ── store ─────────────────────────────────────────────────────────────── */

export type Reply = { text: string; mood: Mood };

export type ReplyHooks = {
  /** Streamed line so far, once the mood tag has closed. */
  onChunk?: (partial: Reply) => void;
  /** The model finished reading the prompt and emitted its first token. */
  onFirstToken?: () => void;
};

export const nowClock = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

type Store = {
  messages: Message[];
  addMessage: (who: 'user' | 'ai', text: string, mood?: Mood) => void;
  /**
   * Generate Amadeus' reply to `userText` on-device. Uses the conversation as it stood
   * before `userText`, so call it alongside `addMessage('user', userText)`.
   */
  reply: (userText: string, hooks?: ReplyHooks) => Promise<Reply>;
  memories: MemoryEntry[];
  updateMemory: (id: string, text: string) => void;
  purgeMemory: (id: string) => void;
  wipeMemories: () => void;
  /** Epoch ms of the last message, or null if they have never talked. */
  lastTalk: number | null;
  archiveCount: number;
  capacityPct: number;
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
};

const Ctx = createContext<Store | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [saved] = useState(loadSaved);
  const [messages, setMessages] = useState<Message[]>(() => restoreMessages(saved?.messages));
  const [memories, setMemories] = useState<MemoryEntry[]>(() => saved?.memories ?? []);
  const [settings, setSettings] = useState<Settings>(() => restoreSettings(saved?.settings));
  const [memCursor, setMemCursor] = useState<string | null>(() => saved?.memCursor ?? null);
  const [lastTalk, setLastTalk] = useState<number | null>(() => saved?.lastTalk ?? null);
  /** Latest facts on file, read when an extraction pass starts. */
  const knownFacts = useEffectEvent(() => memories.slice(0, EXTRACT_KNOWN));
  const currentName = useEffectEvent(() => settings.userName);
  const extracting = useRef(false);

  // Write-behind: coalesce bursts (streaming, slider drags) into one write.
  useEffect(() => {
    const t = setTimeout(() => {
      writeSaved({ v: 2, messages, memories, settings, memCursor, lastTalk });
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [messages, memories, settings, memCursor, lastTalk]);

  // Memory extraction: once the conversation goes quiet, mine the next unread exchanges for lasting
  // facts. Runs at low priority on the loaded model; a new reply preempts it and it retries later.
  useEffect(() => {
    const batch = nextBatch(messages, memCursor);
    if (!batch) return;
    const t = setTimeout(async () => {
      // Replies with no user line in between: nothing to learn, just move past them.
      if (!batch.turns.length) return setMemCursor(batch.last);
      if (extracting.current) return;
      extracting.current = true;
      try {
        const known = knownFacts();
        const userName = currentName();
        const raw = await completeInBackground(buildExtraction({ userName, turns: batch.turns, known }), {
          grammar: EXTRACT_GRAMMAR,
          maxTokens: EXTRACT_MAX_TOKENS,
        });
        if (raw == null) return; // preempted or model not loaded: the cursor stays, so it retries
        const facts = parseExtraction(raw);
        // She asked for a name and got one: adopt it, unless the user set one in the meantime.
        const learned = userName ? null : nameFromFacts(facts);
        if (learned) setSettings((s) => (s.userName ? s : { ...s, userName: learned }));
        const firstUser = batch.turns.find((m) => m.who === 'user');
        if (facts.length) setMemories((ms) => mergeFacts(ms, facts, `DIALOG ${firstUser?.t.slice(0, 5) ?? ''}`.trim()));
        setMemCursor(batch.last);
      } finally {
        extracting.current = false;
      }
    }, EXTRACT_IDLE_MS);
    return () => clearTimeout(t);
  }, [messages, memCursor]);

  const store = useMemo<Store>(() => {
    const archiveCount = memories.length;
    return {
      messages,
      addMessage: (who, text, mood) => {
        setMessages((m) => m.concat({ k: who + Date.now() + Math.random(), who, t: nowClock(), text, mood, fresh: true }));
        setLastTalk(Date.now());
      },
      lastTalk,
      reply: (userText, hooks) => {
        const history = messages.filter((m): m is Extract<Message, { who: 'user' | 'ai' }> => m.who !== 'div');
        const chat = buildChat({
          userName: settings.userName,
          memories,
          history,
          userText,
          language: settings.language,
        });
        return generate(chat, hooks?.onChunk, hooks?.onFirstToken);
      },
      memories,
      updateMemory: (id, text) => setMemories((ms) => ms.map((m) => (m.id === id ? { ...m, text } : m))),
      purgeMemory: (id) => setMemories((ms) => ms.filter((m) => m.id !== id)),
      wipeMemories: () => setMemories([]),
      archiveCount,
      capacityPct: (archiveCount / ARCHIVE_CAPACITY) * 100,
      settings,
      setSetting: (key, value) => setSettings((s) => ({ ...s, [key]: value })),
    };
  }, [messages, memories, settings, lastTalk]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <AppProvider>');
  return v;
}
