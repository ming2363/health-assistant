CREATE TABLE checkups (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  report_date DATE NULL,
  title VARCHAR(32) NOT NULL DEFAULT '体检报告',
  org VARCHAR(64) NOT NULL DEFAULT '',
  status ENUM('recognizing','done','failed') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user (user_id, report_date)
);

CREATE TABLE checkup_pages (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  checkup_id BIGINT UNSIGNED NOT NULL,
  page_no INT UNSIGNED NOT NULL,
  image_path VARCHAR(255) NOT NULL,
  KEY idx_checkup (checkup_id)
);

CREATE TABLE checkup_items (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  checkup_id BIGINT UNSIGNED NOT NULL,
  category VARCHAR(32) NOT NULL DEFAULT '',
  name VARCHAR(48) NOT NULL,
  value VARCHAR(32) NOT NULL,
  unit VARCHAR(16) NOT NULL DEFAULT '',
  ref_range VARCHAR(48) NOT NULL DEFAULT '',
  flag ENUM('high','low','') NOT NULL DEFAULT '',
  KEY idx_checkup (checkup_id)
);
