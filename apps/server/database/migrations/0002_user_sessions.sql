-- -----------------------------------------------------------------------------
-- 0002_user_sessions.sql
--
-- 多设备 Session 架构（V2）：
--   * 每个账号最多 10 个有效 Session（由服务端业务层保证，不在数据库强制）
--   * 每个 Session 独立管理一条未撤销的 Refresh Token
--   * 旧认证体系（无 Session 的 Refresh Token）在本迁移中一次性全部撤销
--
-- 只修改认证相关结构；users / friendships / friend_requests / messages /
-- user_conversations 以及用户资料、头像等业务数据不做任何改动。
--
-- 迁移由 database/scripts/migrate.ts 在单个事务中执行，这里不写 BEGIN/COMMIT。
-- -----------------------------------------------------------------------------

-- 1. Session 表 -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_sessions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- 客户端生成并持久化的设备标识（UUID 或 16~64 位 [A-Za-z0-9_-]）
    device_id VARCHAR(64) NOT NULL,
    platform VARCHAR(16) NOT NULL,
    device_name VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- 滚动有效期：每次成功轮换刷新都延长到「当前时间 + 会话策略」
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    revoke_reason VARCHAR(24),
    CONSTRAINT user_sessions_platform_check
        CHECK (platform IN ('windows', 'macos', 'linux', 'ios', 'android', 'web')),
    CONSTRAINT user_sessions_revoke_reason_check
        CHECK (
            revoke_reason IS NULL
            OR revoke_reason IN (
                'logout',
                'relogin',
                'limit_exceeded',
                'admin',
                'password_changed',
                'replay',
                'expired'
            )
        )
);

-- 同一用户的同一 deviceId 最多一条有效 Session（重新登录会先撤销旧 Session）
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_sessions_device_active
    ON user_sessions (user_id, device_id)
    WHERE revoked_at IS NULL;

-- 按用户查询有效 Session（设备列表、数量上限、过期清理）
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active
    ON user_sessions (user_id, expires_at)
    WHERE revoked_at IS NULL;

-- 2. Refresh Token 关联 Session -------------------------------------------------
ALTER TABLE refresh_tokens
    ADD COLUMN IF NOT EXISTS session_id BIGINT REFERENCES user_sessions (id) ON DELETE CASCADE;

-- 3. 旧认证体系全部失效 ----------------------------------------------------------
-- 不创建 Legacy Session、不回填历史 Token：旧 Refresh Token 一律撤销。
-- 已撤销的历史 Token 允许 session_id 为 NULL。
UPDATE refresh_tokens
SET revoked_at = CURRENT_TIMESTAMP
WHERE revoked_at IS NULL;

-- 4. 索引与唯一约束 --------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_session
    ON refresh_tokens (session_id);

-- 一个 Session 同时只能有一条未撤销的 Refresh Token。
-- 轮换时必须「先撤销旧 Token，再插入新 Token」（部分唯一索引不能 DEFERRABLE）。
CREATE UNIQUE INDEX IF NOT EXISTS uq_refresh_tokens_session_current
    ON refresh_tokens (session_id)
    WHERE revoked_at IS NULL;

-- 5. CHECK 约束：未撤销的 Refresh Token 必须属于某个 Session ---------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'refresh_tokens_session_required'
          AND conrelid = 'refresh_tokens'::regclass
    ) THEN
        ALTER TABLE refresh_tokens
            ADD CONSTRAINT refresh_tokens_session_required
            CHECK (revoked_at IS NOT NULL OR session_id IS NOT NULL) NOT VALID;
    END IF;
END
$$;

ALTER TABLE refresh_tokens
    VALIDATE CONSTRAINT refresh_tokens_session_required;

-- 6. Refresh 幂等记录（短期加密缓存） -------------------------------------------
CREATE TABLE IF NOT EXISTS refresh_idempotency (
    request_id UUID PRIMARY KEY,
    session_id BIGINT NOT NULL REFERENCES user_sessions (id) ON DELETE CASCADE,
    -- 本次请求携带的旧 Refresh Token 的 SHA-256（十六进制）
    token_hash CHAR(64) NOT NULL,
    -- AES-256-GCM 加密后的响应体（明文永不落库）
    response_ciphertext BYTEA NOT NULL,
    response_iv BYTEA NOT NULL,
    response_auth_tag BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_refresh_idempotency_expires_at
    ON refresh_idempotency (expires_at);
