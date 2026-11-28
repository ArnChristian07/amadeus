import { type RefObject } from 'react';

import { useClock } from '@/components/clock';
import { Waveform, type Bar } from '@/components/ui';
import { C } from '@/theme/tokens';

type Mode = 'idle' | 'speaking' | 'listening' | 'processing';

const FRAME_MS = 38;
const BARS = 48;

/**
 * The call dock's waveform. It owns the animation clock, so only these bars redraw per frame.
 * `level` is a ref (smoothed mic loudness 0–1) so mic updates don't re-render the call screen.
 */
export function CallWaveform({ mode, level, active }: { mode: Mode; level: RefObject<number>; active: boolean }) {
  const now = useClock(active && mode !== 'idle', FRAME_MS);
  const tick = Math.floor(now / FRAME_MS);
  const lv = level.current ?? 0;

  const bars: Bar[] = Array.from({ length: BARS }, (_, i) => {
    if (mode === 'speaking') return { h: Math.round(4 + 24 * Math.abs(Math.sin(i * 0.5 + tick * 0.4) * Math.sin(i * 0.13 - tick * 0.17))), c: C.accent };
    if (mode === 'listening') return { h: Math.round(3 + 26 * (0.15 + 0.85 * lv) * Math.abs(Math.sin(i * 0.9 + tick * 0.7) * Math.cos(i * 0.21 + tick * 0.3))), c: C.text };
    if (mode === 'processing') {
      const d = Math.abs(((tick * 0.9) % BARS) - i);
      return { h: 3, c: C.accent, o: d < 4 ? 1 - d * 0.2 : 0.18 };
    }
    return { h: 2, c: C.lineStrong };
  });

  return <Waveform bars={bars} height={32} />;
}
