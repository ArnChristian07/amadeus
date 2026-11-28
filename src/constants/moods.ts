import type { SPRITE_FRAMES } from '@/constants/sprites.generated';

export type Pose = keyof typeof SPRITE_FRAMES;
export type SpriteRef = { pose: Pose; expr: number };

/**
 * Semantic moods → sprite variants. Replies only ever carry a Mood; which face that
 * maps to lives here, so retuning a mood is a one-line change.
 *
 * Expression reference (full-body set):
 *   front    1 neutral · 2 wink · 3 glare · 4 half-lidded · 5 soft · 6 eyes-closed smile
 *            7 furrowed · 8 blush · 9 wide-eyed · a eyes closed · b downcast · c side-glance
 *   crossed  1 neutral · 2 blush · 3 smile · 4 glare · 5 wide-eyed · 6 worried · 7 eyes closed
 */
export const MOODS = {
  neutral: { label: 'NEUTRAL', variants: [{ pose: 'front', expr: 0x1 }, { pose: 'crossed', expr: 0x1 }] },
  pleased: { label: 'PLEASED', variants: [{ pose: 'front', expr: 0x6 }, { pose: 'crossed', expr: 0x3 }] },
  teasing: { label: 'TEASING', variants: [{ pose: 'front', expr: 0x2 }, { pose: 'crossed', expr: 0x3 }] },
  annoyed: { label: 'IRRITATED', variants: [{ pose: 'crossed', expr: 0x4 }, { pose: 'front', expr: 0x3 }] },
  skeptical: { label: 'SKEPTICAL', variants: [{ pose: 'front', expr: 0xc }, { pose: 'front', expr: 0x4 }] },
  stern: { label: 'STERN', variants: [{ pose: 'front', expr: 0x7 }, { pose: 'crossed', expr: 0x4 }] },
  flustered: { label: 'FLUSTERED', variants: [{ pose: 'front', expr: 0x8 }, { pose: 'crossed', expr: 0x2 }] },
  surprised: { label: 'SURPRISED', variants: [{ pose: 'front', expr: 0x9 }, { pose: 'crossed', expr: 0x5 }] },
  sad: { label: 'DOWNCAST', variants: [{ pose: 'front', expr: 0xb }, { pose: 'crossed', expr: 0x6 }] },
  thinking: { label: 'THINKING', variants: [{ pose: 'front', expr: 0xa }, { pose: 'crossed', expr: 0x7 }] },
} as const satisfies Record<string, { label: string; variants: readonly SpriteRef[] }>;

export type Mood = keyof typeof MOODS;
export const MOOD_NAMES = Object.keys(MOODS) as Mood[];

export const isMood = (s: string): s is Mood => s in MOODS;

/**
 * Pick a sprite for a mood. Prefers a variant in the current pose so the body doesn't
 * jump on every line, except on every third change; `turn` rotates through the remaining choices (deterministic, so
 * it is safe to call during render).
 */
export function pickSprite(mood: Mood, current: SpriteRef | undefined, turn: number): SpriteRef {
  const vs: readonly SpriteRef[] = MOODS[mood].variants;
  const samePose = current ? vs.filter((v) => v.pose === current.pose) : [];
  // Every third change, allow a pose switch so she doesn't stay locked in one stance.
  const pool = samePose.length && turn % 3 !== 0 ? samePose : vs;
  return pool[turn % pool.length];
}

/**
 * Split a model reply of the form "[annoyed] Text…" into mood + text.
 * Unknown or missing tags fall back to `neutral`, so a sloppy model never breaks the UI.
 */
export function parseMoodTag(raw: string): { mood: Mood; text: string } {
  const m = /^\s*\[([a-z]+)\]\s*/i.exec(raw);
  if (!m) return { mood: 'neutral', text: raw.trim() };
  const tag = m[1].toLowerCase();
  return { mood: isMood(tag) ? tag : 'neutral', text: raw.slice(m[0].length).trim() };
}
