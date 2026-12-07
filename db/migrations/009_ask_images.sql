-- 问答消息支持附带图片（存 storage 相对路径数组）
ALTER TABLE chat_messages ADD COLUMN images JSON NULL;
