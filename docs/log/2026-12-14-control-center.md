# 沉浸式控制中心 P1（控制中心壳 + 我的形象 + 双主题）

**日期**：2026-12-14
**来源**：STATUS 第七节「下一步」第 1 条（设计 #67 已合并，代码未实现）
**设计**：`docs/design/immersive-layout.md`、`docs/design/navigation-redesign.md`、`docs/tasks/nav-redesign.md`
**分支**：`feat/control-center-p1`

## 做了什么

1. **窗口**：设置窗口改成 **1040×700**（最小 900×620），`frame: false` 自绘标题栏（拖动区 + 最小化 + 关闭），标题「芯宠 · 控制中心」
2. **没有左侧栏**：顶部 6 个 tab —— 我的形象 / 外观大厅 / 声音 / 行为 / 系统 / 关于；
   支持 ←/→（以及 ↑/↓、Home/End）切 tab，沿用 P1-14 的漫游 tabindex
3. **我的形象**：
   - 舞台：当前形象 300px 大图 + 光晕氛围底
   - 玻璃信息卡：当前形象名 / 描述 / chips（内置·自定义 / 对话条数 / 静音·勿扰）+ 招手 / 摸头 / 隐藏
   - 底部 shelf：内置三套 + 导入的角色，当前项抬起 + 描边；←/→/Home/End 移动焦点、Enter 使用
   - 下面接原来的「角色管理 / 导入 / 性格」内容
4. **外观大厅**：P1 只放了占位页（按任务书 P1 不接真实下载/策展数据，留给 P2-16 / P2-17）
5. **设置页合并**：
   - 声音 = 原声音页
   - 行为 = 原行为页 + 原外观页（透明度 / 速度 / 置顶 / 显示模式 / 光晕 / 生命感 / 高对比度）
   - 系统 = 原系统页 + 聊天 + 隐私
   - 关于 = 原关于页 + 怎么玩
   - 聊天不再占一级 tab
6. **双主题**：
   - `Settings` 新增 `theme: "system" | "light" | "dark"`（默认 `system`）
   - 浅色 · 黎明纸感 / 深色 · 工作室 两套 CSS token，只切变量
   - 主题选择器放在「行为 → 界面主题」，跟随系统时监听 `prefers-color-scheme`
   - 持久化到 `settings.json`
7. 新增 preload API：`window.api.minimizeWindow()`（自绘标题栏最小化）

## 自测

- `pnpm typecheck` 通过
- `pnpm test`：14 个测试文件 / **135 条全过**（原有测试，没改断言）
- `pnpm build` 通过
- 实机（Windows 10 19045 / 1920×1080 @100% / `out/` + `--no-sandbox` + 隔离 userData）：
  - 窗口 1040×700，6 个 tab 横排（`flex-direction: row`），当前 tab 下划线
  - 「我的形象」首屏有舞台 + 信息卡 + shelf（3 个内置形象）
  - 切换 shelf 到开朗：hero 名称与 `settings.json` 的 `personality` 同步变为 `cheerful`
  - 点「行为 → 界面主题 → 深色」：`html[data-theme=dark]`，body 背景变 `rgb(13, 12, 17)`
  - 点「浅色」：`theme=light` 持久化到 `settings.json`；重新渲染保持
  - 键盘：tab 上按 → 切到「外观大厅」
  - 截图：`docs/design/shots/control-center-p1-dark.png`、`control-center-p1-light.png`

## 没做 / 边界

- 外观大厅的策展数据与下载（P1 不做，见任务书）
- 150% / 200% 缩放下「不裁切」未实机验证（本机 100%）
- 后台氛围背景用了 CSS 径向渐变而不是「当前形象模糊图」（`filter: blur` 有性能红线，先不引入）
- 原各页面的 "卡片" 文案布局保持原样，只是换了玻璃样式与分页归属；没有逐页重写成发丝行表单
