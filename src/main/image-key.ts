import { app, safeStorage } from "electron";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 图像 API Key 的安全存储（AI 雪碧图工作流）。
 *
 * 与聊天用的 DeepSeek Key 完全独立：单独文件 image-key.bin、单独 DPAPI 密文字段，
 * 不进 settings.json / 日志 / 诊断包。清掉它不影响聊天 Key，反之亦然。
 */

const KEY_FILE = "image-key.bin";

function keyPath(): string {
  return join(app.getPath("userData"), KEY_FILE);
}

export function isImageEncryptionAvailable(): boolean {
  return safeStorage.isEncryptionAvailable();
}

export function hasImageKey(): boolean {
  return existsSync(keyPath());
}

export function saveImageKey(rawKey: string): { ok: boolean; error?: string } {
  const key = rawKey.trim();
  if (!key) return { ok: false, error: "图像 API Key 不能为空" };
  if (!isImageEncryptionAvailable()) {
    return { ok: false, error: "系统加密不可用，无法安全保存 Key（请检查 Windows 账户设置）" };
  }
  try {
    const dir = app.getPath("userData");
    mkdirSync(dir, { recursive: true });
    writeFileSync(keyPath(), safeStorage.encryptString(key));
    console.log("[ai-sprite] 图像 API Key 已加密保存");
    return { ok: true };
  } catch (error) {
    console.error(`[ai-sprite] 保存图像 API Key 失败: ${String(error)}`);
    return { ok: false, error: String(error) };
  }
}

export function loadImageKey(): string | null {
  if (!existsSync(keyPath())) return null;
  try {
    return safeStorage.decryptString(readFileSync(keyPath()));
  } catch (error) {
    // 不把密文/异常内容写进日志
    console.warn("[ai-sprite] 图像 API Key 解密失败（可能是换了 Windows 账户或密文损坏）");
    return null;
  }
}

export function clearImageKey(): boolean {
  if (!existsSync(keyPath())) return false;
  rmSync(keyPath(), { force: true });
  console.log("[ai-sprite] 图像 API Key 已清除");
  return true;
}

/** 只显示尾部几位，用于界面确认「填的是哪把 Key」 */
export function maskImageKey(key: string): string {
  if (key.length <= 8) return "****";
  return `${key.slice(0, 3)}…${key.slice(-4)}`;
}
