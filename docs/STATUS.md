# 当前状态

**最后更新：2026-12-20（发布 v0.1.4：BUG-034–039 稳定性修复；zip/Setup 自签名代码签名；官网同步 v0.1.4）**

> 全项目唯一的进度快照。历史细节在 `docs/log/`，决策在 `docs/DECISIONS.md`。
>
> **2026-11-27 状态纠偏**：C1/C2、P1-12 快捷面板、P1-13 隐私页、P2-10 对话存档、P2-11 自定义音效包均已完成。
> **2026-12-01 任务认领**：林予炫认领 **P1-9 双通道 / P2-8 台词发声 / P2-9 声音资产化**（P2-12 视觉升级此前已认领）；
> 问题池 BUG-007/008/014/015/018/023 的修复归属同步补记到 `docs/testing/issues.md`（修复人：林予炫，PR #81）。
> 下方旧表和旧任务统计保留历史；最新状态以 `BACKLOG.md` 和本节为准。

---

## 一句话

**产品已经完整可玩**：三套 36 帧角色、8 个动作、10 个台词场景、导入自己的角色、可选聊天、卡片式设置面板。
**缺口只在"交付"**：还没发版、没做用户测试、没做答辩材料。

---

## 一、今天（11-05 20:00 → 11-06 04:00）做了什么

**24 个 PR（#16 → #39）**

| 模块 | 成果 |
|---|---|
| 打包 | 打通 electron-builder，出 135MB zip；修了 EPIPE 崩溃（打包后无控制台） |
| 素材管线 | 导入角色全链路：校验 → 存储 → 立即切换 → 重启恢复 → 列表/改名/删除 |
| 美术 | 三套角色升级到 36 帧（4×9），新增招手/伸懒腰/摸头/生气；带 Python 生成器 |
| 话术引擎 | 林予炫交付 → 我 review 合并 → 接入 main.ts，启用深夜/入睡场景 |
| 设置面板 | 按参考图重做：卡片式界面 + 八分区；新增「行为」（入睡时间、手势开关） |
| 聊天 | Key 加密存储（DPAPI）+ 真实对话 + 失败回落台词库 |
| 引导 | 首次启动气泡 + 「怎么玩」页 |
| 修 bug | 拖拽到屏幕边缘丢失、睡觉动画透明、CSP 挡 data URL、事件时序、聊天第二次无法输入 |

---

## 二、阶段进度

| 阶段 | 内容 | 状态 |
|---|---|---|
| 产品定位与用户研究 | 竞品、问卷 N=52、访谈 2 人 | ✅ |
| 门户网站 | 介绍页 + 下载区 | ✅ 已上线（下载按钮仍灰） |
| P0 地基 | 选型、骨架、窗口能力 | ✅ |
| **P1 MVP** | F1 悬浮 / F2 反馈 / F3 性格 / F4 勿扰 | ✅ 全部完成 |
| **P2 差异化** | 素材导入、收藏、L2 动画、话术、聊天 | ✅ 主体完成 |
| P3 交付 | 打包、发布、测试、材料 | 🔄 v0.1.1 已发布；v0.1.2 / 用户测试 / 演示材料待做 |

> 任务统计已过期，最新状态见 [BACKLOG.md](BACKLOG.md)。

---

## 三、实测指标

| 指标 | 数值 | 备注 |
|---|---|---|
| 启动耗时 | 0.44 s（开发） / 0.56 s（打包） | |
| 空闲 CPU（雪碧图 L3） | **2.71% / 3.23%** 单核（2026-12-14 复测，100% 缩放） | 仅桌宠常驻、未打开控制中心；目标 <5% ✅；旧值 5.89%（125% 缩放） |
| 空闲 CPU（单图 L2） | **5.16%** 单核 | 旧值，未复测 |
| 空闲内存 | 330–336 MB（2026-12-14 复测，4 进程，未播放音效） | 仅桌宠常驻时；打开控制中心后系统页统计全部芯宠进程合计，会更高（BUG-032 已明确口径） |
| 安装包 | v0.1.2：**138.7 MB** zip / **111.1 MB** Setup exe（解压约 313 MB） | 2026-12-14 GitHub Release |
| 拖拽精度 | 0 误差（125% 缩放） | |

详见 [`perf-baseline.md`](perf-baseline.md) 与 [`packaging.md`](packaging.md)。

---

## 四、现在能做什么

