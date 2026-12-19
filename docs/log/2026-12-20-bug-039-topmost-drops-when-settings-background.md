# 2026-12-20 · BUG-039：控制中心退到后台后，桌宠一直不置顶（始终置顶失效）

- 处理人：高晟铭
- 分支：`fix/bug-039-topmost-foreground`
- 问题池：`docs/testing/issues.md` BUG-039（P1）
- 环境：Windows 11 / 125% 缩放 / v0.1.3（`be12495` + 本修复）

## 现象与现场

用户报告：设置了「始终置顶」，但有些情况下桌宠会突然掉到其他窗口下面。

复现前读取当前桌面（未重启程序）：

| 检查 | 结果 |
|---|---|
| `settings.json` | `alwaysOnTop=true`、`displayMode=floating` |
| 当前前台窗口 | `芯宠 — DeepSeek Harness`（134676），不是控制中心 |
| 控制中心 | 可见（240,57 · 1055×709），**不是前台窗口**，`top=False` |
| 桌宠 | `WS_EX_TOPMOST=False`（top=False），被前台的 DSH 窗口盖住 |
| 日志 | 16:02:30 出现 `displayMode=floating onTop=false`，之后一直没恢复 |

不是 Windows 偶然把置顶弄丢，也不是设置没保存——**是 BUG-030 的“控制中心可见就让桌宠让位”一直生效**。
控制中心还在后台开着时，用户在别的程序里操作，桌宠就一直保持非置顶，看起来就是“突然掉下去了”。

## 根因

- BUG-030：控制中心盖住桌宠时，要临时把桌宠从置顶层放下来，避免挡住设置按钮。
- BUG-035：最小化不触发 `hide`，所以用 `settings-window-layer` 在 show / restore / minimize / hide
  时同步“是否让位”。
- 但这里同步的是 **`visible && !minimized`**：只要控制中心窗口没关、没最小化，即使它已经
  不是当前窗口，桌宠也一直 `onTop=false`。用户 Alt+Tab 去别的程序后，桌宠就被那些普通窗口盖住。
  这就是“有些情况会突然掉落不置顶”的主要触发。

另外，原代码没有任何“实际置顶状态是否还在”的守卫；若 Windows 在全屏切换、资源管理器重启
等情况把 `WS_EX_TOPMOST` 去掉（Electron 的 `win.isAlwaysOnTop()` 会如实返回 false，
已用一个最小 Electron 窗口做外部 `SetWindowPos(HWND_NOTOPMOST)` 对照验证），也不会自己恢复。

## 修复

### 1. 只在控制中心是“当前前台窗口”时让位

`src/main/settings-window-layer.ts`：

- `SettingsLayerWindow` 增加 `isFocused()`，事件集合增加 `focus` / `blur`。
- `sync = visible && !minimized && isFocused`：只有控制中心真的在用，桌宠才让出置顶；
- `blur` → 立即 `setCovering(false)`：控制中心退到后台的一瞬间，桌宠恢复始终置顶；
- `focus` → `sync()`：重新点回控制中心时再让位；
- 保留 `minimize` / `hide` 的释放与 `hide` 的 AI 临时任务清理。

`window.ts`：`setSettingsWindowVisible` / `settingsCoversPet` 改名为
`setSettingsWindowForeground` / `settingsInForeground`，语义就是“控制中心是否前台”，
`applyDisplayMode` 仍只在全局悬浮 + 始终置顶 + 非控制中心前台时置顶。

### 2. 实际置顶状态看门狗

`window.ts` 新增 `startTopmostGuard(win)`（`index.ts` 启动、退出清理）：

- 每秒对照“应不应该置顶”与 `win.isAlwaysOnTop()` 的实际值；
- 只有不一致才 `setAlwaysOnTop(expected, "screen-saver")`；expected=true 时再 `moveTop()`；
- 期望值沿用同一规则，**控制中心在前台时不会把桌宠顶回控制中心上面**；
- 发生漂移时打日志 `[window] topmost drift: expected=… actual=…; reassert`。

### 3. 测试

`settings-window-layer.test.ts` 更新 fake 窗口的 focused 状态；新增：
- 控制中心可见但退到后台（blur）→ 桌宠恢复置顶；重新 focus → 再让出；
- show 时如果还没拿到焦点 → 不让位。

## 验证

### 自动测试

- `pnpm typecheck` ✅
- `pnpm test`：**27 files / 228 passed**（原 226 + 2 条新测试）✅
- `pnpm build` ✅；`electron-builder --win --dir --x64` ✅

### 真机复测（真实 Alt+Tab / Win32 `GetWindowLongPtr`，125% 缩放）

启动修复后的打包版，右键桌宠 → 快捷面板 →「打开控制中心」：

| 步骤 | 前台窗口 | 控制中心 | 桌宠 WS_EX_TOPMOST |
|---|---|---|---|
| 刚打开控制中心 | 控制中心 | 可见、有焦点 | **False**（BUG-030 仍生效） |
| Alt+Tab 到 DSH（控制中心仍在后台开着） | 芯宠 — DSH | 可见、无焦点 | **True** ✅ 恢复始终置顶 |
| Alt+Tab 回控制中心 | 控制中心 | 可见、有焦点 | **False**（重新让位） |
| 再 Alt+Tab 到 DSH | 芯宠 — DSH | 可见、无焦点 | **True** |
| 此时外部 `SetWindowPos(HWND_NOTOPMOST)` 清掉置顶 | 芯宠 — DSH | 可见、无焦点 | 立即 False → 1.7 秒后 **True**，日志 `topmost drift: expected=true actual=false; reassert` |
| 最小化控制中心 | 芯宠 — DSH | 最小化 | **True** |
| 还原并聚焦控制中心 | 控制中心 | 可见、有焦点 | **False** |

相关日志：

```
16:11:34.841 [window] displayMode=floating onTop=false clickThrough=true   ← 控制中心第一次拿到焦点
16:11:41.281 [window] displayMode=floating onTop=true clickThrough=true    ← Alt+Tab 离开，桌宠恢复置顶
16:11:48.937 [window] displayMode=floating onTop=false clickThrough=true   ← 回来聚焦，让位
16:11:49.907 [window] displayMode=floating onTop=true clickThrough=true    ← 再离开，恢复
16:11:51.847 [window] topmost drift: expected=true actual=false; reassert   ← 外部清掉置顶，看门狗修回
16:11:59.984 [window] displayMode=floating onTop=true clickThrough=true    ← 最小化，恢复
16:12:00.845 [window] displayMode=floating onTop=false clickThrough=true   ← 还原聚焦，让位
```

结论：控制中心在前台时仍不会挡设置（原 BUG-030 行为保留）；它退到后台后桌宠立刻恢复始终置顶；
真正丢失 `WS_EX_TOPMOST` 时看门狗也能在 1 秒内拉回。正常的最小化/还原/焦点切换全部复测通过。

## 边界

- 「仅窗口内」模式本来就不置顶，看门狗期望值同样为 false，不受影响。
- 用户关闭「始终置顶」时看门狗期望值 false，不会强行置顶。
- 本次未改控制中心自身为置顶窗口（此前为避免控制中心挡桌宠/取色已明确不置顶）；只是缩短桌宠让位的时间范围到“控制中心在前台”这一段时间。
- 多显示器 / 200% 缩放 / 读屏仍未实测。
