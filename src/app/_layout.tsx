import '../global.css';

import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { Saira_300Light, Saira_400Regular, Saira_500Medium, Saira_600SemiBold } from '@expo-google-fonts/saira';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { CallService } from '@/notify/call-service';
import { AppProvider } from '@/state/app-store';
import { C } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Saira_300Light,
    Saira_400Regular,
    Saira_500Medium,
    Saira_600SemiBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <AppProvider>
      <CallService />
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: C.bg },
          animation: 'fade',
        }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="boot" />
        <Stack.Screen name="model" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="(session)" options={{ gestureEnabled: false }} />
        <Stack.Screen name="memory/[id]" options={{ animation: 'slide_from_right' }} />
      </Stack>
    </AppProvider>
  );
}
