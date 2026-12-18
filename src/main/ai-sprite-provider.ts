import {
  aiDoubaoImageUrl,
  aiImageEditUrl,
  aiSpriteHttpError,
  validateAiProviderFields,
  type AiImageProvider,
} from "../shared/ai-sprite";

/**
 * AI 雪碧图的图像服务客户端。
 *
 * 两套协议：
 * 1. OpenAI 兼容 Images API（默认）：`POST {baseUrl}/images/edits`，multipart 传参考图；
 * 2. 豆包 / 火山方舟 Seedream：`POST {baseUrl}/images/generations`，JSON 传 base64 参考图。
 *
 * 两边都返回 `data[].b64_json` 或 `data[].url`；不绑模型默认值，未知/错误协议明确报错。
 */

export interface ImageEditRequest {
  baseUrl: string;
  model: string;
  apiKey: string;
  prompt: string;
  image: Buffer;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** 单测替换；默认 globalThis.fetch */
  fetchImpl?: typeof fetch;
}

export type ImageEditOutcome =
  | { ok: true; images: Buffer[] }
  | { ok: false; error: string; retryable: boolean; cancelled?: boolean; status?: number };

const DEFAULT_TIMEOUT_MS = 120_000;

function shortErrorBody(text: string): string {
  try {
    const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string; detail?: string };
    if (typeof json.error === "string") return json.error;
    if (json.error && typeof json.error.message === "string") return json.error.message;
    if (typeof json.message === "string") return json.message;
    if (typeof json.detail === "string") return json.detail;
  } catch {
    // 不是 JSON：截一段纯文本
  }
  return text.replace(/\s+/g, " ").slice(0, 200);
}

async function bytesFromUrl(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<Buffer | null> {
  try {
    const response = await fetchImpl(url, { signal });
    if (!response.ok) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch {
    return null;
  }
}

function boundedSignal(request: ImageEditRequest): { signal: AbortSignal | undefined; timeoutSignal: AbortSignal | undefined } {
  let timeoutSignal: AbortSignal | undefined;
  try {
    timeoutSignal = AbortSignal.timeout(request.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  } catch {
    timeoutSignal = undefined;
  }
  let signal: AbortSignal | undefined;
  if (request.signal && timeoutSignal) {
    try {
      signal = AbortSignal.any([request.signal, timeoutSignal]);
    } catch {
      signal = request.signal;
    }
  } else {
    signal = request.signal ?? timeoutSignal;
  }
  return { signal, timeoutSignal };
}

function fetchFailureOutcome(
  error: unknown,
  request: ImageEditRequest,
  timeoutSignal: AbortSignal | undefined,
): ImageEditOutcome {
  if (request.signal?.aborted) {
    return { ok: false, error: "已取消", retryable: false, cancelled: true };
  }
  if (timeoutSignal?.aborted) {
    return { ok: false, error: "图像服务响应超时（120 秒），请稍后再试", retryable: true };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, error: `连不上图像服务：${message.slice(0, 160)}`, retryable: true };
}

async function readJsonOrHttpError(
  response: Response,
  providerHint: string,
): Promise<
  | { ok: true; text: string }
  | { ok: false; error: string; retryable: boolean; cancelled?: boolean; status?: number }
> {
  const text = await response.text().catch(() => "");
  if (!response.ok) {
    return {
      ok: false,
      error: aiSpriteHttpError(response.status, shortErrorBody(text)),
      retryable: response.status === 429 || response.status >= 500,
      status: response.status,
    };
  }
  try {
    JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: `图像服务返回的不是 JSON 数据，请检查 Base URL 与接口类型（${providerHint}）`,
      retryable: false,
    };
  }
  return { ok: true, text };
}

async function extractImages(text: string, fetchImpl: typeof fetch, signal: AbortSignal | undefined): Promise<ImageEditOutcome> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "图像服务返回的数据无法解析", retryable: false };
  }
  const data = (parsed as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length === 0) {
    return { ok: false, error: "图像服务没有返回图片（响应里没有 data）", retryable: true };
  }
  const images: Buffer[] = [];
  for (const entry of data) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as { b64_json?: unknown; url?: unknown };
    if (typeof item.b64_json === "string" && item.b64_json.length > 0) {
      try {
        images.push(Buffer.from(item.b64_json, "base64"));
        continue;
      } catch {
        // fall through to url
      }
    }
    if (typeof item.url === "string" && item.url.length > 0) {
      const bytes = await bytesFromUrl(item.url, fetchImpl, signal);
      if (bytes && bytes.length > 0) images.push(bytes);
    }
  }
  if (images.length === 0) {
    return { ok: false, error: "图像服务返回的 data 里没有可下载的 b64_json 或 url 图片", retryable: true };
  }
  return { ok: true, images };
}

