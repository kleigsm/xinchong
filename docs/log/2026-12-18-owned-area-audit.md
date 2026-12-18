# 2026-12-18 · 林予炫负责部分全量复审（任务板 11 项）

- 审查人：林予炫（本轮为自审 / 复核）
- 基线：`main` **2939465**（工作区干净；含最新控制中心导航 PR #126）。合入本报告时 main 已到 **a5091fc**（#124 图标 / tray、#127 问题池新增、#128 本报告）；#127 新增的 6 条待修不改变本报告对 11 项的实测结论，但当前问题池已不是 0（见下）
- 审查对象：`docs/BACKLOG.md` 中领取人为「林予炫」的 11 项，以及这些任务书里的验收条目
- 验证对象：最新打包版 `D:\xinchong\dist\win-unpacked\XinChong.exe`（隔离 `userData` + CDP / 主进程 inspector）；NSIS 使用 `dist\XinChong-Setup-0.1.2.exe`
- 原始证据：`docs/testing/audits/2026-12-18/`（JSON / 命令输出 / 崩溃日志）；截图另见下方

> **后续（2026-12-18 晚）**：本报告记录的 3 条未达项（P2-7 / P2-8 / P2-12）以及随后 #127 新增的 BUG-028–033
> 已由 [`2026-12-18-bug-pool-028-033-and-acceptance-fixes.md`](2026-12-18-bug-pool-028-033-and-acceptance-fixes.md)
> 修复并复测；本页保留当时的原始审计结论与证据。

## 结论

**不能写成「全部完成 / 全部通过」。**

11 项任务的代码和主流程都在、绝大多数验收项实测通过；但本轮实测仍有 **3 条验收阈值未达标**。
其中前两条是此前验收清单里已记录或未闭合的项，第三条是本次补测发现的：

| # | 任务 | 未达标项 | 本轮实际结果 |
|---|---|---|---|
| 1 | **P2-7** 话术逻辑增强 | 「连续点击 15 次 + 拖拽 5 次，没有一句话重复出现（含跨场景）」 | 真实点击 15 次只有 **12 句不重复**；第 13–15 次分别重复了第 1–3 句（`（脸红）`、`……还要戳吗`、`我、我没躲`） |
| 2 | **P2-8** 台词发声 | 「点击后 50 ms 内出声」 | 本轮 5 次：**21.5–61.2 ms，3/5 ≤ 50 ms**（中位 33.4 ms）；此前 13 次为 19–91 ms、5/13 ≤ 50 ms → 未稳定达标 |
| 3 | **P2-12** 视觉升级 | 「点击有粒子/闪光反馈，且不遮挡角色超过 300 ms」 | 真实点击生成 3 个 `✦` 粒子，`animation-duration: 380ms` + delay 0/30/60ms；`MutationObserver` 看到最后节点到 **455.7ms** 才移除；特效层 `pointer-events:none`（不挡操作），但视觉时长超过 300ms 阈值 |

对应地，任务板状态不应在这一轮被改写成「全部测试通过」。上面的 3 条需要负责人决定是补实现 / 补素材，还是调整验收口径。

## 本轮跑过的命令

| 命令 | 结果 | 原始输出 |
|---|---|---|
| `pnpm typecheck` | ✅ 退出 0 | [`typecheck.txt`](../testing/audits/2026-12-18/typecheck.txt) |
| `pnpm test` | ✅ **17 files / 168 passed** | [`test-all.txt`](../testing/audits/2026-12-18/test-all.txt) |
| 岗位相关单测（12 个文件） | ✅ **12 files / 121 passed** | [`test-owned-verbose.txt`](../testing/audits/2026-12-18/test-owned-verbose.txt) |
| `pnpm build` | ✅ 退出 0 | [`build.txt`](../testing/audits/2026-12-18/build.txt) |
| `node scripts/check-backlog.mjs` | ✅ BACKLOG 138 行结构正常 | [`check-backlog.txt`](../testing/audits/2026-12-18/check-backlog.txt) |
| `node scripts/issues.mjs` | 审查基线 2939465：27 条 / 待修 0 条；#127 合入后当前 main（a5091fc）：**33 条 / 待修 6 条**（BUG-028–033）；`issues.txt` 保存的是审查基线时的输出 | [`issues.txt`](../testing/audits/2026-12-18/issues.txt) |

## 逐项结论

