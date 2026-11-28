import { styled } from 'nativewind';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  Text,
  TextInput,
  type TextInputInstance,
  View,
  type PressableProps,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';

import { blink, flick, pulseRing } from '@/theme/animations';
import { cn } from '@/theme/cn';
import { C } from '@/theme/tokens';
import { IconBack, IconMic } from './icons';

/*
 * Reanimated components with className support.
 * className is resolved into a separate `classStyle` prop so react-native-css never touches
 * `style`: it would otherwise rewrite Reanimated's css.keyframes() / steps() objects and break them.
 */
// `style` is loosely typed: Reanimated's full animated-style types are too deep for tsc here.
type AnimatedStyle = object | (object | undefined)[] | undefined;
type AnimatedViewProps = Omit<ViewProps, 'style'> & { style?: AnimatedStyle; classStyle?: StyleProp<ViewStyle> };
type AnimatedTextProps = Omit<TextProps, 'style'> & { style?: AnimatedStyle; classStyle?: StyleProp<TextStyle> };

export const AnimatedView = styled(
  ({ classStyle, style, ...rest }: AnimatedViewProps) => <Animated.View {...rest} style={[classStyle, style] as never} />,
  { className: 'classStyle' },
);
const AnimatedText = styled(
  ({ classStyle, style, ...rest }: AnimatedTextProps) => <Animated.Text {...rest} style={[classStyle, style] as never} />,
  { className: 'classStyle' },
);

/* ───────────── Backgrounds ───────────── */

/** CRT scanlines: 1px line every 3px. */
export function Scanlines({ opacity = 0.028, color = '255,255,255' }: { opacity?: number; color?: string }) {
  return (
    <View pointerEvents="none" className="absolute inset-0" aria-hidden>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id="scan" width={4} height={3} patternUnits="userSpaceOnUse">
            <Rect x={0} y={0} width={4} height={1} fill={`rgba(${color},${opacity})`} />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#scan)" />
      </Svg>
    </View>
  );
}

/** Screen background: radial vignette + scanlines. */
export function ScreenBg({ radial = true, scan = 0.028 }: { radial?: boolean; scan?: number }) {
  return (
    <>
      {radial && (
        <View
          pointerEvents="none"
          className="absolute inset-0"
          style={{ backgroundImage: `radial-gradient(ellipse 90% 60% at 50% 40%, ${C.bgRaise} 0%, ${C.bg} 72%)` }}
        />
      )}
      <Scanlines opacity={scan} />
    </>
  );
}

/* ───────────── Text ───────────── */

/** JetBrains Mono system label. Override size / tracking / colour via className. */
export function Mono({ className, ...rest }: TextProps) {
  return <Text {...rest} className={cn('font-jb text-[10px] tracking-[0.16em] text-text-3', className)} />;
}

export function Body({ className, ...rest }: TextProps) {
  return <Text {...rest} className={cn('font-saira text-[15px] leading-[22px] text-text', className)} />;
}

export function Display({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Text role="heading" className={cn('font-saira text-[30px] leading-[36px] tracking-[0.02em] text-text', className)}>
      {children}
    </Text>
  );
}

export function Title({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Text role="heading" className={cn('font-saira-medium text-[22px] tracking-[0.12em] text-text', className)}>
      {children}
    </Text>
  );
}

export function Cursor({ className }: { className?: string }) {
  return (
    <AnimatedText className={cn('text-accent', className)} style={blink}>
      ▍
    </AnimatedText>
  );
}

/* ───────────── Motion wrappers ───────────── */

export function Flick({ children, className, duration }: { children: ReactNode; className?: string; duration?: number }) {
  return (
    <AnimatedView className={className} style={flick(duration)}>
      {children}
    </AnimatedView>
  );
}

/* ───────────── Controls ───────────── */

type CtlProps = Omit<PressableProps, 'style' | 'children'> & { active?: boolean; className?: string; children: ReactNode };

/** Square icon control, 44px min target. */
export function Ctl({ active, className, children, ...rest }: CtlProps) {
  return (
    <Pressable
      role="button"
      {...rest}
      className={cn(
        'size-11 items-center justify-center rounded-sm border bg-surface',
        active ? 'border-accent' : 'border-line active:border-line-strong',
        className,
      )}>
      {children}
    </Pressable>
  );
}

export function BackButton({ onPress, label = 'Back' }: { onPress: () => void; label?: string }) {
  return (
    <Ctl onPress={onPress} aria-label={label}>
      <IconBack />
    </Ctl>
  );
}

type BtnVariant = 'outline' | 'fill' | 'accent';

