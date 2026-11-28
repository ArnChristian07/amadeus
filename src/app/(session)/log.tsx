import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconMic, IconSend } from '@/components/icons';
import { BackButton, Ctl, Field, Flick, Mono, RuleLabel, Scanlines } from '@/components/ui';
import { MAX_INPUT_CHARS } from '@/llm/persona';
import { useApp, type Message } from '@/state/app-store';
import { cn } from '@/theme/cn';
import { C } from '@/theme/tokens';

/** 04 · Chat Log */
export default function Log() {
  const insets = useSafeAreaInsets();
  const { messages, addMessage, reply } = useApp();
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const count = messages.filter((m) => m.who !== 'div').length;
  const data = messages.slice().reverse();

  const send = async () => {
    const text = draft.trim();
    if (!text || thinking) return;
    setDraft('');
    addMessage('user', text);
    setThinking(true);
    try {
      const out = await reply(text);
      addMessage('ai', out.text, out.mood);
    } catch (e) {
      Alert.alert('Neural link failure', e instanceof Error ? e.message : String(e));
    } finally {
      if (mounted.current) setThinking(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-bg">
      <Scanlines opacity={0.022} />
      <View className="flex-row items-center gap-3 border-b border-divider px-4 pb-3" style={{ paddingTop: insets.top + 12 }}>
        <BackButton onPress={() => router.navigate('/call')} label="Back to call" />
        <View className="flex-1 gap-0.5">
          <Text role="heading" className="font-saira-medium text-[18px] tracking-[0.12em] text-text">
            TRANSCRIPT
          </Text>
          <Mono>{`SESSION 0418 · ${count} ENTRIES`}</Mono>
        </View>
      </View>

      <FlatList
        inverted
        data={data}
        keyExtractor={(m) => m.k}
        renderItem={({ item }) => <Row m={item} />}
        contentContainerClassName="gap-4 p-4"
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="interactive"
      />

      {thinking && <Mono className="px-4 pb-2 tracking-[0.2em] text-accent">AMADEUS IS COMPOSING…</Mono>}

      <View className="flex-row gap-2 border-t border-divider bg-surface-bar px-4 py-3">
        <Field value={draft} onChangeText={setDraft} placeholder="Write to Amadeus…" aria-label="Message" maxLength={MAX_INPUT_CHARS} returnKeyType="send" onSubmitEditing={send} />
        <Ctl onPress={() => router.navigate('/call')} aria-label="Switch to voice">
          <IconMic size={18} color={C.textMuted} />
        </Ctl>
        <Ctl active onPress={send} aria-label="Send">
          <IconSend />
        </Ctl>
      </View>
    </KeyboardAvoidingView>
  );
}

function Row({ m }: { m: Message }) {
  if (m.who === 'div') return <RuleLabel label={m.text} />;
  const ai = m.who === 'ai';
  const body = (
    <View className={cn('gap-1', ai ? 'max-w-[84%] items-start self-start' : 'max-w-[78%] items-end self-end')}>
      <Mono className="tracking-[0.14em]">
        {ai ? <Text className="text-accent">AMADEUS</Text> : 'YOU'}
        {` · ${m.t}`}
      </Mono>
      <View
        className={cn(
          'rounded-sm border px-3 py-2.5',
          ai ? 'border-accent/55 bg-surface glow-faint' : 'border-line bg-bubble-user',
        )}>
        <Text className="font-saira text-[15px] leading-[22px] text-text">{m.text}</Text>
      </View>
    </View>
  );
  return m.fresh ? <Flick duration={260}>{body}</Flick> : body;
}
