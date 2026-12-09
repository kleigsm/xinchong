# 2026-12-09 · P2-15 崩溃可观测性与诊断包

- 处理人：林予炫
- 任务书：`docs/BACKLOG.md` P2-15（崩溃捕获 0.3d + 诊断包 0.7d）

## 一句话

桌宠以后再出事，用户点一下「系统 → 诊断 → 导出」，就能给我一个**脱敏过的 zip**，
里面有版本、系统信息、设置、运行日志和崩溃记录——不用再靠"我这儿也复现不了"。

![设置 → 系统 → 诊断](img/2026-12-09-p2-15-settings.png)

## 做了什么

### a) 崩溃捕获 → `crashes.log`

四类钩子，全部在 `src/main/crash-log.ts`：

| 钩子 | 记什么 |
|---|---|
| `uncaughtException` | 主进程未捕获异常（堆栈） |
| `unhandledRejection` | 未处理的 Promise 拒绝 |
| `render-process-gone` | 渲染进程崩溃（reason / exitCode / 页面 URL） |
| `child-process-gone` | GPU / utility 子进程崩溃（type / reason / exitCode） |

每条形如：

```
[2026-12-09T14:31:22.113Z] unhandledRejection app=0.1.1 electron=45.2.1 chrome=156.0.8078.75 node=24.22.1 platform=win32-x64 pid=25136
Error: 自检用异常
    at Timeout._onTimeout (...)
---
```

几个刻意的设计：

- **和 main.log 分开**：`crashes.log` 不受隐私页「记录运行日志」开关影响——
  用户关掉普通日志是隐私选择，但崩溃记录是排障底线。
- **有界**：单文件超过 256KB 就轮转成 `crashes.log.1`，只留一代。
- **`uncaughtException` 不退出进程**：桌宠是常驻小工具，一次异常就闪退比"某个动作失灵"更糟。
  记录后继续跑，代价是个别功能可能不正常——这个取舍写在这里，评审可以推翻。
- 写日志本身包在 try/catch 里：磁盘满、没权限也不能让排障代码把程序搞崩。

### b) 诊断包 → 一键 zip

`src/main/diagnostic-bundle.ts` + `src/main/zip.ts`：

```
xinchong-diagnostics-20261209-2231.zip
├── system-info.txt   版本 / Electron / Chrome / Node / 平台 / CPU / 内存 / 显示器 / 路径
├── settings.json     脱敏后的设置（丢掉 key/token/secret/password 字段）
├── main.log          运行日志（打包版才有；用户关掉日志就不会有这个文件）
└── crashes.log       崩溃记录（没崩过就不会有）
```

**为什么自己写 ZIP**：项目目前零运行时依赖，为一个几百 KB 的日志包引 `archiver`
要拖一串传递依赖不划算。`zip.ts` 不到 150 行：UTF-8 文件名、逐条选择 DEFLATE/STORE、
标准 CRC-32、EOCD——够用，而且有单测盯着字节结构。

### c) 脱敏（硬要求）

`src/main/redact.ts`，纯函数 + 单测：

| 规则 | 例子 |
|---|---|
| 家目录 → `%USER%` | `C:\Users\20982\AppData\Roaming\xinchong` → `%USER%\AppData\Roaming\xinchong` |
| 正/反斜杠、大小写混写都覆盖 | `c:/users/20982/...` 也替换 |
| 单独出现的用户名 | `owner=20982` → `owner=%USER%` |
| API Key | `sk-xxxxxxxx` → `[REDACTED-KEY]` |
| Bearer | `Bearer eyJ...` → `Bearer [REDACTED]` |
| 设置字段 | `chatKey` / `apiToken` / `clientSecret` / `dbPassword` 整字段丢弃 |

另外聊天 Key 本来就**不存在** settings.json 里（单独用 safeStorage 加密存），这里只是双保险。

## 验证（都是真跑出来的）

1. **崩溃钩子自检**（`XINCHONG_CRASH_TEST=1` 触发一条 rejection + 一条 throw）：
   两条都进了 `crashes.log`，带版本/平台/pid/堆栈；**进程仍然活着**（4 个 electron 进程）。
2. **诊断包真能解压**（不是只有单测）：
   ```
   Expand-Archive diagnostics-test.zip → crashes.log / main.log / settings.json / system-info.txt
   ```
   Windows 自带解压器能打开，说明 ZIP 结构合法。
3. **脱敏复查**：对解压出来的 4 个文件 grep `20982` / `C:\Users` / `sk-` —— 0 命中。
   `userData` 那行是 `%USER%\AppData\Roaming\xinchong`。
4. `typecheck` ✅ / `test` **116 passed**（新增 `redact.test.ts` 10 条、`zip.test.ts` 5 条）/ `build` ✅

## 局限与没做的

- **不做自动上报**：诊断包完全是本地文件，用户自己决定发给谁——和"不联网"的隐私承诺一致。
- **只有 CPU 时间/内存这类现成指标**，没接 GPU 崩溃；`child-process-gone` 能记到 type，
  但没有独立显卡驱动的日志。
- **`render-process-gone` 之后不做自动重载**：目前只记录，白窗口需要用户手动重开。
  自动 `webContents.reload()` 是下一步可以加的（要做的话得先确认不会无限重载）。
- 诊断包大小没做上限：日志走轮转，理论上可控（main.log 没有轮转，极端情况会大，见 P2-15 后续）。

## 开发期钩子（都在 env 后面，不影响正式包）

| 变量 | 作用 |
|---|---|
| `XINCHONG_CRASH_TEST=1` | 启动后 0.8s 触发 rejection、1.6s 触发 throw，验证 crashes.log |
| `XINCHONG_DIAG_TEST=1` | 启动 3s 后把诊断包写到 `userData/diagnostics-test.zip`，跳过保存对话框（自动化用） |

## 复查补丁（2026-12-09 23:07，验证时发现）

验收时发现一个**反向泄漏**：用户关掉「记录运行日志」后，每次启动仍会往 main.log 写一行
[store] loaded C:\Users\<用户名>\AppData\Roaming\xinchong——因为这行日志发生在
「读取设置决定开关」的过程中，那时开关还没生效（默认是开）。

修复：pp.whenReady() 里先 setLogWriteEnabled(false) 再读设置，读到的值才生效。

打包版实测（privacyLogs=false）：

| | 修复前 | 修复后 |
|---|---|---|
| 启动一次后 main.log 增长 | +100 字节（1 行，含用户名） | **+0 字节** |
| crashes.log | 正常写入 | 正常写入（不受开关影响） |
| 诊断包导出 | 正常 | 正常 |