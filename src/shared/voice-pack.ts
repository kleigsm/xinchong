/**
 * 台词声音包（P2-9）的格式、合规字段与校验。
 *
 * 全是**纯函数**：解析 voice-pack.json、检查哈希/文件名/大小限制。
 * 不碰 fs、不碰 Electron，坏路径/缺字段/越权声明这些分支用单测覆盖；
 * 真正的读写和复制在 `src/main/voice-store.ts`。
 *
 * 格式与合规说明见 `docs/specs/voice/voice-pack-format.md`。
 */

export const VOICE_PACK_FORMAT = "xinchong-voice-pack";
export const VOICE_PACK_VERSION = 1;
export const VOICE_PACK_MANIFEST_FILE = "voice-pack.json";

export const MAX_VOICE_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_VOICE_PACK_BYTES = 40 * 1024 * 1024;
export const MAX_VOICE_PACK_ENTRIES = 200;

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,38}$/;
const VOICE_KEY_PATTERN = /^[0-9a-f]{8}$/;
const AUDIO_EXTENSION = /\.(ogg|wav|mp3)$/i;

/** 目前只允许「自己的录音」这一种授权来源（D-009 / D-010） */
export type VoiceAuthorizationType = "self-recorded";

export interface VoicePackAuthorization {
  type: VoiceAuthorizationType;
  /** 权利人姓名 / 昵称（必须声明是谁的声音） */
  holder: string;
  /** 用户的授权声明（保存在包里，便于追溯） */
  statement: string;
  /** 必须显式为 true，缺省不算 */
  confirmed: true;
}

export interface VoicePackManifest {
  format: typeof VOICE_PACK_FORMAT;
  version: typeof VOICE_PACK_VERSION;
  /** 小写字母 / 数字 / 短横线，导入后作为目录名 */
  id: string;
  /** 显示名（最多 40 字） */
  name: string;
  /** 音色说明（最多 40 字） */
  voice: string;
  /** 许可/授权说明（最多 120 字） */
  license: string;
  authorization: VoicePackAuthorization;
  /** 台词哈希（sha1(trim(text))[:8]）→ 音频文件名 */
  files: Record<string, string>;
}

export type VoicePackParseResult =
  | { ok: true; manifest: VoicePackManifest }
  | { ok: false; error: string };

/** 文件名必须是「纯文件名」：相对、无 `..`、只能是音频扩展名 */
export function checkVoiceFileName(name: unknown): string | null {
  if (typeof name !== "string" || !name.trim()) return "文件名不能为空";
  const file = name.trim();

  if (file.includes("..")) return `文件路径不能包含 ..：${file}`;
  if (file.startsWith("/") || file.startsWith("\\") || /^[a-zA-Z]:/.test(file)) {
    return `必须是相对路径：${file}`;
  }
  if (file.includes("/") || file.includes("\\")) return `只能放在声音包目录根下：${file}`;
  if (!AUDIO_EXTENSION.test(file)) return `只支持 .ogg / .wav / .mp3：${file}`;
  if (file.length > 128) return `文件名太长：${file.slice(0, 20)}…`;

  return null;
}

