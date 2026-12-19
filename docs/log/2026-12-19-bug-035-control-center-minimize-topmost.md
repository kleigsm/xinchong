# 2026-12-19 · BUG-035：控制中心最小化后桌宠失去置顶，看起来无法交互

- 处理人：林予炫
- 分支：`fix/bug-035-control-center-minimize-topmost`
- 问题池：`docs/testing/issues.md` BUG-035（P1）
- 修复版本：v0.1.3 + BUG-034 修复后的本地构建（`D:\xinchong\dist\win-unpacked\XinChong.exe`）
- 相关：BUG-030（控制中心打开时桌宠临时让出置顶）、BUG-034（托盘 hide→show 输入失效，是另一问题）

## 现象

用户报告刚打开的芯宠“无法交互”。主日志显示：控制中心打开后 `[window] displayMode=floating onTop=false clickThrough=true`，之后鼠标反复进入 / 离开桌宠，`[hit] cursor on pet → ignore=false` 正常，但没有任何 `[state] click/drag` 事件。

检查窗口状态：

- 控制中心窗口 `Visible=true`、`Iconic=True`（已最小化），不是隐藏；
- 桌宠窗口 `Visible=true`，但 Win32 `WS_EX_TOPMOST=false`；
- `settings.json` 里 `alwaysOnTop=true`、`displayMode=floating`；
- 桌宠位置上的 `WindowFromPoint` 命中的是另一个前景窗口，不是芯宠；
- 没有 `[tray] window hidden/shown`，也没有 BUG-034 的 `input rearmed after show`，因此不是 BUG-034 复发。

即：控制中心虽然已经最小化到任务栏，桌宠仍停在“让出置顶”的状态；在它上面的普通窗口盖住了它，真实鼠标点击到不了桌宠。

## 复现

1. 启动芯宠（全局悬浮、始终置顶开启）；
2. 打开控制中心；
3. 点标题栏的最小化按钮；
4. 尝试点击桌面上的桌宠。

修复前可稳定复现：控制中心 `IsIconic=true`，桌宠 `WS_EX_TOPMOST=false`。恢复控制中心再关闭（hide）才恢复。

## 根因

`settings-window.ts` 之前只监听 `show` 和 `hide`：

```ts
win.on("show", () => setSettingsWindowVisible(true));
win.on("hide", () => setSettingsWindowVisible(false));
```

`setSettingsWindowVisible(true)` 会把 `window.ts` 里的 `settingsCoversPet` 置为 true；而 `applyDisplayMode()` 在 `settingsCoversPet=true` 时强制 `onTop=false`（BUG-030 的设计：控制中心显示时桌宠不要压住设置内容）。

但是 Windows 上最小化触发的是 `minimize` 事件，不是 `hide`；最小化后 `win.isVisible()` 仍可能为 true。于是 `settingsCoversPet` 一直为 true，桌宠永远不置顶。之后另一个窗口（本次是前景中的 DSH 窗口）盖在它上面，看起来就像“点击没反应”。`[hit]` 是主进程的几何命中检测，不代表真实点击事件已经送达。

## 修复

新增 `src/main/settings-window-layer.ts`：

```ts
win.on("show", sync);             // visible && !minimized 才让桌宠让出置顶
win.on("restore", sync);          // 从最小化恢复 → 再次让出
win.on("minimize", () => setCovering(false)); // 最小化 → 立即恢复桌宠置顶
win.on("hide", () => { setCovering(false); onHide?.(); }); // 保留 hide 的 AI 临时任务清理
```

`settings-window.ts` 用 `attachSettingsWindowLayer(win, setSettingsWindowVisible, resetAiSpriteTask)` 统一绑定；不改 BUG-030 的既定策略，也不改 `window.ts` 的置顶计算。

## 验证

- `pnpm typecheck` ✅
- `pnpm test`：**24 files / 218 passed**（新增 `src/main/settings-window-layer.test.ts` 2 条：最小化→释放置顶→恢复→重新让出；hide 仍触发 AI 临时任务清理）
- `pnpm build` ✅；`electron-builder --win dir --x64` ✅
- 修复前探针（真实运行中的旧构建）：`cc: minimized=True`、`topmost=False`、`-ExpectFixed` exit 1。
- 修复后（`D:\xinchong\dist\win-unpacked\XinChong.exe`，Windows 11，150% 缩放）：
  - 控制中心可见时：`topmost=False`（符合 BUG-030）；日志 `displayMode=floating onTop=false`;
  - 通过 UIA `Window.SetWindowVisualState=Minimized` 最小化后：控制中心 `minimized=True`、桌宠 **`topmost=True`**，日志新出现 `[window] displayMode=floating onTop=true clickThrough=true`；
  - 恢复控制中心（UIA Normal）后：`topmost=False`（符合预期）；再次最小化：`topmost=True`;
  - 探针 `-ExpectFixed` 退出码 0：`PASS: 控制中心最小化后，桌宠仍置顶`。
- 用户随后实测确认“好像没问题了”。主日志 2026-12-19 14:01:08–14:01:46 UTC 出现真实操作产生的
  `[state] idle → click`、`click → pat`、`pat → angry`、`[petpet] start/end` 等记录，以及窗口位置变化，
  证明桌宠点击、摸头等交互已恢复。本轮自动化本身没有使用系统级鼠标注入，未伪造该步。

## 后续边界

这次只处理控制中心最小化 / 恢复的置顶层联动。未改其它显示模式（仅窗口内本来就不置顶，是设计行为）；未改多显示器 / 200% 缩放的边界。若后续有其它“让出置顶后不恢复”的入口，应统一走 `attachSettingsWindowLayer` 这套联动，而不是另写 `show/hide`。

## 后续复测：置顶恢复不等于输入恢复（BUG-036）

BUG-035 修复并实测后，用户继续使用并切换外观时再次报告“无法交互”。进一步用 CDP 捕获证明：
此时 `topmost=true`、命中时 `WS_EX_TRANSPARENT=false`、`WindowFromPoint` 已命中芯宠，但真实点击只有
`pointerup/mouseup`，没有 `pointerdown/mousedown`。这是独立的输入路径丢失，已由 BUG-036 的
`applyDisplayMode()` 统一 `rearmInputAfterShow()` + hit-test epoch 修复。BUG-035 只解决置顶残留，完整修复以
`docs/log/2026-12-19-bug-036-pointerdown-after-window-state.md` 为准。
