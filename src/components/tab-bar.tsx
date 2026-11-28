import type { BottomTabBarProps } from 'expo-router/tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/theme/tokens';
import { IconCall, IconConfig, IconLog, IconMemory } from './icons';
import { Mono } from './ui';

const TABS: Record<string, { label: string; Icon: typeof IconCall }> = {
  call: { label: 'CALL', Icon: IconCall },
  log: { label: 'LOG', Icon: IconLog },
  memory: { label: 'MEMORY', Icon: IconMemory },
  config: { label: 'CONFIG', Icon: IconConfig },
};

/** Primary nav — mono labels, accent for the active tab. Hidden on the full-bleed call view. */
export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  if (current === 'call') return null;

  return (
    <View
      role="tablist"
      aria-label="Primary"
      className="flex-row border-t border-divider bg-surface-bar px-2 pt-1"
      style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
      {state.routes.map((route, i) => {
        const tab = TABS[route.name];
        if (!tab) return null;
        const focused = state.index === i;
        return (
          <Pressable
            key={route.key}
            role="tab"
            aria-selected={focused}
            onPress={() => {
              if (!focused) navigateToTab(route.key);
            }}
            className="min-h-12 flex-1 items-center justify-center gap-1">
            <tab.Icon color={focused ? C.accent : C.text3} />
            <Mono className={focused ? 'text-accent' : 'text-text-3'}>{tab.label}</Mono>
          </Pressable>
        );
      })}
    </View>
  );
}
