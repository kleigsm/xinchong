/**
 * 诊断包脱敏（P2-15）。
 *
 * 任务书要求：**家目录 → %USER%、Key 绝不入包**。
 * 这里把规则做成纯函数，方便单测；真正的打包在 diagnostic-bundle.ts。
 *
 * 除了家目录，还顺带压掉几类容易被忽略的信息：
 * - 用户名单独出现（不一定带路径前缀，比如 `C:/Users/xxx/...` 之外的日志）
 * - `sk-` 开头的 API Key（DeepSeek 的格式）
 * - `Authorization: Bearer ...` 这类头
 * - 设置对象里 key / token / secret 字段（虽然 Key 本来就是单独加密存的，双保险）
 */

export interface RedactContext {
  /** 家目录，例如 C:\Users\20982 */
  home?: string;
  /** 用户名，例如 20982 */
  user?: string;
}

/** 兜底用的通用 Key 形态：sk-xxxx、Bearer xxxx、长十六进制串不动（可能是文件名） */
const API_KEY_PATTERN = /\bsk-[A-Za-z0-9_-]{8,}/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._-]{8,}/gi;

/** 把路径里的 Windows 反斜杠也覆盖到：同一路径可能以两种分隔符出现 */
function variants(home: string): string[] {
  const list = new Set<string>([home]);
  list.add(home.replace(/\\/g, "/"));
  list.add(home.replace(/\//g, "\\"));
  return [...list].filter((v) => v.length > 0);
}

/** 文本脱敏：家目录 → %USER%，Key → [REDACTED] */
export function redactText(text: string, context: RedactContext = {}): string {
  let out = text;

  const home = context.home ?? "";
  if (home) {
    for (const variant of variants(home)) {
      // 路径不区分大小写
      out = out.replace(new RegExp(escapeRegExp(variant), "gi"), "%USER%");
    }
  }

  const user = (context.user ?? "").trim();
  if (user.length >= 3) {
    // 只替换"独立出现"的用户名，避免把数字串里的片段也换掉
    out = out.replace(new RegExp(`(?<![\\w.-])${escapeRegExp(user)}(?![\\w.-])`, "g"), "%USER%");
  }

  out = out.replace(API_KEY_PATTERN, "[REDACTED-KEY]");
  out = out.replace(BEARER_PATTERN, "Bearer [REDACTED]");
  return out;
}

/** 设置对象脱敏：丢掉任何看起来像密钥的字段 */
export function redactSettings<T extends Record<string, unknown>>(settings: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (/key|token|secret|password/i.test(key)) continue;
    out[key] = value;
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
