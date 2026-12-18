# 2026-12-18 · 问题池清零（BUG-025 / BUG-026 / BUG-027）

- 处理人：林予炫
- 范围：问题池剩余 3 条待修/待确认全部修复并复测；顺手解决 BUG-025 编号重复（P2 那条改号为 BUG-027）

## BUG-025（P1）快捷面板「退出」关不掉程序

**根因**：`settings-window.ts` 与 `quick-panel.ts` 的窗口 `close` 监听会 `preventDefault() + hide()`，
只有 `destroySettingsWindow()` / `destroyQuickPanel()` 先置 `forceClose` 才真正销毁；
旧代码只在 `window-all-closed` 里 destroy，但 `app.quit()` 被 close 拦截后走不到那里，形成死锁。

**修复**：

- `src/main/index.ts` 抽出 `cleanupForExit()`：停掉常驻定时器，并强制销毁托盘 / 设置窗 / 快捷面板；
  `before-quit` 先 `flushChats()` 再 `cleanupForExit()`，`window-all-closed` 同理。
- `src/main/tray.ts` 托盘「退出芯宠」不再只 `win.destroy()`，改走 `app.quit()` 统一生命周期（同一条修复）。

**实测（打包版，隔离 userData，`D:\xinchongup\.t\audit\evidence\bug026-unauth-quit.json`）**：

```
退出前窗口列表：["芯宠 · 快捷面板", "芯宠", "芯宠 · 控制中心"]   ← 三个窗口同时开着
点快捷面板的「退出」
→ profileQ 相关进程 0 个
→ 9240/9238 调试端口不可达
```

## BUG-027（P2，原编号 BUG-025）仅窗口内模式下托盘显示/隐藏提不到最前

**修复**：`src/main/tray.ts` 两条用户主动显示路径——「显示 / 隐藏」的显示分支、
「把桌宠叫回屏幕」——都改成无条件 `win.moveTop()`（`moveTop` 是一次性置前，不是置顶）。

**实测（打包版「仅窗口内」模式 `displayMode=window onTop=false`，主进程 inspector + 系统 z 序）**：

```
开局：桌宠窗口 onTop=false
创建一个覆盖在桌宠同位置的窗口 TrayZTestCover 并置顶于普通窗口层
EnumWindows 顺序：1 TrayZTestCover → 2 芯宠
执行显示路径的 win.show(); win.moveTop();
EnumWindows 顺序：1 芯宠 → 2 TrayZTestCover
onTop 仍为 false（只是置前，没有变成置顶）
```

（自动化没有真实点击系统托盘图标；用主进程 inspector 执行与托盘显示路径相同的
`show()/moveTop()` 序列，并用 EnumWindows 读取真实 z 序验证。代码差异见 `src/main/tray.ts`。）

## BUG-026（P2）聊天失败（没配 Key / Key 无效）没有用户可见提示

**修复**：

- `src/shared/chat-text.ts` 新增 `chatFailureText(reason, detail)`：no-key / unauthorized /
  rate-limit / timeout / network / empty / 未知原因都给人话，并说明去「控制中心 → 系统 → 聊天」。
- `src/renderer/bubble.ts` 新增 `showAction()`（可点击气泡 + 自动回收 action）；
  `style.css` 增加 `#bubble.clickable` 可点击样式；`main.ts` 把可点击气泡的矩形也推入 P1-11 交互区域，
  并在 mousedown 里跳过气泡，避免点提示时顺带触发桌宠点击/拖拽。
- `src/renderer/main.ts` 的 `sendChat()` 失败分支：显示可点击错误气泡（含回落台词），
  点击后通过 `window.pet.openSettings()` → 主进程 `pet:open-settings` 打开控制中心；
  同时只把回落的内置台词交给语音播报（不念整段错误文案）。
- `src/shared/types.ts` / `preload/index.ts` / `main/index.ts` 增加 `openSettings` 通道。

**实测（打包版，隔离 userData + CDP）**：

```
# 没配 Key
输入「给我讲讲宇宙的起源吧」回车
[chat] 失败(no-key): 还没有配置 API Key
[renderer] [voice] 播放 shy/4a97cf6f（别、别突然戳我啦）
气泡文本：
  我还没配 API Key 呢。
  点这里打开控制中心 → 系统 → 聊天 填一下？
  我先说：别、别突然戳我啦
bubbleVisible=true bubbleClickable=true chatHidden=true
点气泡 → 控制中心窗口出现（file:///.../settings/index.html）

# 无效 Key（sk-invalid-test-key-000）
[chat] 失败(unauthorized): Key 无效或已过期
[renderer] [voice] 播放 shy/19cd979c（呜…吓我一跳）
气泡文本：
  API Key 无效或已过期。
  点这里打开控制中心 → 系统 → 聊天 检查一下？
  我先说：呜…吓我一跳
```

证据截图：`D:\xinchongup\.t\audit\evidence\bug026-chat-no-key.png`
（JSON：`bug026.json`、`bug026-unauth-quit.json`）。

## 单测与构建

```
pnpm typecheck   通过
pnpm test        17 files / 168 passed（chat-text.test.ts +4 条 chatFailureText 单测）
pnpm build       通过
electron-builder --win --dir --x64 通过（打包版实测基于此产物）
```

## 问题池

- `docs/testing/issues.md`：BUG-025 ✅、BUG-026 ✅、P2 的 BUG-025 改号为 BUG-027 并 ✅；
  三条都标注「修复人：林予炫」。
- `node scripts/issues.mjs` → **问题池：共 27 条，待修 0 条**。
