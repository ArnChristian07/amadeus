import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconChevron } from '@/components/icons';
import { Chip, Mono, Scanlines, Tag, Title } from '@/components/ui';
import { ARCHIVE_CAPACITY, useApp, type MemoryTag } from '@/state/app-store';
import { cn } from '@/theme/cn';

const FILTERS = ['ALL', 'NAME', 'DATE', 'PREF', 'EVENT'] as const;
type Filter = (typeof FILTERS)[number];

/** 05a · Memory Archive */
export default function Memory() {
  const insets = useSafeAreaInsets();
  const { memories, archiveCount, capacityPct } = useApp();
  const [filter, setFilter] = useState<Filter>('ALL');

  const entries = filter === 'ALL' ? memories : memories.filter((e) => e.tag === (filter as MemoryTag));
  const filled = Math.round((capacityPct / 100) * 40);

  return (
    <View className="flex-1 bg-bg">
      <Scanlines opacity={0.022} />
      <View className="gap-4 px-4 pb-4" style={{ paddingTop: insets.top + 12 }}>
        <View className="gap-0.5">
          <Mono className="tracking-[0.2em]">MEM.ARCHIVE // LOCAL</Mono>
          <Title>MEMORY ARCHIVE</Title>
        </View>

        <View className="gap-2.5 rounded-sm border border-line bg-surface-panel px-4 py-3">
          <View className="flex-row items-baseline justify-between">
            <Mono className="tracking-[0.2em]">MEMORY CAPACITY</Mono>
            <Mono className="text-[18px] tracking-normal text-accent">{capacityPct.toFixed(1)}%</Mono>
          </View>
          <View aria-hidden className="h-2.5 flex-row gap-0.5">
            {Array.from({ length: 40 }, (_, i) => {
              const on = i < filled;
              return <View key={i} className={cn('flex-1', on ? 'bg-accent' : 'bg-divider', on && i >= filled - 3 && 'glow-xs')} />;
            })}
          </View>
          <View className="flex-row justify-between">
            <Mono className="tracking-[0.12em]">
              {`${archiveCount.toLocaleString('en-US')} / ${ARCHIVE_CAPACITY.toLocaleString('en-US')} ENTRIES`}
            </Mono>
            <Mono className="tracking-[0.12em]">LAST SYNC 08:44</Mono>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          role="radiogroup"
          aria-label="Filter by category"
          className="-mx-4"
          contentContainerClassName="gap-2 px-4 py-1.5">
          {FILTERS.map((f) => (
            <Chip key={f} label={f} on={f === filter} onPress={() => setFilter(f)} />
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={entries}
        keyExtractor={(e) => e.id}
        className="border-t border-divider"
        ListEmptyComponent={<Mono className="p-6 text-center tracking-[0.2em]">NO ENTRIES IN THIS CATEGORY</Mono>}
        renderItem={({ item: e }) => (
          <Pressable
            role="link"
            onPress={() => router.push({ pathname: '/memory/[id]', params: { id: e.id } })}
            className="flex-row gap-3 border-b border-row-divider px-4 py-3.5 active:bg-surface">
            <View className="w-[76px] gap-1.5 pt-0.5">
              <Tag label={e.tag} />
              <Mono className="tracking-normal">#{e.id}</Mono>
            </View>
            <View className="min-w-0 flex-1 gap-1">
              <Text className="font-saira text-[15px] leading-[21px] text-text">{e.text}</Text>
              <Mono className="tracking-[0.08em]">{e.ts}</Mono>
            </View>
            <View className="self-center">
              <IconChevron />
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}
