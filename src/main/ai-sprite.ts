import { app, BrowserWindow, dialog, ipcMain, nativeImage } from "electron";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import {
  AI_SPRITE_AUTO_MAX_CALLS,
  AI_SPRITE_BATCHES,
  AI_SPRITE_CELL,
  AI_SPRITE_CHARACTER_PROMPT,
  AI_SPRITE_HEIGHT,
  AI_SPRITE_WIDTH,
  DEFAULT_DOUBAO_BASE_URL,
  aiSpriteBatch,
  defaultAiSpriteExportName,
  emptyAiSpriteTask,
  normalizeAiImageProvider,
  validateAiProviderFields,
  type AiSpriteBatch,
  type AiSpriteBatchId,
  type AiSpriteResultSummary,
  type AiSpriteSourceKind,
  type AiSpriteStatus,
  type AiSpriteTaskState,
  type AiImageProvider,
} from "../shared/ai-sprite";
import { DEFAULT_IMPORTED_LINES } from "../shared/default-lines";
import { composeSpriteSheet, prepareAnimationGrid, prepareCharacterImage, type PreparedFrame } from "./ai-sprite-image";
import { requestAiImage } from "./ai-sprite-provider";
import { importFromPath } from "./import-flow";
import { importSingleImage, importSpriteSheet } from "./importer";
import {
  clearImageKey,
  hasImageKey,
  isImageEncryptionAvailable,
  loadImageKey,
  maskImageKey,
  saveImageKey,
} from "./image-key";
import { getSettings } from "./store";

/**
 * AI 雪碧图工作流（主进程状态机）。
 *
 * 关键约束（docs/specs/ai-sprite-workflow.md）：
 * - 默认不联网；只有用户点「开始重绘 / 开始生成」且传 consent=true 才发请求；
 * - 透明立绘直接生成 5 批；照片要先重绘 1 次角色，用户确认后才动画；
 * - 每批最多自动重试 1 次；一次自动运行最多 12 次调用；
 * - 失败的批次可以手动单批重试（每次明确 +1 次调用），已成功批不重跑；
 * - 失败/取消/关闭控制中心都清空本次临时文件（含原图）；只有成功结果写入 current/；
 * - 最近一次成功结果跨重启保留，失败不覆盖；不做历史列表。
 */

interface InternalResultMeta extends AiSpriteResultSummary {
  exportDir: string | null;
}

interface ProviderConfig {
  provider: AiImageProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function aiRoot(): string {
  return join(app.getPath("userData"), "ai-sprites");
}
function tempDir(): string {
  return join(aiRoot(), "tmp");
}
function currentDir(): string {
  return join(aiRoot(), "current");
}
function currentSpritePath(): string {
  return join(currentDir(), "sprite.png");
}
function currentCharacterPath(): string {
  return join(currentDir(), "character.png");
}
function tempSourcePath(): string {
  return join(tempDir(), "source.png");
}
function tempCharacterPath(): string {
  return join(tempDir(), "character.png");
}
function tempSpritePath(): string {
  return join(tempDir(), "sprite.png");
}
function metaPath(): string {
  return join(currentDir(), "meta.json");
}

let task: AiSpriteTaskState = emptyAiSpriteTask();
let lastResult: AiSpriteResultSummary | null = null;
let sourceBuffer: Buffer | null = null;
let characterBuffer: Buffer | null = null;
let batchFrames = new Map<AiSpriteBatchId, PreparedFrame[]>();
let autoCalls = 0;
let runToken = 0;
let activeAbort: AbortController | null = null;

function snapshot(): AiSpriteStatus {
  return {
    task: {
      ...task,
      progress: { ...task.progress },
      failedBatches: [...task.failedBatches],
    },
    result: lastResult ? { ...lastResult } : null,
    hasKey: hasImageKey(),
    encryptionAvailable: isImageEncryptionAvailable(),
    hasCharacter: characterBuffer !== null,
  };
}

function notify(): void {
  const state = snapshot();
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("ai-sprite:state", state);
  }
}

