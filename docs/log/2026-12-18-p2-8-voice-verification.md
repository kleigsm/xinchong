# 2026-12-18 · P2-8 台词发声 · 验收实测

- 处理人：林予炫（代码链路，PR #108）
- 语音素材：胡汇兴（PR #118，2026-12-17 已合入 main）
- 验证基线：`main` `36e7573`
- 对应验收：`docs/BACKLOG.md` P2-8 + `docs/tasks/voice-plan.md` 阶段 1

## 结论

| 验收项 | 结果 | 证据 |
|---|---|---|
| 174 条台词 × 3 套音色，离线 ogg，运行时只播文件 | ✅ | 519 个 ogg / 3.58 MB；用台词重算哈希与三个目录逐一对上；**打包版**点击实际播放三套音色 |
| 静音 / 勿扰下不出声 | ✅ | 打包版实测：静音点击有气泡、无 `[voice]`；勿扰点击无气泡、无 `[voice]` |
| 台词发声开关关闭不出声 | ✅ | 打包版实测：有气泡、无 `[voice]`；重新打开后恢复播放 |
| 包体增加 ≤ 4 MB | ✅ | 语音资源 3,752,863 字节 = 3.58 MB（未压缩上界） |
| 空闲 CPU 不上升 | ✅ 观察 | 播放后 14 秒内 `[perf] cpu=0%–0.2%`、mem 436–444 MB、5 个进程 |
| 缺失音频时静默、不报错 | ⚠️ 仅单测 | `src/renderer/voice.test.ts`「空表（还没生成音频）返回 null，调用方静默」通过；现在 174 条台词都有音频，打包版没有可触发的缺文件分支 |
| 三套性格音色能明显区分 | ✅ 客观数据；主观听感需人耳 | 三个不同的本机 OneCore 语音；同一哈希三段时长不同（见下） |
| 点击后 50 ms 内出声 | ⚠️ **未稳定达标** | 页面内 13 次测量：19–91 ms，中位约 60 ms（见下） |

**一句话**：P2-8 的任务板验收项（素材 / 播放 / 静音勿扰 / 体积）实测通过；`voice-plan.md` 清单里的「50ms 内出声」没有稳定达成，记录为体验观察项，没有为此改代码。

## 测试环境与方法

- Windows 11（10.0.26200）、Electron 45.2.1、2560×1600 @150%（DIP 工作区 1707×1067）
- 打包版：`corepack pnpm exec electron-builder --win --dir --x64` → `dist/win-unpacked/XinChong.exe`（未签名）
- 隔离数据：`--user-data-dir=D:\xinchongup\.t\profile-p28-pkg2`，不碰真实的 `%APPDATA%\xinchong`
- 操作：CDP `Input.dispatchMouseEvent` 在 `#pet` 中心（窗口内 161,262）发 `mousePressed` + `mouseReleased` 模拟真实点击；`Page.captureScreenshot` 截图；日志读打包版 `userData/main.log`
- 控制变量：两次点击间隔 ≥1.4 秒，避免触发「双击=摸头 / 连点三下=生气」；所有截图与下列日志来自同一轮打包版运行
- 命令：`pnpm typecheck` ✅、`pnpm test` 151 passed / 16 files ✅、`pnpm build` ✅

## 实测 1：三套性格点击都播放

打包版 `main.log` 原文：

```
2026-12-18T05:20:09.317Z [log] [renderer] [voice] 播放 shy/5f1a0b9f（昨晚睡得好吗）
2026-12-18T05:20:12.301Z [log] [renderer] [voice] 播放 shy/7dfcdcf5（别一直盯着我）
2026-12-18T05:20:14.981Z [log] [renderer] [voice] 播放 cheerful/3398343c（戳我干嘛呀）
2026-12-18T05:20:17.677Z [log] [renderer] [voice] 播放 tsundere/77d246ae（你手很闲吗）
```

| 害羞 | 开朗 | 傲娇 |
|---|---|---|
| ![](img/2026-12-18-p2-8-shy.png) | ![](img/2026-12-18-p2-8-cheerful.png) | ![](img/2026-12-18-p2-8-tsundere.png) |

上面的 `[voice] 播放` 日志写在 `audio.play()` 的 promise resolve 之后；整轮打包版日志 `播放失败` 0 次、`没有音频` 0 次。

## 实测 2：静音 / 勿扰 / 发声开关

| 状态 | 点击后气泡 | 气泡可见 | 新增 `[voice]` 日志 |
|---|---|---|---|
| 静音 `muted=true` | `我才没在等你` | 是 | 0 |
| 勿扰 `dnd=true` | 保持隐藏 | 否 | 0 |
| 发声开关 `voiceEnabled=false` | `戳够了没有` | 是 | 0 |
| 重新打开发声开关 | `别以为我高兴` | 是 | 1（`tsundere/3f8146ab`） |

