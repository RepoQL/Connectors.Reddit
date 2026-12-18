import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadConnector } from './load.mjs';

const { default: Reddit, advance, readPage, startScan, structure, clip, urlFor, BUDGET, LIMIT } =
  await loadConnector('connector.ts', ['advance', 'readPage', 'startScan', 'structure', 'clip', 'urlFor', 'BUDGET', 'LIMIT']);
const { generations: [example] } = JSON.parse(readFileSync('example/suite.json', 'utf8'));
const window = () => startScan(example.clock, 30);
const [posts, replies] = example.interactions.map(({ json, url }: any, i: number) => {
  const kind = i ? 'comments' : 'posts';
  assert.equal(urlFor('seedlab', kind, window()), url);
  return readPage(json.data, kind, 'seedlab', window());
});
const post = posts[0];

test('one subreddit, one canonical root and no path, join, query or fragment', () => {
  const uri = { authority: 'SeedLab', path: [], query: [] };
  assert.equal(Reddit.parse(uri).root, 'reddit://seedlab/');
  for (const authority of ['a+b', '', 'user@example.org', 'a%2Fb', 'a?b', '..', 'a#b', 'a'.repeat(33)])
    assert.throws(() => Reddit.parse({ ...uri, authority }));
  assert.throws(() => Reddit.parse({ ...uri, path: ['comments'] }));
  assert.throws(() => Reddit.parse({ ...uri, query: [['x','y']] }));
});

test('incremental scans overlap and widening reopens the old interval', () => {
  for (const n of [0, NaN, -1, 366, 1.5]) assert.throws(() => startScan(example.clock, n));
  const w = window();
  assert.equal(startScan(example.clock, 30, w).after, w.end - 172801);
  assert.equal(startScan(example.clock, 31, w).after, w.start - 86401);
  assert.equal(startScan(example.clock, 1, w).after, w.end - 86401);
  assert.throws(() => startScan(example.clock, 1, { ...w, end: w.end + 10 }));
});

test('a full page repeats its final second and a saturated second fails closed', () => {
  const s = window();
  advance(s, Array.from({length: LIMIT}, (_, i) => ({posted: s.end - i - 1})));
  assert.equal(s.before, s.end - LIMIT + 1);
  assert.throws(() => advance(s, Array(LIMIT).fill({ posted: s.before - 1 })), /second/);
  advance(s, []);
  assert.equal(s.before, s.end);
  assert.equal(s.phase, 'comments');
});

test('malformed, cross-subreddit and incorrectly ordered pages are never a successful end', () => {
  const s = window(), a = example.interactions[1].json.data[0];
  const read = (p: unknown) => readPage(p, 'comments', 'seedlab', s);
  for (const patch of [{ id: '../a' }, { subreddit: 'other' }, { link_id: 'p1' }, { parent_id: 't3_p2' },
    { created_utc: s.end + 1 }, { created_utc: s.after - 1 }, { body: {} }]) assert.throws(() => read([{ ...a, ...patch }]));
  assert.throws(() => read({ error: 'busy' }));
  assert.throws(() => read([a, a]), /Duplicate/);
  assert.throws(() => read([{...a, id: 'other', created_utc: a.created_utc - 1}, a]), /order/);
});

test('temporary errors resume the same cursor, bounded retries never seal a failed pass', () => {
  const reader = Object.assign(new Reddit(), {
    import: { target: { subreddit: 'seedlab' } }, signal: { aborted: false },
    http: { request() { return { status: 503 }; } },
  });
  const s = window();
  let cursor = JSON.stringify(s);
  for (const wait of [15, 30, 60, 120]) {
    const result = reader.fetch(cursor);
    assert.equal(result.wait, wait);
    cursor = result.cursor;
    assert.equal(JSON.parse(cursor).before, s.before);
  }
  assert.throws(() => reader.fetch(cursor), /503/);
});

test('votes, names, capture times and reply order cannot rewrite the search passage', () => {
  const text = structure(post, replies, true);
  const renamed = (r: any) => ({ ...r, author: 'user_' + r.author, score: -r.score, posted: r.posted + 10 });
  assert.equal(structure(renamed(post), replies.map(renamed).reverse(), true), text);
  assert.match(text, /shipping film/);
  assert(!text.includes(post.author));
});

