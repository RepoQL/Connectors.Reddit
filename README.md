# Reddit discussions for RepoQL

**What actually fixed it?** The most popular answer to a question about wilting seedlings says to add water. The person who asked came back later.

> The wick was fine. Removing the clear shipping film fixed the drainage.

That sentence is in a reply to an unpopular suggestion. Search can take you straight to the reply, show the suggestion it answers, and tell you whether the archive appears to be missing comments.

## Try it offline

With RepoQL 2.0 or later, run this from a checkout.

```sh
rql connector test connector.ts --fixtures example/suite.json
```

The [example](example/suite.json) is invented. It exercises the host pipeline, SQL and citations without a network request, an account or model calls. It checks that this query finds comment `a3`.

```sql
SELECT title, passage, uri, url
FROM reddit_discussions('shipping film drainage')
LIMIT 5;
```

Read what came before and after. A negative depth is an ancestor. Zero is the matching comment. One is a direct reply.

```sql
SELECT depth, author, body, url
FROM reddit_context('a3')
ORDER BY depth, posted;
```

| Depth | Author | What they said |
| ---: | --- | --- |
| −1 | ash | Check for a blocked capillary wick. |
| 0 | fern | The wick was fine. Removing the clear shipping film fixed the drainage. |
| 1 | elm | The label on mine said 底膜. |

Try `reddit_mentions('底膜')` for literal text or `reddit_followups('p1')` for everything the original poster added. In this example `reddit_coverage` reports four observed replies against five reported. [More questions and queries](help/asking.md)

## Before importing

One import reads one subreddit from [Arctic Shift](https://github.com/ArthurHeitmann/arctic_shift/tree/master/api). The default window covers posts started in the last 30 days and their archived replies. Start smaller on busy communities. A first import or a weekly refresh reads the whole window.

- The connector requests GET access to two archive search endpoints. Requests reveal the subreddit and time range to the archive. No login, local folder, Reddit API key or connector inference grant is required.
- Available titles, bodies, author names, timestamps, scores and reply links are retained. They can contain sensitive information. Selected text goes through your host's embedding service and may incur credits. The connector never asks a model to classify or summarize a thread.
- Check whether you may access, retain and process this material. The [MIT license](LICENSE) covers the software only. A copy in an archive may be outdated or missing edits and deletions. If your application requires prompt deletion or exhaustive coverage, use a source that can provide it.
- Check `rql import schemes` first. An installation serves every workspace under the same user configuration. If another connector owns `reddit://`, leave it in place and use a separate machine or isolated user account for this connector. A new workspace alone still shares the installation. There is no in-place migration.

## Install

Install from the [public feed](https://repoql.github.io/Connectors.Reddit/index.json) or [build the package locally](CONTRIBUTING.md#local-checks). Review the requested grants before accepting. This example starts with seven days. Omit the setting command for the 30-day default.

```sh
rql connector install RepoQL.Connectors.Reddit --source https://repoql.github.io/Connectors.Reddit/index.json
rql connector setting set reddit DAYS=7
rql import reddit://gardening
rql import list
rql host status "reddit://gardening/**"
```

`DAYS` applies to **all imports of this connector** and accepts integers from 1 to 365. Lowering it expires older threads on each import's next successful pass. Check that the import has settled and indexing has finished before judging search. Remove just this import with `rql import remove reddit://gardening`.

## How search works

Every retained reply has a source link and a local symbol. Literal and ranked SQL search use the full available text. Semantic search uses a compact selection from the opening and different branches. Use `reddit_budget` to inspect the actual excerpt sizes by thread. Selection can miss details, so check exact terms and read the underlying conversation before quoting a result.

For questions like “Did the original poster confirm a fix?”, [judge just the follow-ups](help/asking.md#did-the-author-confirm-a-fix) at query time. This optional step uses model requests. Import and ordinary SQL still work without it.

- [Query reference and limits](help/reference.md)
- [Design, budgets and benchmark](docs/design.md)
- [Contributing and release checks](CONTRIBUTING.md)
