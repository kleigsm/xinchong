# 2026-12-18 · BUG-028–033 清零 + 三项验收缺口修复

- 处理人：林予炫
- 来源：用户要求「全部修」：`docs/log/2026-12-18-owned-area-audit.md` 查出的 3 条未达项 + #127 新增的 BUG-028–033
- 分支：`fix/bug-pool-028-033-and-acceptance`

## 1. P2-7「15 连点不重复」

**根因**：每个性格 click 池只有 12 句，`historySize` 的有效窗口被 `pool.length-1` 限制为 11；
第 13 次开始冷却把剩余候选锁住，旧逻辑会放宽冷却 → 必然重复前 3 句。

**修复**（`src/renderer/line-engine.ts`）：click 场景改为「严格选」——click 池无可用（不重复且未冷却）时，
按顺序接力 `idleLong` → `stretch` 池（同样是面对用户的轻量短句，且都有现成录音，不新增无声音台词）；
接力池也用完才回落到旧的「宁可重复也不哑掉」语义。其他场景行为不变。
测试：`line-engine.test.ts` 新增 3 条（15 连点、跨场景不重复、用完不哑），
另有 `line-engine-packs.test.ts` 对真实三套 `PACKS` 跑「15 click + 5 drag = 20 句不重复」。

**实测**（打包版，`pet-audit.json`）：连点 15 次得到 15 个不同句子：

```
1–12  12 句 click 原池台词全不重复
13    ……我等你很久了
14    不理我也没关系
15    （偷偷看你）
uniqueCount = 15, repeats = 0
```

## 2. P2-8「点击后 50ms 内出声」

**根因**：旧实现每次 `new Audio(url)`；即使缓存/预热 HTMLAudio，`audio.play()` promise 的 resolve 仍有 20–100ms 抖动。

**修复**（`src/renderer/voice.ts` + `main.ts`）：

- 内置台词改走 Web Audio：角色包内当前性格的全部 58 句在启动/切性格时异步 `fetch → decodeAudioData` 预热成 `AudioBuffer`；
- 点击时同步 `AudioBufferSourceNode.start()`（不再等媒体解析）；未预热完时仍退回旧 HTMLAudio 路径，不会哑掉；
- 停播 / 音量 / 静音 / 发声开关 / 用户声音包（P2-9）路径保持；`setVoicePack` 与内置 WebAudio 互不干扰。

**实测**（打包版，`latency-probe.json` 12 次 + `pet-audit.json` 5 次）：

```
mouseup → source.start() 返回（页面内 performance.now）：
12 次：0.4 – 1.5 ms，中位 0.6 ms，12/12 ≤ 50 ms
（修复前 HTMLAudio 为 19–91 ms，5/13 ≤ 50 ms）
```

口径：这是「点击 → 音频调度」的页面内耗时，**不是声卡硬件实际出声时刻**；硬件 / 系统混音延迟未单独测量。
该测量点也从「audio.play() promise resolve 后打日志」换成了 `source.start()` 之后（声音已经排入同一 AudioContext 的下一渲染量子）。

## 3. P2-12「点击特效不遮挡超过 300ms」

**修复**（`src/renderer/fx.ts`）：`BASE_MS.click` 380ms → **220ms**；3 个粒子 delay 0/30/60ms，
并给 click 的兜底清理从 +200ms 收紧到 +10ms。

**实测**（`fx-audit.json`）：3 个 `.fx-click`：

```
animation-duration = 220ms，delay = 0 / 30 / 60ms
MutationObserver：t=5.2ms count=3 → 233.5ms count=2 → 263.6ms count=1 → 294.1ms count=0
```

默认动画速度下 294.1ms 清空（< 300ms）；`#fx-layer { pointer-events:none }` 仍然不阻断点击。

## 4. BUG-028 125% 缩放尺寸守卫误报 / 循环 setSize

**修复**：