function readResultMeta(): InternalResultMeta | null {
  try {
    if (!existsSync(metaPath()) || !existsSync(currentSpritePath()) || !existsSync(currentCharacterPath())) {
      return null;
    }
    const raw = JSON.parse(readFileSync(metaPath(), "utf8")) as Partial<InternalResultMeta>;
    if (
      typeof raw.createdAt !== "string" ||
      typeof raw.model !== "string" ||
      (raw.sourceKind !== "illustration" && raw.sourceKind !== "photo") ||
      typeof raw.width !== "number" ||
      typeof raw.height !== "number"
    ) {
      return null;
    }
    return {
      createdAt: raw.createdAt,
      model: raw.model,
      sourceKind: raw.sourceKind,
      width: raw.width,
      height: raw.height,
      exportDir: typeof raw.exportDir === "string" ? raw.exportDir : null,
    };
  } catch {
    return null;
  }
}

function loadLastResult(): void {
  const meta = readResultMeta();
  lastResult = meta
    ? {
        createdAt: meta.createdAt,
        model: meta.model,
        sourceKind: meta.sourceKind,
        width: meta.width,
        height: meta.height,
      }
    : null;
}

function clearBuffers(): void {
  sourceBuffer = null;
  characterBuffer = null;
  batchFrames = new Map();
}

function clearTemp(): void {
  try {
    rmSync(tempDir(), { recursive: true, force: true });
  } catch (error) {
    console.warn(`[ai-sprite] 清理临时目录失败: ${String(error)}`);
  }
}

/** 取消当前任务（窗口收到关闭/隐藏或用户点取消）——清掉原图/临时结果，不碰上次成功结果 */
export function resetAiSpriteTask(): void {
  runToken += 1;
  activeAbort?.abort();
  activeAbort = null;
  clearTemp();
  clearBuffers();
  autoCalls = 0;
  task = emptyAiSpriteTask();
  notify();
}

/** 应用退出时用：停掉请求、清临时目录，不广播 */
export function disposeAiSprite(): void {
  runToken += 1;
  activeAbort?.abort();
  activeAbort = null;
  clearTemp();
  clearBuffers();
  task = emptyAiSpriteTask();
  autoCalls = 0;
}

/** 隐私页清除「AI 生成的角色图」：取消任务 + 删除整个 ai-sprites 目录 */
export function clearAiSpriteData(): void {
  runToken += 1;
  activeAbort?.abort();
  activeAbort = null;
  clearBuffers();
  autoCalls = 0;
  task = emptyAiSpriteTask();
  lastResult = null;
  try {
    rmSync(aiRoot(), { recursive: true, force: true });
  } catch (error) {
    console.warn(`[ai-sprite] 清除 AI 生成数据失败: ${String(error)}`);
  }
  notify();
}

function isBusy(): boolean {
  return task.stage === "redrawing" || task.stage === "generating";
}

function providerFromSettings(): { ok: true; provider: ProviderConfig } | { ok: false; error: string } {
  const settings = getSettings();
  const provider = normalizeAiImageProvider(settings.aiImageProvider);
  // 豆包留空 Base URL 直接走火山方舟中国区默认入口；OpenAI 兼容仍要求用户填写。
  const baseUrl = settings.aiImageBaseUrl.trim() || (provider === "doubao" ? DEFAULT_DOUBAO_BASE_URL : "");
  const fields = { baseUrl, model: settings.aiImageModel.trim() };
  const fieldError = validateAiProviderFields(fields);
  if (fieldError) return { ok: false, error: fieldError };
  const apiKey = loadImageKey();
  if (!apiKey) return { ok: false, error: "还没有配置图像 API Key，请先在上方保存 Key" };
  return { ok: true, provider: { provider, ...fields, apiKey } };
}

