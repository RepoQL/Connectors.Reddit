-- One row per archived reply. parent_id is the full Reddit name (t3_ post or t1_ comment). A missing author cannot establish is_op. The URI points directly to the comment.
view
SELECT n.root, d.properties->>'subreddit' AS subreddit, d.properties->>'thread' AS thread_id,
       n.key AS comment_id, n.properties->>'parent' AS parent_id, n.properties->>'body' AS body,
       n.properties->>'author' AS author, CAST(n.properties->>'posted' AS TIMESTAMPTZ) AS posted,
       CAST(n.properties->>'score' AS BIGINT) AS score, CAST(n.properties->>'is_op' AS BOOLEAN) AS is_op,
       CAST(n.properties->>'unavailable' AS BOOLEAN) AS unavailable, n.properties->>'url' AS url, n.uri
FROM rqlobject_nodes n JOIN rqlobject_documents d ON d.id = n.document_id AND d.uri = n.document_uri
WHERE n.kind = 'reddit.comment' AND d.kind IN ('reddit.thread','reddit.continuation') AND d.uri LIKE 'reddit://%'
