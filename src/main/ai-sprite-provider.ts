import { aiImageEditUrl, aiSpriteHttpError, validateAiProviderFields } from "../shared/ai-sprite";

/**
 * OpenAI 兼容 Images API 的最小客户端（AI 雪碧图）。
 *
 * 只用一个端点：`POST {baseUrl}/images/edits`，multipart 传参考图 + prompt + model，
 * `n=1`、`size=1024x1024`。返回 data[] 里支持 `b64_json` 或 `url` 两种格式。
 * 不绑厂商、不内置模型默认值；特殊协议明确报错，不假装兼容。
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

  let response: Response;
  try {
    response = await fetchImpl(aiImageEditUrl(request.baseUrl), {
      method: "POST",
      headers: { Authorization: `Bearer ${request.apiKey.trim()}`, Accept: "application/json" },
      body: form,
      signal,
    });
  } catch (error) {
    if (request.signal?.aborted) {
      return { ok: false, error: "已取消", retryable: false, cancelled: true };
    }
    if (timeoutSignal?.aborted) {
      return { ok: false, error: "图像服务响应超时（120 秒），请稍后再试", retryable: true };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `连不上图像服务：${message.slice(0, 160)}`, retryable: true };
  }

  const text = await response.text().catch(() => "");
  if (!response.ok) {
    const detail = shortErrorBody(text);
    return {
      ok: false,
      error: aiSpriteHttpError(response.status, detail),
      retryable: response.status === 429 || response.status >= 500,
      status: response.status,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "图像服务返回的不是 JSON 数据，请检查 Base URL 是否是 OpenAI 兼容 Images API", retryable: false };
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
