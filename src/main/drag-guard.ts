/**
 * 拖拽自动收尾的判定（BUG-014）。
 *
 * 为什么需要它：拖到屏幕边缘时窗口会被夹住、不再跟手，光标就跑到窗口外面，
 * `mouseup` 落在别的窗口上，渲染层收不到松手事件 → 拖拽标志一直是 true →
 * 主进程无限期暂停命中检测 → 窗口停在"穿透"，桌宠看得到、点不动。
 *
 * 判定完全基于「光标有没有动」和「光标在不在窗口里」，不依赖任何 Electron API，
 * 方便单测覆盖（见 drag-guard.test.ts）。
 */

/** 光标在窗口内、且这么久没动：可能只是按住犹豫，阈值放宽 */
export const DRAG_IDLE_END_MS = 10_000;
/** 光标在窗口外、且这么久没动：窗口被夹在屏幕边缘，基本可以确定已经松手 */
export const DRAG_LEFT_WINDOW_END_MS = 800;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 光标是否落在窗口矩形内（右/下边界取开区间，和 Win32 的命中语义一致） */
export function isCursorInsideWindow(cursor: Point, bounds: Rect): boolean {
  return (
    cursor.x >= bounds.x &&
    cursor.x < bounds.x + bounds.width &&
    cursor.y >= bounds.y &&
    cursor.y < bounds.y + bounds.height
  );
}

/**
 * 是否应该认为「用户已经松手了」，从而强制结束拖拽。
 *
 * @param idleMs 光标连续静止了多久
 */
export function shouldAutoEndDrag(idleMs: number, cursor: Point, bounds: Rect): boolean {
  const limit = isCursorInsideWindow(cursor, bounds)
    ? DRAG_IDLE_END_MS
    : DRAG_LEFT_WINDOW_END_MS;
  return idleMs >= limit;
}
