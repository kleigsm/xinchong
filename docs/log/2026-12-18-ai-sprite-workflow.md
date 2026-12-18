# 2026-12-18 · AI 雪碧图工作流（自备图像 Key + 透明立绘 / 照片重绘）

> **后续（2026-12-18 晚）**：已新增 **豆包 · 火山方舟 Seedream** 适配与「接口类型」下拉。本文中「只支持 OpenAI 兼容」「不调用 `/images/generations`」等描述是 v1 当时状态，已被后续更新取代；最新口径见 [`2026-12-18-doubao-image-provider.md`](2026-12-18-doubao-image-provider.md) 与 [`../specs/ai-sprite-workflow.md`](../specs/ai-sprite-workflow.md)。

- 处理人：林予炫
- 来源：用户「接入自己的 API Key → 上传立绘 → 一键导出雪碧图」需求；经 `/grill-me` 3 轮 + 最终规格确认
- 规格：[`docs/specs/ai-sprite-workflow.md`](../specs/ai-sprite-workflow.md)
- 决策：D-011（限定修订 D-006 的「不做 AI 生成」为「默认不做，新增 opt-in 可选路径」）

## 做了什么

### 1. 按 24 个已确认决定实现

| 层 | 落点 |
|---|---|
| 共享契约 | `src/shared/ai-sprite.ts`：4×5 / 每格 256 / 1024×1280 / 20 帧、5 批与 prompt、状态类型、URL/配置/错误文案/默认导出名；`src/shared/ai-sprite-pixels.ts`：透明包围盒、透明占比、均匀背景 flood-fill 抠图 |
| 图像 Key | `src/main/image-key.ts`：独立 `image-key.bin`，与聊天 Key 同样 `safeStorage`（DPAPI），`maskImageKey` 只显示尾 4 位；不进 settings / 日志 / 诊断包 |
| Provider | `src/main/ai-sprite-provider.ts`：OpenAI 兼容 `POST {baseUrl}/images/edits`，multipart `model/prompt/n=1/size=1024x1024/image`，Bearer；解析 `data[].b64_json` 或 `data[].url`；401/403/404/429/5xx/非 JSON/空 data 都翻人话并区分能否重试 |
| 图像后处理 | `src/main/ai-sprite-image.ts`：2×2 切 4 格；已有 alpha 直通；纯色底 flood-fill 抠图；统一裁剪/缩放/底边居中；拼 4×5 透明 PNG；输出前用现有 `importSpriteSheet` 校验 |
| 主进程状态机 | `src/main/ai-sprite.ts`：3 步页内流程、5 批顺序、自动重试 ≤1/批、自动 12 次上限、硬错误提前停止、手动单批重试、取消/关控制中心清理、最近一份成功跨重启、保存目录记忆、导出/导入、隐私清理接口 |
| 设置与桥接 | `Settings.aiImageBaseUrl/aiImageModel`（非密钥）；preload `aiSprite*` + `onAiSpriteState` 推送；`registerSettingsApi` 注册 |
| UI | `settings.ts`「我的形象」页新增 **AI 生成雪碧图** 卡片：三栏 Base URL/模型/Key、同意勾选、步骤条、预览（棋盘格）、进度条/已调用次数/取消、失败重试「会再调用 1 次」、成功预览 +「导出 PNG…」「导入并应用」「再做一个」；`settings.css` 新样式；不新增顶部 tab、不弹独立向导 |
| 隐私 | `PrivacyReport` 增 `hasImageKey/imageProviderHost/hasAiSpriteResult`；`PrivacyItemId` 增 `image-key`、`ai-sprites`；隐私页新增两项清单/清除、AI 出网卡片、出网判断与承诺文案修订；`clearPrivacyData` 处理单清与 all |
| 导入 | `importFromPath` 可覆盖显示名；AI 成功雪碧图走现有 L3 导入器，默认台词 `DEFAULT_IMPORTED_LINES`，显示名 `AI 角色 MM-DD HHmmss`，设为当前角色 |
| T4 | `shot-capture.ts` 多抓「我的形象」下半部分 AI 卡片的浅色/深色两张图 |

### 2. 调用与状态（实现事实）

- 成功路径：照片重绘 1 次 + 5 批 = **6 次**；透明立绘 5 批。每次请求返回一张 1024×1024 的 2×2 四格帧图（prompt 明确要求同角色/同一比例/纯白底/无边框分隔线）；每批自动重试最多 1 次；单次自动运行硬上限 12（照片最多 2 + 5×2）。
- 每批单独显示进度；失败批会保留在 `failedBatches`，其他批继续尝试；手动重试一次只打一个请求（明确 +1 次），成功批不重跑；401/404 等硬错误只打 1 次就停并把剩余批列出。
- 状态：`idle → source-ready → (照片) redrawing → character-ready → character-confirmed → generating → ready`；`failed` 可按失败批重试 / 重绘失败重试 / 新的一轮重新生成。
- 取消或关闭/隐藏控制中心：`resetAiSpriteTask` 中止 AbortController、删 `ai-sprites/tmp`（含 `source.png` 原图），`lastResult` 与 `current/` 不动；应用退出 `disposeAiSprite` 清理。
- `clearAiSpriteData()`（隐私页）清整个 `ai-sprites` 并重置状态。

