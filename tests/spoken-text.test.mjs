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
