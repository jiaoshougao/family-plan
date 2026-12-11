# 手机推送部署与验收

服务器、数据库和 GitHub Pages 使用现有项目。不需要增加付费服务。推送是明确的设备级选择，新设备与新账号默认关闭。站内提醒不受推送开关影响。

## 顺序

1. 在正确的 Supabase 项目应用 `supabase/003_phone_push.sql`（前置：001 已应用）。不写入家庭记录，也不注册设备。检查以下语句应返回四列全为 false：`select has_function_privilege('anon','public.happiness_push_claim()','execute'), has_function_privilege('authenticated','public.happiness_push_claim()','execute'), has_table_privilege('authenticated','happiness_private.push_subscriptions','select'), has_table_privilege('authenticated','happiness_private.push_deliveries','select');`
2. 私密生成一对 P-256 VAPID 密钥，以及独立随机 32 字节的十六进制调度密钥。只在 Supabase Edge Function Secrets 中保存下面变量，不加入 Git、前端和公开部署包。用密码管理器保留一份 VAPID 私钥备用；轮换 VAPID 密钥后需要每台设备重新开启。
3. 部署 Supabase Edge Function `family-push`。Supabase CLI 命令为 `supabase functions deploy family-push --project-ref PROJECT_REF --no-verify-jwt`；Dashboard 可使用代码编辑器路径创建/部署，贴入单文件版本（见下方）。在该函数的详情关闭旧版 JWT 网关验证。函数本身针对每次用户调用向 Supabase Auth 验证 Bearer token，并检查家庭成员身份；调度只能用独立密钥，浏览器请求不允许执行调度。不要在其他函数上关闭该选项。
4. 确认 Edge Function 健康：启用状态后，真实前端登录时 `config` 应返回公开密钥；无 Bearer token 返回 HTTP 401，非家庭成员返回 403。用真实浏览器操作「开启本机推送」「发送测试通知」「关闭本机推送」；只记录测试状态，不复制端点、token 或个人提醒内容。测试间隔两分钟。
5. 测试通过后再打开调度。在 Dashboard 启用 Cron (`pg_cron`) 与网络请求 (`pg_net`)，并在 Vault 私下创建 `family_push_project_url`（项目 HTTPS URL，无结尾斜杠）和 `family_push_cron_secret`（与 Edge Secret 完全一致）。运行不含任何私密值的 `supabase/push-cron.template.sql`。在 Cron 任务页核对名称、启用状态和最近运行。查询响应只看状态码及成功/重试计数，不拷贝关联的请求头。停用调度可用 `select cron.unschedule('family-plan-push');`，不会删除家庭数据或通知偏好。
6. 在原 GitHub Pages 地址发布前端。仅当真实手机收到测试通知后，才将手机实际送达标为已验收；服务端 HTTP 成功只表示推送服务接收，不代表手机已显示。

### Edge Secret 名称

| 名称 | 值 |
|---|---|
| FAMILY_PUSH_ORIGIN | GitHub Pages 的 HTTPS **源**，只有协议和主机，不含项目路径、结尾斜杠 |
| FAMILY_PUSH_VAPID_SUBJECT | HTTPS 联系地址，可用正式网站完整 HTTPS 网址；不是数据库网址或 localhost |
| FAMILY_PUSH_VAPID_PUBLIC | P-256 未压缩公钥，base64url，无填充 |
| FAMILY_PUSH_VAPID_PRIVATE | P-256 私钥，base64url，无填充 |
| FAMILY_PUSH_CRON_SECRET | 随机 32 字节的十六进制字符串；Vault 对应项同值 |

运行时使用 Supabase 自带的 SUPABASE_URL、SUPABASE_ANON_KEY、SUPABASE_SERVICE_ROLE_KEY。服务端角色密钥从不传给设备。新生成临时文件必须在 Git 工作树之外，建议权限 0600，录入后删除。可用下列命令在自己的终端生成公私钥和调度密钥。不要把命令输出发送到聊天或提交到仓库。

```sh
umask 077
node --input-type=module -e '
  import {createECDH,randomBytes} from "node:crypto";
  const ec=createECDH("prime256v1"); ec.generateKeys();
  const raw=ec.getPrivateKey(), key=Buffer.alloc(32); raw.copy(key,32-raw.length);
  for(const [name,value] of Object.entries({FAMILY_PUSH_VAPID_PUBLIC:ec.getPublicKey().toString("base64url"),FAMILY_PUSH_VAPID_PRIVATE:key.toString("base64url"),FAMILY_PUSH_CRON_SECRET:randomBytes(32).toString("hex")}))console.log(name+"="+value);
' > /tmp/family-push-private.env
```

