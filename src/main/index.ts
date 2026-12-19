import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { initAutoStart } from "./autostart";
import { buildDiagnosticEntries } from "./diagnostic-bundle";
import { createZip } from "./zip";
import { registerSettingsApi } from "./api";
import { disposeAiSprite } from "./ai-sprite";
import { destroyQuickPanel, registerQuickPanel } from "./quick-panel";
import { flushChats } from "./chat-store";
import { installCrashLogging } from "./crash-log";
import { closeChatInput, openChatInput } from "./chat-input";
import { exportTemplate } from "./template";
import { importFromPath } from "./import-flow";
import { destroySettingsWindow, openSettingsWindow } from "./settings-window";
import { setLogWriteEnabled, setupLogging } from "./logging";
import { buildPetPayload } from "./pet-payload";
import { getSettings, updateSettings } from "./store";
import { describeDisplays, watchDisplays } from "./display";
import { isClickThroughEnabled, normalizeDisplayMode } from "./display-mode";
import { startHitTesting } from "./hit-test";
import { isDragging, registerIpc } from "./ipc";
import { registerInteractiveRegionIpc } from "./interactive-regions";
import { startPerfSampling } from "./perf";
import { captureVisualBaselines } from "./shot-capture";
import { createTray, destroyTray, notifySettings } from "./tray";
import {
  createMainWindow,
  rearmInputAfterShow,
  startSizeGuard,
  startTopmostGuard,
} from "./window";

/**
 * BUG-008：中文（非 ASCII）路径下 Electron 会**静默崩溃**（D-404），
 * 用户只看到「双击没反应」，完全不知道原因。
 *
 * 这里在启动最早期检查一次安装路径，给一句人话提示再退出。
 * 只检查程序所在路径；用户数据目录（%APPDATA%）不受这个限制。
 */
function ensureAsciiInstallPath(): void {
  const target = app.isPackaged ? process.execPath : app.getAppPath();
  if (!/[^\x00-\x7F]/.test(target)) return;

  dialog.showErrorBox(
    "芯宠无法从这个位置启动",
    `当前路径里含有中文或特殊字符：\n${target}\n\n` +
      "Electron 在这类路径下会直接闪退，且不给出任何报错。\n" +
      "请把芯宠放到纯英文、层级不太深的目录，例如：D:\\xinchong\\XinChong.exe",
  );
  app.exit(1);
}

ensureAsciiInstallPath();

// 崩溃钩子要在最早期装上：启动期的异常同样要进 crashes.log（P2-15）
installCrashLogging();

// 日志落盘与「是否记录日志」开关都在 logging.ts（P1-13 起隐私页可控）
setupLogging();

const T0 = Date.now();

let stopHitTesting: (() => void) | null = null;
let stopWatchingDisplays: (() => void) | null = null;
let stopPerfSampling: (() => void) | null = null;
let stopSizeGuard: (() => void) | null = null;
let stopTopmostGuard: (() => void) | null = null;

