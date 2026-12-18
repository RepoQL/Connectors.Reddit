# From an archive page to a citation

The two costs to control are how much material reaches embedding and how often it changes. A post with no replies can still be useful. A correction can be unpopular or appear too late for a popularity threshold. Every in-window post qualifies. No topic list, score threshold, language-specific vocabulary or inference call decides what survives.

## Three stages

1. **Fetch** reads two descending listings with the same frozen bounds. A cursor contains the interval, phase, boundary second and retry count. There is no per-thread network fan-out. Writes use post and comment IDs. Unchanged rows leave the thread revision alone. Each changed thread gets a revision before the fetch transaction commits. A successful scan records its end only after expiration.
2. **Analyze** is local bookkeeping. After fetching settles, it follows changed revisions and packs reply keys in stable key order. Each part holds at most 256 replies or 320 KiB of serialized reply rows, whichever fills first. Packing only keys keeps a second copy of the bodies out of the working database. When a thread shrinks or expires, surplus editions are removed.
3. **Render** reads the keys in an edition and publishes a schema 2 RQL object. The first part carries the post. Every reply has a symbol keyed by its Reddit ID. Flat nodes with explicit parents preserve deep discussions and cross-part replies. Body text appears in both readable content and SQL properties, a local storage trade-off that makes exact lookups independent of the embedding budget.

One thread generally produces one file. A new comment can repack a large thread. The host can leave byte-identical files alone. A changed score is visible in the properties and may cause a file rewrite, but cannot change the selected text. The host controls caching and billing.

## What goes to embedding

`embedding: structure` selects at most 960 UTF-8 bytes of authored structure per part. Each part starts with up to 240 bytes of title. The first part reserves up to 250 bytes for the opening before selecting up to four reply passages. If at least 48 bytes remain, the same threshold used for another passage, extend the opening to at most 600 bytes without displacing selected replies. This keeps nearly full excerpts stable. A short acknowledgement or removed reply no longer cuts a 400-byte post short. The reservation includes separators and conservatively counts JSON escapes. The final limit applies to the UTF-8 text. Quote lines and URLs are stripped from this representation only.

Long replies compete in passages of up to 235 UTF-8 bytes. A late correction can win even when the opening is boilerplate. Only one passage per reply can be selected.

Each round scores words that are still missing. Words present in many passages contribute less, long passages receive length normalization, and an already represented branch gets a discount. A known original author gets a modest boost. Time and ID break ties between replies. Within one reply the later passage wins a tie. A correction can still lose to other passages or straddle a cut. Use `reddit_mentions` on the full text for identifiers and `reddit_context` to check the branch.

## Measuring the trade-off

```sh
node scripts/benchmark.ts
```

The benchmark hides an answer-bearing phrase in each of eight synthetic discussions. It compares title-only text, the first 960 bytes, selected passages and raw size. It includes repeated boilerplate, quotation, low scores and several languages. CI requires all eight phrases in the selection, an improvement over the prefix baseline and less than a third of the raw bytes. This is a regression test of what reaches the embedder. It cannot measure semantic ranking or real customer savings.

Run the [ranking test](../tests/integration/retrieval.test.mjs) with `node --test tests/integration/retrieval.test.mjs`. CI runs it on the packaged connector. It uses fourteen invented discussions with overlapping terms. Half the answers follow a long introduction. It checks two things independently.

- For each question, the real `reddit_discussions` macro must rank the correct reply first and return its exact passage, local URI and Reddit permalink. A query with no matching terms must return no rows.
- To isolate what survives selection, a fixed word-overlap scorer ranks three versions of the same threads. It compares full text, selected passages and a prefix limited to the selected byte count for that thread. A tie gets its worst position and a missing result earns zero. Recall at five and ten counts how often the one relevant thread makes the cut. Mean reciprocal rank (MRR) rewards placing it near the top. These measures describe lexical evidence in the excerpts. Semantic search and billed credits require a separate host run.

Sum `structure_bytes` in `reddit_budget` to measure the selection across the current import. Compare it with `passage_bytes` for full text, which includes a newline between each available post title and body.

For 10,000 single-part discussions, the hard ceiling is 9.6 MB of **authored structure** for one cold pass. Count extra parts and subsequent changes separately. UTF-8 bytes do not determine token consumption. For a deployment, measure fresh embedding tokens on a representative sample, then multiply by the host's applicable rate per million tokens. The connector requests zero inference calls.

Before adding a paid enrichment step, compare the same held-out questions on identical imports. Record the rank of the first correct citation, recall at five, failures on exact identifiers, fresh tokens, total credits and refresh cost. Include unanswerable questions and late corrections. Require a reproducible gain in useful citations per credit before enabling any model feature by default.

## Check a hosted pass

Use a dedicated installation. Record the package digest, exact root, `DAYS`, UTC bounds and cache state for each pass. Check `rql import list` for failures and `rql host status "reddit://gardening/**"` for search readiness. The host records OpenTelemetry automatically. Use `watch.connector_open` during a stall and the queries in `help:///connectors/telemetry.md` for completed calls and their operations. Filter by root and the parent call's start time.

Measure the first import and an unchanged refresh separately. Repeat `rql import reddit://gardening` to request another pass. Verify which IDs and bodies actually changed before calling a refresh unchanged. For a single edit, use a controlled source or replay. Never post to a community for a benchmark.

On both builds, use the same questions and source snapshot. With `rql explore drainage --uri-glob "reddit://gardening/**" --question "What stopped water pooling under the tray?"` as the command pattern, record the rank of the first passage that actually answers the question. Follow each citation. Report opening evidence, reply evidence and unanswerable cases separately.

## SQL ranking

`reddit_discussions` tokenizes the available text locally at query time. Each query term contributes once per matching passage, weighted by the inverse square root of the number of matching passages containing it. A mild length penalty favors focused answers. The strongest passage represents its thread. This is a lexical scan over the retained data. Bound the import window on busy communities. A literal lookup is usually simpler for a distinctive phrase, punctuation or writing systems without spaces.
