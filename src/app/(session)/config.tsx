import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Linking, Pressable, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Image } from 'expo-image';

import { APP_ICON, APP_ICON_ASPECT } from '@/constants/assets';
import { Field, Flick, Mono, Scanlines, Segmented, Switch, Title } from '@/components/ui';
import { useBackend } from '@/llm/brain';
import { useEngine } from '@/llm/engine';
import { GEMINI_CONFIGURED, GEMINI_MODEL } from '@/llm/gemini';
import { MODELS } from '@/llm/models';
import { cleanName, MAX_NAME_CHARS } from '@/llm/persona';
import { ensurePermission, permissionState, type PermissionState } from '@/notify/calls';
import { planCalls } from '@/notify/plan';
import { useApp } from '@/state/app-store';
import { cancelVoiceDownload, deleteVoice, downloadVoice, isVoiceInstalled, useVoice } from '@/tts/engine';
import { TTS_SUPPORTED } from '@/tts/sherpa';
import { VOICES, VOICE_LIST, type VoiceId } from '@/tts/voices';
import { cn } from '@/theme/cn';

const SPEED_MIN = 10;
const SPEED_MAX = 80;
const SPEED_STEP = 5;
/** Semitones. Beyond ~+4 the resample trick starts to sound chipmunky. */
const PITCH_MIN = -2;
const PITCH_MAX = 4;
const PITCH_STEP = 0.5;

const rowLabel = 'font-saira text-[15px] text-text';
const preview = 'rounded-sm border border-line bg-surface p-3';
const previewText = 'font-saira text-[14px] leading-[20px] text-text';

