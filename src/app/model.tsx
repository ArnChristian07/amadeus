import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton, Button, Display, Flick, Mono, ProgressLine, ScreenBg } from '@/components/ui';
import {
  cancelDownload,
  deleteModel,
  deviceMemory,
  downloadModel,
  freeDiskBytes,
  isInstalled,
  scanInstalled,
  useEngine,
} from '@/llm/engine';
import { MIN_RAM_GIB, MODEL_LIST, MODELS, formatGB, ramGiB, recommendedModel, type ModelId } from '@/llm/models';
import { cn } from '@/theme/cn';

const kicker = 'text-[11px] tracking-[0.24em] text-accent';
const lede = 'mt-1 font-saira text-[14px] leading-[22px] text-text-2';

/** 07 · Neural model install — pick, download and activate the on-device model. */
export default function ModelScreen() {
  const insets = useSafeAreaInsets();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const engine = useEngine();

  const mem = deviceMemory();
  const ram = ramGiB(mem);
  const rec = recommendedModel(mem);
  const [pick, setPick] = useState<ModelId>(() => engine.modelId ?? rec.id);

  useEffect(() => scanInstalled(), []);

  const m = MODELS[pick];
  const downloading = engine.phase === 'downloading';
  const unsupported = engine.phase === 'unsupported';
  // Cheap synchronous getter; re-read on every engine update so it tracks the download.
  const free = unsupported ? 0 : freeDiskBytes();
  const installed = !unsupported && isInstalled(pick);
  const active = installed && engine.modelId === pick && engine.phase !== 'missing';
  const pct = engine.total ? (engine.received / engine.total) * 100 : 0;
  const lowRam = ram != null && ram < MIN_RAM_GIB;

  const leave = () => {
    if (next === 'call') router.replace('/call');
    else router.back();
  };

  const primary = () => {
    if (active) return leave();
    downloadModel(pick); // also activates an already-installed model
  };

  const remove = () =>
    Alert.alert(`Delete ${m.label}?`, `Frees ${formatGB(m.bytes)}. You can download it again later.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteModel(pick) },
    ]);

  return (
    <View className="flex-1 overflow-hidden bg-bg">
      <ScreenBg />
      <ScrollView
        contentContainerClassName="grow gap-7 px-6"
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}>
        <View className="flex-row items-center justify-between">
          <BackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <Mono className="tracking-[0.2em]">NEURAL MODEL · ON-DEVICE</Mono>
        </View>

        <View className="gap-2">
          <Mono className={kicker}>{active ? 'MODEL ACTIVE' : 'NO MODEL LOADED'}</Mono>
          <Display>{active ? 'She is here.' : 'Install her mind.'}</Display>
          <Text className={lede}>
            Amadeus thinks entirely on this device. Nothing you say leaves the phone. The model is a one-time download — use Wi-Fi.
          </Text>
        </View>

        <View className="flex-row justify-between border-y border-divider py-2.5">
          <Mono>{`DEVICE RAM · ${ram != null ? `${ram.toFixed(1)} GB` : 'UNKNOWN'}`}</Mono>
          <Mono>{`FREE · ${unsupported ? '—' : formatGB(free)}`}</Mono>
        </View>

        {unsupported ? (
          <Text className="font-saira text-[14px] leading-[22px] text-accent">
            On-device inference needs the iOS or Android app. The web preview can&apos;t run a local model.
          </Text>
        ) : (
          <View className="gap-3" role="radiogroup" aria-label="Model">
            {MODEL_LIST.map((x) => {
              const on = x.id === pick;
              const here = isInstalled(x.id);
              return (
                <Pressable
                  key={x.id}
                  role="radio"
                  aria-checked={on}
                  disabled={downloading}
                  onPress={() => setPick(x.id)}
                  className={cn('gap-1.5 rounded-sm border bg-surface p-4', on ? 'border-accent/70 glow-phrase' : 'border-line')}>
                  <View className="flex-row items-center justify-between">
                    <Text className="font-saira-medium text-[17px] text-text">{x.label}</Text>
                    <Mono className={on ? 'text-accent' : undefined}>
                      {engine.modelId === x.id && here ? 'ACTIVE' : here ? 'INSTALLED' : x.id === rec.id ? 'RECOMMENDED' : ''}
                    </Mono>
                  </View>
                  <Mono>{`${x.tag} · ${formatGB(x.bytes)}`}</Mono>
                  <Text className="font-saira text-[13px] leading-[19px] text-text-2">{x.blurb}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {lowRam && (
          <Text className="font-saira text-[13px] leading-[19px] text-accent">
            This device has less RAM than the smallest model comfortably needs. It may close while she is thinking.
          </Text>
        )}

        {downloading && (
          <Flick className="gap-2">
            <View className="flex-row justify-between">
              <Mono className="text-text-2">{`> DOWNLOADING ${MODELS[engine.modelId ?? pick].tag}`}</Mono>
              <Mono className="text-accent">{`${pct.toFixed(1)}%`}</Mono>
            </View>
            <ProgressLine pct={pct} />
            <Mono>{`${formatGB(engine.received)} / ${formatGB(engine.total)}`}</Mono>
          </Flick>
        )}

        {!!engine.error && (
          <Text role="alert" className="font-saira text-[13px] leading-[19px] text-accent">
            {engine.error}
          </Text>
        )}

        {!unsupported && (
          <View className="mt-auto gap-3">
            {downloading ? (
              <View className="flex-row">
                <Button label="CANCEL DOWNLOAD" onPress={cancelDownload} />
              </View>
            ) : (
              <>
                <View className="flex-row">
                  <Button
                    label={active ? (next === 'call' ? 'OPEN SESSION →' : 'DONE') : installed ? 'USE THIS MODEL' : `DOWNLOAD · ${formatGB(m.bytes)}`}
                    variant="fill"
                    onPress={primary}
                  />
                </View>
                {installed && (
                  <View className="flex-row">
                    <Button label="DELETE FROM DEVICE" variant="accent" onPress={remove} />
                  </View>
                )}
              </>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
