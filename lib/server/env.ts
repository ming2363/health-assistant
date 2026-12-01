import { z } from "zod";

const schema = z.object({
  MYSQL_HOST: z.string().min(1),
  MYSQL_PORT: z.coerce.number().default(3306),
  MYSQL_USER: z.string().min(1),
  MYSQL_PASSWORD: z.string().default(""),
  MYSQL_DATABASE: z.string().min(1),
  TOOLBOX_INTERNAL_URL: z.string().url(),
  TOOLBOX_APP_CODE: z.string().min(1),
  TOOLBOX_APP_SECRET: z.string().min(1),
  UPLOAD_DIR: z.string().default("./data/uploads"),
});
export type Env = z.infer<typeof schema>;

// 测试会在运行中修改 TOOLBOX_INTERNAL_URL，因此不缓存
export function env(): Env {
  return schema.parse(process.env);
}
