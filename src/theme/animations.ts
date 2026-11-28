import { css, steps } from 'react-native-reanimated';

/** CRT flicker-in used on every state change (260–420ms, stepped). */
export const flickKeyframes = css.keyframes({
  '0%': { opacity: 0 },
  '20%': { opacity: 0.8 },
  '30%': { opacity: 0.15 },
  '50%': { opacity: 1 },
  '100%': { opacity: 1 },
});

export const flick = (duration = 280) =>
  ({
    animationName: flickKeyframes,
    animationDuration: duration,
    animationTimingFunction: steps(5),
    animationFillMode: 'both',
  }) as const;

export const blink = {
  animationName: css.keyframes({ '0%': { opacity: 1 }, '49%': { opacity: 1 }, '50%': { opacity: 0 }, '100%': { opacity: 0 } }),
  animationDuration: 900,
  animationIterationCount: 'infinite',
} as const;

export const breathe = {
  animationName: css.keyframes({
    '0%': { transform: [{ translateY: 0 }] },
    '50%': { transform: [{ translateY: -3 }] },
    '100%': { transform: [{ translateY: 0 }] },
  }),
  animationDuration: 4800,
  animationTimingFunction: 'ease-in-out',
  animationIterationCount: 'infinite',
} as const;

export const liveDot = {
  animationName: css.keyframes({ '0%': { opacity: 1 }, '50%': { opacity: 0.35 }, '100%': { opacity: 1 } }),
  animationDuration: 2000,
  animationTimingFunction: 'ease-in-out',
  animationIterationCount: 'infinite',
} as const;

/** Mic pulse: expanding ring 0 → 20px, 1.1s ease-out. Applied to an absolutely-positioned ring. */
export const pulseRing = {
  animationName: css.keyframes({
    '0%': { transform: [{ scale: 1 }], opacity: 0.5 },
    '100%': { transform: [{ scale: 1.52 }], opacity: 0 },
  }),
  animationDuration: 1100,
  animationTimingFunction: 'ease-out',
  animationIterationCount: 'infinite',
} as const;

export const sweep = {
  animationName: css.keyframes({
    '0%': { transform: [{ translateY: -140 }] },
    '100%': { transform: [{ translateY: 900 }] },
  }),
  animationDuration: 3400,
  animationTimingFunction: 'linear',
  animationIterationCount: 'infinite',
} as const;

const reactFrames = (dx: number) =>
  css.keyframes({
    '0%': { transform: [{ translateX: 0 }, { translateY: 0 }] },
    '20%': { transform: [{ translateX: dx }, { translateY: -6 }] },
    '100%': { transform: [{ translateX: 0 }, { translateY: 0 }] },
  });

export const reactA = { animationName: reactFrames(-3), animationDuration: 420, animationTimingFunction: 'ease-out' } as const;
export const reactB = { animationName: reactFrames(3), animationDuration: 420, animationTimingFunction: 'ease-out' } as const;
