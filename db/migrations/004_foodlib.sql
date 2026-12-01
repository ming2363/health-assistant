CREATE TABLE foods (
  id VARCHAR(40) PRIMARY KEY,
  source VARCHAR(16) NOT NULL,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(192) NOT NULL,
  name_zh VARCHAR(128) NULL,
  name_en VARCHAR(192) NULL,
  aliases JSON NULL,
  category VARCHAR(64) NULL,
  kind ENUM('food','dish') NOT NULL,
  kcal DECIMAL(6,1) NOT NULL,
  protein DECIMAL(5,1) NOT NULL,
  fat DECIMAL(5,1) NOT NULL,
  carb DECIMAL(5,1) NOT NULL,
  fiber DECIMAL(5,1) NULL,
  sodium DECIMAL(8,1) NULL,
  edible_pct DECIMAL(4,1) NULL,
  portions JSON NULL,
  recipe JSON NULL,
  search_text TEXT NOT NULL,
  FULLTEXT KEY ft_search (search_text) WITH PARSER ngram
) ENGINE=InnoDB;

ALTER TABLE meals
  ADD COLUMN more_photos JSON NULL AFTER photo_path,
  ADD COLUMN recognize_log JSON NULL AFTER fail_reason;

ALTER TABLE meal_items
  MODIFY source ENUM('ai','dish','manual','food') NOT NULL,
  ADD COLUMN food_id VARCHAR(40) NULL AFTER dish_id,
  ADD COLUMN basis ENUM('dish','food','compose','web','model','manual') NULL AFTER food_id,
  ADD COLUMN grams_basis VARCHAR(64) NULL AFTER basis;