| 任务 | 结论 | 本轮实测证据 |
|---|---|---|
| **P1-9** 双通道模式 | ✅ 通过 | 窗口模式：`displayMode=window`，`alwaysOnTop` 设置仍为 `true`，但主进程 `BrowserWindow.isAlwaysOnTop()` 为 `false`；OS 探针 `WS_EX_TRANSPARENT=false`、`WindowFromPoint` 命中桌宠。全局悬浮：`isAlwaysOnTop=true`、`WS_EX_TRANSPARENT=true`、`WindowFromPoint` 穿透到下面的窗口。见 [`p1-9-os-probe.txt`](../testing/audits/2026-12-18/p1-9-os-probe.txt)、`ui-audit.json` 的 `displayMode` |
| **P1-13** 隐私设置页 | ✅ 通过 | 独立「隐私」tab；数据清单 7 项、大小实时扫描、逐项清除（`logs` 16237B → 清后重开 56B）、日志开关（关时切页 +0B，开时 +63B）、清除全部（`chats,pets,voice-packs,logs,settings`，settings.json 删除，总量 1439→578B）；页面正文含发送/不发送清单与 DPAPI 文案。见 `ui-audit.json` 的 `privacy` / `privacyLogs` / `logsClear` / `clearAll` |
| **P1-14** 设置面板可访问性 | ✅ 核心验收通过（未做读屏软件实测） | 键盘 8 tab 循环：`appearance→sound→behavior→chat→system→privacy→about→pets`，焦点跟随；`Home/End` 正常；焦点环 `solid 2px`；漫游 `tabindex` 只有当前项为 0；手开 / 系统 `prefers-contrast: more` 高对比度均生效；Esc 第一下退出输入框、第二下隐藏窗口；快捷面板 Tab 焦点环 `solid 2px`。见 `ui-audit.json`、[高对比度截图](img/2026-12-18-audit-high-contrast.png) |
| **P2-5** 话术引擎 | ✅ 单测通过；实机早/午场景正常 | `line-engine.test.ts` **16 passed**（不重复 / 库不够轮换 / 空场景回退 click / night 门禁 / setBank 清历史 / 冷却 8 条等）；实机首击 morning 命中真实 `morning` 台词池，第二击命中 `click` 池（见 P2-7 证据） |
| **P2-7** 话术逻辑增强 | ⚠️ **部分通过，有 1 条验收失败** | ✅ morning（首击「昨晚睡得好吗」，`lastActiveDate` 空→`2026-12-18`，同日第二击为 click 句）；✅ 本地意图（`你好→greeting`、`晚安→goodnight`、`今天好累→tired`，日志均有「未调用 API」）；✅ 主动说话默认关，打开后等 **301029 ms** 出现「要不要休息一下」，main 日志 `[idle] 主动说了一句`，期间无 click/drag；✅ 冷却 5→3→5 和主动开关 UI 可改；✅ 空闲 CPU 采样 0 / 0.1 / 0.1 / 0.1%；❌ 连续 15 次点击只有 12 个不同句子。见 `pet-audit.json`、[`audit-idle-long.json`](../testing/audits/2026-12-18/audit-idle-long.json)、[`perf-sample.txt`](../testing/audits/2026-12-18/perf-sample.txt) |
| **P2-8** 台词发声 | ⚠️ **部分通过，50ms 阈值未稳定达标** | ✅ 519 个 ogg / 3,752,863 bytes（3.58 MiB），三套性格均真实播放（`[voice] 播放 shy/…`、`cheerful/…`、`tsundere/…`）；✅ 静音时有气泡无 voice；✅ 勿扰时无气泡无 voice；✅ 发声开关关时关闭、再开恢复；❌ 本轮 5 次延迟 21.5–61.2ms（3/5≤50ms）。见 `pet-audit.json` 的 `voice` / `latency` / `muted` / `dnd` / `voiceOff` / `voiceBack` |
| **P2-9** 台词声音包 | ✅ 通过（文件夹选择对话框未自动化） | 11/11 流程项：UI 不勾授权拒绝导入、后端拒绝 cloned / 缺 authorization、合法包落盘 + 生效、隐私清单可见、可切回内置、可删除、`privacyClear('voice-packs')` 成功；3/3 播放项：全台词用户包命中日志 `[声音包 audit-all-voice]`、未命中包回退内置无后缀。见 [`p29-summary.json`](../testing/audits/2026-12-18/p29-summary.json)、[`voice-playback-audit.json`](../testing/audits/2026-12-18/voice-playback-audit.json)、[`p29-e2e.json`](../testing/audits/2026-12-18/p29-e2e.json) |
| **P2-12** 视觉升级 | ⚠️ **主体通过，点击特效时长超阈值** | ✅ 眨眼（MutationObserver 抓到 `scale(1, 0.9)`；关闭后 8.6s 无事件）；✅ 视线跟随 `--pet-gaze` 随位置改变，关闭后清空；✅ 阴影开关隐藏 `#pet-shadow`；✅ 拖拽 → 落地 `landing` 事件（`lift=9px`, `squash=0.05`）；✅ 五项开关 + 面板过渡 `page-in 0.16s` / `no-motion`；✅ 空闲 CPU 0–0.1%；❌ 点击特效 380–455.7ms > 300ms。见 `pet-audit.json`、[`fx-audit.json`](../testing/audits/2026-12-18/fx-audit.json) |
| **P2-15** 崩溃可观测性与诊断包 | ✅ 通过；路径脱敏规则由单测覆盖 | 四类钩子现场各出现一次：`unhandledRejection`、`uncaughtException`（进程仍 alive）、`child-process-gone`（GPU）、`render-process-gone`（killed renderer）；诊断 zip 4 个条目；种入 `apiKey` / `password` 后 zip 内 settings **0 命中**。见 [`diag-crashes.log`](../testing/audits/2026-12-18/diag-crashes.log)、[`crash-hooks.log`](../testing/audits/2026-12-18/crash-hooks.log)、[`crash-render-hook.log`](../testing/audits/2026-12-18/crash-render-hook.log)、[`diagnostics-audit-summary.json`](../testing/audits/2026-12-18/diagnostics-audit-summary.json) |
| **P3-6** NSIS 安装包 | ✅ 通过（安装产物为现有 0.1.2 Setup） | 118,807,755 bytes Setup；静默安装退出 0；`%LOCALAPPDATA%\Programs\XinChong` 存在（纯英文路径）；桌面快捷方式 / 开始菜单快捷方式 / 注册表卸载项 `芯宠 0.1.2` 均出现；装后启动成功（main.log 有 `renderer ready` / `settings ready`）；静默卸载退出 0 后安装目录、两个快捷方式、卸载项全部消失。见 [`p36-installer-audit.json`](../testing/audits/2026-12-18/p36-installer-audit.json) |
| **T4** 视觉检查清单 | ✅ 通过 | checklist 中 21 个截图链接 **0 缺失**；`docs/testing/shots` 实存 21 张 PNG；8 个一级 tab × 浅/深 = 16 张；另有高对比度 / 快捷面板 / 3 张光晕；当前 [`settings-appearance-dark.png`](../testing/shots/settings-appearance-dark.png)、[`settings-chat-dark.png`](../testing/shots/settings-chat-dark.png) 等均对齐最新 8-tab 导航。见 [`t4-audit.json`](../testing/audits/2026-12-18/t4-audit.json) |