| 能力 | 说明 |
|---|---|
| 桌面悬浮 | 透明、置顶、点击穿透、拖拽（拖到边缘不会丢） |
| 控制中心 | 1040×700 沉浸式控制中心，顶部 8 tab（我的形象 / 外观 / 声音 / 行为 / 聊天 / 系统 / 隐私 / 关于；聊天、隐私为独立一级分区）；「外观」合并官网外观大厅入口与界面 / 显示 / 光晕 / 生命感 / 摸头手掌设置；当前形象舞台 + 信息卡 + 底部 shelf；浅色/深色主题（跟随系统） |
| 台词声音包 | 设置 → 声音可导入**本人录音**的台词声音包（voice-pack.json 含授权字段 + 导入前授权勾选）；只存本机 voice-packs，隐私页可清；没录到的台词回退内置三套音色 |
| 交互区域可扩展 | 命中检测由渲染层推送交互区域（P1-11 重构）：角色 / 聊天输入条 / 以后新增的控件各自声明，主进程只做并集判断，不再写死形状 |
| 8 个动作 | 待机 / 点击 / 拖拽 / 睡觉 / 招手 / 伸懒腰 / 摸头 / 生气 |
| 10 个台词场景 | 含深夜（22:00–05:00）与入睡 |
| 三套性格 | 害羞（黄）/ 开朗（橙）/ 傲娇（粉），形象+台词+音色一起换 |
| 导入角色 | 单张立绘（自动动画）或整套雪碧图（4/5/9 行） |
| 角色管理 | 列表、切换、改名、删除、重启恢复 |
| 设置面板 | 角色/性格/外观/声音/行为/聊天/系统/**隐私**/怎么玩/关于 |
| 聊天 | 自带 DeepSeek Key，失败回落内置台词 |
| 隐私页 | 实时数据清单（哪存了、多大）+ 出网说明 + 逐项清除/一键清除 + 日志开关 |
| 打包 | `pnpm build:win` → 135MB zip |

---

## 五、分工

| 线 | 人 | 状态 |
|---|---|---|
| A 窗口与系统 | **高晟铭** | ✅ 完成 |
| B 交互与动画 | **高晟铭（兼）** | ✅ 完成 |
| C 美术与内容 | **胡汇兴** | ✅ 三套角色 + C1 台词 174 条 + C2 音效 72 条；视觉设计稿已交付 |
| D 产品与质量 | **林予炫** | ✅ P2-5 话术引擎、P2-7 话术增强、P1-13 隐私设置页、问题池 6 条（BUG-007/008/014/015/018/023）；2026-12-01 认领 **P1-9 / P2-8 / P2-9 / P2-12** |
| — | 朱哲弘 | 未参与 |

---

## 六、⚠️ 没做完的（按优先级）

### P0 · 影响交付

| # | 事项 | 说明 |
|---|---|---|
| ~~1~~ | ~~还没发版~~ | ✅ **已发布 v0.1.1**（2026-11-09 20:34）：修复聊天输入、新增外观分区；官网已更新 |
| 2 | **聊天成功路径未验证** | 需要用自己的 Key 实测；失败回落已验证 |
| 3 | **P3-4 演示材料没做** | 3 分钟演示脚本 + 答辩 PPT，完全空白 |
| 4 | **用户测试没做（P3-3）** | 需要至少 5 人试用并记录问题 |

### P1 · 影响质量

| # | 事项 | 说明 |
|---|---|---|
| ~~5~~ | ~~台词数量不达标~~ | ✅ 已扩到 174 条（click 12 条/套） |
| ~~6~~ | ~~音效全是合成音~~ | ✅ 15 个性格音效 + 4 套语音包 + 自定义音效包导入 |
| 7 | **T1 测试清单没写** | 25 条场景用例，纯文档，最适合新人做 |
| 8 | **多屏 / 200% 缩放未实机验证** | 150% / 175% 与缩放热切换已验证（BUG-009 已修）；200% 在本机 1080p 无可选项，多屏缺第二块屏，详见 `docs/testing/issues.md` |

### P2 · 可以做但不急

| # | 事项 | 说明 |
|---|---|---|
| ~~9~~ | ~~外观分区~~ | ✅ **2026-11-08 完成**：透明度 / 动画速度 / 置顶，2× 空闲 CPU 3.0–4.1%（见 log） |
| ~~10~~ | ~~性能二次优化~~ | ✅ **2026-12-14 复测达标**：空闲 CPU 2.71% / 3.23%（100% 缩放，12 逻辑核），已关闭 P1-10；剩余方向见 perf-baseline.md 第六节 |
| 11 | 官网同步交互说明 | 另一个仓库，还没更新 |
| 12 | P1-9 双通道 | ✅ **2026-12-01 完成**（PR #94）：设置 → 外观 → 显示模式，全局悬浮（置顶 + 角色外穿透）/ 仅窗口内（不置顶 + 整窗可点），切换即时生效 |

---

## 七、发布被什么卡住

**上行带宽只有 ~50 KB/s**（实测直连 GitHub）。

| 路径 | 结果 |
|---|---|
| 直连上传 | 51.7 KB/s → 135MB 要约 44 分钟，且中途断过一次 |
| 走 Clash 代理 | 16.5 KB/s（更慢） |

**建议解法**：GitHub Actions 云端构建。只推几 MB 源码，135MB 的包在 GitHub 机房内部生成，不经过本地上行。

