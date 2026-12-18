-- One row per retained post. Reported is the archive's comment count at capture. The title and body are the original text when available.
view
SELECT d.root, d.properties->>'subreddit' AS subreddit, d.properties->>'thread' AS thread_id,
       d.properties->>'title' AS title, d.properties->>'body' AS body,
       d.properties->>'author' AS author, CAST(d.properties->>'posted' AS TIMESTAMPTZ) AS posted,
       CAST(d.properties->>'score' AS BIGINT) AS score, CAST(d.properties->>'reported' AS BIGINT) AS reported,
       CAST(d.properties->>'unavailable' AS BOOLEAN) AS unavailable,
       d.properties->>'url' AS url, d.uri
FROM rqlobject_documents d
WHERE d.kind = 'reddit.thread' AND d.uri LIKE 'reddit://%' AND (d.properties->>'thread') IS NOT NULL
