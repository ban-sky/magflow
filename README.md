# MagFlow

自托管的磁力流水线：**多站点搜索 → qBittorrent 下载 → 自动上传网盘（AList / WebDAV）**，附带多用户 Web 控制台与 Android App。

> 仅用于你有权下载的内容。项目不内置任何资源站点清单，站点适配器由部署者自行配置，使用风险自负。

## 架构

```
┌─────────────┐   HTTPS    ┌────────────────────────────────┐
│ Web / App   │ ─────────► │ MagFlow Server (Node + SQLite) │
└─────────────┘            │  ├─ 索引器 + 限速 + 调度        │
                           │  ├─ 任务引擎（自动刷新/去重）    │
                           │  ├─ qBittorrent WebAPI 客户端    │
                           │  └─ 上传流水线（AList/WebDAV）   │
                           └───────┬───────────────┬────────┘
                                   │               │
                            ┌──────▼─────┐   ┌─────▼──────┐
                            │ qBittorrent│   │ AList      │
                            └────────────┘   └─────┬──────┘
                                                   │
                                          阿里云盘 / 天翼 / WebDAV …
```

## 快速部署（Docker）

```bash
git clone https://github.com/ban-sky/magflow.git && cd magflow
cp .env.example .env   # 填入至少 32 位的 JWT_SECRET
docker compose up -d --build
```

打开 `http://<服务器>:8080`，第一个注册的账号自动成为管理员。默认栈包含 MagFlow 与 qBittorrent，二者共享 `/downloads` 卷；需要阿里云盘/天翼云盘时用 `docker compose --profile alist up -d` 起 AList，再在「存储」页填 WebDAV 地址。完整步骤、反向代理、备份与回滚见 [docs/deploy.md](docs/deploy.md)。

## 本地开发

要求：Node.js ≥ 22.12、pnpm 11。

```bash
pnpm install
pnpm dev:server   # http://127.0.0.1:8080
pnpm dev:web      # http://127.0.0.1:5173
```

服务端环境变量（均有默认值）：

| 变量             | 默认                    | 说明                                        |
| ---------------- | ----------------------- | ------------------------------------------- |
| `PORT`           | `8080`                  | 监听端口                                    |
| `DATABASE_PATH`  | `./data/magflow.db`     | SQLite 文件路径，`:memory:` 用于测试        |
| `LOG_LEVEL`      | `info`                  | pino 日志级别                               |
| `CORS_ORIGIN`    | `http://localhost:5173` | 允许的跨域来源，多个用逗号分隔              |
| `APP_VERSION`    | `0.1.0-dev`             | 健康检查与页面展示的版本号                  |
| `JWT_SECRET`     | 首次启动自动生成        | 访问令牌签名密钥，≥32 字符                  |
| `QBIT_URL`       | 未设置                  | qBittorrent WebUI 地址，如 `http://qb:8080` |
| `QBIT_USERNAME`  | 未设置                  | qBittorrent 用户名                          |
| `QBIT_PASSWORD`  | 未设置                  | qBittorrent 密码                            |
| `QBIT_SAVE_PATH` | 未设置                  | 可选，qBittorrent 内保存目录                |

## 已实现能力

- **多用户认证**：首个注册用户自动成为管理员；访问令牌 15 分钟、刷新令牌 30 天单次轮换，重复使用会吊销全部会话；管理员可建用户、停用、重置密码。
- **多站点搜索**：Torznab、RSS/Atom、HTML（选择器可配）三类适配器，跨站点并行抓取、按 infohash 去重、按做种数排序；每站独立最小请求间隔，单站失败不影响整体。
- **刷新任务**：每个任务一个关键词，可配刷新间隔、刷新次数上限、最低做种、包含/排除关键词、体积上限、每轮最多下载数、自动下载开关；调度器按 `next_refresh_at` 轮询，暂停/继续即时生效。
- **下载与上传**：命中磁力去重后交给 qBittorrent；完成后自动上传到本机目录或 WebDAV（AList/OpenList 挂载阿里云盘、天翼云盘等），按任务配置保留做种或删除种子/文件；失败记录原因并冷却重试。
- **通知**：ntfy、Bark、Telegram、Webhook 四种通道，可订阅刷新命中、任务完成、上传成功、失败事件；另提供 WebSocket 事件流。
- **Web 控制台**：Apple HIG 风格，明暗色自适应，覆盖搜索、任务、下载、站点、存储、通知、用户、设置全部操作。
- **Android App**（`app/`，Flutter）：登录后可查看刷新任务、触发刷新、查看下载进度与服务器事件；支持自定义间隔与次数的自动刷新、服务器地址切换。见 [app/README.md](app/README.md)。

## 质量门禁

```bash
pnpm typecheck   # tsc --noEmit（含 shared 构建）
pnpm lint        # prettier --check
pnpm test        # vitest
pnpm build       # shared → server → web
```

CI 在 GitHub Actions 上执行同一组命令（`.github/workflows/ci.yml`）。

## 构建与产物

| 目标         | 命令 / 工作流                                               | 产物                                                    |
| ------------ | ----------------------------------------------------------- | ------------------------------------------------------- |
| 服务端 + Web | `pnpm build`                                                | `apps/server/dist`、`apps/web/dist`（Fastify 托管 SPA） |
| 容器镜像     | `docker build -t magflow:dev .`；`docker` 工作流            | 单架构（分支）/ amd64+arm64（tag）                      |
| Android APK  | `app` 工作流（debug）、`release` 工作流（tag，按 ABI 拆分） | Actions artifact / GitHub Release                       |
| 发布         | `git tag v0.1.0 && git push origin v0.1.0`                  | 镜像 + APK + `SHA256SUMS`                               |

App 的 `android/` 平台工程由 CI 用 `flutter create` 生成，仓库只保留 `lib/` 与 `pubspec.yaml`；本地构建方式见 [app/README.md](app/README.md)。

## 文档

- [部署手册](docs/deploy.md)：compose、qBittorrent、AList、反代、备份与回滚
- [发布与验收](docs/release.md)：版本号、tag 流程、校验和、已知限制
- [App](app/README.md)：本地运行与签名说明

## 状态

| 里程碑 | 内容                                     | 状态   |
| ------ | ---------------------------------------- | ------ |
| M0     | monorepo 骨架、健康检查、SQLite 迁移、CI | 完成   |
| M1     | 多用户认证、搜索、刷新任务、上传、通知   | 完成   |
| M2     | Web 控制台（Apple HIG）                  | 完成   |
| M3     | 多架构镜像、compose、部署文档            | 完成   |
| M4     | Flutter Android App                      | 完成   |
| M5     | E2E、发布打磨、校验和                    | 进行中 |

## 许可

MIT，见 [LICENSE](LICENSE)。仅用于管理你有权访问的资源，站点清单与下载内容由使用者自行负责。
