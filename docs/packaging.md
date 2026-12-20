# 打包与发布

> 给要出安装包的人：一条命令出 zip，以及**打包后才会遇到**的坑。

---

## 两条命令

```powershell
pnpm build:win     # 免安装 zip（解压即用）
pnpm build:nsis    # 安装包 Setup exe（P3-6）
```

等价于：

```powershell
pnpm build                              # electron-vite 构建到 out/
pnpm electron-builder --win zip  --x64  # 或 --win nsis --x64
```

产物：

```
dist/
├── win-unpacked/                     ← 解压运行版（调试用）
├── xinchong-win-x64-0.1.1.zip        ← 免安装分发包，解压即用
└── XinChong-Setup-0.1.1.exe          ← 安装包（Setup）
```

### 安装包怎么用

- 双击 Setup → 中文向导 → 可选安装目录
- 默认装到**当前用户**：`%LOCALAPPDATA%\Programs\XinChong`，不需要管理员权限
- 装完自动建：桌面快捷方式「芯宠」、开始菜单「芯宠」、控制面板卸载项（`芯宠 0.1.1`）
- 静默安装：`XinChong-Setup-0.1.1.exe /S`
- 静默卸载：`"%LOCALAPPDATA%\Programs\XinChong\Uninstall XinChong.exe" /S /currentuser`
- 卸载**不删** `%APPDATA%\xinchong`（角色、设置、日志留着，重装后能接着用）

> 安装目录是纯英文（`XinChong`，不是「芯宠」）：Electron 在非 ASCII 路径下会静默崩溃（D-404），
> 所以 `electron-builder.yml` 里 `productName` 必须是英文，中文只出现在快捷方式显示名上。

---

## 当前体积（2026-12-09 实测，v0.1.1）

| 项目 | 大小 |
|---|---|
| 安装包 `XinChong-Setup-0.1.1.exe` | **111.1 MB** |
| zip 分发包 | **138.7 MB** |
| 解压后 | 313.5 MB |
| 其中 app.asar（我们的代码） | **≈0.13 MB** |

> 安装包比 zip 小 27 MB：zip 是整包 deflate，Setup 里是 NSIS 的 LZMA 固实压缩。
> 剩下的都是 Electron 运行时（Chromium + Node）。

**已做的体积优化**：
`electronLanguages` 只保留 `zh-CN` 和 `en-US`，语言包从 55 个减到 2 个，省了约 **45 MB**。

---

## 配置要点

配置在 `electron-builder.yml`：

| 配置 | 值 | 原因 |
|---|---|---|
| `electronDist` | `node_modules/electron/dist` | 直接用本地已装的 Electron，避免打包时再下 150MB |
| `files` | `out/**/*`、`package.json` | 只打构建产物，不带源码和文档 |
| `asar` | `true` | 代码打进 asar，防止误改 |
| `npmRebuild` | `false` | 没有原生依赖，跳过重建 |
| `electronLanguages` | `zh-CN`、`en-US` | 砍掉 53 个用不到的语言包 |

---

## 打包后才会遇到的四个坑

### 1. EPIPE：主进程一写日志就崩

**现象**：双击 exe 后弹出「A JavaScript error occurred in the main process」，
堆栈里是 `Error: EPIPE: broken pipe, write`，位置在 `console.log`。

**原因**：打包后的 GUI 应用**没有控制台**，stdout 是断开的管道。
而我们把渲染进程的 console 转发到主进程，一启动就写日志 → 抛错。

**已修**：`src/main/index.ts` 的 `setupLogging()` 在打包模式下把日志改写进
`%APPDATA%\xinchong\main.log`，不再碰 stdout。

### 2. `ELECTRON_RUN_AS_NODE=1` 会让 exe 静默退出

**现象**：双击 exe，进程一闪而过，**没有任何报错**，也没有窗口。

**原因**：环境变量 `ELECTRON_RUN_AS_NODE=1` 会让 Electron 以 Node 模式运行，
不启动 GUI。有些开发环境（或 IDE 插件）会设置它。

