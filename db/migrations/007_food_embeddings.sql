-- 食物库名称向量（float32 小端），语义搜索兜底用；由 scripts/food-embed.mjs 批量生成
CREATE TABLE food_embeddings (
  food_id VARCHAR(40) PRIMARY KEY,
  vec BLOB NOT NULL
);
