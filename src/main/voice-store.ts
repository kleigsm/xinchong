import { app } from "electron";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, extname, join } from "node:path";
import {
  checkVoicePackBytes,
  manifestVoiceFiles,
  MAX_VOICE_FILE_BYTES,
  parseVoicePackManifest,
  VOICE_PACK_MANIFEST_FILE,
  type VoicePackManifest,
} from "../shared/voice-pack";
import type { VoiceImportResult, VoicePackInfo } from "../shared/settings-api";

/**
 * 用户导入的台词声音包（P2-9）。
 *
 * 目录：`%APPDATA%/xinchong/voice-packs/<包id>/`
 * 包内：`voice-pack.json` + 根目录下若干音频 + 可选 `LICENSE.md`
 *
 * 和音效包（P2-11）一样，文件只存在用户目录，不参与打包；
 * 但声音包是一次性校验（不需要渲染层解码测时长），导入即完成复制。
 */

const STAGING_PREFIX = ".staging-";

export function voicePacksDir(): string {
  return join(app.getPath("userData"), "voice-packs");
}

function stagingDir(token: string): string {
  return join(voicePacksDir(), `${STAGING_PREFIX}${token}`);
}

function mimeOf(file: string): string {
  switch (extname(file).toLowerCase()) {
    case ".wav":
      return "audio/wav";
    case ".mp3":
      return "audio/mpeg";
    default:
      return "audio/ogg";
  }
}

function readManifestAt(dir: string): VoicePackManifest | null {
  const file = join(dir, VOICE_PACK_MANIFEST_FILE);
  if (!existsSync(file)) return null;
  try {
    const result = parseVoicePackManifest(readFileSync(file, "utf8"));
    return result.ok ? result.manifest : null;
  } catch {
    return null;
  }
}

function packBytes(manifest: VoicePackManifest): number {
  let total = 0;
  for (const file of manifestVoiceFiles(manifest)) {
    try {
      total += statSync(join(voicePacksDir(), manifest.id, file)).size;
    } catch {
      // 文件被外部删掉时列表不失败，大小按实际存在的算
    }
  }
  return total;
}

function toInfo(manifest: VoicePackManifest): VoicePackInfo {
  return {
    id: manifest.id,
    name: manifest.name,
    voice: manifest.voice,
    license: manifest.license,
    authorizationHolder: manifest.authorization.holder,
    bytes: packBytes(manifest),
    lines: Object.keys(manifest.files).length,
  };
}

export function listVoicePacks(): VoicePackInfo[] {
  const dir = voicePacksDir();
  if (!existsSync(dir)) return [];

  const packs: VoicePackInfo[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(STAGING_PREFIX)) continue;
    const manifest = readManifestAt(join(dir, entry.name));
    if (!manifest || manifest.id !== entry.name) continue;
    packs.push(toInfo(manifest));
  }
  return packs.sort((a, b) => a.name.localeCompare(b.name, "zh"));
}

export function findVoicePack(id: string): VoicePackInfo | null {
  return listVoicePacks().find((pack) => pack.id === id) ?? null;
}

/** 当前包的哈希 → 文件映射（只给渲染层白名单，不暴露目录） */
export function voicePackFiles(id: string): Record<string, string> | null {
  if (!isSafeVoicePackId(id)) return null;
  const manifest = readManifestAt(join(voicePacksDir(), id));
  if (!manifest || manifest.id !== id) return null;
  return { ...manifest.files };
}

