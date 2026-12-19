import type { QuickPanelApi, Settings } from "../../shared/types";
import type { PetListItem, PersonalityInfo, SettingsApi, SystemInfo } from "../../shared/settings-api";
import { SOUND_THEMES } from "../../shared/sound-themes";
import type { PrivacyClearTarget } from "../../shared/privacy";
import { formatBytes, networkStatus } from "../../shared/privacy";
import { MAX_SOUND_DURATION_SEC } from "../../shared/sound-pack";
import {
  escapeAction,
  nextNavIndex,
  scrollTopAfterRender,
  shouldUseHighContrast,
  type NavKey,
} from "./keyboard";
import { HALL_URL } from "../../shared/constants";
import {
  DEFAULT_DOUBAO_BASE_URL,
  DEFAULT_DOUBAO_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  aiSpriteBatch,
  normalizeAiBaseUrl,
  normalizeAiImageProvider,
  type AiImageProvider,
  type AiSpriteStatus,
} from "../../shared/ai-sprite";

import shySheet from "../assets/pet-shy.png";
import cheerfulSheet from "../assets/pet-cheerful.png";
import tsundereSheet from "../assets/pet-tsundere.png";

declare global {
  interface Window {
    api: SettingsApi;
    quickPanel: QuickPanelApi;
  }
}

/** 控制中心 8 个一级 tab（2026-12-18：外观合并显示设置、聊天独立、隐私独立） */
type Page =
  | "pets"
  | "appearance"
  | "sound"
  | "behavior"
  | "chat"
  | "system"
  | "privacy"
  | "about";

let settings: Settings;
let pets: PetListItem[] = [];
let personalities: PersonalityInfo[] = [];
let systemInfo: SystemInfo | null = null;
let currentPage: Page = "pets";
let aiSprite: AiSpriteStatus | null = null;
let aiKeyHint: string | null = null;
let aiNote = "";

const content = document.getElementById("content") as HTMLElement;
const navVersion = document.getElementById("nav-version") as HTMLElement;

const PERSONALITY_NAMES: Record<string, string> = {
  shy: "害羞",
  cheerful: "开朗",
  tsundere: "傲娇",
};

const PERSONALITY_DESC: Record<string, string> = {
  shy: "小声、容易脸红，被戳到会害羞",
  cheerful: "热情话多，最喜欢一起摸鱼",
  tsundere: "嘴硬心软，明明在意却装作无所谓",
};

const SLEEP_OPTIONS: Array<{ label: string; value: number }> = [
  { label: "30 秒", value: 30_000 },
  { label: "1 分钟", value: 60_000 },
  { label: "5 分钟", value: 300_000 },
  { label: "不睡", value: 0 },
];

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => {
    const map: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return map[ch];
  });
}

function setChatResult(text: string, ok: boolean): void {
  const el = document.getElementById("chat-result");
  if (!el) return;
  el.textContent = text;
  el.style.color = ok ? "#3f8f5f" : "#c4342a";
}

/* ---------------- 自定义音效包（P2-11） ---------------- */

function setSoundResult(text: string, ok: boolean): void {
  const el = document.getElementById("sound-result");
  if (!el) return;
  el.textContent = text;
  el.style.fontSize = "13px";
  el.style.marginTop = "8px";
  el.style.color = ok ? "#3f8f5f" : "#c4342a";
}

/* ---------------- 台词声音包（P2-9） ---------------- */

function setVoiceResult(text: string, ok: boolean): void {
  const el = document.getElementById("voice-result");
  if (!el) return;
  el.textContent = text;
  el.style.fontSize = "13px";
  el.style.marginTop = "8px";
  el.style.color = ok ? "#3f8f5f" : "#c4342a";
}

/** 合规闸：勾选「本人录音、未克隆他人」之后才允许打开文件夹选择 */
async function importVoicePack(): Promise<void> {
  const auth = document.getElementById("voice-auth-check") as HTMLInputElement | null;
  if (!auth?.checked) {
    setVoiceResult("请先勾选授权确认：只允许导入你本人的录音，并确认拥有该声音的使用权。", false);
    return;
  }
  setVoiceResult("正在导入…", true);
  const result = await window.api.voiceImport();
  if (!result.ok) {
    setVoiceResult(result.error, false);
    return;
  }
  await reload();
  setVoiceResult("导入成功，已切换到新声音包。", true);
}

/**
 * 时长校验放在渲染层：主进程没有音频解码器，而 Chromium 有。
 * 超过 2 秒就拒绝——这类包通常是"随手拖进来的整首歌"。
 */
/** data URL → 字节。用 atob 而不是 fetch：CSP 的 connect-src 不允许 data: */
function dataUrlBytes(dataUrl: string): ArrayBuffer {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return buffer;
}

async function findTooLongSound(files: Array<{ name: string; dataUrl: string }>): Promise<string | null> {
  const ctx = new AudioContext();
  try {
    for (const file of files) {
      if (!file.dataUrl) return `${file.name} 读不出来`;

      let buffer: AudioBuffer;
      try {
        buffer = await ctx.decodeAudioData(dataUrlBytes(file.dataUrl));
      } catch {
        return `${file.name} 解码失败，可能不是有效的音频`;
      }

      if (buffer.duration > MAX_SOUND_DURATION_SEC + 0.05) {
        return `${file.name} 超过 2 秒（${buffer.duration.toFixed(1)} 秒）`;
      }
    }
    return null;
  } finally {
    void ctx.close();
  }
}

async function importSoundPack(): Promise<void> {
  setSoundResult("正在导入…", true);

  const prepared = await window.api.soundImport();
  if (!prepared.ok) {
    setSoundResult(prepared.error, false);
    return;
  }

  const problem = await findTooLongSound(prepared.preview.files);
  if (problem) {
    await window.api.soundImportCancel(prepared.preview.token);
    setSoundResult(problem, false);
    return;
  }

  const committed = await window.api.soundImportCommit(prepared.preview.token);
  if (!committed.ok) {
    setSoundResult(committed.error, false);
    return;
  }

  await reload();
  setSoundResult("导入成功，已经切到这个音效包", true);
}

/** 依次播放 5 种必需音效，让用户听一下 */
async function previewSoundPack(id: string): Promise<void> {
  const sounds = await window.api.soundPackFiles(id);
  if (!sounds) {
    setSoundResult("这个音效包读不出来了", false);
    return;
  }

  setSoundResult("正在试听…", true);
  for (const kind of ["appear", "click", "drag", "sleep", "confirm"]) {
    const file = sounds[kind]?.[0];
    if (!file) continue;
    const url = await window.api.soundFile(id, file);
    if (url) await playUrlOnce(url);
  }
  setSoundResult("试听结束", true);
}

function playUrlOnce(url: string): Promise<void> {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    audio.volume = settings.volume;
    const done = (): void => resolve();
    audio.onended = done;
    audio.onerror = done;
    void audio.play().catch(done);
    window.setTimeout(done, 3000);
  });
}

async function refresh(): Promise<void> {
  [settings, pets, personalities] = await Promise.all([
    window.api.getSettings(),
    window.api.listPets(),
    window.api.getPersonalities(),
  ]);
  applyTheme();
}

/** 控制中心主题：把设置里的 theme 写到 <html data-theme>，CSS 只切变量 */
function applyTheme(): void {
  const theme = settings.theme === "light" || settings.theme === "dark" ? settings.theme : "system";
  document.documentElement.dataset.theme = theme;
}

/* ---------------- 组件 ---------------- */

function card(title: string, icon: string, body: string): string {
  return `
    <section class="card">
      <div class="card-title"><span class="icon">${icon}</span>${esc(title)}</div>
      ${body}
    </section>`;
}

function row(label: string, controlHtml: string, hint = ""): string {
  return `
    <div class="row">
      <div>
        <div class="label">${esc(label)}</div>
        ${hint ? `<div class="hint">${esc(hint)}</div>` : ""}
      </div>
      <div class="control">${controlHtml}</div>
    </div>`;
}

/* ---------------- 形象头像 ---------------- */

/** 内置三套形象共用 4 列 × 9 行、每格 128px；头像取左上角第一格 */
const BUILTIN_SHEETS: Record<string, string> = {
  shy: shySheet,
  cheerful: cheerfulSheet,
  tsundere: tsundereSheet,
};

/**
 * 形象头像。
 *
 * - 内置形象：用雪碧图当背景，`background-position: 0 0` + 放大到「4 格宽」，
 *   等于只显示第一格——不用 canvas、不用主进程转码，打包后也能用
 * - 自定义形象：主进程 `api:pets:list` 已经给了裁好的 72×72 缩略图
 */
function avatarHtml(key: string, size = 44): string {
  const style = `width:${size}px;height:${size}px;border-radius:12px;`;

  if (key.startsWith("builtin:")) {
    const id = key.slice("builtin:".length);
    const sheet = BUILTIN_SHEETS[id];
    if (!sheet) return `<div class="avatar" style="${style}"></div>`;
    return `<div class="avatar" style="${style}background-image:url(${sheet});background-size:${4 * size}px auto;background-position:0 0"></div>`;
  }

  const id = key.slice("custom:".length);
  const pet = pets.find((item) => item.id === id);
  return pet?.thumb
    ? `<img class="avatar" src="${pet.thumb}" alt="" style="${style}" />`
    : `<div class="avatar" style="${style}">?</div>`;
}

/**
 * 舞台大图：自定义角色优先用主进程给的预览（原图 / 雪碧图第一帧），
 * shelf 仍然用 72px 缩略图，避免把原图塞进每个列表项。
 */
function heroAvatarHtml(key: string, size = 300): string {
  if (key.startsWith("custom:")) {
    const id = key.slice("custom:".length);
    const pet = pets.find((item) => item.id === id);
    if (pet?.preview) {
      return `<img class="avatar" src="${pet.preview}" alt="" style="width:${size}px;height:${size}px;border-radius:12px;object-fit:contain;" />`;
    }
  }
  return avatarHtml(key, size);
}

function currentCharacterKey(): string {
  return settings.activePetId ? `custom:${settings.activePetId}` : `builtin:${settings.personality}`;
}

/** 对话条数：key → 条数 */
function chatCountMap(history: Array<{ key: string; turns: number }>): Map<string, number> {
  return new Map(history.map((entry) => [entry.key, entry.turns]));
}

function toggle(key: keyof Settings, on: boolean): string {
  return `<button class="switch ${on ? "on" : ""}" data-action="toggle" data-key="${String(key)}" aria-pressed="${on}"></button>`;
}

function segmented(
  key: keyof Settings,
  options: Array<{ label: string; value: string | number }>,
  current: string | number,
): string {
  const items = options
    .map(
      (opt) =>
        `<button data-action="segment" data-key="${String(key)}" data-value="${opt.value}"
           class="${opt.value === current ? "active" : ""}">${esc(opt.label)}</button>`,
    )
    .join("");
  return `<div class="segmented">${items}</div>`;
}

/* ---------------- 页面 ---------------- */

/** 形象卡片底部的一行：对话条数 + 清空（把「对话」挂在形象上，而不是单独的数据表） */
function chatMeta(key: string, counts: Map<string, number>): string {
  const turns = counts.get(key) ?? 0;
  return `
    <div class="chat-meta">
      <span>${turns > 0 ? `${turns} 条对话` : "还没聊过"}</span>
      ${
        turns > 0
          ? `<button class="btn small danger" data-action="chat-history-clear" data-key="${esc(key)}">清空</button>`
          : ""
      }
    </div>`;
}