### 3. 隐私 / 数据口径

- 默认 0 网络：只保存配置/Key 时没有发出请求（E2E 断言 serverCalls=0）。只有用户勾选同意且 `aiSpriteRedraw(true)` / `aiSpriteGenerate(true)` 才发；`consent=false` 在 main 拒绝。
- 原图只在 `userData/ai-sprites/tmp/` 临时存；成功、取消、失败后放弃、隐藏控制中心都会删；成功只留最近一份到 `current/{character.png,sprite.png,meta.json}`；`meta.json` 带时间/模型/来源/上次导出目录，不含 Key / 原图。
- 聊天 Key 与图像 Key 互不影响：E2E 中清 `image-key` 后 `hasKey=false`、`hasImageKey=false`，上次成功结果仍在；清 `ai-sprites` 只删生成结果。
- 隐私页 `networkStatus(hasChatKey, {hasKey, host})`：只有图像 Key →「仅在你主动生成时」+ 点名主机；两者都有 → 分别说明；都没有 →「完全离线」。
- 原图/Key 不进 main.log；日志只写「图像 API Key 已加密保存 / 已清除 / 雪碧图已通过校验」。

## 验证（本地、可复现）

### 自动化单测 / 类型 / 构建

| 项 | 结果 |
|---|---|
| `pnpm typecheck` | ✅ |
| `pnpm test` | ✅ **22 files / 206 passed**（原 19/185 + `ai-sprite.test.ts` 7 + `ai-sprite-pixels.test.ts` 7 + provider 本地 HTTP 5 + privacy 2） |
| `pnpm build` | ✅ |
| `node scripts/issues.mjs` | 33 条 / 待修 0（未改问题池） |

### E2E（Electron dev bundle + 本地 fake OpenAI-compatible server，**50 / 50**）

- 证据：`docs/testing/audits/2026-12-18-ai-sprite/ai-sprite-e2e.json` / `ai-sprite-e2e-summary.json`；脚本与 fixture 生成器也归档在同目录。
- 真实厂商调用：**未测**（没有真实图像 Key；未发出任何非 127.0.0.1 请求，未产生费用）。
- 覆盖到的 PASS（摘要）：
  - 初始无 Key/空闲/无结果、0 次 provider 调用；UI「我的形象」确实有卡片与 Base URL/模型/Key 输入；
  - 保存配置：`aiImageBaseUrl/aiImageModel` 写入 settings，`image-key.bin` 单独加密文件存在、settings.json 不含明文 Key、0 次网络；UI 显示已保存
  - 透明立绘：`consent=false` 拒绝且 0 次；真实勾选 × UI 点击生成 → 5 次调用 → `ready`，`usedCalls=5`，results 1024×1280；PNG 实测 **20 格非空、四角 alpha=0、RGBA**；临时目录已清；成功文件齐全
  - 每请求 multipart / `model=mock-image-1` / `Authorization: Bearer` / `image` 文件字段均正确
  - 导出：传入用户自定义目录+文件名（含空格中文）→ 正常落盘、自动补 `.png`；`meta.exportDir` 记忆
  - UI 点击「导入并应用」：新 L3 角色 active、名字以 `AI 角色` 开头、pet 目录 sprite 与导出/生成文件字节一致；UI 成功提示
  - 重做后上一份结果保留；照片：`photo` 接受 → UI 点重绘 → 只调用 1 次 → `character-ready`（临时 `character.png` 有透明、等待确认、**确认前无动画调用**）→ UI 确认 → UI 生成 → 总 6 次、`usedCalls=6`；成功清 tmp；current 保留参考立绘
  - 失败注入：`click` 两次 500（首次+自动重试 1）→ 其他 4 批成功、`failedBatches=["click"]`、done=4、used=6、错误是「HTTP 500 … synthetic click failure」；UI 按钮文案「重试「点击 · 4 帧」· 会再调用 1 次」→ 仅 click 再 1 次 → ready、used=7
  - 瞬态失败：click 第 1 次 500 → 自动重试成功 → 全流程 6 次 ready
  - 空白片质检：click 白图 → 1 次自动重试仍失败 → 不 ready；不覆盖上次成功 result
  - 401 鉴权错：只发 1 次（不是 5 次），failedBatches 5 项，`usedCalls=1`，错误含 401
  - 取消：照片重绘 200ms 后 UI 点取消 → 回 idle、tmp（含 source 原图）删、上次成功保留、无后续调用超过 1
  - 关闭控制中心（`window.close()` 触发 hide）：取消任务、tmp 删除、上次成功保留；`window.pet.openSettings()` 重开后页面正常
  - 隐私页 report：`hasImageKey=true`、`imageProviderHost=127.0.0.1:9280`、`hasAiSpriteResult=true`，`image-key`/`ai-sprites` 两项 exists/bytes>0；chat `hasKey=false`
  - 正常退出重启（`quickPanel.quit → app.quit`）：上次成功结果摘要/预览仍可读、`hasKey` 仍真且 **`aiSpriteKeyHint()` 能解密**；重启后导出成功
  - 清 `image-key`：只删图像 Key（report hasImageKey=false、status hasKey=false），上次结果仍在；清 `ai-sprites`：文件删除、status result=null、report hasAiSpriteResult=false
