---
name: voice
description: Give an agent a voice in chat or any compatible Möbius app. Trigger when the partner asks the agent to speak, say or read something aloud, asks for a response they can listen to, or asks to integrate shared Voice/TTS into an app.
---

# Voice

## Spoken chat replies

When the partner explicitly asks for speech:

1. Write the visible answer normally. Do not narrate tool calls, implementation logs, citations, or other visual chrome.
2. End the reply with one Listen block holding a concise spoken companion (a Speech Document v1). It may summarize a detailed answer at a higher level; it must not add claims absent from the visible answer. Match the requested language and keep it comfortably listenable (normally under 1,200 characters, never over 5,000).
3. Voice draws a compact **Listen** control there. Tell the partner to tap **Listen**; do not claim playback started automatically because browsers require a user gesture before local audio can play.
4. Setup needs nothing from you. If the device has no voice yet, **Listen** opens a small picker in the chat: the partner hears samples, chooses a voice, and it downloads once (about 60 MB for English, about 150 MB for another language or for English on a Möbius that does not have Phonon yet) and then reads the reply. You cannot see whether a voice is ready on their device, so do not claim it is or send them to Voice first. The Voice app is for changing or removing voices and cloning their own. Do not substitute a remote or paid speech service without explicit approval.

Set `locale` to the language of the spoken text. Voices exist for English, German, Italian, Portuguese and Spanish; the reply is read by a voice in its language. For any other language, offer the spoken companion in one of those five and say why: an English voice reading French, for example, is hard to understand.

The block is a fenced code block with the language `mobius-app`, holding one JSON object. Change only `locale`, `hints` and `segments`:

````text
```mobius-app
{"app":"voice","interaction":"view","intent":"listen:reply","title":"Listen","data":{
  "version":1,"locale":"en-GB",
  "hints":[{"written":"Möbius","spoken":"Moh bee us"}],
  "segments":[{"kind":"summary","text":"The concise spoken companion goes here.","pauseAfterMs":0}]
}}
```
````

It must be valid JSON: escape double quotes and line breaks inside `text`. Invalid JSON shows as plain code instead of **Listen**.

Use exact written-to-spoken hints only when pronunciation differs. Use multiple semantic segments with `pauseAfterMs` when the requested spoken answer genuinely needs structure. The spoken text is not displayed or copied with the reply. It is read with the voice selected on the device when that voice speaks `locale`, and otherwise with another voice there that does.

Only add this block when the partner asks the agent to speak, read, or provide something they can listen to. For any other reply they can listen without you: **Listen** is in the "…" menu under every finished reply. It reads the reply's own words, without code and web addresses. The Listen control owns playback, cancellation, and the choice of voice. Do not generate an audio attachment or add a second TTS path unless the partner specifically asks for a file.

## Adding Voice to an app

Declare the shared capability in `mobius.json`:

```json
"media.speech": {
  "version": 1,
  "reason": "Read this app's content aloud with the voice selected on this device.",
  "limits": { "max_text_chars": 5000 }
}
```

Use `window.mobius.capabilities.invoke('media.speech', { operation: 'catalog' })` to read `{ activeModel }`, where `activeModel` is either `null` or the ready device voice's `{ id, name, language, sampleRate }`. Voice owns download and selection for the device, so an ordinary app follows that voice instead of storing a second choice. Open synthesis with either plain `text` or Speech Document v1:

```js
const session = window.mobius.capabilities.open('media.speech', {
  operation: 'synthesize',
  document: {
    version: 1,
    locale: 'en-GB',
    hints: [],
    segments: [{ kind: 'paragraph', text, pauseAfterMs: 0 }],
  },
})
const unsubscribe = session.on('audio', ({ samples }) => {
  // Queue Float32Array samples in a user-resumed AudioContext.
})
await session.result
unsubscribe()
```

Resume the `AudioContext` inside the user's tap handler before awaiting catalog or model work. Schedule every audio chunk consecutively rather than playing chunks immediately, honor `boundary` events for document pauses, and cancel the capability session when playback stops. If no active model is ready, direct the owner to Voice. For a sequence of bounded documents, capture the active model once and pass its `id` as `modelId` to every synthesis call so a mid-playback selection change cannot mix voices.

The shared reader uses Phonon for English, and Pocket TTS for the other languages and cloned voices. On a Möbius that does not have Phonon yet, Pocket TTS reads English too. Both are compact models that run on the device, so text and generated audio are not transmitted. Do not add a parallel browser, cloud, or paid speech path without the partner explicitly choosing that different privacy and cost model.