/* ---------------- AI 雪碧图工作流 ---------------- */

function aiPreviewHtml(kind: "source" | "character" | "sprite", label: string): string {
  return `<div class="ai-preview-wrap">
    <img class="ai-preview" data-ai-preview="${kind}" alt="${esc(label)}" />
    <span>${esc(label)}</span>
  </div>`;
}

async function hydrateAiPreviews(): Promise<void> {
  const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("img[data-ai-preview]"));
  for (const img of imgs) {
    const kind = img.dataset.aiPreview as "source" | "character" | "sprite";
    const url = await window.api.aiSpritePreview(kind);
    if (!document.body.contains(img)) continue;
    const wrap = img.closest(".ai-preview-wrap") as HTMLElement | null;
    if (url) {
      img.src = url;
      wrap?.classList.remove("ai-preview-missing");
    } else {
      img.removeAttribute("src");
      wrap?.classList.add("ai-preview-missing");
    }
  }
}

function aiSpriteDynamicHtml(): string {
  if (!aiSprite) return "";
  const t = aiSprite.task;
  const r = aiSprite.result;
  const step =
    t.stage === "generating" || t.stage === "ready" || (t.stage === "failed" && aiSprite.hasCharacter)
      ? 3
      : t.stage === "redrawing" || t.stage === "character-ready" || t.stage === "character-confirmed"
        ? 2
        : 1;
  const stepClass = (n: number): string => (n === step ? "active" : n < step ? "done" : "");
  let out = `<div class="ai-steps">
    <span class="ai-step ${stepClass(1)}"><b>1</b> 选图 · 配 Key</span>
    <span class="ai-step ${stepClass(2)}"><b>2</b> 预览 · 确认角色</span>
    <span class="ai-step ${stepClass(3)}"><b>3</b> 生成 · 导出</span>
  </div>`;
  if (aiNote) out += `<div class="ai-note">${esc(aiNote)}</div>`;
  if (t.error) out += `<div class="ai-error">${esc(t.error)}</div>`;

  const progress = (): string => {
    const pct = t.progress.total > 0 ? Math.round((t.progress.done / t.progress.total) * 100) : 0;
    return `<div class="ai-progress">
      <div class="ai-progress-track"><div class="ai-progress-fill" style="width:${pct}%"></div></div>
      <div class="ai-meta">${esc(t.progress.label || "准备中…")} · ${t.progress.done}/${t.progress.total} 批 · 已调用 ${t.usedCalls} 次（自动上限 ${t.maxCalls} 次）</div>
    </div>`;
  };
  const pickButtons = `<div class="ai-actions">
    <button class="btn small" data-action="ai-pick-illustration">选择透明立绘（PNG）</button>
    <button class="btn small" data-action="ai-pick-photo">选择照片（自动抠图 + 重绘）</button>
  </div>`;
  const cancelButton = `<div class="ai-actions"><button class="btn small danger" data-action="ai-cancel">取消并清理临时文件</button></div>`;
  const resultBlock = (): string => {
    if (!r) return "";
    const date = new Date(r.createdAt);
    const when = Number.isNaN(date.getTime()) ? r.createdAt : date.toLocaleString("zh-CN", { hour12: false });
    return `${aiPreviewHtml("sprite", "雪碧图预览（4 列 × 5 行 / 1024×1280 / 透明 PNG）")}
      <div class="ai-meta">最近成功结果 · ${esc(when)} · 模型 ${esc(r.model)} · 来源 ${r.sourceKind === "photo" ? "照片重绘" : "透明立绘"}</div>`;
  };
  const resultActions = `<div class="ai-actions">
    <button class="btn small primary" data-action="ai-export">导出 PNG…</button>
    <button class="btn small" data-action="ai-import-apply">导入并应用</button>
  </div>`;

  if (t.stage === "idle") {
    out += `<p class="hint">上传一张透明底立绘，或者一张单主体照片。照片会先用 AI 重绘成 Q 版角色立绘，由你确认后再生成动画。</p>`;
    if (r) {
      out += resultBlock() + resultActions;
      out += `<p class="hint">想再做一张？选择新图片会开始新任务；在上方保存新的成功结果之前，上一张仍会保留。</p>`;
    } else {
      out += `<p class="hint">还没有生成结果。先在上方填好 Base URL、模型、图像 Key，再选择图片。</p>`;
    }
    out += pickButtons;
    return out;
  }

  if (t.stage === "source-ready") {
    out += aiPreviewHtml("source", t.sourceKind === "photo" ? "你选择的照片（仅临时保存在本机）" : "透明立绘（直接作为参考图）");
    if (t.sourceKind === "photo") {
      out += `<p class="hint">AI 会先用 1 次调用把照片重绘成透明底 Q 版角色立绘（失败自动重试 1 次）；这一步产出的立绘需要你确认，才会继续生成 20 帧。</p>`;
      out += `<div class="ai-actions"><button class="btn primary" data-action="ai-redraw">开始重绘角色（1 次调用）</button></div>`;
    } else {
      out += `<p class="hint">透明立绘直接作为角色参考图，跳过照片重绘。将生成 5 批（待机 8 帧 + 点击 4 + 拖拽 4 + 睡觉 4 = 20 帧），预计 5 次调用。</p>`;
      out += `<div class="ai-actions"><button class="btn primary" data-action="ai-generate">生成 20 帧雪碧图（5 批）</button></div>`;
    }
    out += `<p class="hint">文件：${esc(t.sourceName ?? "")}。开始前请确认已勾选上方的「同意发送」并保存好图像 API 配置。</p>`;
    out += pickButtons;
    return out;
  }

  if (t.stage === "redrawing") {
    out += aiPreviewHtml("source", "你选择的照片（仅临时保存在本机）");
    out += progress() + cancelButton;
    return out;
  }

  if (t.stage === "character-ready") {
    out += aiPreviewHtml("character", "AI 重绘的角色立绘（请确认）");
    out += `<p class="hint">这是从照片重绘的 Q 版贴纸角色。确认后才会为它生成 20 帧雪碧图；若不满意可以「换一张」，会再调用 1 次重绘。</p>`;
    out += `<div class="ai-actions">
      <button class="btn primary" data-action="ai-confirm-character">确认这张角色立绘</button>
      <button class="btn small" data-action="ai-redraw">换一张（再调用 1 次）</button>
      <button class="btn small danger" data-action="ai-cancel">取消</button>
    </div>`;
    return out;
  }

  if (t.stage === "character-confirmed") {
    out += aiPreviewHtml("character", "已确认的角色立绘");
    out += `<p class="hint">接下来会生成 5 批（待机 8 帧 + 点击 4 + 拖拽 4 + 睡觉 4 = 20 帧），预计 5 次调用、生成 4 列 × 5 行 / 每格 256px 的透明雪碧图。生成中可取消，取消会清掉本次临时文件。</p>`;
    out += `<div class="ai-actions">
      <button class="btn primary" data-action="ai-generate">生成 20 帧雪碧图（5 批）</button>
      <button class="btn small danger" data-action="ai-cancel">取消</button>
    </div>`;
    return out;
  }

  if (t.stage === "generating") {
    out += aiSprite.hasCharacter
      ? aiPreviewHtml("character", "正在生成动画的角色立绘")
      : aiPreviewHtml("source", "正在生成动画的立绘");
    out += progress() + cancelButton;
    return out;
  }

  if (t.stage === "ready") {
    out += resultBlock();
    out += `<p class="hint">雪碧图已通过现有导入器校验，并保存为最近一次成功结果（跨重启保留）。你可以导出 PNG，或直接导入并应用为当前桌宠。</p>`;
    out += resultActions;
    out += `<div class="ai-actions"><button class="btn small" data-action="ai-reset">再做一个</button></div>`;
    return out;
  }

  // stage === "failed"
  if (aiSprite.hasCharacter) out += aiPreviewHtml("character", "角色立绘");
  else out += aiPreviewHtml("source", "你选择的图片");
  out += progress();
  if (t.failedBatches.length > 0) {
    const next = aiSpriteBatch(t.failedBatches[0]);
    const labels = t.failedBatches.map((id) => aiSpriteBatch(id).label).join("、");
    out += `<p class="hint">还有 ${t.failedBatches.length} 批未完成：${esc(labels)}。已成功的批次不会重跑。</p>`;
    out += `<div class="ai-actions">
      <button class="btn primary" data-action="ai-retry-failed">重试「${esc(next.label)}」· 会再调用 1 次</button>
      <button class="btn small danger" data-action="ai-reset">放弃本次任务</button>
    </div>`;
  } else if (t.sourceKind === "photo" && !aiSprite.hasCharacter) {
    out += `<p class="hint">角色重绘还没有成功。可以再试一次（最多再自动调用 2 次），或放弃本次任务重新选图。</p>`;
    out += `<div class="ai-actions">
      <button class="btn primary" data-action="ai-redraw">重试照片重绘</button>
      <button class="btn small danger" data-action="ai-reset">放弃本次任务</button>
    </div>`;
  } else if (aiSprite.hasCharacter) {
    out += `<p class="hint">可以重新生成雪碧图（新一轮自动调用，最多 12 次），或放弃本次任务重新选图。</p>`;
    out += `<div class="ai-actions">
      <button class="btn primary" data-action="ai-generate">重新生成雪碧图</button>
      <button class="btn small danger" data-action="ai-reset">放弃本次任务</button>
    </div>`;
  } else {
    out += `<div class="ai-actions"><button class="btn small danger" data-action="ai-reset">放弃本次任务</button></div>`;
  }
  return out;
}

function updateAiSpriteDynamic(): void {
  if (currentPage !== "pets") return;
  const box = document.getElementById("ai-sprite-dynamic");
  if (!box) return;
  box.innerHTML = aiSpriteDynamicHtml();
  void hydrateAiPreviews();
}

function aiConsentChecked(): boolean {
  return Boolean((document.getElementById("ai-consent") as HTMLInputElement | null)?.checked);
}

async function syncAiSprite(): Promise<void> {
  aiSprite = await window.api.aiSpriteStatus();
  updateAiSpriteDynamic();
}

function aiProviderDefaultBase(provider: AiImageProvider): string {
  return provider === "doubao" ? DEFAULT_DOUBAO_BASE_URL : DEFAULT_OPENAI_BASE_URL;
}

function aiProviderDefaultModel(provider: AiImageProvider): string {
  return provider === "doubao" ? DEFAULT_DOUBAO_MODEL : DEFAULT_OPENAI_MODEL;
}

function aiProviderHint(provider: AiImageProvider): string {
  return provider === "doubao"
    ? "豆包 · 火山方舟 Seedream：POST {Base URL}/images/generations，JSON 传 base64 参考图。Base URL 一般填 https://ark.cn-beijing.volces.com/api/v3；模型填方舟控制台的 Model ID 或接入点 ID（例如 doubao-seedream-5-0-pro-260628）。API 费用由你的方舟账号承担。"
    : "OpenAI 兼容 Images API：POST {Base URL}/images/edits，multipart 传参考图，返回 b64_json 或 url。Base URL 一般填 https://api.openai.com/v1（或你的兼容网关 /v1）；模型填该账号可用的图像模型。API 费用由你的图像账号承担。";
}

