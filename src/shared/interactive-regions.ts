import {
  CHAT_BOX_BOTTOM,
  CHAT_BOX_HEIGHT,
  CHAT_BOX_WIDTH,
  HIT_MARGIN,
  HIT_RADIUS,
  PET_SIZE,
  WINDOW_HEIGHT,
  WINDOW_WIDTH,
} from "./constants";

/**
 * 交互区域（P1-11）。
 *
 * 窗口默认整窗穿透，只有光标落在「交互区域」里才切换为可点。
 * 以前 `hit-test.ts` 里写死了角色圆 + 输入条矩形，每加一个 UI 元素都要改一次命中逻辑
 * （2026-11-08 输入框点不动的 bug 就是这么来的）。
 *
 * 现在统一由渲染层把「当前可交互区域」推给主进程，主进程只做并集判定。
 * 坐标全部是窗口内坐标（与渲染层 CSS 像素一致）。
 */
export type InteractiveRegion =
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "rect"; x: number; y: number; w: number; h: number };

/** 角色圆：水平居中、贴窗口底部，半径留了容差 */
export function petRegion(): InteractiveRegion {
  return { kind: "circle", x: WINDOW_WIDTH / 2, y: WINDOW_HEIGHT - PET_SIZE / 2, r: HIT_RADIUS };
}

/** 聊天输入条矩形（含 HIT_MARGIN 余量），只在输入条打开时推给主进程 */
export function chatInputRegion(): InteractiveRegion {
  return {
    kind: "rect",
    x: (WINDOW_WIDTH - CHAT_BOX_WIDTH) / 2 - HIT_MARGIN,
    y: WINDOW_HEIGHT - CHAT_BOX_BOTTOM - CHAT_BOX_HEIGHT - HIT_MARGIN,
    w: CHAT_BOX_WIDTH + HIT_MARGIN * 2,
    h: CHAT_BOX_HEIGHT + HIT_MARGIN * 2,
  };
}

/** 当前的交互区域集合 */
export function buildInteractiveRegions(options: { chatInputOpen: boolean }): InteractiveRegion[] {
  const regions: InteractiveRegion[] = [petRegion()];
  if (options.chatInputOpen) regions.push(chatInputRegion());
  return regions;
}

/** 点是否落在区域里 */
export function isPointInRegion(point: { x: number; y: number }, region: InteractiveRegion): boolean {
  if (region.kind === "circle") {
    const dx = point.x - region.x;
    const dy = point.y - region.y;
    return dx * dx + dy * dy <= region.r * region.r;
  }
  return (
    point.x >= region.x &&
    point.x <= region.x + region.w &&
    point.y >= region.y &&
    point.y <= region.y + region.h
  );
}

/** 点是否落在任意一个区域里（并集） */
export function isPointInAnyRegion(
  point: { x: number; y: number },
  regions: readonly InteractiveRegion[],
): boolean {
  return regions.some((region) => isPointInRegion(point, region));
}

/**
 * 把渲染层传来的区域清洗一遍，避免非法值把命中检测搞坏。
 * 传空数组或非法数据时返回 null，调用方保留旧值。
 */
export function sanitizeInteractiveRegions(input: unknown): InteractiveRegion[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > 32) return null;

  const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const inRange = (v: number): boolean => Math.abs(v) <= 100_000;

  const cleaned: InteractiveRegion[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (r.kind === "circle") {
      if (!finite(r.x) || !finite(r.y) || !finite(r.r)) return null;
      if (!inRange(r.x) || !inRange(r.y) || r.r <= 0 || r.r > 4096) return null;
      cleaned.push({ kind: "circle", x: r.x, y: r.y, r: r.r });
    } else if (r.kind === "rect") {
      if (!finite(r.x) || !finite(r.y) || !finite(r.w) || !finite(r.h)) return null;
      if (!inRange(r.x) || !inRange(r.y) || r.w <= 0 || r.h <= 0 || r.w > 4096 || r.h > 4096) return null;
      cleaned.push({ kind: "rect", x: r.x, y: r.y, w: r.w, h: r.h });
    } else {
      return null;
    }
  }
  return cleaned;
}
