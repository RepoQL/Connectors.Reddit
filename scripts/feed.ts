// GitHub Releases is the durable history. Pages is a projection that can be regenerated from scratch.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { cli, output, repository, root, run } from './tools.ts';
import { download, verifyFeed, type Package } from './verify-feed.ts';
import { releaseVersion, verifyChecksum } from './release.ts';

type Release = {
  draft: boolean; immutable: boolean; tag_name: string;
  assets: { name: string; digest: string }[];
};

export function packages(id: string, releases: Release[]): Package[] {
  assert(/^[\w-]+(?:\.[\w-]+)*$/.test(id), 'Invalid package ID');
  const result: Package[] = [];
  for (const release of releases) {
    if (release.draft || !release.tag_name.startsWith('v')) continue;
    const tag = release.tag_name;
    const version = releaseVersion(tag);
    const name = `${id}.${version}.nupkg`;
    const digest = release.assets.find(a => a.name === name)?.digest;
    assert(digest && /^sha256:[0-9a-f]{64}$/.test(digest), 'Missing package or digest for ' + tag);
    assert(release.assets.some(a => a.name === 'SHA256SUMS'), 'Missing checksum for ' + tag);
    assert(release.immutable, 'Refusing mutable release ' + tag);
    assert(!result.some(p => p.version === version), 'Duplicate package version ' + version);
    result.push({ tag, version, name, digest: digest.slice(7) });
  }
  return result;
}

export function site(repo: string) {
  const [owner, project] = repo.split('/');
  return `https://${owner.toLowerCase()}.github.io/${project}`;
}

async function build(repo: string, id: string, expected: Package[]) {
  const base = site(repo);
  const feed = resolve('dist/feed');
  mkdirSync('dist', { recursive: true });
  mkdirSync(feed); // Refuse a stale directory left by a previous build.
  const work = mkdtempSync(resolve('dist/packages-'));
  try {
    for (const p of expected) {
      const url = `https://github.com/${repo}/releases/download/${p.tag}/`;
      const file = join(work, p.name);
      const bytes = await download(url + p.name);
      const sums = (await download(url + 'SHA256SUMS')).toString();
      assert.equal(verifyChecksum(p.name, bytes, sums), p.digest);
      writeFileSync(file, bytes, { flag: 'wx' });
      run('gh', 'attestation', 'verify', file, '--repo', repo,
        '--signer-workflow', repo + '/.github/workflows/verify.yml', '--source-ref', 'refs/tags/' + p.tag);
      run(cli, 'connector', 'publish', file, '--feed', feed, '--url', base);
    }
    await verifyFeed(base, id, expected, async url => readFileSync(join(feed, url.slice(base.length))));
  } finally { rmSync(work, { recursive: true, force: true }); }
}

if (import.meta.main) {
  process.chdir(root);
  const repo = repository();
  const id = readFileSync('manifest.yaml', 'utf8').match(/^  id: ([\w.-]+)$/m)?.[1];
  assert(id, 'Missing package.id');
  const pages = output('gh', 'api', '--paginate', '--slurp', `repos/${repo}/releases?per_page=100`);
  const expected = packages(id, JSON.parse(pages).flat());
  if (process.env.GITHUB_REF_TYPE === 'tag')
    assert(expected.some(p => p.tag === process.env.GITHUB_REF_NAME), 'New release missing from the feed');
  if (!expected.length) {
    console.log('This fork has no published versions yet.');
  } else if (process.argv[2] === 'build') {
    await build(repo, id, expected);
  } else if (process.argv[2] === 'verify') {
    // Allow the CDN time to converge after an atomic Pages deployment.
    for (let attempt = 1; ; attempt++) {
      try { await verifyFeed(site(repo), id, expected); break; }
      catch (error) {
        if (attempt >= 12) throw error;
        console.warn('Waiting for Pages:', String(error));
        await sleep(15_000);
      }
    }
  } else throw Error('Expected build or verify');
}
