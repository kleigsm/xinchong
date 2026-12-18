# 2026-12-01 · P1-9 复审收尾（BOM / STATUS / 死代码 / 格式）

## 背景

P1-9 双通道（PR #94）合入 main 后做了一次复审。功能本身验证通过（本机 125% 缩放两种模式都跑了），
但发现四件「不影响功能、影响规范」的小事，这里一起收掉。

## 改动

| 文件 | 改动 |
|---|---|
| `docs/BACKLOG.md` | 去掉文件开头的 UTF-8 BOM（`EF BB BF`）——P1-9 那次编辑时被编辑器写进去的 |
| `docs/STATUS.md` | 「待办」里的 P1-9 从「已搁置，需要再决定」改为 ✅；九点九补一条 P1-9 完成记录 |
| `src/main/display-mode.ts` | 删掉 `needsHitPolling()`：只有测试在用，生产代码是布尔回调；留着会让人误以为轮询真的停了 |
| `src/main/display-mode.test.ts` | 同步去掉对应断言与 import |
| `src/main/window.ts` | 修掉 `/** … */function placeAtDefaultPosition` 粘在一行的问题 |

## 记录但没修

**BUG-027**（原记作 BUG-025，2026-12-18 改号；P2，待真机确认）：`tray.ts` 两条显示路径都是
`applyDisplayMode(win); if (win.isAlwaysOnTop()) win.moveTop();`。
「仅窗口内」永远不置顶 → `moveTop()` 永远不执行 → 被其它窗口盖住后，
托盘「显示 / 隐藏」「叫回屏幕」可能仍停在后面。窗口又 `skipTaskbar + focusable:false`，
被盖住后没有别的入口。

建议改成无条件 `win.moveTop()`（一次性置前 ≠ 置顶）。
没直接改是因为需要真机看 z 序表现（`show()` 在 no-activate 窗口上是否已经置前），
留给 P1-9 作者复测后一起处理。

## 验证

| 项 | 结果 |
|---|---|
| `pnpm typecheck` | ✅ |
| `pnpm test` | ✅ 101 passed |
| `pnpm build` | ✅ |
| `pnpm run issues` | 25 条，待修 2（BUG-009 多屏 / BUG-027 托盘置前） |
| BOM 检查 | `docs/BACKLOG.md` 前 4 字节 `23 20 E4 BB`（不再有 `EF BB BF`） |
