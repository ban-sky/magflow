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

## 本地开发

要求：Node.js ≥ 22.12、pnpm 11。

```bash
pnpm install
pnpm dev:server   # http://127.0.0.1:8080
pnpm dev:web      # http://127.0.0.1:5173
```

服务端环境变量（均有默认值）：

| 变量            | 默认                    | 说明                                 |
| --------------- | ----------------------- | ------------------------------------ |
| `PORT`          | `8080`                  | 监听端口                             |
| `DATABASE_PATH` | `./data/magflow.db`     | SQLite 文件路径，`:memory:` 用于测试 |
| `LOG_LEVEL`     | `info`                  | pino 日志级别                        |
| `CORS_ORIGIN`   | `http://localhost:5173` | 允许的跨域来源，多个用逗号分隔       |
| `APP_VERSION`   | `0.1.0-dev`             | 健康检查与页面展示的版本号           |

## 质量门禁

```bash
pnpm typecheck   # tsc --noEmit（含 shared 构建）
pnpm lint        # prettier --check
pnpm test        # vitest
pnpm build       # shared → server → web
```

CI 在 GitHub Actions 上执行同一组命令（`.github/workflows/ci.yml`）。

## 状态

| 里程碑 | 内容                                     | 状态   |
| ------ | ---------------------------------------- | ------ |
| M0     | monorepo 骨架、健康检查、SQLite 迁移、CI | 进行中 |
| M1     | 多用户认证、索引器与限速、搜索、监控任务 | 未开始 |
| M2     | qBittorrent 联动、上传流水线、通知、E2E  | 未开始 |
| M3     | Web 控制台（Apple HIG）                  | 未开始 |
| M4     | 多架构镜像、compose、发布                | 未开始 |
| M5     | Flutter Android App                      | 未开始 |

## 许可

私有项目，保留所有权利。