function consentError(consent: boolean, baseUrl: string): string | null {
  if (consent) return null;
  let host = baseUrl;
  try {
    host = new URL(baseUrl).host;
  } catch {
    // ignore
  }
  return `请先勾选同意：本次会把图片发送给 ${host}，受其隐私政策约束`;
}

/** 读一张上传图片 → 统一成 PNG buffer；失败返回人话 */
function readSourceImage(
  kind: AiSpriteSourceKind,
  path: string,
): { ok: true; png: Buffer; name: string } | { ok: false; error: string } {
  try {
    const stat = statSync(path);
    if (stat.size > 20 * 1024 * 1024) return { ok: false, error: "图片太大了（最多 20 MB），请压缩后再试" };
  } catch {
    return { ok: false, error: "读不到这张图片，请重新选择" };
  }
  const ext = extname(path).toLowerCase();
  if (kind === "illustration") {
    if (ext !== ".png") return { ok: false, error: "透明立绘必须是 PNG 文件（JPG 没有透明通道）" };
    const checked = importSingleImage(path, "ai-source-check", "AI source check", DEFAULT_IMPORTED_LINES);
    if (!checked.ok) return { ok: false, error: checked.error };
  } else {
    if (![".png", ".jpg", ".jpeg", ".webp"].includes(ext)) {
      return { ok: false, error: "照片只支持 PNG / JPG / WebP" };
    }
  }
  const source = nativeImage.createFromPath(path);
  if (source.isEmpty()) return { ok: false, error: "这张图片读不出来，请确认文件没有损坏" };
  let image = source;
  const size = image.getSize();
  if (kind === "photo") {
    if (Math.min(size.width, size.height) < 256) {
      return { ok: false, error: `照片太小了（${size.width}×${size.height}），短边至少 256px` };
    }
    const maxSide = Math.max(size.width, size.height);
    if (maxSide > 2048) {
      const scale = 2048 / maxSide;
      image = image.resize({
        width: Math.round(size.width * scale),
        height: Math.round(size.height * scale),
        quality: "best",
      });
    }
  }
  return { ok: true, png: image.toPNG(), name: basename(path) };
}

