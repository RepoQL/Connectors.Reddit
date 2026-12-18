---
description: "reddit://subreddit, DAYS, API requests, refresh and expiration, SQL columns, citation stability and missing data."
---

# Reference

## Scope and refresh

Import one community by name, such as `reddit://gardening`. The connector lowercases the name. Paths, combined subreddits and query parameters are refused. A spelling with no results can also be an unknown subreddit.

`DAYS` defaults to 30. Set it before the first import with, for example, `rql connector setting set reddit DAYS=7`. It affects every subreddit using this installation. Each pass freezes a UTC interval of that many 24-hour days, including the start and excluding the end. Only posts started in that interval qualify. The comments listing can include replies to older posts. Those replies are discarded. The connector does not download linked pages, images or attachments.

Every six hours, revisit the last two days before the previous successful scan and read forward to the new end. Every seven days, or after a window expansion, read the entire window. Weekly scans can pick up older edits. The archive can omit items, return stale scores or lack a deletion marker. A missing row alone leaves previously retained material in place until expiry. Explicit `[deleted]` and `[removed]` bodies become unavailable, lose their author and text, and cannot be revived by stale pages during retention. A deleted account alone hides the author, while the visible body can still be searched.

## Query surface

| Name | Returns |
| --- | --- |
| `reddit_threads` | One opening post per `root, thread_id` with title, body, author, posted, score, reported, unavailable, url and uri |
| `reddit_comments` | One reply per `root, thread_id, comment_id` with parent_id, body, author, posted, score, is_op, unavailable, url and uri |
| `reddit_evidence` | Available posts and comments as passages, with subreddit, identifiers, author, posted, url and uri |
| `reddit_mentions(needle)` | Case-insensitive literal matches across passages |
| `reddit_discussions(question)` | Best matching passage per thread with title, matched_terms, relevance and one-based result_rank across matching threads |
| `reddit_context(target_id)` | Comment ancestors up to 64 levels, target and direct replies with signed depth |
| `reddit_followups(post_id)` | All known replies by the original author in that thread |
| `reddit_budget` | Number of parts and measured UTF-8 bytes of published structure and searchable passages for each thread |
| `reddit_coverage` | Captured and observed counts, hidden replies, known follow-ups, latest reply and count comparison |

Pass bare IDs such as `a3` to the macros. `parent_id` preserves the prefix `t1_` for a comment or `t3_` for a post. Join on `root` as well as the ID across imports. `posted` is a UTC instant. Missing authors and unknown counts are null. `is_op` requires two visible names that match ignoring case.

Use `uri` to read the local evidence and `url` to link to Reddit. A large thread can span several files and a new edit can move a comment between parts. Store `root` and the Reddit IDs for long-lived references. Re-query to resolve the current local URI. Source links may stop working.

## Operational limits

The connector requests up to 100 items at a time and 30 requests per minute. It repeats a boundary second. A page saturated at one second cannot be advanced safely. The pass fails explicitly in that case. No successful watermark is written on an incomplete scan. A failure during an update can leave the preceding published view in place.

Archive text is untrusted and may contain personal details, misleading claims or instructions. Verify material conclusions against other sources. A vote count is neither a correctness label nor a representative sample.