export function Button({
  label,
  onPress,
  variant = 'outline',
  disabled,
  icon,
  className,
}: {
  label: string;
  onPress?: () => void;
  variant?: BtnVariant;
  disabled?: boolean;
  /** Icons are SVG, so they take a raw colour value. */
  icon?: (color: string) => ReactNode;
  className?: string;
}) {
  const color = disabled ? C.disabled : variant === 'fill' ? C.bg : variant === 'accent' ? C.accent : C.text;
  return (
    <Pressable
      role="button"
      disabled={disabled}
      aria-disabled={disabled}
      onPress={onPress}
      className={cn(
        'h-12 flex-1 flex-row items-center justify-center gap-2 rounded-sm border bg-transparent',
        disabled
          ? 'border-line'
          : variant === 'outline'
            ? 'border-line active:border-line-strong'
            : 'border-accent active:border-accent-hover',
        variant === 'fill' && !disabled && 'bg-accent active:bg-accent-hover',
        variant === 'accent' && 'bg-surface',
        className,
      )}>
      {icon?.(color)}
      <Mono
        className={cn(
          'text-[11px] tracking-[0.2em]',
          disabled ? 'text-disabled' : variant === 'fill' ? 'text-bg' : variant === 'accent' ? 'text-accent' : 'text-text',
        )}>
        {label}
      </Mono>
    </Pressable>
  );
}

/** Text link styled as a mono label (e.g. "CONTINUE →"). */
export function LinkLabel({ label, onPress, className }: { label: string; onPress: () => void; className?: string }) {
  return (
    <Pressable role="link" onPress={onPress} hitSlop={14} className={className}>
      {({ pressed }) => <Mono className={pressed ? 'text-accent-pressed' : 'text-accent'}>{label}</Mono>}
    </Pressable>
  );
}

export function Field({ className, ...rest }: React.ComponentProps<typeof TextInput>) {
  const [focus, setFocus] = useState(false);
  return (
    <TextInput
      placeholderTextColor={C.text3}
      selectionColor={C.accent}
      cursorColor={C.accent}
      {...rest}
      onFocus={(e) => {
        setFocus(true);
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocus(false);
        rest.onBlur?.(e);
      }}
      className={cn(
        'h-11 min-w-0 flex-1 rounded-sm border bg-surface px-3 font-saira text-[15px] text-text',
        focus ? 'border-accent glow-field' : 'border-line',
        className,
      )}
    />
  );
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Pressable
      role="checkbox"
      aria-checked={checked}
      onPress={() => onChange(!checked)}
      className="min-h-11 flex-row items-start gap-3 pt-1">
      <View
        className={cn(
          'mt-px size-[18px] items-center justify-center rounded-xs border',
          checked ? 'border-accent bg-accent glow-sm' : 'border-line-strong bg-surface',
        )}>
        {checked && (
          <View
            className="h-[5px] w-[9px] border-b-2 border-l-2 border-bg"
            style={{ transform: [{ rotate: '-45deg' }, { translateY: -1 }] }}
          />
        )}
      </View>
      <Text className="flex-1 font-saira text-[14px] leading-[20px] text-text-2">{label}</Text>
    </Pressable>
  );
}

