/**
 * Piper (VITS) voices, as prebuilt by sherpa-onnx. Each archive unpacks to a folder named after it
 * with `<name>.onnx`, `tokens.txt` and `espeak-ng-data/`.
 * Index: https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models
 */
const RELEASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models';

export type VoiceSpec = {
  id: string;
  /** Short label for settings. */
  tag: string;
  /** Archive (and extracted folder) name, without `.tar.bz2`. */
  archive: string;
  /** Download size, bytes. */
  bytes: number;
  /** Semitones to shift by default; these base voices sit lower than the character. */
  pitch: number;
  /** Speech rate multiplier. Kurisu talks fast and clipped. */
  speed: number;
};

const voice = (id: string, tag: string, archive: string, mb: number, pitch: number, speed: number): VoiceSpec => ({
  id,
  tag,
  archive,
  bytes: mb * 1e6,
  pitch,
  speed,
});

export const VOICES = {
  hfc: voice('hfc', 'HFC', 'vits-piper-en_US-hfc_female-medium', 67, 1.5, 1.08),
  kristin: voice('kristin', 'KRISTIN', 'vits-piper-en_US-kristin-medium', 67, 1.5, 1.05),
  amy: voice('amy', 'AMY', 'vits-piper-en_US-amy-medium', 67, 1, 1.05),
  ljspeech: voice('ljspeech', 'LJ', 'vits-piper-en_US-ljspeech-medium', 67, 1, 1.05),
} as const satisfies Record<string, VoiceSpec>;

export type VoiceId = keyof typeof VOICES;
export const VOICE_LIST: VoiceSpec[] = Object.values(VOICES);
export const DEFAULT_VOICE: VoiceId = 'hfc';

export const voiceUrl = (v: VoiceSpec) => `${RELEASE}/${v.archive}.tar.bz2`;
