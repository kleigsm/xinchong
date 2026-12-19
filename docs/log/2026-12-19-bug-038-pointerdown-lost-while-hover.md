# 2026-12-19 · BUG-038：桌宠再次出现「右键正常、左键点击/拖动无反应」

- 处理人：高晟铭
- 分支：`fix/bug-038-pointerdown-lost`
- 问题池：`docs/testing/issues.md` BUG-038（P1）
- 现场：Windows 11 / 125% 缩放 / v0.1.3（`9c051b2` + 本修复）

## 现场与证据（修复前）

用户报告桌宠在屏幕上能右键、但左键点击和拖动都无反应。没有重启程序，先用 Win32 探针查了现场：

| 检查 | 结果 |
|---|---|
| `WindowFromPoint`（光标 1655,388） | 命中「芯宠」窗口（hwnd 9440712，1454,45 · 400×428 物理像素），没有被别的窗口盖住 |
| 窗口扩展样式 | `exStyle=0x08200008`：`WS_EX_TOPMOST=True`、`WS_EX_NOACTIVATE=True`、**`WS_EX_TRANSPARENT=False`** |
| 主进程命中日志（15:21:30 UTC） | `[hit] cursor on pet → ignore=false`，之后命中检测不再重设穿透 |
| 真实左键（按下 80ms 后抬起） | **没有任何** `[drag] start`、`[state] idle → click`；日志无新增 |
| 随后真实右键 | `15:23:26.972 [quick-panel] open at (916,100) from cursor (1324,310)`，右键/快捷面板正常 |

也就是说：窗口不是被遮挡、没有穿透、置顶/命中状态都对，拖拽状态也没有卡住（命中检测仍在跑），但
**左键的 pointerdown/mousedown 没有送达**。右键走的是 `contextmenu`、不依赖这一次 pointerdown，
所以呈现出「右键正常、左键点击和拖动全失灵」。这与 BUG-034 / BUG-036 是同一类现象。

当天 15:20:49 UTC 还有一次正常点击；之后是连续的快捷面板开合、光标在桌宠区域内外来回、以及一次
长达约 13 秒的拖动（期间触发过 `拖拽已持续 10s` 的兜底告警）。从 15:21:30 起左键就一直收不到。
重启后无法用单一步骤稳定复现成同一状态——**能确定的是失败态的测量结果，不能把某一个动作认成唯一触发条件**。
因此修复不再依赖某个触发点，而是让命中检测在光标位于桌宠上时主动兜底重新激活输入路径。

## 修复

### 1. 命中检测负责「输入心跳」

BEFORE：`rearmInputAfterShow()` 只在窗口状态变化（`applyDisplayMode` / 托盘 show / 聊天输入条打开）时调用；
命中检测只在 `inside` 变化时调用 `setIgnoreMouseEvents()`，光标一停在桌宠上就再也没有任何恢复动作。

AFTER（`src/main/hit-test.ts` + `src/main/index.ts`）：

- `startHitTesting()` 增加一个 `rearmInput` 回调（由 `index.ts` 传入
  `() => rearmInputAfterShow(win)`）。
- 光标**每次进入**命中区、重新应用 `setIgnoreMouseEvents(false)` 后，立即 rearm 一次；
- 光标停留期间每 **2 秒**心跳 rearm（`hit-test-rearm.ts` 的纯函数
  `shouldRearmHitTestInput()`，拖拽中/窗口不可见/光标不在区内不触发）；
- 拖拽期间暂停；拖拽结束后，下一次命中检测 tick 会重新 rearm。

这样即使输入路径在任意一次窗口/焦点状态变化后丢失，也有两个恢复时机：光标进入时立即恢复，
光标不动时 2 秒内自愈。右键面板不受影响。

### 2. 修掉 rearm 自身的尺寸漂移（开发中当场发现）

第一版心跳接上后日志出现：