/** 读取 manifest 里声明的某条录音，返回 data URL */
export function readVoiceFile(id: string, key: string): string | null {
  if (!isSafeVoicePackId(id) || !/^[0-9a-f]{8}$/.test(key)) return null;
  const manifest = readManifestAt(join(voicePacksDir(), id));
  if (!manifest || manifest.id !== id) return null;

  const file = manifest.files[key];
  if (!file) return null;
  try {
    const data = readFileSync(join(voicePacksDir(), id, file));
    return `data:${mimeOf(file)};base64,${data.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * 导入声音包（一步完成：校验 → 复制到 staging → 转正）。
 *
 * 授权字段是硬性要求：manifest 里不是 self-recorded / confirmed !== true 一律拒绝，
 * UI 还有一道「本人录音、未克隆他人」的勾选（第二道闸）。
 */
export function importVoicePack(sourceDir: string): VoiceImportResult {
  if (!sourceDir || !existsSync(sourceDir)) return { ok: false, error: "这个文件夹不存在" };

  let sourceIsDir = false;
  try {
    sourceIsDir = statSync(sourceDir).isDirectory();
  } catch {
    return { ok: false, error: "这个文件夹读不出来" };
  }
  if (!sourceIsDir) return { ok: false, error: "请选择一个文件夹（里面要有 voice-pack.json）" };

  const manifestFile = join(sourceDir, VOICE_PACK_MANIFEST_FILE);
  if (!existsSync(manifestFile)) {
    return { ok: false, error: "文件夹里没有 voice-pack.json（声音包说明文件）" };
  }

  let parsed;
  try {
    parsed = parseVoicePackManifest(readFileSync(manifestFile, "utf8"));
  } catch (error) {
    return { ok: false, error: `voice-pack.json 读不出来：${String(error).slice(0, 80)}` };
  }
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const manifest = parsed.manifest;
  if (existsSync(join(voicePacksDir(), manifest.id))) {
    return { ok: false, error: `已经有同名的声音包（${manifest.id}），先删掉再导入` };
  }

  const files = manifestVoiceFiles(manifest);
  let total = 0;
  for (const file of files) {
    const full = join(sourceDir, file);
    let size = 0;
    try {
      const info = statSync(full);
      if (!info.isFile()) return { ok: false, error: `${file} 不是文件` };
      size = info.size;
    } catch {
      return { ok: false, error: `找不到音频文件：${file}` };
    }
    if (size === 0) return { ok: false, error: `${file} 是空文件` };
    if (size > MAX_VOICE_FILE_BYTES) {
      return {
        ok: false,
        error: `${file} 超过 ${MAX_VOICE_FILE_BYTES / 1024 / 1024} MB（${(size / 1024 / 1024).toFixed(1)} MB）`,
      };
    }
    total += size;
  }
  const tooBig = checkVoicePackBytes(total);
  if (tooBig) return { ok: false, error: tooBig };

  const token = randomUUID();
  const staging = stagingDir(token);
  try {
    mkdirSync(staging, { recursive: true });
    cpSync(manifestFile, join(staging, VOICE_PACK_MANIFEST_FILE));
    for (const file of files) cpSync(join(sourceDir, file), join(staging, file));
    const license = join(sourceDir, "LICENSE.md");
    if (existsSync(license)) cpSync(license, join(staging, "LICENSE.md"));
    renameSync(staging, join(voicePacksDir(), manifest.id));
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    return { ok: false, error: `复制失败：${String(error).slice(0, 80)}` };
  }

  console.log(
    `[voice-pack] 已导入 ${manifest.id}（${Object.keys(manifest.files).length} 条，${(total / 1024).toFixed(1)} KB）`,
  );
  return { ok: true, id: manifest.id, packs: listVoicePacks() };
}

export function removeVoicePack(id: string): VoicePackInfo[] {
  if (!isSafeVoicePackId(id)) return listVoicePacks();
  const dir = join(voicePacksDir(), id);
  if (existsSync(dir)) {
    rmSync(dir, { recursive: true, force: true });
    console.log(`[voice-pack] 已删除 ${id}`);
  }
  return listVoicePacks();
}

/** 隐私页「清除全部 / 导入的声音包」用 */
export function removeAllVoicePacks(): void {
  rmSync(voicePacksDir(), { recursive: true, force: true });
}

/** 目录名是否安全（IPC 参数不可信） */
export function isSafeVoicePackId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,38}$/.test(id) && basename(id) === id;
}
