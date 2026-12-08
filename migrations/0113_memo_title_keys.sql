-- Also loaded by the desktop SQLite connection. Keep the key calculation
-- correlated to one memo so inserts and range backfills never scan the view.
CREATE VIEW memo_title_keys AS
SELECT m.id, (
  WITH RECURSIVE
  title(t) AS (SELECT lower(coalesce(nullif(m.title, ''), '无标题笔记'))),
  prefix(t, body) AS (
    SELECT t, CASE WHEN substr(t,1,1) IN ('第','（') THEN substr(t,2) ELSE t END FROM title
  ),
  parts(t, n, tail) AS (
    SELECT t, substr(body,1,length(body)-length(ltrim(body,'一二三四五六七八九十0123456789'))),
           ltrim(body,'一二三四五六七八九十0123456789') FROM prefix
  ),
  ordinal(t, tail, value) AS (
    SELECT t, tail, CASE
      WHEN n <> '' AND n NOT GLOB '*[^0-9]*' THEN n
      WHEN length(n)=1 AND instr('一二三四五六七八九十',n)>0 THEN instr('一二三四五六七八九十',n)
      WHEN n GLOB '十[一二三四五六七八九]' THEN 10+instr('一二三四五六七八九',substr(n,2))
      WHEN substr(n,1,2) GLOB '[二三四五六七八九]十' AND (length(n)=2 OR substr(n,3) GLOB '[一二三四五六七八九]')
        THEN 10*instr('一二三四五六七八九',substr(n,1,1))+instr('一二三四五六七八九',substr(n,3,1))*(length(n)=3)
    END FROM parts
  ),
  normalized(s) AS (
    SELECT CASE WHEN value IS NOT NULL AND
      ((substr(t,1,1)='第' AND substr(tail,1,1)='章') OR
       (substr(t,1,1)='（' AND substr(tail,1,1)='）') OR
       (substr(t,1,1) NOT IN ('第','（') AND substr(tail,1,1)='、'))
      THEN value || '.' || substr(tail,2) ELSE t END FROM ordinal
  ),
  -- Consume one leading dotted section at a time. Length before digits
  -- compares arbitrarily large sections without converting to an integer.
  sections(k, digits, tail) AS (
    SELECT '', substr(s,1,length(s)-length(ltrim(s,'0123456789'))), ltrim(s,'0123456789') FROM normalized
    UNION ALL
    SELECT k || '0' || printf('%08d',length(ltrim(digits,'0'))) || ltrim(digits,'0') || '.',
           substr(tail,2,length(tail)-1-length(ltrim(substr(tail,2),'0123456789'))),
           ltrim(substr(tail,2),'0123456789')
    FROM sections WHERE digits<>'' AND tail GLOB '.[0-9]*'
  )
  SELECT k || CASE WHEN digits='' THEN '' ELSE '0' || printf('%08d',length(ltrim(digits,'0'))) || ltrim(digits,'0') END || tail
  FROM sections WHERE digits='' OR tail NOT GLOB '.[0-9]*'
) AS sort_key
FROM memos m;
