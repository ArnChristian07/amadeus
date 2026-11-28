import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Flick, Mono, ScreenBg } from '@/components/ui';
import { warmUp } from '@/llm/engine';
import { openSession } from '@/llm/session';
import { cn } from '@/theme/cn';

const STEPS = [
  'INITIALIZING MEMORY',
  'LOADING PERSONALITY MODEL',
  'CALIBRATING VOICE SYNTHESIS',
  'SYNCING NEURAL MAP',
  'ESTABLISHING SECURE CHANNEL',
] as const;

/** Delay between each line popping in. */
const STEP_MS = 320;
/** Pause after the last line before opening the session. */
const HOLD_MS = 500;

/** 02 · System boot — each line pops in and reports OK, then straight into the session. */
export default function Boot() {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const done = step >= STEPS.length;

  // Start pulling the installed model into memory while the boot sequence plays.
  useEffect(() => warmUp(), []);

  useEffect(() => {
    const t = setTimeout(done ? openSession : () => setStep((s) => s + 1), done ? HOLD_MS : STEP_MS);
    return () => clearTimeout(t);
  }, [step, done]);

  return (
    <Pressable
      onPress={openSession}
      aria-label="Skip boot sequence"
      className="flex-1 overflow-hidden bg-bg px-6"
      style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}>
      <ScreenBg />

      <View className="flex-row items-center justify-between">
        <Mono className="tracking-[0.18em]">SYS.BOOT // v0.9.3</Mono>
        <View className="border border-line px-2 py-1">
          <Mono className="tracking-[0.18em]">FAN-MADE CONCEPT</Mono>
        </View>
      </View>

      <View className="mt-8 flex-1 gap-1.5">
        {STEPS.map((label, i) =>
          i <= step ? (
            <Flick key={label} duration={300}>
              <BootLine label={`> ${label}…`} value={i < step ? 'OK' : '…'} active={i === step} />
            </Flick>
          ) : null,
        )}
      </View>

      <Mono>NEURAL SCIENCE INST. · PROTOTYPE</Mono>
    </Pressable>
  );
}

function BootLine({ label, value, active }: { label: string; value: string; active: boolean }) {
  return (
    <View className="flex-row justify-between">
      <Mono className={cn('text-[11px] tracking-normal', active && 'text-text-2')}>{label}</Mono>
      <Mono className={cn('text-[11px] tracking-normal', active ? 'text-accent' : 'text-text')}>{value}</Mono>
    </View>
  );
}
