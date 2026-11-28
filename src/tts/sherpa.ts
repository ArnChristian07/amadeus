/** Native binding (iOS / Android). `sherpa.web.ts` stands in on web, where sherpa-onnx can't run. */
export { fileModelPath } from 'react-native-sherpa-onnx';
export { extractArchive } from 'react-native-sherpa-onnx/extraction';
export { createStreamingTTS, type StreamingTtsEngine, type TtsStreamController } from 'react-native-sherpa-onnx/tts';

export const TTS_SUPPORTED = true;
