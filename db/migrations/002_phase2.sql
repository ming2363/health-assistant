CREATE TABLE manual_metrics (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  type ENUM('bp','glucose','waist') NOT NULL,
  measured_at DATETIME NOT NULL,
  v1 DECIMAL(6,1) NOT NULL,
  v2 DECIMAL(6,1) NULL,
  context VARCHAR(16) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_time (user_id, measured_at)
);

CREATE TABLE workouts (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  kind VARCHAR(16) NOT NULL,
  minutes INT UNSIGNED NOT NULL,
  kcal INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user_date (user_id, date)
);

CREATE TABLE shares (
  id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  owner_id BIGINT UNSIGNED NOT NULL,
  viewer_id BIGINT UNSIGNED NOT NULL,
  viewer_username VARCHAR(20) NOT NULL,
  viewer_nickname VARCHAR(32) NOT NULL,
  owner_nickname VARCHAR(32) NOT NULL,
  alias VARCHAR(16) NOT NULL,
  scopes JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_pair (owner_id, viewer_id),
  KEY idx_viewer (viewer_id)
);

CREATE TABLE recipe_cache (
  user_id BIGINT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  meal_type ENUM('breakfast','lunch','dinner','snack') NOT NULL,
  content JSON NOT NULL,
  generated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, date, meal_type)
);

CREATE TABLE weekly_reports (
  user_id BIGINT UNSIGNED NOT NULL,
  week_start DATE NOT NULL,
  generated_on DATE NOT NULL,
  stats JSON NOT NULL,
  notes JSON NOT NULL,
  PRIMARY KEY (user_id, week_start)
);