### Dashboard 单文件函数

从寄存库本地构建 Dashboard 专用代码。此操作不读取环境变量或私钥：

```sh
{ head -n 1 supabase/functions/family-push/index.ts
  sed 's/^export //' supabase/functions/family-push/protocol.mjs
  tail -n +3 supabase/functions/family-push/index.ts
} > /tmp/family-push-dashboard.ts
```

## 手机和时间

- iPhone/iPad：使用支持网页推送的系统版本（iOS/iPadOS 16.4 或更新），先把网站加入主屏幕，并从主屏幕图标打开，然后主动点「开启本机推送」。
- Android：使用具备网页推送的浏览器，在 HTTPS 页面主动同意通知；系统和浏览器通知开关也要开启。
- 推送服务端只发送固定通用提示「你有一条新提醒」，不发送标题、记录内容、姓名、邮箱、金额或业务记录标识；不在服务端日志记录订阅地址或加密密钥。未显式开启的设备不入库。关闭设备后会撤销该设备对应订阅；操作系统撤销权限后，推送提供方的 404/410 响应会触发清理。
- 北京时间 09:00–20:30 每半小时检查。手机每台设备每天最多一次提醒摘要；由于网络超时后提供方可能已接收，重试不承诺严格恰好一次，使用统一 Topic/通知标签合并重复。当天及次日的未完成活动、当天到期的跟进、三天后或当天的纪念日（生日等每年重复，2 月 29 日在非闰年按 2 月 28 日）可触发。站内还可查看未来七天和逾期跟进。手动「发送测试通知」与日常摘要分别节流。
- 只有记录当前有权查看的成员才可能收到提醒。私密惊喜只可能提醒创建者。重试前重新检查截至当天是否仍有可通知的事项。已下发到设备的通知无法从服务端撤回。

## 本地复核与来源
- 可选的 Deno HTTP 冒烟测试 `tests/push-edge-smoke.mjs`：在一次性目录复制此测试及 `supabase/functions/family-push/*`。用 npm 安装 `web-push@3.6.7`，生成一个 `local-imports.json` 内容为 `{"imports":{"npm:web-push@3.6.7":"./node_modules/web-push/src/index.js"}}`，然后设置 `DENO_BIN` 为 Deno 可执行文件的绝对路径，运行 `node push-edge-smoke.mjs`。仅绑定本地端口 8701 和 8000，以假 Auth 和数据库响应检查 CORS、调度授权、用户授权、订阅和撤销，并检查库确实生成加密 body；不会发送真实通知。


- `node --test tests/push.test.js`：验证真实嵌入式 PostgreSQL 中的 opt-in、拒绝浏览器角色调用私密 RPC、私密活动隔离、重试去重及撤销；验证请求地址白名单和固定消息文本。
- Supabase：[函数认证](https://supabase.com/docs/guides/functions/auth)、[计划任务](https://supabase.com/docs/guides/functions/schedule-functions)、[环境变量](https://supabase.com/docs/guides/functions/secrets)
- Web Push SDK：[web-push](https://github.com/web-push-libs/web-push)
- iOS/iPadOS：[WebKit 官方 Web Push 说明](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

## 通知升级（004）

按顺序应用 `004_family_notices.sql`、重部署同一个 `family-push` 函数、应用 `notice-cron.sql`，最后部署 Pages。保留所有已有订阅、账号、业务记录及密钥；此升级无需重新订阅。Edge 在新 RPC 尚未安装时兼容旧摘要。不要运行旧 cron 模板覆盖新版调度。

新调度每 5 分钟执行一次，没有每日推送上限。仅接收方可查看站内收件箱与更新已读，手机按账号偏好和设备主动订阅发送。每个事项的每个节点独立去重；相册在同一自然分钟内合并新上传。提醒中心显示最近 50 条，系统消息保留 90 天。日期节点用北京时间 09:00；有开始时间的计划还可提前一小时，早于 09:00 的当天提醒在开始时触发。取消、完成或改期会取消已经排队的旧提醒。私人惊喜只会进入作者的队列，改为私密时会移除对方还能访问的该事项站内历史。手机锁屏仍只显示通用文字。