/** OpenAI 兼容：POST {baseUrl}/images/edits（multipart） */
export async function requestImageEdits(request: ImageEditRequest): Promise<ImageEditOutcome> {
  const configError = validateAiProviderFields(request);
  if (configError) return { ok: false, error: configError, retryable: false };
  if (!request.apiKey.trim()) return { ok: false, error: "还没有配置图像 API Key", retryable: false };

  const fetchImpl = request.fetchImpl ?? fetch;
  const form = new FormData();
  form.append("model", request.model.trim());
  form.append("prompt", request.prompt);
  form.append("n", "1");
  form.append("size", "1024x1024");
  form.append("image", new Blob([new Uint8Array(request.image)], { type: "image/png" }), "reference.png");
  const { signal, timeoutSignal } = boundedSignal(request);

  let response: Response;
  try {
    response = await fetchImpl(aiImageEditUrl(request.baseUrl), {
      method: "POST",
      headers: { Authorization: `Bearer ${request.apiKey.trim()}`, Accept: "application/json" },
      body: form,
      signal,
    });
  } catch (error) {
    return fetchFailureOutcome(error, request, timeoutSignal);
  }
  const json = await readJsonOrHttpError(response, "OpenAI 兼容 Images API");
  if (!json.ok) return json;
  return extractImages(json.text, fetchImpl, signal);
}

/**
 * 豆包 / 火山方舟 Seedream：POST {baseUrl}/images/generations（JSON，不是 multipart）。
 *
 * 官方图片生成 API 不提供 OpenAI 的 /images/edits 端点；图生图/图像编辑仍在
 * /images/generations 里通过 `image`（Base64 data URL）传入参考图。
 * `size: "2048x2048"` 在 Seedream 4.0 / 4.5 / 5.0 lite·pro·flash / 5.5 的允许范围内；
 * 不传 `background` / `output_format`（不同子型号支持不一致），统一让模型出白底
 * 再由本地 flood-fill 抠透明。`watermark:false` 避免右下角水印污染雪碧图。
 */
export async function requestDoubaoGeneration(request: ImageEditRequest): Promise<ImageEditOutcome> {
  const configError = validateAiProviderFields(request);
  if (configError) return { ok: false, error: configError, retryable: false };
  if (!request.apiKey.trim()) return { ok: false, error: "还没有配置图像 API Key", retryable: false };

  const fetchImpl = request.fetchImpl ?? fetch;
  const { signal, timeoutSignal } = boundedSignal(request);
  const body = JSON.stringify({
    model: request.model.trim(),
    prompt: request.prompt,
    image: `data:image/png;base64,${request.image.toString("base64")}`,
    size: "2048x2048",
    response_format: "b64_json",
    watermark: false,
  });

  let response: Response;
  try {
    response = await fetchImpl(aiDoubaoImageUrl(request.baseUrl), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${request.apiKey.trim()}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body,
      signal,
    });
  } catch (error) {
    return fetchFailureOutcome(error, request, timeoutSignal);
  }
  const json = await readJsonOrHttpError(response, "豆包 · 火山方舟 Seedream");
  if (!json.ok) return json;
  return extractImages(json.text, fetchImpl, signal);
}

/** 主流程按用户配置的接口类型路由到对应协议 */
export async function requestAiImage(
  request: ImageEditRequest & { provider: AiImageProvider },
): Promise<ImageEditOutcome> {
  return request.provider === "doubao" ? requestDoubaoGeneration(request) : requestImageEdits(request);
}
