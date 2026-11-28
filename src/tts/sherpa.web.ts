import type { fileModelPath as FileModelPath } from 'react-native-sherpa-onnx';
import type { extractArchive as ExtractArchive } from 'react-native-sherpa-onnx/extraction';
import type { createStreamingTTS as CreateStreamingTTS } from 'react-native-sherpa-onnx/tts';

/** Web stand-in: sherpa-onnx is native-only, so importing it would break the web bundle. */
export type { StreamingTtsEngine, TtsStreamController } from 'react-native-sherpa-onnx/tts';

export const TTS_SUPPORTED = false;

const unavailable = () => {
  throw new Error('On-device voice is only available in the iOS / Android app.');
};

export const fileModelPath: typeof FileModelPath = (path) => ({ type: 'file', path });
export const extractArchive: typeof ExtractArchive = async () => unavailable();
export const createStreamingTTS: typeof CreateStreamingTTS = async () => unavailable();
