import { Tabs } from 'expo-router';

import { TabBar } from '@/components/tab-bar';
import { C } from '@/theme/tokens';

export default function SessionLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg } }}>
      <Tabs.Screen name="call" />
      <Tabs.Screen name="log" />
      <Tabs.Screen name="memory" />
      <Tabs.Screen name="config" />
    </Tabs>
  );
}
