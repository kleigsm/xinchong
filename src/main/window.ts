import { BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { PET_EDGE_MARGIN, PET_SIZE, WINDOW_HEIGHT, WINDOW_WIDTH } from "../shared/constants";

/**
 * 创建桌宠主窗口：透明、无边框、置顶、不占任务栏、不抢焦点。
 * 默认整窗穿透，由 hit-test 在光标进入角色范围时关闭。
 */
export function createMainWindow(alwaysOnTop = true): BrowserWindow {
  const win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    transparent: true,
    frame: false,
    alwaysOnTop,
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

  // screen-saver 层级，保证盖住普通窗口（用户可在「外观」里关掉）
  applyAlwaysOnTop(win, alwaysOnTop);
  win.setIgnoreMouseEvents(true, { forward: true });

  win.once("ready-to-show", () => {
    placeAtDefaultPosition(win);
    win.show();
    // show() 之后再声明一次置顶，否则可能被其他窗口盖住
    applyAlwaysOnTop(win, alwaysOnTop);
    win.moveTop();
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
 * 创建窗口、托盘重新显示、设置里切换时都要走这里，
 * 否则总有一处会把用户关掉的置顶又打开（改这一项时最容易漏的地方）。
 */
export function applyAlwaysOnTop(win: BrowserWindow, on: boolean): void {
  if (win.isDestroyed()) return;
  win.setAlwaysOnTop(on, "screen-saver");
  console.log(`[window] alwaysOnTop=${on}`);
}

/** 首次出现时放在当前显示器右下角附近 */function placeAtDefaultPosition(win: BrowserWindow): void {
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
  const area = display.workArea;

  // 角色：水平居中、贴底
  const petCenterX = width / 2;
  const petCenterY = height - PET_SIZE / 2;

  const minX = area.x + PET_EDGE_MARGIN - petCenterX;
  const maxX = area.x + area.width - PET_EDGE_MARGIN - petCenterX;
  const minY = area.y + PET_EDGE_MARGIN - petCenterY;
  const maxY = area.y + area.height - PET_EDGE_MARGIN - petCenterY;

  return {
    x: clamp(x, minX, maxX),
    y: clamp(y, minY, maxY),
  };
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
export function startSizeGuard(win: BrowserWindow, isDragging: () => boolean): () => void {
  const [baseWidth, baseHeight] = win.getSize();

  const timer = setInterval(() => {
    if (win.isDestroyed() || !win.isVisible() || isDragging()) return;
    const [width, height] = win.getSize();
    if (Math.abs(width - baseWidth) <= 1 && Math.abs(height - baseHeight) <= 1) return;
    console.warn(`[window] 尺寸异常 ${width}x${height}，校正为 ${baseWidth}x${baseHeight}`);
    win.setSize(baseWidth, baseHeight);
  }, 2000);

  return () => clearInterval(timer);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
