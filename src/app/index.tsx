import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Flick, Mono, ScreenBg } from '@/components/ui';
import { GlitchIcon } from '@/components/glitch-icon';
import { APP_ICON, APP_ICON_ASPECT } from '@/constants/assets';
import { accentA } from '@/theme/tokens';

const ICON_W = 232;
const ICON_H = ICON_W / APP_ICON_ASPECT;
/** How long the clean icon holds before moving on to the boot sequence. */
const HOLD_MS = 1800;

/** 01 · Splash — glitch burst resolves into the Amadeus icon, then hands off to boot. */
export default function Splash() {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [revealed, setRevealed] = useState(reduceMotion);

  const reveal = useCallback(() => setRevealed(true), []);
  const next = useCallback(() => router.replace('/boot'), []);

  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(next, HOLD_MS);
    return () => clearTimeout(t);
  }, [revealed, next]);

  return (
    <Pressable
      onPress={next}
      aria-label="Skip intro"
      className="flex-1 overflow-hidden bg-bg px-6"
      style={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}>
      <ScreenBg />

      <View className="flex-1 items-center justify-center gap-6">
        {revealed ? (
          <Flick duration={420} className="items-center gap-6">
            <View style={{ filter: `drop-shadow(0 0 18px ${accentA(0.28)})` }}>
              <Image source={APP_ICON} style={{ width: ICON_W, height: ICON_H }} contentFit="contain" accessibilityLabel="Amadeus app icon" />
            </View>
            <View className="items-center gap-2">
              <Text className="-mr-[14.56px] font-saira-light text-[26px] tracking-[0.56em] text-text">AMADEUS</Text>
              <Mono className="tracking-[0.3em]">MEMORY-INTEGRATED AI SYSTEM</Mono>
            </View>
          </Flick>
        ) : (
          <>
            <GlitchIcon source={APP_ICON} width={ICON_W} height={ICON_H} onDone={reveal} />
            {/* Reserve the wordmark's space so the icon doesn't jump on reveal */}
            <View className="h-[58px]" />
          </>
        )}
      </View>

      <Text className="text-center font-saira text-[10px] tracking-[0.8px] text-text-3">Fan-made concept · not an official product</Text>
    </Pressable>
  );
}
