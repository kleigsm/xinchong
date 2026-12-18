# AI 雪碧图工作流 · 规格（2026-12-18 · 已确认 / 已实现）

> 来源：用户「接入自己的 API Key → 上传立绘 → 一键导出雪碧图」需求，经 24 个问题逐条确认。
> 实现：`src/shared/ai-sprite.ts`、`src/main/ai-sprite*.ts`、`src/main/image-key.ts`、设置窗「我的形象 → AI 生成雪碧图」。
> 未测项如实写在文末；不要把本地 mock 通过说成真实厂商验收。

## 1. 目标与边界

- 入口：**我的形象 → 自定义角色区 → AI 生成雪碧图**，页内 3 步，不新增顶部 tab / 独立窗口。
- 输出：**4 列 × 5 行，每格 256×256，共 20 帧，1024×1280 透明 PNG**。
  布局沿现有 5 行规格：待机 0–7 / 点击 8–11 / 拖拽 12–15 / 睡觉 16–19。
- 输入：
  - **透明底立绘**（PNG，沿用 L2 单图规格：0.7–1.4 长宽比、128–1024px、有透明区域）：直接作参考图，跳过重绘。
  - **照片**（PNG/JPG/WebP，≤20MB，短边 ≥256px）：AI 自动抠图并重绘为 **Q 版手绘贴纸风、透明底、全身**角色；**必须用户确认后才进入动画**。
  - 照片仅接受**单张、单主体**（一人或一只宠物）；多人/多宠/主体不清请先裁剪。首版不做人脸识别，靠用户勾选授权声明 + 生成后人工确认把关。
- 首版不开放：风格选择 / 自由提示词 / 多角色同图 / 视频输入 / 自建服务器 / 除 OpenAI 兼容与豆包外的其它私有协议。

## 2. 图像服务 Key 与隐私（opt-in）

- 新增**独立的图像 API Key**：`image-key.bin`，Electron `safeStorage`（Windows DPAPI）本机加密，与聊天 `chat-key.bin` 分开；不进 `settings.json`、日志、诊断包。
- 设置项只存接口类型 `aiImageProvider`（`openai` / `doubao`）+ `aiImageBaseUrl` + `aiImageModel`，不预置 Key；Key 由用户填写。UI 用「接口类型」下拉切换，切换时只对空值/上一个类型的默认值自动填入新默认（用户自定义值保留）。
- 支持两种协议，由用户选择：
  - **OpenAI 兼容 Images API**（`openai`）：`POST {baseUrl}/images/edits`，multipart `model` / `prompt` / `n=1` / `size=1024x1024` / `image`，Bearer 鉴权；响应支持 `data[].b64_json` 或 `data[].url`。默认示例 Base URL `https://api.openai.com/v1`、模型占位 `gpt-image-2.5-sunburst`（可改）。
  - **豆包 · 火山方舟 Seedream**（`doubao`）：`POST {baseUrl}/images/generations`，**JSON**（不是 multipart）：`model` / `prompt` / `image: "data:image/png;base64,…"` / `size:"2048x2048"` / `response_format:"b64_json"` / `watermark:false`，Bearer 鉴权；响应同样解析 `data[].b64_json` 或 `data[].url`。默认 Base URL `https://ark.cn-beijing.volces.com/api/v3`，模型占位 `doubao-seedream-5-0-pro-260628`（填方舟控制台的 Model ID 或接入点 ID，可改）。
  - 豆包图生图/图像编辑也走 `/images/generations`，不调用 OpenAI 的 `/images/edits`；不发送 OpenAI 专用的 `n`，也不发送 `background` / `output_format`（不同 Seedream 子型号支持不一致）。白底仍由 prompt + 本地 flood-fill 抠透明处理。
  - 其它非上述两类的私有协议明确报错；不再笼统承诺「任意厂商」。
