// Exercise the same bytes that will ship. Every request must match the test kit's offline tape.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const source = JSON.parse(readFileSync('example/suite.json', 'utf8'));

export function run(t, suite) {
  const dir = mkdtempSync(join(tmpdir(), 'reddit-fixtures-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'suite.json');
  writeFileSync(path, JSON.stringify(suite));
  execFileSync(process.env.RQL || 'rql', ['connector', 'test',
    resolve(process.env.REDDIT_MODULE || 'connector.ts'), '--fixtures', path, '--workspace-out', dir + '/out'],
    { stdio: 'inherit' });
  return (part, thread = 'p1') => JSON.parse(readFileSync(
    join(dir, 'out/workspace/threads', thread, part + '.rqlobject'), 'utf8'));
}
