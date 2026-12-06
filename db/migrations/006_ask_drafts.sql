-- 问答写入草稿：模型生成待确认的数据变更，用户确认后才落库
CREATE TABLE ask_drafts (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  session_id BIGINT UNSIGNED NOT NULL,
  message_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('import','goal','delete') NOT NULL,
  payload JSON NOT NULL,
  status ENUM('pending','confirmed','cancelled') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_session (session_id),
  KEY idx_message (message_id)
);

ALTER TABLE chat_messages ADD COLUMN q_opts JSON NULL;
