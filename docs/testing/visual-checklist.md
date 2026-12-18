# 视觉检查清单（T4）

> **用途**：改完 UI 之后，照着这张表**用眼睛过一遍**，确认没把画面搞坏。
> 不写像素对比脚本——这个项目只有一个人维护 UI，维护一套视觉回归工具的收益还不如照着看 3 分钟。
>
> **基准图**：`docs/testing/shots/`（进仓库，作为"改完应该长这样"的参照）
> **怎么用**：改完 UI → `pnpm dev` → 逐项对照下表，和基准图不一致的地方就是嫌疑点。

---

## 一、控制中心 / 设置窗口（7 个一级 tab）

窗口 **1040×700**（最小 900×620，可拉伸），无左侧栏，**顶部 7 个一级 tab**：
我的形象 / 外观大厅 / 声音 / 行为 / 系统 / 隐私 / 关于。**每一页、浅色和深色两套主题都要看**：

| # | 页面（包含内容） | 基准图（浅色 / 深色） | 重点看什么 |
|---|---|---|---|
| 1 | 我的形象（舞台 + 信息卡 + shelf + 角色管理/导入 + 性格） | [浅色 `shots/settings-pets-light.png`](shots/settings-pets-light.png) / [深色 `shots/settings-pets-dark.png`](shots/settings-pets-dark.png) | 舞台大图不拉伸、shelf 选中项描边与抬起、三张性格卡等高、导入按钮不换行 |
| 2 | 外观大厅（官网入口） | [浅色 `shots/settings-hall-light.png`](shots/settings-hall-light.png) / [深色 `shots/settings-hall-dark.png`](shots/settings-hall-dark.png) | 入口卡片居中、URL 与按钮不溢出 |
| 3 | 声音（音量 / 台词发声 / 台词声音包 / 音效主题 / 自定义音效包 / 安静模式） | [浅色 `shots/settings-sound-light.png`](shots/settings-sound-light.png) / [深色 `shots/settings-sound-dark.png`](shots/settings-sound-dark.png) | 台词发声卡片不出现「素材还没生成」提示；**台词声音包**卡片有内置/已导入列表、授权确认勾选框与导入按钮；音效主题胶囊不换行；滑块百分比跟着变 |
| 4 | 行为（行为 + 外观 + 光晕 + 生命感 + 摸头手掌） | [浅色 `shots/settings-behavior-light.png`](shots/settings-behavior-light.png) / [深色 `shots/settings-behavior-dark.png`](shots/settings-behavior-dark.png) | 界面主题三选一、显示模式分段、高对比度开关、光晕色板 8 个不换行、生命感五项开关独立 |
| 5 | 系统（系统 + 聊天） | [浅色 `shots/settings-system-light.png`](shots/settings-system-light.png) / [深色 `shots/settings-system-dark.png`](shots/settings-system-dark.png) | 启动/资源/数据/诊断四张卡、路径文本不溢出、API Key 输入框与按钮对齐、对话记录列表滚动 |
| 6 | 隐私（独立一级 tab） | [浅色 `shots/settings-privacy-light.png`](shots/settings-privacy-light.png) / [深色 `shots/settings-privacy-dark.png`](shots/settings-privacy-dark.png) | 顶部导航「隐私」是**独立一项**；数据清单表格含「我导入的声音包」、出网状态提示条、危险操作红色按钮 |
| 7 | 关于（关于 + 怎么玩） | [浅色 `shots/settings-about-light.png`](shots/settings-about-light.png) / [深色 `shots/settings-about-dark.png`](shots/settings-about-dark.png) | 版本号/KV 对齐、开源链接可点、怎么玩步骤卡片间距一致 |

> 控制中心改版后合并了旧分区（性格→我的形象、外观/生命感→行为、聊天→系统、怎么玩→关于），
> 同时 **P1-13 的隐私保留独立一级 tab**。以当前 7 项导航为准。

### 控制中心 · 通用项（每页都适用）

- [ ] 标题 / 副标题的行距，和基准图一致（`page-title` 32px、`page-sub` 灰色）
- [ ] 卡片圆角 16px、阴影只有一层，没有叠出双边框
- [ ] 内容超出时出现滚动条，且**不会**把右侧留白挤没
- [ ] 键盘 `←/→`、`↑/↓`、Home/End 能在 7 个 tab 间切换；焦点环可见（P1-14，`:focus-visible` 橙色 2px）
- [ ] 切页时卡片淡入（除非关掉了「面板过渡」）
- [ ] 窗口拉到最小 900×620 时，没有任何文字被裁掉一半；自绘标题栏的最小化/关闭可用
- [ ] 浅色 / 深色两套主题下文字对比度都够；跟随系统时切系统主题能即时变化

