import { app, dialog, screen } from "electron";
import type { BrowserWindow } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, cpus, totalmem, release } from "node:os";
import { dirname, join } from "node:path";
import { getSettings } from "./store";
import { readCrashLog } from "./crash-log";
import { redactSettings, redactText } from "./redact";
import { createZip, type ZipEntry } from "./zip";

/**
 * 诊断包（P2-15 b）。
 *
 * 用户反馈问题时，让他点一下「导出诊断包」，就能拿到一个自包含的 zip：
 *
 *   xinchong-diagnostics-20261209-2230.zip
 *   ├── system-info.txt   版本 / 平台 / CPU / 内存 / 显示器 / 资源占用
 *   ├── settings.json     脱敏后的设置（去掉 key/token/secret 字段）
 *   ├── main.log          运行日志（可能没有：用户关掉了日志开关）
 *   └── crashes.log       崩溃记录（可能没有：没崩过）
 *
 * **脱敏是硬要求**：家目录 → %USER%，`sk-` Key → [REDACTED-KEY]，
 * 聊天 Key 本来就不在 settings.json 里（单独用 safeStorage 存），这里再兜一层。
 */

export interface BundleResult {
  path: string;
  bytes: number;
  entries: string[];
}

function systemInfoText(): string {
  const display = screen.getPrimaryDisplay();
  const cpuList = cpus();
  const lines = [
    `芯宠诊断包`,
    `生成时间：${new Date().toISOString()}`,
    ``,
    `[版本]`,
    `app=${app.getVersion()}`,
    `electron=${process.versions.electron}`,
    `chrome=${process.versions.chrome}`,
    `node=${process.versions.node}`,
    `packaged=${app.isPackaged}`,
    ``,
    `[系统]`,
    `platform=${process.platform}-${process.arch}`,
    `os=${release()}`,
    `cpu=${cpuList[0]?.model?.trim() ?? "unknown"} × ${cpuList.length}`,
    `memory=${Math.round(totalmem() / 1024 / 1024)} MB`,
    `display=${display.size.width}x${display.size.height} @${display.scaleFactor}x`,
    `locale=${app.getLocale()}`,
    ``,
    `[路径]`,
    `userData=${app.getPath("userData")}`,
    `exe=${process.execPath}`,
  ];
  return lines.join("\n");
}

function readIfExists(path: string): string | null {
  try {
    if (!existsSync(path)) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** 组装条目（不落盘，方便单测/预览） */
export function buildDiagnosticEntries(): ZipEntry[] {
  const context = { home: homedir(), user: process.env.USERNAME ?? "" };
  const userData = app.getPath("userData");
  const entries: ZipEntry[] = [];

  entries.push({
    name: "system-info.txt",
    data: Buffer.from(redactText(systemInfoText(), context), "utf8"),
  });

  const settings = redactSettings(getSettings() as unknown as Record<string, unknown>);
  entries.push({
    name: "settings.json",
    data: Buffer.from(redactText(JSON.stringify(settings, null, 2), context), "utf8"),
  });

  const mainLog = readIfExists(join(userData, "main.log"));
  if (mainLog) {
    entries.push({ name: "main.log", data: Buffer.from(redactText(mainLog, context), "utf8") });
  }
  // BUG-033：日志轮转后的上一代也带上，太长的排障现场不至于丢上下文
  const previousLog = readIfExists(join(userData, "main.log.1"));
  if (previousLog) {
    entries.push({ name: "main.log.1", data: Buffer.from(redactText(previousLog, context), "utf8") });
  }

  const crashes = readCrashLog();
  if (crashes) {
    entries.push({
      name: "crashes.log",
      data: Buffer.from(redactText(crashes, context), "utf8"),
    });
  }

  return entries;
}

/** 文件名带时间戳，连续导出不会互相覆盖 */
export function defaultBundleName(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `xinchong-diagnostics-${stamp}.zip`;
}

/**
 * 弹保存框并写文件。返回 null 表示用户取消。
 * 取消不算错误——用户点「取消」是正常操作。
 */
export async function exportDiagnosticBundle(win?: BrowserWindow | null): Promise<BundleResult | null> {
  const entries = buildDiagnosticEntries();
  const buffer = createZip(entries);

  const options = {
    title: "导出诊断包",
    defaultPath: join(app.getPath("downloads"), defaultBundleName()),
    filters: [{ name: "Zip", extensions: ["zip"] }],
  };
  // 有窗口就以它为父窗口（模态感更自然），没有就纯对话框
  const result = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options));

  if (result.canceled || !result.filePath) return null;

  mkdirSync(dirname(result.filePath), { recursive: true });
  writeFileSync(result.filePath, buffer);
  console.log(`[diagnostics] 已导出 ${result.filePath}（${buffer.length} 字节，${entries.length} 个文件）`);

  return {
    path: result.filePath,
    bytes: buffer.length,
    entries: entries.map((entry) => entry.name),
  };
}
