import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentFromItem, spokenParagraphs } from '../spoken-text.js'

test('a reply is read as its sentences, without what only makes sense on screen', () => {
  assert.deepEqual(spokenParagraphs(`## Bread

Rest the **dough** _overnight_, see
[the guide](https://example.com/a_b) or https://example.com/x.

- [ ] Mix \`flour\` and snake_case
1. Bake

| Day | Heat |
|---|:-:|
| One | 230 |

\`\`\`js
const hidden = 1
\`\`\`

![Loaf](/api/x.png)

---
> Enjoy *it*.`), [
    'Bread', 'Rest the dough overnight, see the guide or', 'Mix flour and snake_case', '1. Bake',
    'Day, Heat', 'One, 230', 'Enjoy it.',
  ])
})

test('addresses in brackets, reference links and footnotes leave only their words', () => {
  assert.deepEqual(spokenParagraphs('See [the docs][1] (https://example.com) now.[^2] Call f() first.\n\n[1]: https://example.com/docs\n[^2]: https://example.com/note'),
    ['See the docs now. Call f first.'])
  assert.deepEqual(spokenParagraphs('[Update]: the fix is live.\n\nRead grid[i][j] and `row[0][1]`.'),
    ['[Update]: the fix is live.', 'Read grid[i][j] and row[0][1].'])
})

test('a fence only ends at its own mark, and an unfinished one stays unread', () => {
  assert.deepEqual(spokenParagraphs('One.\n\n````text\n```\ninner\n```\n````\nTwo.\n```\nrest'), ['One.', 'Two.'])
})

test('selected text and a reply become a document; code alone does not', () => {
  assert.deepEqual(documentFromItem({ kind: 'selection', text: 'Hello.\nThere.' }).segments.map(({ text }) => text), ['Hello. There.'])
  assert.equal(documentFromItem({ kind: 'message', text: 'x = 1', markdown: '```\nx = 1\n```' }), null)
  assert.equal(documentFromItem(undefined), null)
  const long = documentFromItem({ text: Array(20).fill('a'.repeat(4000)).join('\n\n') })
  assert.equal(long.segments.length, 12)
})

test('a reply is read by a voice in its own language, when that is clear', () => {
  const locale = (text) => documentFromItem({ text }).locale
  assert.equal(locale("I'm still on it, and testing the whole loop now."), 'en')
  assert.equal(locale('Der Zug kommt heute später, und ich warte noch auf dem Bahnsteig.'), 'de')
  assert.equal(locale('La riunione è alle dieci, ma non so se il treno arriva in tempo.'), 'it')
  assert.equal(locale('A reunião é às dez, mas não sei se o trem chega a tempo.'), 'pt')
  assert.equal(locale('La reunión es a las diez, pero no sé si el tren llega a tiempo.'), 'es')
  assert.equal(locale('De trein komt vandaag later, en ik wacht nog op het perron.'), 'nl')
  assert.equal(locale('Wat was er in de bus?'), 'nl')
  assert.equal(locale('Il est possible que le train soit en retard, mais la gare est ouverte.'), 'fr')
  assert.equal(locale('Možemo to uraditi sutra, ali prvo da vidimo šta je na stolu.'), '')
  assert.equal(locale('No.'), '')
})
