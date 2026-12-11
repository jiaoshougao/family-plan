# 部署、使用与备份

## 1. 部署前检查

1. 核对 GitHub 的 owner、仓库名、现有分支和 Pages 设置，再确认目标 Supabase 项目。既有数据库、用户或存储都不删除。本项目脚本仅用于首次安装，标有事务；发现同名对象时停止并先对照设计，不直接重跑。
2. 在此前从未使用目标数据库时也先留存现有数据库和照片备份。查明既有的 Auth 用户、应用、邮箱方式和注册设置。如果 Supabase 项目还服务其他应用，关闭公众注册是整个项目范围的变更，请先确认不会影响已有用户。
3. 检查现有 Git 历史、工作树和构建输出。确认没有私密记录、备份、照片、实际账号列表、连接串、数据库密码、Secret Key 或 service_role Key。不要依赖 .gitignore 保护已提交文件；如果仓库历史已有泄漏，先停发并吊销泄漏凭据。此前隐私和记录未检查的仓库不要公开。若 GitHub Free 无法从现有私有仓库发布，先征得拥有者授权，再考虑单独创建仅含前端的公开仓库；不自行将现有仓库改公开，也不升级付费版本。
4. 如果旧版 HTML 曾经发布在相同路径，先从原页面导出本地 JSON，再替换入口。浏览器同源和文件路径可能影响本地存储，不能指望新版自动找到原记录。

## 2. 配置 Supabase

1. 在 SQL Editor 仅运行 supabase/001_family.sql。成功后检查 public.happiness_families、public.happiness_members、public.happiness_entries 是否启用 RLS，检查专用 happiness-family-photos 存储桶 public=false。脚本加了专用桶的限制性策略，避免已有宽松策略扩大权限。检查是否存在让未授权用户继承 BYPASSRLS 等特殊权限的自定义角色；管理员和 service_role 本就能绕过 RLS，不把其密钥用于前端。
2. 在 Authentication 的设置中关闭 Allow new users to sign up、匿名登录、未使用的提供商，不开启手工身份链接。用 Dashboard 管理两位夫妻账号。若已配好正式 Pages HTTPS 地址（见下文）及可投递的 SMTP，可通过 Dashboard 发邀请，双方分别打开链接，核对显示的邮箱，再自行设置密码。收不到邮件时，管理员可在 Dashboard 手动建立账号并独立分发临时密码（不同账号用不同的随机密码；仅通过两人认可的私人渠道，不经 Git、项目对话或共享笔记），由双方登录后点「改密码」。只在确认邮箱确由本人控制的前提下手动标记已验证。
3. 在 SQL Editor 私下执行 supabase/bind-family.template.sql，将两个占位符替换为已验证账号的 UUID。不要提交替换后的脚本。该脚本只绑定两个不同的已验证账号，并对重复绑定报错，不静默覆盖。
4. 在 docs/config.js 中填写 Project URL 和 Publishable API Key。支持 Supabase 官方项目域名和旧版 anon key；不接受 secret key 或 service_role。代码不应该包含私密信息。将「Auth 的 Site URL」设为最终 Pages 主入口，Redirect URLs 仅允许精确的 HTTPS 首页路径，不使用通配符。前端仅识别 Supabase 隐式邀请/恢复链接，在读取后立即从地址栏和当前历史条目清除凭据片段；不接受 PKCE code 回调。前端不提供公众注册或公开密码重置按钮，管理员从可信 Dashboard 发起恢复。更改密码时要求当前密码来重新验证，成功后回到登录页。

