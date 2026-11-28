import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconEdit, IconTrash } from '@/components/icons';
import { BackButton, Button, Flick, Mono, OutlineLink, Scanlines, StatusOverlay, Tag } from '@/components/ui';
import { ARCHIVE_CAPACITY, useApp } from '@/state/app-store';
import { cn } from '@/theme/cn';
import { C } from '@/theme/tokens';

type Mode = 'view' | 'edit' | 'confirm' | 'purged';

/** 05b · Memory Entry */
export default function MemoryEntryScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { memories, updateMemory, purgeMemory, capacityPct } = useApp();
  const entry = memories.find((m) => m.id === id);
  const [mode, setMode] = useState<Mode>('view');
  const [draft, setDraft] = useState(entry?.text ?? '');
  const [purgedPct, setPurgedPct] = useState(0);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/memory'));

  if (!entry && mode !== 'purged') {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-bg">
        <Mono className="tracking-[0.2em]">{`ENTRY #${id} NOT FOUND`}</Mono>
        <OutlineLink label="BACK TO ARCHIVE" onPress={back} />
      </View>
    );
  }

  const links = (entry?.links ?? []).map((l) => memories.find((m) => m.id === l)).filter((m) => m != null);

  const purge = () => {
    purgeMemory(id);
    setPurgedPct(Math.max(0, capacityPct - 100 / ARCHIVE_CAPACITY));
    setMode('purged');
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-bg">
      <Scanlines opacity={0.022} />
      <View className="flex-row items-center gap-3 border-b border-divider px-4 pb-3" style={{ paddingTop: insets.top + 12 }}>
        <BackButton onPress={back} label="Back to archive" />
        <View className="flex-1 gap-0.5">
          <Text role="heading" className="font-saira-medium text-[18px] tracking-[0.12em] text-text">{`ENTRY #${id}`}</Text>
          <Mono>{`MEM.ARCHIVE / ${entry?.tag ?? '—'}`}</Mono>
        </View>
        <View className="border border-line px-2 py-1">
          <Mono>{`${capacityPct.toFixed(1)}% USED`}</Mono>
        </View>
      </View>

      {entry && mode !== 'purged' && (
        <ScrollView
          contentContainerClassName="grow gap-6 px-4 pt-6"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          keyboardShouldPersistTaps="handled">
          <View className="flex-row items-center gap-2">
            <Tag label={entry.tag} />
            <Mono>{mode === 'edit' ? 'EDITING…' : `CONFIDENCE ${entry.confidence.toFixed(2)}`}</Mono>
          </View>

          {mode === 'edit' ? (
            <Flick className="gap-2">
              <Mono className="tracking-[0.2em]" nativeID="mem-label">
                EDIT ENTRY
              </Mono>
              <TextInput
                aria-labelledby="mem-label"
                multiline
                autoFocus
                value={draft}
                onChangeText={setDraft}
                selectionColor={C.accent}
                textAlignVertical="top"
                className="min-h-[120px] rounded-sm border border-accent bg-surface p-3 font-saira text-[17px] leading-[26px] text-text glow-soft"
              />
            </Flick>
          ) : (
            <Text className="font-saira text-[22px] leading-[32px] text-text">{entry.text}</Text>
          )}

          <View className="flex-row flex-wrap rounded-sm border border-line bg-surface-panel">
            <Meta k="RECORDED" v={entry.ts.replace(' · ', ' ')} right bottom />
            <Meta k="SOURCE" v={entry.source} bottom />
            <Meta k="LAST RECALLED" v={entry.lastRecalled} right />
            <Meta k="RECALLS" v={`×${entry.recalls}`} accent />
          </View>

          {links.length > 0 && (
            <View className="gap-2">
              <Mono className="tracking-[0.2em]">LINKED ENTRIES</Mono>
              {links.map((l) => (
                <Pressable
                  key={l.id}
                  role="link"
                  onPress={() => router.replace({ pathname: '/memory/[id]', params: { id: l.id } })}
                  className="min-h-11 flex-row items-center gap-2 rounded-sm border border-divider px-3 active:border-line">
                  <Text numberOfLines={1} className="flex-1 font-saira text-[14px] text-text-muted">
                    #{l.id} · {l.text}
                  </Text>
                  <Text className="text-disabled">→</Text>
                </Pressable>
              ))}
            </View>
          )}

          <View className="mt-auto gap-3">
            {mode === 'confirm' ? (
              <Flick className="gap-3 rounded-sm border border-accent bg-accent/4 px-4 py-3">
                <View role="alert" aria-label="Confirm delete">
                  <Text className="font-saira text-[14px] leading-[20px] text-text">
                    Purge entry #{entry.id}? Amadeus will no longer recall this. This cannot be undone.
                  </Text>
                </View>
                <View className="flex-row gap-2">
                  <Button label="CANCEL" onPress={() => setMode('view')} />
                  <Button label="PURGE" variant="fill" onPress={purge} />
                </View>
              </Flick>
            ) : (
              <View className="flex-row gap-2">
                <Button label="DELETE" icon={(c) => <IconTrash color={c} />} onPress={() => setMode('confirm')} className="bg-surface" />
                <Button
                  label={mode === 'edit' ? 'SAVE' : 'EDIT'}
                  variant="accent"
                  icon={(c) => <IconEdit color={c} />}
                  onPress={() => {
                    if (mode === 'edit') {
                      updateMemory(entry.id, draft.trim() || entry.text);
                      setMode('view');
                    } else {
                      setDraft(entry.text);
                      setMode('edit');
                    }
                  }}
                />
              </View>
            )}
          </View>
        </ScrollView>
      )}

      {mode === 'purged' && (
        <View className="flex-1">
          <StatusOverlay kicker={`#${id} · CAPACITY ${purgedPct.toFixed(1)}%`} title="ENTRY PURGED">
            <OutlineLink label="BACK TO ARCHIVE" onPress={back} />
          </StatusOverlay>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

function Meta({ k, v, right, bottom, accent }: { k: string; v: string; right?: boolean; bottom?: boolean; accent?: boolean }) {
  return (
    <View className={cn('w-1/2 border-divider px-4 py-3', right && 'border-r', bottom && 'border-b')}>
      <Mono>{k}</Mono>
      <Mono className={cn('mt-1 text-[12px] tracking-normal', accent ? 'text-accent' : 'text-text')}>{v}</Mono>
    </View>
  );
}