- 视觉人工审：查看了 source ready、雪碧图 ready、角色确认、失败重试、重启后截图；发现并修掉一个真实的视觉 bug（见下）。

![mock 生成的 4×5 雪碧图（几何 fixture，不是真实厂商画质）](img/2026-12-18-ai-sprite-mock-sheet.png)

*上图为本地 mock 生成的 4×5 透明雪碧图（几何 fixture）——只证明规格、对齐、透明与拼图，不代表真实模型的画风/动作质量。*

### 发现并修正的问题（工作过程中）

1. **`ready` 分支缺失**：第一版 E2E 已生成成功，但 UI 在 `stage=ready` 落到 failed 风格分支，没有导出按钮/预览；补上 `if (t.stage === "ready")` 后 E2E 通过并重跑。E2E 是从早期 15 项失败逐步补齐到 50 项的，不是一次跑过。
2. **透明像素 RGB 残留导致白方块**：第一版拼图预览里每个角色后面有白色矩形。原因：背景 flood-fill 只把 alpha 置 0，留下 `(255,255,255,0)`；nativeImage 缩放按预乘 alpha 处理后变成不透明白块。修复：`removeConnectedBackground` 把移除像素 BGRA 全清 0；`ensureTransparent` 对所有 alpha=0 像素 RGB 清零。重跑 E2E 后导出 PNG cell0 检查：opaque white=0、透明像素 40833、20 格 nonEmpty。原来「四角 alpha=0」检查太弱，已在人工视觉检查+像素统计中补上。
3. **自动重试错误面过大**：初版 `runBatches` 对 401 还会继续撞后续批；已改为不可重试错误只发 1 次即停，并列出剩余批供手动重试（E2E 有断言）。

### T4 视觉基线

- 重新生成 `docs/testing/shots/`（原 21 张 → 23 张）：新增 `settings-ai-sprite-light.png` / `settings-ai-sprite-dark.png`；其他受影响截图同步重截，旧图未删除。
- `visual-checklist.md` 增加 AI 卡片检查项。

## 限制（不夸大）

- **真实厂商完全未测**：无真实图像 Key。本地 fake server 只验证协议/解析/状态机/像素处理/UI，不验证真实模型的画风一致性、姿态质量、文字/水印、2×2 四格排版遵循率、响应延迟。用户需用自己的 Key 先跑一张真实图人工确认。
- **兼容边界**：只支持使用 `/images/edits`、multipart、返回 `data[].b64_json` / `data[].url` 的 OpenAI 兼容厂商；不调用 `/images/generations`，不实现厂商私有协议。有的厂商即使「OpenAI 兼容」也可能不支持 `size` / `image` 字段或返回不同字段，会在错误 UI 明说 HTTP/返回内容。
- **自动抠图有限**：只对「边缘连通且颜色均匀」的纯色/白底有效（fp 容差 40）；复杂背景、渐变、阴影、毛边、纹理可能残留或误删；此时质检失败/重试，需要模型直接返回透明或人工修图。无法保证 2×2 帧质量。
- **主体审核不是自动的**：只有「必须勾选授权声明」+「单张单主体」提示 + 用户确认角色立绘；不做人脸识别、名人/未成年人检测、自动多主体识别。内容政策风险由用户声明 + 厂商模型策略共担。
- **P2-8 之外的验收口径**：E2E 的导出走的是 preload 的可选测试参数跳过 OS 保存对话框（真实 UI 的 `导出 PNG…` 按钮走 `dialog.showSaveDialog`，默认名/记忆目录由代码和 E2E 的 `meta.exportDir` 验证，但**未用真实点击系统保存框**自动化点击「保存」）；真实桌宠显示新导入角色、动作播放仅通过 activePetId + 导入器校验/截图，没做长时间真人观感。
- **DPAPI 时机**：正常退出后重启解密通过；测试中发现强制 `taskkill`（非正常退出）可能令当次 `safeStorage` 加密的 Key 解不开——与现有聊天 Key 同机制，不是本次新增；用户正常关窗/托盘退出不受影响。
- **`autoCalls` 预算范围**：手动重试明确绕开自动预算（每次 +1 次、按钮提示），无法阻止用户一直点；这是已确认的产品决定，不是失控自动重试。全耗尽后「重新生成」会开新的一轮自动预算。
- 不把本地 mock 几何图形截图当作「电影级画风验收」；画风/叙事需真实模型 + 人工复核。
