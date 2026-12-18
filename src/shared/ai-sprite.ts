/**
 * AI 雪碧图工作流：主进程 / 渲染层共享的契约与纯函数。
 *
 * 设计口径见 `docs/specs/ai-sprite-workflow.md`：
 * - 用户自备 OpenAI 兼容的图像 API Key（独立 DPAPI 字段）；
 * - 透明底立绘直接当参考图；照片先重绘成 Q 版贴纸角色并由用户确认；
 * - 5 批动画 = 4 列 × 5 行 / 每格 256 / 共 20 帧；
 * - 每批 1 次调用（返回一张 2×2 四格帧图，程序切格/抠底/对齐/拼成雪碧图）。
 */

export const AI_SPRITE_COLUMNS = 4;
export const AI_SPRITE_ROWS = 5;
export const AI_SPRITE_CELL = 256;
export const AI_SPRITE_WIDTH = AI_SPRITE_COLUMNS * AI_SPRITE_CELL; // 1024
export const AI_SPRITE_HEIGHT = AI_SPRITE_ROWS * AI_SPRITE_CELL; // 1280
export const AI_SPRITE_TOTAL_FRAMES = AI_SPRITE_COLUMNS * AI_SPRITE_ROWS; // 20

/** 一次自动运行的调用上限：照片重绘 2 次 + 5 批 × 2 次 */
export const AI_SPRITE_AUTO_MAX_CALLS = 12;

export type AiSpriteSourceKind = "illustration" | "photo";

export type AiSpriteStage =
  | "idle"
  | "source-ready"
  | "redrawing"
  | "character-ready"
  | "character-confirmed"
  | "generating"
  | "ready"
  | "failed";

export type AiSpriteBatchId = "idleA" | "idleB" | "click" | "drag" | "sleep";

export interface AiSpriteBatch {
  id: AiSpriteBatchId;
  /** 给人看的名字；用于进度与重试提示 */
  label: string;
  /** 该批在雪碧图中的起始格（行优先、0 起） */
  firstFrame: number;
  prompt: string;
}

const STYLE_LOCK =
  "Use the attached character illustration as the exact reference. Keep the same character identity, face, features, colors, proportions, outline style and clothing in every frame. ";
const GRID_RULE =
  "Return exactly one square 1024x1024 image laid out as a 2x2 grid of four equal sequential animation frames, read left to right then top to bottom. Each quadrant shows the whole character at the same scale and centered, with clear empty margin, on a pure solid white background. No borders, no dividers, no gaps, no text, no arrows, no labels, no extra characters, no cast shadow, no watermark. ";

/** 照片 → 透明 Q 版角色立绘（第 1 步，1 次调用） */
export const AI_SPRITE_CHARACTER_PROMPT = [
  "Redraw the single main subject in the attached photo as a cute chibi desktop-pet character.",
  "Full body, whole character visible, big head, simplified but recognizable features; keep the key identity, hair, colors and accessories of the person or pet.",
  "Hand-drawn sticker illustration with a clean warm outline, soft flat colors and a friendly expression.",
  "Use a pure solid white (#FFFFFF) background. No scenery, no text, no speech bubble, no border, no frame, no cast shadow, no watermark.",
  "One character only, centered, with empty margin around the whole body.",
].join(" ");

/** 5 批动画：每批 1 张 2×2 四格帧图，共 20 帧 = 4×5 雪碧图 */
export const AI_SPRITE_BATCHES: readonly AiSpriteBatch[] = [
  {
    id: "idleA",
    label: "待机 · 前 4 帧",
    firstFrame: 0,
    prompt:
      STYLE_LOCK +
      GRID_RULE +
      "Animation: idle breathing loop, frames 1-4. Frame 1 neutral standing pose; frame 2 very slight inhale and rise; frame 3 peak inhale; frame 4 slight exhale. Keep both feet planted, arms relaxed, tiny gentle sway only.",
  },
  {
    id: "idleB",
    label: "待机 · 后 4 帧",
    firstFrame: 4,
    prompt:
      STYLE_LOCK +
      GRID_RULE +
      "Animation: idle breathing loop, frames 5-8 continuing the loop. Frame 5 gently returning; frame 6 neutral; frame 7 tiny smile/blink; frame 8 back to the starting pose so frame 8 flows into frame 1. Same scale and position as the reference.",
  },
  {
    id: "click",
    label: "点击 · 4 帧",
    firstFrame: 8,
    prompt:
      STYLE_LOCK +
      GRID_RULE +
      "Animation: happy reaction to a gentle poke. Frame 1 neutral; frame 2 surprised little hop with eyes open wide; frame 3 small happy bounce with a smile; frame 4 settling back to neutral. Whole body stays inside each quadrant.",
  },
  {
    id: "drag",
    label: "拖拽 · 4 帧",
    firstFrame: 12,
    prompt:
      STYLE_LOCK +
      GRID_RULE +
      "Animation: the character is picked up by the collar. Frame 1 upright with arms slightly raised; frame 2 lifted a bit higher; frame 3 dangling legs with arms out; frame 4 gentle swing sideways with a surprised cute expression. Keep the head near the top of each quadrant.",
  },
  {
    id: "sleep",
    label: "睡觉 · 4 帧",
    firstFrame: 16,
    prompt:
      STYLE_LOCK +
      GRID_RULE +
      "Animation: falling asleep. Frame 1 awake; frame 2 drowsy half-closed eyes; frame 3 eyes fully closed, head lowered; frame 4 sleeping peacefully curled up with a tiny gentle smile. Same character and colors, no bed, no pillow, no Z letters, no text.",
  },
] as const;

