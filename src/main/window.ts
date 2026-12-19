import { BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { WINDOW_HEIGHT, WINDOW_WIDTH } from "../shared/constants";
import { isClickThroughEnabled, normalizeDisplayMode, shouldAlwaysOnTop } from "./display-mode";
import { getSettings, updateSettings } from "./store";
import { invalidateHitTestState } from "./hit-test-state";
import {
  clampWindowToWorkArea,
  getInputRearmBounds,
  isSizeDrifted,
  isWindowPositionUsable,
  type WindowSize,
} from "./window-geometry";

let mainWindow: BrowserWindow | null = null;

/**
 * BUG-030 / BUG-039：控制中心是当前前台窗口时，桌宠暂时不参与置顶，
 * 避免压住正在用的设置内容；控制中心被最小化、隐藏或退到后台后立刻恢复。
 */
let settingsInForeground = false;

function getMainWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

/**
 * 控制中心进入 / 退为前台时调用（BUG-030 / BUG-039）。
 *
 * 只在「全局悬浮」且「始终置顶」原本开启时，临时把桌宠从置顶层放下来；
 * 控制中心失焦、隐藏或最小化后恢复原有显示模式。若设置页里改显示模式，applyDisplayMode 也会尊重这个状态，
 * 避免改设置时又把桌宠顶回控制中心上面。
 */
export function setSettingsWindowForeground(foreground: boolean): void {
  if (settingsInForeground === foreground) return;
  settingsInForeground = foreground;
  const win = getMainWindow();
  if (win) applyDisplayMode(win);
}

/**
 * 创建桌宠主窗口：透明、无边框、不占任务栏、不抢焦点。
 * 置顶与穿透由显示模式决定（P1-9），见 {@link applyDisplayMode}。
 */
export function createMainWindow(): BrowserWindow {
  const settings = getSettings();
  const mode = normalizeDisplayMode(settings.displayMode);
  baselineSize = null;
  sizeDriftStreak = 0;
  lastSizeWarnSize = "";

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
  mainWindow = win;
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });

  // 置顶与穿透都由显示模式决定（P1-9）：全局悬浮才置顶，仅窗口内是普通窗口
  applyDisplayMode(win);

  win.once("ready-to-show", () => {
    placeAtDefaultPosition(win);
    win.show();
    // BUG-028：基线必须在窗口 show 之后取。show 前高 DPI 下的取整值不稳定，
    // 125% 缩放会把 320x343 误报成漂移并每 2 秒反复 setSize。
    captureSizeBaseline(win);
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
  const onTop = !settingsInForeground && shouldAlwaysOnTop(mode, settings.alwaysOnTop);

  win.setAlwaysOnTop(onTop, "screen-saver");

  if (isClickThroughEnabled(mode)) {
    // 先整窗穿透，命中检测会在光标进入角色范围时临时关掉
    win.setIgnoreMouseEvents(true, { forward: true });
    // BUG-036：上面这行无条件重写了穿透；若光标正落在桌宠上，hit-test 的
    // lastInside 还是 true，不会再次关掉穿透。递增 epoch，强制下一 tick 重新应用。
    invalidateHitTestState();
  } else {
    // 仅窗口内：整窗可点，透明区域也接收鼠标（按任务书「不穿透」）
    win.setIgnoreMouseEvents(false);
  }

  console.log(
    `[window] displayMode=${mode} onTop=${onTop} clickThrough=${isClickThroughEnabled(mode)}`,
  );

  // BUG-036：Windows 上透明窗在切换置顶 / 控制中心最小化等窗口状态变化后，
  // 可能仍能收到 pointermove/pointerup，但不再派发 pointerdown/mousedown。
  // BUG-034 的实测表明一次同步的原生 bounds 抖动可以重新激活输入路径。
  // 把 rearm 放到所有显示模式切换的统一入口，避免每条路径各自遗漏。
  if (win.isVisible()) rearmInputAfterShow(win);
}

/**
 * BUG-034 的实证修复：主窗口从托盘 hide() 后再次 show()，会进入
 * 「看得见、pointermove/up 有，但 pointerdown/mousedown 不送达」的状态；
 * hit-test 的 ignore=false、WS_EX_TRANSPARENT=false 与 WindowFromPoint 都正常。
 * 在 show() 之后同步把宽度 +1 再恢复会触发一次原生 resize，重新激活输入。
 * 两次 setBounds 在同一调用栈内完成。
 *
 * BUG-038：不能拿当前 bounds 当恢复值——125% 缩放下每次 setBounds 让宽度
 * 多 1 DIP，反复 rearm 会越胀越大（实测 321→323→324…，尺寸守卫也追不回）。
 * 恢复值必须钉到 show 之后捕获的 baselineSize；反复 rearm 时最终尺寸稳定，
 * 不再随调用次数增长。
 */
export function rearmInputAfterShow(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const bounds = win.getBounds();
  const canonicalSize = baselineSize ?? { width: bounds.width, height: bounds.height };
  const { temporary, restored } = getInputRearmBounds({
    x: bounds.x,
    y: bounds.y,
    width: canonicalSize.width,
    height: canonicalSize.height,
  });
  win.setBounds(temporary);
  win.setBounds(restored);
  console.log(`[window] input rearmed after show ${restored.width}x${restored.height}`);
}

/** 首次出现：优先恢复上次拖到的位置；没有 / 已出屏则放在主屏右下角 */
function placeAtDefaultPosition(win: BrowserWindow): void {
  const settings = getSettings();
  const savedX = settings.petPositionX;
  const savedY = settings.petPositionY;
  const [width, height] = win.getSize();
  if (
    typeof savedX === "number" &&
    typeof savedY === "number" &&
    isWindowPositionUsable(savedX, savedY, width, height, screen.getAllDisplays().map((d) => d.workArea))
  ) {
    win.setPosition(Math.round(savedX), Math.round(savedY));
    console.log(`[window] restored position (${Math.round(savedX)},${Math.round(savedY)})`);
    return;
  }

  const { workArea } = screen.getPrimaryDisplay();
  // 放在右下角偏内，避免贴着屏幕边缘被任务栏或其他窗口遮挡
  const x = workArea.x + workArea.width - WINDOW_WIDTH - 120;
  const y = workArea.y + workArea.height - WINDOW_HEIGHT - 60;
  win.setPosition(Math.round(x), Math.round(y));
  console.log(`[window] default position (${Math.round(x)},${Math.round(y)}) in workArea ${workArea.width}x${workArea.height}`);
}

/** 记录当前位置（BUG-031）：拖动结束 / 显示器变化夹回后调用；没变就不写盘 */
export function savePetPosition(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  const settings = getSettings();
  if (settings.petPositionX === x && settings.petPositionY === y) return;
  updateSettings({ petPositionX: x, petPositionY: y });
  console.log(`[window] saved position (${x},${y})`);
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
let sizeDriftStreak = 0;
let lastSizeWarnSize = "";

/** 取当前窗口尺寸作为基线（show 之后调用，BUG-028） */
function captureSizeBaseline(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const [width, height] = win.getSize();
  baselineSize = { width, height };
  sizeDriftStreak = 0;
  lastSizeWarnSize = "";
  console.log(`[window] size baseline ${width}x${height}`);
}

/** 拖拽期间钉死用的尺寸：统一用 show 之后捕获的尺寸基线（BUG-028 / BUG-014） */
export function getWindowBaseSize(win: BrowserWindow): WindowSize {
  if (baselineSize) return { ...baselineSize };
  if (win.isDestroyed()) return { width: WINDOW_WIDTH, height: WINDOW_HEIGHT };
  const [width, height] = win.getSize();
  return { width, height };
}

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
  if (!isSizeDrifted(width, height, baselineSize)) {
    sizeDriftStreak = 0;
    lastSizeWarnSize = "";
    return;
  }

  sizeDriftStreak += 1;
  const sizeKey = `${width}x${height}`;
  if (sizeDriftStreak === 1 || lastSizeWarnSize !== sizeKey) {
    console.warn(`[window] 尺寸异常 ${width}x${height}，校正为 ${baselineSize.width}x${baselineSize.height}`);
  }
  lastSizeWarnSize = sizeKey;

  // BUG-028：有的高 DPI 环境 setSize 后系统仍回报同一个取整尺寸；
  // 连续两次都校不回就接受当前实测值为新基线，绝不再每 2 秒循环。
  if (sizeDriftStreak >= 2) {
    console.warn(`[window] 尺寸连续两次校正未回，接受实际尺寸 ${width}x${height} 为新基线`);
    baselineSize = { width, height };
    sizeDriftStreak = 0;
    lastSizeWarnSize = "";
    return;
  }
  // 用 setBounds 而非 setSize：这个窗口创建时 resizable=false，部分 Windows /
  // 高 DPI 组合下单独 setSize 不生效，显式 bounds 才能把被拖大的尺寸钉回来。
  const bounds = win.getBounds();
  win.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: baselineSize.width,
    height: baselineSize.height,
  });
}

