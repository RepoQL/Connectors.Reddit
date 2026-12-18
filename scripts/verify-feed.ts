import assert from 'node:assert/strict';
import { sha256 } from './tools.ts';

export type Package = { tag: string; version: string; name: string; digest: string };

export async function download(url: string) {
  // Never pass a GitHub token to the package endpoints, including redirects.
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw Error(`${response.status} fetching ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

export async function verifyFeed(base: string, id: string, expected: Package[], get = download) {
  const index = JSON.parse((await get(base + '/index.json')).toString());
  const flat = index.resources.find((r: Record<string, string>) => r['@type'] === 'PackageBaseAddress/3.0.0');
  assert.equal(flat?.['@id'], base + '/flatcontainer/', 'Unexpected NuGet package endpoint');
  const path = flat['@id'] + id.toLowerCase() + '/';
  const { versions } = JSON.parse((await get(path + 'index.json')).toString());
  assert.deepEqual([...versions].sort(), expected.map(p => p.version).sort(), 'Version index differs from releases');
  for (const p of expected) {
    const url = path + p.version + '/' + p.name.toLowerCase();
    assert.equal(sha256(await get(url)), p.digest, 'Unexpected bytes for ' + p.name);
    console.log('Verified', url, p.digest);
  }
}
