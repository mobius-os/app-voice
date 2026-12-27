# Voice — on-device text-to-speech for Möbius

Give your agent a voice in chat or any compatible app. Voice speaks entirely
on-device (WebAssembly): English with [Gradium Phonon](https://gradium.ai/phonon),
other languages and cloned voices with [Kyutai Pocket TTS](https://kyutai.org/).
It downloads and manages the voice models, lets you clone your own voice, and
exposes a shared speech engine that other Möbius apps (like News) can read
through.

A [Möbius](https://github.com/mobius-os) mini-app. Install it from the in-app
App Store, or by pasting this repo's `mobius.json` manifest URL.

## Requirements

Voice depends on the Möbius platform's on-device speech capabilities
(`device.speech-models`, `media.speech`, `media.microphone.capture`) and the
WebAssembly speech engines. It only runs on a Möbius instance whose platform
provides those; on one that does not have Phonon yet, English keeps using
Pocket TTS. The Phonon model (about 62 MB) comes from Gradium's public Hugging
Face repository at a fixed commit, and the Pocket TTS models (about 141 MB per
language) from a Release on this repo. Every download is verified by SHA-256
before caching.

## Features

- On-device English, German, Italian, Portuguese, and Spanish voices — nothing
  is sent off your device to synthesize.
- **Listen** — in the "…" menu under a finished chat reply; it reads the reply
  aloud and offers a voice to download if the device has none yet.
- **Voice cloning** — record a short sample; your cloned voice is saved to your
  own Möbius instance, so it follows you across devices, and can be the voice
  News and your agent read in.

## License

App source: MIT. The Phonon 31M English model and its voices are licensed
[Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) by Gradium. The Pocket
TTS models are licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) by Kyutai; see
`THIRD_PARTY_NOTICES.md` and `licenses/`.