**2026-12-14 已配置**：`.github/workflows/build.yml`（push / PR 时 typecheck + test + build + 打包 zip/安装包并上传 artifact）与 `.github/workflows/release.yml`（推 `v*` tag 自动建 Release 并上传 zip + 安装包），说明见 [`docs/packaging.md`](packaging.md)。发布环节的主要阻塞解除，等 v0.1.2 实际跑一次。

---

## 八、下一步（2026-11-27）

| 顺序 | 事项 | 谁 |
|---|---|---|
| ~~1~~ | ~~控制中心 P1~~ ✅ 2026-12-14 已实现（见 `docs/log/2026-12-14-control-center.md`） | 高晟铭 |
| ~~2~~ | ~~性能 5.89% → <5%~~（2026-12-14 复测 2.71% / 3.23%，已达成） | 高晟铭 |
| 3 | T1 测试清单 + T2 多屏验证 + 用户测试 | 朱哲弘 / 林予炫 |
| ~~4~~ | ~~v0.1.2~~ ✅ 2026-12-14 已发布（GitHub Release：zip 138.7 MB / Setup 111.1 MB；Actions 云端构建） | 高晟铭 |
| 5 | 快捷面板视觉对齐 + 光晕 + 大厅封面 | B/C |

---

## 九、已知问题（不影响使用但要知道）

| 问题 | 影响 |
|---|---|
| 手势可发现性弱 | 已用「怎么玩」页缓解，但仍需用户主动去看 |
| 生气动作可能偏冲 | 连点三下会生气，看实测反馈 |
| 长按 1.2 秒与"按住犹豫"仍有轻微冲突 | 可后续考虑只留右键菜单触发 |

---

## 九点五、2026-11-08 / 11-09 补充

| 事项 | 状态 |
|---|---|
| **外观分区**（透明度 / 动画速度 / 置顶） | ✅ PR #44，2× 空闲 CPU 3.0–4.1% |
| **聊天输入条点不动** | ✅ 已修：输入条在角色上方、不在命中圆里，光标一挪过去整窗就穿透。现在打开期间额外放行输入条矩形（[日志](log/2026-11-08-chat-input-clickthrough.md)） |
| **交互设计稿**（长按浮球 / 右键菜单改版 / 贴边收纳） | 🎨 原型 + 规范已出（`docs/design/`），待评审后排期（[日志](log/2026-11-09-ux-design.md)） |
| **摸头 petpet 效果**（所有形象通用 / 双击摸头 / 两种手掌） | ✅ 已实现（PR #55），见 [日志](log/2026-11-09-petpet-pat.md) |
| **C1 台词 + C2 音效 + 小特效** | ✅ 174 条台词 / 4 套萌宠语音包 / click·pat·angry 特效，待本 PR 合并（[日志](log/2026-11-10-tray-fx-lines.md)） |
| **桌面启动入口** | ✅ P3-5：打包版放在 `E:\XinChongApp`，桌面 / 开始菜单「芯宠」快捷方式已建，双击即启动（[日志](log/2026-11-09-p3-5-shortcut.md)）；P3-6 安装包待排 |
| **问题池整理 + 3 个 bug** | ✅ BUG-010（输入条点别处不关）/ 011（能拖到只剩一截）/ 012（petpet 与 L2 抢 transform）已修并实测；问题池从「12 条待修」订正为 7 条（[日志](log/2026-11-11-issues-batch-1.md)） |
| **拖拽偏移 / 松手后跟随** | ✅ BUG-021/022 已修：锚点改为按下位置、松手必发 dragEnd、失焦兜底（[日志](log/2026-11-22-drag-offset.md)） |
| **快捷面板**（P1-12） | ✅ 桌宠右键改为独立 HTML 面板：说句话 / 4 动作 / 性格 / 音量 / 静音 / 勿扰 / 打开控制中心；定位避开桌宠；失焦、Esc、点外部都能关。顺带解决 BUG-013（[日志](log/2026-11-22-quick-panel.md)、[v1.1](log/2026-11-22-quick-panel-fixes.md)） |
| **对话记录存档**（P2-10） | ✅ 按形象分库存 `chats.json`：切角色不串味、重启还记得、发 API 只带最近 6 轮；聊天页按形象列出（头像 + 当前标记 + 条数 + 清空），性格页 / 角色页每个形象卡也挂「N 条对话 · 清空」；隐私页清单与文案同步（[日志](log/2026-11-23-p2-10.md)） |
| **自定义音效包**（P2-11） | ✅ 用户导入自己的音效包（文件夹 + manifest.json）：校验路径/大小/时长，设置页可选主题、试听、删除；删正在用的包自动切回内置；顺带修 BUG-024（主题选择器从未接线）（[日志](log/2026-11-23-p2-11-sound-packs.md)） |
| **C2 音效接入 + morning 台词** | ✅ 三套性格音效真文件播放（缺的回落合成音）；当天第一次点击播 morning（BUG-017） |

