import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CallWaveform } from '@/components/call-waveform';
import { CharacterSprite } from '@/components/character-sprite';
import { Clock } from '@/components/clock';
import { ThinkingStreams } from '@/components/thinking-streams';
import { IconHangup, IconKeyboard, IconLog, IconSend } from '@/components/icons';
import { MOODS, type Mood } from '@/constants/moods';
import { AnimatedView, Ctl, Cursor, Field, Flick, MicButton, Mono, ProgressLine, Scanlines } from '@/components/ui';
import { needsLocalLoad, stopGeneration } from '@/llm/brain';
import { ensureLoaded } from '@/llm/engine';
import { MAX_INPUT_CHARS } from '@/llm/persona';
import { onOpener, takeOpener } from '@/notify/calls';
import { useApp, type Reply } from '@/state/app-store';
import { listen, type Listening } from '@/stt/engine';
import { getVoice, isVoiceInstalled, loadVoice, speak as say, stopSpeaking, useVoice, type Utterance } from '@/tts/engine';
import { breathe, reactA, reactB } from '@/theme/animations';
import { cn } from '@/theme/cn';
import { C } from '@/theme/tokens';

type Mode = 'idle' | 'speaking' | 'listening' | 'processing';
type Stage = { label: string; ms: number };

const OPENING: Reply = {
  mood: 'neutral',
  text: 'Connection established. Go ahead — I am listening.',
};

const REACTIONS: Reply[] = [
  { mood: 'annoyed', text: 'Hey — that is my face you are tapping. If this is an experiment, state your variables.' },
  { mood: 'skeptical', text: 'Again? Repeated stimulus gives diminishing returns, you know.' },
  { mood: 'flustered', text: 'Fine. I will count that as a greeting.' },
];

/** How long the greeting waits for the voice to load before falling back to subtitles only. */
const GREETING_WAIT_MS = 5000;

/** After a line finishes, hold the expression this long before relaxing to neutral. */
const MOOD_HOLD_MS = 4000;

/** Said when hold-to-talk ends without any recognized words. */
const MISHEARD: Reply = { mood: 'skeptical', text: 'I did not catch that. Hold the button and speak a little closer.' };

const STT_LANG = { ENGLISH: 'en-US', JAPANESE: 'ja-JP' } as const;