## 未达标项展开

### 1. P2-7「连续点击 15 次 + 拖拽 5 次不重复」

真实打包版，切回害羞并清过引擎历史后，以 >1.2 秒间隔点击 15 次，逐次读气泡（`pet-audit.json#rapidClicks`）：

- 第 1–12 次：12 句各不相同；
- 第 13 次：`（脸红）`（第 1 次出现过）；
- 第 14 次：`……还要戳吗`（第 2 次出现过）；
- 第 15 次：`我、我没躲`（第 3 次出现过）。

根因不是「测试方法不对」：害羞 `click` 池只有 **12** 句，`historySize` 的有效窗口被 `pool.length-1` 限制为 11，冷却把剩余候选锁住时会按设计放宽到历史外的一句，所以第 13 次开始必然轮回到第 1–3 句。
**结论：这条原文验收在当前台词量下不通过；要么由内容侧补足至少 15 句 click 台词，要么由负责人改验收口径。**

### 2. P2-8「点击后 50ms 内出声」

本轮在打包版页内用 `mouseup → [voice] 播放` 日志量 5 次：

```
21.5 / 32.7 / 33.4 / 51.0 / 61.2 ms      (3/5 ≤ 50ms；中位 33.4ms)
```

此前完整验收（`docs/log/2026-12-18-p2-8-voice-verification.md`）的 13 次为 **19–91ms，中位约 60ms，5/13≤50ms**。
**结论：不能宣称稳定达到 50ms；功能（播放/静音/勿扰）是通的，阈值是未完成项。**

### 3. P2-12「点击特效不遮挡角色超过 300ms」

`fx-audit.json`：点击后 100ms 有 3 个 `.fx.fx-click`（`✦`），每个 `animation-duration: 380ms`，delay 为 0 / 30 / 60ms；`MutationObserver` 记录：

```
t=5.2ms   count=3
t=395.5ms count=2
t=425.5ms count=1
t=455.7ms count=0
```

`#fx-layer { pointer-events: none; }`，不阻断点击；但按任务书「不遮挡角色超过 300ms」的原文，380ms + delay 的视觉时长 **超过阈值**。
**结论：P2-12 主体实现通过，但该验收项不通过；需要改 `BASE_MS.click`（先确认是否影响设计）或调整验收口径。**

## 未覆盖 / 覆盖边界