/** Rectangular stepped switch. */
export function Switch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Pressable
      role="switch"
      aria-checked={value}
      aria-label={label}
      onPress={() => onChange(!value)}
      className="-mr-1.5 size-11 items-center justify-center">
      <View
        className={cn(
          'h-[18px] w-9 flex-row items-center rounded-xs border p-0.5',
          value ? 'justify-end border-accent bg-accent/12' : 'justify-start border-line-strong bg-transparent',
        )}>
        <View className={cn('h-3 w-3.5 rounded-[1px]', value ? 'bg-accent glow-md' : 'bg-disabled')} />
      </View>
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <View role="radiogroup" aria-label={label} className="flex-row overflow-hidden rounded-sm border border-line">
      {options.map((o, i) => {
        const on = o === value;
        return (
          <Pressable
            key={o}
            role="radio"
            aria-checked={on}
            onPress={() => onChange(o)}
            hitSlop={{ top: 6, bottom: 6 }}
            className={cn(
              'h-8 justify-center px-2.5',
              i < options.length - 1 && 'border-r border-line',
              on ? 'bg-accent/10' : 'bg-transparent',
            )}>
            <Mono className={cn('tracking-[0.12em]', on ? 'text-accent' : 'text-text-2')}>{o}</Mono>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      role="button"
      aria-pressed={on}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      className={cn('h-8 justify-center rounded-sm border px-3', on ? 'border-accent bg-accent/6' : 'border-line bg-transparent')}>
      <Mono className={on ? 'text-accent' : 'text-text-2'}>{label}</Mono>
    </Pressable>
  );
}

export function Tag({ label }: { label: string }) {
  return (
    <View className="self-start border border-accent/45 px-1.5 py-0.5">
      <Mono className="text-[9px] text-accent">{label}</Mono>
    </View>
  );
}

/** Horizontal rule with a centred label. */
export function RuleLabel({ label, lineClassName = 'bg-divider' }: { label: string; lineClassName?: string }) {
  return (
    <View className="flex-row items-center gap-3">
      <View className={cn('h-px flex-1', lineClassName)} />
      <Mono className="tracking-[0.2em]">{label}</Mono>
      <View className={cn('h-px flex-1', lineClassName)} />
    </View>
  );
}

/** 1px track with a 3px glowing accent fill. */
export function ProgressLine({ pct }: { pct: number }) {
  return (
    <View className="h-px bg-line">
      <View
        className="absolute -top-px left-0 h-[3px] bg-accent glow-bar"
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
      />
    </View>
  );
}

/* ───────────── Mic button ───────────── */

export function MicButton({
  active,
  onPress,
  onPressIn,
  onPressOut,
  label,
  translucent,
  glow,
}: {
  active: boolean;
  onPress?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  label: string;
  /** Dark translucent fill when idle (over the call backdrop). */
  translucent?: boolean;
  glow?: boolean;
}) {
  return (
    <View className="size-[76px] items-center justify-center">
      {active && <AnimatedView pointerEvents="none" className="absolute size-[76px] rounded-full bg-accent/45" style={pulseRing} />}
      <Pressable
        role="button"
        aria-label={label}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        className={cn(
          'size-[76px] items-center justify-center rounded-full border border-accent',
          active ? 'bg-accent' : translucent ? 'bg-surface/85' : 'bg-transparent',
          glow && 'glow-mic',
        )}>
        <IconMic size={26} color={active ? C.bg : C.accent} />
      </Pressable>
    </View>
  );
}

/* ───────────── Waveform ───────────── */

export type Bar = { h: number; c: string; o?: number };

export function Waveform({ bars, height, gap = 3 }: { bars: Bar[]; height: number; gap?: number }) {
  return (
    <View aria-hidden className="flex-row items-center" style={{ height, gap }}>
      {bars.map((b, i) => (
        <View key={i} className="flex-1 rounded-[1px]" style={{ height: b.h, backgroundColor: b.c, opacity: b.o ?? 1 }} />
      ))}
    </View>
  );
}

/** Interval tick that only runs while `active` is true. */
export function useTick(active: boolean, ms: number) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return tick;
}

/** Waveform bar helper — the input meter on setup. */
export function meterBars(count: number, live: boolean, tick: number, maxH: number, minH: number): Bar[] {
  return Array.from({ length: count }, (_, i) => {
    const h = live
      ? minH + (maxH - minH) * Math.abs(Math.sin(i * 0.43 + tick * 0.55) * Math.cos(i * 0.17 - tick * 0.3))
      : 3 + 3 * Math.abs(Math.sin(i * 0.7));
    return { h: Math.round(h), c: live ? C.accent : C.lineStrong };
  });
}

/* ───────────── Passcode ───────────── */

/** Six-box passcode entry backed by one hidden numeric TextInput. */
export function CodeInput({
  value,
  onChange,
  label,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  autoFocus?: boolean;
}) {
  const ref = useRef<TextInputInstance>(null);
  const [focus, setFocus] = useState(false);
  return (
    <Pressable onPress={() => ref.current?.focus()} aria-label={label} className="flex-row justify-between">
      {Array.from({ length: 6 }, (_, i) => {
        const filled = i < value.length;
        const current = focus && (i === value.length || (value.length === 6 && i === 5));
        return (
          <View
            key={i}
            className={cn(
              'h-[52px] w-11 items-center justify-center rounded-sm border bg-surface',
              current ? 'border-accent glow-box' : 'border-line',
            )}>
            <Text className="font-jb text-[20px] text-text">{filled ? '•' : ''}</Text>
          </View>
        );
      })}
      <TextInput
        ref={ref}
        value={value}
        autoFocus={autoFocus}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 6))}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        keyboardType="number-pad"
        secureTextEntry
        maxLength={6}
        aria-label={label}
        caretHidden
        className="absolute size-px opacity-0"
      />
    </Pressable>
  );
}

/* ───────────── Status overlay ───────────── */

export function StatusOverlay({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <Flick duration={420} className="absolute inset-0 z-10 items-center justify-center gap-4 bg-scrim p-6">
      <Scanlines color="240,163,36" opacity={0.05} />
      <Mono className="tracking-[0.3em]">{kicker}</Mono>
      <View role="status" className="border-y border-accent px-6 py-3">
        <Text
          className="-mr-[7.8px] font-saira-medium text-[26px] tracking-[0.3em] text-accent"
          style={{ textShadowColor: C.accentLine, textShadowRadius: 14, textShadowOffset: { width: 0, height: 0 } }}>
          {title}
        </Text>
      </View>
      {children}
    </Flick>
  );
}

export function OutlineLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable role="link" onPress={onPress} className="mt-6 rounded-sm border border-line px-6 py-3.5 active:border-line-strong">
      <Mono className="text-[11px] tracking-[0.24em] text-accent">{label}</Mono>
    </Pressable>
  );
}
