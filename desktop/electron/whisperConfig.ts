/**
 * Official pinned whisper.cpp (MIT) binary & Hugging Face ggml-small model configuration.
 * Binaries and models are downloaded on demand to userData/whisper/ and NEVER committed to Git.
 */
export const WHISPER_LICENSE = 'MIT';

export const WHISPER_BINARY_CONFIG = {
  releaseTag: 'b5907',
  assetName: 'whisper-bin-x64.zip',
  url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
  sizeBytes: 9_168_428,
  sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b',
} as const;

export const WHISPER_MODEL_CONFIG = {
  name: 'ggml-small',
  fileName: 'ggml-small.bin',
  repo: 'ggerganov/whisper.cpp',
  revision: '5359861c739e955e79d9a303bcbc70fb988958b1',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.bin',
  sizeBytes: 487_601_967,
  sha256: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
} as const;
