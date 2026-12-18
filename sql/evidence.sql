-- Searchable passages. Each URI identifies the author of that passage. All joins between imports also need root.
view
SELECT root, subreddit, thread_id, NULL::VARCHAR AS comment_id, author, posted,
       concat_ws(chr(10), title, body) AS passage, url, uri
FROM reddit_threads WHERE NOT unavailable
UNION ALL
SELECT root, subreddit, thread_id, comment_id, author, posted, body AS passage, url, uri
FROM reddit_comments WHERE NOT unavailable
