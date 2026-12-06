# 部署手册

MagFlow 以「一个服务 + 一个 qBittorrent + 可选 AList」的方式运行。控制台由 MagFlow 自己托管，对外只需要一个端口。

## 1. 准备

- Linux 服务器（amd64 / arm64），Docker 24+ 与 Compose v2。
- 一个域名与 HTTPS 证书（公网部署必须，密码与令牌都走明文以外的通道）。
- 磁盘：下载盘按单个任务体积峰值预留，上传完成后可按 `postAction` 自动删除。

## 2. 启动

```bash
git clone https://github.com/ban-sky/magflow.git
cd magflow
cp .env.example .env
openssl rand -base64 36; # 把输出填进 .env 的 JWT_SECRET
docker compose up -d --build
```

打开 `http://<服务器>:8080`。

**第一次注册的账号自动成为管理员**；之后注册接口关闭，成员由「用户」页创建。

## 3. qBittorrent 配置

1. 浏览器打开 `http://<服务器>:8081`，首次登录 `admin / adminadmin`，立即改密码并同步到 `.env` 的 `QBIT_PASSWORD`。
2. 设置 → 下载 → 默认保存路径改为 `/downloads`。
3. 设置 → Web UI → 关闭「对本地主机上的客户端跳过身份验证」，否则 MagFlow 会绕过认证失败。
4. `docker compose restart magflow` 让新密码生效。

## 4. 网盘：AList / OpenList 桥接

阿里云盘、天翼云盘、115、夸克等由 AList 提供 WebDAV，MagFlow 只依赖 WebDAV：

```bash
docker compose --profile alist up -d
docker compose exec alist ./alist admin set '你的管理密码'
```

打开 `http://<服务器>:5244`，在 AList 中添加网盘存储，然后回到 MagFlow：

- 存储 → 添加存储 → 类型 `WebDAV`
- 地址：`http://alist:5244/dav`（容器内互访）
- 用户名 / 密码：AList 的账号密码
- 根路径：例如 `/阿里云盘/电影`

「连接测试」通过后，新建任务时选择该存储即可。

> 阿里云盘开放平台对第三方应用有审核与限速要求；用 AList 复用其官方客户端授权是目前最稳妥的路径，MagFlow 不保存网盘账号密码。

## 5. 站点

支持三类索引源，均在「站点」页添加：

| 类型    | 说明                                                    |
| ------- | ------------------------------------------------------- |
| Torznab | Jackett / Prowlarr 的 `/api/v1/search` 地址 + API Key   |
| RSS     | 站点 RSS 地址，`{query}` 会替换为关键词，否则追加 `?q=` |
| HTML    | 任意搜索页，配置条目/标题/链接/做种/体积选择器（CSS）   |

每个站点有独立的最小请求间隔（默认 10 秒），搜索与任务刷新共用同一限速器。请只接入你有权访问的站点，并遵守对方的使用条款。

## 6. 反向代理（推荐）

Caddy 示例：

```
magflow.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Nginx 需要为 WebSocket 事件流保留 Upgrade 头：

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

同时把 `.env` 里的 `CORS_ORIGIN` 设为 `https://magflow.example.com`。

## 7. 备份、升级与回滚

```bash
# 备份（数据库 + 配置）
docker compose stop magflow
docker run --rm -v magflow_magflow-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/magflow-$(date +%F).tar.gz -C /data .
docker compose start magflow

# 升级
git pull
docker compose up -d --build

# 回滚：检出上一个 tag 后重新构建
git checkout v0.1.0 && docker compose up -d --build
```

数据库迁移是只增的 SQL 文件，向前兼容；回滚代码时请同时恢复备份的数据库。

## 8. 故障排查

| 现象                       | 检查                                                                    |
| -------------------------- | ----------------------------------------------------------------------- |
| 控制台 502 / 空白          | `docker compose logs magflow`；确认 `WEB_DIST=/app/web` 且镜像含 `web/` |
| 搜索全部失败               | 站点页「连接测试」；容器内能否访问站点域名；API Key 是否过期            |
| 任务刷新但无下载           | qBittorrent 未配置或认证失败；查看下载页失败原因与 `magflow` 日志       |
| 上传失败 `WebDAV 认证失败` | AList 账号密码、根路径是否存在；容器网络是否可达 `alist:5244`           |
| 收不到通知                 | 通知页「发送测试」；ntfy 服务器可达性与 topic 是否正确                  |
| 忘记管理员密码             | 停止服务，删除 `users` 表中该行后重启并重新注册（会重建管理员）         |

## 9. 安全清单

- [ ] `JWT_SECRET` 随机且 ≥32 字符，不进版本库
- [ ] qBittorrent WebUI 不直接暴露公网（compose 已绑定 127.0.0.1）
- [ ] 控制台走 HTTPS
- [ ] 定期备份 `/data` 卷
- [ ] 只接入合规索引源，下载内容自负责任