/** 解析 voice-pack.json；报错要具体到能照着改 */
export function parseVoicePackManifest(raw: string): VoicePackParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, error: "voice-pack.json 读不出来（不是合法 JSON）" };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "voice-pack.json 必须是对象" };
  }

  const root = parsed as Record<string, unknown>;

  if (root.format !== VOICE_PACK_FORMAT) {
    return { ok: false, error: `voice-pack.json 的 format 必须是 ${VOICE_PACK_FORMAT}` };
  }
  if (root.version !== VOICE_PACK_VERSION) {
    return { ok: false, error: `voice-pack.json 的 version 必须是 ${VOICE_PACK_VERSION}` };
  }

  const id = typeof root.id === "string" ? root.id.trim() : "";
  if (!id) return { ok: false, error: "voice-pack.json 缺少 id" };
  if (!ID_PATTERN.test(id)) {
    return { ok: false, error: "id 只能用小写字母、数字和短横线（最长 39 个字符）" };
  }

  const name = typeof root.name === "string" ? root.name.trim() : "";
  if (!name) return { ok: false, error: "voice-pack.json 缺少 name" };
  if (name.length > 40) return { ok: false, error: "name 太长（最多 40 个字）" };

  const voice = typeof root.voice === "string" ? root.voice.trim() : "";
  if (!voice) return { ok: false, error: "voice-pack.json 缺少 voice（音色说明）" };
  if (voice.length > 40) return { ok: false, error: "voice 太长（最多 40 个字）" };

  const license = typeof root.license === "string" ? root.license.trim() : "";
  if (!license) return { ok: false, error: "voice-pack.json 缺少 license（授权/许可说明）" };
  if (license.length > 120) return { ok: false, error: "license 太长（最多 120 个字）" };

  if (!root.authorization || typeof root.authorization !== "object" || Array.isArray(root.authorization)) {
    return { ok: false, error: "voice-pack.json 缺少 authorization（授权声明）" };
  }
  const auth = root.authorization as Record<string, unknown>;
  const type = typeof auth.type === "string" ? auth.type.trim() : "";
  if (type !== "self-recorded") {
    return {
      ok: false,
      error: "authorization.type 只能是 self-recorded：只允许导入你本人的录音，不允许克隆他人声音",
    };
  }
  const holder = typeof auth.holder === "string" ? auth.holder.trim() : "";
  if (!holder) return { ok: false, error: "authorization.holder 不能为空（权利人姓名或昵称）" };
  if (holder.length > 60) return { ok: false, error: "authorization.holder 太长（最多 60 个字）" };
  if (auth.confirmed !== true) {
    return { ok: false, error: "authorization.confirmed 必须为 true（需确认这是本人录音并拥有使用权）" };
  }
  const statement = typeof auth.statement === "string" ? auth.statement.trim() : "";
  if (!statement) return { ok: false, error: "authorization.statement 不能为空（授权声明）" };
  if (statement.length > 200) return { ok: false, error: "authorization.statement 太长（最多 200 个字）" };

  if (!root.files || typeof root.files !== "object" || Array.isArray(root.files)) {
    return { ok: false, error: "voice-pack.json 缺少 files（台词哈希 → 音频文件）" };
  }
  const entries = Object.entries(root.files as Record<string, unknown>);
  if (entries.length === 0) return { ok: false, error: "files 至少要包含一条录音" };
  if (entries.length > MAX_VOICE_PACK_ENTRIES) {
    return { ok: false, error: `files 条目太多（最多 ${MAX_VOICE_PACK_ENTRIES} 条）` };
  }

  const files: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (!VOICE_KEY_PATTERN.test(key)) {
      return {
        ok: false,
        error: `台词哈希不对：${key}（应为 sha1(trim(台词)) 前 8 位小写十六进制）`,
      };
    }
    const problem = checkVoiceFileName(value);
    if (problem) return { ok: false, error: problem };
    files[key] = String(value).trim();
  }

  return {
    ok: true,
    manifest: {
      format: VOICE_PACK_FORMAT,
      version: VOICE_PACK_VERSION,
      id,
      name,
      voice,
      license,
      authorization: { type: "self-recorded", holder, statement, confirmed: true },
      files,
    },
  };
}

/** 包里引用到的唯一音频文件 */
export function manifestVoiceFiles(manifest: Pick<VoicePackManifest, "files">): string[] {
  return [...new Set(Object.values(manifest.files))];
}

/** 总大小是否超标（只在复制前做一次粗筛） */
export function checkVoicePackBytes(totalBytes: number): string | null {
  if (totalBytes > MAX_VOICE_PACK_BYTES) {
    return `声音包太大（${(totalBytes / 1024 / 1024).toFixed(1)} MB，上限 ${MAX_VOICE_PACK_BYTES / 1024 / 1024} MB）`;
  }
  return null;
}