### 控制中心 · 深浅主题

| 主题 | 状态 | 基准图 |
|---|---|---|
| 浅色 · 黎明纸感 | ✅ 已实现 | 上表每页的 `-light` 图 |
| 深色 · 工作室 | ✅ 已实现 | 上表每页的 `-dark` 图 |
| 跟随系统 | ✅ 已实现 | 设置只存 `system`，不单独截图；切换系统主题时应随之变化 |

> 主题在「行为 → 界面主题」切换，只影响控制中心/设置页，桌宠透明窗不变。

### 控制中心 · 高对比度（P1-14）

| 状态 | 基准图 |
|---|---|
| 正常（浅色） | [`shots/settings-behavior-light.png`](shots/settings-behavior-light.png) |
| 高对比度（浅色） | [`shots/settings-high-contrast.png`](shots/settings-high-contrast.png) |

- [ ] 文字接近纯黑、`hint` 也不发灰
- [ ] 卡片有可见描边
- [ ] 当前导航项有清晰强调（下划线/边框，不只靠底色区分）

---

## 二、快捷面板

| 状态 | 基准图 | 重点看什么 |
|---|---|---|
| 默认 | [`shots/quick-panel.png`](shots/quick-panel.png) | 约 320×420 卡片、四个动作方块等宽、"说句话…"胶囊、音量滑块、静音/勿扰两个开关 |
| 高对比度 | 同上 + `body.high-contrast` | 描边加深、文字变黑 |
| 自定义角色时 | 无基准图（内容随角色变） | 头像换成角色缩略图，状态文字变「自定义角色」 |

- [ ] 面板贴边弹出时不被屏幕边缘裁掉
- [ ] Esc 能关；点面板外也能关
- [ ] 音量拖动时百分比数字跟着变
- [ ] Tab 到按钮时焦点环可见（P1-14，`:focus-visible` 橙色 2px）

---

## 三、桌宠窗口

### 光晕三色

透明底 PNG，**请在深色背景的看图工具里看**（Windows「照片」把透明显示成白底，光晕会很淡）：

| 性格 | 基准图 |
|---|---|
| 害羞粉 `#F06C8A` | [`shots/glow-shy-pink.png`](shots/glow-shy-pink.png) |
| 开朗橙 `#FF9A62` | [`shots/glow-cheerful-orange.png`](shots/glow-cheerful-orange.png) |
| 傲娇玫红 `#E85D8A` | [`shots/glow-tsundere-rose.png`](shots/glow-tsundere-rose.png) |

- [ ] 光晕是独立一层，**不跟着角色每帧重绘**（P2-4 的坑：挂在 `#pet` 上会掉帧）
- [ ] 强度 0% 时等于关闭，没有残留白边
- [ ] 换性格时光晕颜色跟着变

### 生命感（P2-12）

静态截图看不出来，**必须动起来看**：

- [ ] 待机 30 秒：有呼吸/摇摆 + 眨眼，不像静态图
- [ ] 鼠标在窗口内移动：视线跟随，不抖、不明显延迟
- [ ] 拖拽后松手：有落地回弹，不是硬停
- [ ] 脚下有软阴影，拖起时阴影变大变淡
- [ ] 设置里关掉对应开关后，效果确实消失（五项互相独立）

---

## 四、改完 UI 的自检流程

1. `pnpm typecheck && pnpm test && pnpm build` 全过
2. `pnpm dev`，按上面三张表逐项对照基准图
3. 有变化 → 判断是**有意的**还是**回归**；有意的更新基准图（见下）
4. 顺手验证交互：点击 / 双击 / 长按 / 连点三下 / 拖拽 / 右键快捷面板 / 托盘菜单

## 五、怎么重新生成基准图

```powershell
# 窗口内容由 Electron 自己截（不依赖系统焦点，不会被别的窗口挡）
$env:XINCHONG_CAPTURE_BASELINES = "1"
pnpm dev          # 约 30 秒后 docs/testing/shots/ 会被覆盖
```

截图脚本：`src/main/shot-capture.ts`（仅开发期，`XINCHONG_CAPTURE_BASELINES=1` 时才跑）。
它按当前控制中心的 7 个一级 tab × 浅/深主题逐页截 `settings-<page>-<light|dark>.png`，
再补 `settings-high-contrast.png`、`quick-panel.png` 和 3 张 `glow-*.png`。

**注意**：重新生成前先确认当前画面是"对的"，否则会把回归也固化成基准。