app.whenReady().then(() => {
  // 设置读出来之后再决定要不要写日志文件（隐私页可关）。
  // 先静音再读：getSettings() 自己会打一行 `[store] loaded <userData 路径>`，
  // 那行含用户名/路径，用户关掉日志后不该落盘（2026-12-09 验证时发现的泄漏）。
  setLogWriteEnabled(false);
  setLogWriteEnabled(getSettings().privacyLogs !== false);

  console.log(`[app] ready in ${Date.now() - T0}ms`);

  initAutoStart();

  // 控制中心自绘标题栏：最小化（关闭由渲染层 window.close() 触发，主进程会拦截成隐藏）
  ipcMain.on("window:minimize", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  // BUG-026：点击桌宠气泡里的「去设置」入口
  ipcMain.on("pet:open-settings", () => {
    openSettingsWindow();
  });

  // P1-11：先挂上交互区域监听再建窗口，避免渲染层第一次推送丢失
  registerInteractiveRegionIpc();

  const win = createMainWindow();
  registerIpc(win);
  registerSettingsApi(() => (win.isDestroyed() ? null : win));
  registerQuickPanel(() => (win.isDestroyed() ? null : win));
  createTray(win);
  stopHitTesting = startHitTesting(
    win,
    isDragging,
    // P1-9：仅窗口内模式整窗可点，不需要逐帧切换穿透
    () => isClickThroughEnabled(normalizeDisplayMode(getSettings().displayMode)),
    // BUG-038：光标在桌宠上时由命中检测重新激活输入路径（进入时 + 心跳）
    () => rearmInputAfterShow(win),
  );
  stopWatchingDisplays = watchDisplays(win);
  stopPerfSampling = startPerfSampling(win);
  stopSizeGuard = startSizeGuard(win, isDragging);
  stopTopmostGuard = startTopmostGuard(win);

  console.log(`[app] displays: ${describeDisplays()}`);

  // 把渲染进程的 console 转发到主进程，否则页面里报错完全看不见（P0-1 踩过的坑）
  win.webContents.on("console-message", (event, _level, message) => {
    const text = typeof message === "string" ? message : (event as unknown as { message: string }).message;
    console.log(`[renderer] ${text}`);
  });

  win.webContents.once("did-finish-load", () => {
    console.log(`[app] window ready in ${Date.now() - T0}ms`);
    // 首屏把当前设置同步给页面
    notifySettings(win);
  });

  // 输入条关闭后恢复"不可聚焦"
  ipcMain.on("chat-input-closed", () => closeChatInput(win));

  // 渲染层初始化完毕（监听器都已注册）之后再派发事件，避免时序竞争
  ipcMain.once("renderer-ready", () => {
    console.log("[app] renderer ready");

    // 恢复上次使用的自定义角色
    const activePetId = getSettings().activePetId;
    if (activePetId) {
      const payload = buildPetPayload(activePetId);
      if (payload) {
        win.webContents.send("pet:use", payload);
        console.log(`[app] 恢复自定义角色 ${activePetId}`);
      } else {
        console.warn(`[app] 上次的角色 ${activePetId} 不在了，回退内置角色`);
        updateSettings({ activePetId: null });
      }
    }

    // 开发期：直接弹出聊天输入条
    if (process.env.XINCHONG_CHAT_INPUT === "1") {
      setTimeout(() => openChatInput(win), 1200);
    }

    // 开发期：连开两次，用来验证"第二次还能不能打字"
    if (process.env.XINCHONG_CHAT_INPUT === "twice") {
      setTimeout(() => openChatInput(win), 2000);
      setTimeout(() => openChatInput(win), 12000);
    }

    // 开发期：直接验证素材包导出
    if (process.env.XINCHONG_EXPORT_TEMPLATE === "1") {
      void exportTemplate(win);
    }

    // 开发期：自检崩溃钩子（验证 crashes.log 真的会写、且进程不被打死）
    if (process.env.XINCHONG_CRASH_TEST === "1") {
      setTimeout(() => {
        void Promise.reject(new Error("P2-15 unhandledRejection 自检"));
      }, 800);
      setTimeout(() => {
        throw new Error("P2-15 uncaughtException 自检");
      }, 1600);
    }

    // 开发期：自动生成 T4 视觉基线截图（docs/testing/shots/）
    if (process.env.XINCHONG_CAPTURE_BASELINES === "1") {
      void captureVisualBaselines();
    }

    // 开发期：不走保存对话框，直接把诊断包写到 userData，方便自动化验证（P2-15）
    if (process.env.XINCHONG_DIAG_TEST === "1") {
      // 延后一点：如果同时开着崩溃自检，要等 crashes.log 写出来再打包
      setTimeout(() => {
        const target = join(app.getPath("userData"), "diagnostics-test.zip");
        const entries = buildDiagnosticEntries();
        writeFileSync(target, createZip(entries));
        console.log(`[diagnostics] 测试包已写入 ${target}（${entries.length} 个文件）`);
      }, 3000);
    }

    // 开发期：直接打开设置窗口，省得点托盘
    if (process.env.XINCHONG_OPEN_SETTINGS === "1") {
      openSettingsWindow();
    }

    const testPath = process.env.XINCHONG_IMPORT_TEST;
    if (testPath) {
      console.log(`[import] 测试模式，导入 ${testPath}`);
      const mode = process.env.XINCHONG_IMPORT_MODE === "l2" ? "l2" : "l3";
      void importFromPath(win, testPath, mode);
    }
  });
});

/** 退出清理：停掉所有常驻定时器，并强制销毁带 close 拦截的辅助窗口 */
function cleanupForExit(): void {
  disposeAiSprite();
  stopHitTesting?.();
  stopHitTesting = null;
  stopWatchingDisplays?.();
  stopWatchingDisplays = null;
  stopPerfSampling?.();
  stopPerfSampling = null;
  stopSizeGuard?.();
  stopSizeGuard = null;
  stopTopmostGuard?.();
  stopTopmostGuard = null;
  destroyTray();
  destroySettingsWindow();
  destroyQuickPanel();
}

app.on("window-all-closed", () => {
  cleanupForExit();
  app.quit();
});

// 退出前把还在 500ms 防抖窗口里的对话记录写掉（P2-10）。
// BUG-025：快捷面板 / 设置窗口的 close 拦截会 preventDefault，
// 必须在 app.quit() 走到关闭窗口之前先把它们强制销毁，否则 quit 被拦下、
// window-all-closed 永远不触发，进程关不掉。
app.on("before-quit", () => {
  flushChats();
  cleanupForExit();
});
