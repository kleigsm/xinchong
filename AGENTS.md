# 接管须知

> 给接手的 AI 助手和新成员。**读完这页再动手，不要先翻代码。**

## 1. 按顺序读这四份

| 顺序 | 文件 | 解决什么 |
|---|---|---|
| 1 | [`docs/STATUS.md`](docs/STATUS.md) | 现在做到哪了，一页看完 |
| 2 | [`docs/BACKLOG.md`](docs/BACKLOG.md) | 有哪些任务、谁来领、怎么算做完 |
| 3 | [`docs/log/`](docs/log/) 最近 3 篇 | 上次做了什么、踩了什么坑 |
| 4 | [`docs/DECISIONS.md`](docs/DECISIONS.md) | 已定的决策，不要重新推翻 |

如果你是被"子窗口"派来做一个具体任务的，先看 [`docs/HANDOFF.md`](docs/HANDOFF.md) 里的收尾要求。需要背景时再读 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)（技术选型与实现方案）、[`docs/ROADMAP.md`](docs/ROADMAP.md)（周计划）和根目录 [`README.md`](README.md)（产品定位与调研结论）。

## 2. 项目是什么

**芯宠**：Windows 桌面 AI 互动桌宠。上传图片生成专属外观，开朗 / 傲娇 / 害羞三种性格一键切换，点击或拖拽时以动作、表情、声音回应。

**明确不做**：聊天机器人、养成系统、主动打扰。

## 3. 当前阶段

**Phase 1 —— MVP 已完成（F1–F4）。当前阶段是交付：打包与设置面板。**

代码在 `src/`（`main` / `preload` / `renderer` / `shared`），`pnpm start` 可运行。
下一步优先级见 `docs/STATUS.md` 的「待办」。

## 4. 硬约束（违反就是返工）

| 约束 | 来源 |
|---|---|
| 目标平台 Windows 10/11 x64，先做单平台 | 问卷 90.38% 用 Windows |
| 不能卡顿 | 73.08% 用户因卡顿弃用，这是红线不是加分项 |
| 上传图片只在本地处理，不上传云端 | 53.85% 用户的首要隐私顾虑 |
| 默认静音、默认不主动搭话、开机自启默认关 | 两类用户的共同诉求 |
| 不做 F8 养成、F9 深度对话 | 已列入 Won't，见 BACKLOG |

## 5. 干活规矩

- **⚠️ 任务板 `docs/BACKLOG.md` 只有负责人（高晟铭）可以扩写。** 组员只能：
  把自己的名字填进「领取人」、改**自己那一行**的状态（⬜→🔄→👀→✅）、在 PR 描述里说明进度。
  **不能**新增/删除任务行、改别人的行、改验收标准/估时/依赖/章节结构。
  需要新任务 → 找负责人加。理由：多人同时改这张表必然冲突（已因此解过 5 次）。
- **开工前先查上游并同步**：`git fetch` + `git reset --hard origin/main` 之后**再切分支**；
  再看 [`docs/WORKFLOW.md`](docs/WORKFLOW.md) 的四道闸；**收工前清理工作区**
- **提交前 `git rebase origin/main`**，并在 rebase 后的代码上重跑自测；**同时只开一个 PR**
  （共享文件清单与命令见 [WORKFLOW.md 0.5](docs/WORKFLOW.md)，2026-11-23 补）
- **一个任务 = 一个分支 = 一个 PR**，分支名 `feat/<任务号>-<短描述>`，如 `feat/p1-3-personality`
- 改代码的 PR **必须同时更新** `docs/STATUS.md` 和一篇 `docs/log/YYYY-MM-DD-<任务号>.md`
- **日志按任务建文件，不按天合并** —— 两个人同一天做不同任务时不会改同一个文件，也就不会冲突
- 提交信息用中文，一句话说清做了什么
- 不提交 `node_modules/`、`.next/`、安装包、`.env*`
- 不确定的事写进 `docs/DECISIONS.md` 提问，不要在代码里自行发明
- **发现任何问题先记进 [`docs/testing/issues.md`](docs/testing/issues.md)**（测试期统一收集，攒够一批再改）；
  用 `pnpm run issues` 可以按严重度列出待修项

## 6. 环境

- Node 24 + pnpm 10
- 仓库根目录即客户端工程根目录（不是 monorepo，不建 `client/` 子目录）
- 门户网站在另一个仓库：[kleigsm/xinchong-site](https://github.com/kleigsm/xinchong-site)
- **三种启动方式行为不同，验证时要各跑一遍**：
  `pnpm dev`（渲染层走 Vite，不产出 out/renderer）、`pnpm start`（preview，会构建）、打包 exe

## 7. 每次开工 / 收工

固定流程见 [`docs/WORKFLOW.md`](docs/WORKFLOW.md)：

1. **开工**：查上游 → 读 STATUS/BACKLOG/日志/DECISIONS → 盘点工作区
2. **想法**：产品定位闸 → 分工闸 → 方案对比 → 验收标准，过了才建分支
3. **执行**：一个任务一个分支，小步提交
4. **收工**：typecheck/test/build → STATUS/日志/issues → PR → 清理工作区

**开工第一件事查上游，收工最后一件清理工作区。**
