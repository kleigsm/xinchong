# 2026-12-01 · P1-9 双通道模式（全局悬浮 / 仅窗口内）

## 背景

任务书原话：「全局悬浮」与「仅窗口内」可切换；窗口内模式不置顶、不穿透。
2026-11-05 因排期搁置，2026-12-01 林予炫认领。

## 两种模式的行为

| | 全局悬浮 `floating`（默认） | 仅窗口内 `window` |
|---|---|---|
| 置顶 | 跟随设置里的「始终置顶」（默认开，screen-saver 层） | **永不置顶**，即使设置里开着「始终置顶」 |
| 角色以外区域 | 鼠标穿透（由命中检测逐帧切换） | **整窗可点**，不穿透 |
| 命中检测轮询 | 跑 | 停止（整窗可点就不需要） |
| 典型用法 | 桌面常驻，不挡其他程序操作 | 当成普通小窗口，专注时不浮在最上面 |

切换是**即时**的：设置里点一下，主进程立刻改窗口属性，不用重启。

## 实现

| 文件 | 改动 |
|---|---|
| `src/shared/types.ts` | 新增 `DisplayMode = "floating" \| "window"` 与 `Settings.displayMode` |
| `src/main/display-mode.ts`（新增） | 纯判定：`normalizeDisplayMode` / `shouldAlwaysOnTop` / `isClickThroughEnabled` / `needsHitPolling`，不依赖 Electron，可单测 |
| `src/main/store.ts` | 默认 `floating`；读盘时把非法值收敛回 `floating`（手改 JSON 也不会崩） |
| `src/main/window.ts` | 新增 `applyDisplayMode()`：按模式统一切置顶 + 穿透；创建窗口、`ready-to-show`、托盘显示、设置改动全部走它 |
| `src/main/hit-test.ts` | `startHitTesting()` 增加「是否启用穿透」入参；仅窗口内模式直接 `setIgnoreMouseEvents(false)` 并停止轮询，切回来再恢复 |
| `src/main/api.ts` | 改 `displayMode` / `alwaysOnTop` 后立刻 `applyDisplayMode`；「恢复默认设置」把模式重置为 `floating` |
| `src/main/tray.ts` | 托盘显示 / 叫回屏幕时也走 `applyDisplayMode`，顺手修掉「叫回屏幕后无条件置顶」 |
| `src/renderer/settings/settings.ts` | 外观 → 显示：新增「显示模式」分段控件；仅窗口内模式下「始终置顶」的提示改成「不生效」 |

## 验证

`corepack pnpm typecheck` ✅ / `corepack pnpm test` ✅ **98 passed**（新增 `display-mode.test.ts` 6 条）/ `corepack pnpm build` ✅

真机日志（同一台 150% 缩放屏）：

```
# 全局悬浮
[window] displayMode=floating onTop=true clickThrough=true
[window] shown visible=true onTop=true

# 仅窗口内（settings.json 改成 "window" 后重启）
[window] displayMode=window onTop=false clickThrough=false
[window] shown visible=true onTop=false
[hit] 仅窗口内模式：整窗可点，停止命中检测
```

## 已知取舍（要在评审时说清楚）

- 「不穿透」意味着**窗口的透明区域也会吃掉鼠标点击**（气泡区 320×340 里除了角色都算）。
  任务书就是这么要求的，但用户如果觉得挡手，后续可以改成「角色范围内可点、其余穿透」的折中方案。
- 仅窗口内模式下窗口仍然是 `focusable: false`，不会抢焦点——这是桌宠的既有约束，没改。

## 待确认

我对「仅窗口内」的理解是「桌宠窗口变成一个普通窗口」。如果原意是
「桌宠只在芯宠自己的窗口里显示、桌面上不出现」，那是另一套做法（要新开一个容器窗口），
需要评审时确认。
