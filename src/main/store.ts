import { app } from "electron";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Settings } from "../shared/types";
import { normalizeAiBaseUrl, normalizeAiImageProvider } from "../shared/ai-sprite";
import { normalizeDisplayMode } from "./display-mode";

/**
 * 极简配置存储：一个 JSON 文件放在 userData 目录。
 *
 * 没用 electron-store：它的最新版是纯 ESM，在主进程打包时容易踩模块格式的坑；
 * 而我们的需求只有「读写一个小对象」，几十行足够了。
 */

const DEFAULTS: Settings = {
  muted: false,
  dnd: false,
  autoStart: false,
  personality: "shy",
  activePetId: null,
  volume: 0.6,
  soundTheme: "personality",
  idleToSleepMs: 30_000,
  gestureWave: true,
  gesturePat: true,
  gestureAngry: true,
  doubleClickAction: "pat",
  patHand: "cartoon",
  hasSeenGuide: false,
  lastActiveDate: "",
  petOpacity: 1,
  animationSpeed: 1,
  /** 是否始终置顶（仅「全局悬浮」模式下生效） */
  alwaysOnTop: true,
  /** P1-9 显示模式：默认全局悬浮，和以前的行为一致 */
  displayMode: "floating",
  /** BUG-031：还没拖过就没有保存位置，首次放主屏右下角 */
  petPositionX: null,
  petPositionY: null,
  glowEnabled: true,
  glowFollow: true,
  glowColor: "#F06C8A",
  glowIntensity: 0.55,
  // 默认不主动说话（AGENTS 硬约束）
  proactiveTalk: false,
  // 跨场景冷却 5 分钟
  sceneCooldownMin: 5,
  /** 在 userData 里写运行日志（隐私页可关；关掉不删已有文件） */
  privacyLogs: true,
  // P2-12 生命感：默认全开，和刚做完时的表现一致；关掉只是省掉对应的视觉细节
  presenceGaze: true,
  presenceBlink: true,
  presenceLanding: true,
  presenceShadow: true,
  presencePanelMotion: true,
  // P1-14 高对比度：默认关；系统开了 prefers-contrast: more 时会自动生效
  highContrast: false,
  // 控制中心主题：默认跟随系统
  theme: "system",
  // P2-8 台词发声：默认开（没生成音频时本来就是静默，不会有副作用）
  voiceEnabled: true,
  voiceVolume: 1,
  // P2-9 台词声音包：默认用内置三套音色
  voicePack: null,
  // AI 雪碧图：用户自备 OpenAI 兼容图像 API；不预置厂商
  aiImageBaseUrl: "",
  aiImageModel: "",
  aiImageProvider: "openai",
};

let cache: Settings | null = null;

function settingsPath(): string {
  return join(app.getPath("userData"), "settings.json");
}

/**
 * BUG-015 的根因：`settings.json` 里 `volume` 可能是 `null` / 字符串（旧版本或手改导致）。
 * 直接 `{...DEFAULTS, ...parsed}` 之后：
 * - 设置页 `Math.round(null * 100)` → 显示 **0%**
 * - 音频侧 `settings.volume ?? 0.6` → `null` 是 nullish → 用 **0.6** 出声
 * 于是出现「显示 0% 却有声音」。读盘时统一收敛成 0–1 的数字。
 */
function readVolume(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULTS.volume;
  return Math.min(1, Math.max(0, value));
}

/** P2-9：声音包 id 只接受安全目录名；旧配置缺字段/手改坏值都回落到内置 */
function readVoicePack(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return /^[a-z0-9][a-z0-9-]{0,38}$/.test(id) ? id : null;
}

/** BUG-031：只接受有限数字，旧配置 / 手改的字符串按未保存处理 */
function readPositionCoordinate(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

/** 读取设置（首次读取会尝试加载磁盘文件，失败则用默认值） */
export function getSettings(): Settings {
  if (cache) return cache;

  try {
    // 去掉 BOM：用户用记事本 / PowerShell 编辑过 JSON 时可能带 BOM，
    // 而 JSON.parse 遇到 BOM 会直接抛错，表现为"设置被静默重置"。
    const raw = readFileSync(settingsPath(), "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw) as Partial<Settings>;
    cache = {
      ...DEFAULTS,
      ...parsed,
      volume: readVolume(parsed.volume),
      displayMode: normalizeDisplayMode(parsed.displayMode),
      theme: parsed.theme === "light" || parsed.theme === "dark" ? parsed.theme : "system",
      voicePack: readVoicePack(parsed.voicePack),
      petPositionX: readPositionCoordinate(parsed.petPositionX),
      petPositionY: readPositionCoordinate(parsed.petPositionY),
      aiImageBaseUrl: typeof parsed.aiImageBaseUrl === "string" ? normalizeAiBaseUrl(parsed.aiImageBaseUrl) : "",
      aiImageModel: typeof parsed.aiImageModel === "string" ? parsed.aiImageModel.trim().slice(0, 120) : "",
      aiImageProvider: normalizeAiImageProvider(parsed.aiImageProvider),
    };
    console.log(`[store] loaded ${settingsPath()}`);
  } catch (error) {
    cache = { ...DEFAULTS };
    console.log(`[store] no settings yet, using defaults (${String(error)})`);
  }

  return cache;
}

/** 合并更新并落盘，返回最新设置 */
export function updateSettings(patch: Partial<Settings>): Settings {
  const next: Settings = { ...getSettings(), ...patch };
  cache = next;

  try {
    mkdirSync(dirname(settingsPath()), { recursive: true });
    writeFileSync(settingsPath(), JSON.stringify(next, null, 2), "utf8");
    console.log(`[store] saved ${JSON.stringify(next)}`);
  } catch (error) {
    console.error(`[store] save failed: ${String(error)}`);
  }

  return next;
}

/**
 * 恢复出厂：直接删掉 settings.json 并把内存缓存重置为默认值。
 *
 * 和「恢复默认设置」（只把几个开关改回默认值）不同：
 * 这个是隐私页「清除全部本机数据」用的，目标是真的不留文件。
 */
export function resetAllSettings(): Settings {
  try {
    rmSync(settingsPath(), { force: true });
    console.log("[store] 已删除 settings.json（恢复出厂）");
  } catch (error) {
    console.error(`[store] 删除 settings.json 失败: ${String(error)}`);
  }

  cache = { ...DEFAULTS };
  return cache;
}
