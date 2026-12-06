# 发布与验收

## 版本号

- 根 `package.json`、`apps/server/package.json`、`apps/web/package.json`、`packages/shared/package.json`：`0.1.0`
- App：`app/pubspec.yaml` 的 `version: 0.1.0+1`
- 打 tag：`git tag v0.1.0 && git push origin v0.1.0`

打 tag 会触发两个工作流：

| 工作流        | 产物                                                                                               | 位置                             |
| ------------- | -------------------------------------------------------------------------------------------------- | -------------------------------- |
| `docker.yml`  | 多架构镜像 `linux/amd64,linux/arm64`                                                               | `ghcr.io/ban-sky/magflow:v0.1.0` |
| `release.yml` | `app-arm64-v8a-release.apk`、`app-armeabi-v7a-release.apk`、`app-x86_64-release.apk`、`SHA256SUMS` | GitHub Releases                  |

分支推送只构建单架构镜像并跑一次冒烟（起容器 → 轮询 `/healthz` → 校验 `/api/v1/health`），不推送。

## 发布前清单

1. `pnpm typecheck && pnpm lint && pnpm test && pnpm build` 全绿。
2. `CI`、`docker`、`app` 三个工作流在目标 commit 上为 success。
3. 本地 `pnpm --filter @magflow/server test` 至少 66 个测试通过。
4. `docs/deploy.md` 步骤在一台干净机器上走通（compose 起服务 → 注册管理员 → 建站点 → 建任务）。
5. 校验和：下载 APK 后 `sha256sum -c SHA256SUMS`。

## 安装与升级

- 服务端：
  ```bash
  docker compose pull && docker compose up -d
  ```
  数据库在 `magflow-data` 卷，升级前备份：
  ```bash
  docker run --rm -v magflow_magflow-data:/data -v "$PWD":/backup alpine \
    tar czf /backup/magflow-data-$(date +%F).tar.gz -C /data .
  ```
- Android：直接安装 `app-arm64-v8a-release.apk`（绝大多数手机）；覆盖安装会保留登录状态，服务器地址在「设置」里改。

## 回滚

- 镜像：`docker compose down && IMAGE=ghcr.io/ban-sky/magflow:v0.0.9 docker compose up -d`（compose 里把 `image:` 固定到旧 tag）。
- 数据库：停服务后用备份覆盖卷内容，再启动。
- APK：安装上一版 APK 覆盖即可；服务端 API 保持向后兼容，破坏性变更会升 minor。

## 已知限制

- APK 目前用 Flutter 默认调试签名，能侧载但不能上架；正式签名需要提供 keystore（`android/key.properties` + CI secrets `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`），工作流尚未接入签名步骤。
- App 只做查看/触发，不做本地下载；通知依赖服务端通道与 App 内 WebSocket 事件。
- 多架构镜像在 tag 构建时用 QEMU 模拟 arm64，构建时间较长（约 10–15 分钟）。
- 网盘上传走 WebDAV，阿里云盘/天翼云盘需先由 AList/OpenList 挂载；未内置各网盘私有 API。
- 没有内置磁力站点清单，合规与站点可用性由部署者负责。