export function startSizeGuard(win: BrowserWindow, isDragging: () => boolean): () => void {
  // 基线由 createMainWindow 在 ready-to-show → show 之后 captureSizeBaseline 设置。
  if (win.isVisible() && !baselineSize) captureSizeBaseline(win);

  const timer = setInterval(() => {
    if (win.isDestroyed() || !win.isVisible() || isDragging()) return;
    normalizeWindowSize(win);
  }, 2000);

  return () => clearInterval(timer);
}

/** 置顶状态看门狗周期：只读一个布尔值；真正发生漂移才重新应用 */
const TOPMOST_GUARD_INTERVAL_MS = 1000;

/**
 * BUG-039：实际置顶状态可能在没有经过 applyDisplayMode 的情况下丢失
 * （Windows 切屏、全屏程序、Explorer 重启等）。每秒对照一次“应不应该置顶”和
 * `win.isAlwaysOnTop()` 的实际返回值；以 Electron 的值为准（实测外部清掉
 * WS_EX_TOPMOST 后它返回 false），只有真的不一致才调用 setAlwaysOnTop 恢复。
 *
 * 期望值必须沿用 applyDisplayMode 的规则：只有「全局悬浮 + 设置里始终置顶 +
 * 控制中心不是当前前台窗口」才应该置顶。控制中心正在用时不要被看门狗顶回去。
 */
export function startTopmostGuard(win: BrowserWindow): () => void {
  const timer = setInterval(() => {
    if (win.isDestroyed() || !win.isVisible()) return;
    const settings = getSettings();
    const mode = normalizeDisplayMode(settings.displayMode);
    const expected = !settingsInForeground && shouldAlwaysOnTop(mode, settings.alwaysOnTop);
    const actual = win.isAlwaysOnTop();
    if (actual === expected) return;
    console.warn(`[window] topmost drift: expected=${expected} actual=${actual}; reassert`);
    win.setAlwaysOnTop(expected, "screen-saver");
    if (expected) win.moveTop();
  }, TOPMOST_GUARD_INTERVAL_MS);
  return () => clearInterval(timer);
}
