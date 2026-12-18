-- Compare the archived count with replies actually present. Differences can reflect capture times, deletions or gaps. Equal counts do not imply completeness.
view
WITH counts AS (
  SELECT root, thread_id, count(*) AS observed, count(*) FILTER (WHERE unavailable) AS hidden,
         count(*) FILTER (WHERE is_op) AS followups, max(posted) AS latest_reply
  FROM reddit_comments GROUP BY root, thread_id
)
SELECT t.root, t.subreddit, t.thread_id, t.reported, coalesce(c.observed, 0) AS observed,
       coalesce(c.hidden, 0) AS hidden, coalesce(c.followups, 0) AS followups, c.latest_reply,
       CASE WHEN t.reported IS NULL THEN 'unknown'
            WHEN t.reported > coalesce(c.observed, 0) THEN 'fewer'
            WHEN t.reported < coalesce(c.observed, 0) THEN 'more'
            ELSE 'equal' END AS count_comparison, t.unavailable, t.uri
FROM reddit_threads t LEFT JOIN counts c USING (root, thread_id)
