# 2026-12-18 · AI 雪碧图增补：豆包 / 火山方舟 Seedream 接口

- 处理人：林予炫
- 来源：用户「加一个能让豆包 api 使用的接口，待会用豆包 api 做测试」
- 前置：[`2026-12-18-ai-sprite-workflow.md`](2026-12-18-ai-sprite-workflow.md)（PR #133，AI 雪碧图工作流 v1）

## 为什么不能只改 Base URL

豆包（火山方舟）的图片生成 API **不是** OpenAI 的 `/images/edits` multipart：

- 端点：`POST https://ark.cn-beijing.volces.com/api/v3/images/generations`
- 请求：`application/json`；参考图是 `image: "data:image/png;base64,…"`；`Authorization: Bearer <ARK_API_KEY>`
- 图生图 / 图像编辑也走 `/images/generations`（不是 `/images/edits`）

所以新增了独立的协议适配 + UI 的接口类型选择，而不是只把旧 OpenAI 请求改 URL。

## 改动

### 1. 共享契约（`src/shared/ai-sprite.ts`）

- 新增 `AiImageProvider = "openai" | "doubao"`、`normalizeAiImageProvider()`。
- 新增默认值（只是 UI 占位/切接口时自动填，可被用户覆盖）：
  - `DEFAULT_OPENAI_BASE_URL = https://api.openai.com/v1`，`DEFAULT_OPENAI_MODEL = gpt-image-2.5-sunburst`
  - `DEFAULT_DOUBAO_BASE_URL = https://ark.cn-beijing.volces.com/api/v3`，`DEFAULT_DOUBAO_MODEL = doubao-seedream-5-0-pro-260628`
  - 旧的占位 `gpt-image-1` 已替换为文档里当前可用的示例型号（不是强制的模型）。
- `normalizeAiBaseUrl()` 现在也接受用户粘贴完整 `/images/generations` 地址；新增 `aiDoubaoImageUrl()`。
- 注意：默认模型只是当前官方文档示例，**方舟用户需填自己账号已开通的 Model ID 或接入点 ID（ep-...）**。

### 2. Provider（`src/main/ai-sprite-provider.ts`）

- 拆出共用部分：Abort/timeout、HTTP 错误 JSON 解析、`data[].b64_json / url` 下载。
- 保留 `requestImageEdits()`（OpenAI 兼容 multipart `/images/edits`）。
- 新增 `requestDoubaoGeneration()`：

```json
{
  "model": "doubao-seedream-5-0-pro-260628",
  "prompt": "...",
  "image": "data:image/png;base64,...",
  "size": "2048x2048",
  "response_format": "b64_json",
  "watermark": false
}
```

  - 不发送 OpenAI 专用 `n`；不发送 `background` / `output_format`（不同 Seedream 子型号支持不一致，避免被未知参数拒绝）。白底仍由 prompt 要求纯白 + 本地 flood-fill 抠透明。
  - `size:"2048x2048"` 采用各 Seedream 4.0 / 4.5 / 5.0 lite·pro·flash / 5.5 文档允许范围内的正方形规格；返回 2048 图由后处理缩到 256 格。
  - `watermark:false` 避免右下角「AI 生成」水印混进雪碧图。
  - 返回的 `data[].b64_json` / `url` 与 OpenAI 路径共用解析器；401/403/404 不重试、429/5xx 可重试。
- 新增 `requestAiImage({provider, ...})` 路由；`runRedraw` / `callBatchAuto` / `runManualRetry` 三处调用改用路由，其他状态机、预算、重试、质检、隐私完全复用。

### 3. 设置 / UI

- `Settings` 新增 `aiImageProvider`（默认 `openai`；旧 settings 读取回退 openai；恢复默认/全部清除时重置）。
- `providerFromSettings()`：豆包且 Base URL 留空时用 Ark 默认地址；OpenAI 兼容仍要求填 Base URL。
- 「我的形象 → AI 生成雪碧图」新增「接口类型」下拉：
  - `OpenAI 兼容 Images API（/images/edits）`
  - `豆包 · 火山方舟 Seedream（/images/generations）`
- 切换接口时：把空的/上个接口默认值的 Base URL 与模型替换为新接口默认值（用户自定义值保留），并更新右侧协议说明；**切换/保存不会发任何网络请求**。
- 「保存图像 API 配置」时会把接口类型、Base URL、模型写入 settings；Key 仍独立 `image-key.bin` DPAPI。默认场景也可以直接手填自己的自定义 Base URL（如代理/网关）。
- 视觉基线已重截：`settings-ai-sprite-light.png` / `-dark.png` 现在含接口类型下拉和说明；23 张。

## 验证

