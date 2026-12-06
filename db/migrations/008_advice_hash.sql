-- 建议缓存记录生成时的数据快照指纹，数据变了自动重新生成
ALTER TABLE advice_cache ADD COLUMN data_hash CHAR(64) NULL;