```
size baseline 321x343
input rearmed after show 321x343
input rearmed after show 323x344   ← 一次 rearm 涨了
尺寸异常 324x345，校正为 321x343
尺寸连续两次校正未回，接受实际尺寸 324x345 为新基线
... 一秒后 325x347、329x351、337x359 ... 持续变大
```

原因是旧 `rearmInputAfterShow()` 把「当前 bounds」当恢复值；在这个 Electron + 125% 缩放上
`setBounds(当前宽+1) → setBounds(当前 bounds)` 每次会让实际尺寸多出约 1 DIP（实测
321×343 → 323×344 → 324×345）。以前 rearm 只偶尔调用，没暴露；2 秒心跳把它放大成了持续膨胀。

修复（`src/main/window.ts`）：rearm 的恢复尺寸不再取当前 bounds，而是用 show 之后捕获、
`startSizeGuard` 共用的 `baselineSize`（只取当前位置 x/y + 基线宽高）做临时/恢复两帧。
`window-geometry.ts` 同步注释：调用方必须传 baseline，不能拿已经涨大的当前 bounds。

### 3. 新增单测

`src/main/hit-test-rearm.test.ts` 3 条：首次进入立即触发、超过 2 秒心跳周期后触发、不在区内/
隐藏/拖拽中不触发。

## 验证

### 自动测试

- `pnpm typecheck` ✅
- `pnpm test`：**27 files / 226 passed**（原 26 files / 223 + 3 条新单测）✅
- `pnpm build` ✅；`electron-builder --win --dir --x64` ✅

### 真机复测（真实鼠标注入，Win32 `GetWindowRect`，125% 缩放）

启动修复后的打包版，光标移到桌宠上后停住 6.5 秒、再点击、再拖动：

```
15:38:32.993 [hit] cursor on pet → ignore=false
15:38:33.009 [window] input rearmed after show 321x343   ← 进入后立即 rearm
15:38:35.066 [window] input rearmed after show 321x343   ← 约 2 秒心跳
15:38:37.124 [window] input rearmed after show 321x343
15:38:39.195 [window] input rearmed after show 321x343
15:38:39.531 [drag] start anchor=(1049,164) window=(889,-99) offset=(160,263)
15:38:39.611 [renderer] [state] t=9055ms idle → click
15:38:40.542 [drag] start anchor=(1049,164) window=(889,-99) offset=(160,263)
15:38:40.650 [renderer] [state] t=10096ms idle → drag
15:38:41.024 [drag] end, window at (841,-131) ...
```

- 窗口尺寸在心跳期间始终是 **402×429 物理像素**（启动时/停 6.5 秒后/拖动后均一致），
  日志不再出现 `尺寸异常` 或新基线告警 → 第 2 条修复生效。
- 左键单击成功（`idle → click`），按住拖动成功（`idle → drag → idle`，窗口位置随光标移动），
  证明新增心拍没有破坏原有点击/拖拽。

### 关于「修复前那一次失灵」的对应关系

失败现场的最后一条关键日志是 `15:21:30.688 [hit] cursor on pet → ignore=false`，随后什么都没发生。
把这条日志放到修复后的流程里，它后面现在会紧跟 `input rearmed after show ...`；若光标不动，
2 秒后还会再 rearm 一次。rearm（宽度 +1 再恢复的 1px 原生 resize）正是 BUG-034 / BUG-036
两次实测中已验证能让同一类丢失的 pointerdown 恢复的机制。本修复只是补上这两个漏掉的调用时机，
并在之后增加了心跳，不再依赖用户先把光标移出再移入。

## 残留

- 现场触发序列没有稳定复现成自动化用例；本次修复是覆盖「输入路径运行中偶发丢失」这一类的
  自愈，不是找出 Electron 内核根因。
- 2 秒心跳仅作用于**全局悬浮**模式且光标在桌宠命中区（或输入条气泡的放行区）时；拖拽期间暂停。
- 本次没有实测读屏/多显示器/200% 缩放；它们的验证边界与最终报告一致。

