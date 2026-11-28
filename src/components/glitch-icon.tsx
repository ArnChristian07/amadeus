import { Image, type ImageSource } from 'expo-image';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { C, accentA } from '@/theme/tokens';

const SLICES = 10;
const FRAME_MS = 55;

type Slice = { dx: number; visible: boolean };
type Frame = { slices: Slice[]; split: number; ghost: number; bars: { y: number; h: number; w: number; x: number; accent: boolean }[] };

/** Random glitch frame. `t` is 0 → 1 over the glitch: chaos decays as it approaches 1. */
function makeFrame(t: number, width: number, height: number): Frame {
  const chaos = 1 - t;
  return {
    slices: Array.from({ length: SLICES }, () => ({
      visible: Math.random() < 0.25 + t * 0.8,
      dx: Math.random() < 0.55 * chaos + 0.05 ? (Math.random() - 0.5) * width * 0.35 * chaos : 0,
    })),
    split: (2 + Math.random() * 7) * chaos,
    ghost: 0.25 + Math.random() * 0.5 * chaos,
    bars: Array.from({ length: Math.round(1 + Math.random() * 3 * chaos) }, () => ({
      y: Math.random() * height,
      h: 1 + Math.random() * 4,
      w: width * (0.3 + Math.random() * 0.9),
      x: (Math.random() - 0.3) * width * 0.5,
      accent: Math.random() < 0.6,
    })),
  };
}

/**
 * Datamosh-style glitch of an image: horizontal slices jitter sideways, RGB-split ghosts
 * offset left/right, and noise bars flash across. Runs for `duration` ms then calls `onDone`.
 */
export function GlitchIcon({
  source,
  width,
  height,
  duration = 1400,
  onDone,
}: {
  source: ImageSource;
  width: number;
  height: number;
  duration?: number;
  onDone?: () => void;
}) {
  const [frame, setFrame] = useState<Frame | null>(null);

  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => {
      const p = (Date.now() - start) / duration;
      if (p >= 1) {
        clearInterval(t);
        onDone?.();
        return;
      }
      setFrame(makeFrame(p, width, height));
    }, FRAME_MS);
    return () => clearInterval(t);
  }, [duration, width, height, onDone]);

  const sliceH = height / SLICES;

  return (
    <View aria-hidden style={{ width, height }}>
      {frame && (
        <>
          {/* RGB-split ghosts */}
          <Image
            source={source}
            tintColor={C.accent}
            contentFit="contain"
            style={{ position: 'absolute', width, height, opacity: frame.ghost, transform: [{ translateX: -frame.split }] }}
          />
          <Image
            source={source}
            tintColor="#5FD4E8"
            contentFit="contain"
            style={{ position: 'absolute', width, height, opacity: frame.ghost * 0.7, transform: [{ translateX: frame.split }] }}
          />

          {/* Jittering slices */}
          {frame.slices.map((s, i) =>
            s.visible ? (
              <View
                key={i}
                style={{
                  position: 'absolute',
                  top: i * sliceH,
                  left: 0,
                  width,
                  height: sliceH + 0.5,
                  overflow: 'hidden',
                  transform: [{ translateX: s.dx }],
                }}>
                <Image source={source} contentFit="contain" style={{ position: 'absolute', top: -i * sliceH, width, height }} />
              </View>
            ) : null,
          )}

          {/* Noise bars */}
          {frame.bars.map((b, i) => (
            <View
              key={`b${i}`}
              style={{
                position: 'absolute',
                top: b.y,
                left: b.x,
                width: b.w,
                height: b.h,
                backgroundColor: b.accent ? accentA(0.7) : 'rgba(230,232,235,0.5)',
              }}
            />
          ))}
        </>
      )}
    </View>
  );
}
