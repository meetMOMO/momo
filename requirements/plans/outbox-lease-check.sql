-- 单会话、合成数据。验证普通内容任务的续租、完成与授权恢复条件，不包含生产表或迁移。
BEGIN;
CREATE TEMP TABLE user_state (user_id int PRIMARY KEY, data_version int, authorized boolean);
CREATE TEMP TABLE outbox_events (
  id int PRIMARY KEY, user_id int, status text, lease_until timestamptz,
  data_version int, claim_no int, completed_at timestamptz
);
INSERT INTO user_state VALUES (1, 1, true), (2, 2, true), (3, 1, false);
INSERT INTO outbox_events VALUES
  (1, 1, 'processing', now() - interval '1 minute', 1, 1, NULL), -- 已过期，尚未回收
  (2, 2, 'processing', now() + interval '1 hour',   1, 1, NULL), -- 删除后用户版本已变
  (3, 1, 'done',       now() + interval '1 hour',   1, 1, now()), -- 重复完成
  (4, 3, 'processing', now() + interval '1 hour',   1, 1, NULL), -- 已撤权
  (5, 1, 'processing', now() + interval '1 hour',   1, 1, NULL), -- 有效对照
  (6, 1, 'processing', now() + interval '1 hour',   1, 2, NULL); -- 同一截止时间，已重新领取

-- 对照组模拟旧执行者提交，只比较事件编号、租约截止时间和数据版本。
CREATE TEMP TABLE claims AS
  SELECT id, lease_until, data_version, 1 AS claim_no FROM outbox_events;
SAVEPOINT original;
DO $$
DECLARE ids int[];
BEGIN
  WITH accepted AS (
    UPDATE outbox_events e SET status = 'done', completed_at = now()
    FROM claims c WHERE e.id = c.id AND e.lease_until = c.lease_until AND e.data_version = c.data_version
    RETURNING e.id
  ) SELECT array_agg(id ORDER BY id) INTO ids FROM accepted;
  RAISE NOTICE 'equality-only check accepted %', ids;
  IF ids IS DISTINCT FROM ARRAY[1,2,3,4,5,6] THEN RAISE EXCEPTION '仅比较领取时参数的反例未复现'; END IF;
END $$;
ROLLBACK TO original;

-- 以一个授权用途为例。撤回和重新开启都会改变授权版本，独立于删除版本。
ALTER TABLE user_state ADD COLUMN consent_version int NOT NULL DEFAULT 1;
ALTER TABLE outbox_events ADD COLUMN consent_version int NOT NULL DEFAULT 1;

-- 以下反例共用同一完成条件。生产写回还需按顺序锁定用户和事件并校验来源。
CREATE FUNCTION pg_temp.finish_claims(target_id int DEFAULT NULL) RETURNS int[]
LANGUAGE sql AS $$
  WITH accepted AS (
    UPDATE outbox_events e SET status = 'done', completed_at = clock_timestamp()
    FROM claims c, user_state u
    WHERE (target_id IS NULL OR e.id = target_id)
      AND e.id = c.id AND e.status = 'processing' AND e.claim_no = c.claim_no
      AND e.lease_until > clock_timestamp() AND e.data_version = c.data_version
      AND u.user_id = e.user_id AND u.authorized AND u.data_version = e.data_version
      AND u.consent_version = e.consent_version
    RETURNING e.id
  ) SELECT ARRAY(SELECT id FROM accepted ORDER BY id);
$$;

CREATE FUNCTION pg_temp.check_ids(label text, actual int[], expected int[]) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  RAISE NOTICE '% accepted %', label, actual;
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION '% expected %, got %', label, expected, actual;
  END IF;
END $$;

SAVEPOINT guarded;
SELECT pg_temp.check_ids('guarded attempt 1', pg_temp.finish_claims(), ARRAY[5]);
SELECT pg_temp.check_ids('guarded attempt 2', pg_temp.finish_claims(), ARRAY[]::int[]);
ROLLBACK TO guarded;

-- 迟到心跳只检查状态和代次时，过期但尚未回收的事件 1 被重新激活。
SAVEPOINT heartbeat;
UPDATE outbox_events e SET lease_until = clock_timestamp() + interval '1 hour'
FROM claims c WHERE e.id = 1 AND e.id = c.id AND e.claim_no = c.claim_no AND e.status = 'processing';
SELECT pg_temp.check_ids('late heartbeat without expiry check', pg_temp.finish_claims(1), ARRAY[1]);
ROLLBACK TO heartbeat;

-- 加入实际时钟检查，正常事件仍能续租，旧代次、过期和已完成的事件不能续租。
WITH renewed AS (
  UPDATE outbox_events e SET lease_until = clock_timestamp() + interval '2 hours'
  FROM claims c WHERE e.id IN (1, 3, 5, 6) AND e.id = c.id AND e.claim_no = c.claim_no
    AND e.status = 'processing' AND e.lease_until > clock_timestamp()
  RETURNING e.id
) SELECT pg_temp.check_ids('guarded renewal', ARRAY(SELECT id FROM renewed ORDER BY id), ARRAY[5]);
SELECT pg_temp.check_ids('expired after guarded renewal', pg_temp.finish_claims(1), ARRAY[]::int[]);
ROLLBACK TO heartbeat;

-- 快照后仅撤权，没有删除。用临时表分别模拟快照和独立于快照的当前授权记录。
CREATE TEMP TABLE snapshot_consent AS SELECT * FROM user_state WHERE user_id = 1;
UPDATE user_state SET authorized = false, consent_version = 2 WHERE user_id = 1;
CREATE TEMP TABLE latest_consent AS SELECT * FROM user_state WHERE user_id = 1;
SELECT pg_temp.check_ids('after revocation', pg_temp.finish_claims(5), ARRAY[]::int[]);
UPDATE user_state u SET authorized = s.authorized, consent_version = s.consent_version
FROM snapshot_consent s WHERE u.user_id = s.user_id;
SAVEPOINT snapshot_only;
SELECT pg_temp.check_ids('stale snapshot', pg_temp.finish_claims(5), ARRAY[5]);
ROLLBACK TO snapshot_only;

-- 即使恢复后重新领取，快照中的旧授权仍会误放行。
UPDATE outbox_events SET claim_no = 2, lease_until = clock_timestamp() + interval '1 hour' WHERE id = 5;
UPDATE claims SET claim_no = 2 WHERE id = 5;
SAVEPOINT reclaimed;
SELECT pg_temp.check_ids('new claim with stale consent', pg_temp.finish_claims(5), ARRAY[5]);
ROLLBACK TO reclaimed;
UPDATE user_state u SET authorized = s.authorized, consent_version = s.consent_version
FROM latest_consent s WHERE u.user_id = s.user_id;
SELECT pg_temp.check_ids('new claim with current consent', pg_temp.finish_claims(5), ARRAY[]::int[]);

-- 当前开关再次为真时，只允许新授权下创建的事件 7，旧事件 5 仍然失效。
UPDATE user_state SET authorized = true, consent_version = 3 WHERE user_id = 1;
INSERT INTO outbox_events (id, user_id, status, lease_until, data_version, claim_no, consent_version)
  VALUES (7, 1, 'processing', clock_timestamp() + interval '1 hour', 1, 1, 3);
INSERT INTO claims SELECT id, lease_until, data_version, claim_no FROM outbox_events WHERE id = 7;
SELECT pg_temp.check_ids('re-enabled consent', pg_temp.finish_claims(), ARRAY[7]);
ROLLBACK;
