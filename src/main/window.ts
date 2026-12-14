import { BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { WINDOW_HEIGHT, WINDOW_WIDTH } from "../shared/constants";
import { isClickThroughEnabled, normalizeDisplayMode, shouldAlwaysOnTop } from "./display-mode";
import { getSettings } from "./store";
import { clampWindowToWorkArea, isSizeDrifted, type WindowSize } from "./window-geometry";

/**
 * 创建桌宠主窗口：透明、无边框、不占任务栏、不抢焦点。
 * 置顶与穿透由显示模式决定（P1-9），见 {@link applyDisplayMode}。
 */
export function createMainWindow(): BrowserWindow {
  const settings = getSettings();
  const mode = normalizeDisplayMode(settings.displayMode);

  const win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    transparent: true,
    frame: false,
    alwaysOnTop: shouldAlwaysOnTop(mode, settings.alwaysOnTop),
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // 桌宠的定时器不能被 Chromium 后台节流，否则「30 秒入睡」会失准
      backgroundThrottling: false,
    },
  });

  // 置顶与穿透都由显示模式决定（P1-9）：全局悬浮才置顶，仅窗口内是普通窗口
  applyDisplayMode(win);

  win.once("ready-to-show", () => {
    placeAtDefaultPosition(win);
    win.show();
    // show() 之后再声明一次置顶，否则可能被其他窗口盖住
    applyDisplayMode(win);
    if (win.isAlwaysOnTop()) win.moveTop();
    console.log(`[window] shown visible=${win.isVisible()} onTop=${win.isAlwaysOnTop()}`);
  });

  // 开发模式走 dev server（支持 HMR），生产模式加载打包后的文件
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }

  return win;
}

/**
 * 应用「始终置顶」。
 *
 * 注意：是否真的置顶由**显示模式**决定（P1-9）。这里只是把用户的「始终置顶」偏好
 * 和模式合起来应用，所有调用点都应该走 {@link applyDisplayMode}。
 */
export function applyAlwaysOnTop(win: BrowserWindow, on: boolean): void {
  if (win.isDestroyed()) return;
  win.setAlwaysOnTop(on, "screen-saver");
  console.log(`[window] alwaysOnTop=${on}`);
}

/**
 * 应用显示模式（P1-9）：
 *
 * | 模式 | 置顶 | 角色外区域穿透 |
 * |---|---|---|
 * | 全局悬浮 floating | 跟随「始终置顶」 | 是（由 hit-test 逐帧切换） |
 * | 仅窗口内 window | 永不置顶 | 否（整窗可点） |
 *
 * 创建窗口、托盘重新显示、设置里改模式/改置顶，都走这里，
 * 否则总有一处把用户刚关掉的置顶又打开（这个坑踩过一次）。
 */
export function applyDisplayMode(win: BrowserWindow): void {
  if (win.isDestroyed()) return;

  const settings = getSettings();
  const mode = normalizeDisplayMode(settings.displayMode);
  const onTop = shouldAlwaysOnTop(mode, settings.alwaysOnTop);

  win.setAlwaysOnTop(onTop, "screen-saver");

  if (isClickThroughEnabled(mode)) {
    // 先整窗穿透，命中检测会在光标进入角色范围时临时关掉
    win.setIgnoreMouseEvents(true, { forward: true });
  } else {
    // 仅窗口内：整窗可点，透明区域也接收鼠标（按任务书「不穿透」）
    win.setIgnoreMouseEvents(false);
  }

  console.log(
    `[window] displayMode=${mode} onTop=${onTop} clickThrough=${isClickThroughEnabled(mode)}`,
  );
}

/** 首次出现时放在当前显示器右下角附近 */
function placeAtDefaultPosition(win: BrowserWindow): void {
  const { workArea } = screen.getPrimaryDisplay();
  // 放在右下角偏内，避免贴着屏幕边缘被任务栏或其他窗口遮挡
  const x = workArea.x + workArea.width - WINDOW_WIDTH - 120;
  const y = workArea.y + workArea.height - WINDOW_HEIGHT - 60;
  win.setPosition(Math.round(x), Math.round(y));
  console.log(`[window] default position (${Math.round(x)},${Math.round(y)}) in workArea ${workArea.width}x${workArea.height}`);
}

/**
 * 把目标位置夹到「角色中心仍在工作区内」。
 *
 * 拖拽过程中每帧都要调用：即使松手事件丢失（光标已在窗口外），
 * 宠物也不会被拖到看不见的地方。
 *
 * 注意是按**角色中心**算，不是按窗口边缘——
 * 角色贴在窗口底部，窗口露 60px 时角色早就没了（BUG-011）。
 */
export function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const display = screen.getDisplayMatching({ x, y, width, height });
  return clampWindowToWorkArea(x, y, width, height, display.workArea);
}

/**
 * 保证角色中心仍在某个显示器的工作区内。
 * 用于处理：拖出屏幕边缘、显示器被拔掉、分辨率变化。
 */
export function clampToVisibleArea(win: BrowserWindow): void {
  if (win.isDestroyed()) return;

  const bounds = win.getBounds();
  const target = clampPosition(bounds.x, bounds.y, bounds.width, bounds.height);

  if (target.x !== bounds.x || target.y !== bounds.y) {
    win.setPosition(Math.round(target.x), Math.round(target.y));
    console.log(`[window] clamped from (${bounds.x},${bounds.y}) to (${target.x},${target.y})`);
  }
}

/**
 * 尺寸守卫（BUG-014）。
 *
 * 150% 缩放下反复移动窗口会把宽高慢慢撑大：实测同一轮拖拽里
 * 320×340 → 331×351 → 348×401 → 390×464。窗口一大，角色离窗口底边
 * 越来越远、和命中圆对不上，点击位置就会飘。这里每 2 秒校正一次。
 *
 * 基线取窗口创建后的实测尺寸而不是常量：透明窗口在 Windows 上会多出
 * 约 1px 的边框（实测 322×342），拿常量去比会一直误报。
 */
/** 窗口创建后的实测尺寸（DIP），作为尺寸守卫/缩放切换的基线 */
let baselineSize: WindowSize | null = null;

/**
 * 把窗口尺寸钉回基线（BUG-014 / BUG-009）。
 *
 * 除了反复拖拽让窗口变大，**系统缩放切换（如 100% → 150%）时 Electron 会把窗口
 * 按 DPR 缩一次**（实测 320×340 → 214×227）。这里立即拉回，避免角色瞬移/闪烁，
 * 也避免等 2 秒的定时守卫才恢复。
 */
export function normalizeWindowSize(win: BrowserWindow): void {
  if (!baselineSize || win.isDestroyed() || !win.isVisible()) return;
  const [width, height] = win.getSize();
  if (!isSizeDrifted(width, height, baselineSize)) return;
  console.warn(`[window] 尺寸异常 ${width}x${height}，校正为 ${baselineSize.width}x${baselineSize.height}`);
  win.setSize(baselineSize.width, baselineSize.height);
}

export function startSizeGuard(win: BrowserWindow, isDragging: () => boolean): () => void {
  const [baseWidth, baseHeight] = win.getSize();
  baselineSize = { width: baseWidth, height: baseHeight };

  const timer = setInterval(() => {
    if (win.isDestroyed() || !win.isVisible() || isDragging()) return;
    normalizeWindowSize(win);
  }, 2000);

  return () => clearInterval(timer);
}