/** 06 · Settings */
export default function Config() {
  const insets = useSafeAreaInsets();
  const { settings, setSetting, capacityPct, wipeMemories } = useApp();
  const engine = useEngine();
  const backend = useBackend();

  const wipe = () =>
    Alert.alert('Wipe all memory?', 'Amadeus will forget everything she has archived. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Wipe', style: 'destructive', onPress: wipeMemories },
    ]);

  return (
    <View className="flex-1 bg-bg">
      <Scanlines opacity={0.022} />
      <View className="gap-0.5 border-b border-divider px-4 pb-3" style={{ paddingTop: insets.top + 12 }}>
        <Mono className="tracking-[0.2em]">SYS.CONFIG</Mono>
        <Title>SETTINGS</Title>
      </View>

      <ScrollView contentContainerClassName="pb-6" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Section label="PROFILE">
          <View className="gap-2 px-4 py-3">
            <Text className={rowLabel} nativeID="name-label">
              Your name
            </Text>
            <Field
              value={settings.userName}
              onChangeText={(v) => setSetting('userName', v)}
              onEndEditing={() => setSetting('userName', cleanName(settings.userName))}
              placeholder="Not set"
              aria-labelledby="name-label"
              autoComplete="given-name"
              textContentType="givenName"
              autoCorrect={false}
              maxLength={MAX_NAME_CHARS}
              returnKeyType="done"
              className="flex-none"
            />
            <Text className="font-saira text-[12px] leading-[18px] text-text-3">
              {settings.userName.trim()
                ? 'What Amadeus calls you.'
                : 'Leave it blank and she will ask. Once you tell her, it is filled in here.'}
            </Text>
          </View>
        </Section>

        <Section label="NEURAL MODEL">
          <Row
            label="Brain"
            value={backend === 'cloud' ? `CLOUD · ${GEMINI_MODEL.toUpperCase()}` : GEMINI_CONFIGURED ? 'LOCAL · OFFLINE' : 'LOCAL'}
          />
          <Row
            label="Model"
            value={`${engine.modelId ? MODELS[engine.modelId].tag : 'NOT INSTALLED'} →`}
            onPress={() => router.push('/model')}
          />
          <Row
            label="Status"
            value={engine.phase === 'ready' ? `${engine.gpu ? 'GPU' : 'CPU'}${engine.tps != null ? ` · ${engine.tps.toFixed(1)} TOK/S` : ''}` : engine.phase.toUpperCase()}
            last
          />
        </Section>

        <Section label="VOICE & LANGUAGE">
          <Row label="Speak replies">
            <Switch label="Speak replies" value={settings.voice} onChange={(v) => setSetting('voice', v)} />
          </Row>
          <Row label="Voice">
            <Segmented
              label="Voice"
              options={VOICE_LIST.map((v) => v.tag)}
              value={VOICES[settings.voiceId].tag}
              onChange={(tag) => {
                const v = VOICE_LIST.find((x) => x.tag === tag);
                if (!v) return;
                setSetting('voiceId', v.id as VoiceId);
                setSetting('voicePitch', v.pitch);
              }}
            />
          </Row>
          <VoiceStatusRow id={settings.voiceId} />
          <View className="gap-1.5 border-b border-row-divider px-4 py-3">
            <View className="flex-row items-baseline justify-between">
              <Text className={rowLabel}>Pitch</Text>
              <Mono className="text-[11px] tracking-[0.08em] text-accent">
                {`${settings.voicePitch > 0 ? '+' : ''}${settings.voicePitch.toFixed(1)} ST`}
              </Mono>
            </View>
            <StepSlider
              label="Voice pitch"
              min={PITCH_MIN}
              max={PITCH_MAX}
              step={PITCH_STEP}
              value={settings.voicePitch}
              onChange={(v) => setSetting('voicePitch', v)}
            />
            <View className="flex-row justify-between">
              <Mono className="tracking-[0.12em]">LOWER</Mono>
              <Mono className="tracking-[0.12em]">HIGHER</Mono>
            </View>
          </View>
          <Row label="Language" last={!(settings.voice && settings.language === 'JAPANESE')}>
            <Segmented label="Language" options={['ENGLISH', 'JAPANESE'] as const} value={settings.language} onChange={(v) => setSetting('language', v)} />
          </Row>
          {settings.voice && settings.language === 'JAPANESE' && (
            <Text className="px-4 py-3 font-saira text-[12px] leading-[18px] text-text-3">
              Voices are English-only, so Japanese replies are shown as subtitles without speech.
            </Text>
          )}
        </Section>

        <Section label="TEXT">
          <View className="gap-1.5 border-b border-row-divider px-4 py-3">
            <View className="flex-row items-baseline justify-between">
              <Text className={rowLabel}>Text speed</Text>
              <Mono className="text-[11px] tracking-[0.08em] text-accent">
                {settings.textSpeed >= SPEED_MAX ? 'INSTANT' : `${settings.textSpeed} CPS`}
              </Mono>
            </View>
            <StepSlider
              label="Text speed"
              min={SPEED_MIN}
              max={SPEED_MAX}
              step={SPEED_STEP}
              value={settings.textSpeed}
              onChange={(v) => setSetting('textSpeed', v)}
            />
            <View className="flex-row justify-between">
              <Mono className="tracking-[0.12em]">SLOW</Mono>
              <Mono className="tracking-[0.12em]">INSTANT</Mono>
            </View>
          </View>
          <Row label="Subtitles" last>
            <Switch label="Subtitles" value={settings.subtitles} onChange={(v) => setSetting('subtitles', v)} />
          </Row>
        </Section>

        <Section label="NOTIFICATIONS">
          <Row label="Style">
            <Segmented
              label="Notification style"
              options={['CALL', 'BANNER', 'SILENT'] as const}
              value={settings.notification}
              onChange={(v) => {
                setSetting('notification', v);
                // Choosing a style that alerts is the moment to ask, not an unprompted dialog later.
                if (v !== 'SILENT') ensurePermission().catch(() => {});
              }}
            />
          </Row>
          <NotifyStatusRows />
          <View className="gap-2 px-4 pb-4 pt-3">
            <Mono className="tracking-[0.2em]">PREVIEW</Mono>
            {settings.notification === 'CALL' && (
              <Flick key="call" className={cn(preview, 'gap-3 border-accent/60 glow-preview')}>
                <View className="flex-row items-center gap-3">
                  <Image source={APP_ICON} style={{ width: 44, height: 44 / APP_ICON_ASPECT }} contentFit="contain" />
                  <View className="flex-1 gap-0.5">
                    <Mono className="tracking-[0.2em] text-accent">● INCOMING SESSION</Mono>
                    <Text className={previewText}>AMADEUS is requesting a connection.</Text>
                  </View>
                </View>
                <View className="flex-row gap-2">
                  <NotifButton label="DECLINE" />
                  <NotifButton label="CONNECT" on />
                </View>
              </Flick>
            )}
            {settings.notification === 'BANNER' && (
              <Flick key="banner" className={cn(preview, 'flex-row items-center gap-3')}>
                <Image source={APP_ICON} style={{ width: 36, height: 36 / APP_ICON_ASPECT }} contentFit="contain" />
                <View className="flex-1 gap-0.5">
                  <Mono>AMADEUS · NOW</Mono>
                  <Text className={previewText}>Reminder: lab report due Friday, 17:00.</Text>
                </View>
              </Flick>
            )}
            {settings.notification === 'SILENT' && (
              <Flick key="silent" className={cn(preview, 'border-dashed bg-transparent')}>
                <Mono>LOGGED TO TRANSCRIPT ONLY · NO ALERT</Mono>
              </Flick>
            )}
          </View>
        </Section>

        <Section label="PRIVACY & DATA">
          <Row label="On-device processing only">
            <Switch label="On-device processing only" value={settings.onDeviceOnly} onChange={(v) => setSetting('onDeviceOnly', v)} />
          </Row>
          <Row label="Memory archive" value={`${capacityPct.toFixed(1)}% →`} onPress={() => router.navigate('/memory')} />
          <Row label="Export transcript & memory" value=".JSON →" onPress={() => {}} />
          <Row label="Wipe all memory" value="IRREVERSIBLE" accent onPress={wipe} last />
        </Section>

        <Section label="ABOUT">
          <Row label="Version" value="0.9.3 · BUILD 0418" />
          <Text className="px-4 py-3 font-saira text-[12px] leading-[18px] text-text-3">
            Developed by AnKurisu. Not an official product and not affiliated with the series&apos; rights holders.
          </Text>
        </Section>
      </ScrollView>
    </View>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Mono className="px-4 pb-2 pt-6 tracking-[0.22em]">{label}</Mono>
      <View className="border-y border-divider bg-surface-bar">{children}</View>
    </>
  );
}

