import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run, source } from './fixtures.mjs';

const [postPage, commentPage] = source.generations[0].interactions;
const post = postPage.json.data[0];
const end = Date.parse(source.generations[0].clock) / 1000;

// Build each descending page independently. A timestamp tied at the seam must be read twice.
function pages(rows) {
  let before = end;
  const result = [];
  for (;;) {
    const data = rows.filter(r => r.created_utc < before).slice(0, 100);
    result.push({ ...commentPage, url: commentPage.url.replace(/before=\d+$/, 'before=' + before), json: { data } });
    if (data.length < 100) return result;
    const next = data.at(-1).created_utc + 1;
    assert(next < before);
    before = next;
  }
}

test('pagination, a split discussion, a cross-part parent and exact text outside the embedding', t => {
  const count = 263;
  const rows = Array.from({ length: count }, (_, i) => ({
    ...commentPage.json.data[0], id: 'c' + String(i).padStart(3, '0'),
    created_utc: end - 5000 + Math.floor(i / 2),
    body: i === 256 ? 'A long report. '.repeat(90) + '\n> inscription Ω-49%_ on the base' : 'Another reply ' + i,
    parent_id: i === 256 ? 't1_c255' : 't3_p1',
  })).reverse();
  const suite = structuredClone(source);
  const g = suite.generations[0];
  g.name = 'Citation survives a part boundary';
  g.interactions = [{ ...postPage, json: { data: [{ ...post, num_comments: count }] } }, ...pages(rows)];
  g.expect = { views: {
    reddit_threads: { rows: 1 },
    reddit_budget: { rows: 1, contains: [{ thread_id: 'p1', parts: 2 }] },
    reddit_comments: { rows: count },
    reddit_coverage: { contains: [{ observed: count, count_comparison: 'equal' }] },
    "reddit_context('c256')": { rows: 2, contains: [{ depth: -1, comment_id: 'c255' }] },
    "reddit_mentions('Ω-49%_')": { rows: 1, contains: [{ uri: 'reddit://seedlab/threads/p1/1.rqlobject#symbol=c256' }] },
  } };
  const part = run(t, suite);
  const first = part(0), second = part(1);
  assert.equal(first.nodes.length, 256);
  assert.equal(second.nodes.length, count - 256);
  assert(!second.document.structure.includes('Ω-49'));
  for (const obj of [first, second]) assert(Buffer.byteLength(obj.document.structure) <= 960);
});

test('the byte limit can force a split before the reply count limit', t => {
  const suite = structuredClone(source);
  const g = suite.generations[0];
  const rows = Array.from({ length: 40 }, (_, i) => ({ ...commentPage.json.data[0],
    id: 'c' + (100 + i), body: '水'.repeat(3500), parent_id: 't3_p1', created_utc: end - 1000 - i }));
  g.name = 'Keep every code point';
  g.interactions = [postPage, ...pages(rows)];
  g.expect = { views: { reddit_comments: { rows: 40 } } };
  const part = run(t, suite);
  const nodes = [...part(0).nodes, ...part(1).nodes];
  assert.equal(nodes.length, 40);
  assert(nodes.every(n => n.properties.body === rows[0].body));
});

test('a score update changes the visible evidence metadata without changing the embedding text', t => {
  const before = run(t, source)(0);
  const suite = structuredClone(source);
  const update = structuredClone(suite.generations[0]);
  update.name = 'Archive refresh after votes change';
  update.pass = 'incremental';
  update.clock = new Date((end + 21600) * 1000).toISOString();
  for (const page of update.interactions) {
    page.url = page.url.replace(/after=\d+&before=\d+$/, 'after=' + (end - 172801) + '&before=' + (end + 21600));
    for (const row of page.json.data) row.score += 150;
  }
  suite.generations.push(update);
  const after = run(t, suite)(0);
  assert.equal(after.document.structure, before.document.structure);
  assert.equal(after.document.properties.score, before.document.properties.score + 150);
  assert.equal(after.nodes[0].properties.score, before.nodes[0].properties.score + 150);
});

test('a short or removed first reply leaves room for the evidence in the post', t => {
  const suite = structuredClone(source);
  const g = suite.generations[0];
  const body = 'The leaves wilted every evening. '.repeat(10) + 'The capillary obstruction was under the tray.';
  const posts = ['p1', 'p2', 'p3'].map((id, i) => ({ ...post, id, selftext: body, num_comments: i ? 1 : 0 }));
  const replies = ['Thanks!', '[removed]'].map((body, i) => ({
    ...commentPage.json.data[0], id: 'c' + i, parent_id: 't3_p' + (i + 2), link_id: 't3_p' + (i + 2), body,
  }));
  g.interactions = [{ ...postPage, json: { data: posts } }, ...pages(replies)];
  g.expect = { views: { "reddit_mentions('capillary obstruction')": { rows: 3 } } };
  const read = run(t, suite);
  const original = read(0).document.structure;
  assert(original.includes(body));
  assert.equal(read(0, 'p2').document.structure, original + '\nThanks!');
  assert.equal(read(0, 'p3').document.structure, original);
});
