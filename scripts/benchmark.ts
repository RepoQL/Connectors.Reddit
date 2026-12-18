// This is an extractive coverage test, not a model-quality or billing measurement.
// For each question, is the answer-bearing phrase available to the embedder?
import assert from 'node:assert/strict';
import { loadConnector } from '../tests/load.mjs';
const { structure, BUDGET, clip } = await loadConnector('connector.ts', ['structure', 'BUDGET', 'clip']);

const cases = [
  ['Glaze cracks after cooling', 'Tried a slower firing.', 'Changing to a low expansion glaze stopped the crazing.', 'low expansion'],
  ['¿Por qué se atasca la puerta?', 'Solo ocurre por la tarde.', 'Al final era la bisagra inferior, no la humedad.', 'bisagra inferior'],
  ['大切な写真が消えた', 'カードは読み込めます。', '非表示アルバムにありました。', '非表示アルバム'],
  ['Replacing a worn bearing', 'The old part is a 6202-2RS.', 'A retaining clip was hidden under the seal.', '6202-2RS'],
  ['No sound after transport', 'My amp lights up.', 'Reseating the loose jumper between preamp and power amp restored both channels.', 'loose jumper'],
  ['Morning frost', 'Should I cover the seedlings?', 'The fleece trapped condensation. Ventilation solved it.', 'condensation'],
  ['Baking at altitude', 'My crumb was dense.', 'I weighed the flour and reduced the proofing time.', 'proofing time'],
  ['Why do I see two moons?', 'This happens only indoors.', 'Opening the double glazed window removed the reflection.', 'double glazed'],
];

export function measure() {
  const totals = { examples: cases.length, titleHits: 0, prefixHits: 0, selectedHits: 0, fullBytes: 0, selectedBytes: 0 };
  for (const [index, [title, body, answer, target]] of cases.entries()) {
    const post = { title, body, author: 'original' };
    const replies = Array.from({ length: 24 }, (_, i) => ({
      id: String(i), posted: i, parent: 't3_a', author: 'visitor', score: 100 - i,
      body: i % 3 === 0 ? '> ' + body + '\nFollowing along.' :
        'I have the same question. Any update on this yet?',
    }));
    replies[22] = { ...replies[22], body: answer, author: index % 2 ? 'visitor' : 'original', score: -3 };
    const full = [title, body, ...replies.map(r => r.body)].join('\n');
    const selected = structure(post, replies, true);
    const bytes = Buffer.byteLength(selected);
    assert(bytes <= BUDGET, title);
    totals.titleHits += Number(title.includes(target));
    totals.prefixHits += Number(clip(full, BUDGET).includes(target));
    totals.selectedHits += Number(selected.includes(target));
    totals.fullBytes += Buffer.byteLength(full);
    totals.selectedBytes += bytes;
  }
  return totals;
}

if (import.meta.main) {
  const result = measure();
  console.table(result);
  assert.equal(result.selectedHits, result.examples);
  assert(result.selectedHits > result.prefixHits);
  assert(result.selectedBytes < result.fullBytes / 3);
}
