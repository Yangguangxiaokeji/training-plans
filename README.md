# 训练计划库 · Training Plans

个人力量训练计划合集（静态站点，GitHub Pages）+ Supabase 账号与训练记录。

## 目录

- `index.html` — 首页（计划列表）
- `candito-linear.html` — Candito Linear · 力量/控制 · 8 周
- `tsa-v2.html` — TSA 9 周中级计划 · v2.0（Liftosaur 官方版）
- `tsa-v1.html` — TSA 9 周中级计划 · Excel 版（旧版备查）
- `history.html` — 我的训练记录（登录后可见）
- `app.js` / `app.css` — 登录 / 注册、记录弹窗、历史页共用逻辑与样式
- `config.js` — Supabase project URL + publishable key（公开信息，安全依赖 RLS）
- `supabase.js` — supabase-js v2（本地打包，避免依赖 CDN）
- `favicon.svg` — 站点图标

## 登录与记录

- 认证与数据库：Supabase（邮箱 + 密码，开放注册，已关闭邮箱确认）
- 表：`profiles`、`sessions`（每个用户 / 计划 / 周 / 天一条记录，entries 为 JSONB）
- RLS：`auth.uid() = user_id`，每个账号只能读写自己的数据
- 在计划页点训练日卡片上的「记录」→ 每组重量/次数已按计划预填 → 改成实际做的、打勾、保存
- 右下角「我的记录」看历史；数据只存在 Supabase

## 新增一个计划

1. 把新的 HTML 放到仓库根目录（**需要**包含 `app.css`、`config.js`、`supabase.js`、`app.js` 以及左下角「← 计划库」链接；可参考其它计划页）。
2. 在 `index.html` 顶部的 `const PLANS = [` 数组里加一条。
3. 在 `app.js` 顶部的 `PLANS_BY_FILE` 里加一行（id + 标题），记录的 plan_id 用这个 id。
4. 提交后 GitHub Pages 自动更新（约 1 分钟）。

## 本地预览

直接双击 HTML，或在 `site` 目录起一个静态服务器（如 `python -m http.server`）。
