import type { BrowserWindow } from "electron";
import { ipcMain, screen } from "electron";
import type { Point } from "../shared/types";
import { isCursorInsideWindow, shouldAutoEndDrag } from "./drag-guard";
import { clampPosition, clampToVisibleArea, getWindowBaseSize, savePetPosition } from "./window";

/**
 * 拖拽实现说明：
 *
 * 不用渲染层传来的 screenX/screenY 来定位。在 125% / 150% 缩放的屏幕上，
 * 渲染层坐标与主进程 setPosition 的坐标系可能不一致，导致「越拖越偏」。
 *
 * 改为：主进程按住期间每 16ms 读一次系统光标位置（screen.getCursorScreenPoint，
 * 与 setPosition 同为 DIP），窗口位置 = 光标 - 按下时的偏移。
 * 好处：1) 与缩放无关；2) 鼠标移出小窗口时依然跟随，不会卡住。
 *
 * ⚠️ BUG-014（长时间放置后点不动）的两层保险：
 * 1) 拖到屏幕边缘被夹住后，光标会跑到窗口外面，`mouseup` 落在别的窗口上，
 *    渲染层永远收不到松手事件 → 拖拽标志一直是 true → 命中检测被无限期暂停，
 *    窗口停在"穿透"状态，点什么都没反应。
 * 所以这里加了「光标静止」兜底：超过一定时间没动就认为用户已经松手。
 * 2) 每次移动都用 setBounds 带上固定宽高：150% 缩放下反复 setPosition
 *    会让窗口尺寸慢慢变大（实测 320×340 → 390×464），越拖越大。
 */

// 8ms ≈ 125Hz：拖动跟手度明显好于 16ms，只在按住期间跑，CPU 可以忽略
const DRAG_INTERVAL_MS = 8;

let dragOffset: { dx: number; dy: number } | null = null;
let dragTimer: NodeJS.Timeout | null = null;
/** 上一次采样到的光标位置与"最后一次移动"的时间戳（用于静止兜底） */
let lastCursor: { x: number; y: number } | null = null;
let lastCursorMovedAt = 0;

/** 是否正在拖拽（hit-test 用它暂停穿透切换） */
export function isDragging(): boolean {
  return dragOffset !== null;
}

function stopDragLoop(): void {
  if (dragTimer) {
    clearInterval(dragTimer);
    dragTimer = null;
  }
}

/**
 * 结束拖拽：把尺寸钉回正常值、夹回可见区域。
 *
 * @param followCursor true=按当前光标补最后一帧位置（正常松手）；
 *   false=原地收尾（超时兜底）。兜底时不能跟着光标走——
 *   用户可能早就把鼠标挪到别的程序上了，跟过去会让桌宠突然跳走。
 */
function finishDrag(
  win: BrowserWindow,
  size: { width: number; height: number },
  followCursor: boolean,
): void {
  stopDragLoop();
  if (!dragOffset) return;

  const bounds = win.getBounds();
  let x = bounds.x;
  let y = bounds.y;
  if (followCursor) {
    const cursor = screen.getCursorScreenPoint();
    const target = clampPosition(
      cursor.x - dragOffset.dx,
      cursor.y - dragOffset.dy,
      bounds.width,
      bounds.height,
    );
    x = Math.round(target.x);
    y = Math.round(target.y);
  }

  dragOffset = null;
  if (!win.isDestroyed()) {
    win.setBounds({ x, y, width: size.width, height: size.height });
    // 松手时兜底：保证宠物没有拖出屏幕
    clampToVisibleArea(win);
    // BUG-031：拖拽 / 点击收尾后记住最终位置，下次启动恢复
    savePetPosition(win);
    const [cx, cy] = win.getPosition();
    console.log(`[drag] end, window at (${cx},${cy})`);
  }
}

/** 注册拖拽与右键菜单相关的 IPC */
export function registerIpc(win: BrowserWindow): void {
  ipcMain.on("drag-start", (_event, point?: Point) => {
    if (win.isDestroyed()) return;
    // BUG-028：统一用 show 之后捕获的尺寸基线（与尺寸守卫同一份），
    // 不再各自从 show 前的 getSize() 取值，避免高 DPI 下两边互相拉扯。
    const base = getWindowBaseSize(win);

    const [wx, wy] = win.getPosition();
    // 锚点用"按下那一刻"的位置（渲染层传过来），而不是此刻的鼠标位置：
    // 从 mousedown 到 drag-start 之间光标可能已经挪了几十像素，
    // 那段距离会被永久算成偏移，表现为"宠物总比鼠标超前/落后一截"（BUG-021）。
    const anchor =
      point && Number.isFinite(point.x) && Number.isFinite(point.y)
        ? point
        : screen.getCursorScreenPoint();

    dragOffset = { dx: anchor.x - wx, dy: anchor.y - wy };
    lastCursor = null;
    lastCursorMovedAt = Date.now();

    stopDragLoop();
    dragTimer = setInterval(() => {
      if (win.isDestroyed() || !dragOffset) return;
      const current = screen.getCursorScreenPoint();
      const now = Date.now();

      if (!lastCursor || current.x !== lastCursor.x || current.y !== lastCursor.y) {
        lastCursor = current;
        lastCursorMovedAt = now;
      } else {
        const idleMs = now - lastCursorMovedAt;
        const b = win.getBounds();
        if (shouldAutoEndDrag(idleMs, current, b)) {
          console.warn(
            `[drag] 光标静止 ${Math.round(idleMs)}ms（${isCursorInsideWindow(current, b) ? "窗口内" : "窗口外"}），按松手处理`,
          );
          finishDrag(win, base, false);
          return;
        }
      }

      const bounds = win.getBounds();
      // 每帧都夹到屏幕内：即使松手事件丢失，宠物也不会被拖到看不见的地方。
      // 同时用 setBounds 钉死宽高：150% 缩放里反复 setPosition 会让窗口越拖越大。
      const target = clampPosition(
        current.x - dragOffset.dx,
        current.y - dragOffset.dy,
        bounds.width,
        bounds.height,
      );
      win.setBounds({
        x: Math.round(target.x),
        y: Math.round(target.y),
        width: base.width,
        height: base.height,
      });
    }, DRAG_INTERVAL_MS);

    console.log(
      `[drag] start anchor=(${anchor.x},${anchor.y}) window=(${wx},${wy}) offset=(${dragOffset.dx},${dragOffset.dy})`,
    );
  });

  // 保留该通道以兼容旧调用；实际位置由上面的定时器驱动
  ipcMain.on("drag-move", (_event, _point: Point) => {
    // no-op
  });

  ipcMain.on("drag-end", () => {
    if (win.isDestroyed()) return;
    // 松手时按"当前光标"补最后一次位置。
    // 16ms 的定时器可能还停在上一帧，不补的话宠物会停在离光标几十像素的地方，
    // 表现为"松手了还在往回追"或者"总是差一截"（BUG-021 的尾巴）。
    finishDrag(win, getWindowBaseSize(win), true);
  });
}

/**
 * 拖拽期间命中检测会被暂停；如果拖拽标志卡死（松手事件丢失），
 * 窗口就永远停在"穿透"，点击彻底失效（BUG-014）。
 * 这里给一个绝对上限：暂停超过这么久就恢复检测。
 * 定 10s 是因为正常拖拽一般几秒内结束，而真要卡死时
 * 下面 drag 循环的"光标静止"兜底通常 0.8s 内就已经收尾了。
 */
export const MAX_HIT_PAUSE_MS = 10_000;
