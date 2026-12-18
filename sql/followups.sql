-- Replies whose author matches the thread starter, oldest first. A follow-up can withdraw an earlier recommendation.
macro (post_id) table
SELECT * FROM reddit_comments
WHERE thread_id = CAST(post_id AS VARCHAR) AND is_op
ORDER BY posted, uri