export function registerAiSpriteApi(getWindow: () => BrowserWindow | null): void {
  // 每次启动先清掉上次异常退出留下的临时目录；上次成功结果保留
  clearTemp();
  clearBuffers();
  autoCalls = 0;
  task = emptyAiSpriteTask();
  loadLastResult();

  ipcMain.handle("api:ai-sprite:status", () => snapshot());
  ipcMain.handle("api:ai-sprite:save-key", (_event, key: string) => {
    const result = saveImageKey(typeof key === "string" ? key : "");
    notify();
    return result;
  });
  ipcMain.handle("api:ai-sprite:clear-key", () => {
    const cleared = clearImageKey();
    notify();
    return cleared;
  });
  ipcMain.handle("api:ai-sprite:key-hint", () => {
    const key = loadImageKey();
    return key ? maskImageKey(key) : null;
  });

  ipcMain.handle(
    "api:ai-sprite:pick-source",
    async (_event, kind: AiSpriteSourceKind, sourcePath?: string) => {
      if (isBusy()) return { ok: false, error: "正在生成中，请先取消当前任务" };
      if (kind !== "illustration" && kind !== "photo") return { ok: false, error: "未知的图片来源类型" };
      let path = typeof sourcePath === "string" && sourcePath ? sourcePath : "";
      if (!path) {
        const opts: Electron.OpenDialogOptions = {
          title: kind === "photo" ? "选择一张照片（自动抠图并重绘）" : "选择透明底立绘（PNG）",
          buttonLabel: "选择",
          filters: [
            kind === "photo"
              ? { name: "图片", extensions: ["png", "jpg", "jpeg", "webp"] }
              : { name: "PNG 立绘", extensions: ["png"] },
          ],
          properties: ["openFile"],
        };
        const parent = getWindow();
        const picked = parent ? await dialog.showOpenDialog(parent, opts) : await dialog.showOpenDialog(opts);
        if (picked.canceled || picked.filePaths.length === 0) return { ok: false, canceled: true };
        path = picked.filePaths[0];
      }
      const read = readSourceImage(kind, path);
      if (!read.ok) return read;

      // 验证通过才替换当前任务；失败不动旧状态
      runToken += 1;
      activeAbort?.abort();
      activeAbort = null;
      clearTemp();
      clearBuffers();
      mkdirSync(tempDir(), { recursive: true });
      writeFileSync(tempSourcePath(), read.png);
      sourceBuffer = read.png;
      if (kind === "illustration") {
        // 透明立绘本身就是参考图：跳过照片重绘环节
        writeFileSync(tempCharacterPath(), read.png);
        characterBuffer = read.png;
      }
      autoCalls = 0;
      task = {
        ...emptyAiSpriteTask(),
        stage: "source-ready",
        sourceKind: kind,
        sourceName: read.name,
      };
      notify();
      return { ok: true };
    },
  );

  ipcMain.handle("api:ai-sprite:redraw", async (_event, consent: boolean) => {
    if (isBusy()) return { ok: false, error: "正在生成中，请稍候" };
    if (task.sourceKind !== "photo" || !sourceBuffer) {
      return { ok: false, error: "请先选择一张照片" };
    }
    if (!["source-ready", "character-ready", "character-confirmed", "failed"].includes(task.stage)) {
      return { ok: false, error: "当前阶段不能重绘角色" };
    }
    if (task.stage === "failed" && task.failedBatches.length > 0) {
      return { ok: false, error: "还有失败的动画批次；请使用「重试失败批次」或取消后重新开始" };
    }
    const provider = providerFromSettings();
    if (!provider.ok) return provider;
    const noConsent = consentError(consent === true, provider.provider.baseUrl);
    if (noConsent) return { ok: false, error: noConsent };
    if (autoCalls >= AI_SPRITE_AUTO_MAX_CALLS) {
      return { ok: false, error: "自动调用次数已达上限（12 次）；请取消后重新开始一轮" };
    }

    characterBuffer = null;
    batchFrames = new Map();
    task.failedBatches = [];
    task.error = null;
    task.stage = "redrawing";
    task.progress = { done: 0, total: AI_SPRITE_BATCHES.length, label: "照片重绘 · 生成角色立绘" };
    runToken += 1;
    const token = runToken;
    activeAbort = new AbortController();
    void runRedraw(token, activeAbort.signal, provider.provider);
    notify();
    return { ok: true };
  });

  ipcMain.handle("api:ai-sprite:confirm-character", () => {
    if (task.stage !== "character-ready") return { ok: false, error: "还没有可确认的角色立绘" };
    task.stage = "character-confirmed";
    task.error = null;
    notify();
    return { ok: true };
  });

  ipcMain.handle("api:ai-sprite:generate", async (_event, consent: boolean) => {
    if (isBusy()) return { ok: false, error: "正在生成中，请稍候" };
    const allowed =
      (task.sourceKind === "illustration" && task.stage === "source-ready") ||
      (task.sourceKind === "photo" && task.stage === "character-confirmed") ||
      (task.stage === "failed" && task.failedBatches.length === 0);
    if (!allowed || !characterBuffer) {
      return {
        ok: false,
        error:
          task.sourceKind === "photo" && task.stage === "character-ready"
            ? "请先预览并确认角色立绘，再生成雪碧图"
            : "请先选择透明立绘或完成照片重绘",
      };
    }
    const provider = providerFromSettings();
    if (!provider.ok) return provider;
    const noConsent = consentError(consent === true, provider.provider.baseUrl);
    if (noConsent) return { ok: false, error: noConsent };

    // 全部失败（例如校验不过）后的「重新生成」是新的自动运行，预算重新计；
    // 正常从透明立绘/已确认照片出发时保留之前照片重绘已用的预算。
    if (task.stage === "failed" && task.failedBatches.length === 0) autoCalls = 0;
    batchFrames = new Map();
    task.stage = "generating";
    task.error = null;
    task.failedBatches = [];
    task.progress = { done: 0, total: AI_SPRITE_BATCHES.length, label: "准备生成动画" };
    runToken += 1;
    const token = runToken;
    activeAbort = new AbortController();
    void runBatches(token, activeAbort.signal, provider.provider);
    notify();
    return { ok: true };
  });

  ipcMain.handle("api:ai-sprite:retry-failed", async () => {
    if (isBusy()) return { ok: false, error: "正在生成中，请稍候" };
    if (task.stage !== "failed" || task.failedBatches.length === 0) {
      return { ok: false, error: "没有等待重试的失败批次" };
    }
    const provider = providerFromSettings();
    if (!provider.ok) return provider;
    if (!characterBuffer) return { ok: false, error: "角色参考图已丢失，请重新选择图片开始" };
    const batchId = task.failedBatches[0];
    task.stage = "generating";
    task.error = null;
    task.progress = { done: batchFrames.size, total: AI_SPRITE_BATCHES.length, label: `重试 ${aiSpriteBatch(batchId).label}` };
    runToken += 1;
    const token = runToken;
    activeAbort = new AbortController();
    void runManualRetry(token, activeAbort.signal, provider.provider, batchId);
    notify();
    return { ok: true };
  });

  ipcMain.handle("api:ai-sprite:cancel", () => {
    resetAiSpriteTask();
    return { ok: true };
  });

  ipcMain.handle("api:ai-sprite:reset", () => {
    resetAiSpriteTask();
    return { ok: true };
  });

  ipcMain.handle("api:ai-sprite:preview", (_event, kind: "source" | "character" | "sprite") => {
    let path: string | null = null;
    if (kind === "source") path = existsSync(tempSourcePath()) ? tempSourcePath() : null;
    if (kind === "character") {
      if (existsSync(tempCharacterPath())) path = tempCharacterPath();
      else if (lastResult && existsSync(currentCharacterPath())) path = currentCharacterPath();
    }
    if (kind === "sprite") {
      path = lastResult && existsSync(currentSpritePath()) ? currentSpritePath() : null;
    }
    if (!path) return null;
    try {
      const img = nativeImage.createFromPath(path);
      if (img.isEmpty()) return null;
      const { width, height } = img.getSize();
      const scale = Math.min(1, 512 / Math.max(width, height));
      const preview = scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: "good" }) : img;
      return preview.toDataURL();
    } catch {
      return null;
    }
  });

  ipcMain.handle("api:ai-sprite:export", async (_event, exportPath?: string) => {
    if (!lastResult || !existsSync(currentSpritePath())) {
      return { ok: false, error: "还没有可导出的成功雪碧图" };
    }
    const meta = readResultMeta();
    let target = typeof exportPath === "string" && exportPath ? exportPath : "";
    if (!target) {
      const defaultDir = meta?.exportDir && existsSync(meta.exportDir) ? meta.exportDir : app.getPath("pictures");
      const opts: Electron.SaveDialogOptions = {
        title: "导出雪碧图",
        buttonLabel: "导出 PNG",
        defaultPath: join(defaultDir, defaultAiSpriteExportName()),
        filters: [{ name: "PNG 图片", extensions: ["png"] }],
      };
      const parent = BrowserWindow.getFocusedWindow() ?? getWindow();
      const picked = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
      if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
      target = picked.filePath;
    }
    if (!target.toLowerCase().endsWith(".png")) target += ".png";
    try {
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(currentSpritePath(), target);
      if (meta) {
        const next = { ...meta, exportDir: dirname(target) };
        writeFileSync(metaPath(), JSON.stringify(next, null, 2), "utf8");
      }
      console.log("[ai-sprite] 已导出雪碧图 PNG");
      return { ok: true, path: target };
    } catch (error) {
      return { ok: false, error: `导出失败：${String(error)}` };
    }
  });

  ipcMain.handle("api:ai-sprite:import-apply", async () => {
    if (!lastResult || !existsSync(currentSpritePath())) {
      return { ok: false, error: "还没有可导入的成功雪碧图" };
    }
    const win = getWindow();
    if (!win) return { ok: false, error: "主窗口不可用，请稍后再试" };
    const d = new Date(lastResult.createdAt);
    const pad = (n: number): string => String(n).padStart(2, "0");
    const displayName = `AI 角色 ${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const result = await importFromPath(win, currentSpritePath(), "l3", displayName);
    return result.ok ? { ok: true, id: result.id } : { ok: false, error: result.error ?? "导入失败" };
  });
}

async function runRedraw(token: number, signal: AbortSignal, provider: ProviderConfig): Promise<void> {
  let lastError = "";
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (token !== runToken) return;
      if (autoCalls >= AI_SPRITE_AUTO_MAX_CALLS) {
        lastError = "自动调用次数已达上限（12 次）";
        break;
      }
      autoCalls += 1;
      task.usedCalls += 1;
      notify();
      const response = await requestAiImage({
        provider: provider.provider,
        baseUrl: provider.baseUrl,
        model: provider.model,
        apiKey: provider.apiKey,
        prompt: AI_SPRITE_CHARACTER_PROMPT,
        image: sourceBuffer!,
        signal,
      });
      if (token !== runToken || signal.aborted) return;
      if (response.ok) {
        const prepared = prepareCharacterImage(response.images[0]);
        if (prepared.ok) {
          characterBuffer = prepared.png;
          mkdirSync(tempDir(), { recursive: true });
          writeFileSync(tempCharacterPath(), prepared.png);
          task.stage = "character-ready";
          task.error = null;
          task.failedBatches = [];
          task.progress = { done: 0, total: AI_SPRITE_BATCHES.length, label: "角色立绘已生成，等待确认" };
          notify();
          return;
        }
        lastError = prepared.error;
      } else {
        if (response.cancelled) return;
        lastError = response.error;
        if (!response.retryable) break;
      }
      if (attempt === 0) {
        task.progress = { done: 0, total: AI_SPRITE_BATCHES.length, label: "照片重绘 · 自动重试 1 次" };
        notify();
        await sleep(350);
      }
    }
    if (token !== runToken) return;
    task.stage = "failed";
    task.error = lastError || "角色重绘失败";
    task.failedBatches = [];
    task.progress = { done: 0, total: AI_SPRITE_BATCHES.length, label: "角色重绘失败" };
    notify();
  } catch (error) {
    if (token !== runToken) return;
    task.stage = "failed";
    task.error = `角色重绘异常：${String(error).slice(0, 200)}`;
    notify();
  }
}

async function callBatchAuto(
  token: number,
  signal: AbortSignal,
  provider: ProviderConfig,
  batch: AiSpriteBatch,
): Promise<{ ok: true; frames: PreparedFrame[] } | { ok: false; error: string; cancelled?: boolean; retryable?: boolean }> {
  if (autoCalls >= AI_SPRITE_AUTO_MAX_CALLS) {
    return { ok: false, error: "自动调用次数已达上限（12 次）", retryable: false };
  }
  autoCalls += 1;
  task.usedCalls += 1;
  notify();
  const response = await requestAiImage({
    provider: provider.provider,
    baseUrl: provider.baseUrl,
    model: provider.model,
    apiKey: provider.apiKey,
    prompt: batch.prompt,
    image: characterBuffer!,
    signal,
  });
  if (token !== runToken || signal.aborted) return { ok: false, error: "已取消", cancelled: true };
  if (!response.ok) return { ok: false, error: response.error, cancelled: response.cancelled, retryable: response.retryable };
  const prepared = prepareAnimationGrid(response.images[0]);
  if (!prepared.ok) return { ok: false, error: `${batch.label}：${prepared.error}`, retryable: true };
  return { ok: true, frames: prepared.frames };
}

async function runBatches(token: number, signal: AbortSignal, provider: ProviderConfig): Promise<void> {
  let firstError = "";
  try {
    for (let batchIndex = 0; batchIndex < AI_SPRITE_BATCHES.length; batchIndex += 1) {
      const batch = AI_SPRITE_BATCHES[batchIndex];
      if (token !== runToken) return;
      task.progress = { done: batchFrames.size, total: AI_SPRITE_BATCHES.length, label: `${batch.label} · 生成中` };
      notify();
      let lastError = "";
      let succeeded = false;
      let hardStop = false;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const outcome = await callBatchAuto(token, signal, provider, batch);
        if (token !== runToken) return;
        if (outcome.ok) {
          batchFrames.set(batch.id, outcome.frames);
          succeeded = true;
          break;
        }
        if (outcome.cancelled) return;
        lastError = outcome.error;
        if (!outcome.retryable) {
          hardStop = true;
          break;
        }
        if (attempt === 0) {
          task.progress = { done: batchFrames.size, total: AI_SPRITE_BATCHES.length, label: `${batch.label} · 自动重试 1 次` };
          notify();
          await sleep(350);
        }
      }
      if (!succeeded) {
        if (hardStop) {
          // 401/404/格式错误这类硬错误：后面的批次不用再撞同一个墙；
          // 全部留给用户手动重试（每次 +1 次明确调用）。
          task.failedBatches = Array.from(
            new Set([...task.failedBatches, ...AI_SPRITE_BATCHES.slice(batchIndex).map((item) => item.id)]),
          );
          task.stage = "failed";
          task.error = lastError;
          task.progress = {
            done: batchFrames.size,
            total: AI_SPRITE_BATCHES.length,
            label: `生成中止：${batch.label}`,
          };
          notify();
          return;
        }
        if (!task.failedBatches.includes(batch.id)) task.failedBatches.push(batch.id);
        if (!firstError) firstError = lastError || `${batch.label} 生成失败`;
      }
    }
    if (token !== runToken) return;
    if (task.failedBatches.length > 0) {
      task.stage = "failed";
      task.error = firstError;
      task.progress = {
        done: batchFrames.size,
        total: AI_SPRITE_BATCHES.length,
        label: `有 ${task.failedBatches.length} 批未完成，等待重试`,
      };
      notify();
      return;
    }
    await finalizeSuccess(token, provider);
  } catch (error) {
    if (token !== runToken) return;
    task.stage = "failed";
    task.error = `生成异常：${String(error).slice(0, 200)}`;
    notify();
  }
}

async function runManualRetry(
  token: number,
  signal: AbortSignal,
  provider: ProviderConfig,
  batchId: AiSpriteBatchId,
): Promise<void> {
  try {
    const batch = aiSpriteBatch(batchId);
    // 手动重试：明确的一次调用，不占 autoCalls 自动预算
    task.usedCalls += 1;
    notify();
    const response = await requestAiImage({
      provider: provider.provider,
      baseUrl: provider.baseUrl,
      model: provider.model,
      apiKey: provider.apiKey,
      prompt: batch.prompt,
      image: characterBuffer!,
      signal,
    });
    if (token !== runToken) return;
    if (!response.ok) {
      if (response.cancelled) return;
      task.stage = "failed";
      task.error = response.error;
      task.progress = { done: batchFrames.size, total: AI_SPRITE_BATCHES.length, label: `${batch.label} · 重试仍失败` };
      notify();
      return;
    }
    const prepared = prepareAnimationGrid(response.images[0]);
    if (!prepared.ok) {
      task.stage = "failed";
      task.error = `${batch.label}：${prepared.error}`;
      notify();
      return;
    }
    batchFrames.set(batch.id, prepared.frames);
    task.failedBatches = task.failedBatches.filter((id) => id !== batchId);
    if (task.failedBatches.length > 0) {
      task.stage = "failed";
      task.error = `还有 ${task.failedBatches.length} 批未完成，请重试「${aiSpriteBatch(task.failedBatches[0]).label}」`;
      task.progress = {
        done: batchFrames.size,
        total: AI_SPRITE_BATCHES.length,
        label: `还有 ${task.failedBatches.length} 批未完成`,
      };
      notify();
      return;
    }
    await finalizeSuccess(token, provider);
  } catch (error) {
    if (token !== runToken) return;
    task.stage = "failed";
    task.error = `重试异常：${String(error).slice(0, 200)}`;
    notify();
  }
}

async function finalizeSuccess(token: number, provider: ProviderConfig): Promise<void> {
  if (token !== runToken) return;
  const ordered = AI_SPRITE_BATCHES.flatMap((batch) => batchFrames.get(batch.id) ?? []);
  if (ordered.length !== AI_SPRITE_WIDTH / AI_SPRITE_CELL * (AI_SPRITE_HEIGHT / AI_SPRITE_CELL)) {
    task.stage = "failed";
    task.error = `帧数不完整：需要 20 帧，实际 ${ordered.length} 帧，请重试失败批次`;
    task.failedBatches = AI_SPRITE_BATCHES.filter((b) => !batchFrames.has(b.id)).map((b) => b.id);
    notify();
    return;
  }
  const composed = composeSpriteSheet(ordered);
  if (!composed.ok) {
    task.stage = "failed";
    task.error = `拼图失败：${composed.error}`;
    task.failedBatches = [];
    notify();
    return;
  }
  mkdirSync(tempDir(), { recursive: true });
  writeFileSync(tempSpritePath(), composed.png);
  const validation = importSpriteSheet(tempSpritePath(), "ai-check", "AI check", DEFAULT_IMPORTED_LINES);
  if (!validation.ok) {
    task.stage = "failed";
    task.error = `雪碧图没通过现有导入器校验：${validation.error}`;
    task.failedBatches = [];
    notify();
    return;
  }
  if (!characterBuffer || !task.sourceKind) {
    task.stage = "failed";
    task.error = "角色参考图丢失，请重新开始";
    notify();
    return;
  }
  try {
    const previous = readResultMeta();
    mkdirSync(currentDir(), { recursive: true });
    writeFileSync(currentSpritePath(), composed.png);
    writeFileSync(currentCharacterPath(), characterBuffer);
    const createdAt = new Date().toISOString();
    const meta: InternalResultMeta = {
      createdAt,
      model: provider.model,
      sourceKind: task.sourceKind,
      width: AI_SPRITE_WIDTH,
      height: AI_SPRITE_HEIGHT,
      exportDir: previous?.exportDir ?? null,
    };
    writeFileSync(metaPath(), JSON.stringify(meta, null, 2), "utf8");
    lastResult = {
      createdAt,
      model: provider.model,
      sourceKind: task.sourceKind,
      width: AI_SPRITE_WIDTH,
      height: AI_SPRITE_HEIGHT,
    };
    task.stage = "ready";
    task.error = null;
    task.failedBatches = [];
    task.progress = { done: 5, total: 5, label: "雪碧图生成完成" };
    clearTemp();
    clearBuffers();
    notify();
    console.log("[ai-sprite] 雪碧图已通过校验并保存为最近成功结果");
  } catch (error) {
    task.stage = "failed";
    task.error = `保存结果失败：${String(error).slice(0, 200)}`;
    notify();
  }
}
