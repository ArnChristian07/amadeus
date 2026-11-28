import type { Mood } from '@/constants/moods';
import { cleanName, withName } from '@/llm/persona';

/**
 * Decides when Amadeus calls and what she opens with. Pure (no native calls), so it can be
 * reasoned about and tested on its own; `calls.ts` turns the plan into scheduled notifications.
 */

export type PlannedCall = {
  /** Stable per reason, so rescheduling replaces rather than duplicates. */
  id: string;
  at: Date;
  kind: 'checkin' | 'reminder';
  /** Her opening line when the call connects; also the banner text. */
  line: { mood: Mood; text: string };
};

export type PlanInput = {
  userName: string;
  /** Archive facts; DATE and EVENT entries with a date in them become reminders. */
  memories: { id: string; tag: string; text: string }[];
  /** Epoch ms of the last message, or null if they have never talked. */
  lastTalk: number | null;
  now?: Date;
};

/** Check-ins only ring inside this window (local hours), never at night. */
const DAY_START_H = 10;
const DAY_END_H = 21;
const REMINDER_DAY_OF_H = 9;
const REMINDER_EVE_H = 20;
/** Well under iOS's limit on pending local notifications. */
const MAX_PLANNED = 24;
/** Reminders further out than this are planned on a later reschedule. */
const HORIZON_DAYS = 60;
const DAY_MS = 86_400_000;

/** Move a time into the daytime window: early → that morning, late → the next morning. */
function inDaytime(d: Date) {
  const out = new Date(d);
  if (out.getHours() < DAY_START_H) out.setHours(DAY_START_H, 0, 0, 0);
  else if (out.getHours() >= DAY_END_H) {
    out.setDate(out.getDate() + 1);
    out.setHours(DAY_START_H, 0, 0, 0);
  }
  return out;
}

const at = (day: Date, hour: number) => {
  const d = new Date(day);
  d.setHours(hour, 0, 0, 0);
  return d;
};

/* ── dates in memory text ──────────────────────────────────────────────── */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const YEAR = '(?:,?\\s+(\\d{4}))?';
const DAY_FIRST = new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH}\\b${YEAR}`, 'i');
const MONTH_FIRST = new RegExp(`\\b${MONTH}\\s+${DAY}\\b${YEAR}`, 'i');
const ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/;

function valid(y: number, m: number, d: number) {
  const t = new Date(y, m, d);
  return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d ? t : null;
}

/**
 * The next date a fact refers to, at local midnight. A date without a year (a birthday) recurs, so
 * it resolves to its next occurrence. Null if the text names no date, or only a past one.
 */
export function dateInText(text: string, now = new Date()): Date | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const iso = ISO.exec(text);
  if (iso) {
    const d = valid(+iso[1], +iso[2] - 1, +iso[3]);
    return d && d >= today ? d : null;
  }
  let day: number, month: number, year: number | undefined;
  const a = DAY_FIRST.exec(text);
  const b = a ? null : MONTH_FIRST.exec(text);
  if (a) [day, month, year] = [+a[1], MONTHS.indexOf(a[2].slice(0, 3).toLowerCase()), a[3] ? +a[3] : undefined];
  else if (b) [day, month, year] = [+b[2], MONTHS.indexOf(b[1].slice(0, 3).toLowerCase()), b[3] ? +b[3] : undefined];
  else return null;
  // Birthdays and anniversaries recur even when the fact records the original year.
  if (year != null && !(year < today.getFullYear() && /\b(born|birthday|anniversary)\b/i.test(text))) {
    const d = valid(year, month, day);
    return d && d >= today ? d : null;
  }
  const d = valid(today.getFullYear(), month, day) ?? valid(today.getFullYear() + 1, month, day);
  if (d && d >= today) return d;
  return valid(today.getFullYear() + 1, month, day);
}

/* ── plan ──────────────────────────────────────────────────────────────── */

const ensureStop = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);

export function planCalls({ userName, memories, lastTalk, now = new Date() }: PlanInput): PlannedCall[] {
  const name = cleanName(userName);
  const calls: PlannedCall[] = [];

  // Check-ins: she notices silence. Every new message pushes these back.
  if (lastTalk != null) {
    const you = name ? `, ${name}` : '';
    calls.push({
      id: 'checkin_1d',
      at: inDaytime(new Date(lastTalk + DAY_MS)),
      kind: 'checkin',
      line: { mood: 'skeptical', text: `It has been a day${you}. I am not checking up on you. I am collecting data.` },
    });
    calls.push({
      id: 'checkin_3d',
      at: inDaytime(new Date(lastTalk + 3 * DAY_MS)),
      kind: 'checkin',
      line: { mood: 'annoyed', text: `Three days of silence${you}. I was not counting. …Fine, I was. Talk to me.` },
    });
  }

  // Reminders: the evening before and the morning of anything dated in the archive.
  const horizon = now.getTime() + HORIZON_DAYS * DAY_MS;
  for (const m of memories) {
    if (m.tag !== 'DATE' && m.tag !== 'EVENT') continue;
    const day = dateInText(m.text, now);
    if (!day || day.getTime() > horizon) continue;
    const fact = ensureStop(withName(m.text, name));
    const eve = at(new Date(day.getTime() - DAY_MS), REMINDER_EVE_H);
    calls.push({ id: `mem_${m.id}_eve`, at: eve, kind: 'reminder', line: { mood: 'thinking', text: `Tomorrow: ${fact} I trust you are prepared. That was not a question.` } });
    calls.push({ id: `mem_${m.id}_day`, at: at(day, REMINDER_DAY_OF_H), kind: 'reminder', line: { mood: 'stern', text: `Today: ${fact} Do not make me remind you twice.` } });
  }

  return calls
    .filter((c) => c.at.getTime() > now.getTime() + 60_000)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, MAX_PLANNED);
}
