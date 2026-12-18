-- The path to one comment followed by its direct replies. Negative depth means an ancestor. Stops at a missing parent, a repeated ID or 64 levels.
macro (target_id) table
WITH RECURSIVE chain AS (
  SELECT c.*, 0 AS depth, [c.comment_id] AS visited
  FROM reddit_comments c WHERE c.comment_id = CAST(target_id AS VARCHAR)
  UNION ALL
  SELECT p.*, child.depth - 1, list_append(child.visited, p.comment_id)
  FROM chain child JOIN reddit_comments p ON child.root = p.root AND child.thread_id = p.thread_id
    AND child.parent_id = 't1_' || p.comment_id
  WHERE child.depth > -64 AND NOT list_contains(child.visited, p.comment_id)
),
context_rows AS (
  SELECT * EXCLUDE (visited) FROM chain
  UNION ALL
  SELECT c.*, 1 AS depth FROM reddit_comments c JOIN chain t
    ON t.depth = 0 AND c.root = t.root AND c.thread_id = t.thread_id AND c.parent_id = 't1_' || t.comment_id
  WHERE NOT EXISTS (SELECT 1 FROM chain a WHERE a.uri = c.uri)
)
SELECT * FROM context_rows ORDER BY root, thread_id, depth, posted, uri