/** 切换接口类型时，把「空值 / 上一个接口类型的默认值」换成新接口类型的默认；用户自定义值保留 */
function syncAiProviderForm(): void {
  const select = document.getElementById("ai-provider") as HTMLSelectElement | null;
  const baseEl = document.getElementById("ai-base-url") as HTMLInputElement | null;
  const modelEl = document.getElementById("ai-model-input") as HTMLInputElement | null;
  const hint = document.getElementById("ai-provider-hint");
  if (!select) return;
  const provider = normalizeAiImageProvider(select.value);
  const prev = normalizeAiImageProvider(select.dataset.prevProvider);
  baseEl?.setAttribute("placeholder", aiProviderDefaultBase(provider));
  modelEl?.setAttribute("placeholder", aiProviderDefaultModel(provider));
  if (baseEl && (!baseEl.value.trim() || normalizeAiBaseUrl(baseEl.value) === aiProviderDefaultBase(prev))) {
    baseEl.value = aiProviderDefaultBase(provider);
  }
  if (modelEl && (!modelEl.value.trim() || modelEl.value.trim() === aiProviderDefaultModel(prev))) {
    modelEl.value = aiProviderDefaultModel(provider);
  }
  select.dataset.prevProvider = provider;
  if (hint) hint.textContent = aiProviderHint(provider);
}

async function saveAiConfig(): Promise<void> {
  const providerEl = document.getElementById("ai-provider") as HTMLSelectElement | null;
  const baseEl = document.getElementById("ai-base-url") as HTMLInputElement | null;
  const modelEl = document.getElementById("ai-model-input") as HTMLInputElement | null;
  const keyEl = document.getElementById("ai-image-key") as HTMLInputElement | null;
  const provider = normalizeAiImageProvider(providerEl?.value);
  const baseUrl = normalizeAiBaseUrl((baseEl?.value ?? "").trim() || aiProviderDefaultBase(provider));
  const model = (modelEl?.value ?? "").trim() || aiProviderDefaultModel(provider);
  const key = (keyEl?.value ?? "").trim();
  try {
    settings = await window.api.patchSettings({ aiImageProvider: provider, aiImageBaseUrl: baseUrl, aiImageModel: model });
  } catch (error) {
    aiNote = `保存图像 API 配置失败：${String(error).slice(0, 160)}`;
    updateAiSpriteDynamic();
    return;
  }
  if (key) {
    const saved = await window.api.aiSpriteSaveKey(key);
    if (!saved.ok) {
      aiNote = saved.error ?? "保存图像 API Key 失败";
      updateAiSpriteDynamic();
      return;
    }
    aiNote = "图像 API 配置已保存；Key 已用 Windows DPAPI 加密保存，与聊天 Key 分开。";
  } else {
    aiNote = "图像 API 配置已保存。";
  }
  await reload();
}

async function pickAiSource(kind: "illustration" | "photo"): Promise<void> {
  aiNote = "";
  const res = await window.api.aiSpritePickSource(kind);
  if (!res.ok) {
    if (!res.canceled) {
      aiNote = res.error ?? "选择图片失败";
      updateAiSpriteDynamic();
    }
    return;
  }
  await syncAiSprite();
}

async function startAiRedraw(): Promise<void> {
  if (!aiConsentChecked()) {
    aiNote = "请先勾选上面的「同意发送」：重绘会把照片发送给你填写的图像服务商。";
    updateAiSpriteDynamic();
    return;
  }
  aiNote = "";
  const res = await window.api.aiSpriteRedraw(true);
  if (!res.ok) aiNote = res.error ?? "无法开始重绘";
  await syncAiSprite();
}

async function startAiGenerate(): Promise<void> {
  if (!aiConsentChecked()) {
    aiNote = "请先勾选上面的「同意发送」：生成时会把参考立绘发送给你填写的图像服务商。";
    updateAiSpriteDynamic();
    return;
  }
  aiNote = "";
  const res = await window.api.aiSpriteGenerate(true);
  if (!res.ok) aiNote = res.error ?? "无法开始生成";
  await syncAiSprite();
}

async function confirmAiCharacter(): Promise<void> {
  aiNote = "";
  const res = await window.api.aiSpriteConfirmCharacter();
  if (!res.ok) aiNote = res.error ?? "无法确认角色立绘";
  await syncAiSprite();
}

async function retryAiFailed(): Promise<void> {
  aiNote = "";
  const res = await window.api.aiSpriteRetryFailed();
  if (!res.ok) aiNote = res.error ?? "无法重试";
  await syncAiSprite();
}

async function cancelAiTask(): Promise<void> {
  await window.api.aiSpriteCancel();
  aiNote = "已取消当前任务，临时文件（含原图）已删除。";
  await syncAiSprite();
}

async function resetAiTask(): Promise<void> {
  await window.api.aiSpriteReset();
  aiNote = "已放弃本次任务并清空临时文件；最近成功结果仍保留。";
  await syncAiSprite();
}

async function exportAiSprite(): Promise<void> {
  aiNote = "";
  const res = await window.api.aiSpriteExport();
  if (res.ok) aiNote = `已导出雪碧图 PNG：${res.path ?? ""}`;
  else if (!res.canceled) aiNote = res.error ?? "导出失败";
  updateAiSpriteDynamic();
}

async function importAiSprite(): Promise<void> {
  aiNote = "";
  const res = await window.api.aiSpriteImportApply();
  if (res.ok) {
    aiNote = "已导入并应用为当前桌宠（默认台词、当前音色）。";
    await reload();
  } else {
    aiNote = res.error ?? "导入失败";
    updateAiSpriteDynamic();
  }
}

async function clearAiImageKey(): Promise<void> {
  const yes = await window.api.confirm("清除图像 API Key？", "只会删除 AI 雪碧图用的图像 Key，不影响聊天 Key 和已生成的角色。");
  if (!yes) return;
  await window.api.aiSpriteClearKey();
  aiNote = "图像 API Key 已清除。";
  await reload();
}

async function pagePets(): Promise<string> {
  const chatCounts = chatCountMap(await window.api.chatHistory());
  [aiSprite, aiKeyHint] = await Promise.all([window.api.aiSpriteStatus(), window.api.aiSpriteKeyHint()]);
  const cards = pets.length
    ? `<div class="pet-grid">${pets
        .map(
          (pet) => `
        <div class="pet-card ${pet.active ? "active" : ""}" data-pet="${esc(pet.id)}">
          <span class="badge">${pet.kind === "l2" ? "单图" : "多帧"}</span>
          ${pet.thumb ? `<img src="${pet.thumb}" alt="" />` : `<div style="width:72px;height:72px"></div>`}
          <div class="name" title="${esc(pet.name)}">${esc(pet.name)}</div>
          ${chatMeta(`custom:${pet.id}`, chatCounts)}
          <div class="actions">
            <button class="btn small" data-action="use-pet" data-id="${esc(pet.id)}">使用</button>
            <button class="btn small" data-action="rename-pet" data-id="${esc(pet.id)}">改名</button>
            <button class="btn small danger" data-action="remove-pet" data-id="${esc(pet.id)}">删除</button>
          </div>
        </div>`,
        )
        .join("")}</div>`
    : `<div class="empty">还没有导入自己的角色<br />用一张画就能做出一只专属桌宠</div>`;

  const aiProvider = normalizeAiImageProvider(settings.aiImageProvider);
  const aiConfig = `<p class="ai-intro">上传透明立绘，或让 AI 把单张照片重绘成 Q 版角色；确认后生成 <strong>4 列 × 5 行、每格 256px、共 20 帧</strong>的透明雪碧图。支持透明立绘和单主体照片（人或一只宠物）。</p>
    <div class="ai-provider-pick">
      <label class="ai-field ai-provider-select"><span>接口类型</span>
        <select id="ai-provider" data-prev-provider="${aiProvider}">
          <option value="openai" ${aiProvider === "openai" ? "selected" : ""}>OpenAI 兼容 Images API（/images/edits）</option>
          <option value="doubao" ${aiProvider === "doubao" ? "selected" : ""}>豆包 · 火山方舟 Seedream（/images/generations）</option>
        </select>
      </label>
      <p id="ai-provider-hint" class="hint">${esc(aiProviderHint(aiProvider))}</p>
    </div>
    <div class="ai-provider-grid">
      <label class="ai-field"><span>Base URL</span>
        <input id="ai-base-url" type="url" spellcheck="false" autocomplete="off" placeholder="${esc(aiProviderDefaultBase(aiProvider))}" value="${esc(settings.aiImageBaseUrl)}" />
      </label>
      <label class="ai-field"><span>模型</span>
        <input id="ai-model-input" type="text" spellcheck="false" autocomplete="off" placeholder="${esc(aiProviderDefaultModel(aiProvider))}" value="${esc(settings.aiImageModel)}" />
      </label>
      <label class="ai-field"><span>图像 API Key <em class="ai-key-tag">${aiSprite.hasKey ? `已保存 ${esc(aiKeyHint ?? "")}` : "未配置"}</em></span>
        <input id="ai-image-key" type="password" spellcheck="false" autocomplete="new-password" placeholder="${aiSprite.hasKey ? "已保存；留空表示保持不变" : "只保存在本机（DPAPI 加密）"}" />
      </label>
    </div>
    <div class="ai-actions">
      <button class="btn small" data-action="ai-save-config">保存图像 API 配置</button>
      ${aiSprite.hasKey ? `<button class="btn small danger" data-action="ai-clear-key">清除图像 Key</button>` : ""}
      <span class="hint">不兼容的接口会明确报错，不会静默失败。</span>
    </div>
    <label class="ai-consent"><input type="checkbox" id="ai-consent" />
      <span>我知道：点击「重绘 / 生成」时，会把当前照片或立绘发送给上面填写的图像服务商（受其隐私政策约束）；只有我主动点击时才会联网。上传前请确认是本人或已获授权的单主体图片。</span>
    </label>
    <div id="ai-sprite-dynamic" class="ai-dynamic">${aiSpriteDynamicHtml()}</div>`;

  return `
    <h2 class="page-title">角色</h2>
    <p class="page-sub">普通导入的图片只在本地处理；只有你在「AI 生成雪碧图」里主动勾选同意并点击开始，才会把图片发送给你配置的图像服务商。</p>

    ${card("我的角色", "★", cards)}

    ${card(
      "导入新角色",
      "＋",
      row(
        "导入立绘（单张）",
        `<button class="btn primary" data-action="import-l2">选择图片…</button>`,
        "一张透明背景的 PNG，自动生成呼吸、弹跳、摆动",
      ) +
        row(
          "导入雪碧图（多帧）",
          `<button class="btn" data-action="import-l3">选择图片…</button>`,
          "4 列，4 / 5 / 9 行，每格 128px",
        ) +
        row(
          "素材包模板",
          `<button class="btn" data-action="export-template">下载模板…</button>`,
          "含示例图、配置示例和绘制说明",
        ),
    )}

    ${card("AI 生成雪碧图", "✦", aiConfig)}`;
}

