# 训练计划库 · Training Plans

个人力量训练计划合集（静态站点，GitHub Pages）+ Supabase 账号与训练记录。计划页作为模板保留；动作名由管理员维护的统一「动作库」提供。

## 目录

- `index.html` — 首页（计划列表）
- `candito-linear.html` — Candito Linear · 力量/控制 · 8 周
- `tsa-v2.html` — TSA 9 周中级计划 · v2.0（Liftosaur 官方版）
- `tsa-v1.html` — TSA 9 周中级计划 · Excel 版（旧版备查）
- `history.html` — 我的训练记录（登录后可见）
- `library-admin.html` — 动作库维护（**仅管理员**）
- `swap-admin.html` — 旧版替换动作维护页，已停用，自动跳转到 `library-admin.html`
- `app.js` / `app.css` — 登录 / 注册、记录弹窗（计时 / RPE / 替换动作）、历史页共用逻辑与样式
- `config.js` — Supabase project URL + publishable key（公开信息，安全依赖 RLS）
- `supabase.js` — supabase-js v2（本地打包，避免依赖 CDN）
- `favicon.svg` — 站点图标

## 登录与记录

- 认证与数据库：Supabase（邮箱 + 密码，开放注册，已关闭邮箱确认）
- 表：`profiles`、`sessions`（每个用户 / 计划 / 周 / 天一条记录；`entries` JSONB 保存每组 weight / reps / rpe / done 以及替换后的动作名和原动作名；`duration_sec` / `started_at` / `finished_at` 保存计时）、`exercises`（统一动作库：name / category / sort）
- RLS：`sessions` / `profiles` 为 `auth.uid() = user_id`；`exercises` 所有人可读，仅管理员可写
- 记录：点训练日卡片「记录」→ 开始计时 → 每组重量 / 次数 / RPE → 点「完成并保存」停表并入库；动作可「⇄ 替换动作」，从动作库搜索挑选（也可自己输入自定义动作名）；再次打开展示为已完成（不重新计时）
- 右下角「我的记录」看历史（含用时、RPE、替换原名）

## 管理员：动作库维护

- 入口：`library-admin.html`（管理员登录后右下角也会出现「动作库」按钮）
- 功能：搜索 / 刷新 / 新增动作（选部位）/ ✎ 改名 / 下拉切换部位 / × 删除；按部位归类，改动实时写入 `exercises` 表，所有用户共享同一份
- 权限：前端用 `is_admin()` RPC 判断 + 数据库 `exercises` 的写策略只允许管理员（JWT `email` 等于管理员账号）；普通账号打开只显示「无权限」，直接调接口也会被 RLS 拒绝
- 记录弹窗里的「替换动作」面板会列出整个动作库并支持搜索过滤；自定义输入框带 `datalist` 自动补全

## 新增一个计划

1. 把新的 HTML 放到仓库根目录（需要包含 `app.css`、`config.js`、`supabase.js`、`app.js` 以及左下角「← 计划库」链接）。
2. 在 `index.html` 顶部的 `const PLANS = [` 数组里加一条。
3. 在 `app.js` 顶部的 `PLANS_BY_FILE` 里加一行（id + 标题），记录的 plan_id 用这个 id。
4. 计划里用到的新动作名，在 `library-admin.html` 动作库里补上即可（所有计划共享同一份动作库）。
5. 提交后 GitHub Pages 自动更新（约 1 分钟）。

## 安卓 APK

站点可打包为安卓 WebView 应用（需联网，沿用 Supabase 云端账号与同步）。APK 内 WebView 已原生处理 `confirm/alert/prompt` 弹窗，删除记录 / 删除动作等确认框可正常弹出。

## 本地预览

直接双击 HTML，或在 `site` 目录起一个静态服务器（如 `python -m http.server`）。