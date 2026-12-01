import { describe, expect, it } from "vitest";
import {
  DRAG_IDLE_END_MS,
  DRAG_LEFT_WINDOW_END_MS,
  isCursorInsideWindow,
  shouldAutoEndDrag,
} from "./drag-guard";

/** 320×340 的桌宠窗口，放在 (1382,221) */
const BOUNDS = { x: 1382, y: 221, width: 320, height: 340 };
const INSIDE = { x: 1542, y: 480 };
const OUTSIDE = { x: 1542, y: 130 };

describe("isCursorInsideWindow", () => {
  it("窗口内部的点算在窗口内", () => {
    expect(isCursorInsideWindow(INSIDE, BOUNDS)).toBe(true);
  });

  it("左上角边界算在窗口内，右下角边界算在窗口外（开区间）", () => {
    expect(isCursorInsideWindow({ x: 1382, y: 221 }, BOUNDS)).toBe(true);
    expect(isCursorInsideWindow({ x: 1382 + 320, y: 480 }, BOUNDS)).toBe(false);
    expect(isCursorInsideWindow({ x: 1542, y: 221 + 340 }, BOUNDS)).toBe(false);
  });

  it("窗口上方的点算在窗口外", () => {
    expect(isCursorInsideWindow(OUTSIDE, BOUNDS)).toBe(false);
  });
});

describe("shouldAutoEndDrag", () => {
  it("光标在窗口内、只是按住犹豫一下：不要收尾", () => {
    expect(shouldAutoEndDrag(1_500, INSIDE, BOUNDS)).toBe(false);
    expect(shouldAutoEndDrag(DRAG_IDLE_END_MS - 1, INSIDE, BOUNDS)).toBe(false);
  });

  it("光标在窗口内、长时间不动：收尾（防彻底卡死）", () => {
    expect(shouldAutoEndDrag(DRAG_IDLE_END_MS, INSIDE, BOUNDS)).toBe(true);
  });

  it("光标在窗口外（拖到屏幕边缘被夹住）+ 短暂静止：收尾", () => {
    expect(shouldAutoEndDrag(DRAG_LEFT_WINDOW_END_MS, OUTSIDE, BOUNDS)).toBe(true);
  });

  it("光标刚跑到窗口外还没停稳：先别收尾，避免快速拖拽被误判", () => {
    expect(shouldAutoEndDrag(DRAG_LEFT_WINDOW_END_MS - 1, OUTSIDE, BOUNDS)).toBe(false);
  });

  it("窗口外阈值明显小于窗口内阈值", () => {
    expect(DRAG_LEFT_WINDOW_END_MS).toBeLessThan(DRAG_IDLE_END_MS);
  });
});