test('quoted and near-duplicate replies do not crowd out other branches', () => {
  const raw = ['> the old answer was incorrect\nClean the capillary wick first',
    'Clean the capillary wick first please', 'Check the temperature overnight'];
  const result = structure(post, raw.map((body, i) => ({ ...replies[i], body })), true);
  assert.equal(result.split('capillary wick').length, 2);
  assert(!result.includes('incorrect'));
  assert(result.includes('temperature'));
});

test('UTF-8 budget survives adversarial long tokens, quotes and astral characters', () => {
  assert.equal(clip('🌱水', 6), '🌱');
  for (const unit of ['🌱', 'e\u0301', '"\\', '水', 'a', '\r\n']) {
    const text = unit.repeat(4000);
    const excerpt = structure({ ...post, title: text, body: text }, replies, true);
    assert(Buffer.byteLength(excerpt) <= BUDGET);
    assert(excerpt.isWellFormed());
  }
});

test('inclusive source boundaries leave the local interval half-open', () => {
  const s = window(), a = example.interactions[1].json.data[0];
  const rows = [{ ...a, id: 'future', created_utc: s.end }, a, { ...a, id: 'expired', created_utc: s.after }];
  const saved: any[] = [];
  const reader = Object.assign(new Reddit(), {
    import: { target: { subreddit: 'seedlab' } }, signal: { aborted: false },
    http: { request() { return { status: 200, body: { data: rows } }; } },
    save(page: any[]) { saved.push(...page); },
    expire() { return true; },
    db: { put() {} },
  });
  reader.fetch(JSON.stringify({ ...s, phase: 'comments' }));
  assert.deepEqual(saved.map(r => r.id), [a.id]);
  advance(s, Array.from({ length: LIMIT }, (_, i) => ({ posted: s.end - i })));
  assert.equal(s.before, s.end - LIMIT + 1);
});

test('a late correction can win, but one author cannot fill the selection with one reply', () => {
  const long = {
    ...replies[0], body: 'Still working on this. '.repeat(36) +
      'The replacement thermistor was rated for 47 kΩ. That fixed it.',
  };
  const other = { ...replies[1], body: 'A separate issue was corrosion on the plug.' };
  const selected = structure(post, [long, other], true);
  assert.match(selected, /thermistor/);
  assert.match(selected, /corrosion/);
  assert.equal(selected.split('\n').length, 4); // Title, post, one passage per reply.
  assert.equal(selected, structure(post, [other, long], true));
});

test('passage boundaries make progress on unbroken text and preserve astral characters', () => {
  const row = { ...replies[0], body: '𠮷'.repeat(2000) + ' 🌱 ultima modificación' };
  const selected = structure(post, [row], true);
  assert(selected.isWellFormed());
  assert.match(selected, /ultima modificación/);
  assert(Buffer.byteLength(selected) <= BUDGET);
});

test('a longer opening uses only the bytes left by selected replies', () => {
  const lead = { ...post, body: '🌱'.repeat(300) };
  const answers = ['thermistor', 'drainage', 'reservoir'].map((word, i) => ({
    ...replies[i], body: word + ' 水'.repeat(45),
  }));
  const selected = structure(lead, answers, true);
  assert(selected.isWellFormed());
  assert(Buffer.byteLength(selected) <= BUDGET);
  for (const { body } of answers) assert(selected.includes(body));
  assert(Buffer.byteLength(selected.split('\n')[1]) > 250);
  assert(BUDGET - Buffer.byteLength(selected) < 8);
  assert(!structure(lead, answers, false).includes('🌱'));
});

test('a nearly full selection keeps the same opening and all reply passages', () => {
  const lead = { ...post, body: 'a'.repeat(500) };
  const answers = ['alpha', 'beta', 'gamma'].map((word, i) => ({
    ...replies[i], body: word + ' 水'.repeat(53),
  }));
  const selected = structure(lead, answers, true);
  assert.equal(selected.split('\n')[1], 'a'.repeat(250));
  for (const { body } of answers) assert(selected.includes(body));
  assert(BUDGET - Buffer.byteLength(selected) < 48);
});