- `window.ts`：尺寸基线改为 `ready-to-show → win.show()` 之后 `captureSizeBaseline()`；不再用 show 前的取整值；
- `window-geometry.ts`：`SIZE_DRIFT_TOLERANCE = 2px`（125% 实测 320×341→320×343 是系统取整）；
- `normalizeWindowSize`：用 `setBounds` 把宽高钉回（resizable=false 时仅 `setSize` 不生效），
  同一尺寸告警去重；连续两次校不回则接受当前实测值为新基线，停止循环；
- IPC 拖拽的 `baseWidth/baseHeight` 也改用同一份 show 后基线（`getWindowBaseSize`）。

**实测**（`pos-size-fixes.json`）：

```
150%：size baseline 322x342；启动后 9 秒 尺寸异常 0 条
人为 +30px：353x373 → 约 2 秒后回到 323x343（容差内），尺寸异常 1 条 → 之后不再告警
强制 125%（--force-device-scale-factor=1.25，scaleFactor=1.25）：baseline 320x342，10 秒 尺寸异常 0 条
```

## 5. BUG-029 设置重渲染跳回顶部

**修复**：`settings.ts` 的 `render()` 在替换 `innerHTML` 前取旧页 `scrollTop`（`scrollTopAfterRender()`）；
同页重渲染保留，切 tab 才回到 0。`keyboard.ts` 加纯函数 + `keyboard.test.ts` 3 条单测。

**实测**（`ui-fixes.json`）：外观页滚到 500 → 点高对比度开关 → 仍 500；
再点一次关闭 → 500；点「显示模式」→ 500；切到聊天 → 0。

## 6. BUG-030 桌宠置顶遮挡控制中心

**修复**：`window.ts` 新增 `setSettingsWindowVisible()`；`settings-window.ts` 监听窗口 `show` / `hide`；
`applyDisplayMode()` 在控制中心可见时始终 `onTop=false`（即使此时改显示模式 / 置顶也不会顶回来），
隐藏后按当前显示模式恢复。没有把设置窗口改成 alwaysOnTop，也不改桌宠在其他时间的行为。

**实测**（`ui-fixes.json` + Win32 `WindowFromPoint`）：

```
控制中心显示中：pet isAlwaysOnTop=false；把桌宠窗口移到与控制中心重叠后，
WindowFromPoint 命中的 root = 控制中心 hwnd（不是桌宠）
控制中心显示中切 displayMode window→floating：pet 仍 onTop=false
隐藏控制中心：pet onTop=true，settings visible=false
再次打开：pet 又降下（onTop=false）
```

## 7. BUG-031 拖动后位置不保留

**修复**：`Settings` 新增 `petPositionX / petPositionY`（默认 null，store 读盘限制为有限数）；
`finishDrag` 后 `savePetPosition()`；启动时 `placeAtDefaultPosition()` 优先恢复，
`isWindowPositionUsable()` 校验所有显示器的工作区（失效 / 越界回退默认右下角）；
显示器变化夹回、托盘叫回后也保存新位置；恢复默认设置 / 清除全部会清掉位置。

**实测**（`pos-size-fixes.json`）：

```
主进程按真实 drag-start / drag-end 路径模拟拖到 (420,260)
→ settings.petPositionX/Y = 420,260
→ 退出重启：窗口 position = (420,260)，日志 restored position
→ 手改 settings 为 9999,9999 重启：日志 default position，不再使用越界坐标
```

## 8. BUG-032 资源占用口径

**修复**：

- 系统页「资源占用」：CPU / 内存的提示均为「全部芯宠进程合计（含打开的控制中心）」；
  内存明确写「不是『仅桌宠常驻』口径」；
- 托盘 `showPerfDialog()`：脚注改为「全部芯宠进程合计（含当前打开的控制中心等窗口）」+「目标：仅桌宠常驻时…」；
- `STATUS.md` / `perf-baseline.md`：把 330–336 MB / 4 进程标为「仅桌宠常驻、未打开控制中心」。

**实测**（`ui-fixes.json` + `fix-ui-system-page.png`）：系统页 innerText 含「全部芯宠进程合计」「含控制中心」「不是『仅桌宠常驻』口径」，
真实截图显示 591 MB / 6 个芯宠进程也标了「含控制中心等窗口」。

