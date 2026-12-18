# 2026-12-19 · BUG-034：托盘隐藏后再显示，桌宠无法交互

- 处理人：林予炫
- 问题池：`docs/testing/issues.md` BUG-034（P1）
- 复现版本：v0.1.2 打包版 `D:\xinchong\dist\win-unpacked\XinChong.exe`
- 修复：`rearmInputAfterShow()`（`src/main/window.ts`）+ 托盘显示处的调用

## 现象

左键单击系统托盘里的芯宠图标，桌宠隐藏；再次单击同一图标，桌宠重新出现。此时窗口能看到，
但用真实鼠标点击、拖拽桌宠均无反应；退出重启才恢复。用户报告连续点两次托盘图标即可复现，
且每次都会出现。

## 定位

1. 正常启动后，真实系统鼠标左键点击桌宠会正常产生 `[drag] start`、`[drag] end` 和
   `[renderer] [state] idle → click`。
2. 通过主进程 inspector 触发已注册的 Tray click 监听器（执行与真实托盘点击相同的
   `toggleWindow()`：`win.hide()` → `win.show()`），日志出现
   `[tray] window hidden` → `[window] displayMode=floating ...` → `[tray] window shown`；
   把光标移回桌宠，日志出现 `[hit] cursor on pet → ignore=false`，Win32 `WindowFromPoint`
   也命中芯宠窗口，`WS_EX_TRANSPARENT=false`。
3. 此时再发真实系统鼠标左键，**没有任何 `[drag]` / `[state]` 日志**。用 CDP 在渲染层监听 DOM
   事件：只收到 `pointerup` / `mouseup`，**没有 `pointerdown` / `mousedown`**。
   修复前没有 `pointerdown`，这才是无法交互的直接原因，并非命中检测或 `setIgnoreMouseEvents` 没切回来。
4. 对照与排除：
   - 同一次启动里，隐藏前的同样鼠标点击正常；
   - 隐藏→显示后再次 `win.show()`、`webContents.focus()`、`setFocusable(true/false)`、
     再调 `setIgnoreMouseEvents(false)`、在渲染层派发 `resize` 事件均无效；
   - `webContents.reload()` 可暂时恢复，但下一次 hide→show 又复现；
   - 对真实窗口做一次**原生** `setBounds({ width: width + 1 })` 后立刻还原原 bounds，
     `pointerdown` / `mousedown` 恢复。

**结论：** 这是 Windows 上 Electron 主窗口 `hide()` → `show()` 后的窗口输入路径问题：
窗口仍可见，窗口样式/命中检测/渲染层监听器都正常，但 Chromium 不再把鼠标按下事件送进页面；
一次真实原生 resize 会重新激活输入。

## 修复

- `src/main/window-geometry.ts` 新增纯函数 `getInputRearmBounds()`：给出「宽度 +1px」的临时 bounds
  和原 bounds，便于单测确认最终位置/尺寸精确还原。
- `src/main/window.ts` 新增 `rearmInputAfterShow(win)`：主窗口 `show()` 后同步执行
  `setBounds(width + 1)` → `setBounds(原 bounds)`，触发原生 resize 重新激活输入。
  两次调用在同一调用栈内完成，最终位置/尺寸不变，不进入尺寸守卫的周期采样。
- 调用点覆盖所有「把隐藏的主窗口重新显示」的入口：
  - `tray.ts` 的 `toggleWindow()` 显示分支（托盘左键显示/隐藏）；
  - `tray.ts` 的「把桌宠叫回屏幕」在窗口本来隐藏时；
  - `chat-input.ts` 的 `openChatInput()` 在窗口本来隐藏时（托盘菜单「说句话…」）。

## 验证

- `pnpm typecheck` ✅；`pnpm test`：**23 files / 216 passed**（+2 条 `getInputRearmBounds` 测试，
  原 214 条全部保留）；`pnpm build` ✅。
- **修复前（v0.1.2 打包版）**：真实系统鼠标点击能复现「无 pointerdown、无 state」；正常点击对照正常。
- **修复后（当前 main 的开发构建）**：连续两轮 hide→show，日志每次出现
  `[window] input rearmed after show 322x343`；真实系统鼠标点击恢复
  `pointerdown` / `mousedown` / `pointerup` / `mouseup` / `click`，气泡与动作有回应。
- **修复后（当前 main 的打包构建）**：
  - 启动后正常点击：`[state] idle → click`；
  - 托盘 hide→show：日志包含 `[window] input rearmed after show 322x343`，随后
    `[hit] cursor on pet → ignore=false`，真实系统鼠标点击再次触发
    `[drag] start/end` 与 `[state] idle → click`；
  - 真实拖拽：`[state] idle → drag` → 松手 `[state] drag → idle`；
  - 最终窗口 bounds 保持 `322x343`，本轮 50 行日志中 `尺寸异常` / `尺寸连续` 告警为 0。
- 本轮实测环境为 Windows 11 单屏 150% 缩放、`floating` 模式。多显示器 / 200% / `window` 模式
  未重新实机验证；修复使用 DIP bounds，与显示布局解耦，但升级 Electron 或换缩放环境后仍应回归本轮流程。
