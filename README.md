# Wayrise · 求职地图

暂定名，原名 Waymark。代码里的存储键名（`waymark.v1` 等）、Worker（`waymark-ai`）、数据库和仓库名都保持不变，这样已有的记录和同步不受影响；正式定名后再统一处理。

一个 Jvision 产品。版本见 `version.json`。

一个记录求职过程、让你“看见自己走过的路”的小 App。手机和电脑都能用，界面支持英文和瑞典语（按浏览器语言自动选择，瑞典语浏览器默认瑞典语，其他默认英文）。

## 结构

```
index.html              App 外壳（顶栏、地图、记录、回看、手机底部标签栏）
styles.css              样式；冷色调；≥900px 宽为电脑布局（左地图 + 右侧栏）
config.js               填 AI 接口地址；留空 = 演示模式（不接 AI）
version.json            最新版本号和最低可用版本号（见下面“版本管理”）
js/version.js           版本号、检查新版本、“请刷新”提示
scripts/release.sh      发新版本时改版本号的小脚本
js/i18n.js              三语文案（英文和瑞典语上线前请母语者校对）
js/store.js             数据：先存本机浏览器，设好访问口令后同步到 Cloudflare D1（欧盟区）
js/map.js               用代码生成的地形、迷雾和地图元素
js/ai.js                调用后端；未配置时用内置的简单回复
js/app.js               对话、草稿卡片、每周回看
js/jobs.js              今日发现：每天从 Platsbanken 挑几个贴合的职位，“我申请了”直接进入记录对话
worker/jobs.js          后端：每天定时抓取、AI 分析、打分（见 worker/README.md）
worker/index.js         后端（Cloudflare Worker）：保管 Gemini 密钥，读取职位链接，返回结构化的记录草稿；云同步；删除全部数据
worker/usage.js         AI 用量记录（每次调用的 token 数）和每日上限
worker/companies.js     关注的公司：识别招聘系统（Teamtailor / Greenhouse / Lever / Ashby），读官网职位
```

## 数据怎么流动

1. 你在“记录”里贴链接或打字。
2. 前端把消息、最近的对话、已有的区域和本周数字发给 Cloudflare Worker。
3. Worker 尝试读取链接页面（需要登录的页面读不到，AI 会改为直接问公司和岗位），再调用 Gemini，要求它按固定的 JSON 格式返回：一句回复、0–3 个快捷回答、若干条记录草稿。
4. 草稿出现在对话上方的卡片里，可以直接点文字修改，确认“保存”后才算数，地图随之生长。

## 后端设置（Cloudflare）

Worker 在每次推送到 `main` 后由 Cloudflare 自动部署，详见 `worker/README.md`。在 Cloudflare 后台设置：

- `GEMINI_API_KEY`（秘密变量）：Gemini 密钥，只存在服务器上，绝对不要放进前端代码。开放给别人用之前要换成付费层的 key。
- `RESEND_API_KEY`（秘密变量）、`MAIL_FROM`：用 Resend 发登录验证码。`MAIL_FROM` 的域名要先在 Resend 验证。
- `OWNER_EMAIL`：作者的邮箱。用这个邮箱登录的账号拥有以前同步的全部记录，也是现在唯一能用职位推荐的账号。
- 可选：`APP_TOKEN`（旧访问口令，所有设备登录后可以删掉）、`AUTH_PEPPER`、`GEMINI_MODEL`、`ALLOWED_ORIGIN`（默认 `https://jie5566.github.io`）、`DAILY_AI_LIMIT`（作者每天的 AI 次数，默认 150）、`FREE_DAILY_AI_LIMIT`（其他用户每天的 AI 次数，默认 10）。

**账号：** 用邮箱验证码登录。不登录也能用：记录只存在这台设备上，同伴用简单模式（关键词规则 + 固定追问）。登录后 AI 同伴和云端同步才会打开。AI 连不上或者当天次数用完时，也会自动换成简单模式，记录照常保存。

设置 → AI 用量 里可以看到今天和本月的调用次数和 token 数。

## 本地运行 / 发布

- 本地：在这个文件夹里运行 `python3 -m http.server 8000`，打开 http://localhost:8000
- 发布：整个文件夹可以直接放到 GitHub Pages、Netlify 或 Vercel，没有构建步骤。
- 手机上用浏览器打开后，“添加到主屏幕”就像一个 App。

## 版本管理

网页 App 本身就是“热更新”：推送到 `main` 以后，用户下次打开就是新版。要防的是**还开着的旧页面**（手机主屏幕上的 App 可能几天不关）和**浏览器缓存**，它们会用旧代码继续读写数据。

三个版本号，都在 `js/version.js`：

| 名字 | 管什么 | 什么时候改 |
|---|---|---|
| `APP_VERSION` | 前端代码 | 每次发布 |
| `DATA_SCHEMA` | 保存的记录长什么样 | 记录的结构变了（同时在 `store.js` 的 `MIGRATIONS` 里加一步） |
| `API_VERSION` | 前端和 Worker 之间的约定 | 请求或返回的格式变了，旧的一方会看不懂 |

旧版本怎么知道自己旧了：

1. App 启动、回到前台、每 30 分钟读一次 `version.json`。有新版本：底部出现“有新版本，刷新”。低于 `minVersion`：整屏提示必须刷新，云同步暂停。
2. 每个发给 Worker 的请求都带 `x-waymark-client`。低于 Worker 的 `MIN_CLIENT` 就返回 426，App 显示同样的整屏提示。
3. 云端或备份里有比当前代码更新的数据结构：不合并、不覆盖，提示刷新。同步游标不前进，刷新后会重新拿到。

**发一个普通新版本**

```bash
./scripts/release.sh 0.2.1
git commit -am "Release 0.2.1" && git push
```

脚本会改 `version.js`、`version.json`，以及 `index.html` 里的 `?v=`（防止浏览器把新旧文件混着用）。

**发一个旧版本必须淘汰的版本**（比如改了数据结构）

```bash
./scripts/release.sh 0.3.0 --min 0.3.0
```

再到 Cloudflare 后台给 Worker 加变量 `MIN_CLIENT = 0.3.0`（或改 `worker/index.js` 里的常量）。这样旧页面既会自己发现，也写不进云端。

注意：0.2.0 之前的版本没有这套代码，也不发送版本号，Worker 把它们当成 0.0.0。`MIN_CLIENT` 保持 0.0.0 就不会影响它们；以后调高，它们会收到 426，但只会显示普通的出错提示。

## 下一步可以做的

- 记录的状态更新（面试、offer）入口，次要层级
- “帮我列出该找谁”：根据 JD 生成要找的角色和 LinkedIn 搜索链接
- 每周回看用 AI 写一段总结
- 云端同步（登录后多设备共享数据）
- 语音输入
