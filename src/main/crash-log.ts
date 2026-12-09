import { app } from "electron";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 崩溃日志（P2-15）。
 *
 * 和 `logging.ts` 的 main.log 分开，理由有三：
 * 1. **不能被「记录运行日志」开关关掉**：崩溃记录是排障的最低要求，用户关掉普通日志也要留
 * 2. **格式面向排查**：每一条都带时间、版本、平台、原因、堆栈，一眼能定位
 * 3. **有界**：超过上限自动轮转成 crashes.log.1，不会越滚越大
 *
 * 注意：这里的文件是**原文**（含本机路径）。脱敏发生在导出诊断包的那一步
 * （见 diagnostic-bundle.ts），本地文件保持原样才好排查。
 */

/** 单个文件上限：超过就轮转，避免长跑用户的日志无限增长 */
const MAX_BYTES = 256 * 1024;

export function crashLogPath(): string {
  return join(app.getPath("userData"), "crashes.log");
}

export function readCrashLog(): string {
  try {
    const path = crashLogPath();
    if (!existsSync(path)) return "";
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/** 写一条崩溃记录；任何异常都吞掉，排障代码本身不能把程序搞崩 */
function record(kind: string, detail: string): void {
  try {
    const path = crashLogPath();
    mkdirSync(app.getPath("userData"), { recursive: true });

    // 轮转：只保留上一代，够定位最近的问题
    try {
      if (existsSync(path) && statSync(path).size > MAX_BYTES) {
        renameSync(path, `${path}.1`);
      }
    } catch {
      // 轮转失败也继续写
    }

    const header = [
      `[${new Date().toISOString()}] ${kind}`,
      `app=${app.getVersion()} electron=${process.versions.electron} chrome=${process.versions.chrome} node=${process.versions.node}`,
      `platform=${process.platform}-${process.arch} pid=${process.pid}`,
    ].join(" ");

    appendFileSync(path, `${header}\n${detail.trim()}\n---\n`);
  } catch {
    // 磁盘满 / 权限不足：放弃，但不能影响主流程
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    // stack 里已经带了 "Error: message"，再拼一次会重复
    return error.stack ?? `${error.name}: ${error.message}`;
  }
  try {
    return JSON.stringify(error, null, 2);
  } catch {
    return String(error);
  }
}

/**
 * 装上四类崩溃钩子。要在 app ready 之前调用，
 * 这样启动期的异常也能被记下来。
 *
 * 决策：`uncaughtException` **不退出进程**——桌宠是常驻小工具，
 * 一次未捕获异常就闪退对用户来说比"某个动作失灵"更糟。
 * 记录后继续跑，真出问题还能从 crashes.log 里看到。
 */
export function installCrashLogging(): void {
  process.on("uncaughtException", (error) => {
    record("uncaughtException", describeError(error));
    // 不打到 console.error：打包版 console 已被 logging.ts 接管，这里只保证文件有记录
  });

  process.on("unhandledRejection", (reason) => {
    record("unhandledRejection", describeError(reason));
  });

  app.on("render-process-gone", (_event, webContents, details) => {
    record(
      "render-process-gone",
      `reason=${details.reason} exitCode=${details.exitCode}\nurl=${webContents?.getURL?.() ?? "(unknown)"}`,
    );
  });

  app.on("child-process-gone", (_event, details) => {
    record(
      "child-process-gone",
      `type=${details.type} reason=${details.reason} exitCode=${details.exitCode} name=${details.name ?? ""}`,
    );
  });
}
