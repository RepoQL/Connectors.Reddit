-- Ranked threads with their strongest matching passage. Distinct words count once. Words found in few passages carry more weight. Use reddit_mentions for punctuation or substrings.
macro (question) table
WITH cues AS (
  SELECT list_distinct(regexp_extract_all(lower(CAST(question AS VARCHAR)), '[\p{L}\p{N}_]+')) AS words
),
hits AS (
  SELECT e.uri, len(e.passage) AS chars,
         unnest(list_intersect(words, regexp_extract_all(lower(e.passage), '[\p{L}\p{N}_]+'))) AS word
  FROM reddit_evidence e CROSS JOIN cues
),
weights AS (
  SELECT *, count(*) OVER (PARTITION BY word) AS frequency FROM hits
),
passages AS (
  SELECT uri, list_sort(list(word)) AS matched_terms,
         sum(1.0 / sqrt(frequency)) / (1 + ln(1 + max(chars) / 400.0) * 0.2) AS relevance
  FROM weights GROUP BY uri
),
best AS (
  SELECT e.*, t.title, p.matched_terms, p.relevance
  FROM passages p JOIN reddit_evidence e USING (uri)
  JOIN reddit_threads t ON t.root = e.root AND t.thread_id = e.thread_id
  QUALIFY row_number() OVER (PARTITION BY e.root, e.thread_id ORDER BY p.relevance DESC, e.posted DESC, e.uri) = 1
)
SELECT *, row_number() OVER (ORDER BY relevance DESC, posted DESC, uri) AS result_rank
FROM best ORDER BY result_rank
