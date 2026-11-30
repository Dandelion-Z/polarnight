# 移动端真机联调（Development Build）指南

本文件说明如何为 `apps/mobile` 构建 Development Build，并用局域网连接本机运行的服务端。
不包含任何密钥；`EXPO_PUBLIC_*` 会被打进 bundle，只放公开配置。

## 1. 前置条件

| 需要          | 说明                                                                |
| ------------- | ------------------------------------------------------------------- |
| Node.js + npm | 仓库根目录已安装依赖（`npm install`）                               |
| Android       | 一台 Android 手机（开启“开发者选项 → USB 调试”），或 Android 模拟器 |
| iOS           | 一台 iPhone；**安装到真机需要 Apple ID 与设备注册**（见第 5 节）    |
| 网络          | 电脑与手机处于同一 Wi-Fi；Windows 需放行 3000 / 8081 端口           |
| EAS（可选）   | `npx eas-cli login` 需要 Expo 账号；不登录也可以走本机原生构建      |

> 由于使用了 `expo-build-properties`、`expo-image-picker` 等配置插件，**Expo Go 不能替代
> Development Build**：权限文案、明文 HTTP 开关等原生配置只在构建原生包时生效。

## 2. 环境变量

复制模板并填写开发机局域网 IP：

```bash
cd apps/mobile
cp .env.example .env
```

```dotenv
EXPO_PUBLIC_APP_ENV=development
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.23:3000
EXPO_PUBLIC_SOCKET_BASE_URL=
```

- 真机上 `localhost` 指向手机自己，必须用电脑的局域网 IP。
- `production` 环境只接受 HTTPS，且拒绝回环地址（`src/config/api-base-url.ts` 校验）。
- 修改 `.env` 后需要重启 Metro。

## 3. 启动本地服务端

```bash
# 仓库根目录；HOST=0.0.0.0 让手机能访问，默认只监听 127.0.0.1
HOST=0.0.0.0 npm run dev:server
```

手机浏览器访问 `http://<电脑IP>:3000/health` 应返回健康检查结果；不通时检查防火墙与
“专用网络”放行规则。

## 4. 构建 Development Build

### 4.1 Android（APK）

```bash
cd apps/mobile
npx eas build -p android --profile development
```

产物是可直接安装的 APK（`distribution: internal`）。没有 EAS 账号时改用本机构建：

```bash
npx expo run:android --device
```

本机构建需要 JDK 17 与 Android SDK。

USB 连接时也可以不依赖局域网，把端口映射到手机：

```bash
adb reverse tcp:3000 tcp:3000
adb reverse tcp:8081 tcp:8081
# 然后把 EXPO_PUBLIC_API_BASE_URL 设为 http://127.0.0.1:3000 重新打包/Metro 重启
```

### 4.2 iOS（真机）

`eas.json` 里有两个 iOS 配置：

- `development`：iOS **模拟器**版本（`ios.simulator: true`），不需要 Apple 账号；
- `development:device`：真机版本。

iOS 真机有两种拿到可安装包的方式：

| 方式                         | 前置条件                                                | 说明                                                                         |
| ---------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------- |
| EAS 云构建（推荐）           | **Apple Developer Program 会员（$99/年）** + 设备注册   | 需要你的 Apple 账号；免费账号无法云构建真机包（免费签名只在本地 Xcode 有效） |
| 本机 `expo run:ios --device` | macOS + Xcode + Apple ID（免费账号也可，签名 7 天过期） | 不需要会员，但必须有 Mac；Windows 无法完成                                   |

本项目不会代做登录、注册设备或签名，也不会索取 Apple 凭据。

```bash
npx eas build -p ios --profile development:device
```

本机有 Xcode 时（macOS）也可以直接：

```bash
npx expo run:ios --device
```

## 5. 需要你手动完成的事项

1. **Expo 账号**：`npx eas-cli login`（免费账号即可，云端构建需要排队）。
2. **iOS 真机**：EAS 云构建需要 **Apple Developer Program 会员资格**（付费），
   构建时会让登录 Apple 账号、选择团队并注册设备 UDID；
   若只有免费 Apple ID，则只能在本机用 macOS + Xcode 构建（`npx expo run:ios --device`），
   签名 7 天过期，且无法在 Windows 上完成。
   这一步需要你的账号密码 / 双重验证，本项目不会代做，也不会索取凭据。
3. **首次 Android 云端构建**会生成/上传 keystore（EAS 会询问是否由它托管）。
4. **局域网可达性**：确认手机与电脑同网段、防火墙放行 3000（API）与 8081（Metro）。

## 6. 日常开发启动

构建安装过一次 Development Build 之后：

```bash
cd apps/mobile
npx expo start --dev-client
```

用手机上的 Development Build 扫描二维码（或输入 `exp://<电脑IP>:8081`）加载 JS。
JS 改动热更新，不需要重新构建；只有改动 `app.json` / 原生依赖时才需要重新构建。

## 7. 网络与安全配置现状

| 配置              | 位置                                                                              | 说明                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android 明文 HTTP | `app.config.ts` + `expo-build-properties`                                         | **按构建 Profile 自动决定**：`development` / `development:device` 为 `true`；`preview` / `production` 为 `false` 且**`EXPO_PUBLIC_ALLOW_CLEARTEXT=1` 也无法打开**；本机构建（无 Profile）跟随 `EXPO_PUBLIC_APP_ENV`（`production` 关闭）。Profile 由 `eas.json` 各配置 `env.POLARNIGHT_BUILD_PROFILE` 声明，`EAS_BUILD_PROFILE` 仅作兜底 |
| iOS ATS           | `app.json` → `ios.infoPlist.NSAppTransportSecurity.NSAllowsLocalNetworking: true` | 允许本地网络；ATS 对裸 IP 不生效，局域网 IP 可直连                                                                                                                                                                                                                                                                                       |
| 相册权限          | `app.json` → `expo-image-picker.photosPermission`                                 | 中文文案；相机/麦克风权限已显式关闭                                                                                                                                                                                                                                                                                                      |
| 基址校验          | `src/config/api-base-url.ts`                                                      | 生产拒绝 http 与回环地址，开发环境回环仅告警                                                                                                                                                                                                                                                                                             |

## 8. 构建 Profile 与明文开关的对应关系

`eas.json` 每个 Build Profile 都在 `env` 里显式声明自身类型（`POLARNIGHT_BUILD_PROFILE`），`app.config.ts` 优先读它，因此 Profile 改名后只需同步这个变量：

| Profile              | `POLARNIGHT_BUILD_PROFILE` | Android 明文 HTTP |
| -------------------- | -------------------------- | ----------------- |
| `development`        | `development`              | 开启              |
| `development:device` | `development:device`       | 开启              |
| `preview`            | `preview`                  | 关闭（强制）      |
| `production`         | `production`               | 关闭（强制）      |

本机 `expo prebuild` / `expo run:android` 没有 Profile，此时按 `EXPO_PUBLIC_APP_ENV` 判断。

## 9. 常见问题

- **白屏 / 连不上 Metro**：确认手机与电脑同网段，`npx expo start --dev-client --host lan`。
- **`Network request failed`**：多数是基址仍是 `localhost`，或服务端只监听 `127.0.0.1`。
- **相册没有中文提示**：说明装的是 Expo Go 或旧包，需要重新构建 Development Build。
- **端口占用**：Metro 默认 8081，可在启动时用 `--port` 指定。
