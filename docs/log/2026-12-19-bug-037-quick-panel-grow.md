# 2026-12-19 · BUG-037：快捷面板跟随桌宠拖动时越拖越大

- 处理人：高晟铭
- 分支：`fix/bug-037-quick-panel-grow`
- 问题池：`docs/testing/issues.md` BUG-037（P2）
- 复现环境：Windows 11 / 125% 缩放 / Electron 45.2.1 / v0.1.3（`f319b06` + 本修复）

## 现象

右键桌宠打开快捷面板后，让面板保持打开并拖动桌宠（面板按原设计跟随桌宠位移）。
面板的**窗口尺寸会不断变大**：125% 缩放下，Win32 `GetWindowRect` 读到

| 步骤 | 面板窗口（物理像素，125%） | 说明 |
|---|---|---|
| 初次打开 | 549,113 · 400×527 | 320×420 DIP |
| 拖动桌宠一次 | 393,38 · **432×558** | 宽 +32，高 +31 |
| 再拖动一次 | 453,159 · **465×585** | 再 +33/+27 |

面板的左上角位移基本跟着桌宠走（第一次桌宠 −156,−75，面板 −156,−75），
但窗口每拖一次就大一圈，内容（`.panel { inset: 6px }`）跟着向右下胀开；
夹取逻辑又按 320×420 上限算，于是看起来“位移错位”。重复右键打开面板也会走
同一个 `setPosition()` 路径。

## 定位

`src/main/quick-panel.ts` 里只有两处在改面板位置：

```ts
// 打开
const bounds = computePosition(point);
win.setPosition(bounds.x, bounds.y);

// 桌宠 move 监听（每帧跟随时）
const [px, py] = panel.getPosition();
panel.setPosition(Math.round(nextX), Math.round(nextY));
```

对照实验（同一窗口、同一台机器、125% 缩放）：

- 用 Win32 `SetWindowPos(hwnd, 0, 新x, 新y, 0, 0, SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE)`
  移动该面板：465×585 → **465×585**，只位移、不增长。
- 用真实鼠标拖面板右下边缘：400×525 → **400×525**，没有边缘缩放。
- 用真实鼠标拖动桌宠（触发监听器）：每触发一次桌宠 `move`，面板宽高约 +1 DIP。

结论：不是 Windows 普通移动、不是边缘缩放；是该透明无边框、
`resizable:false` 的 320×420 窗口在 125% 缩放环境下反复调用 Electron
`setPosition()` 时，实际窗口宽高按调用次数增长。位置增量 `dx/dy` 本身没有算错；
错的是把 `setPosition()` 当成“纯移动”用。

## 修复

1. 新增 `src/main/quick-panel-geometry.ts`：
   - `QUICK_PANEL_WIDTH = 320`、`QUICK_PANEL_HEIGHT = 420`；
   - `quickPanelBoundsAt(x, y)`：返回固定 320×420 的 bounds；
   - `quickPanelBoundsFollowing(panel, dx, dy, area)`：桌宠位移后给面板算新位置，
     仍夹进显示器 `workArea`，宽高永远返回 320×420。
2. `src/main/quick-panel.ts`：
   - 打开面板：`win.setBounds(quickPanelBoundsAt(bounds.x, bounds.y))`；
   - 桌宠 `move` 监听：`panel.setBounds(quickPanelBoundsFollowing({ x: px, y: py }, dx, dy, area))`；
   - 删除两处 `setPosition()`。`setBounds()` 显式带固定宽高，既跟随位移，
     也把之前可能已经涨大的窗口钉回 320×420。
3. 新增 `src/main/quick-panel-geometry.test.ts` 4 条：
   初始尺寸固定；跟随位移；连续 200 次移动尺寸不增长（回归）；贴边夹取仍固定尺寸。

## 验证

### 自动测试

- `pnpm typecheck` ✅
- `pnpm test`：**26 files / 223 passed**（原 25 files / 219 + 新增 4 条）✅
- `pnpm build` ✅

### 真机（Win32 真实鼠标注入，全屏 1920×1080，125% 缩放；GetWindowRect 为物理像素）

修复后启动打包版（`E:\XinChongApp`，与 `dist/win-unpacked` 的 app.asar 一致），
依次执行右键打开 → 拖动桌宠 → 重复右键 ×5 → 再拖动两次：

| 步骤 | 芯宠窗口 | 快捷面板窗口 | 面板尺寸 |
|---|---|---|---|
| 右键打开 | 760,93 · 400×428 | 450,158 · **400×525** | 320×420 DIP |
| 拖桌宠一次（→ 660,23） | 660,23 · 400×428 | 350,88 · **400×525** | 不变，位移一致（−100,−70） |
| 连续右键 5 次 | 660,23 · 400×428 | 350,88 · **400×525** | 不变，不漂移 |
| 拖桌宠第二次（→ 560,−28） | 560,−28 · 400×428 | 250,38 · **400×525** | 不变（−100,−50） |
| 拖桌宠第三次（→ 660,23） | 660,23 · 400×428 | 350,88 · **400×525** | 不变（+100,+50） |

面板左上角相对桌宠窗口的偏移：打开时 (−310,+65)，拖动三次后分别
(−310,+65)、(−310,+66)、(−310,+65)（物理像素，±1 为取整），不再出现尺寸增长。
面板右下边缘拖动复测：400×525 不变。右键打开、桌宠拖动、面板跟随等原有行为保持。

## 结论

快捷面板的定位/跟随时，不再使用在 125% 缩放下会增长窗口的 `setPosition()`，
改为带固定 320×420 宽高的 `setBounds()`；位置跟随和贴边夹取保留，
尺寸增长和由此产生的错位消失。

## 回归检查（正常功能）

- 固定后的面板在多次拖动、重复打开后仍可正常点击：点击「静音」后 `settings.json` 的 `muted=true`，再点一次恢复 `muted=false`；面板没有消失。
- 拖动桌宠时面板继续跟随（保留原功能），只是尺寸不再增长。
- 实拍（多次拖动后）：`docs/log/img/2026-12-19-quick-panel-after-drag.png`

![快捷面板在多次拖动后的实际窗口（400×525 物理像素 @125%）](./img/2026-12-19-quick-panel-after-drag.png)