async function pagePersonality(): Promise<string> {
  const chatCounts = chatCountMap(await window.api.chatHistory());
  const activeId = settings.activePetId ? "" : settings.personality;
  const cards = personalities
    .map(
      (p) => `
      <div class="pet-card ${activeId === p.id ? "active" : ""}">
        <button class="card-pick" data-action="use-builtin" data-id="${p.id}">
          ${avatarHtml(`builtin:${p.id}`, 64)}
          <div class="name">${esc(PERSONALITY_NAMES[p.id] ?? p.label)}</div>
          <div class="hint">${esc(PERSONALITY_DESC[p.id] ?? "")}</div>
        </button>
        ${chatMeta(`builtin:${p.id}`, chatCounts)}
      </div>`,
    )
    .join("");

  return `
    <h2 class="page-title">性格</h2>
    <p class="page-sub">每个形象有自己的性格、台词、音色和对话记忆；换形象不会串味。</p>
    ${card("内置角色", "☺", `<div class="pet-grid">${cards}</div>`)}
    ${
      settings.activePetId
        ? `<p class="page-sub">当前使用的是自定义角色，选上面任意一个即可换回内置角色。</p>`
        : ""
    }`;
}

const SPEED_OPTIONS: Array<{ label: string; value: number }> = [
  { label: "0.5×", value: 0.5 },
  { label: "1×", value: 1 },
  { label: "2×", value: 2 },
];

/** 光晕预设：与「跟随性格」的三色错开，给用户一个可玩的起点 */
const GLOW_PRESETS: Array<{ name: string; color: string }> = [
  { name: "樱花粉", color: "#F06C8A" },
  { name: "蜜桃橙", color: "#FF9A62" },
  { name: "柠檬黄", color: "#FFD166" },
  { name: "薄荷", color: "#5EE0B8" },
  { name: "天空蓝", color: "#62B6FF" },
  { name: "薰衣草", color: "#B08CFF" },
  { name: "月白", color: "#F2E9E4" },
  { name: "墨夜", color: "#2E2521" },
];

function pageAppearance(): string {
  const percent = Math.round((settings.petOpacity ?? 1) * 100);
  const speed = SPEED_OPTIONS.some((o) => o.value === settings.animationSpeed)
    ? settings.animationSpeed
    : 1;
  const glowPercent = Math.round((settings.glowIntensity ?? 0.55) * 100);
  const glowColor = (settings.glowColor ?? "#F06C8A").toUpperCase();
  const glowLocked = settings.glowFollow !== false;
  // P1-9：默认全局悬浮，和升级前的表现一致
  const floating = (settings.displayMode ?? "floating") !== "window";

  const opacityRow = `
    <div class="row">
      <div>
        <div class="label">透明度</div>
        <div class="hint">调低会变淡，但不会消失；最低 50%</div>
      </div>
      <div class="control">
        <input type="range" min="50" max="100" step="5" value="${percent}" data-action="opacity" />
        <span class="range-value" id="opacity-value">${percent}%</span>
      </div>
    </div>`;

  const glowSwatches = GLOW_PRESETS.map(
    (preset) => `
      <button
        class="glow-swatch ${glowColor === preset.color ? "active" : ""}"
        data-action="glow-color"
        data-color="${preset.color}"
        style="background:${preset.color}"
        title="${preset.name}"
        aria-label="光晕颜色：${preset.name}"
        ${glowLocked ? "disabled" : ""}
      ></button>`,
  ).join("");

  const glowBody = `
    ${row("显示光晕", toggle("glowEnabled", settings.glowEnabled), "关闭后只保留宠物本体，动画不受影响")}
    ${row("跟随性格", toggle("glowFollow", settings.glowFollow), "害羞粉 / 开朗橙 / 傲娇玫红；打开时忽略下面的自定义颜色")}
    <div class="glow-colors ${glowLocked ? "locked" : ""}">
      <div class="glow-swatches">${glowSwatches}</div>
      <div class="glow-custom">
        <input
          class="glow-picker"
          type="color"
          value="${glowColor}"
          data-action="glow-picker"
          aria-label="自定义光晕颜色"
          ${glowLocked ? "disabled" : ""}
        />
        <input
          class="glow-hex"
          type="text"
          value="${glowColor}"
          maxlength="7"
          data-action="glow-hex"
          aria-label="光晕 HEX 颜色"
          ${glowLocked ? "disabled" : ""}
        />
      </div>
      <div class="glow-pet-pick">
        <canvas
          id="glow-pet-canvas"
          width="220"
          height="220"
          data-action="glow-canvas"
          title="点宠物图上的颜色"
          aria-label="从宠物形象取色"
        ></canvas>
        <div>
          <div class="label">从宠物图取色</div>
          <div class="hint">直接点图片上的颜色，取到的就是这一块光晕色；比屏幕吸管更准。</div>
        </div>
      </div>
      <div class="row">
        <div>
          <div class="label">光晕强度</div>
          <div class="hint">0% 等同于关闭；推荐 40–70%</div>
        </div>
        <div class="control">
          <input type="range" min="0" max="100" step="5" value="${glowPercent}" data-action="glow-intensity" />
          <span class="range-value" id="glow-intensity-value">${glowPercent}%</span>
        </div>
      </div>
    </div>
    <div class="glow-note">光晕是独立图层，不会拖慢宠物动画；颜色太接近背景时可以换深一档。</div>`;

  return `
    <h2 class="page-title">外观</h2>
    <p class="page-sub">让它淡一点、快一点，或者换一圈喜欢的颜色；想换新形象，也可以去官网外观大厅逛逛。</p>

    ${pageHallEntry()}

    ${card(
      "界面主题",
      "◐",
      row(
        "控制中心主题",
        segmented(
          "theme",
          [
            { label: "跟随系统", value: "system" },
            { label: "浅色", value: "light" },
            { label: "深色", value: "dark" },
          ],
          settings.theme ?? "system",
        ),
        "只影响控制中心 / 设置页，桌宠透明窗不变",
      ),
    )}

    ${card(
      "显示",
      "◐",
      opacityRow +
        row(
          "显示模式",
          segmented(
            "displayMode",
            [
              { label: "全局悬浮", value: "floating" },
              { label: "仅窗口内", value: "window" },
            ],
            settings.displayMode ?? "floating",
          ),
          floating
            ? "置顶显示在桌面最上层；角色以外的透明区域鼠标穿透，不挡下面的操作"
            : "像普通小窗口：不置顶、整窗可点，会被其它窗口盖住",
        ) +
        row(
          "动画速度",
          segmented("animationSpeed", SPEED_OPTIONS, speed),
          "0.5× 更安静，2× 更活泼；速度越高 CPU 占用越高",
        ) +
        row(
          "始终置顶",
          toggle("alwaysOnTop", settings.alwaysOnTop),
          floating
            ? "关掉后其它窗口会盖住它；这是预期行为，随时可以再打开"
            : "「仅窗口内」模式下不生效：该模式本来就不置顶",
        ) +
        row(
          "高对比度",
          toggle("highContrast", settings.highContrast === true),
          "加深文字与边框、突出选中项；系统里开了「更多对比度」时也会自动生效",
        ),
    )}

    ${card("桌宠光晕", "✦", glowBody)}

    ${card(
      "生命感",
      "✧",
      row(
        "视线跟随",
        toggle("presenceGaze", settings.presenceGaze !== false),
        "光标在窗口里移动时，它会微微看过去；关掉后眼睛不动",
      ) +
        row(
          "自动眨眼",
          toggle("presenceBlink", settings.presenceBlink !== false),
          "每 3–8 秒眨一次；关掉后表情保持不动",
        ) +
        row(
          "落地回弹",
          toggle("presenceLanding", settings.presenceLanding !== false),
          "被拎起来时阴影拉开，松手按速度压扁再弹起",
        ) +
        row(
          "脚下阴影",
          toggle("presenceShadow", settings.presenceShadow !== false),
          "角色下方那圈软阴影；关掉后会显得像直接贴在屏幕上",
        ) +
        row(
          "面板过渡",
          toggle("presencePanelMotion", settings.presencePanelMotion !== false),
          "设置页标题和卡片依次淡入；关掉是瞬间出现",
        ),
    )}

    ${card(
      "摸头手掌",
      "✋",
      row(
        "手掌样式",
        segmented(
          "patHand",
          [
            { label: "写实手", value: "real" },
            { label: "卡通手", value: "cartoon" },
          ],
          settings.patHand,
        ),
        "只在摸头时出现，随手势一起下压",
      ),
    )}

    ${card(
      "说明",
      "?",
      `<div class="note">
        · <strong>透明度</strong>最低 50%：再淡的话，浅色桌面上就真的找不到它了。<br />
        · <strong>动画速度</strong>只影响动作播放快慢，点击响应不受影响。<br />
        · <strong>关闭置顶</strong>后，从托盘重新显示也不会再强制浮到最上面。<br />
        · <strong>光晕</strong>是独立图层，L2/L3 动画期间也会保留。
      </div>`,
    )}`;
}

