# 训练计划库 · Training Plans

Boostcamp 风格的力量举训练应用。单套代码、零构建的 vanilla JS ES-module SPA：移动端为深色 App 风格 + 底部四标签，桌面端为网页最佳实践布局。同一 URL 既可在浏览器打开，也被安卓 WebView APK 加载。后端沿用 Supabase（账号 + 云端同步）。

## 四个标签

- **计划 Plan** — 内置力量举模板库（Candito Linear、TSA v2/v1、StrongLifts 5×5、5/3/1 入门）。每个模板带详情与训练安排总览；「开始此计划」设为当前计划（每人同时只有一个进行中的计划，换模板会把进度重置到第 1 周第 1 天）。
- **训练 Train** — 显示当前计划「今天」的安排。重量按 `SBD 1RM × 百分比` 自动预填，可手动改。完成一天保存后，游标自动前进到下一天/下一周，「开始训练」默认就是下一天的安排。含组间休息计时、杠铃片计算、动作替换。
- **记录 History** — 倒序训练记录列表 + 详情 + 删除（暂不做分析图表）。
- **我的 Me** — 维护体重（当前值 + 简单历史）、SBD 三大项 PR（可手动改，也会从训练自动刷新 e1RM）、kg/lbs 单位切换。**管理员**额外可见「动作库维护」入口。

## 目录

- `index.html` — SPA 外壳（header / 四标签 tabbar / 登录弹窗 / 休息条 / 杠铃片弹窗）
- `styles.css` — 全部样式（深色 App 主题 + 桌面响应式）
- `js/main.js` — 启动：chrome、路由注册、状态订阅、登录弹窗
- `js/router.js` — hash 路由（每次渲染新建页面节点，避免监听器累积）
- `js/api.js` — Supabase 客户端 + 全局状态 + 数据读写
- `js/data.js` — 5 个内置计划数据 + 统一 `buildWorkout()` 归一化（linear / percent 两种 schema）+ e1RM
- `js/ui.js` — 通用 UI（图标、toast、弹窗、休息计时、杠铃片计算、单位换算）
- `js/views/` — plan / train / workout / history / me / library / common 各视图
- `config.js` — Supabase project URL + publishable key（公开信息，安全依赖 RLS）
- `supabase.js` — supabase-js v2（本地打包，避免依赖 CDN）
- `favicon.svg` — 站点图标

## 后端（Supabase）

- 认证：邮箱 + 密码，开放注册，已关闭邮箱确认。
- 表：`profiles`、`user_programs`（当前计划 + 周/天游标）、`sessions`（每用户/计划/周/天一条，`entries` JSONB 存每组 weight/reps/rpe/done + 替换原名，`duration_sec` 计时，`unit`）、`prs`（SBD 最佳 1RM）、`bodyweight_logs`（体重历史）、`exercises`（统一动作库）。
- RLS：用户数据 `auth.uid() = user_id`；`exercises` 所有人可读、仅管理员可写（`is_admin()` 判断 JWT email）。

## 管理员：动作库维护

「我的」标签底部出现「动作库维护」入口（仅管理员）。支持搜索 / 刷新 / 新增（选部位）/ 改名 / 切换部位 / 删除，按部位归类，实时写入 `exercises`，所有用户共享。普通账号访问只显示「无权限」，直接调接口也被 RLS 拒绝。

## 新增一个计划

在 `js/data.js` 的 `PROGRAMS` 数组加一条（linear 或 percent schema），`buildWorkout()` 会自动归一化。计划用到的新动作名在动作库里补上即可。

## 本地预览

ES module 需经 http(s) 加载，**不能直接双击 file:// 打开**。在 `site` 目录起静态服务器，如 `python -m http.server 8765`，浏览器访问 `http://127.0.0.1:8765/`。

## 安卓 APK

站点打包为安卓 WebView 应用（需联网，沿用 Supabase 云端账号与同步），WebView 加载站点根 URL，站点更新后 APK 无需重新打包。WebView 已原生处理 `confirm/alert/prompt` 弹窗。