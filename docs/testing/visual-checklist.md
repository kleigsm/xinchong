# 视觉检查清单（T4）

> **用途**：改完 UI 之后，照着这张表**用眼睛过一遍**，确认没把画面搞坏。
> 不写像素对比脚本——这个项目只有一个人维护 UI，维护一套视觉回归工具的收益还不如照着看 3 分钟。
>
> **基准图**：`docs/testing/shots/`（进仓库，作为"改完应该长这样"的参照）
> **怎么用**：改完 UI → `pnpm dev` → 逐项对照下表，和基准图不一致的地方就是嫌疑点。

---

## 一、设置面板（10 个页面）

窗口 760×580（可拉伸），左侧 10 项导航。**每一页都要看**：

| # | 页面 | 基准图 | 重点看什么 |
|---|---|---|---|
| 1 | 角色 | [`shots/settings-pets.png`](shots/settings-pets.png) | 空态文案居中、导入按钮不换行、"选择图片…"三个按钮右对齐 |
| 2 | 性格 | [`shots/settings-personality.png`](shots/settings-personality.png) | 三张性格卡等高、选中态边框、台词示例不截断 |
| 3 | 外观 | [`shots/settings-appearance.png`](shots/settings-appearance.png) | 显示模式分段、透明度滑块、**高对比度开关**、光晕色板一行 8 个不换行、取色画布不变形 |
| 4 | 声音 | [`shots/settings-sound.png`](shots/settings-sound.png) | 音效主题胶囊一行排开、导入区提示文案、试听按钮位置 |
| 5 | 行为 | [`shots/settings-behavior.png`](shots/settings-behavior.png) | 手势开关组、睡着时间选择器、双击动作下拉 |
| 6 | 聊天 | [`shots/settings-chat.png`](shots/settings-chat.png) | Key 输入框与按钮对齐、状态提示颜色、"对话记录"列表滚动 |
| 7 | 系统 | [`shots/settings-system.png`](shots/settings-system.png) | 启动/资源占用/数据/**诊断**四张卡、路径文本不溢出、导出按钮右侧对齐 |
| 8 | 隐私 | [`shots/settings-privacy.png`](shots/settings-privacy.png) | 数据清单表格、危险操作红色按钮、出网状态提示条 |
| 9 | 怎么玩 | [`shots/settings-help.png`](shots/settings-help.png) | 步骤卡片间距、示意图不拉伸 |
| 10 | 关于 | [`shots/settings-about.png`](shots/settings-about.png) | 版本号、KV 对齐、开源链接可点 |

> 任务书原文写「设置 9 区」，实际导航是 10 项（多一个「怎么玩」）。以实际为准。

### 设置面板 · 通用项（每页都适用）

- [ ] 标题 / 副标题的行距，和基准图一致（`page-title` 32px、`page-sub` 灰色）
- [ ] 卡片圆角 16px、阴影只有一层，没有叠出双边框
- [ ] 内容超出时出现滚动条，且**不会**把右侧留白挤没
- [ ] 键盘 Tab 时焦点环可见（P1-14，`:focus-visible` 橙色 2px）
- [ ] 切页时卡片淡入（除非关掉了「面板过渡」）
- [ ] 窗口拉到最小 680×480 时，没有任何文字被裁掉一半

### 设置面板 · 深浅主题

| 主题 | 状态 | 基准图 |
|---|---|---|
| 浅色（当前唯一） | ✅ 已实现 | 见上表 10 张 |
| 深色 | ❌ **未实现** | — |

> 任务书提到「深浅主题」，但设置面板目前只有浅色一套。**深色主题上线时，这里要补 10 张基准图**，
> 并检查：深底下 `--muted` 是否够亮、卡片阴影是否改成描边、开关关闭态的灰是否还能看出形状。

### 设置面板 · 高对比度（P1-14）

| 状态 | 基准图 |
|---|---|
| 正常 | [`shots/settings-appearance.png`](shots/settings-appearance.png) |
| 高对比度 | [`../log/img/2026-12-10-p1-14-high-contrast.png`](../log/img/2026-12-10-p1-14-high-contrast.png) |

- [ ] 文字接近纯黑、`hint` 也不发灰
- [ ] 卡片有可见描边
- [ ] 当前导航项**左侧有橙色竖条**（不只靠底色区分）

---

## 二、快捷面板

| 状态 | 基准图 | 重点看什么 |
|---|---|---|
| 默认 | [`shots/quick-panel.png`](shots/quick-panel.png) | 320×420 卡片、四个动作方块等宽、"说句话…"胶囊、音量滑块、静音/勿扰两个开关 |
| 高对比度 | 同上 + `body.high-contrast` | 描边加深、文字变黑 |
| 自定义角色时 | 无基准图（内容随角色变） | 头像换成角色缩略图，状态文字变「自定义角色」 |

- [ ] 面板贴边弹出时不被屏幕边缘裁掉
- [ ] Esc 能关；点面板外也能关
- [ ] 音量拖动时百分比数字跟着变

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
4. 顺手验证交互：点击 / 双击 / 长按 / 连点三下 / 拖拽 / 右键菜单 / 托盘菜单

## 五、怎么重新生成基准图

```powershell
# 窗口内容由 Electron 自己截（不依赖系统焦点，不会被别的窗口挡）
$env:XINCHONG_CAPTURE_BASELINES = "1"
pnpm dev          # 约 20 秒后 docs/testing/shots/ 会被覆盖
```

截图脚本：`src/main/shot-capture.ts`（仅开发期，`XINCHONG_CAPTURE_BASELINES=1` 时才跑）。

**注意**：重新生成前先确认当前画面是"对的"，否则会把回归也固化成基准。
