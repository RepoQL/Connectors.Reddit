-- Per-thread size of the authored search text, including continuation files. Byte counts are observable inputs, not tokens, cache misses or billed credits.
view
WITH inputs AS (
  SELECT d.root, d.properties->>'thread' AS thread_id, count(*) AS parts,
         sum(octet_length(encode(d.structure)))::BIGINT AS structure_bytes
  FROM rqlobject_documents d
  WHERE d.kind IN ('reddit.thread', 'reddit.continuation') AND d.uri LIKE 'reddit://%'
    AND (d.properties->>'thread') IS NOT NULL
  GROUP BY d.root, d.properties->>'thread'
),
raw_text AS (
  SELECT root, thread_id, sum(octet_length(encode(passage)))::BIGINT AS passage_bytes
  FROM reddit_evidence GROUP BY root, thread_id
)
SELECT i.root, i.thread_id, i.parts, i.structure_bytes, coalesce(r.passage_bytes, 0) AS passage_bytes
FROM inputs i LEFT JOIN raw_text r USING (root, thread_id)
