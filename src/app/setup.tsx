import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BackButton,
  Button,
  Checkbox,
  CodeInput,
  Display,
  Field,
  Flick,
  Mono,
  MicButton,
  OutlineLink,
  ScreenBg,
  StatusOverlay,
  Waveform,
  meterBars,
  useTick,
} from '@/components/ui';
import { openSession } from '@/llm/session';
import { useApp } from '@/state/app-store';
import { cn } from '@/theme/cn';

const LABELS = ['PROFILE', 'VOICE', 'PASSCODE'] as const;

const kicker = 'text-[11px] tracking-[0.24em] text-accent';
const lede = 'mt-1 font-saira text-[14px] leading-[22px] text-text-2';
const stepCls = 'flex-1 gap-6';
const footer = 'mt-auto flex-row';

/** 02a · First Launch Setup */
export default function Setup() {
  const insets = useSafeAreaInsets();
  const { createProfile } = useApp();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [local, setLocal] = useState(true);
  const [remember, setRemember] = useState(true);
  const [taken, setTaken] = useState(0);
  const [rec, setRec] = useState(false);
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const tick = useTick(rec, 90);

  useEffect(() => () => clearTimeout(timer.current), []);

  const nm = name.trim();
  const phrases = [`My name is ${nm || '[your name]'}.`, 'Open a new session.', 'The data never lies. People do.'];
  const codeReady = code.length === 6 && confirm.length === 6;
  const mismatch = codeReady && code !== confirm;

  const record = () => {
    if (rec || taken >= 3) return;
    setRec(true);
    // Voice sample capture is simulated in this prototype.
    timer.current = setTimeout(() => {
      setRec(false);
      setTaken((t) => t + 1);
    }, 1800);
  };

  const back = () => {
    clearTimeout(timer.current);
    setRec(false);
    if (step === 1) router.back();
    else setStep((s) => s - 1);
  };

  const finish = () => {
    createProfile({ name: nm, localOnly: local, rememberDetails: remember, passcode: code });
    setStep(4);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-bg">
      <View className="flex-1 overflow-hidden">
        <ScreenBg />
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="grow gap-8 px-6"
          contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}>
          <View className="gap-3">
            <View className="flex-row items-center justify-between">
              {step < 4 && <BackButton onPress={back} label={step === 1 ? 'Back' : 'Previous step'} />}
              <Mono className="tracking-[0.2em]">FIRST LAUNCH · NEW PROFILE</Mono>
            </View>
            <View className="flex-row gap-2">
              {LABELS.map((l, i) => {
                const on = i + 1 <= Math.min(step, 3);
                return (
                  <View key={l} className="flex-1 gap-1.5">
                    <View className={cn('h-0.5', on ? 'bg-accent' : 'bg-line', i + 1 === step && 'glow')} />
                    <Mono className={on ? 'text-text' : 'text-text-3'}>{l}</Mono>
                  </View>
                );
              })}
            </View>
          </View>

          {step === 1 && (
            <Flick key="s1" duration={320} className={stepCls}>
              <View className="gap-2">
                <Mono className={kicker}>NO PROFILE FOUND</Mono>
                <Display>First time here.</Display>
                <Text className={lede}>
                  Amadeus has no record of this device. Create a profile so she can recognize your voice and remember your conversations.
                </Text>
              </View>
              <View className="gap-2">
                <Mono className="tracking-[0.2em]" nativeID="name-label">
                  WHAT SHOULD SHE CALL YOU?
                </Mono>
                <Field
                  value={name}
                  onChangeText={setName}
                  placeholder="Your name"
                  autoComplete="given-name"
                  textContentType="givenName"
                  aria-labelledby="name-label"
                  returnKeyType="next"
                  onSubmitEditing={() => nm && setStep(2)}
                  className="h-12 flex-none px-3.5 text-[17px]"
                />
              </View>
              <View className="gap-1">
                <Checkbox checked={local} onChange={setLocal} label="Keep voice print and memories on this device only." />
                <Checkbox checked={remember} onChange={setRemember} label="Allow Amadeus to remember names, dates and preferences you mention." />
              </View>
              <View className={footer}>
                <Button label="CONTINUE" variant="fill" disabled={!nm} onPress={() => setStep(2)} />
              </View>
            </Flick>
          )}

          {step === 2 && (
            <Flick key="s2" duration={320} className={stepCls}>
              <View className="gap-2">
                <Mono className={kicker}>{`VOICE PRINT · SAMPLE ${Math.min(taken + 1, 3)} / 3`}</Mono>
                <Display className="text-[26px] leading-[32px]">Read the phrase aloud.</Display>
              </View>
              <View className="rounded-sm border border-accent/55 bg-surface p-4 glow-phrase">
                <Text className="font-saira text-[20px] leading-[28px] text-text">“{phrases[Math.min(taken, 2)]}”</Text>
              </View>
              <View className="h-24 justify-between rounded-sm border border-line bg-surface-panel px-4 py-2.5">
                <View className="flex-row justify-between">
                  <Mono>INPUT</Mono>
                  <Mono>{rec ? '● REC' : taken >= 3 ? 'COMPLETE' : 'READY'}</Mono>
                </View>
                <Waveform bars={meterBars(40, rec, tick, 44, 6)} height={48} />
              </View>
              <View aria-hidden className="flex-row justify-center gap-2">
                {[0, 1, 2].map((i) => (
                  <View key={i} className={cn('h-1 w-10', i < taken ? 'bg-accent glow-xs' : 'bg-line')} />
                ))}
              </View>
              <View className="items-center gap-2.5">
                <MicButton active={rec} onPress={record} label={rec ? 'Recording' : 'Record sample'} />
                <Mono className="tracking-[0.2em]">{rec ? 'RECORDING…' : taken >= 3 ? 'ALL SAMPLES CAPTURED' : 'TAP, THEN READ'}</Mono>
              </View>
              <View className={footer}>
                <Button label="CONTINUE" variant="fill" disabled={taken < 3} onPress={() => setStep(3)} />
              </View>
            </Flick>
          )}

          {step === 3 && (
            <Flick key="s3" duration={320} className={stepCls}>
              <View className="gap-2">
                <Mono className={kicker}>FALLBACK PASSCODE</Mono>
                <Display className="text-[26px] leading-[32px]">Set a 6-digit passcode.</Display>
                <Text className={lede}>Used when your voice can&apos;t be verified — a cold, a noisy room, or a bad microphone.</Text>
              </View>
              <View className="gap-4">
                <Mono className="tracking-[0.2em]">PASSCODE</Mono>
                <CodeInput value={code} onChange={setCode} label="Passcode" autoFocus />
              </View>
              <View className="gap-4">
                <Mono className="tracking-[0.2em]">CONFIRM</Mono>
                <CodeInput value={confirm} onChange={setConfirm} label="Confirm passcode" />
                {mismatch && (
                  <Text role="alert" className="font-saira text-[12px] text-accent">
                    Passcodes don&apos;t match.
                  </Text>
                )}
              </View>
              <View className={footer}>
                <Button label="CREATE PROFILE" variant="fill" disabled={!codeReady || mismatch} onPress={finish} />
              </View>
            </Flick>
          )}
        </ScrollView>

        {step === 4 && (
          <StatusOverlay kicker="VOICE PRINT STORED · 3/3" title="PROFILE CREATED">
            <Text className="text-center font-saira text-[15px] text-text-2">Welcome, {nm || 'there'}. She&apos;ll remember you now.</Text>
            <OutlineLink label="OPEN FIRST SESSION →" onPress={openSession} />
          </StatusOverlay>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
