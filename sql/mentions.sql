-- Literal, case-insensitive substring in every available title, post and reply, including text outside the semantic excerpts. Punctuation, % and _ are literal. Empty input returns no rows.
macro (needle) table
SELECT * FROM reddit_evidence
WHERE length(trim(CAST(needle AS VARCHAR))) > 0
  AND contains(lower(passage), lower(CAST(needle AS VARCHAR)))
ORDER BY posted DESC, uri