**排查**：命令行 `echo %ELECTRON_RUN_AS_NODE%`，有值就先清掉再运行。

### 3. 中文 / 长路径直接崩

和开发模式一样：Electron 在含中文的深路径下会启动即崩（`0x80000003`）。
**分发时提醒用户解压到** `E:\xinchong`、`D:\apps\xinchong` 这类短英文路径。

### 4. package.json 的中文被 PowerShell 写坏

**现象**：`electron-builder` 报 `JSON.parse` 失败，位置在 `modifyMainPackageJson`。

**原因**：PowerShell 5.1 的 `ConvertTo-Json | Out-File` 默认不是 UTF-8，
中文会变成乱码，甚至吞掉引号导致 JSON 非法。

**规矩**：改 `package.json` 一律用编辑器（或 `Get-Content -Encoding UTF8`），
**不要用 PowerShell 的 ConvertTo-Json 回写**。

---

## 发布前检查清单

- [ ] `pnpm typecheck` 通过
- [ ] `pnpm build` 通过
- [ ] `pnpm build:win` 成功产出 zip
- [ ] **干净机器**解压 → 双击 → 能看到桌宠
- [ ] 托盘图标正常
- [ ] 右键菜单能打开
- [ ] 点击有反应、有声音
- [ ] 退出后任务管理器无残留
- [ ] 记录 zip 体积到本文件

---

## 上传到 GitHub Release

```powershell
# 版本号先改 package.json 的 version
gh release create v0.1.0 .\dist\xinchong-win-x64-0.1.0.zip `
  --title "芯宠 v0.1.0" `
  --notes "首个可用版本：桌面悬浮、点击反馈、三套性格、静音勿扰"
```

官网的下载按钮指向 `releases/latest`，发版后自动生效。
---

## 实际发版记录

### v0.1.0（2026-11-06 04:10）

| 项 | 值 |
|---|---|
| Release | <https://github.com/kleigsm/xinchong/releases/tag/v0.1.0> |
| 资产 | `xinchong-win-x64-0.1.0.zip`，136.5 MB（143,083,796 字节） |
| 上传耗时 | **56 秒**（凌晨 04:00，实测 2.5 MB/s） |
| 官网 | 已切 `status: "available"`，按钮可点 |

**关键发现：上行速度随时间变化极大。**

| 时段 | 直连上传 |
|---|---|
| 21:00 | 51.7 KB/s（135MB 要约 44 分钟，断过） |
| 04:00 | **2.5 MB/s**（56 秒传完） |

差了 **48 倍**。所以大文件上传尽量安排在凌晨。

> 另外：`objects.githubusercontent.com` 在部分网络下直连不通，走代理可正常下载（实测 3.75 MB/s）。
> 国内用户下载可能需要代理，这一点要在官网上提示。
### v0.1.1（2026-11-09 20:34）

| 项 | 值 |
|---|---|
| Release | <https://github.com/kleigsm/xinchong/releases/tag/v0.1.1> |
| 资产 | `xinchong-win-x64-0.1.1.zip`，136.46 MB（143,085,748 字节） |
| 上传耗时 | **27 分钟**（20:07–20:34，实测 87 KB/s） |
| 内容 | 修复聊天输入框点不动；新增外观分区（透明度/动画速度/置顶） |

**同一份 136MB 的包，时段不同差 30 倍：**

| 时段 | 速度 | 耗时 |
|---|---|---|
| 20:00（晚高峰） | 87 KB/s | 27 分钟 |
| 04:00（凌晨） | 2.5 MB/s | 56 秒 |

晚高峰时走代理更慢（49 KB/s），只能直连硬扛。

**教训**：以后发版尽量排在凌晨；或者配 GitHub Actions 云端构建，彻底绕开本地上行。
---

## 安装包（P3-6）：踩过的坑与验收记录

### 坑 1：下载 NSIS 工具链 `read ECONNRESET`

`electron-builder` 第一次做 NSIS 时会从 GitHub 下三样东西：`nsis-3.0.4.1`、
`nsis-resources-3.4.1`、`winCodeSign`。国内网络下经常挂：