---

## 九点六、2026-11-22 补充

| 事项 | 状态 |
|---|---|
| **独立「隐私」设置页**（P1-13） | ✅ 已合并（PR #71）：数据清单实时扫描、会发送/不会发送对照、出网状态、逐项清除 + 一键清除、日志开关；隐私文案从「聊天」「关于」两页收敛到一处（[日志](log/2026-11-22-p1-13-privacy.md)） |

---

## 九点七、2026-11-23 补充

| 事项 | 状态 |
|---|---|
| **问题池清零**（BUG-007/008/014/015/018/023） | ✅ **BUG-008** 中文路径启动弹窗（开发形态 + 打包形态都实测）；**BUG-015** 音量 `null` 收敛（显示 0% 却有声音的根因）；**BUG-023** 收起桌宠/面板时设置窗口跟随隐藏；**BUG-007** zip 根目录加「先读我.txt」；**BUG-014** 复测通过（睡醒点击/拖拽不再卡死）；**BUG-018** 判定为功能转 P2-9。问题池除 **BUG-009 多屏部分（待 T2）** 外已无待修项（[日志](log/2026-11-23-bug-pool.md)） |

---

## 九点八、2026-11-27 补充

| 事项 | 状态 |
|---|---|
| **桌宠光晕自定义**（P2-14） | ✅ 独立光晕层 + 8 色板 / 取色器 / HEX / 吸管 / 强度；跟随性格；L2/L3 动画期间保留（[日志](log/2026-11-27-glow-color.md)） |

---

## 九点九、2026-12-01 补充

| 事项 | 状态 |
|---|---|
| **任务认领** | 林予炫认领 **P1-9 双通道**（原 11-05 搁置，需团队确认是否解除）、**P2-8 台词发声**、**P2-9 声音资产化**；连同此前的 **P2-12 视觉升级**，共 4 项在身 |
| **视觉升级任务书入库**（P2-12） | ✅ PR #84 已合并：问题拆解 + 工具选型对比（CSS/TS 轻量层 → PixiJS 滤镜 POC → Live2D/Spine 另立项）+ 验收含 CPU 红线 |
| **视觉升级 Step 1**（P2-12） | 👀 待评审：脚下软阴影 / 视线跟随 / 眨眼 / 拖拽惯性 + 落地回弹 / 设置面板过渡；四层 transform 用 CSS 变量合成（不覆盖呼吸/摸头）；84 条单测（+13）；真机空闲 CPU 1%（[日志](log/2026-12-01-p2-12.md)） |
| **双通道模式**（P1-9） | ✅ 已合入 main（PR #94）：设置 → 外观 → 显示模式，全局悬浮（置顶 + 角色外穿透）/ 仅窗口内（不置顶 + 整窗可点），切换即时生效 |
| **问题池归属纠偏** | ✅ BUG-007/008/014/015/018/023 六条在 `issues.md` 补记「修复人：林予炫（PR #81）」，避免答辩时归属不清 |
| **课程报告 docx 移出仓库** | ✅ PR #87：`docs/design/experiment5/` 只留说明与源素材（docx 不进仓库） |

---

## 九点十、2026-12-14 补充

| 事项 | 状态 |
|---|---|
| **T1 场景测试清单（部分）** | 已写 `docs/testing/scenarios.md`：41 条用例，26 通过 / 6 部分 / 1 失败 / 8 未验证；T1 还没完成，未验证的 8 条要补齐 |
| **T2 环境矩阵（部分）** | 已写 `docs/testing/environment-matrix.md`：单屏 100% 基线通过；双屏三项 + 150%/200% 缩放三项未验证（缺第二块屏 / 未改系统缩放） |
| **问题池新增** | **BUG-025**（快捷面板「退出」关不掉程序，P1）、**BUG-026**（聊天失败无提示，P2），只记录未修 |
| 测试机 | Windows 10 19045 / 单屏 1920×1080 @100% / Electron 45.2.1，`out/` 构建产物 |

## 九点十一、2026-12-16 补充