- 默认完全不出网。只有用户点击「开始重绘 / 生成」且请求带 `consent=true` 才发请求；界面有强制勾选「我知道：点击重绘/生成会把当前照片或立绘发送给上面填写的图像服务商」。`generate(false)` / `redraw(false)` 主进程直接拒绝。
- 隐私页：新增「图像 API Key」「AI 生成的角色图」两项清单与单独清除；`networkStatus` 同时考虑聊天 Key 与图像 Key（仅主动时出网，点名图像主机）；新增「使用 AI 雪碧图时会发送什么」卡片。
- 上传原图/立绘只在 `userData/ai-sprites/tmp/` 存任务期间；成功、取消、失败后放弃、关闭/隐藏控制中心、应用退出都会清除（包含原图）。**原始照片不长期落盘**。
- 成功结果只保留**最近一份**到 `userData/ai-sprites/current/`：`character.png`（透明参考立绘）+ `sprite.png` + `meta.json`（时间/模型/来源/上次导出目录）；下一次成功才覆盖；失败不覆盖；不做历史列表；`清除全部` 一并删除。
- 隐私页修订口径：除用户在 AI 雪碧图里主动同意的出网外，本地优先；D-006 的「不做 AI 生成」被 D-011 限定性修订（仍不做静默上传、不做自动从照片生成、不默认开启）。

## 3. 调用与状态流

### 3.1 调用上限

| 步骤 | 批 | 成功路径调用数 | 说明 |
|---|---|---|---|
| 照片 → Q 版角色立绘 | `redraw` | 1（仅照片） | 自动重试最多 1 次 → 照片流程最多 2 次 |
| 待机前 4 帧 | `idleA` | 1 | 每批一张**正方形 2×2 四格帧图**（OpenAI 请求 1024×1024；豆包请求 2048×2048），程序切 4 格并缩到 256 |
| 待机后 4 帧 | `idleB` | 1 | 同上 |
| 点击 4 帧 | `click` | 1 | 同上 |
| 拖拽 4 帧 | `drag` | 1 | 同上 |
| 睡觉 4 帧 | `sleep` | 1 | 同上 |

- 照片流程成功 = **6 次调用**（1 重绘 + 5 批）；透明立绘 = **5 批**。开始前界面提示预计次数与费用由用户图像账号承担。
- 每批最多**自动重试 1 次**；一次自动运行硬上限 **12 次**（`AI_SPRITE_AUTO_MAX_CALLS`，照片重绘最多 2 + 5×2）。开始前提醒，不静默重试。
- 401/403/404、协议错误等不可重试错误：立即停止后续批，失败列表记下剩余批，提示用户修配置后手动重试；不会连撞 5 次。
- 批次失败：继续跑其余批（在预算内），结束后 `stage=failed`，`failedBatches` 列出失败批；**手动重试每批一次明确调用，按钮写明「会再调用 1 次」**，不计入自动预算但 `usedCalls` 累加；成功批永不重跑。
- 取消 / 关闭隐藏控制中心：中止请求、清空 tmp（含原图）；不显示半成品；上次成功结果保留。

### 3.2 状态机

`idle → source-ready → (照片) redrawing → character-ready → character-confirmed → generating → ready`

- `source-ready`：透明立绘可直接 `generate`；照片必须 `redraw`。
- `character-ready`：只显示预览、确认 / 换一张（重绘 1 次）/ 取消；**确认前不会调用任何动画批**。
- `character-confirmed`：解锁 `generate`。
- `generating` / `redrawing`：显示进度条（done/total 批）、已调用次数、取消。
- `failed`：显示错误、失败批列表与重试按钮；重绘失败可重试；批失败可只重试失败批；全消耗完可重新生成。
- `ready`：显示最近成功结果预览、导出 PNG、导入并应用、再做一个。

### 3.3 生成 prompt 要点

- 角色重绘：单主体照片 → Q 版贴纸风、全身、保留关键发型/配色/配饰；**纯白 #FFFFFF 背景**，无场景/文字/边框/投影/水印。
- 每批动画：同一角色锁；要求返回一张 1024×1024 的 **2×2 四格连续帧**（左到右、上到下）；每格全身同比例居中、纯白底、无分隔线/文字/箭头/额外角色/投影/水印。五批分别对应待机前段/后段/点击反应/被拎起/入睡。
- 选择 2×2 单图而不是要求 `n=4`：兼容面更广（只依赖最基础的 OpenAI Images edits 响应），程序切格更可控。