```
• downloaded label=nsis-3.0.4.1.7z progress=100%
⨯ read ECONNRESET
```

**解决**：换国内镜像（本次实测一次通过）：

```powershell
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
pnpm build:nsis
```

下完会缓存在 `%LOCALAPPDATA%\electron-builder\Cache`，之后再打包不用再下。

### 坑 2：证书检查让构建中断

和 zip 一样，没配签名证书时要关掉自动发现：

```powershell
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
```

### 自签名代码签名（v0.1.4 起）

`release.yml` 的打包步骤从 GitHub 仓库 secrets `CSC_LINK`（PFX 的 base64）和
`CSC_KEY_PASSWORD` 读取自签名代码签名证书。v0.1.4 的 CI 日志确认依次签名了
`dist\win-unpacked\XinChong.exe`、`elevate.exe`、NSIS 卸载器与
`XinChong-Setup-0.1.4.exe`。本机 `Get-AuthenticodeSignature` 返回 `Valid`
（签名者 CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B，自签名根在本机受信任）。

> 这是项目开发证书，**不是公开受信任 CA 签发的证书**。其他电脑仍可能提示
> 「未知发布者 / SmartScreen」；要彻底消除提示需要购买/申请公开受信任的代码签名证书。
> 未配置 CSC_LINK 的本地/PR 构建仍可设 `CSC_IDENTITY_AUTO_DISCOVERY=false` 跳过签名。

### 验收记录（2026-12-09，本机实测）

| 检查项 | 结果 |
|---|---|
| `XinChong-Setup-0.1.1.exe` 产出 | ✅ 111.1 MB |
| 静默安装 `Setup.exe /S` | ✅ 退出码 0 |
| 安装目录 | ✅ `%LOCALAPPDATA%\Programs\XinChong`（纯英文路径） |
| 桌面快捷方式「芯宠」 | ✅（本机桌面重定向到 `D:\Users\20982\Desktop`，也在那） |
| 开始菜单「芯宠」 | ✅ `%APPDATA%\Microsoft\Windows\Start Menu\Programs\芯宠.lnk` |
| 卸载注册项 | ✅ `芯宠 0.1.1`，`UninstallString` 指向 `Uninstall XinChong.exe /currentuser` |
| 安装后能启动 | ✅ 窗口标题「芯宠」，`renderer ready`，打包版诊断包可用 |
| 静默卸载 `/S /currentuser` | ✅ 安装目录 / 两个快捷方式 / 卸载项全部清除 |
| 卸载后用户数据 | ✅ `%APPDATA%\xinchong` 保留（设计如此）|

---

## GitHub Actions 云端构建（2026-12-14 配）

上行带宽只有 ~50 KB/s，本地传 135MB 包不现实。现在由 GitHub Actions 在云端构建：

| 工作流 | 何时跑 | 做什么 |
|---|---|---|
| `.github/workflows/build.yml` | push / PR / 手动 | 安装依赖 → typecheck → test → build → 打包 zip + 安装包 → 上传 artifact `xinchong-windows-x64` |
| `.github/workflows/release.yml` | 推 `v*` tag / 手动填 tag | 同上 → 用 `gh release create` 建 GitHub Release 并上传 zip + 安装包 |

### 怎么拿构建产物

1. 打开仓库 **Actions** → 选一次 `build-windows` 运行
2. 页面底部 **Artifacts** 下载 `xinchong-windows-x64`
3. 解压后就是 `xinchong-win-x64-<版本>.zip` 与 `XinChong-Setup-<版本>.exe`

### 怎么发版

1. `docs/releases/<tag>.md` 写好更新日志（没有的话会自动 `--generate-notes`）
2. 在 `main` 上打 tag 并推：`git tag v0.1.2 && git push origin v0.1.2`
3. `release` 工作流自动建 Release 并把两个产物挂上去
4. 改 `xinchong-site` 的 `lib/release.ts`（版本号 / 文件名 / 大小 / 日期 / 更新摘要）

认证：工作流用仓库自带的 `GITHUB_TOKEN`（`permissions: contents: write`），不需要额外 secret。
