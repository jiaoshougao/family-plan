# 我们的幸福计划 · 云端版

一套给两个人使用的轻量家庭计划：静态前端、GitHub Pages、Supabase Auth/PostgreSQL/RLS 和私有照片存储。网站代码可以公开，业务记录不写入代码。默认年度基金 ¥20,000；月度计划预算独立填写，计划金额不计入实付。

## 目录

- docs/：直接部署到 GitHub Pages 的 HTML/CSS/JavaScript、PWA 资源和公开 API 配置。
- supabase/001_family.sql：首次建库、RLS、作者隔离和私有存储。
- supabase/002_actor_labels.sql：升级家庭昵称、创建与最近编辑标记；在新版前端发布之前应用。
- supabase/bind-family.template.sql：管理员将两个已经验证的账号绑定为同一个家庭。
- tests/：整数分金额、旧版迁移、真实嵌入 PostgreSQL RLS 测试和 Chromium 界面测试。
- OPERATIONS.md：部署、验收、日常使用及备份恢复。

## 本地测试

1. 安装 Node 22+、Python 3.10+。运行 npm ci 和 npm test。
2. 需要浏览器测试时，安装 Python Playwright，并设置 CHROMIUM_PATH 指向本地 Chromium（默认 /usr/bin/chromium）。运行 python3 tests/browser_smoke.py。
3. 预览：npm start 后打开 http://localhost:4173 。未填写公开 API 参数时显示未配置，不会尝试访问线上项目。浏览器测试临时替换配置，不会更改可部署代码。

RLS 测试运行原始 SQL，使用嵌入 PostgreSQL，并提供本地 Auth 与 Storage 测试表；浏览器测试用模拟 API。二者都不是线上端到端验收，不能替代正式项目的第三方账户测试，也不能替代 iPhone 真机 PWA 测试。