![资源占用口径说明](img/2026-12-18-fix-system-scope.png)

## 9. BUG-033 main.log 无轮转

**修复**：新增 `src/main/log-rotation.ts`（纯函数 + 4 条单测）；`logging.ts` 每次写前检查 1MB 上限，
超限 `rmSync(main.log.1)` + `renameSync(main.log → main.log.1)`（只留一代）再写新文件；
`privacy.ts` 的 logs 项合并统计两代、`KNOWN_ENTRIES` 加 `main.log.1`；`diagnostic-bundle.ts` 有上一代也一起导出。

**实测**（`ui-fixes.json`）：预置 1.1MB `main.log` 启动 → 第一轮轮转；再灌 >1MB 并切页触发 →
`main.log` 2.7KB / `main.log.1` 1.37MB，`main.log.2` 不存在；隐私清单 logs.bytes = 两文件之和、files=2。

## 验证汇总

| 项 | 结果 |
|---|---|
| `pnpm typecheck` | ✅ |
| `pnpm test` | ✅ **19 files / 185 passed**（新增：line-engine +3、line-engine-packs +3、window-geometry +4 语义更新、log-rotation +4、keyboard +3） |
| `pnpm build` + `electron-builder --win --dir --x64` | ✅ |
| `audit-pet-2026-12-18.mjs`（修复后复跑） | ✅ **18 / 18**（含 15 连点不重复、voice≤50ms、静音/勿扰/开关、眨眼/视线/阴影/回弹） |
| `fix-ui-2026-12-18.mjs` | ✅ **10 / 10**（BUG-029/030/032/033） |
| `fix-pos-size-2026-12-18.mjs` | ✅ **7 / 7**（BUG-028 / 031） |
| `latency-probe` | ✅ 12/12 ≤ 50ms（0.4–1.5ms，调度口径） |
| `audit-fx-2026-12-18.mjs`（修复后） | ✅ 最晚 294.1ms 清空 |
| 用户声音包播放回归 | ✅ 3 / 3（命中用户包 / 未命中回退内置） |
| 修复后空闲性能（`XINCHONG_PERF=1`） | CPU 0 / 0.1 / 0.1 / 0.1%；内存 474 → 468 MB（5 个进程含 Audio 服务）；与修复前 477 MB / 4 进程相近 |

原始证据：`docs/testing/audits/2026-12-18-fixes/`（`latency-probe.json`、`ui-fixes.json`、
`pos-size-fixes.json`、`pet-audit.json`、`fx-audit.json`、`voice-playback-audit.json`、`perf-after-fixes.txt` 等）。

## 限制 / 说明

- P2-8 的 0.4–1.5ms 是 `mouseup → source.start()` 调度耗时，**不包含声卡硬件实际上声延迟**；
  若要卡「声卡实际出声 < 50ms」需要音频回环硬件测试，超出本轮自动化能力。旧日志的 19–91ms 是 HTMLAudio promise resolve 口径，两者不完全同测量点。
- 预热是「当前性格的 58 句」；刚切性格/刚启动的极短时间内（预热还没完成）仍会走 HTMLAudio 旧路，不保证 ≤50ms；本轮 12 次测量均在预热完成后。
- BUG-028 的 125% 用 `--force-device-scale-factor=1.25` 近似，不是真改系统显示缩放设置；真实系统 125% 的间歇复现仍建议人工再确认。
- BUG-031 拖拽通过主进程真实 `drag-start/drag-end` + 实际光标位置模拟，不是真人鼠标长距离拖（与之前 BUG-014 限制同源）。
- BUG-030 的 z 序用 Win32 `WindowFromPoint` 验证重叠区域归属，未用真人鼠标点击控制中心按钮；设置页同屏截图仅用于资源文案核对。
- 诊断包在加入 `main.log.1` 后尚未重跑 P2-15 全链路；`log-rotation.test.ts` + 轮转现场覆盖 BUG-033；诊断包仅在源码层增加了可选条目。