[Supabase: API keys](https://supabase.com/docs/guides/api/api-keys) · [Supabase: Auth settings](https://supabase.com/docs/guides/auth/general-configuration) · [Supabase: Storage RLS](https://supabase.com/docs/guides/storage/security/access-control)

## 3. GitHub Pages

1. 先在本地执行 npm ci、npm test、浏览器测试；检查发布 diff。与现有 repo 冲突时先通过分支审查，不覆盖用户未提交内容。
2. 将已测试的代码提交到指定仓库。Settings → Pages → Build and deployment → Deploy from a branch，选指定发布分支和 /docs，保存。保留 .nojekyll。开启 Enforce HTTPS。以 Pages 控制台实测的网址为准，不猜用户名、分支或路径。
3. 两人在自己的设备上打开同一个 HTTPS 网址。在 Android Chrome 用「安装应用／添加到主屏幕」；在 iPhone Safari 分享菜单点「添加到主屏幕」。主页只缓存公开的应用资源；离线时不写入私人数据、不承诺离线可查看数据。每台设备单独登录。登录保存在当前标签会话，关闭标签之后可能需重登。
4. 应用每约 12 秒、重新聚焦或联网时同步；也可点「同步」。同条记录的并发编辑用版本号保护，不静默覆盖。出现冲突时，请先记下未保存内容，重新同步，再决定如何合并。

[GitHub: 配置发布源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 4. 正式验收

- 先用无敏感内容的测试记录。记录生产 HTTPS、构建部署 ID、验收时间和设备；不记录登录密码和 JWT。
- 分别在电脑和手机用账号 A 与 B 登录，同一个家庭。创建测试支出 0.10 元和 0.20 元，确认年度实际支出增加 0.30 元；把一个金额编辑、再删除，确认余额和各设备一致。计划费用不计入实际支出；月度预算与年度预算独立，系统不强制相加相等。
- 两人交叉操作月度计划和打卡、三级关怀、跟进、约会、心愿、纪念日、报告导出，验证修改都保存。纪念日按每年重复显示。历史记录通过顶部年份切换。
- 用 A 创建仅自己可见的活动；A 可查看，B 不能读或改。开启私密只是阻止当前及以后的访问；无法收回对方曾经查看或导出的记录。若想保密，不要把惊喜内容填进双方都可见的支出备注。
- 登出和全新浏览器无家庭内容。若有现成隔离验证账号，可以验证非家庭成员仍无法读取记录。创建或邀请测试用户须得到授权。检查专用桶为私有，未认证不能下载，第二位家人能看见上传照片，但只有上传者可删除照片。照片大小上限 5 MB；不接受 SVG、HEIC 或任意文档。敏感照片上传前建议移除 EXIF（例如使用截图或本地导出无位置信息的副本）。
- iPhone Safari 与 Android Chrome 测试布局、添加到主屏幕后打开、登录/同步、导入与导出；手机防止横向溢出。测试后只删除明确标注的合成记录。

## 5. 数据迁移、定期备份和恢复

- **首次迁移**：在原版页面「数据备份 → 导出全部记录 JSON」。登录新版，进入「报告与备份」，导入旧版 JSON。预检年份、金额、条目结构及标题，再确认导入。年度/月度计划、预算、完成状态、8 项打卡、月度回顾、委屈及跟进记录、约会旅行和支出都会迁移。旧版「日常小惊喜」默认变为仅导入账号可见。不要把原文件移走或清缓存，直到双方对照结果。
- **日常备份**：双方各自导出，因为彼此看不到对方的私密活动。选择「导出数据和照片」可带走所见照片的原始文件内容；普通导出仅含照片描述，不具备恢复照片能力。备份含私人记录且未由应用加密，请放到设备加密目录或个人加密备份，不发 GitHub、群聊、公开网盘。超过 100 MB 的完整备份需要用下述管理员方式，避免将巨型 JSON 导入浏览器。
- **恢复**：导入为追加模式。重复 ID、已存在的同年月预算与已存在的行不覆盖。无照片文件内容的条目不恢复相册。导入过程按条目写入并报告新增、跳过、失败，允许幂等重试。请双方用各自账号恢复各自备份，保护秘密惊喜归属。共享条目第一次成功写入账号成为恢复后的创建者；若必须保留精确作者、历史元数据、Auth UUID 或完整大相册，执行管理员备份恢复。
- **管理员备份**：保留受保护的 PostgreSQL 备份和私有桶对象副本。数据库行备份不包含实际照片字节。测试恢复先用隔离环境，不在原项目清表，不在无授权的情况下导入真实家庭记录。恢复到新项目要重新绑定 Auth 用户并核对 UUID 映射。
- **回滚发布**：可回退应用提交；不把旧版全量快照盖到现有数据库。单独审查数据库和存储迁移。相册删除若提示对象清理失败，管理员只检查对应桶中无数据引用的对象；未得到明确授权不做批量清理。

[Supabase: 数据库备份](https://supabase.com/docs/guides/platform/backups) · [Supabase: Storage buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals)