async function pageSound(): Promise<string> {
  const percent = Math.round(settings.volume * 100);
  const voicePercent = Math.round((settings.voiceVolume ?? 1) * 100);
  const userPacks = await window.api.soundPacks();
  const voicePacks = await window.api.voicePacks();
  const activeVoicePack = settings.voicePack && voicePacks.some((pack) => pack.id === settings.voicePack)
    ? settings.voicePack
    : null;
  const activeVoiceName = activeVoicePack
    ? voicePacks.find((pack) => pack.id === activeVoicePack)?.name ?? activeVoicePack
    : "内置音色";

  // 内置主题 + 用户导入的包，一起放进同一个选择器（P2-11）
  const themeOptions = [
    ...SOUND_THEMES.map((theme) => ({ value: theme.id as string, label: theme.label })),
    ...userPacks.map((pack) => ({ value: `user:${pack.id}`, label: pack.name })),
  ];

  const themeButtons = themeOptions
    .map(
      (option) =>
        `<button data-action="segment" data-key="soundTheme" data-value="${esc(option.value)}"
           class="${settings.soundTheme === option.value ? "active" : ""}">${esc(option.label)}</button>`,
    )
    .join("");

  const userRows = userPacks.length
    ? userPacks
        .map(
          (pack) => `
        <div class="row">
          <div>
            <div class="label">${esc(pack.name)}</div>
            <div class="hint">${formatBytes(pack.bytes)} · ${Object.values(pack.sounds).flat().length} 个音频${
              pack.license ? ` · ${esc(pack.license)}` : ""
            }</div>
          </div>
          <div class="control">
            <button class="btn small" data-action="sound-preview" data-id="${esc(pack.id)}">试听</button>
            <button class="btn small danger" data-action="sound-remove" data-id="${esc(pack.id)}">删除</button>
          </div>
        </div>`,
        )
        .join("")
    : `<div class="empty" style="padding:18px">还没有导入过音效包</div>`;

  const voicePackRows = voicePacks.length
    ? voicePacks
        .map((pack) => {
          const active = pack.id === activeVoicePack;
          return `
        <div class="row">
          <div>
            <div class="label">${esc(pack.name)}${active ? '<span class="tag">当前</span>' : ""}</div>
            <div class="hint">${esc(pack.voice)} · ${pack.lines} 条台词 · ${formatBytes(pack.bytes)} · ${esc(pack.license)} · 授权人：${esc(pack.authorizationHolder)}</div>
          </div>
          <div class="control">
            <button class="btn small ${active ? "" : "primary"}" data-action="voice-use" data-id="${esc(pack.id)}"${active ? " disabled" : ""}>${active ? "使用中" : "使用"}</button>
            <button class="btn small danger" data-action="voice-remove" data-id="${esc(pack.id)}" data-name="${esc(pack.name)}">删除</button>
          </div>
        </div>`;
        })
        .join("")
    : `<div class="empty" style="padding:18px">还没有导入过声音包</div>`;

  return `
    <h2 class="page-title">声音</h2>
    <p class="page-sub">默认静音关闭；勿扰模式下不出声也不冒台词。</p>

    ${card(
      "音量",
      "♪",
      `<div class="row">
         <div>
           <div class="label">音效音量</div>
           <div class="hint">点击、拖拽、动作时的响度</div>
         </div>
         <div class="control">
           <input type="range" min="0" max="100" step="5" value="${percent}" data-action="volume" />
           <span class="range-value" id="volume-value">${percent}%</span>
         </div>
       </div>`,
    )}

    ${card(
      "台词发声",
      "🗣",
      row(
        "念出台词",
        toggle("voiceEnabled", settings.voiceEnabled !== false),
        "气泡里的话同时放语音；静音或勿扰时不出声",
      ) +
        `<div class="row">
           <div>
             <div class="label">语音音量</div>
             <div class="hint">和上面的音效音量互相独立</div>
           </div>
           <div class="control">
             <input type="range" min="0" max="100" step="5" value="${voicePercent}" data-action="voice-volume" />
             <span class="range-value" id="voice-volume-value">${voicePercent}%</span>
           </div>
         </div>`,
    )}

    ${card(
      "台词声音包",
      "🎙",
      `<div class="row">
         <div>
           <div class="label">当前音色</div>
           <div class="hint">${
             activeVoicePack
               ? `正在使用声音包：${esc(activeVoiceName)}`
               : "内置三套音色（害羞 / 开朗 / 傲娇）"
           }</div>
         </div>
         <div class="control">
           <button class="btn small ${activeVoicePack ? "primary" : ""}" data-action="voice-use" data-id=""${activeVoicePack ? "" : " disabled"}>${
             activeVoicePack ? "切回内置音色" : "使用中"
           }</button>
         </div>
       </div>
       ${voicePackRows}
       <div class="note">
         声音包 = 一个文件夹：<span class="mono">voice-pack.json</span>（含 id / 名称 / 音色 / 授权声明）+ 音频文件（ogg / wav / mp3）。<br />
         <strong>只允许导入你本人的录音</strong>，并勾选下方授权确认；<strong>不允许克隆家人、朋友、偶像等真人声音</strong>。<br />
         声音包只覆盖它包含的台词，没录到的台词仍用内置音色。
       </div>
       <div class="row">
         <div>
           <div class="label">导入声音包</div>
           <div class="hint">选择包含 voice-pack.json 的文件夹；导入后自动启用</div>
         </div>
         <div class="control"><button class="btn" data-action="voice-import">选择文件夹…</button></div>
       </div>
       <div class="row">
         <div>
           <div class="label">授权确认（导入前必勾）</div>
           <div class="hint">我确认：这是我本人的录音，拥有该声音的使用权；没有克隆他人声音</div>
         </div>
         <div class="control"><input id="voice-auth-check" class="voice-auth-check" type="checkbox" aria-label="授权确认" /></div>
       </div>
       <div id="voice-result"></div>`,
    )}

    ${card(
      "音效主题",
      "◇",
      row(
        "用哪套音效",
        `<div class="segmented wrap">${themeButtons}</div>`,
        "「跟随性格」是三套角色的原生音色；其余是萌宠语音包或你导入的包，切换后立刻生效",
      ),
    )}

    ${card(
      "自定义音效包",
      "＋",
      `<div class="row">
         <div>
           <div class="label">导入自己的音效包</div>
           <div class="hint">选一个文件夹：里面要有 manifest.json + 音频（ogg / wav / mp3，单个 ≤2 秒、≤2 MB）</div>
         </div>
         <div class="control"><button class="btn" data-action="sound-import">选择文件夹…</button></div>
       </div>
       ${userRows}
       <div id="sound-result"></div>`,
    )}

    ${card(
      "安静模式",
      "☾",
      row("静音", toggle("muted", settings.muted), "关掉一切音效") +
        row("勿扰模式", toggle("dnd", settings.dnd), "不冒台词、不出声，动画照常"),
    )}`;
}

function pageBehavior(): string {
  const sleepValue = SLEEP_OPTIONS.some((o) => o.value === settings.idleToSleepMs)
    ? settings.idleToSleepMs
    : 30_000;

  return `
    <h2 class="page-title">行为</h2>
    <p class="page-sub">它什么时候睡、哪些手势生效。</p>

    ${card(
      "作息",
      "◷",
      `<div class="row">
         <div>
           <div class="label">多久没互动就睡觉</div>
           <div class="hint">睡着后点一下就醒，醒来会伸个懒腰</div>
         </div>
         <div class="control">${segmented("idleToSleepMs", SLEEP_OPTIONS, sleepValue)}</div>
       </div>`,
    )}

    ${card(
      "说话",
      "◇",
      row(
        "久未互动时主动说话",
        toggle("proactiveTalk", settings.proactiveTalk),
        "默认关闭。打开后 5 分钟没互动会说一句；睡着时不会说",
      ) +
        row(
          "台词冷却",
          segmented(
            "sceneCooldownMin",
            [
              { label: "关闭", value: 0 },
              { label: "3 分钟", value: 3 },
              { label: "5 分钟", value: 5 },
              { label: "10 分钟", value: 10 },
            ],
            settings.sceneCooldownMin,
          ),
          "同一句台词在这段时间内不再出现（点击、拖拽等场景一起算）",
        ),
    )}

    ${card(
      "手势",
      "✋",
      row(
        "双击动作",
        segmented(
          "doubleClickAction",
          [
            { label: "招手", value: "wave" },
            { label: "摸头", value: "pat" },
          ],
          settings.doubleClickAction,
        ),
        "连点两下 → 挥手或摸头",
      ) +
        row("长按摸头", toggle("gesturePat", settings.gesturePat), "按住 1.2 秒 → 被摸头") +
        row("连点生气", toggle("gestureAngry", settings.gestureAngry), "1.2 秒内点三下 → 生气"),
    )}`;
}

async function pageChat(): Promise<string> {
  const status = await window.api.chatStatus();

  const keyBlock = status.hasKey
    ? `<div class="row">
         <div>
           <div class="label">已保存的 Key</div>
           <div class="hint">加密保存在本机，只有当前 Windows 账户能解开</div>
         </div>
         <div class="control">
           <span class="mono">${esc(status.masked ?? "")}</span>
           <button class="btn small" data-action="chat-test">测试连接</button>
           <button class="btn small danger" data-action="chat-clear">清除</button>
         </div>
       </div>`
    : `<div class="row">
         <div>
           <div class="label">DeepSeek API Key</div>
           <div class="hint">在 platform.deepseek.com 申请。留空就继续用内置台词</div>
         </div>
         <div class="control">
           <input type="password" id="chat-key-input" placeholder="sk-..."
             style="width:200px;padding:8px 11px;border:1px solid #ececef;border-radius:11px;outline:none;font-size:13px" />
           <button class="btn primary" data-action="chat-save">保存</button>
           <button class="btn" data-action="chat-test">测试</button>
         </div>
       </div>`;

  const history = await window.api.chatHistory();
  const currentKey = currentCharacterKey();
  // 当前形象排最前，其余按最近聊过排序——「形象」是主体，不是一个数据表
  const ordered = [...history].sort((a, b) => {
    if (a.key === currentKey) return -1;
    if (b.key === currentKey) return 1;
    return b.updatedAt - a.updatedAt;
  });

  const historyRows = ordered
    .map((entry) => {
      const isCurrent = entry.key === currentKey;
      const count = entry.turns > 0 ? `${entry.turns} 条对话` : "还没有聊过";
      const clearButton =
        entry.turns > 0
          ? `<button class="btn small danger" data-action="chat-history-clear" data-key="${esc(entry.key)}">清空</button>`
          : "";
      return `
        <div class="row chat-row">
          <div class="chat-who">
            ${avatarHtml(entry.key)}
            <div>
              <div class="label">${esc(entry.label)}${isCurrent ? '<span class="tag">当前</span>' : ""}</div>
              <div class="hint">${esc(count)}</div>
            </div>
          </div>
          <div class="control">${clearButton}</div>
        </div>`;
    })
    .join("");

  return `
    <h2 class="page-title">聊天</h2>
    <p class="page-sub">可选功能：自带 DeepSeek API Key，让桌宠能接你的话。</p>

    ${status.encryptionAvailable ? "" : `<div class="note warn">这台机器的系统加密不可用，Key 无法安全保存。</div>`}

    ${card("API Key", "◆", keyBlock + `<div id="chat-result"></div>`)}

    ${card(
      "对话记录",
      "🗂",
      `<p class="hint" style="margin:0 0 6px">每个形象有自己的记忆：换形象不会串味，也不会丢。</p>
       ${historyRows}
       <div class="row">
         <div>
           <div class="label">清空所有对话</div>
           <div class="hint">所有角色的记录一起删除，无法恢复</div>
         </div>
         <div class="control"><button class="btn small danger" data-action="chat-history-clear-all">全部清空</button></div>
       </div>
       <div class="note">
         按形象分开保存，最多保留最近 20 轮；发给模型的是最近 6 轮。
         文件在 <span class="mono">%APPDATA%\\xinchong\\chats.json</span>，不上传。
       </div>`,
    )}

    ${card(
      "怎么用",
      "？",
      `<div class="note">
        右键桌宠 → <strong>说句话…</strong> → 输入框会出现在它头顶。<br />
        回车发送，Esc 取消。失败或断网时会自动回落到内置台词。
      </div>`,
    )}`;
}


/** 一行「操作 → 效果」 */
function kvRow(label: string, value: string): string {
  return `
    <div class="row">
      <div class="label">${esc(label)}</div>
      <div class="control" style="color:#8a8a90;font-size:13px">${esc(value)}</div>
    </div>`;
}

function pageHelp(): string {
  return `
    <h2 class="page-title">怎么玩</h2>
    <p class="page-sub">它会的所有小动作，都是点一下、按一下就能发现的。</p>

    ${card(
      "基本交互",
      "✋",
      kvRow("单击", "说话 + 换表情") +
        kvRow("双击", "招手 / 摸头（可在设置里切换）") +
        kvRow("长按 1.2 秒", "被摸头，会脸红") +
        kvRow("1.2 秒内点三下", "生气，别戳太多") +
        kvRow("按住拖动", "拎起来，会喊「要掉下去了」"),
    )}

    ${card(
      "自己待着的时候",
      "◷",
      kvRow("一直没互动", "会睡着，闭眼打呼") +
        kvRow("睡着后点一下", "伸个懒腰醒来") +
        kvRow("深夜（22:00 后）", "偶尔会说夜里的话"),
    )}

    ${card(
      "右键菜单",
      "▤",
      kvRow("说句话…", "和它聊天（需先填 API Key）") +
        kvRow("我的角色", "切换 / 导入 / 删除自己导入的角色") +
        kvRow("性格", "换形象、换台词、换音色") +
        kvRow("动作", "手动播放招手 / 摸头 / 生气") +
        kvRow("设置…", "打开这个窗口"),
    )}

    ${card(
      "换个样子",
      "★",
      `<div class="note">
        在「角色」页里：<br />
        · <strong>导入立绘（单张）</strong>：一张透明背景的画，程序自动做呼吸和弹跳<br />
        · <strong>导入雪碧图（多帧）</strong>：自己画一整套动作<br />
        · <strong>素材包模板</strong>：下载一个能照着改的包<br /><br />
        图片只在本机处理，不会上传。
      </div>`,
    )}

    ${card(
      "觉得它太闹？",
      "☾",
      `<div class="note">
        三个地方都能让它安静下来：<br />
        · <strong>声音 → 静音</strong>：只关掉音效<br />
        · <strong>声音 → 勿扰模式</strong>：不出声也不冒台词，动画照常<br />
        · <strong>行为 → 多久没互动就睡觉 → 不睡</strong>：它就一直醒着（也可以调长时间）<br /><br />
        另外「行为」里可以关掉双击 / 长按 / 连点这些手势。
      </div>`,
    )}`;
}
/* ---------------- 隐私（P1-13）---------------- */