| 事项 | 状态 |
|---|---|
| **P2-16 形象广场（只读）** | 已提官网 PR [kleigsm/xinchong-site#3](https://github.com/kleigsm/xinchong-site/pull/3)：`/gallery` 列表 + 详情 + 原始 PNG 下载，内置 3 套示例；`pnpm lint` / `pnpm build` 通过，待评审 |
| **P2-17 形象投稿（上传 + 审核）** | 已提官网 PR [kleigsm/xinchong-site#4](https://github.com/kleigsm/xinchong-site/pull/4)（依赖 #3 先合）：与客户端同规则的 PNG 校验 + 自动创建审核 PR；部署需配 `GALLERY_GITHUB_TOKEN` |
| **官网形象广场 / 投稿合并** | ✅ 2026-12-17 官网 PR #3（形象广场）与 #4（形象投稿）已由 kleigsm 合并；主仓日志 PR #119 已合并 |
| **客户端外观大厅外链（轻量化）** | 「外观」页保留官网外观大厅入口：点击「打开官网外观大厅」用系统浏览器打开 `https://xinchong-site.onrender.com/gallery`，客户端不内置画廊数据（分支 `feat/p2-16-hall-link`） |

## 九点十二、2026-12-18 图标更新

| 事项 | 状态 |
|---|---|
| **应用图标 / 托盘图标** | 已换成珊瑚橙底 + 黄色桌宠头像；`build/icon.png` 与 `src/main/tray.ts` 同步；分支 `feat/icon-pet-coral`，`typecheck` / 151 测试 / `build` / `build:win` 通过 |

## 九点十三、2026-12-18 BUG-028–033 清零 + 验收缺口修复

| 事项 | 状态 |
|---|---|
| **问题池 BUG-028–033** | 6 条全修：尺寸守卫（125% 误报 / 循环 setSize）、设置重渲染跳顶、控制中心被桌宠遮挡、拖后位置不保留、资源口径、main.log 轮转；详见 `docs/log/2026-12-18-bug-pool-028-033-and-acceptance-fixes.md` |
| **P2-7 / P2-8 / P2-12 验收缺口** | P2-7 click 池用完接力 idleLong / stretch（15 连点不重复，真实三性格 15 click+5 drag 单测通过）；P2-8 改为 WebAudio 预热（mouseup→start 0.4–1.5ms，12 次）；P2-12 点击特效 220ms + delay ≤60ms（294.1ms 内清空）；`pnpm test` 19 files / 185 passed |

## 九点十四、2026-12-18 AI 雪碧图工作流（自备图像 Key）

| 事项 | 状态 |
|---|---|
| **工作流** | 「我的形象 → AI 生成雪碧图」页内 3 步：选图/配 Key → 预览确认 → 生成/导出。透明立绘直接 20 帧；照片先用 1 次调用重绘 Q 版角色并由用户确认，再生成 5 批 |
| **协议 / Key** | 独立图像 API Key（`image-key.bin`，DPAPI），与聊天 Key 分开；支持 OpenAI 兼容 `POST {baseUrl}/images/edits`（multipart）/ `b64_json` 或 `url`；不绑定厂商 |
| **调用 / 费用** | 照片成功路径 6 次（1 重绘 + 5 批）；透明立绘 5 批；每批自动重试 ≤1；自动硬上限 12；手动仅重试失败批并明确 +1 次；401/404 立即停止 |
| **质量门** | 每批要求 2×2 白底四格 → flood-fill 抠底 / 透明直通 → 裁边/统一缩放/底部居中 → 拼 1024×1280 → 现有 L3 导入器校验 + 20 格非空；失败禁止导出/导入并保留上次成功结果 |
| **隐私** | 默认 0 出网；`consent=false` 拒绝；隐私页新增图像 Key/AI 生成结果清除与「使用 AI 雪碧图时会发送什么」；原图/临时文件在成功、取消、放弃、关控制中心、退出时清掉；仅留最近一份成功结果 |
| **验证** | `pnpm typecheck` ✅；`pnpm test` **22 files / 206 passed**（新增 AI 规格、像素抠图、provider 本地 HTTP、隐私网络状态）；AI sprite E2E 用 fake API **50 / 50**（照片/透明立绘、重试、取消、关窗、重启、导出、导入、隐私清除）；真实厂商调用未测（无 Key） |
| **文档** | [`specs/ai-sprite-workflow.md`](specs/ai-sprite-workflow.md)、[`log/2026-12-18-ai-sprite-workflow.md`](log/2026-12-18-ai-sprite-workflow.md)、D-011（限定修订 D-006） |

**2026-12-18 增补 · 豆包 / 火山方舟 Seedream 适配**：接口类型下拉新增「豆包 · 火山方舟 Seedream」——`POST {baseUrl}/images/generations`（JSON，`data:image/png;base64,…` 参考图，`size:"2048x2048"`，`response_format:"b64_json"`，`watermark:false`，Bearer），默认 Base URL `https://ark.cn-beijing.volces.com/api/v3`，模型示例 `doubao-seedream-5-0-pro-260628`；切到豆包自动填默认 Base URL/模型，可改 Model ID 或接入点 ID。新增 `aiImageProvider` 设置；隐私/调用预算/重试/质检全部复用。

| 验证（豆包增补） | 结果 |
|---|---|
| `pnpm typecheck` / `pnpm test` / `pnpm build` | ✅ **23 files / 214 passed**（+ 豆包协议单测 6 + 规格 2） |
| 豆包协议 E2E（本地 fake 火山方舟，**18 / 18**） | 透明立绘 5 次、照片 1 次重绘 + 5 批 = 6 次；请求 JSON/multipart 区分正确；sprite 1024×1280 / 20 格非空 / 无白色块；自定义 Base URL 指向本地 fake；401 只发 1 次 |
| 原 OpenAI 兼容 E2E 回归 | ✅ **50 / 50**（接口类型切到 openai 的旧路径不退化） |
| 真实豆包调用 | ❌ 未测（没有真实方舟 Key）；日志 `docs/log/2026-12-18-doubao-image-provider.md`，证据 `docs/testing/audits/2026-12-18-ai-sprite-doubao/` |
## 九点十四、2026-12-18 控制中心样式细节

| 事项 | 状态 |
|---|---|
| **品牌图标 / 顶栏 / 卡片** | 控制中心左上角换成芯宠应用图标；顶栏间距、导航项、窗口按钮、卡片边框过渡、卡片标题图标、按钮 SVG、外观大厅入口地球/外链图标与 URL pill 细节同步；分支 `feat/control-center-polish`，`typecheck` / 168 测试 / `build` 通过；不改 8-tab 结构 |

## 十、环境与约定（新人必看）

- **项目路径必须是短英文**（`E:\xinchong` / `D:\xinchong`），中文路径会让 Electron **静默崩溃**
- `main` 有分支保护，**必须走 PR**；直接推会被拒绝
- 一个任务 = 一个分支 = 一个 PR；改代码的 PR 要同时更新本文件和一篇日志
- 先读 [`AGENTS.md`](../AGENTS.md) → 本文件 → [`BACKLOG.md`](BACKLOG.md) → 最近日志 → [`DECISIONS.md`](DECISIONS.md)

## 十一、2026-12-19 BUG-034 托盘隐藏→显示后输入失效

| 事项 | 状态 |
|---|---|
| **问题** | 单击托盘图标隐藏，再次单击显示后，窗口可见但真实鼠标 `pointerdown`/`mousedown` 不送达；`pointerup`/`mouseup` 正常。命中检测 `ignore=false`、`WS_EX_TRANSPARENT=false`、`WindowFromPoint` 均正常 |
| **修复** | `window.ts` 新增 `rearmInputAfterShow()`：show 后同步宽度 +1px 再还原原 bounds，触发原生 resize 重新激活输入；接到托盘显示/隐藏、把桌宠叫回屏幕（隐藏时）、隐藏时从托盘打开聊天输入三条路径；`window-geometry.ts` 抽出 `getInputRearmBounds()` 并加 2 条单测 |
| **验证** | `pnpm typecheck` ✅；`pnpm test` **23 files / 216 passed**；`pnpm build` ✅；开发构建连续两轮、打包构建一轮 hide→show 后，真实系统鼠标点击恢复 `[state] idle → click`，拖拽恢复 `idle → drag → idle`；最终 bounds 不变、0 条尺寸异常告警。日志：[`log/2026-12-19-bug-034-tray-rearm.md`](log/2026-12-19-bug-034-tray-rearm.md) |

## 十二、2026-12-19 关于面板「角色美术」改为「项目人员」

| 事项 | 状态 |
|---|---|
| **改动** | `src/renderer/settings/settings.ts` 的 `pageAbout()`：`角色美术 / 胡汇兴` → `项目人员 / 高晟铭、林予炫、胡汇兴、朱哲弘` |
| **验证** | `pnpm typecheck` ✅；`pnpm test` **23 files / 216 passed**；`pnpm build` ✅；重新构建并同步本地 `E:\XinChongApp` 后打开「关于」页确认显示为项目人员四人 |

## 十三、2026-12-19 BUG-035 控制中心最小化后桌宠失去置顶

| 事项 | 状态 |
|---|---|
| **问题** | 控制中心点最小化后，桌宠窗口仍有 `Visible=true`，但 `WS_EX_TOPMOST=false`；置顶设置仍是 true。它被其它正常窗口盖住，日志有 `[hit] cursor on pet → ignore=false` 却没有 `[state] click/drag` |
| **根因** | BUG-030 的 `settingsCoversPet=true` 只在控制中心 `hide` 时释放；Windows 最小化触发 `minimize`，不触发 `hide`，于是 `applyDisplayMode()` 一直算 `onTop=false` |
| **修复** | 新增 `src/main/settings-window-layer.ts`：`show`/`restore` 时仅当 `visible && !minimized` 才让出置顶，`minimize` 立即释放，`restore` 重新让出，`hide` 仍清理 AI 临时任务；`settings-window.ts` 统一接入。`settings-window-layer.test.ts` 2 条回归测试 |
| **验证** | `pnpm typecheck` ✅；`pnpm test` **24 files / 218 passed**；`pnpm build` ✅；打包构建在 UIA 最小化后 `topmost=True`（日志 `displayMode=floating onTop=true clickThrough=true`），恢复后 `topmost=False`，再次最小化 `topmost=True`。用户实测确认置顶恢复；**但后续复测发现仅修复置顶不够，仍会丢失 pointerdown/mousedown，见 BUG-036**。日志：[`log/2026-12-19-bug-035-control-center-minimize-topmost.md`](log/2026-12-19-bug-035-control-center-minimize-topmost.md) |

## 十四、2026-12-19 BUG-036 窗口状态切换后 pointerdown/mousedown 丢失

| 事项 | 状态 |
|---|---|
| **问题** | 置顶恢复、`ignore=false`、`WindowFromPoint` 命中芯宠且 `WS_EX_TRANSPARENT=false`，但真实点击仍不产生 `[drag] start` / `[state] click`；CDP 捕获用户真实操作：`pointermove=426`、`pointerup=5`、`pointerdown=0` |
| **根因** | Windows/Chromium 透明窗口在窗口状态变化后丢失按下事件路径（与 BUG-034 同一类）；同时 `applyDisplayMode()` 重写 `setIgnoreMouseEvents(true)` 后 `hit-test.ts` 的 `lastInside` 可能仍为 true，导致不再把 `ignore` 切回 false |
| **修复** | `window.ts`：在 `applyDisplayMode()` 末尾（窗口可见时）统一 `rearmInputAfterShow(win)`，覆盖所有置顶/显示模式/控制中心可见性变化；新增 `hit-test-state.ts` 的 epoch，穿透被重写后强制下一 tick 重新应用 `inside`。新增 `hit-test-state.test.ts` |
| **验证** | `pnpm typecheck` ✅；`pnpm test` **25 files / 219 passed**；`pnpm build` 与打包 ✅；不挂调试器的真实鼠标复测通过：最小化后 `displayMode onTop=true` + `input rearmed after show`，用户点击 / 连点 / 摸头 / 拖拽均恢复；14:20:56–14:28:43 UTC 日志 125 条状态切换、75 次 drag end、20 次 petpet start，多次显示/最小化后仍可用；命中时 `WindowFromPoint` 返回芯宠。日志：[`log/2026-12-19-bug-036-pointerdown-after-window-state.md`](log/2026-12-19-bug-036-pointerdown-after-window-state.md) |

## 十五、2026-12-19 BUG-037 快捷面板跟随桌宠拖动越拖越大

| 事项 | 状态 |
|---|---|
| **问题** | 右键桌宠打开快捷面板后，按住桌宠拖动，面板跟随时的窗口宽高会不断增长（125% 缩放下物理像素 400×527 → 432×558 → 465×585）；左上角仍在跟随，但窗口变大造成“位移错位” |
| **根因** | `quick-panel.ts` 的桌宠 `move` 监听每帧调用 `panel.setPosition()`，`openQuickPanel()` 也用 `win.setPosition()`；在 Electron 45 + Windows 11 125% 缩放下，对这个 320×420 透明无边框窗反复 `setPosition()` 会让实际宽高每次约 +1 DIP。Win32 `SetWindowPos(..., SWP_NOSIZE)` 对照：只位移不增长 |
| **修复** | 新增 `quick-panel-geometry.ts`：`quickPanelBoundsAt` / `quickPanelBoundsFollowing` 固定返回 320×420（保留位置跟随与 workArea 夹取）；`quick-panel.ts` 的打开和跟随都改用 `setBounds()` 显式带宽高，移除 `setPosition()`；新增 4 条回归单测 |
| **验证** | `pnpm typecheck` ✅；`pnpm test` **26 files / 223 passed**；`pnpm build` ✅；真机鼠标注入（125%，Win32 `GetWindowRect`）：打开后 400×525，拖桌宠位移 −100,−70 后面板 400×525 且位移一致；连续右键 5 次仍 400×525；再拖两次仍 400×525；相对桌宠窗口偏移恒定 (−310,+65) ±1px。日志：[`log/2026-12-19-bug-037-quick-panel-grow.md`](log/2026-12-19-bug-037-quick-panel-grow.md) |

## 十六、2026-12-19 BUG-038 运行中左键点击/拖动再次失灵（右键正常）

| 事项 | 状态 |
|---|---|
| **问题** | 桌宠在屏幕上可见，右键仍能弹出快捷面板，但真实左键点击/拖动都没有 `[drag] start` / `[state]`。现场：`WindowFromPoint` 命中芯宠、`WS_EX_TRANSPARENT=False`、`WS_EX_TOPMOST=True`，日志最后 `[hit] cursor on pet → ignore=false`；随后右键仍能 `[quick-panel] open` |
| **根因** | 与 BUG-034/036 同类：Windows/Chromium 透明窗运行中丢失 pointerdown/mousedown（右键 contextmenu 不受影响）。命中检测只在 `inside` 变化时重设穿透，光标停在/回到桌宠上后，此前只在窗口状态变化时调用的 rearm 没再发生；不是遮挡、置顶、穿透样式或拖拽卡死 |
| **修复** | `startHitTesting` 增加 `rearmInput` 回调：每次 `inside=true` 重新 `setIgnoreMouseEvents(false)` 后立即 rearm；光标停留每 2 秒心跳 rearm（`hit-test-rearm.ts`；拖拽/隐藏/光标不在区内不触发）。同时把 rearm 的恢复尺寸改用 `baselineSize`，修掉 125% 缩放下反复 rearm 让窗口越胀越大的次生问题；新增 3 条单测 |
| **验证** | `pnpm typecheck` ✅；`pnpm test` **27 files / 226 passed**；`pnpm build` 与打包 ✅；真机鼠标注入（125%）：光标进入 → `input rearmed`，停 6.5 秒心跳多次且窗口始终 **402×429 物理像素**、无 `尺寸异常`；随后左键点击 `idle → click`、拖动 `idle → drag → idle` 成功。日志：[`log/2026-12-19-bug-038-pointerdown-lost-while-hover.md`](log/2026-12-19-bug-038-pointerdown-lost-while-hover.md) |

## 十七、2026-12-20 BUG-039 控制中心退到后台后，桌宠一直不置顶

| 事项 | 状态 |
|---|---|
| **问题** | 设置 `alwaysOnTop=true`、`displayMode=floating`；打开控制中心后再 Alt+Tab 到别的程序（前台 DSH），控制中心仍在后台可见，此时桌宠 `WS_EX_TOPMOST=False`，被普通窗口盖住，日志只有 `onTop=false` 不恢复 |
| **根因** | BUG-030 的 `settings-window-layer` 用 `visible && !minimized` 判断让位：控制中心只要还开着（哪怕不在前台），桌宠就一直非置顶。另无校对实际置顶状态的看门狗，Windows 真把 `WS_EX_TOPMOST` 去掉时也不会恢复 |
| **修复** | `settings-window-layer.ts` 加 `focus` / `blur` / `isFocused()`：只有 `visible && !minimized && isFocused` 才让位，`blur` 立即释放；`settingsCoversPet` 改名 `settingsInForeground`、`setSettingsWindowVisible` 改名 `setSettingsWindowForeground`。`window.ts` 新增 `startTopmostGuard(win)`：每秒用 `win.isAlwaysOnTop()` 对照同一套期望值，不一致才 reassert 并 log `topmost drift` |
| **验证** | `pnpm typecheck` ✅；`pnpm test` **27 files / 228 passed**（新增 2 条 focus/blur 测试）；`pnpm build` 与打包 ✅；真机 Alt+Tab：控制中心前台 → 桌宠 `top=False`；离开到 DSH → 桌宠 `top=True`（控制中心仍在后台可见）；回来 → `top=False`。外部 `SetWindowPos(HWND_NOTOPMOST)` 清掉后 1.7 秒恢复 `top=True`，日志 `topmost drift: expected=true actual=false; reassert`；控制中心最小化/还原仍正常。日志：[`log/2026-12-20-bug-039-topmost-drops-when-settings-background.md`](log/2026-12-20-bug-039-topmost-drops-when-settings-background.md) |

## 十八、2026-12-20 发布 v0.1.4（BUG-034–039 稳定性修复 + 自签名）

| 事项 | 状态 |
|---|---|
| **发布** | GitHub Release [v0.1.4](https://github.com/kleigsm/xinchong/releases/tag/v0.1.4)（`3277c7a`）已发布；release workflow run 50582778243 成功。`xinchong-win-x64-0.1.4.zip`：142.0 MB / SHA256 `e6a057d3…`；`XinChong-Setup-0.1.4.exe`：114.44 MB / SHA256 `4ddc6308…` |
| **内容** | 修复 BUG-034–039（托盘显示后输入、控制中心最小化/还原、快捷面板拖动越拖越大、运行中左键失灵、始终置顶）；控制中心品牌图标、关于页项目人员；`pnpm test` 27 files / 228 passed；问题池 39 / 待修 0 |
| **签名** | 用自签名代码签名证书（CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B，thumbprint EB0679A02B1468D9EC7D5F5902F286822C8298C9）；GitHub repo secrets `CSC_LINK` / `CSC_KEY_PASSWORD`，`release.yml` 打包步骤传入。CI 日志显示签名 XinChong.exe / elevate.exe / NSIS 卸载器 / Setup exe；下载的 Setup 的 PE security directory 含该 signer CN。本地同证书构建 `Get-AuthenticodeSignature` 为 Valid。**自签名非公开 CA，其他电脑仍可能提示未知发布者。** |
| **官网** | `xinchong-site` commit `b90d20a` 已推送；Render 线上已显示 v0.1.4 / 2026-12-20 / 142.0 MB（轮询验证） |
| **文档** | `docs/releases/v0.1.4.md`、README 最新版本/测试数/发布表、BACKLOG P3-9、`docs/packaging.md` 自签名说明已更新 |