function Row({
  label,
  value,
  onPress,
  accent,
  last,
  children,
}: {
  label: string;
  value?: string;
  onPress?: () => void;
  accent?: boolean;
  last?: boolean;
  children?: ReactNode;
}) {
  const content = (
    <>
      <Text className={cn(rowLabel, accent && 'text-accent')}>{label}</Text>
      {value != null && <Mono className={cn('text-[11px] tracking-[0.08em]', accent ? 'text-accent' : 'text-text-2')}>{value}</Mono>}
      {children}
    </>
  );
  const row = cn('min-h-[52px] flex-row items-center justify-between gap-3 border-b border-row-divider px-4', last && 'border-b-0');
  if (onPress)
    return (
      <Pressable role="button" onPress={onPress} className={cn(row, 'active:bg-surface')}>
        {content}
      </Pressable>
    );
  return <View className={row}>{content}</View>;
}

function NotifButton({ label, on }: { label: string; on?: boolean }) {
  return (
    <View className={cn('h-10 flex-1 items-center justify-center rounded-sm border', on ? 'border-accent bg-accent' : 'border-line bg-transparent')}>
      <Mono className={cn('tracking-[0.2em]', on ? 'text-bg' : 'text-text')}>{label}</Mono>
    </View>
  );
}

/** Permission state and when Amadeus will next call. */
function NotifyStatusRows() {
  const { memories, lastTalk, settings } = useApp();
  const [perm, setPerm] = useState<PermissionState | null>(null);

  const refresh = useCallback(() => {
    permissionState()
      .then(setPerm)
      .catch(() => setPerm('unsupported'));
  }, []);
  // Re-check on return from system settings, and after the style changes (which may prompt).
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh, settings.notification]);

  if (perm === 'unsupported') return <Row label="Permission" value="APP ONLY" />;
  if (settings.notification === 'SILENT') return null;

  const next = planCalls({ userName: settings.userName, memories, lastTalk })[0];
  const when = next
    ? next.at.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).toUpperCase()
    : 'NONE YET';

  return (
    <>
      {perm === 'granted' ? (
        <Row label="Permission" value="ALLOWED" />
      ) : perm === 'denied' ? (
        <Row label="Permission" value="BLOCKED · OPEN SETTINGS →" accent onPress={() => Linking.openSettings()} />
      ) : (
        <Row label="Permission" value="ALLOW →" accent onPress={() => ensurePermission().finally(refresh)} />
      )}
      <Row label="Next call" value={perm === 'granted' ? when : 'NEEDS PERMISSION'} />
    </>
  );
}

