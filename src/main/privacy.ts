import { app } from "electron";
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import type { Dirent } from "node:fs";
import { join } from "node:path";
import type {
  PrivacyClearResult,
  PrivacyClearTarget,
  PrivacyItem,
  PrivacyItemId,
  PrivacyReport,
} from "../shared/privacy";
import { sumBytes } from "../shared/privacy";
import { clearChatKey, hasChatKey, isEncryptionAvailable } from "./chat-key";
import { clearChats } from "./chat-store";
import { listPetIds, removePet } from "./pet-store";
import { getSettings, resetAllSettings, updateSettings } from "./store";
import { removeAllVoicePacks } from "./voice-store";
import { clearImageKey, hasImageKey as hasStoredImageKey } from "./image-key";
import { aiImageHost } from "../shared/ai-sprite";
import { clearAiSpriteData } from "./ai-sprite";

/**
 * 隐私页的数据清点与清除（P1-13）。
 *
 * 设计原则：**清单必须来自真实文件系统**，不能是写死的文案。
 * 用户在设置里看到的每一项，都是刚刚 scan 出来的；
 * 点了「清除」之后重新 scan，数字会真的变小——这样"隐私承诺"才是可验证的。
 *
 * 只读不写，除了 clearPrivacyData 里的删除。
 */

/** 能解释的条目；不在这张表里的顶层文件/目录统一归到「其它运行时文件」 */
const KNOWN_ENTRIES = new Set([
  "settings.json",
  "pets",
  "voice-packs",
  "chat-key.bin",
  "image-key.bin",
  "ai-sprites",
  "chats.json",
  "main.log",
  "main.log.1",
]);

const MAX_DEPTH = 8;
/**
 * 单个目录最多数这么多文件。
 *
 * ⚠️ 踩过的坑：第一版把整棵 userData 树递归数了一遍（包括 Electron 的 Cache/GPUCache），
 * 真实机器上几万个文件 + 同步 fs，主进程直接卡死，连设置窗口都不响应。
 * 产品红线是「不能卡顿」，所以现在只精算用户数据，缓存目录一概不深扫。
 */
const MAX_FILES = 2000;

/** 统计一个文件或目录占多少字节、多少个文件（读不到就跳过，不抛错） */
function measure(target: string, maxFiles = MAX_FILES): { bytes: number; files: number } {
  if (!existsSync(target)) return { bytes: 0, files: 0 };

  let bytes = 0;
  let files = 0;
  let stopped = false;

  const visit = (current: string, depth: number): void => {
    if (stopped || depth > MAX_DEPTH) return;

    let entries: Dirent[];
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (files >= maxFiles) {
        stopped = true;
        return;
      }
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        visit(full, depth + 1);
      } else if (entry.isFile()) {
        try {
          bytes += statSync(full).size;
          files += 1;
        } catch {
          // 文件刚好被删/被占用：跳过，不影响清点
        }
      }
    }
  };

  try {
    const info = statSync(target);
    if (info.isFile()) return { bytes: info.size, files: 1 };
  } catch {
    return { bytes: 0, files: 0 };
  }

  visit(target, 0);
  return { bytes, files };
}

/**
 * userData 里除已知条目之外还有几项（Electron 自己的缓存目录）。
 *
 * 只数顶层、不往下走，理由见 MAX_FILES 的注释：深扫会卡住主进程。
 * 隐私页对这项不显示大小，只显示「由 Electron 管理」。
 */
function countRuntimeEntries(userData: string): number {
  try {
    return readdirSync(userData, { withFileTypes: true }).filter(
      (entry) => !KNOWN_ENTRIES.has(entry.name),
    ).length;
  } catch {
    return 0;
  }
}

function item(
  userData: string,
  id: PrivacyItemId,
  label: string,
  what: string,
  relativePath: string,
  clearable: boolean,
): PrivacyItem {
  // 运行时缓存只数顶层项目，不统计大小（深扫会卡住主进程）
  if (relativePath === ".") {
    const count = countRuntimeEntries(userData);
    return {
      id,
      label,
      what,
      path: relativePath,
      exists: count > 0,
      bytes: 0,
      files: count,
      clearable,
    };
  }

  const target = join(userData, relativePath);
  const { bytes, files } = measure(target);

  return {
    id,
    label,
    what,
    path: relativePath,
    exists: existsSync(target),
    bytes,
    files,
    clearable,
  };
}