/** 数据项的相对路径：绝对路径在表头统一给一次，行内只给相对部分 */
function privacyPathLabel(relative: string): string {
  if (relative === ".") return "（Electron 自管的多个缓存目录）";
  return relative.replace(/\//g, "\\");
}

async function pagePrivacy(): Promise<string> {
  // 清单来自主进程的实时扫描，不是写死的文案：删完再打开，数字会真的变小
  const report = await window.api.privacyReport();
  const network = networkStatus(report.hasKey, { hasKey: report.hasImageKey, host: report.imageProviderHost });

  const badges = `
    <div class="pbadges">
      <span class="pbadge">图片默认不上传</span>
      <span class="pbadge">AI 生图需主动同意</span>
      <span class="pbadge">聊天默认关闭</span>
      <span class="pbadge">无账号 / 无遥测</span>
      <span class="pbadge ${network.online ? "warn" : "safe"}">${network.online ? "可能出网" : "完全离线"}</span>
    </div>`;

  const inventory = report.items
    .map((item) => {
      const size = item.exists && item.bytes > 0 ? formatBytes(item.bytes) : "—";
      const canClear = item.clearable && item.exists;
      return `
        <div class="row">
          <div>
            <div class="label">${esc(item.label)}</div>
            <div class="hint">${esc(item.what)}</div>
            <div class="hint mono">${esc(privacyPathLabel(item.path))}</div>
          </div>
          <div class="control">
            <span class="size-tag">${size}</span>
            ${canClear ? `<button class="btn small danger" data-action="privacy-clear" data-target="${item.id}">清除</button>` : ""}
          </div>
        </div>`;
    })
    .join("");

  const sendList = [
    "你那句话（最多 200 字）",
    "当前性格设定（害羞 / 开朗 / 傲娇）",
    "最近 6 轮对话（从本机存档读取）",
    "点「测试连接」时的一个 ping",
  ]
    .map((text) => `<li><span class="tick">✓</span>${esc(text)}</li>`)
    .join("");

  const noSendList = [
    "导入的立绘 / 雪碧图（聊天不会发送）",
    "麦克风、摄像头、屏幕截图",
    "角色名、设置项、文件路径",
    "使用统计、崩溃上报、设备信息",
  ]
    .map((text) => `<li><span class="cross">✕</span>${esc(text)}</li>`)
    .join("");

  const clearAllButton = `
    <div class="privacy-actions">
      <button class="btn small danger" data-action="privacy-clear" data-target="all">清除全部并恢复出厂</button>
    </div>`;

  return `
    <h2 class="page-title">隐私</h2>
    <p class="page-sub">这一页回答三个问题：存了什么、什么时候会出网、怎么删掉。数字是刚刚扫出来的。</p>

    ${card(
      "一句话",
      "🔒",
      `<div class="note">
        芯宠没有账号、没有云同步、没有数据上报。除你在「AI 生成雪碧图」里主动发送图片外，图片、角色、设置只待在这台电脑上。
        聊天 Key 与图像 Key 都用 Windows 系统加密、分字段保存。<strong>整份代码开源</strong>，可以自己审计。
      </div>
      ${badges}
      <div class="privacy-net ${network.online ? "warn" : "safe"}">
        <strong>${esc(network.title)}</strong><br />${esc(network.detail)}
      </div>`,
    )}

    ${card(
      "本机数据清单",
      "▤",
      `<div class="privacy-total">
        <div>
          <div class="label">你的数据合计 ${formatBytes(report.totalBytes)}</div>
          <div class="hint mono">${esc(report.userDataPath)}</div>
        </div>
        <button class="btn small" data-action="open-userdata">打开目录</button>
      </div>
      ${inventory}
      <p class="privacy-foot">
        每一项都是刚刚从磁盘扫出来的，删完再看数字会变小。
      </p>
      <p class="privacy-foot">
        对话记录保存在本机 <span class="mono">%APPDATA%\\xinchong\\chats.json</span>，不上传；可在「聊天」页清空。
      </p>`,
    )}

    ${card(
      "聊天时会发送什么",
      "◇",
      `<div class="privacy-cols">
        <div class="pcol">
          <div class="pcol-title">会发送（仅当你主动说话）</div>
          <ul>${sendList}</ul>
        </div>
        <div class="pcol">
          <div class="pcol-title">不会发送</div>
          <ul>${noSendList}</ul>
        </div>
      </div>
      <p class="privacy-foot">
        请求发给 <span class="mono">api.deepseek.com</span>（你自己配置的服务商），受它的隐私政策约束。
        不填 Key 就完全没有这条路径。
      </p>`,
    )}

    ${card(
      "使用 AI 雪碧图时会发送什么",
      "✦",
      `<div class="note">
        默认完全不上传图片。<strong>只有</strong>你在「我的形象 → AI 生成雪碧图」里保存了图像 Key、勾选同意并点击「重绘 / 生成」，
        才会把当前上传的照片或透明立绘、参考立绘和提示词发送给下面这个主机：
        <span class="mono">${esc(report.imageProviderHost ?? "（尚未填写 Base URL）")}</span>。
        该主机由你填写的 Base URL 决定，不是芯宠的项目服务器；请求会带上你的图像 API Key（Authorization 头），受该服务商隐私政策约束。
      </div>
      <div class="privacy-foot">
        不会发送：聊天 Key、对话记录、其它角色图片、麦克风 / 摄像头 / 屏幕截图、使用统计。
        图片只在你主动点击时发送；关闭「AI 雪碧图」任务 / 控制中心会停止后续请求并删除本次临时文件。
        上传前请确认你对照片或立绘有使用权，只使用单一主体的本人或已获授权照片。
      </div>`,
    )}

    ${card(
      "运行日志",
      "◷",
      row(
        "记录运行日志",
        toggle("privacyLogs", report.logsEnabled),
        report.packaged
          ? "写在 main.log，排错用；关掉后不再增长（已写的要手动清）"
          : "开发版只输出到控制台、不写文件；这个开关对打包版生效",
      ),
    )}

    ${card(
      "清除数据",
      "⌫",
      `<div class="note">
        清单里每一项右侧的「清除」只删那一项；下面这个按钮会把聊天 Key、图像 Key、AI 生成的角色图、导入的角色、运行日志和所有设置一起清掉。
      </div>
      <div id="privacy-result" class="privacy-result"></div>
      ${clearAllButton}
      <p class="privacy-foot">
        「其它运行时文件」是 Electron 自己的缓存，运行中删不安全，所以这一页不碰它；
        想彻底清空，退出芯宠后直接删掉整个 <span class="mono">%APPDATA%\\xinchong</span> 目录即可。
      </p>`,
    )}

    ${card(
      "我们的承诺",
      "✦",
      `<ul class="promise-list">
        <li><strong>数据最小化</strong>：只留功能必需的东西，不要账号、手机号、设备指纹。</li>
        <li><strong>本地优先</strong>：普通导入的图片只在本地处理，不会离开这台电脑；只有你主动同意 AI 雪碧图时，当前图片才会发送给你填写的图像服务商。</li>
        <li><strong>加密存储</strong>：聊天 Key 与图像 Key 分别走 Windows DPAPI，只有当前 Windows 账户能解开。</li>
        <li><strong>可撤回</strong>：任何一项都能在上面删掉，不需要卸载重装。</li>
        <li><strong>可审计</strong>：出网点只有主动聊天时的 <span class="mono">api.deepseek.com</span>，以及你主动生成 AI 雪碧图时填写的图像服务主机；源码在 GitHub 上。</li>
      </ul>`,
    )}`;
}

async function pageSystem(): Promise<string> {
  if (!systemInfo) systemInfo = await window.api.getSystemInfo();

  return `
    <h2 class="page-title">系统</h2>
    <p class="page-sub">启动方式、资源占用和数据位置。</p>

    ${card("启动", "⏻", row("开机自启", toggle("autoStart", settings.autoStart), "登录 Windows 后自动启动芯宠"))}

    ${card(
      "资源占用",
      "▤",
      row(
        "CPU",
        `<span class="mono">${systemInfo.cpuPercent}%</span>`,
        "占单核百分比；当前为全部芯宠进程合计（含打开的控制中心）",
      ) +
        row(
          "内存",
          `<span class="mono">${systemInfo.memoryMB} MB</span>`,
          `全部 ${systemInfo.processes} 个芯宠进程合计，含控制中心等窗口；不是「仅桌宠常驻」口径`,
        ),
    )}

    ${card(
      "数据",
      "▤",
      row("配置与角色目录", `<button class="btn small" data-action="open-userdata">打开</button>`, systemInfo.userDataPath) +
        row("运行日志", `<button class="btn small" data-action="open-log">打开</button>`, "反馈问题时附上最后几行"),
    )}

    ${card(
      "诊断",
      "🩺",
      row(
        "导出诊断包",
        `<button class="btn small" data-action="export-diagnostics">导出</button>`,
        "打包版本、系统信息、设置（已脱敏）、运行日志、崩溃日志，压成一个 zip；发给我就能定位问题",
      ) + `<div id="diagnostics-result" class="hint"></div>`,
    )}

    ${card(
      "危险操作",
      "!",
      row(
        "恢复默认设置",
        `<button class="btn small danger" data-action="reset">重置</button>`,
        "会清除外观、音量、性格、行为等设置，不删除导入的角色",
      ),
    )}`;
}

function pageAbout(): string {
  return `
    <h2 class="page-title">关于</h2>
    <p class="page-sub">芯宠 —— 轻量化桌面情感陪伴小伙伴</p>

    <div class="about-card">
      <h3>芯宠 XinChong</h3>
      <div style="color:#8a8a90;font-size:13px">一个会待在桌面角落的小家伙</div>
      <div class="kv">
        <span class="k">版本</span><span>v${esc(systemInfo?.version ?? "—")}</span>
        <span class="k">Electron</span><span>${esc(systemInfo?.electron ?? "—")}</span>
        <span class="k">项目人员</span><span>高晟铭、林予炫、胡汇兴、朱哲弘</span>
        <span class="k">项目性质</span><span>集美大学《人机交互与设计心理学》课程项目</span>
      </div>
    </div>

    ${card(
      "隐私",
      "🔒",
      `<div class="note">
        你导入的所有图片、设置、角色数据都只保存在本机（<span class="mono">%APPDATA%\\xinchong</span>），
        不会上传到任何服务器。
      </div>
      <div class="privacy-actions">
        <button class="btn small" data-action="goto-privacy">查看隐私设置</button>
      </div>`,
    )}`;
}

/* ---------------- 沉浸式控制中心（P1） ---------------- */

/** 我的形象：当前形象舞台 + 信息卡 + 底部 shelf（内置/导入），下面接角色管理与导入 */
async function pageHome(): Promise<string> {
  const chatCounts = chatCountMap(await window.api.chatHistory());
  const currentKey = currentCharacterKey();
  const currentName = settings.activePetId
    ? (pets.find((p) => p.id === settings.activePetId)?.name ?? "自定义角色")
    : (PERSONALITY_NAMES[settings.personality] ?? settings.personality);
  const currentDesc = settings.activePetId
    ? "我导入的角色"
    : (PERSONALITY_DESC[settings.personality] ?? "");
  const currentTurns = chatCounts.get(currentKey) ?? 0;

  const shelfItems: Array<{ key: string; name: string; kind: string; active: boolean }> = [
    ...personalities.map((p) => ({
      key: `builtin:${p.id}`,
      name: PERSONALITY_NAMES[p.id] ?? p.label,
      kind: "内置",
      active: !settings.activePetId && settings.personality === p.id,
    })),
    ...pets.map((pet) => ({
      key: `custom:${pet.id}`,
      name: pet.name,
      kind: pet.kind === "l2" ? "单图" : "多帧",
      active: settings.activePetId === pet.id,
    })),
  ];

  const shelf = shelfItems
    .map(
      (item) => `
      <button class="shelf-item ${item.active ? "active" : ""}"
        data-action="${item.key.startsWith("builtin:") ? "use-builtin" : "use-pet"}"
        data-id="${esc(item.key.replace(/^(builtin|custom):/, ""))}"
        title="${esc(item.name)} · ${esc(item.kind)}">
        <span class="shelf-art">${avatarHtml(item.key, 104)}</span>
        <span class="shelf-name">${esc(item.name)}</span>
        <span class="shelf-kind">${esc(item.kind)}</span>
      </button>`,
    )
    .join("");

  return `
    <section class="hero">
      <div class="hero-stage">
        <div class="eyebrow">CURRENT COMPANION</div>
        <div class="hero-pet">${heroAvatarHtml(currentKey, 300)}</div>
      </div>
      <aside class="glass hero-info">
        <div class="eyebrow">当前形象</div>
        <h2 class="hero-name">${esc(currentName)}</h2>
        <p class="hero-desc">${esc(currentDesc)}</p>
        <div class="chips">
          ${settings.activePetId ? `<span class="chip">自定义</span>` : `<span class="chip">内置</span>`}
          <span class="chip">${currentTurns > 0 ? `${currentTurns} 条对话` : "还没聊过"}</span>
          ${settings.muted ? `<span class="chip">静音</span>` : ""}
          ${settings.dnd ? `<span class="chip">勿扰</span>` : ""}
        </div>
        <div class="hero-actions">
          <button class="btn primary" data-action="pet-action" data-name="wave">招手</button>
          <button class="btn" data-action="pet-action" data-name="pat">摸头</button>
          <button class="btn" data-action="pet-action" data-name="hide">隐藏</button>
        </div>
      </aside>
    </section>

    <section class="shelf-wrap">
      <div class="shelf-head">
        <span>我的形象</span>
        <span class="shelf-hint">← → 切换 · Enter 使用</span>
      </div>
      <div class="shelf" id="shelf" role="listbox" aria-label="我的形象">${shelf}</div>
    </section>

    ${await pagePets()}
    ${await pagePersonality()}`;
}

/** 外观大厅：轻量化——客户端不内置画廊数据，只在「外观」页保留一个官网入口（P2-16） */
function pageHallEntry(): string {
  const globe =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3 3.2 3 14.8 0 18"/><path d="M12 3c-3 3.2-3 14.8 0 18"/></svg>';
  const external =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M10 14L21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>';
  return card(
    "外观大厅",
    globe,
    row(
      "去官网逛更多桌宠形象",
      `<button class="btn primary" data-action="open-hall">${external}打开官网外观大厅</button>`,
      "浏览、下载、投稿大家分享的桌宠形象；网页由芯宠官网提供，下载后回到「我的形象」导入即可",
    ) + `<div class="hall-entry-url">${globe}${HALL_URL}</div>`,
  );
}

/* ---------------- 渲染与事件 ---------------- */

const renderers: Record<Page, () => string | Promise<string>> = {
  pets: pageHome,
  appearance: pageAppearance,
  sound: pageSound,
  behavior: pageBehavior,
  chat: pageChat,
  system: pageSystem,
  privacy: pagePrivacy,
  about: async () => `${pageAbout()}${pageHelp()}`,
};

async function render(page: Page): Promise<void> {
  // BUG-029：设置改动走 reload() → 同页重渲染；保留滚动位置，只有切 tab 才回顶
  const keepScrollTop = scrollTopAfterRender(currentPage, page, content.scrollTop);
  currentPage = page;
  // P2-12 生命感：关掉「面板过渡」后本页不再做淡入，改完立刻生效（也顺手避免动画闪一下）
  document.body.classList.toggle("no-motion", settings.presencePanelMotion === false);
  // P1-14 高对比度：手动开关或系统 prefers-contrast 都可能变，每次渲染重算
  applyHighContrast();
  for (const btn of document.querySelectorAll<HTMLElement>("#nav .nav-item")) {
    const active = btn.dataset.page === page;
    btn.classList.toggle("active", active);
    // 漫游 tabindex（P1-14）：Tab 只停在当前项，其余用 ↑↓ 走。
    // 否则按 10 次 Tab 才能进正文，键盘用户会疯。
    btn.setAttribute("tabindex", active ? "0" : "-1");
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  }
  content.innerHTML = await renderers[page]();
  content.scrollTop = keepScrollTop;
  if (page === "appearance") requestAnimationFrame(drawGlowPetCanvas);
  if (page === "pets") void hydrateAiPreviews();
  // 切页打一行：排查键盘导航/深链问题时有据可查（控制台会转发到主进程日志）
  console.log(`[settings] page=${page}`);
}

/** P1-14：高对比度 = 手动开关 或 系统偏好，二者取或 */
function applyHighContrast(): void {
  const prefersMore = window.matchMedia?.("(prefers-contrast: more)").matches ?? false;
  const on = shouldUseHighContrast(settings.highContrast, prefersMore);
  document.body.classList.toggle("high-contrast", on);
}

async function reload(): Promise<void> {
  await refresh();
  await render(currentPage);
}

/* ---------------- 隐私页的清除流程 ---------------- */

const CLEAR_LABELS: Record<string, string> = {
  settings: "设置",
  pets: "角色",
  "voice-packs": "声音包",
  "chat-key": "聊天 Key",
  "image-key": "图像 API Key",
  "ai-sprites": "AI 生成的角色图",
  chats: "对话记录",
  logs: "运行日志",
  runtime: "运行时文件",
};

function setPrivacyResult(text: string, ok: boolean): void {
  const el = document.getElementById("privacy-result");
  if (!el) return;
  el.textContent = text;
  el.style.color = ok ? "#3f8f5f" : "#c4342a";
}

/**
 * 清除本机数据：先问一遍（全部清除问两遍），再让主进程删，最后重新扫描。
 * 「删完数字会变小」是这一页的核心承诺，所以 clear 之后必须 reload，让用户看到结果。
 */
async function clearPrivacy(target: PrivacyClearTarget): Promise<void> {
  const messages: Record<PrivacyClearTarget, { title: string; detail: string }> = {
    "chat-key": {
      title: "清除聊天 Key？",
      detail: "桌宠会改回内置台词，聊天功能随之关闭；之后可以重新填。",
    },
    "image-key": {
      title: "清除图像 API Key？",
      detail: "只会删除 AI 雪碧图用的图像 Key，不影响聊天 Key、已生成的结果和导入的角色。",
    },
    "ai-sprites": {
      title: "清除 AI 生成的角色图？",
      detail: "会删除最近一次的透明角色立绘、雪碧图和生成信息，无法恢复；不影响已导入并应用的角色，也不影响图像 Key。进行中的 AI 任务会被取消并清掉临时文件。",
    },
    pets: {
      title: `删除全部导入的角色（${pets.length} 个）？`,
      detail: "角色图片和配置会从本机删除，无法恢复。",
    },
    "voice-packs": {
      title: "删除全部导入的声音包？",
      detail: "音频文件和授权声明会从本机删除，无法恢复；当前使用的声音包会切回内置音色。",
    },
    chats: {
      title: "清空所有对话记录？",
      detail: "所有角色和桌宠聊过的内容都会被删除，无法恢复（不影响 Key 和角色）。",
    },
    logs: {
      title: "清除运行日志？",
      detail: "只删本机的 main.log，不影响其它设置和角色。",
    },
    all: {
      title: "清除全部本机数据？",
      detail: "聊天 Key、图像 Key、AI 生成的角色图、对话记录、导入的角色、运行日志、所有设置都会被删除，无法恢复。",
    },
  };

  const asked = messages[target];
  if (!(await window.api.confirm(asked.title, asked.detail))) return;

  if (target === "all") {
    const again = await window.api.confirm(
      "再确认一次：全部删除？",
      "删完就回到刚装好的样子，需要重新导入角色、重新调设置。",
    );
    if (!again) return;
  }

  const result = await window.api.privacyClear(target);
  await reload();

  const names = result.cleared.map((id) => CLEAR_LABELS[id] ?? id);
  const summary = names.length
    ? `已清除：${names.join("、")}。剩余 ${formatBytes(result.leftoverBytes)}`
    : `没有可清除的内容。剩余 ${formatBytes(result.leftoverBytes)}`;
  setPrivacyResult(summary, true);
}

/** 改光晕颜色 = 自动关闭「跟随性格」并落盘 */
function setGlowColor(value: string): void {
  const color = value.trim().toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(color)) return;
  void window.api
    .patchSettings({ glowFollow: false, glowColor: color })
    .then((next) => {
      settings = next;
      void reload();
    });
}

