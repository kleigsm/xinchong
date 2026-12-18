# 2026-12-18 · 控制中心导航重组（外观 / 聊天 / 隐私归位）

- 处理人：林予炫
- 来源：用户看完控制中心截图后的反馈
- 范围：只调整控制中心一级导航与各页内容归属，不改设置字段、存储结构或 IPC 协议

## 用户反馈与处理

| 反馈 | 处理 |
|---|---|
| 顶部导航项有点少，系统里的聊天可以单独做一个导航 | 「聊天」独立成一级 tab，排在「行为」与「系统」之间；现在共 8 个 tab |
| 系统里不该出现隐私，应放到隐私页 | 从聊天页删除「隐私」卡片（包括「打开隐私页」按钮）；系统页只保留系统本身。聊天 Key 的 DPAPI 加密保存与出网说明原本就在隐私页（「一句话 / 聊天时会发送什么 / 我们的承诺」），未丢内容 |
| 行为里的外观设置应放进外观大厅，并把外观大厅导航改名为外观 | 原「外观大厅」改名「外观」；把原在「行为」页的 `pageAppearance()`（界面主题、显示、桌宠光晕、生命感、摸头手掌、说明）整体并入该页；官网外观大厅入口保留为页首的紧凑卡片 |

导航顺序（8 项）：**我的形象 / 外观 / 声音 / 行为 / 聊天 / 系统 / 隐私 / 关于**。

## 改动文件

- `src/renderer/settings/index.html`：导航项改名、新增 `data-page="chat"`、调整顺序。
- `src/renderer/settings/settings.ts`
  - `Page` 类型改为 8 个 key：`pets | appearance | sound | behavior | chat | system | privacy | about`；
  - `renderers`：`appearance: pageAppearance`、`behavior: pageBehavior`、`chat: pageChat`、`system: pageSystem`；
  - 删除旧 `pageHall()`，改为 `pageHallEntry()`，作为 `pageAppearance()` 的首张「外观大厅」卡片；
  - 从 `pageChat()` 删除「隐私」卡片；
  - 光晕取色画布的绘制时机从 `behavior` 页改到 `appearance` 页（`page === "appearance"`）。
- `src/renderer/settings/settings.css`：删除旧外观大厅整页居中 hero 样式，把 `.hall-entry-url` 调整为卡片内左对齐；顶栏注释 6 → 8。
- `src/shared/chat-text.ts` + `chat-text.test.ts`：聊天失败气泡里的入口文案从「控制中心 → 系统 → 聊天」改为「控制中心 → 聊天」，并加断言防止再出现旧路径。
- `src/main/shot-capture.ts`：T4 基线 `PAGE_ORDER` 改为 8 个 key（`appearance`、`chat` 替代旧 `hall`）；高对比度基准改在「外观」页截（高对比度开关随外观设置移到该页）。
- `docs/testing/visual-checklist.md`：按 8 个一级 tab 重写各页内容、基准图路径、键盘切换项数与主题入口（外观 → 界面主题）。
- `docs/STATUS.md`：控制中心能力与外观大厅外链条目同步为新的 8 tab 结构。
- `docs/testing/shots/`：重新生成 8 页 × 浅/深 = 16 张设置基准，另更新高对比度、各页受导航影响的基准；删除已不存在的 `settings-hall-{light,dark}.png`；新增：
  - [`settings-appearance-light.png`](../testing/shots/settings-appearance-light.png) / [`settings-appearance-dark.png`](../testing/shots/settings-appearance-dark.png)
  - [`settings-chat-light.png`](../testing/shots/settings-chat-light.png) / [`settings-chat-dark.png`](../testing/shots/settings-chat-dark.png)

## 验证

| 项目 | 结果 |
|---|---|
| `pnpm typecheck` | ✅ 通过 |
| `pnpm test` | ✅ 17 files / 168 passed |
| `pnpm build` | ✅ 通过 |
| T4 基准重截（`XINCHONG_CAPTURE_BASELINES=1` + 隔离 profile） | ✅ 21 张图全部输出，日志 `[shots] 完成` |
| 实机结构 / 键盘 / 最小尺寸验收 | ✅ 47 / 47 项通过，见下 |

实机验收使用 `pnpm build` 后的 `out/` + Electron（隔离 `userData`、`--remote-debugging-port=9241`、主进程 inspector `--inspect=9242`），脚本与证据在仓库外
`D:\xinchongup\.t\audit\nav-verify.mjs`、`D:\xinchongup\.t\audit\evidence\nav-reorg.json`。关键结果：

- 导航 8 项 label 与 page key 完全匹配；依次点击后各页标题、卡片清单符合预期：
  - `appearance`：外观 / 外观大厅、界面主题、显示、桌宠光晕、生命感、摸头手掌、说明；
  - `behavior`：行为 / 作息、说话、手势（不含界面主题、光晕、外观大厅、API Key）；
  - `chat`：聊天 / API Key、对话记录、怎么用；**无隐私卡片、无「打开隐私页」按钮、无「系统 → 聊天」旧路径**；
  - `system`：系统 / 启动、资源占用、数据、诊断、危险操作（不含 API Key、对话记录）；
  - `privacy`：隐私 / 一句话、本机数据清单、聊天时会发送什么、运行日志、清除数据、我们的承诺，页面正文仍包含「聊天 Key 用 Windows 系统加密保存」。
- 光晕取色画布在 `appearance` 页成功绘制：48,400 像素中 18,763 个非透明像素。
- 键盘：在 8 个 tab 上按 `→` 依次为 外观 → 声音 → 行为 → 聊天 → 系统 → 隐私 → 关于 → 我的形象 → 外观；焦点跟着走；`Home` / `End` 正常。
- 窗口缩到最小（`setSize(900, 620)`，内容区 900×622）：
  - 顶栏 `scrollWidth = clientWidth = 900`，8 个导航项全部在窗口内且不与版本号/最小化按钮重叠；
  - 8 个页面的 `document.scrollWidth <= innerWidth` 且内容区无横向溢出。
- 1040×700 下 8 个页面同样无横向溢出。

## 不做什么 / 已知限制

- 不改任何设置项含义、默认值、存储键；用户已有设置不受影响。
- 不改官网外观大厅地址与跳转逻辑（`open-hall`），本轮只把入口挪到「外观」页首的卡片并实测按钮存在、URL 文本正确；没有在自动化里真的拉起系统浏览器（避免在验收机弹窗）。
- 不改其他页面的信息架构；「关于」页原有的「查看隐私设置」跳转仍保留（不是系统页）。
- 任务板与问题池未变（本轮是既有界面的用户反馈调整，不是新任务 / 新 BUG）。

## 收工记录

- 本次完成：8 个一级 tab；外观合并显示设置与官网入口；聊天独立；隐私从系统移出；基线与文档同步。
- 未完成 / 阻塞：无。
- 下次第一件事：无（等用户验收新导航）。
- 工作区已清理：是（验证脚本与隔离 profile 留在仓库外 audit 目录，不进提交）。
