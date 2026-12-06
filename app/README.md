# MagFlow App

Android 查看端：任务刷新、下载进度、事件通知与服务器地址设置。

## 本地运行

```bash
cd app
flutter pub get
flutter run
```

没有 `android/` 目录是有意为之：CI 用 `flutter create --platforms=android` 生成平台工程再构建，避免把模板 Gradle 文件锁死在仓库里。

登录页可改服务器地址；Android 模拟器访问宿主机用 `http://10.0.2.2:8080`，真机填局域网地址（如 `http://192.168.1.10:8080`），并允许明文 HTTP（CI 已在 Manifest 注入 `usesCleartextTraffic`）。

## 构建

推送到 `main` 且改动 `app/**` 会触发 `.github/workflows/app.yml`，产物为 `magflow-app-debug`（debug APK，未签名发布用）。

## 已知限制

- 目前只构建 debug APK；正式签名与 AAB 需要另行提供 keystore（`android/key.properties` + CI secrets）。
- App 不内置磁力站点列表，站点与任务都在服务端配置。