打包版日志里对应的时间线（静音、勿扰、开关关各点了一次，中间都没有 `[voice]` 行）：

```
2026-12-18T05:20:21.829Z [renderer] [state] idle → click          ← 静音
2026-12-18T05:20:21.830Z [renderer] [audio] skip click (muted=true, volume=0.6)
2026-12-18T05:20:26.173Z [renderer] [state] idle → click          ← 勿扰（无 audio / voice 行）
2026-12-18T05:20:28.526Z [renderer] [state] idle → click          ← voiceEnabled=false
2026-12-18T05:20:30.865Z [renderer] [state] idle → click          ← 重新打开
2026-12-18T05:20:30.885Z [renderer] [voice] 播放 tsundere/3f8146ab（别以为我高兴）
```

| 静音（有气泡、不发声） | 勿扰（无气泡） | 发声开关关（有气泡、不发声） |
|---|---|---|
| ![](img/2026-12-18-p2-8-muted.png) | ![](img/2026-12-18-p2-8-dnd.png) | ![](img/2026-12-18-p2-8-voice-off.png) |

## 实测 3：素材完整性与音色

- 三个目录 `src/renderer/assets/voice/{shy,cheerful,tsundere}/` 各 173 个 `.ogg`，合计 **519 个 / 3,752,863 字节 = 3.58 MB**
- 从 `src/renderer/pets/index.ts` 重算 174 条台词的 `sha1(trim(text))[:8]`，得到 173 个唯一哈希（「（偷偷看你）」在害羞和傲娇里各出现一次）；三个目录均为 **missing=0 / extra=0**
- 音色来源：本机 OneCore 已装 `Yaoyao` / `Huihui` / `Kangkang` 三个中文语音
- 同一哈希在三套音色下的时长（ffprobe，秒）：

| 哈希 | 害羞 Yaoyao | 开朗 Huihui | 傲娇 Kangkang |
|---|---:|---:|---:|
| 006b7433 | 1.66 | 1.12 | 1.34 |
| 024a874f | 1.40 | 0.97 | 1.13 |
| 061da7fb | 2.51 | 1.92 | 2.03 |
| 0c49d6b4 | 2.25 | 1.55 | 1.81 |
| 0dcb1c9d | 2.57 | 1.84 | 2.07 |

（与素材 PR 设的语速一致：害羞 −2 最慢，开朗 +2 最快，傲娇 0。）

## 实测 4：延迟（未达标项）

开发态页面内计时：挂钩 `mouseup` 事件与 `console.log`，记录点击到 `[voice] 播放` 日志的时间；该日志在 `audio.play()` promise resolve 后写出。

| 轮次 | 次数 | 点击 → 语音日志（ms） |
|---|---:|---|
| 第 1 轮 | 3 | 51.8 / 50.0 / 45.7 |
| 第 2 轮 | 5 | 63.7 / 78.0 / 60.3 / 61.9 / 45.0 |
| 第 3 轮 | 5 | 91.0 / 77.3 / 19.1 / 45.6 / 61.2 |

- 合计 13 次：**19–91 ms，中位约 60 ms；其中 5 次 ≤50 ms**
- `voice.play()` 的调用本身很快：与点击音效的 `play()` 调用只差 0.2–0.5 ms；耗时主要发生在 `audio.play()` 到 promise resolve
- 打包版从注入点击到轮询看到日志：25–111 ms（含 CDP 往返与轮询/落盘开销，不作为精确延迟）
- 结论：**`voice-plan.md` 的「点击后 50 ms 内出声」未稳定达标**。本次没有为此改代码；如要达标，需要预加载/预解码音频之类的优化，另开任务处理。

## 实测 5：空闲 CPU

`XINCHONG_PERF=1` 启动（开发态，隔离 profile），点击播放一次后空闲 14 秒的采样：

```
[perf] cpu=0%   mem=442MB procs=5
[perf] cpu=0.1% mem=437MB procs=5
[perf] cpu=0.2% mem=443MB procs=5
[perf] cpu=0.1% mem=444MB procs=5
[perf] cpu=0.1% mem=444MB procs=5
```

（`[perf]` 每 5 秒采样一次；这 5 行是播放前后连续采样中的一部分，播放后没有持续的 CPU 占用。）

## 没覆盖到的

- 主观听感：三套音色是否「好听 / 明显区分」需要人耳抽查；上面的客观数据只能证明是三个不同语音、时长/语速不同
- 缺失音频分支：现在每个内置台词都有文件，只在单测里验证了「返回 null → 静默」；没有为了测试临时删素材
- 仅测了本机单屏 150%；多显示器/其他缩放不在本轮范围
