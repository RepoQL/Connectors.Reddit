import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { cli, sha256 } from './tools.ts';
const file = 'dist/RepoQL.Connectors.Reddit.1.0.0-preview.1.nupkg';
assert.equal(sha256(readFileSync(file)), '01e18ae2e8d13ee6f8c3c671dd25edf3427af183c031e3ba385b988bdd2c746e');
const uri = 'reddit://bookbinding';
function run(...args: string[]) {
  try {
    return execFileSync(cli, args, { encoding: 'utf8', stdio: 'pipe', timeout: 480000 }).trim();
  } catch (err: any) {
    console.error(args[0], err.status, String(err.stderr).slice(-700));
    throw Error('Failed ' + args[0]);
  }
}
function counts() {
  const data = run('query', 'SELECT count(*) AS posts, sum(parts) AS parts, sum(structure_bytes) AS excerpt_bytes, sum(passage_bytes) AS raw_bytes FROM reddit_budget');
  console.log(data);
  console.log(run('query', 'SELECT count(*) AS replies, count(*) FILTER (WHERE is_op) AS op_replies FROM reddit_comments'));
}
console.log(run('connector','install',file,'--allow-host','arctic-shift.photon-reddit.com','--rate','30','--allow-workspace','4096','--setting','DAYS=7','--allow-startup-concept','180388c144d88c6c00f9f466513c67d7690ce45439ef28403e5c8e1513f8c251'));
console.log('Installed');
console.time('first import');
const first = run('import',uri);

console.log(first.slice(0,350));
let stable = 0, last = '';
for (let i = 0; i < 50; i++) {
  await sleep(8500);
  const status = run('import','list');
  if (i % 3 === 0) console.log(status.slice(-1100));
  const n = run('query','SELECT count(*) AS posts FROM reddit_threads').split('\n').at(-1)!;
  const replies = run('query','SELECT count(*) AS replies FROM reddit_comments').split('\n').at(-1)!;
  const pair = n + '/' + replies;
  if (pair !== last) console.log('indexed',pair);
  stable = pair === last && Number(n) > 0 && Number(replies) > 0 ? stable + 1 : 0;
  last = pair;
  if (stable >= 2) break;
}
console.timeEnd('first import');
console.log(run('import','list').slice(-1200));
assert(stable >= 2, 'No stable nonempty index');
counts();
for (const word of ['glue','spine','paper']) {
  console.log(word,run('query',"SELECT count(*) AS literal_hits FROM reddit_mentions('"+word+"')"));
  console.log(word,run('query',"SELECT count(*) AS ranked_threads FROM reddit_discussions('"+word+"')"));
  const lines = run('explore',word,'--uri-glob',uri+'/**','--jsonl');
  console.log(word, 'explore rows', lines.trim().split('\n').filter(Boolean).length);
  assert(lines.length > 0);
}
console.log(run('query',"SELECT count(*) AS nonempty FROM reddit_threads"));
console.log(run('import',uri).slice(0,350));
await sleep(45000);
console.log(run('import','list').slice(-1200));
counts();
