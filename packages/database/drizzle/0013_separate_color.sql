-- Split only the two colors the previous extractor could persist. Do not reparse
-- transcripts or reopen an expired interval. Old replies may paraphrase a color
-- without naming it, so preserve their original deletion dependency as well.
WITH moved AS (
  UPDATE facts SET fact_key='color'
  WHERE fact_key='preference' AND value IN ('蓝色','绿色')
  RETURNING user_id, source_no
), first_color AS (
  SELECT user_id, min(source_no) AS source_no FROM moved GROUP BY user_id
)
UPDATE turns t SET used_keys=array_append(t.used_keys,'color')
FROM first_color c WHERE t.user_id=c.user_id AND t.source_no>=c.source_no
  AND t.state='committed' AND 'preference'=ANY(t.used_keys) AND NOT ('color'=ANY(t.used_keys))
  -- An independent preference declaration superseded the old value before generation.
  AND NOT EXISTS (SELECT 1 FROM facts f WHERE f.turn_id=t.id AND f.fact_key='preference'
    AND f.value NOT IN ('蓝色','绿色'));
