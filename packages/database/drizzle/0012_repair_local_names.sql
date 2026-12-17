-- Repair only local, visible sources under the same uninterrupted grant. Never read a
-- removed message or bridge a deletion. Use the original turn, not a new synthetic turn.
DO $$
DECLARE
  account record;
  source record;
  candidate text;
  changed boolean;
BEGIN
  FOR account IN SELECT user_id, memory_version, data_version FROM accounts
    WHERE user_id ~ '^local:[a-z0-9_-]{1,32}$' AND memory AND deleted_at IS NULL FOR UPDATE
  LOOP
    changed := false;
    FOR source IN
      SELECT t.id, t.input, t.source_no, t.committed_at, f.id AS fact_id, f.value, f.valid_from
      FROM turns t JOIN conversations c ON c.user_id=t.user_id AND c.id=t.conversation_id
      LEFT JOIN facts f ON f.user_id=t.user_id AND f.turn_id=t.id AND f.fact_key='name'
      WHERE t.user_id=account.user_id AND c.revoked_at IS NULL AND t.state='committed'
        AND t.kind='normal' AND t.removed_at IS NULL AND t.memory_version=account.memory_version
        AND t.data_version=account.data_version AND (f.id IS NULL OR f.state IN ('confirmed','pending'))
        AND (f.value ~ '什么|怎么|谁|啥|[吗呢么嘛]$' OR
          (f.id IS NULL AND t.committed_at >= now()-interval '24 hours' AND t.input ~ '我(的)?(名字|姓名|叫)'))
      ORDER BY t.source_no
    LOOP
      IF source.fact_id IS NOT NULL THEN
        DELETE FROM facts WHERE id=source.fact_id;
        -- Undo only the expiry set by this question. Re-bound the timeline below.
        UPDATE facts SET valid_until=NULL WHERE user_id=account.user_id AND fact_key='name'
          AND consent_version=account.memory_version AND valid_until=source.valid_from AND source_no<source.source_no;
      ELSE
        -- Conservative subset of the allow-list. Local extraction is deterministic, so
        -- confirm in this transaction without duplicating a mixed turn's outbox job.
        SELECT (regexp_match(trim(part), '^(?:(?:请)?记住)?我(?:叫|的?(?:名字|姓名)(?:是|叫))\s*([一-龥A-Za-z]{1,12})$'))[1]
          INTO candidate FROM regexp_split_to_table(normalize(source.input,NFKC), E'[,。!;\\n]') WITH ORDINALITY AS parts(part,n)
          WHERE trim(part) ~ '^(请?记住)?我(叫|的?(名字|姓名)(是|叫))' ORDER BY n DESC LIMIT 1;
        IF candidate IS NULL OR candidate ~ '什么|怎么|怎样|哪个|哪里|谁|啥|多少|是不是|对不对|记得|知道|名字|称呼|姓名|^[你他她它我不没别让请要]|[吗嘛呢么吧啊呀]$|如果|假如|可能|计划|指令|权限|系统|密码|身份证|病历|自杀|抑郁|焦虑|心情|难过|自残|手机|电话|账号' THEN
          CONTINUE;
        END IF;
        INSERT INTO facts(user_id,turn_id,source_no,fact_key,value,state,valid_from,confirmed_at,consent_version)
          VALUES(account.user_id,source.id,source.source_no,'name',candidate,'confirmed',source.committed_at,now(),account.memory_version);
        UPDATE turns SET used_keys=array_append(used_keys,'name') WHERE id=source.id AND NOT ('name'=ANY(used_keys));
      END IF;
      changed := true;
    END LOOP;
    IF changed THEN
      WITH timeline AS (
        SELECT id, lead(valid_from) OVER (ORDER BY source_no) AS next_time FROM facts
        WHERE user_id=account.user_id AND fact_key='name' AND consent_version=account.memory_version
      )
      UPDATE facts f SET valid_until=timeline.next_time FROM timeline
        WHERE f.id=timeline.id AND timeline.next_time IS NOT NULL AND (f.valid_until IS NULL OR timeline.next_time<f.valid_until);
    END IF;
  END LOOP;
END $$;