/** 03 · Main Call View */
export default function Call() {
  const insets = useSafeAreaInsets();
  const { height: winH, width: winW } = useWindowDimensions();
  const { addMessage, reply, settings } = useApp();

  // Starts silent: the greeting is spoken once the voice is ready (see below).
  const [mode, setMode] = useState<Mode>('idle');
  const [line, setLine] = useState('');
  const [mood, setMood] = useState<Mood>(OPENING.mood);
  const [chars, setChars] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [draft, setDraft] = useState('');
  const [expr, setExpr] = useState('');
  const [react, setReact] = useState(0);
  const [ri, setRi] = useState(0);
  /** Live speech-to-text transcript while holding to talk. */
  const [heard, setHeard] = useState('');
  /** Smoothed mic loudness 0–1, read by the waveform on its own clock (a ref, so it never re-renders the screen). */
  const level = useRef(0);
  const [userText, setUserText] = useState('');
  const [userChars, setUserChars] = useState(0);
  const [viaVoice, setViaVoice] = useState(true);
  const [stages, setStages] = useState<Stage[]>([]);
  const [stage, setStage] = useState(0);
  const [stageStart, setStageStart] = useState(0);
  const [started, setStarted] = useState(0);
  const [stageTimes, setStageTimes] = useState<string[]>([]);
  /** True while the model is still streaming the current line. */
  const [streaming, setStreaming] = useState(false);

  /** Bumped on every new turn / cancel so late tokens from an abandoned reply are ignored. */
  const turn = useRef({ id: 0 });
  const lastStageAt = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const exprT = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The line being spoken aloud, when the voice is on. It drives the subtitle reveal. */
  const utt = useRef<Utterance | null>(null);
  /** The active hold-to-talk recognizer session (resolves once permission is granted). */
  const mic = useRef<Promise<Listening> | null>(null);
  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const cps = settings.textSpeed;
  const instant = cps >= 80;

  // Per-frame animation (waveform, stage timers) lives in small leaf components with their own
  // clock, so this screen does not re-render ~26×/s. The tab stays mounted behind Log/Memory/Config,
  // so those clocks only run while it is focused.
  const focused = useIsFocused();

  useEffect(() => {
    const turns = turn.current;
    return () => {
      clearTimers();
      clearTimeout(exprT.current);
      turns.id++;
      stopGeneration();
      stopSpeaking();
      mic.current?.then((l) => l.cancel());
    };
  }, []);

  // Keep the voice loaded (and warmed up) while the call is open, so the first reply has no load cost.
  // The bundled voices are English-only, so Japanese replies stay subtitle-only.
  const voiceOn = settings.voice && settings.language !== 'JAPANESE';
  const { voiceId, voicePitch } = settings;
  // `disk` changes when a voice finishes downloading, so a fresh install loads straight away.
  const voice = useVoice();
  const { disk } = voice;
  useEffect(() => {
    if (voiceOn && isVoiceInstalled(voiceId)) loadVoice(voiceId, voicePitch).catch(() => {});
  }, [voiceOn, voiceId, voicePitch, disk]);

  /** Start speaking a new line aloud, if the voice is on and loaded. */
  const startVoice = () => {
    utt.current?.cancel();
    const v = getVoice();
    utt.current = voiceOn && v.loadPhase === 'ready' && v.loadedId === voiceId ? say() : null;
    return utt.current;
  };

  // With the voice on, subtitles follow the audio instead of the typewriter: each phrase
  // appears as it becomes audible, and the line ends when the sound does.
  // Polled on a timer, not driven by `chars`: `revealed()` reads the wall clock, so reacting to
  // our own setChars would chain updates. setChars bails out when the count has not moved.
  useEffect(() => {
    if (mode !== 'speaking' || !utt.current) return;
    const sync = () => {
      const u = utt.current;
      if (!u) return;
      if (!streaming && u.done()) {
        clearInterval(t);
        utt.current = null;
        setChars(line.length);
        setMode('idle');
        return;
      }
      setChars(Math.min(line.length, u.revealed()));
    };
    const t = setInterval(sync, 50);
    sync();
    return () => clearInterval(t);
  }, [mode, streaming, line]);

  // Typewriter for Amadeus' line, paced by Settings → Text speed. While the model is still
  // streaming, catching up to the end of `line` waits for more tokens instead of finishing.
  useEffect(() => {
    if (mode !== 'speaking' || utt.current) return;
    const caught = instant || chars >= line.length;
    if (caught && streaming && chars >= line.length) return;
    const t = setTimeout(
      () => {
        if (caught) {
          setChars(line.length);
          if (!streaming) setMode('idle');
        } else setChars((c) => c + 1);
      },
      caught ? 0 : 1000 / cps,
    );
    return () => clearTimeout(t);
  }, [mode, chars, line, cps, instant, streaming]);

  // Relax back to neutral once she has been idle for a while.
  useEffect(() => {
    if (mode !== 'idle' || mood === 'neutral') return;
    const t = setTimeout(() => setMood('neutral'), MOOD_HOLD_MS);
    return () => clearTimeout(t);
  }, [mode, mood]);

  /** Speak a line with a mood; `badge` also flashes the EXPR // label. */
  const speak = ({ text, mood }: Reply, badge = false) => {
    const u = startVoice();
    u?.feed(text);
    u?.finish();
    setLine(text);
    setChars(0);
    setMood(mood);
    setMode('speaking');
    if (badge) {
      clearTimeout(exprT.current);
      setExpr(`EXPR // ${MOODS[mood].label}`);
      setReact((r) => r + 1);
      exprT.current = setTimeout(() => setExpr(''), 2600);
    }
  };

  // Greeting: wait for the voice so "Connection established" is heard, not just typed.
  // With the voice off, not downloaded, or slow to load, it falls back to subtitles.
  const wantsVoice = voiceOn && isVoiceInstalled(voiceId);
  const voiceSettled = (voice.loadPhase === 'ready' && voice.loadedId === voiceId) || voice.loadPhase === 'error';
  const greeted = useRef(false);
  const [waitedOut, setWaitedOut] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaitedOut(true), GREETING_WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  /** Open with the reason she called; logged so the model knows what it raised. */
  const speakOpener = (o: Reply) => {
    speak(o, true);
    addMessage('ai', o.text, o.mood);
  };
  const greet = useEffectEvent(() => {
    const opener = takeOpener();
    if (opener) return speakOpener(opener);
    // Skip it if the user already started talking, typing or poking.
    if (turn.current.id === 0 && !line) speak(OPENING);
  });
  useEffect(() => {
    if (greeted.current || (wantsVoice && !voiceSettled && !waitedOut)) return;
    greeted.current = true;
    greet();
  }, [wantsVoice, voiceSettled, waitedOut]);
  // Answered a call while this screen was already open: say it now if she isn't mid-turn.
  const answered = useEffectEvent(() => {
    if (!greeted.current) return; // the greeting will pick it up
    const opener = takeOpener();
    if (opener && mode === 'idle') speakOpener(opener);
  });
  useEffect(() => onOpener(answered), []);

  /** Close the current stage (recording its real duration) and start the next one. */
  const advance = useCallback(() => {
    const t = Date.now();
    setStage((s) => s + 1);
    setStageTimes((xs) => xs.concat(((t - lastStageAt.current) / 1000).toFixed(2) + 's'));
    lastStageAt.current = t;
    setStageStart(t);
  }, []);

  /** Abandon the in-flight turn: drop late tokens and stop the model. */
  const abort = () => {
    clearTimers();
    turn.current.id++;
    setStreaming(false);
    stopGeneration();
    utt.current?.cancel();
    utt.current = null;
  };

  /** Run a turn. Voice turns pass the pending transcript, shown as `preview` until it lands. */
  const process = async (input: string | Promise<string>, preview = '') => {
    const voice = typeof input !== 'string';
    abort();
    const id = turn.current.id;
    const stale = () => id !== turn.current.id;
    const needsLoad = needsLocalLoad();
    // `ms` are estimates that only drive the progress sweep; stage times shown are measured.
    const st: Stage[] = [
      ...(voice ? [{ label: 'TRANSCRIBING AUDIO', ms: 700 }] : []),
      ...(needsLoad ? [{ label: 'LOADING NEURAL MODEL', ms: 8000 }] : []),
      { label: 'RECALLING MEMORY', ms: 1500 },
      { label: 'COMPOSING REPLY', ms: 1200 },
    ];
    const now = Date.now();
    setMode('processing');
    setMood('thinking');
    const shown = voice ? preview : input;
    setUserText(shown);
    setUserChars(shown.length);
    setViaVoice(voice);
    setStages(st);
    setStage(0);
    setStarted(now);
    setStageStart(now);
    lastStageAt.current = now;
    setStageTimes([]);
    try {
      let text = voice ? '' : input;
      if (voice) {
        // Wait for the recognizer to finalize the last words spoken before release.
        text = (await input).trim();
        if (stale()) return;
        if (!text) {
          setUserText('');
          setStages([]);
          speak(MISHEARD);
          return;
        }
        setUserText(text);
        setUserChars(text.length);
        advance();
      }
      addMessage('user', text);
      if (needsLoad) {
        await ensureLoaded();
        if (stale()) return;
        advance();
      }
      // RECALLING MEMORY = prompt evaluation; COMPOSING = first token until the line starts.
      let talking = false;
      const out = await reply(text, {
        onFirstToken: () => !stale() && advance(),
        onChunk: (p) => {
          if (stale() || !p.text) return;
          if (!talking) startVoice();
          // Phrases go to TTS as they complete, so speech starts while the model is still writing.
          utt.current?.feed(p.text);
          setLine(p.text);
          setMood(p.mood);
          if (!talking) {
            talking = true;
            setChars(0);
            setStreaming(true);
            setMode('speaking');
          }
        },
      });
      if (stale()) return;
      addMessage('ai', out.text, out.mood);
      if (talking) {
        utt.current?.feed(out.text);
        utt.current?.finish();
        setLine(out.text);
        setMood(out.mood);
        setStreaming(false);
      } else speak(out);
    } catch (e) {
      if (stale()) return;
      setStreaming(false);
      speak({ mood: 'sad', text: `Neural link failure. ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  const cancel = () => {
    abort();
    setMode('idle');
    setMood('neutral');
    setUserText('');
    setStages([]);
  };

  const holdStart = () => {
    abort();
    mic.current?.then((l) => l.cancel());
    setMode('listening');
    setUserText('');
    setHeard('');
    level.current = 0;
    setStages([]);
    const id = turn.current.id;
    mic.current = listen({
      lang: STT_LANG[settings.language],
      onText: setHeard,
      onLevel: (v) => {
        level.current = level.current * 0.5 + v * 0.5;
      },
      onError: (msg) => {
        if (id !== turn.current.id) return;
        mic.current = null;
        speak({ mood: 'sad', text: msg });
      },
    });
  };

  const holdEnd = () => {
    if (mode !== 'listening') return;
    const session = mic.current;
    mic.current = null;
    if (!session) return setMode('idle');
    process(
      session.then((l) => l.stop()),
      heard,
    );
  };

  const send = () => {
    const t = draft.trim();
    if (!t) return;
    setDraft('');
    process(t);
  };

  const poke = () => {
    if (mode === 'processing' || mode === 'listening' || streaming) return;
    setUserText('');
    setRi((n) => n + 1);
    speak(REACTIONS[ri % REACTIONS.length], true);
  };

  /* derived */
  const speaking = mode === 'speaking';
  const listening = mode === 'listening';
  const thinking = mode === 'processing';
  const n = stages.length || 1;
  const curDur = stages[stage]?.ms ?? 1;
  const clockOn = focused && thinking;

  const modeLabel = speaking ? '● SPEAKING' : listening ? '● LISTENING' : thinking ? `PROCESSING ${Math.min(stage + 1, n)}/${n}` : 'STANDBY';
  const shownUser = listening ? heard : userText.slice(0, userChars);
  const showUser = (listening || thinking || speaking) && (listening || !!userText);
  const userTyping = listening || (thinking && viaVoice && stage === 0);
  const userState = listening ? '● LIVE' : thinking && viaVoice && stage === 0 ? 'TRANSCRIBING…' : thinking ? 'SENT' : 'DELIVERED ✓';
  const userStateColor = listening ? 'text-text' : thinking && stage === 0 && viaVoice ? 'text-accent' : 'text-text-3';
  // Design: 660px-tall sprite at top 118 on an 844px screen.
  const spriteH = Math.round(winH * (660 / 844));

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-bg">
      <View className="flex-1 overflow-hidden bg-bg">
        {/* blurred lab backdrop */}
        <View aria-hidden pointerEvents="none" className="absolute inset-0 opacity-90" style={{ filter: 'blur(16px)' }}>
          <View
            className="absolute left-[30px] top-[90px] h-[230px] w-[170px]"
            style={{ backgroundImage: 'linear-gradient(180deg, rgba(170,182,196,0.16), rgba(170,182,196,0.04))' }}
          />
          <View className="absolute -right-10 top-[150px] h-[300px] w-[150px] bg-[rgba(120,130,140,0.07)]" />
          <View className="absolute inset-x-0 top-[470px] h-[60px] bg-[rgba(110,118,128,0.10)]" />
          <View className="absolute left-[60px] top-[380px] h-[50px] w-[70px] bg-accent/6" />
        </View>
        <View
          aria-hidden
          pointerEvents="none"
          className="absolute inset-0"
          style={{ backgroundImage: 'radial-gradient(ellipse 70% 55% at 50% 38%, rgba(7,8,10,0) 0%, rgba(7,8,10,0.55) 70%, rgba(7,8,10,0.9) 100%)' }}
        />

        {/* blue light streams converging on her while she thinks (behind the sprite, so they sink into her) */}
        <ThinkingStreams active={thinking} width={winW} height={winH} target={{ x: winW / 2, y: Math.round(winH * 0.14 + spriteH * 0.3) }} />

        {/* avatar */}
        <View className="absolute inset-x-0 top-[14%] items-center">
          <Pressable role="button" aria-label="Tap Amadeus for a reaction" onPress={poke}>
            <AnimatedView style={breathe}>
              {/* No `key` here: remounting would reset the sprite and skip its mood glitch.
                  Alternating reactA/reactB changes animationName, which restarts the bounce. */}
              <AnimatedView style={react === 0 ? undefined : react % 2 ? reactA : reactB}>
                <CharacterSprite height={spriteH} mode={mode} mood={mood} />
              </AnimatedView>
            </AnimatedView>
          </Pressable>
        </View>

        <Scanlines opacity={0.03} />
        <View
          pointerEvents="none"
          className="absolute inset-x-0 top-0 h-[150px]"
          style={{ backgroundImage: 'linear-gradient(to bottom, rgba(7,8,10,0.92), rgba(7,8,10,0))' }}
        />
        <View
          pointerEvents="none"
          className="absolute inset-x-0 bottom-0 h-[400px]"
          style={{ backgroundImage: 'linear-gradient(to bottom, rgba(7,8,10,0), rgba(7,8,10,0.82) 38%, #07080A 70%)' }}
        />

        {/* status bar */}
        <View className="absolute inset-x-4 gap-1" style={{ top: insets.top + 12 }}>
          <Ctl onPress={() => router.navigate('/log')} aria-label="Open transcript" className="self-end bg-surface/60">
            <IconLog />
          </Ctl>
          {!!expr && (
            <Flick key={expr + react} className="mt-6 self-start border border-accent/50 bg-bg/70 px-2 py-1.5">
              <Mono className="tracking-[0.18em] text-accent">{expr}</Mono>
            </Flick>
          )}
        </View>

        {/* dock */}
        <View className="absolute inset-x-4 gap-4" style={{ bottom: insets.bottom + 16 }}>
          {showUser && (
            <Flick className="max-w-[86%] items-end gap-1 self-end">
              <Mono className="tracking-[0.18em]">
                YOU · <Text className={userStateColor}>{userState}</Text>
              </Mono>
              <View className="rounded-sm border border-line bg-bubble-user/90 px-3 py-2">
                <Text className="font-saira text-[14px] leading-[20px] text-text-muted">
                  {shownUser}
                  {userTyping && <Cursor className="text-text" />}
                </Text>
              </View>
            </Flick>
          )}

          {settings.subtitles && (
            <View
              className={cn(
                'gap-2 rounded-sm border bg-[rgba(10,12,15,0.84)] px-4 py-3 glow-panel',
                thinking ? 'border-accent/45' : 'border-line',
              )}>
              <View className="flex-row justify-between">
                <Mono className="tracking-[0.2em] text-accent">AMADEUS</Mono>
                <Mono className="tracking-[0.2em]">{modeLabel}</Mono>
              </View>
              {!thinking ? (
                <Text aria-live="polite" className="min-h-12 font-saira text-[16px] leading-[24px] text-text">
                  {listening ? 'Listening…' : line.slice(0, chars)}
                  {speaking && <Cursor />}
                </Text>
              ) : (
                <Flick className="gap-1.5">
                  <View role="status" aria-live="polite" className="gap-1.5">
                    {stages.map((st, i) => {
                      const done = i < stage;
                      const active = i === stage;
                      return (
                        <View key={st.label} className="h-5 flex-row items-center gap-2.5">
                          <Mono className={cn('w-2.5 text-[11px] tracking-normal', done || active ? 'text-accent' : 'text-disabled')}>
                            {done ? '■' : active ? '▸' : '·'}
                          </Mono>
                          <Mono className={cn('flex-1 text-[11px] tracking-[0.12em]', done ? 'text-text-2' : active ? 'text-text' : 'text-text-3')}>
                            {st.label + (active ? '…' : '')}
                          </Mono>
                          {done ? (
                            <Mono className="text-[11px] tracking-normal">{stageTimes[i]}</Mono>
                          ) : active ? (
                            <Clock active={clockOn} ms={100}>
                              {(now) => <Mono className="text-[11px] tracking-normal">{(Math.max(0, now - stageStart) / 1000).toFixed(1) + 's'}</Mono>}
                            </Clock>
                          ) : (
                            <Mono className="text-[11px] tracking-normal" />
                          )}
                        </View>
                      );
                    })}
                  </View>
                  <Clock active={clockOn}>
                    {(now) => (
                      <View className="mt-1">
                        <ProgressLine pct={((stage + Math.min(1, Math.max(0, now - stageStart) / curDur)) / n) * 100} />
                      </View>
                    )}
                  </Clock>
                  <View className="flex-row items-center justify-between">
                    <Clock active={clockOn} ms={100}>
                      {(now) => <Mono className="tracking-[0.14em]">{`AWAITING RESPONSE · ${(Math.max(0, now - started) / 1000).toFixed(1)}s`}</Mono>}
                    </Clock>
                    <Pressable role="button" onPress={cancel} hitSlop={10} className="h-8 justify-center">
                      <Mono className="tracking-[0.18em] text-text-2">CANCEL</Mono>
                    </Pressable>
                  </View>
                </Flick>
              )}
            </View>
          )}

          {keyboard ? (
            <Flick className="flex-row gap-2">
              <Field
                value={draft}
                onChangeText={setDraft}
                placeholder="Type a message…"
                aria-label="Message"
                maxLength={MAX_INPUT_CHARS}
                autoFocus
                returnKeyType="send"
                onSubmitEditing={send}
              />
              <Ctl active onPress={send} aria-label="Send">
                <IconSend />
              </Ctl>
            </Flick>
          ) : (
            <View className="px-2">
              <CallWaveform mode={mode} level={level} active={focused} />
            </View>
          )}

          <View className="flex-row items-end justify-between px-6">
            <View className="items-center gap-1.5">
              <Ctl
                active={keyboard}
                aria-label="Toggle keyboard"
                aria-pressed={keyboard}
                onPress={() => setKeyboard((k) => !k)}
                className="size-12 bg-surface/85">
                <IconKeyboard color={keyboard ? C.accent : C.textMuted} />
              </Ctl>
              <Mono>TEXT</Mono>
            </View>
            <View className="items-center gap-1.5">
              <MicButton active={listening} onPressIn={holdStart} onPressOut={holdEnd} label="Hold to talk" translucent glow />
              <Mono className="text-text-2">{listening ? 'RELEASE TO SEND' : thinking ? 'HOLD TO INTERRUPT' : 'HOLD TO TALK'}</Mono>
            </View>
            <View className="items-center gap-1.5">
              <Ctl aria-label="End session" onPress={() => router.replace('/')} className="size-12 bg-surface/85">
                <IconHangup />
              </Ctl>
              <Mono>END</Mono>
            </View>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
