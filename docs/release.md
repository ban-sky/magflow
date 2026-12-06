# 发布与验收

## 版本号

- 根 `package.json`、`apps/server/package.json`、`apps/web/package.json`、`packages/shared/package.json`：`0.1.0`
- App：`app/pubspec.yaml` 的 `version: 0.1.0+1`
- 打 tag：`git tag v0.1.0 && git push origin v0.1.0`

打 tag 会触发两个工作流；没有本地 git 权限时，也可以让提交信息带上 `[release] vX.Y.Z` 推送 main（release 工作流自动发布），或在 Actions 页面手动 `Run workflow`（`release` 填版本号、`docker` 填镜像 tag）：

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

## APK 签名

`release` 工作流在 `app/android/app/build.gradle.kts` 读取 `android/key.properties`：CI 用仓库 secrets 生成密钥库与配置，缺失时退回调试签名。

### 生成证书（本地执行，需要 JDK 的 keytool）

```bash
ALIAS=magflow
PASSWORD='替换成强密码'
keytool -genkeypair -v -keystore magflow-release.p12 -alias "$ALIAS" \
  -keyalg RSA -keysize 2048 -validity 10000 -storetype PKCS12 \
  -storepass "$PASSWORD" -keypass "$PASSWORD" \
  -dname "CN=MagFlow, O=MagFlow, C=CN"
base64 -w0 magflow-release.p12 > magflow-release.b64
```

### 写入 GitHub secrets

Settings → Secrets and variables → Actions，新增：

| Secret                      | 值                                  |
| --------------------------- | ----------------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | `magflow-release.b64` 的内容        |
| `ANDROID_KEYSTORE_PASSWORD` | 上面的 `PASSWORD`                   |
| `ANDROID_KEY_ALIAS`         | `magflow`                           |
| `ANDROID_KEY_PASSWORD`      | 与 `ANDROID_KEYSTORE_PASSWORD` 相同 |

证书与密码务必离线备份；丢失后同一包名无法覆盖升级。

### 验证

```bash
apksigner verify --print-certs app-arm64-v8a-release.apk
```

## 已知限制

- APK 未配置签名 secrets 时退回 Flutter 调试签名，只能侧载；配置后为自签名证书（见「APK 签名」），仍不能直接上架 Google Play。
- App 只做查看/触发，不做本地下载；通知依赖服务端通道与 App 内 WebSocket 事件。
- 多架构镜像在 tag 构建时用 QEMU 模拟 arm64，构建时间较长（约 10–15 分钟）。
- 网盘上传走 WebDAV，阿里云盘/天翼云盘需先由 AList/OpenList 挂载；未内置各网盘私有 API。
- 没有内置磁力站点清单，合规与站点可用性由部署者负责。