/** 把当前形象画到取色画布上：内置取雪碧图第一格，自定义取缩略图 */
function drawGlowPetCanvas(): void {
  const canvas = document.getElementById("glow-pet-canvas") as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const key = currentCharacterKey();
  let url = "";
  if (key.startsWith("builtin:")) {
    url = BUILTIN_SHEETS[key.slice("builtin:".length)] ?? "";
  } else {
    const pet = pets.find((item) => `custom:${item.id}` === key);
    url = pet?.thumb ?? "";
  }
  if (!url) return;

  const img = new Image();
  img.onload = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (key.startsWith("builtin:")) {
      // 三套内置角色是 4×9、每格 128px，只画第一格
      ctx.drawImage(img, 0, 0, 128, 128, 0, 0, canvas.width, canvas.height);
    } else {
      ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, canvas.width, canvas.height);
    }
  };
  img.src = url;
}

function bindEvents(): void {
  // 自绘标题栏（无系统边框）：最小化 / 关闭（关闭走 hide，主进程已经这样处理）
  document.getElementById("win-min")?.addEventListener("click", () => window.api.minimizeWindow());
  document.getElementById("win-close")?.addEventListener("click", () => window.close());

  document.getElementById("nav")?.addEventListener("click", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>(".nav-item");
    if (!target?.dataset.page) return;
    void render(target.dataset.page as Page);
  });

  // P1-14 键盘可达：顶层 tab 用 ←/→（也兼容 ↑/↓）切页，Home/End 跳首尾
  document.getElementById("nav")?.addEventListener("keydown", (event) => {
    const key = event.key;
    if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;

    const items = [...document.querySelectorAll<HTMLButtonElement>("#nav .nav-item")];
    if (items.length === 0) return;

    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    event.preventDefault();
    const navKey: NavKey =
      key === "ArrowRight" ? "ArrowDown" : key === "ArrowLeft" ? "ArrowUp" : (key as NavKey);
    const next = nextNavIndex(current, items.length, navKey);
    items[next].focus();
    const page = items[next].dataset.page as Page | undefined;
    if (page) void render(page);
  });

  // P1-14：Esc 关设置窗。焦点在输入框里时先退出输入（避免输入 Key 时误关）
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (escapeAction(document.activeElement?.tagName) === "blur") {
      (document.activeElement as HTMLElement).blur();
      return;
    }
    event.preventDefault();
    window.close();
  });

  // 系统里切换「更多对比度」时，不用重启设置窗也能跟上
  window.matchMedia?.("(prefers-contrast: more)").addEventListener?.("change", () => {
    applyHighContrast();
  });

  content.addEventListener("click", (event) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    const id = el.dataset.id ?? "";

    if (action === "toggle") {
      const key = el.dataset.key as keyof Settings;
      const next = !settings[key];
      void window.api.patchSettings({ [key]: next }).then((s) => {
        settings = s;
        el.classList.toggle("on", next);
        el.setAttribute("aria-pressed", String(next));
        if (key === "glowFollow" || key === "glowEnabled" || key === "presencePanelMotion")
          void reload();
        // P1-14：高对比度改完立刻整页重算类名（并让选中态跟着刷新）
        if (key === "highContrast") void reload();
      });
    }

    if (action === "segment") {
      const key = el.dataset.key as keyof Settings;
      const raw = el.dataset.value ?? "";
      const value = raw !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : raw;
      void window.api.patchSettings({ [key]: value }).then((s) => {
        settings = s;
        if (key === "theme") applyTheme();
        for (const btn of el.parentElement?.querySelectorAll("button") ?? []) {
          btn.classList.toggle("active", btn === el);
        }
        // 换音效主题立刻响一声：用户不用再去点桌宠确认（BUG-024）
        if (key === "soundTheme") void window.api.soundTrial();
        // 切换显示模式会改变「始终置顶」是否生效，重渲染一次把提示改掉（P1-9）
        if (key === "displayMode") void reload();
      });
    }

    if (action === "glow-color") {
      const color = el.dataset.color;
      if (color) setGlowColor(color);
    }

    if (action === "glow-canvas") {
      const canvas = el as HTMLCanvasElement;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((event.clientX - rect.left) / rect.width) * canvas.width);
      const y = Math.floor(((event.clientY - rect.top) / rect.height) * canvas.height);
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      if (pixel[3] < 24) return; // 透明区域不取色
      const hex = `#${[pixel[0], pixel[1], pixel[2]]
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()}`;
      setGlowColor(hex);
    }

    if (action === "pet-action") {
      const name = el.dataset.name as "wave" | "pat" | "stretch" | "hide" | "chat" | undefined;
      if (name) window.quickPanel.action(name);
    }

    if (action === "use-pet") {
      void window.api.usePet(id).then((ok) => {
        if (ok) void reload();
      });
    }

    if (action === "use-builtin") {
      void window.api.useBuiltin(id).then((ok) => {
        if (ok) void reload();
      });
    }

    if (action === "remove-pet") {
      void window.api
        .confirm(`删除角色「${id}」？`, "文件会从本机删除，无法恢复。")
        .then((yes) => (yes ? window.api.removePet(id) : false))
        .then((removed) => {
          if (removed) void reload();
        });
    }

    if (action === "rename-pet") startRename(id);

    if (action === "import-l2" || action === "import-l3") {
      const mode = action === "import-l2" ? "l2" : "l3";
      void window.api.importPet(mode).then(() => reload());
    }

    if (action === "ai-save-config") void saveAiConfig();
    if (action === "ai-clear-key") void clearAiImageKey();
    if (action === "ai-pick-illustration") void pickAiSource("illustration");
    if (action === "ai-pick-photo") void pickAiSource("photo");
    if (action === "ai-redraw") void startAiRedraw();
    if (action === "ai-confirm-character") void confirmAiCharacter();
    if (action === "ai-generate") void startAiGenerate();
    if (action === "ai-retry-failed") void retryAiFailed();
    if (action === "ai-cancel") void cancelAiTask();
    if (action === "ai-reset") void resetAiTask();
    if (action === "ai-export") void exportAiSprite();
    if (action === "ai-import-apply") void importAiSprite();

    if (action === "export-template") void window.api.exportTemplate();
    if (action === "open-userdata") void window.api.openUserData();
    if (action === "open-log") void window.api.openLogFolder();
    if (action === "open-hall") void window.api.openHall();

    if (action === "export-diagnostics") {
      const box = document.getElementById("diagnostics-result");
      if (box) {
        box.textContent = "正在打包…";
        box.style.color = "#8a8a90";
      }
      void window.api.exportDiagnostics().then((result) => {
        if (!box) return;
        if (!result) {
          box.textContent = "已取消";
          box.style.color = "#8a8a90";
          return;
        }
        box.textContent = `已导出 ${result.entries.length} 个文件 → ${result.path}（${Math.round(result.bytes / 1024)} KB）`;
        box.style.color = "#3f8f5f";
      });
    }

    if (action === "chat-save") {
      const input = document.getElementById("chat-key-input") as HTMLInputElement | null;
      const value = input?.value.trim() ?? "";
      void window.api.chatSaveKey(value).then((res) => {
        if (res.ok) void reload();
        else setChatResult(res.error ?? "保存失败", false);
      });
    }

    if (action === "chat-test") {
      const input = document.getElementById("chat-key-input") as HTMLInputElement | null;
      setChatResult("正在测试…", true);
      void window.api.chatTest(input?.value.trim() || undefined).then((res) => {
        setChatResult(res.message, res.ok);
      });
    }

    if (action === "chat-clear") {
      void window.api.confirm("清除已保存的 Key？", "清除后桌宠会改回内置台词。").then((yes) => {
        if (!yes) return;
        void window.api.chatClearKey().then(() => reload());
      });
    }

    if (action === "chat-history-clear") {
      const key = el.dataset.key;
      if (key) void window.api.chatClearHistory(key).then(() => reload());
    }

    if (action === "sound-import") void importSoundPack();

    if (action === "sound-preview") {
      const id = el.dataset.id;
      if (id) void previewSoundPack(id);
    }

    if (action === "sound-remove") {
      const id = el.dataset.id;
      if (!id) return;
      void window.api
        .confirm("删除这个音效包？", "只删本机上的文件；正在使用的话会自动切回「跟随性格」。")
        .then((yes) => (yes ? window.api.soundRemove(id) : null))
        .then((packs) => {
          if (packs) void reload();
        });
    }

    if (action === "voice-use") {
      const voicePack = el.dataset.id || null;
      void window.api.patchSettings({ voicePack }).then((next) => {
        settings = next;
        void reload();
      });
    }

    if (action === "voice-remove") {
      const id = el.dataset.id;
      const name = el.dataset.name ?? id ?? "";
      if (!id) return;
      void window.api
        .confirm(
          `删除声音包「${name}」？`,
          "音频文件和授权说明会从本机删除，无法恢复。当前正在使用时会切回内置音色。",
        )
        .then((yes) => (yes ? window.api.voiceRemove(id) : null))
        .then((packs) => {
          if (packs) void reload();
        });
    }

    if (action === "voice-import") void importVoicePack();

    if (action === "chat-history-clear-all") {
      void window.api
        .confirm("清空所有对话记录？", "所有角色和桌宠聊过的内容都会删除，无法恢复。")
        .then((yes) => (yes ? window.api.chatClearHistory() : null))
        .then((list) => {
          if (list) void reload();
        });
    }

    if (action === "goto-privacy") void render("privacy");

    if (action === "privacy-clear") {
      void clearPrivacy((el.dataset.target ?? "all") as PrivacyClearTarget);
    }

    if (action === "reset") {
      void window.api
        .confirm("恢复默认设置？", "音量、性格、行为会回到初始值，导入的角色不受影响。")
        .then((yes) => (yes ? window.api.resetSettings() : null))
        .then((s) => {
          if (s) void reload();
        });
    }
  });

  content.addEventListener("keydown", (event) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>(".shelf-item");
    if (!el) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;

    const items = [...document.querySelectorAll<HTMLButtonElement>("#shelf .shelf-item")];
    const index = items.indexOf(el as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const next =
      event.key === "ArrowLeft"
        ? (index - 1 + items.length) % items.length
        : event.key === "ArrowRight"
          ? (index + 1) % items.length
          : event.key === "Home"
            ? 0
            : items.length - 1;
    items[next].focus();
  });

  content.addEventListener("input", (event) => {
    const el = event.target as HTMLInputElement;

    if (el.dataset.action === "volume") {
      const percent = Number(el.value);
      const label = document.getElementById("volume-value");
      if (label) label.textContent = `${percent}%`;
      void window.api.patchSettings({ volume: percent / 100 });
      return;
    }

    // P2-8：语音音量独立于音效音量
    if (el.dataset.action === "voice-volume") {
      const percent = Number(el.value);
      const label = document.getElementById("voice-volume-value");
      if (label) label.textContent = `${percent}%`;
      void window.api.patchSettings({ voiceVolume: percent / 100 });
      return;
    }

    if (el.dataset.action === "opacity") {
      const percent = Number(el.value);
      const label = document.getElementById("opacity-value");
      if (label) label.textContent = `${percent}%`;
      void window.api.patchSettings({ petOpacity: percent / 100 });
    }

    if (el.dataset.action === "glow-intensity") {
      const percent = Number(el.value);
      const label = document.getElementById("glow-intensity-value");
      if (label) label.textContent = `${percent}%`;
      void window.api.patchSettings({ glowIntensity: percent / 100 });
    }
  });

  content.addEventListener("change", (event) => {
    const el = event.target as HTMLInputElement;
    if ((el as HTMLElement).id === "ai-provider") {
      syncAiProviderForm();
      return;
    }
    if (el.dataset.action === "glow-hex" || el.dataset.action === "glow-picker") {
      setGlowColor(el.value);
    }
  });
}

/** 就地改名 */
function startRename(id: string): void {
  const cardEl = content.querySelector<HTMLElement>(`[data-pet="${id}"]`);
  const nameEl = cardEl?.querySelector<HTMLElement>(".name");
  if (!cardEl || !nameEl) return;

  const input = document.createElement("input");
  input.value = nameEl.textContent ?? "";
  input.maxLength = 24;
  input.style.cssText =
    "width:100%;font-size:13px;padding:4px 7px;border:1px solid #f0603c;border-radius:8px;outline:none";
  nameEl.replaceWith(input);
  input.focus();
  input.select();

  const commit = (): void => {
    const value = input.value.trim();
    if (!value) {
      void reload();
      return;
    }
    void window.api.renamePet(id, value).then(() => reload());
  };

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") commit();
    if (event.key === "Escape") void reload();
  });
  input.addEventListener("blur", commit);
}

async function main(): Promise<void> {
  window.api.onAiSpriteState((state) => {
    aiSprite = state;
    updateAiSpriteDynamic();
  });
  bindEvents();
  await refresh();
  systemInfo = await window.api.getSystemInfo();
  navVersion.textContent = systemInfo.version;
  await render("pets");
  console.log("[settings] ready");
}

void main();
