import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run, source } from './fixtures.mjs';

// One relevant reply per question. Several discussions share the symptom or the advice.
// The query stays out of the import. All material is invented.
const cases = [
  ['Film transport jam', 'Try new batteries.', 'The transport worked after I replaced the cracked take-up spool.', 'film spool cracked'],
  ['Film looks foggy', 'Check the lens.', 'A light leak at the hinge fogged the film. New seals helped.', 'hinge light leak'],
  ['Light meter always reads zero', 'A fresh battery should fix it.', 'It was corrosion under the meter contacts.', 'meter contacts corrosion'],
  ['Can I wash the filter?', 'Use a soft brush.', 'The coating on the filter dissolved in alcohol.', 'filter coating alcohol'],
  ['Slow drainage in the tray', 'Try drilling more holes.', 'No holes needed. I peeled the shipping film off the tray.', 'tray shipping film'],
  ['Pump runs but water stops', 'Buy a larger pump.', 'The water line was fine. Cleaning the intake filter restored flow.', 'water intake filter'],
  ['Water under my pots', 'Replace the tray.', 'A cotton wick moved the excess water back into the soil.', 'water cotton wick'],
  ['Pump clicks every night', 'Check the intake filter.', 'The pump was quiet after I fitted a non-return valve.', 'pump valve quiet'],
  ['The oven runs cold', 'Try a new seal.', 'A separate oven thermometer showed the thermostat was accurate.', 'oven thermostat accurate'],
  ['My bread has a wet crumb', 'Raise the oven temperature.', 'Cooling the loaf before slicing fixed the gummy crumb.', 'gummy crumb cooling'],
  ['Bread sticks in the tin', 'Try more butter.', 'The loaf came out cleanly with a dusting of rice flour.', 'loaf rice flour'],
  ['Why does the starter smell sharp?', 'Use less flour.', 'A cooler kitchen slowed fermentation and reduced acidity.', 'starter fermentation acidity'],
  ['La puerta se atasca', 'Lija la puerta.', 'Bastó con ajustar la bisagra inferior.', 'puerta bisagra inferior'],
  ['Which bearing fits the pump?', 'I used a sealed bearing.', 'It takes a 6202-2RS bearing, not the larger one.', 'pump 6202-2RS'],
];

// Keep the ranker fixed to isolate what is lost by selection. Ties take the
// worst shared position so fixture order can never rescue an ambiguous hit.
function measure(texts) {
  const tokens = text => new Set(text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);
  const documents = texts.map(tokens);
  const ranks = cases.map(([, , , query], i) => {
    const words = [...tokens(query)];
    const scores = documents.map(document => words.filter(w => document.has(w)).length);
    return scores[i] ? scores.filter(score => score >= scores[i]).length : Infinity;
  });
  const mean = metric => ranks.reduce((total, rank) => total + metric(rank), 0) / ranks.length;
  return {
    bytes: texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0),
    recall5: mean(rank => Number(rank <= 5)),
    recall10: mean(rank => Number(rank <= 10)),
    mrr: mean(rank => 1 / rank),
  };
}

function fixture() {
  const suite = structuredClone(source);
  const g = suite.generations[0];
  const [posts, comments] = g.interactions.map(page => page.json);
  const basePost = posts.data[0], baseReply = comments.data[0];
  posts.data = [];
  comments.data = [];
  g.name = 'Find the exact correction among related discussions';
  const views = {
    "reddit_discussions('zirconium')": { rows: 0 },
    "reddit_mentions('6202-2RS')": { rows: 1, contains: [{ comment_id: 'c13' }] },
  };
  g.expect = { views };
  const full = cases.map(([title, advice, answer, query], i) => {
    const id = 'p' + i, root = 't3_' + id;
    const post = { ...basePost, id, title, selftext: 'What else should I try?', num_comments: 3,
      created_utc: basePost.created_utc - i };
    posts.data.push(post);
    const report = 'I followed the suggestions here over the weekend. ' +
      'The first attempt looked promising, but the same thing happened again the next morning. ' +
      'I went back through my notes to see what I had changed since the last time it worked. ' +
      'A friend brought theirs over so we could compare the two side by side. ';
    const bodies = [advice, '> ' + advice + '\nDid that work?', (i % 2 ? report : '') + answer];
    const parent = 'a' + i, target = 'c' + i;
    for (const [j, body] of bodies.entries()) {
      comments.data.push({ ...baseReply, id: ['a', 'b', 'c'][j] + i, link_id: root,
        parent_id: j ? 't1_' + parent : root, author: j === 2 ? post.author : 'visitor',
        created_utc: baseReply.created_utc - i * 10 + j, body, score: [90, 3, -2][j] });
    }
    views["reddit_discussions('" + query + "')"] = { contains: [{
      result_rank: 1, thread_id: id, comment_id: target, passage: bodies[2],
      uri: 'reddit://seedlab/threads/' + id + '/0.rqlobject#symbol=' + target,
      url: 'https://www.reddit.com/r/seedlab/comments/' + id + '/_/' + target + '/',
    }] };
    return [title, post.selftext, ...bodies].join('\n');
  });
  comments.data.sort((a, b) => b.created_utc - a.created_utc);
  return { suite, full };
}

test('rank relevant threads under the same byte budget and verify every SQL citation', t => {
  const { suite, full } = fixture();
  const read = run(t, suite);
  const selected = full.map((_, i) => read(0, 'p' + i).document.structure);
  const prefix = full.map((text, i) => {
    const size = Buffer.byteLength(selected[i]);
    assert(size <= 960);
    return new TextDecoder().decode(Buffer.from(text).subarray(0, size), { stream: true });
  });
  const metrics = { full: measure(full), prefix: measure(prefix), selected: measure(selected) };
  console.table(metrics);
  assert(metrics.selected.mrr > metrics.prefix.mrr);
  assert(metrics.selected.mrr >= 0.85, 'Lost too many distinguishing terms in late replies');
  assert(metrics.selected.recall5 >= metrics.prefix.recall5);
  assert(metrics.selected.recall10 >= metrics.prefix.recall10);
});
