# 本机运行

1. 打开 Docker Desktop；在 `../toolbox` 执行 `pnpm db:up`。
2. 两个项目分别 `pnpm install`、`pnpm migrate`、`pnpm migrate:test`。
3. 百宝箱：`pnpm create-admin <用户名> <密码> <昵称>`；`.env` 设置 `TB_MASTER_KEY`、`HEALTH_DEV_ORIGIN=http://localhost:3001`；`pnpm dev`。
4. 百宝箱后台「AI 网关」配置供应商与五个用途路由；「应用」重置 health 凭证，填入本项目 `.env` 的 `TOOLBOX_APP_SECRET`。
5. 本项目 `pnpm dev`；浏览器只访问 `http://localhost:3000`（健康小助手在 `/health`）。
6. 两个项目各自 `pnpm test`、`pnpm typecheck`。