/** 清点当前本机数据，供隐私页展示 */
export function collectPrivacyReport(): PrivacyReport {
  const userData = app.getPath("userData");
  const settings = getSettings();

  const items: PrivacyItem[] = [
    item(
      userData,
      "settings",
      "设置",
      "性格、音量、外观、行为、勿扰等开关；不含聊天 Key",
      "settings.json",
      false,
    ),
    item(
      userData,
      "pets",
      "我导入的角色",
      "你导入的立绘 / 雪碧图和角色配置，只在本地读取",
      "pets",
      true,
    ),
    item(
      userData,
      "voice-packs",
      "我导入的声音包",
      "你自己的台词录音和 voice-pack.json 授权声明，只在本机使用；不做声音克隆",
      "voice-packs",
      true,
    ),
    item(
      userData,
      "chat-key",
      "聊天 API Key",
      "你自己填的 DeepSeek Key，用 Windows 系统加密（DPAPI）保存",
      "chat-key.bin",
      true,
    ),
    item(
      userData,
      "image-key",
      "图像 API Key",
      "你为 AI 雪碧图配置的图像服务 Key，用 Windows DPAPI 加密保存；与聊天 Key 分开",
      "image-key.bin",
      true,
    ),
    item(
      userData,
      "ai-sprites",
      "AI 生成的角色图",
      "AI 雪碧图最近一次成功结果：透明角色参考立绘、雪碧图与少量元信息；不含原始照片",
      "ai-sprites",
      true,
    ),
    item(
      userData,
      "chats",
      "对话记录",
      "你和桌宠聊过的内容，按形象分开保存在本地；可在「聊天」页清空",
      "chats.json",
      true,
    ),
    item(
      userData,
      "logs",
      "运行日志",
      "排错用；可能包含本机路径，不含对话内容",
      "main.log",
      true,
    ),
    item(
      userData,
      "runtime",
      "其它运行时文件",
      "Electron 自带的缓存（字体、GPU、会话等），不含你的内容；不统计大小",
      ".",
      false,
    ),
  ];

  // BUG-033：main.log 会轮转到 main.log.1；日志这一项把两代一起统计（清除也会删两代）
  const logsItem = items.find((entry) => entry.id === "logs");
  if (logsItem) {
    const rotated = measure(join(userData, "main.log.1"));
    logsItem.bytes += rotated.bytes;
    logsItem.files += rotated.files;
    logsItem.exists = logsItem.exists || rotated.files > 0;
  }

  return {
    appName: "芯宠",
    userDataPath: userData,
    totalBytes: sumBytes(items),
    items,
    hasKey: hasChatKey(),
    hasImageKey: hasStoredImageKey(),
    imageProviderHost: aiImageHost(settings.aiImageBaseUrl),
    hasAiSpriteResult: existsSync(join(userData, "ai-sprites", "current", "sprite.png")),
    encryptionAvailable: isEncryptionAvailable(),
    logsEnabled: settings.privacyLogs !== false,
    packaged: app.isPackaged,
  };
}

function removeLogs(userData: string): void {
  for (const name of ["main.log", "main.log.1"]) {
    try {
      rmSync(join(userData, name), { force: true });
    } catch (error) {
      console.warn(`[privacy] 删除 ${name} 失败: ${String(error)}`);
    }
  }
}

function removeAllPets(): void {
  for (const id of listPetIds()) {
    removePet(id);
  }
  // 角色文件没了，别让下次启动还去找那个 id
  if (getSettings().activePetId) updateSettings({ activePetId: null });
}

/**
 * 清除本机数据。
 *
 * all = 聊天 Key + 导入的角色 + 运行日志 + 设置（恢复出厂）。
 * Electron 自己的缓存不在这里删：运行中删缓存目录不安全，界面上已如实标注。
 */
export function clearPrivacyData(target: PrivacyClearTarget): PrivacyClearResult {
  const userData = app.getPath("userData");
  const cleared: PrivacyItemId[] = [];

  if (target === "chat-key" || target === "all") {
    if (clearChatKey()) cleared.push("chat-key");
  }

  if (target === "image-key" || target === "all") {
    if (clearImageKey()) cleared.push("image-key");
  }

  if (target === "ai-sprites" || target === "all") {
    clearAiSpriteData();
    cleared.push("ai-sprites");
  }

  // 对话记录也属于"聊天"这一块：一键清除要一起带走（P2-10）
  if (target === "chats" || target === "all") {
    clearChats();
    cleared.push("chats");
  }

  if (target === "pets" || target === "all") {
    removeAllPets();
    cleared.push("pets");
  }

  if (target === "voice-packs" || target === "all") {
    try {
      removeAllVoicePacks();
    } catch (error) {
      console.warn(`[privacy] 删除 voice-packs 失败：${String(error)}`);
    }
    if (getSettings().voicePack) updateSettings({ voicePack: null });
    cleared.push("voice-packs");
  }

  if (target === "logs" || target === "all") {
    removeLogs(userData);
    cleared.push("logs");
  }

  if (target === "all") {
    resetAllSettings();
    cleared.push("settings");
  }

  console.log(`[privacy] 已清除 ${cleared.join(", ") || "(没有可删的)"}`);

  return {
    ok: true,
    cleared,
    leftoverBytes: collectPrivacyReport().totalBytes,
  };
}