export function aiSpriteBatch(id: AiSpriteBatchId): AiSpriteBatch {
  const found = AI_SPRITE_BATCHES.find((batch) => batch.id === id);
  if (!found) throw new Error(`未知的动画批次：${id}`);
  return found;
}

export interface AiSpriteProgress {
  /** 已成功完成的批次（0–5） */
  done: number;
  total: number;
  /** 当前正在做的东西，例如「点击 · 4 帧」 */
  label: string;
}

export interface AiSpriteTaskState {
  stage: AiSpriteStage;
  sourceKind: AiSpriteSourceKind | null;
  sourceName: string | null;
  progress: AiSpriteProgress;
  /** 本轮已发生（计入 12 次上限）的调用数 */
  usedCalls: number;
  maxCalls: number;
  error: string | null;
  /** 自动重试用完仍失败的批次；逐批手动重试，已成功的批次永远不重跑 */
  failedBatches: AiSpriteBatchId[];
}

export interface AiSpriteResultSummary {
  createdAt: string;
  model: string;
  sourceKind: AiSpriteSourceKind;
  width: number;
  height: number;
}

export interface AiSpriteStatus {
  task: AiSpriteTaskState;
  /** 最近一次成功结果（跨重启保留；失败不覆盖） */
  result: AiSpriteResultSummary | null;
  hasKey: boolean;
  encryptionAvailable: boolean;
  /** 当前任务是否已有可确认/生成的角色参考图 */
  hasCharacter: boolean;
}

export function emptyAiSpriteTask(): AiSpriteTaskState {
  return {
    stage: "idle",
    sourceKind: null,
    sourceName: null,
    progress: { done: 0, total: AI_SPRITE_BATCHES.length, label: "" },
    usedCalls: 0,
    maxCalls: AI_SPRITE_AUTO_MAX_CALLS,
    error: null,
    failedBatches: [],
  };
}

export interface AiProviderFields {
  baseUrl: string;
  model: string;
}

/** 当前支持的两套图像协议 */
export type AiImageProvider = "openai" | "doubao";

/** OpenAI 官方 Images API 的常用入口与当前示例型号（用户可改） */
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_OPENAI_MODEL = "gpt-image-2.5-sunburst";

/** 豆包 / 火山方舟（中国区）Seedream 入口与当前示例型号（用户可改） */
export const DEFAULT_DOUBAO_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3";
export const DEFAULT_DOUBAO_MODEL = "doubao-seedream-5-0-pro-260628";

export function normalizeAiImageProvider(value: unknown): AiImageProvider {
  return value === "doubao" ? "doubao" : "openai";
}

/** 只保留 http/https 的 URL；不合法返回 null */
export function aiProviderUrl(baseUrl: string): URL | null {
  const raw = baseUrl.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

export function normalizeAiBaseUrl(raw: string): string {
  const base = raw.trim().replace(/\/+$/, "");
  if (!base) return "";
  // 用户若把完整 /images/edits 或豆包的 /images/generations 地址贴进来，就接受它本身
  return base.replace(/\/images\/(?:edits|generations)$/i, "");
}

export function aiImageEditUrl(rawBaseUrl: string): string {
  return `${normalizeAiBaseUrl(rawBaseUrl)}/images/edits`;
}

/** 豆包 / 火山方舟的图片生成/编辑入口（图生图也走这个端点） */
export function aiDoubaoImageUrl(rawBaseUrl: string): string {
  return `${normalizeAiBaseUrl(rawBaseUrl)}/images/generations`;
}

export function aiImageHost(rawBaseUrl: string): string | null {
  const url = aiProviderUrl(rawBaseUrl);
  return url ? url.host : null;
}

export function validateAiProviderFields(fields: AiProviderFields): string | null {
  const url = aiProviderUrl(fields.baseUrl);
  if (!url) return "Base URL 需要一个 http:// 或 https:// 开头的地址";
  if (!fields.model.trim()) return "模型名不能为空（例如 gpt-image-1）";
  return null;
}

/** 把接口错误翻成人话；detail 是服务端返回的短消息（已截断） */
export function aiSpriteHttpError(status: number, detail = ""): string {
  const tail = detail.trim() ? `：${detail.trim().slice(0, 200)}` : "";
  if (status === 401 || status === 403) return `图像 API Key 无效或没有调用权限（HTTP ${status}）${tail}`;
  if (status === 404) return `接口地址不存在（HTTP 404）：请确认 Base URL 是否需要包含 /v1${tail}`;
  if (status === 429) return `请求太频繁或额度已用完（HTTP 429），请稍后再试${tail}`;
  if (status >= 500) return `图像服务暂时异常（HTTP ${status}），请稍后再试${tail}`;
  return `图像服务返回错误（HTTP ${status}）${tail}`;
}

/** 导出对话框默认文件名（用户可改目录和名字） */
export function defaultAiSpriteExportName(date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    `xinchong-sprite-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}.png`
  );
}
