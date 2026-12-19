# 2026-12-19 · BUG-036：窗口状态切换后 pointerdown/mousedown 丢失（“置顶已恢复但仍点不动”）

- 处理人：林予炫
- 分支：`fix/bug-035-control-center-minimize-topmost`（与 BUG-035 同一轮交互问题修复）
- 问题池：`docs/testing/issues.md` BUG-036（P1）
- 关联：BUG-034（hide→show 后的同一类 Chromium 输入路径丢失）、BUG-035（最小化后未恢复置顶，是另一层问题）

## 现象与再定位

BUG-035 修复后，控制中心最小化时 `topmost` 已经能恢复，但用户继续操作后发现：

- 控制中心最小化、桌宠 `WS_EX_TOPMOST=true`；
- 光标落在角色上时 `hit` 正常把窗口设为 `ignore=false`；
- 进程探测 `WindowFromPoint` 命中的是芯宠窗口、`WS_EX_TRANSPARENT=false`；
- 但真实鼠标点击仍没有 `[drag] start` / `[state] ... → click`，拖拽无反应。

在 `--remote-debugging-port` 下用 CDP 给渲染层挂捕获监听，让用户做一次真实点击/拖动：

```
pointermove/mousemove: 426
pointerup/mouseup:       5
pointerdown/mousedown:   0   ← 完全没有
```

这与 BUG-034 的底层症状一致：窗口、命中检测、DOM 监听都在，但 Windows/Chromium 的透明窗口输入路径在一次窗口状态变化后不再派发“按下”事件（松开事件仍到）。

另一次复现中（此前已写入 `hit-test-state` 的临时复现）还发现一个状态不一致：
`applyDisplayMode()` 重写 `setIgnoreMouseEvents(true)` 后，`hit-test.ts` 的 `lastInside` 仍是 true，下一轮看到 inside 不变就提前 return，窗口停在 `topmost=true` 但 `WS_EX_TRANSPARENT=true`。两者叠加造成“已经恢复置顶但还是不能交互”。

## 修复

1. **统一入口 rearm（解决 pointerdown 丢失）**
   - `src/main/window.ts` 的 `applyDisplayMode()` 末尾：窗口可见时调用 `rearmInputAfterShow(win)`。
   - 原先只在托盘 show 等少量路径调用；现在任何置顶 / 显示模式 / 控制中心可见性触发的 `applyDisplayMode` 都会同步做一次原生 1px bounds 抖动并还原，重新激活 Chromium 输入路径。
   - 保留 BUG-034 的 `rearmInputAfterShow()` 和既有调用点；不改变最终位置。

2. **命中检测 epoch（解决穿透缓存不一致）**
   - 新增 `src/main/hit-test-state.ts`：`getHitTestEpoch()` / `invalidateHitTestState()`。
   - `window.ts` 每次在全局悬浮分支执行 `setIgnoreMouseEvents(true, { forward: true })` 后递增 epoch。
   - `hit-test.ts` 保存 `seenEpoch`；当 inside 没变但 epoch 变了，也重新执行 `setIgnoreMouseEvents(!inside)`，把 `ignore=false` 真正落回窗口。
   - 新增 `hit-test-state.test.ts` 1 条回归测试；更新类型注释。

## 验证

- `pnpm typecheck` ✅
- `pnpm test`：**25 files / 219 passed**
- `pnpm build` ✅；`electron-builder --win dir --x64` ✅
- BUG-035+036 修复打包版（`D:\xinchong\dist\win-unpacked\XinChong.exe`，Windows 11 / 150% / floating）在不挂调试器的真实鼠标测试中：
  - 控制中心最小化后日志：`displayMode=floating onTop=true clickThrough=true` → `input rearmed after show 322x342`；
  - 用户真实点击、连续点击、拖拽、摸头全部恢复：日志含 `[drag] start/end`、`[state] idle → drag`、`drag → idle`、`idle → click`、`click → pat`、`pat → angry`、`angry → idle` 与 `[petpet] start/end`；
  - 修复后 14:20:56–14:28:43 UTC 的同一轮日志：125 条状态切换、75 次 drag end、20 次 petpet start；经历控制中心显示/最小化多次后仍能交互；
  - 重开后 `WS_EX_TOPMOST=true`、命中时 `WS_EX_TRANSPARENT=false`、`WindowFromPoint` 返回芯宠窗口；无尺寸异常告警（1–2px 在既有 size guard 容差内）。
- 限制：rearm 是对 Electron/Chromium 透明窗口输入路径丢失的工程规避，不是修复 Chromium 内核；多显示器、200% 缩放、NVDA 等仍未实测。

## 结论

BUG-035 解决的是“最小化后不恢复置顶”；BUG-036 解决的是“置顶恢复后仍不派发 pointerdown”。
两层都需要，缺一不可。
