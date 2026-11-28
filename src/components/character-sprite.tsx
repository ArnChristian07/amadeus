import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { GlitchIcon } from '@/components/glitch-icon';
import { pickSprite, type Mood } from '@/constants/moods';
import { SPRITE_ASPECT, SPRITE_FRAMES } from '@/constants/sprites.generated';
import { accentA } from '@/theme/tokens';

export type SpriteMode = 'idle' | 'speaking' | 'listening' | 'processing';

/** Mouth frame sequence while talking (0 closed · 1 half · 2 open), one step per MOUTH_MS. */
const FLAP = [1, 2, 2, 1, 0, 1, 2, 1, 0, 0] as const;
const MOUTH_MS = 90;
const EXPRESSION_FADE_MS = 220;
/** Datamosh burst layered over the sprite on every mood change. */
const MOOD_GLITCH_MS = 380;

/**
 * Amadeus sprite with the design's accent glow
 * (speaking → 0 0 14px accent@55%, listening → @30%, processing → @22%, idle → 8px @14%).
 *
 * `mood` picks the expression (crossfaded under a brief glitch burst, skipped with
 * reduced motion); `mode === 'speaking'` flaps the mouth.
 * The three mouth frames are stacked and toggled by opacity, so lip-sync never
 * crossfades or waits on a decode.
 */
export function CharacterSprite({
  height,
  mode = 'idle',
  mood = 'neutral',
  glowStrength = 14,
}: {
  height: number;
  mode?: SpriteMode;
  mood?: Mood;
  glowStrength?: number;
}) {
  const speaking = mode === 'speaking';

  // Re-pick the sprite only when the mood changes; rotate variants per change.
  const [shown, setShown] = useState(() => ({ mood, turn: 1, sprite: pickSprite(mood, undefined, 0) }));
  if (shown.mood !== mood) {
    const turn = shown.turn + 1;
    setShown({ mood, turn, sprite: pickSprite(mood, shown.sprite, turn) });
  }

  // Glitch whenever the expression changes after mount; `settled` is the last turn whose glitch finished.
  const reduceMotion = useReducedMotion();
  const [settled, setSettled] = useState(1);
  const glitching = !reduceMotion && shown.turn !== settled;
  const glitchTurn = shown.turn;
  const endGlitch = useCallback(() => setSettled(glitchTurn), [glitchTurn]);

  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!speaking) return;
    const t = setInterval(() => setStep((s) => s + 1), MOUTH_MS);
    return () => clearInterval(t);
  }, [speaking]);
  const mouth = speaking ? FLAP[step % FLAP.length] : 0;

  const byExpr: Record<number, readonly number[] | undefined> = SPRITE_FRAMES[shown.sprite.pose];
  const frames = byExpr[shown.sprite.expr] ?? SPRITE_FRAMES.front[1];
  const a = speaking ? 0.55 : mode === 'listening' ? 0.3 : mode === 'processing' ? 0.22 : 0.14;
  const r = speaking ? glowStrength : Math.round(glowStrength * 0.6);
  const width = Math.round(height * SPRITE_ASPECT);

  return (
    <View
      style={{ width, height, filter: `drop-shadow(0 0 ${r}px ${accentA(a)})` }}
      accessible
      accessibilityLabel={`Amadeus, ${mood}`}>
      {frames.map((src, i) => (
        <Image
          key={i}
          source={src}
          style={{ position: 'absolute', width, height, opacity: i === mouth ? 1 : 0 }}
          contentFit="contain"
          transition={EXPRESSION_FADE_MS}
          cachePolicy="memory"
        />
      ))}
      {glitching && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0 }}>
          <GlitchIcon
            key={shown.turn}
            source={frames[0]}
            width={width}
            height={height}
            duration={MOOD_GLITCH_MS}
            onDone={endGlitch}
          />
        </View>
      )}
    </View>
  );
}