/** Download / status row for the selected voice. */
function VoiceStatusRow({ id }: { id: VoiceId }) {
  const voice = useVoice();
  const v = VOICES[id];
  const busy = (voice.phase === 'downloading' || voice.phase === 'extracting') && voice.voiceId === id;
  const otherBusy = (voice.phase === 'downloading' || voice.phase === 'extracting') && voice.voiceId !== id;
  const installed = isVoiceInstalled(id);
  const pct = voice.total > 0 ? Math.floor((voice.received / voice.total) * 100) : 0;

  if (!TTS_SUPPORTED) return <Row label="Voice status" value="APP ONLY" />;
  if (busy)
    return (
      <Row
        label="Voice status"
        value={voice.phase === 'extracting' ? `UNPACKING ${pct}%` : `DOWNLOADING ${pct}% · CANCEL`}
        onPress={voice.phase === 'downloading' ? cancelVoiceDownload : undefined}
      />
    );
  if (installed)
    return (
      <Row
        label="Voice status"
        value={voice.loadedId === id && voice.loadPhase === 'ready' ? 'LOADED · DELETE' : 'INSTALLED · DELETE'}
        onPress={() =>
          Alert.alert(`Delete ${v.tag} voice?`, `Frees ${(v.bytes / 1e6).toFixed(0)} MB. You can download it again later.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => deleteVoice(id) },
          ])
        }
      />
    );
  return (
    <Row
      label="Voice status"
      value={
        voice.phase === 'error' && voice.voiceId === id
          ? 'FAILED · RETRY →'
          : otherBusy
            ? 'WAITING'
            : `DOWNLOAD ${(v.bytes / 1e6).toFixed(0)} MB →`
      }
      accent={voice.phase === 'error' && voice.voiceId === id}
      onPress={otherBusy ? undefined : () => downloadVoice(id)}
    />
  );
}

/** Stepped range input: 1px track, glowing 12×20 thumb. */
function StepSlider({
  label,
  min,
  max,
  step: inc,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  const width = useRef(1);
  const [w, setW] = useState(1);
  const frac = (value - min) / (max - min);

  const setFromX = (x: number) => {
    const f = Math.max(0, Math.min(1, x / width.current));
    const v = Math.round((min + f * (max - min)) / inc) * inc;
    if (v !== value) onChange(v);
  };

  const step = (d: number) => onChange(Math.max(min, Math.min(max, value + d * inc)));

  return (
    <View
      role="slider"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={(e: LayoutChangeEvent) => {
        width.current = e.nativeEvent.layout.width;
        setW(e.nativeEvent.layout.width);
      }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => setFromX(e.nativeEvent.locationX)}
      onResponderMove={(e) => setFromX(e.nativeEvent.locationX)}
      className="h-8 justify-center">
      <View pointerEvents="none" className="h-px bg-line-strong" />
      <View pointerEvents="none" className="absolute h-5 w-3 rounded-xs bg-accent glow-bar" style={{ left: frac * (w - 12) }} />
    </View>
  );
}
