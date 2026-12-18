---
description: "Find a literal phrase, search a topic, read a reply in context and compare the archive's comment count with the replies present."
---

# Finding evidence in a discussion

## Which posts mention a part number?

```sql
SELECT subreddit, thread_id, comment_id, passage, url
FROM reddit_mentions('6202-2RS')
ORDER BY posted DESC LIMIT 10;
```

The input is a literal substring. Percent signs and underscores work without escaping. A null comment ID means the match is in the post.

## Which threads discuss the same problem?

```sql
SELECT title, matched_terms, passage, thread_id, comment_id, uri
FROM reddit_discussions('seedling tray drainage') LIMIT 5;
```

For paraphrases try RepoQL semantic search over the import's `threads/**` files. The excerpts are a way to locate a discussion. Read the passage or the original comment before relying on it.

## What was the author answering?

```sql
SELECT depth, posted, author, is_op, body, url
FROM reddit_context('a3') ORDER BY depth, posted;
```

This returns comments. Read the post via `reddit_threads` for the opening question. Missing ancestors can shorten the chain. A sibling's advice belongs to a different branch.

## Did the original poster come back?

```sql
SELECT posted, body, url FROM reddit_followups('p1') ORDER BY posted;
```

A later reply may contradict the earlier one. Check the text before describing an outcome.

## Did the author confirm a fix?

Read `reddit_followups` first. If the outcome is ambiguous, use `decide` to flag likely first-hand reports. Replace the example ID and root with a thread you found. Only run this if those replies may be sent to the host's inference service. Requests can cost credits.

```sql
WITH candidates AS (
  SELECT thread_id, comment_id, posted, body, uri, url
  FROM reddit_followups('p1')
  WHERE root = 'reddit://seedlab/' AND NOT unavailable AND length(trim(body)) > 0
  ORDER BY posted DESC, comment_id
  LIMIT 5
)
SELECT comment_id, body, uri, url,
       decide(body, 'Does the author explicitly report that an action solved their own problem?',
              yes := 'They tried it and report success.',
              no := 'Advice, plans, thanks alone, uncertainty, failure or a retraction.',
              max_requests := 5) AS p_fixed
FROM candidates
ORDER BY posted DESC, comment_id;
```

The input is limited to the latest five visible follow-ups. Only their text goes to the model. Keep the rows in time order, including low scores. “I tried it and it worked” can be followed by “It broke again.” Check the branch with `reddit_context(comment_id)` and cite the exact replies. Missing follow-ups leave the outcome unknown.

In `execute`, the same decision can be batched over an array of up to five reply bodies. Match the probabilities to the original rows by position.

```js
repoql.decide(bodies, 'Does the author explicitly report that an action solved their own problem?', {
  yes: 'They tried it and report success.',
  no: 'Advice, plans, thanks alone, uncertainty, failure or a retraction.',
  maxRequests: 5
})
```

## How much of the discussion can I see?

```sql
SELECT subreddit, thread_id, reported, observed, hidden, count_comparison
FROM reddit_coverage WHERE thread_id = 'p1';
```

Counts reflect different capture times. A gap is worth mentioning. Matching counts cannot establish that every reply was captured.

## Which threads contribute the most embedding input?

```sql
SELECT root, thread_id, parts, structure_bytes, passage_bytes
FROM reddit_budget ORDER BY structure_bytes DESC LIMIT 10;
```

This counts UTF-8 bytes across currently published parts. A score-only update can change the file without changing the excerpt. For actual costs, check fresh embedding tokens and credits on your host.