### 3.4 图像后处理（`src/main/ai-sprite-image.ts` + `src/shared/ai-sprite-pixels.ts`）

1. 每批返回一张正方形 2×2 图 → 4 个象限。
2. 若已有 alpha → 直接清洗透明像素 RGB；若为实心纯色底 → 从四边 flood-fill 连续背景抠透明（容差 40，边缘须 65% 接近平均色），内部被轮廓包围的白色不会被误删；背景不统一/没有透明区域 → 该批失败可重试。
3. 每格裁 alpha 包围盒；20 帧统一一个缩放系数，等比缩进 256 格（边距 6px，底边对齐、水平居中），避免逐帧大小乱跳。
4. 拼成 1024×1280 透明 PNG → **现有 `importSpriteSheet`（5 行）完整校验**（透明背景/列整除/行数/必需动作首帧非空/格子透明度）+ 20 格均非空；校验失败禁止导出/导入。
5. 提示：自动抠图只处理**均匀连通背景**；复杂背景/高细节毛边可能需要真实模型直接返回透明，或手动修图。不能保证任何模型/厂商都能出可用结果。

## 4. 输出、导入、命名

- `导出 PNG…`：系统保存对话框，**目录与文件名都由用户自定义**；默认 `xinchong-sprite-YYYYMMDD-HHmm.png`，记住上次导出目录（在 `ai-sprites/current/meta.json` 的 `exportDir`）；选中的路径没有 `.png` 自动补。
- `导入并应用`：沿用 `importFromPath(..., "l3")` 与 `DEFAULT_IMPORTED_LINES`；显示名 `AI 角色 MM-DD HHmmss`，设为当前角色。5 行能力 = 待机/点击/拖拽/睡觉；语音音效用当前音色/合成音效，不新增台词/性格选择。导入后可在「我的形象」改名/删除。
- 失败或未成功结果不得覆盖 `current/` 或上次成功结果。

## 5. 验收（实际结果见日志）

1. 照片 → 透明角色立绘（用户确认）→ 20 帧 → 预览 → 导出 → 导入并应用，全链路；
2. 透明立绘直接 20 帧；
3. 强制授权：`consent=false` 拒绝且 0 次网络；原图任务结束/取消/关窗删除；
4. 自动重试 ≤1/批、自动上限 12、手动只重试失败批且明确提示 +1 次、取消/关窗清理、校验失败阻断、导出路径自定义、重开保留最近成功结果；
5. 自动化全过；PNG 通过现有导入器并被真实播放器使用（导入后 `activePetId` 指向新 L3 角色）；**观感需人工看真实厂商结果**；
6. 自动化使用本地 fake 服务（分别模拟 OpenAI Images edits 与火山方舟 `/images/generations`）；仓库没有真实图像 Key，**真实厂商调用未测**，需用户本机 Key 烟测。

## 6. 已知限制（实现日志会再写）

- 没有真实厂商 Key；所有成功图来自本地生成的几何图形 fixture，只能证明流程/规格/校验，不能证明模型画质、角色一致性和 2×2 prompt 遵循率。
- OpenAI 兼容只覆盖使用 `/images/edits`、multipart 返回 `b64_json`/`url` 的服务；豆包只覆盖火山方舟 OpenAI-style JSON `/images/generations` 的 Seedream 系列（请求字段见上）；不实现其它私有协议。
- 豆包适配按官方文档的 2026-12 版参数设计（`size:"2048x2048"` 在 4.0/4.5/5.0/5.5 允许范围内；`response_format:"b64_json"`；`watermark:false`），**尚未用真实方舟 Key 实测**；不同 Seedream 型号可能返回 url/尺寸差异，界面会明确报错可重试。默认占位只是一个示例型号，实际请填账号已开通的 Model ID 或接入点 ID。
- 自动抠图为纯色均匀背景 flood-fill，复杂背景/阴影/半透明边缘不保证完美。
- 单主体/公众人物仅靠用户声明与预览确认，不做人脸识别或自动内容审核。
- Electron `safeStorage` 密钥在**正常退出**后重新可解密；强制 `taskkill` 可能令当次加密的 Key 无法解密（现有聊天 Key 同样机制）——不是本功能新增。
