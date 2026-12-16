-- 单会话、合成数据。只比较普通内容任务的完成条件，不包含生产表或迁移。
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

-- 模拟旧执行者持有的参数，批量执行 v0.3 第 6.4 节的 WHERE 条件。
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
  RAISE NOTICE 'v0.3 accepted %', ids;
  IF ids IS DISTINCT FROM ARRAY[1,2,3,4,5,6] THEN RAISE EXCEPTION '原稿反例未复现'; END IF;
END $$;
ROLLBACK TO original;

-- 加入当前授权、用户版本、领取代次、状态与实际时钟。仅测试谓词，不模拟并发加锁。
DO $$
DECLARE ids int[];
BEGIN
  FOR attempt IN 1..2 LOOP
    WITH accepted AS (
      UPDATE outbox_events e SET status = 'done', completed_at = clock_timestamp()
      FROM claims c, user_state u
      WHERE e.id = c.id AND e.status = 'processing' AND e.claim_no = c.claim_no
        AND e.lease_until > clock_timestamp() AND e.data_version = c.data_version
        AND u.user_id = e.user_id AND u.authorized AND u.data_version = e.data_version
      RETURNING e.id
    ) SELECT ARRAY(SELECT id FROM accepted ORDER BY id) INTO ids;
    RAISE NOTICE 'guarded attempt % accepted %', attempt, ids;
    IF ids IS DISTINCT FROM (CASE WHEN attempt = 1 THEN ARRAY[5] ELSE ARRAY[]::int[] END)
      THEN RAISE EXCEPTION '修正条件不符合预期'; END IF;
  END LOOP;
END $$;
ROLLBACK;
