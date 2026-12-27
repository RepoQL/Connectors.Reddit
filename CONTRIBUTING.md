# Contributing

A change should show which question a reader can answer more reliably or which cost they can avoid. Please use invented discussions in examples, tests and issue reports. Never commit an archive export, credentials or a local import database.

## Local checks

Use Node from [.node-version](.node-version) and RepoQL 2.0 or later. No npm install is required.

```sh
rql connector types
node scripts/check.ts
rql connector test connector.ts --fixtures example/suite.json
rql connector test connector.ts --fixtures suite.json
node --test tests/integration/*.test.mjs
```

The fast tests load the same TypeScript module with a minimal host stub. The other tests run in the real offline connector pipeline. Add a regression to the smallest suitable layer. Keep the [query reference](help/reference.md), [example](example/suite.json) and [design](docs/design.md) in sync.

Commit the connector, docs and SQL before running `node scripts/package.ts`. It checks the Git origin, source commit, package inventory and embedded documentation, then runs all fixtures against the packed module. It builds a temporary local feed, resolves the artifact through the NuGet index and checks its SHA-256 digest before accepting the package. The integration tests generate large synthetic conversations at runtime.

## Release process

The [workflow](.github/workflows/verify.yml) uses the action lock, a pinned Node version and a digest-checked Linux RepoQL binary. Update the lock with `gh actions-lock` when changing action references. Pull requests run read-only checks on isolated runners. No public contribution runs on a maintainer machine.

A maintainer chooses when to release. Enable immutable releases and GitHub Pages via Actions. Merge the reviewed version change to main, then push a matching `v<version>` tag from main. The privileged job verifies ancestry, tag and checksum using the release tooling from main. It attests and publishes the already tested artifact. It never executes connector code.

The feed job verifies every release's immutable flag, digest, checksum and attestation before building the NuGet v3 feed. The first release has the same requirements as every later one. An empty history produces no site. The tag's run then starts a second run on main, which deploys the feed. In that run the anonymous smoke test downloads every version and checks its bytes. If it failed or never started, run the workflow manually on main to rebuild the feed from the existing releases.

The build and feed scripts follow [Connectors.Recall](https://github.com/RepoQL/Connectors.Recall) under the [MIT license](LICENSE).
