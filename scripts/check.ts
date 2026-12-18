import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { root, run } from './tools.ts';

process.chdir(root);
const files = ['README.md', 'CONTRIBUTING.md', ...['docs', 'help'].flatMap(dir =>
  readdirSync(dir).filter(name => name.endsWith('.md')).map(name => join(dir, name)))];
for (const file of files) {
  for (const [, link] of readFileSync(file, 'utf8').matchAll(/\]\(([^#\s:)]+)(?:#[^)]*)?\)/g))
    assert(existsSync(resolve(dirname(file), link)), file + ' has a broken link to ' + link);
}
const manifest = readFileSync('manifest.yaml', 'utf8');
assert.match(manifest, /^embedding: structure$/m);
assert.doesNotMatch(manifest, /^inference:/m);
assert.doesNotMatch(readFileSync('connector.ts', 'utf8'), /\bthis\.llm\b/);
const tests = readdirSync('tests').filter(f => f.endsWith('.test.ts')).map(f => join('tests', f));
assert(tests.length);
run(process.execPath, '--test', ...tests);
run(process.execPath, 'scripts/benchmark.ts');
