# 2026-12-10 · P1-14 设置面板可访问性

- 处理人：林予炫
- 任务书：`docs/BACKLOG.md` P1-14（a 键盘可达 0.5d + b 高对比度 0.5d）
- 范围：设置面板 + 快捷面板，**桌宠透明窗不做**（跟着任务书的边界走）

## 做了什么

### a) 键盘可达

| 能力 | 实现 |
|---|---|
| **统一焦点环** | `:where(button, input, select, textarea, [tabindex]):focus-visible` 一条规则覆盖全站；只在键盘操作时出现，鼠标点不闪 |
| **导航项 ↑↓ 切换** | `#nav` 上监听方向键：↑↓ 循环换页，Home/End 跳首尾；公式抽成 `nextNavIndex()` 并单测 |
| **Esc 关窗口** | 焦点在输入框里时**先退出输入**（避免输入 API Key 时误关），第二下才关窗；判定抽成 `escapeAction()` |
| **Tab 顺序合理** | 导航用**漫游 tabindex**：只有当前项 `tabindex=0`，其余 `-1`。否则 Tab 要走 10 次才进正文 |

### b) 高对比度

- 手动开关：设置 → 外观 → 显示 → **高对比度**
- 系统偏好：`prefers-contrast: more` 自动生效，且监听变化即时切换
- 两者取"或"（`shouldUseHighContrast()`，有单测）：系统开了就用，系统没开也能手动开
- 视觉变化：文字加深、卡片描边、开关加描边、选中项**额外加左侧橙色竖条**（不只靠底色，色觉差异用户也能分辨）

| 正常 | 高对比度 |
|---|---|
| ![](img/2026-12-10-p1-14-normal.png) | ![](img/2026-12-10-p1-14-high-contrast.png) |

### 顺带修的观察性问题

设置窗口的 `console` 之前**没有转发到主进程**——页面里报错完全看不见（只有加载失败才有日志）。
补上之后，键盘导航这类行为才能从日志验证，也符合 P2-15 的思路。

## 验证（真跑，不是只看代码）

在设置窗口里用 `webContents.sendInputEvent` 注入按键（不依赖系统焦点，不会误伤其他窗口），
日志证明整条链路：

```
[renderer] [settings] page=pets          ← Tab 把焦点送进导航
[renderer] [settings] page=personality   ← ↓
[renderer] [settings] page=appearance    ← ↓
[renderer] [settings] page=personality   ← ↑
[renderer] [settings] page=about         ← End
[settings] 自检结束，窗口可见=true
[settings] Esc 之后窗口可见=false          ← Esc 关窗
```

高对比度：把 `highContrast` 写进 settings.json 重启，截图对比（见上图），
确认文字变黑、卡片描边、选中项左侧竖条都生效。

`typecheck` ✅ / `test` **126 passed**（新增 `keyboard.test.ts` 10 条）/ `build` ✅

## 局限

- **没有做读屏软件实测**（NVDA / 讲述人）。ARIA 只加了 `aria-current="page"`，
  导航还没上 `role="tablist"/"tab"` 那套完整语义——如果后续要交无障碍验收，这块得补。
- 快捷面板只做了 Esc 关闭 + 焦点环 + 高对比度；它的按钮天然按 Tab 可达，没做方向键导航。
- 设置面板目前只有浅色主题，没有深色；任务书里提到的「深浅主题」在 T4 清单里先按现状写。
