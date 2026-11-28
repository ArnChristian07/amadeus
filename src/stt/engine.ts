import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

/** How long `stop()` waits for the recognizer's final result before using what it has. */
const FINALIZE_TIMEOUT_MS = 2500;

export type Listening = {
  /** Stop listening and resolve with the full transcript (may be empty). */
  stop(): Promise<string>;
  /** Drop the session without a result. */
  cancel(): void;
};

type Options = {
  lang: string;
  /** Live transcript, partial words included. */
  onText: (text: string) => void;
  /** Mic loudness, 0 (silent) to 1. */
  onLevel?: (level: number) => void;
  /** A user-facing reason the recognizer failed (permission, no service, …). */
  onError?: (message: string) => void;
};

const join = (a: string, b: string) => [a, b].filter(Boolean).join(' ').trim();

let current: { cancel(): void } | null = null;

/**
 * Hold-to-talk speech-to-text using the platform recognizer (Android SpeechRecognizer,
 * iOS SFSpeechRecognizer, Web Speech API). Starts listening right away; call `stop()`
 * on release to get the final transcript.
 */
export async function listen({ lang, onText, onLevel, onError }: Options): Promise<Listening> {
  current?.cancel();

  // Committed final segments (Android continuous mode emits one per pause) + the live partial.
  let committed = '';
  let partial = '';
  let ended = false;
  let cancelled = false;
  let onEnd: (() => void) | null = null;
  const text = () => join(committed, partial);

  const subs = [
    ExpoSpeechRecognitionModule.addListener('result', (e) => {
      const t = e.results[0]?.transcript?.trim() ?? '';
      if (e.isFinal) {
        committed = join(committed, t);
        partial = '';
      } else partial = t;
      if (!cancelled) onText(text());
    }),
    ExpoSpeechRecognitionModule.addListener('volumechange', (e) => {
      if (!cancelled) onLevel?.(Math.max(0, Math.min(1, e.value / 10)));
    }),
    ExpoSpeechRecognitionModule.addListener('error', (e) => {
      // `no-speech` / `aborted` just mean nothing was said or we cancelled.
      if (cancelled || e.error === 'no-speech' || e.error === 'aborted' || e.error === 'speech-timeout') return;
      onError?.(describe(e.error, e.message));
    }),
    ExpoSpeechRecognitionModule.addListener('end', () => {
      ended = true;
      onEnd?.();
    }),
  ];
  const cleanup = () => {
    subs.forEach((s) => s.remove());
    if (current === session) current = null;
  };

  const session = {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      cleanup();
      if (!ended) ExpoSpeechRecognitionModule.abort();
    },
  };
  current = session;

  const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  if (cancelled) return { stop: async () => '', cancel: () => {} };
  if (!perm.granted) {
    session.cancel();
    onError?.('Microphone access was denied. Enable it in system settings to talk.');
    return { stop: async () => '', cancel: () => {} };
  }
  if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
    session.cancel();
    onError?.('Speech recognition is not available on this device.');
    return { stop: async () => '', cancel: () => {} };
  }

  ExpoSpeechRecognitionModule.start({
    lang,
    interimResults: true,
    // Keep listening through pauses; the user decides when to stop by releasing.
    continuous: true,
    addsPunctuation: true,
    volumeChangeEventOptions: { enabled: !!onLevel, intervalMillis: 100 },
    iosTaskHint: 'dictation',
  });

  return {
    stop: () =>
      new Promise<string>((resolve) => {
        if (cancelled) return resolve('');
        const done = () => {
          clearTimeout(t);
          cleanup();
          cancelled = true;
          resolve(text());
        };
        const t = setTimeout(() => {
          ExpoSpeechRecognitionModule.abort();
          done();
        }, FINALIZE_TIMEOUT_MS);
        if (ended) return done();
        onEnd = done;
        ExpoSpeechRecognitionModule.stop();
      }),
    cancel: session.cancel,
  };
}

function describe(code: string, message: string) {
  switch (code) {
    case 'not-allowed':
      return 'Microphone access was denied. Enable it in system settings to talk.';
    case 'service-not-allowed':
    case 'language-not-supported':
      return 'No speech recognizer for this language is installed on this device.';
    case 'network':
      return 'Speech recognition needs a network connection on this device.';
    case 'audio-capture':
      return 'The microphone is unavailable — another app may be using it.';
    case 'busy':
      return 'The speech recognizer is busy. Try again in a moment.';
    default:
      return message || `Speech recognition failed (${code}).`;
  }
}