- P1-14：未做 NVDA / Windows 讲述人实测；导航是 `aria-current="page"`，没有完整 `role="tablist"/"tab"` 语义（此前 2026-12-10 日志已记录）。
- P2-8：三套音色「主观好不好听」没有自动评估；「缺失音频静默」仅由 `voice.test.ts` 覆盖（当前 519 个素材齐全，无法不临时删素材触发）；50ms 的计时起点是 `mouseup`，不是音频设备实际出声时刻。
- P2-9：自动化没点系统文件夹选择器（用 `voiceImport(sourceDir)` 等价入口）；损坏音频的真实播放回退未单独用坏文件测（单测 / 代码路径在）；测试包为仓库外临时素材，未进库。
- P2-12：未录 30 秒观察视频；本轮用 MutationObserver 抓到了眨眼（7.45s 时一次）、视线偏移、阴影开关、落地回弹事件与面板过渡；拖拽走的是 CDP 事件（不是真人鼠标，同之前 BUG-014 的限制）；「呼吸 / 轻微摇摆」的长期观感仍建议人眼过一遍。
- P2-15：隔离 profile 路径不含用户名，家目录 / Bearer 等脱敏规则由 `redact.test.ts` 10 条单测覆盖；本轮额外用种入的 `apiKey`/`password` 实测 zip 不泄漏。
- P3-6：使用现有 `dist/XinChong-Setup-0.1.2.exe`；该文件时间戳早于本轮最新导航改动，所以安装测试验证的是安装器行为，不验证安装包内含最新导航改动。
- 本轮不重复审计他人任务（P2-16/P2-17、P3-3、P3-4 等）和系统托盘真实点击。审查基线 2939465 时问题池脚本显示 27 条 / 待修 0 条；#127 合入后当前 main 为 **33 条 / 待修 6 条**（BUG-028–033，见 `docs/testing/issues.md`）；这些新条目不在本报告 11 项的复验范围内，也不作为「全部历史 BUG 已在当前 main 复测」的替代。

## 截图

- 当前 8-tab 外观页（T4 基线）：[`settings-appearance-dark.png`](../testing/shots/settings-appearance-dark.png)
- 当前 8-tab 聊天页：[`settings-chat-dark.png`](../testing/shots/settings-chat-dark.png)
- 当前隐私页（T4 基线）：[`settings-privacy-dark.png`](../testing/shots/settings-privacy-dark.png)
- 高对比度实测（本轮）：[`2026-12-18-audit-high-contrast.png`](img/2026-12-18-audit-high-contrast.png)
- 桌宠本体（本轮）：[`2026-12-18-audit-pet.png`](img/2026-12-18-audit-pet.png)
- 5 分钟主动说话实测：![idleLong](img/2026-12-18-audit-idle-long.png)
- 用户声音包播放实测：[`2026-12-18-audit-voice-pack.png`](img/2026-12-18-audit-voice-pack.png)

## 原始证据索引

全部在 [`docs/testing/audits/2026-12-18/`](../testing/audits/2026-12-18/)：

- `ui-audit.json` / `ui-audit-summary.json`：P1-9 / P1-13 / P1-14 / P2-7 UI / P2-12 UI / P2-15 系统入口；21/21 通过
- `pet-audit.json` / `pet-audit-summary.json`：P2-5/7/8/12 实机；16/18 通过，失败两条为 P2-8 50ms、P2-7 15 连点不重复
- `fx-audit.json`：点击特效 380–455.7ms（补充发现）
- `voice-playback-audit.json`：全台词用户包命中 / 未命中回退，3/3
- `p29-e2e.json` / `p29-summary.json`：P2-9 合规闸 / 导入 / 删除 / 清除，11/11
- `audit-idle-long.json`：5 分钟主动说话实测（301029ms，7 次轮询同句，main 日志有 `[idle] 主动说了一句`）
- `perf-sample.txt`：主动定时器开着的 4 次 CPU 采样
- `diag-crashes.log` / `crash-hooks.log` / `crash-render-hook.log`：四类崩溃钩子原文
- `diagnostics-audit-summary.json`：诊断包 4 个条目 + 种入密钥 0 命中
- `p1-9-os-probe.txt`：Win32 `WindowFromPoint` / `WS_EX_TRANSPARENT` 探针原文
- `t4-audit.json`：21 个 checklist 链接、0 缺失、21 张基准
- `p36-installer-audit.json`：NSIS 0.1.2 静默安装 / 启动 / 静默卸载记录
- `test-all.txt` / `test-owned-verbose.txt` / `typecheck.txt` / `build.txt` / `check-backlog.txt` / `issues.txt`

## 下一位接手人先做什么

1. 找负责人确认 **P2-7 验收口径**（补 click 台词 vs 放宽「15 次不重复」），不能自行把验收改绿。
2. 决定 **P2-8 50ms** 是接受现状（文档已注明未稳定达标）还是单开预加载 / 预解码优化。
3. 确认 **P2-12 点击特效 300ms 阈值** 是否要改 `BASE_MS.click`（改成 ≤300ms 会影响观感，先评审）。
4. 三处都不要在没改实现 / 没改口径的情况下把「测试全部通过」写进结论。
