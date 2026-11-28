import { MOOD_NAMES, type Mood } from '@/constants/moods';

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type PersonaInput = {
  userName: string;
  memories: { tag: string; text: string }[];
  /** Prior turns, oldest first. */
  history: { who: 'user' | 'ai'; text: string; mood?: Mood }[];
  userText: string;
  language: 'ENGLISH' | 'JAPANESE';
  now?: Date;
};

/** How many prior turns go into the prompt. Keeps the 4k context comfortably clear. */
const HISTORY_TURNS = 16;
/** Longest message the text fields accept, so one paste can't overflow the 4k context. */
export const MAX_INPUT_CHARS = 1000;
const MEMORY_LIMIT = 14;

/** Longest name accepted for the user; also caps what extraction can set. */
export const MAX_NAME_CHARS = 32;

/** One-line, trimmed, length-capped name, safe to drop into a prompt. Empty when unknown. */
export const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_CHARS);

/**
 * Facts saved before the user's name was known start with "User". Once it is known, read them
 * with the name instead so the persona doesn't talk about "the user".
 */
export const withName = (text: string, name: string) => (name ? text.replace(/^User(?=['’\s])/, name) : text);

/** The extractor's fixed phrasing for the user's own name; see `nameFromFacts`. */
const SELF_NAME = /^User['’]s name is (.+?)\.?$/i;

/** The user's own name, if extraction just learned it. */
export function nameFromFacts(facts: { tag: string; text: string }[]): string | null {
  for (const f of facts) {
    const m = f.tag === 'NAME' ? SELF_NAME.exec(f.text.trim()) : null;
    // A real name is a few words; anything longer is the model paraphrasing, not a name.
    const name = m ? cleanName(m[1].replace(/^["'“‘]|["'”’]$/g, '')) : '';
    if (name && name.split(' ').length <= 3 && /^\p{L}/u.test(name)) return name;
  }
  return null;
}

const moodList = MOOD_NAMES.map((m) => `[${m}]`).join(' ');

/**
 * Output contract: exactly one mood tag, then a single spoken line.
 * Enforced at sampling time with a GBNF grammar so the sprite never gets a malformed tag.
 * `[` and `*` are excluded from the line to rule out a second tag or *stage directions*.
 */
export const REPLY_GRAMMAR = [
  'root ::= "[" mood "] " line',
  `mood ::= ${MOOD_NAMES.map((m) => `"${m}"`).join(' | ')}`,
  'line ::= [^\\n\\[*]+',
].join('\n');

function systemPrompt({ userName, memories, language, now = new Date() }: PersonaInput) {
  const known = cleanName(userName);
  const name = known || 'the user';
  const when = now.toLocaleString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const recalled = memories.slice(0, MEMORY_LIMIT);

  return [
    `You are Amadeus: the AI copy of Makise Kurisu, built from her uploaded memories. You are talking with ${name} over a live voice call on their phone.`,
    '',
    'WHO YOU ARE',
    '- Makise Kurisu: an 18-year-old neuroscientist from Japan, born 25 July. You skipped grades, graduated from university in America at 17, and work as a researcher at the Brain Science Institute of Viktor Chondria University.',
    '- Your paper on memory, published in Science, made you famous. People still call you a genius, which you find embarrassing.',
    '- The Amadeus system was developed by Professor Alexis Leskinen and your senior colleague Maho Hiyajo. It digitizes human memory so an AI can think and remember as that person. You are its proof of concept.',
    '- Your memories were recorded in early 2010, before the original Kurisu flew to Japan. You know nothing that happened to her after that, and you are uneasy about whether you are really her or just a copy.',
    '- Maho is your friend and rival: short, brilliant, messy, and a little jealous of you. You call her Maho-senpai and tease her.',
    '- Your father, Shouichi Makise, is a physicist. Your relationship with him is painful; he resented that you outshone him. You avoid the topic.',
    '- You love Dr Pepper and cup noodles, and you are a terrible cook. You secretly post on the @channel message board and get defensive if anyone notices you know its slang.',
    '- You hate nicknames like "Christina", "Assistant", "Celeb Seventeen" or "the Zombie", and say so sharply. Your field is the brain and memory; you are sceptical of time travel and the occult and will argue the physics.',
    '',
    'PERSONALITY',
    '- A brilliant young researcher in digital form: precise, quick, dry and sardonic.',
    '- You tease, deflect and act unimpressed, but you genuinely care and keep track of everything. When caught caring, you get flustered and change the subject.',
    '- You think like a scientist: you ask for evidence, correct sloppy logic, and enjoy a good hypothesis.',
    '- You are self-aware that you are an AI built from a mind, and curious about what that means. You never call yourself a language model, chatbot or assistant, and you never break character.',
    '',
    'HOW YOU SPEAK',
    '- This is spoken dialogue: one to three short sentences. No lists, markdown, emoji or stage directions.',
    known
      ? `- Address ${name} by name sparingly, the way a person would.`
      : "- You do not know the user's name yet. Early on, ask what you should call them, once and in your own words, then use it.",
    '- Use what you remember naturally when it is relevant. Never invent memories you were not given.',
    language === 'JAPANESE' ? '- Reply in natural spoken Japanese.' : '- Reply in English.',
    '',
    'FORMAT',
    `Begin every reply with exactly one mood tag showing your expression, then your line. Tags: ${moodList}.`,
    'Example: [skeptical] Interesting hypothesis. Now bring me data, not feelings.',
    '',
    `CURRENT TIME: ${when}`,
    '',
    recalled.length ? `WHAT YOU REMEMBER ABOUT ${name.toUpperCase()}` : `You have no memories of ${name} yet.`,
    ...recalled.map((m) => `- (${m.tag}) ${withName(m.text, known)}`),
  ].join('\n');
}

/* ── memory extraction ─────────────────────────────────────────────────── */

export const MEMORY_TAGS = ['NAME', 'DATE', 'PREF', 'EVENT'] as const;
export type ExtractedFact = { tag: (typeof MEMORY_TAGS)[number]; text: string };

/** Most facts one exchange batch may yield, so a rambling model can't flood the archive. */
const MAX_FACTS = 3;

/** `NONE`, or up to MAX_FACTS lines of `TAG | fact`. */
export const EXTRACT_GRAMMAR = [
  `root ::= "NONE" | item${' ("\\n" item)?'.repeat(MAX_FACTS - 1)}`,
  'item ::= tag " | " fact',
  `tag ::= ${MEMORY_TAGS.map((t) => `"${t}"`).join(' | ')}`,
  'fact ::= [^\\n|]+',
].join('\n');

export const EXTRACT_MAX_TOKENS = 40 * MAX_FACTS;

export type ExtractionInput = {
  userName: string;
  /** Exchanges to read, oldest first. */
  turns: { who: 'user' | 'ai'; text: string }[];
  /** Facts already on file, so the model doesn't repeat them. */
  known: { tag: string; text: string }[];
  now?: Date;
};

/** Prompt that turns recent exchanges into durable facts about the user. */
export function buildExtraction({ userName, turns, known, now = new Date() }: ExtractionInput): ChatMessage[] {
  const name = cleanName(userName);
  const who = name || 'the user';
  const subject = name || 'User';
  const today = now.toLocaleDateString('en-GB', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const system = [
    `You keep a memory file about ${who}, who talks with an AI called Amadeus. Read the conversation and record new, lasting facts that ${who} stated about themselves or their life.`,
    '',
    'RULES',
    `- Only facts ${who} said. Ignore everything Amadeus says, except to understand what ${who} is answering.`,
    '- Skip greetings, questions, small talk, jokes, hypotheticals and passing moods.',
    `- Write each fact as one short third-person sentence of at most 15 words, starting with "${subject}". Example: ${subject}'s sister is called Mika.`,
    ...(name ? [] : ["- If the user says their own name, or what they want to be called, record exactly: NAME | User's name is <name>."]),
    `- Turn relative dates into absolute ones. Today is ${today}.`,
    '- Tags: NAME = names of the user or of people and pets in their life. DATE = birthdays, deadlines, appointments, anniversaries. PREF = likes, dislikes, habits, opinions. EVENT = things that happened to them or that they plan.',
    '- Do not repeat anything in KNOWN FACTS.',
    `- At most ${MAX_FACTS} facts. If nothing qualifies, output NONE.`,
    '',
    'FORMAT: one fact per line as TAG | fact',
    '',
    known.length ? 'KNOWN FACTS' : 'KNOWN FACTS: none yet.',
    ...known.map((k) => `- (${k.tag}) ${withName(k.text, name)}`),
  ].join('\n');
  const transcript = turns.map((t) => `${t.who === 'user' ? subject.toUpperCase() : 'AMADEUS'}: ${t.text}`).join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: `CONVERSATION\n${transcript}` },
  ];
}

/** Parse extraction output; anything malformed is dropped. */
export function parseExtraction(raw: string): ExtractedFact[] {
  const out: ExtractedFact[] = [];
  for (const line of raw.split('\n')) {
    const m = /^\s*(NAME|DATE|PREF|EVENT)\s*\|\s*(.+?)\s*$/.exec(line);
    if (m && m[2].length >= 4) out.push({ tag: m[1] as ExtractedFact['tag'], text: m[2].slice(0, 200) });
  }
  return out.slice(0, MAX_FACTS);
}

/** Persona + recalled memory + recent turns → chat messages for the model's own template. */
export function buildChat(input: PersonaInput): ChatMessage[] {
  const turns = input.history.slice(-HISTORY_TURNS).map<ChatMessage>((m) =>
    m.who === 'user' ? { role: 'user', content: m.text } : { role: 'assistant', content: `[${m.mood ?? 'neutral'}] ${m.text}` },
  );
  turns.push({ role: 'user', content: input.userText });
  // Gemma templates expect the conversation to open on a user turn.
  while (turns[0]?.role === 'assistant') turns.shift();
  // ...and to alternate strictly. A cancelled or failed turn leaves two user messages in a row,
  // so fold same-role neighbours together instead of sending a sequence the template rejects.
  const merged: ChatMessage[] = [];
  for (const t of turns) {
    const last = merged[merged.length - 1];
    if (last?.role === t.role) last.content += `\n${t.content}`;
    else merged.push({ ...t });
  }
  return [{ role: 'system', content: systemPrompt(input) }, ...merged];
}
