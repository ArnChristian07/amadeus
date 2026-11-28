import { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { C } from '@/theme/tokens';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** One loop of the shared clock. Every pulse travels a whole number of times per loop, so it repeats seamlessly. */
const LOOP_MS = 6000;
/** Traces per side of the "chip" she sits on. */
const PER_SIDE = { top: 6, left: 5, right: 5 } as const;
/** Half-size of the invisible chip the traces plug into, and the pin pitch along its edge. */
const CHIP = 64;
const PITCH = 16;

type Pt = { x: number; y: number };
type Stream = { d: string; len: number; dash: number; speed: number; phase: number; width: number; pin: Pt; via: Pt };

/** Deterministic pseudo-random in [0, 1), so the layout is stable across renders. */
const rand = (i: number, salt: number) => {
  const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Clamp |v| to `max` (never below 0), keeping its sign. */
const clamp = (v: number, max: number) => Math.sign(v) * Math.min(Math.abs(v), Math.max(0, max));

/**
 * Circuit-board traces: each one enters from a screen edge, runs straight, takes a single 45° jog,
 * then runs straight into a pin on the chip around `target` — like the bus lines into a CPU.
 */
function buildStreams(w: number, h: number, target: Pt): Stream[] {
  const out: Stream[] = [];
  let i = 0;
  const add = (pts: Pt[]) => {
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
    const f = (n: number) => n.toFixed(1);
    out.push({
      d: pts.map((p, k) => `${k ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join(' '),
      len,
      dash: 28 + rand(i, 4) * 50,
      speed: 1 + Math.floor(rand(i, 5) * 3),
      phase: rand(i, 6),
      width: 1 + rand(i, 7) * 0.8,
      pin: pts[pts.length - 1],
      via: pts[1],
    });
    i++;
  };

  // Top: vertical drop, 45° jog sideways, vertical into the top edge of the chip.
  for (let k = 0; k < PER_SIDE.top; k++) {
    const pin = { x: target.x + (k - (PER_SIDE.top - 1) / 2) * PITCH, y: target.y - CHIP };
    const tail = 24 + rand(i, 2) * 50;
    // Keep the jog below the top edge so the trace never doubles back.
    const off = clamp((k - (PER_SIDE.top - 1) / 2) * (w * 0.12) + (rand(i, 1) - 0.5) * 30, pin.y - tail - 20);
    const x0 = pin.x + off;
    const yJog = pin.y - tail - Math.abs(off);
    add([{ x: x0, y: -10 }, { x: x0, y: yJog }, { x: pin.x, y: yJog + Math.abs(off) }, pin]);
  }
  // Left / right: horizontal run, 45° jog vertically, horizontal into the chip's side.
  for (const dir of [-1, 1]) {
    const n = dir < 0 ? PER_SIDE.left : PER_SIDE.right;
    for (let k = 0; k < n; k++) {
      const pin = { x: target.x + dir * CHIP, y: target.y + (k - (n - 1) / 2) * PITCH };
      const tail = 24 + rand(i, 2) * 40;
      const room = dir < 0 ? pin.x : w - pin.x;
      const off = clamp((k - (n - 1) / 2) * (h * 0.06) + (rand(i, 1) - 0.5) * 30, room - tail - 20);
      const y0 = pin.y + off;
      const xJog = pin.x + dir * (tail + Math.abs(off));
      add([{ x: dir < 0 ? -10 : w + 10, y: y0 }, { x: xJog, y: y0 }, { x: pin.x + dir * tail, y: pin.y }, pin]);
    }
  }
  return out;
}

function StreamLine({ s, clock }: { s: Stream; clock: SharedValue<number> }) {
  // A single pulse slides along the trace. dasharray [dash, len + dash] leaves room for one dash only;
  // offset goes dash → -len, which carries it from just before the start to the target.
  const props = useAnimatedProps(() => {
    const t = (clock.value * s.speed + s.phase) % 1;
    const p = t * t; // accelerate as it nears the chip
    const fade = Math.min(1, t * 5) * Math.min(1, (1 - t) * 8);
    return { strokeDashoffset: s.dash - p * (s.len + s.dash), strokeOpacity: fade };
  });
  const dash = [s.dash, s.len + s.dash];
  return (
    <>
      <Path d={s.d} fill="none" stroke={C.think} strokeWidth={1} strokeOpacity={0.1} strokeLinejoin="miter" />
      <Circle cx={s.via.x} cy={s.via.y} r={2} fill="none" stroke={C.think} strokeOpacity={0.25} strokeWidth={1} />
      <Rect x={s.pin.x - 2.5} y={s.pin.y - 2.5} width={5} height={5} fill={C.think} fillOpacity={0.45} />
      <AnimatedPath d={s.d} fill="none" stroke={C.think} strokeWidth={s.width * 5} strokeLinecap="butt" strokeLinejoin="miter" strokeDasharray={dash} opacity={0.18} animatedProps={props} />
      <AnimatedPath d={s.d} fill="none" stroke={C.thinkCore} strokeWidth={s.width} strokeLinecap="butt" strokeLinejoin="miter" strokeDasharray={dash} opacity={0.9} animatedProps={props} />
    </>
  );
}

/**
 * Blue light pulses running along circuit traces into Amadeus while she is thinking, like bus lines into a CPU.
 * Stays mounted so it can cross-fade; the clock only runs while visible.
 */
export function ThinkingStreams({ active, width, height, target }: { active: boolean; width: number; height: number; target: Pt }) {
  const clock = useSharedValue(0);
  const streams = useMemo(() => buildStreams(width, height, target), [width, height, target.x, target.y]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (active) {
      clock.value = 0;
      clock.value = withRepeat(withTiming(1, { duration: LOOP_MS, easing: Easing.linear }), -1, false);
      return;
    }
    // Let the fade-out finish before stopping the clock.
    const t = setTimeout(() => cancelAnimation(clock), 600);
    return () => clearTimeout(t);
  }, [active, clock]);

  return (
    <Animated.View
      aria-hidden
      pointerEvents="none"
      style={{
        position: 'absolute',
        inset: 0,
        opacity: active ? 1 : 0,
        transitionProperty: 'opacity',
        transitionDuration: active ? 700 : 500,
        transitionTimingFunction: 'ease-out',
      }}>
      {/* soft glow where the streams converge */}
      <View
        className="absolute rounded-full"
        style={{
          left: target.x - 140,
          top: target.y - 140,
          width: 280,
          height: 280,
          backgroundImage: `radial-gradient(circle, ${C.think}38 0%, ${C.think}12 40%, transparent 70%)`,
        }}
      />
      <Svg width={width} height={height}>
        {streams.map((s, i) => (
          <StreamLine key={i} s={s} clock={clock} />
        ))}
      </Svg>
    </Animated.View>
  );
}
