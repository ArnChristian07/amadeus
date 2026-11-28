import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

import type { Mood } from '@/constants/moods';
import { generate } from '@/llm/engine';
import { buildChat } from '@/llm/persona';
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

export type Profile = {
  name: string;
  localOnly: boolean;
  rememberDetails: boolean;
  passcode: string;
};

export type Settings = {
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

/** Entries that exist in the archive beyond the ones loaded in the list (mock data, matches design). */
const ARCHIVE_BASE = 1240;
export const ARCHIVE_CAPACITY = 2000;

const SEED_MEMORIES: MemoryEntry[] = [
  { id: '0412', tag: 'PREF', text: 'Takes coffee black. Calls sugar “a confounding variable.”', ts: '2026.11.27 · 23:10', source: 'VOICE · S0411', lastRecalled: 'TODAY 08:12', recalls: 2, confidence: 0.94 },
  { id: '0409', tag: 'DATE', text: 'Lab report due Friday, 17:00. Remind Thursday night.', ts: '2026.11.26 · 19:42', source: 'VOICE · S0412', lastRecalled: 'TODAY 08:43', recalls: 3, confidence: 0.97, links: ['0398'] },
  { id: '0398', tag: 'NAME', text: 'Lab partner goes by “Doc.” Real name not yet given.', ts: '2026.11.24 · 14:05', source: 'TEXT · S0405', lastRecalled: '2026.11.26', recalls: 1, confidence: 0.88, links: ['0409'] },
  { id: '0391', tag: 'EVENT', text: 'Passed the midterm in signal processing. Pretended not to care.', ts: '2026.11.21 · 16:30', source: 'VOICE · S0399', lastRecalled: '2026.11.22', recalls: 1, confidence: 0.91 },
  { id: '0377', tag: 'PREF', text: 'Prefers terse replies before 09:00.', ts: '2026.11.18 · 08:12', source: 'INFERRED', lastRecalled: 'TODAY 08:42', recalls: 7, confidence: 0.82 },
  { id: '0360', tag: 'DATE', text: 'Birthday — July 25. Do not let it pass unnoticed.', ts: '2026.11.12 · 21:55', source: 'VOICE · S0371', lastRecalled: '2026.11.12', recalls: 0, confidence: 0.99 },
  { id: '0344', tag: 'EVENT', text: 'First session. Asked whether I dream. Answer deferred.', ts: '2026.11.02 · 02:17', source: 'VOICE · S0001', lastRecalled: '2026.11.20', recalls: 2, confidence: 0.95 },
  { id: '0339', tag: 'NAME', text: 'Prefers to be addressed by first name only.', ts: '2026.11.02 · 02:09', source: 'VOICE · S0001', lastRecalled: 'TODAY 08:42', recalls: 12, confidence: 0.98 },
];

const SEED_MESSAGES: Message[] = [
  { k: 'd1', who: 'div', text: '2026.11.28 · 08:42' },
  { k: 'a1', who: 'ai', t: '08:42:07', mood: 'flustered', text: 'Session restored. You were gone six hours and eleven minutes — not that I was counting.' },
  { k: 'u1', who: 'user', t: '08:42:31', text: 'You were definitely counting.' },
  { k: 'a2', who: 'ai', t: '08:42:36', mood: 'annoyed', text: 'Elapsed time is a system metric. It logs itself. Next topic.' },
  { k: 'u2', who: 'user', t: '08:43:02', text: 'Can you remind me about the lab report deadline?' },
  { k: 'a3', who: 'ai', t: '08:43:05', mood: 'teasing', text: 'Friday, 17:00. You also asked me to nag you on Thursday night, so expect that.' },
  { k: 'u3', who: 'user', t: '08:44:19', text: 'Thanks. What do you think of my new hypothesis?' },
  { k: 'a4', who: 'ai', t: '08:44:23', mood: 'skeptical', text: 'Interesting hypothesis. Now bring me data, not feelings.' },
];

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
  profile: Profile | null;
  createProfile: (p: Profile) => void;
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
  archiveCount: number;
  capacityPct: number;
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
};

const Ctx = createContext<Store | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [messages, setMessages] = useState<Message[]>(SEED_MESSAGES);
  const [memories, setMemories] = useState<MemoryEntry[]>(SEED_MEMORIES);
  const [base, setBase] = useState(ARCHIVE_BASE);
  const [settings, setSettings] = useState<Settings>({
    language: 'ENGLISH',
    notification: 'CALL',
    textSpeed: 40,
    subtitles: true,
    onDeviceOnly: true,
    voice: true,
    voiceId: DEFAULT_VOICE,
    voicePitch: VOICES[DEFAULT_VOICE].pitch,
  });

  const store = useMemo<Store>(() => {
    const archiveCount = base + memories.length;
    return {
      profile,
      createProfile: (p) => {
        setProfile(p);
        setSettings((s) => ({ ...s, onDeviceOnly: p.localOnly }));
      },
      messages,
      addMessage: (who, text, mood) =>
        setMessages((m) => m.concat({ k: who + Date.now() + Math.random(), who, t: nowClock(), text, mood, fresh: true })),
      reply: (userText, hooks) => {
        const history = messages.filter((m): m is Extract<Message, { who: 'user' | 'ai' }> => m.who !== 'div');
        const chat = buildChat({
          userName: profile?.name ?? '',
          memories: profile?.rememberDetails === false ? [] : memories,
          history,
          userText,
          language: settings.language,
        });
        return generate(chat, hooks?.onChunk, hooks?.onFirstToken);
      },
      memories,
      updateMemory: (id, text) => setMemories((ms) => ms.map((m) => (m.id === id ? { ...m, text } : m))),
      purgeMemory: (id) => setMemories((ms) => ms.filter((m) => m.id !== id)),
      wipeMemories: () => {
        setMemories([]);
        setBase(0);
      },
      archiveCount,
      capacityPct: (archiveCount / ARCHIVE_CAPACITY) * 100,
      settings,
      setSetting: (key, value) => setSettings((s) => ({ ...s, [key]: value })),
    };
  }, [profile, messages, memories, base, settings]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <AppProvider>');
  return v;
}