- `pnpm typecheck` ✅
- `pnpm test` ✅ **23 files / 214 passed**（新增：`ai-sprite-doubao.test.ts` 6 条 + 规格 2 条；原 206 → 214）
  - 豆包单测本地 HTTP 验证：URL 为 `/api/v3/images/generations`；`content-type: application/json`；Bearer；JSON 的 model/prompt/image data URL/size/response_format/watermark；不发送 `n`；b64_json 与 url 两种响应都能取图；401 不重试、500 可重试；无 Key/空模型/非法 URL 被拒；`requestAiImage` 按 provider 正确分流到 JSON generations 或 multipart edits。
- `pnpm build` ✅
- **豆包协议 E2E**（`ai-sprite-doubao-e2e.mjs`，本地 fake 火山方舟，**18 / 18**；真实豆包未调用）：
  - 页面初始 provider=openai，下拉有 openai/doubao 两项；
  - 选 doubao → Base URL 自动填 `https://ark.cn-beijing.volces.com/api/v3`、模型自动填 `doubao-seedream-5-0-pro-260628`、提示文案说明 `/images/generations`；此时 serverCalls=0；
  - 为不把 fake Key 发到真实域名，测试把 Base URL 改成自定义的 `http://127.0.0.1:9281/api/v3`（指向本地 fake）后保存；设置写入 provider=doubao / 本地 base / 模型，key 加密保存，serverCalls 仍 0；
  - 透明立绘生成：5 次请求全部是 `POST /api/v3/images/generations`、JSON、Bearer、`image` 为 `data:image/png;base64,` 且解码后是 PNG、`size=2048x2048`、`response_format=b64_json`、`watermark=false`、无 `n`；ready / 1024×1280 / 20 格非空 / 透明四角 / 0 opaque white → 导出到 `豆包测试雪碧图.png` 成功；
  - 照片：1 次重绘 → character-ready（等确认）→ 确认 → 5 批 = 总 6 次，`usedCalls=6`、sourceKind=photo、tmp 清理；全部请求同 JSON 协议；
  - 401：只发 1 次，failedBatches 5 项，`usedCalls=1`，错误含 401；
  - 截图：`docs/testing/audits/2026-12-18-ai-sprite-doubao/`（01 配置 / 02 立绘 ready / 03 照片 ready / 04 401）。
- **原 OpenAI 兼容 E2E 回归**（`ai-sprite-e2e.mjs`）：**50 / 50**，加入接口选择/豆包路由后旧路径不退化。
- 视觉：人工看 `01-doubao-config.png`（选择器宽度已从 300→360px，下拉文案不再截断）与 T4 深浅截图。

## 测试过程中的一次误发（如实记录）

第一版豆包 E2E 在验证「自动填 Base URL」后**没有把 Base URL 改成本地 fake 地址**就点击了生成：使用了默认 `ark.cn-beijing.volces.com` + 假 Key 发出请求，因此没有进入本地 fake server，测试在等待 ready 时超时。该次没有真实有效 Key，没有生成图片/没有费用；随后脚本改成用自定义 Base URL 指向本地 fake 并删除 profile 重跑，以上 18/18 只来自重跑。真实豆包调用仍未验证。

## 限制 / 待用户实测

- **没有真实豆包 API Key，真实豆包调用未测**：请求字段按官方 2026-12 文档设计，但未收到真实响应，不保证每种 Seedream 型号/账号接入点都接受 `size:2048x2048` / `response_format:b64_json` / `watermark:false` 的组合；若报 400，界面会显示服务端短消息，可按方舟控制台当前模型调整模型/参数。
- 默认 `doubao-seedream-5-0-pro-260628` 与 `gpt-image-2.5-sunburst` 只是示例型号，不是内置免费模型；用户需要填自己账号可用的模型 ID/接入点 ID。
- 未使用方舟 SDK / 临时 AK/SK 签名方式——只支持文档里的 `Bearer ARK_API_KEY` 方式；不接火山引擎旧版 AK/SK 或方舟私有参数。
- 为最大兼容不发送 `background` / `output_format`，仍依赖 prompt 要求纯白背景 + 本地抠图；若真实豆包默认返回 JPEG 或白底带噪点，可能需要另加参数/适配，本次未验证。
- 默认真实方舟地址为国内 cn-beijing；海外 BytePlus 或其它区域的 Base URL 可自行修改（协议同形，未实测）。
- 其余基础限制沿用前一篇日志（真实模型画风/2×2 一致率未测、自动抠图仅均匀背景、主体/版权声明靠用户、safeStorage 正常退出等）。

## 证据

- `docs/testing/audits/2026-12-18-ai-sprite-doubao/`（`doubao-e2e.json`、`doubao-e2e-summary.json`、console、4 张截图、electron.log）
- `docs/testing/shots/settings-ai-sprite-light.png` / `-dark.png`（最新含接口类型）
- 更新规范：`docs/specs/ai-sprite-workflow.md` 第 2 节 / 第 6 节；D-011 增补；`docs/STATUS.md` 九点十四增补行；README 可选工作流说明。
