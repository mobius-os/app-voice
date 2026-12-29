# Voice — on-device text-to-speech for Möbius

Give your agent a voice in chat or any compatible app. The same six people
speak English, Dutch, French, German, Italian, Portuguese and Spanish with
[Kyutai Pocket TTS](https://kyutai.org/), entirely on-device (WebAssembly).
It downloads and manages the voice models and exposes a shared speech engine
that other Möbius apps (like News) can read through.

A [Möbius](https://github.com/mobius-os) mini-app. Install it from the in-app
App Store, or by pasting this repo's `mobius.json` manifest URL.

## Requirements

Voice depends on the Möbius platform's on-device speech capabilities
(`device.speech-models`, `media.speech`, `media.microphone.capture`) and the
WebAssembly speech engine. It only runs on a Möbius instance whose platform
provides those. Every model file is verified by SHA-256 before caching. The
models (about 70 MB per language) and voices (about 2 MB each) are hosted as a
Release on this repo.

## Features

- George, Jane, Michael, Anna, Paul and Vera, each in English, Dutch, French,
  German, Italian, Portuguese and Spanish — nothing is sent off your device to synthesize.
- A reply in another language is read by the same person when their voice for
  it is on the device.
- **Listen** — in the "…" menu under a finished chat reply; it reads the reply
  aloud and offers a voice to download if the device has none yet.
- **Copy a voice** — read one line aloud and your own voice speaks every
  language. Copying happens on your device; the recording is kept on your own
  Möbius, so the voice is there on your other devices too.
- One download per language, shared by all of its voices; hear any voice
  before downloading it.
- The voice you choose is the one News, chat replies and other apps read in
  on this device.

## License

MIT. Models and voices by Kyutai, CC BY 4.0; see `THIRD_PARTY_NOTICES.md`.
