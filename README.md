# 训练计划库 · Training Plans

个人力量训练计划合集（静态站点，GitHub Pages）。

## 目录

- `index.html` — 首页（计划列表）
- `candito-linear.html` — Candito Linear · 力量/控制 · 8 周
- `tsa-v2.html` — TSA 9 周中级计划 · v2.0（Liftosaur 官方版）
- `tsa-v1.html` — TSA 9 周中级计划 · Excel 版（旧版备查）
- `favicon.svg` — 站点图标

## 新增一个计划

1. 把新的 HTML 文件放到仓库根目录（例如 `gzcl-rippler.html`）。
2. 打开 `index.html`，在最上面的 `const PLANS = [` 数组里加一条：

```js
{
  title: '计划名称',
  badge: '新', badgeCls: 'hot',
  tags: ['12 周', '4 天/周'],
  desc: '一两句介绍。',
  href: 'gzcl-rippler.html',
  accent: '#0e7b72'
}
```

3. 提交后 GitHub Pages 会自动更新（约 1 分钟）。
