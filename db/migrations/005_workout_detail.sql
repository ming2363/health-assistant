-- 运动详情：完整指标与逐点曲线（导入提取或手动补充），旧记录为 NULL
ALTER TABLE workouts ADD COLUMN detail JSON NULL;
