import { describe, expect, it } from "vitest";
import {
  QUICK_PANEL_HEIGHT,
  QUICK_PANEL_WIDTH,
  quickPanelBoundsAt,
  quickPanelBoundsFollowing,
} from "./quick-panel-geometry";

const AREA = { x: 0, y: 0, width: 1536, height: 864 };

describe("快捷面板窗口几何（面板越拖越大）", () => {
  it("打开面板时始终使用 320×420 的固定尺寸", () => {
    expect(quickPanelBoundsAt(439, 90)).toEqual({
      x: 439,
      y: 90,
      width: QUICK_PANEL_WIDTH,
      height: QUICK_PANEL_HEIGHT,
    });
  });

  it("跟随桌宠位移时位置跟得上，尺寸不变", () => {
    expect(quickPanelBoundsFollowing({ x: 439, y: 90 }, -125, -60, AREA)).toEqual({
      x: 314,
      y: 30,
      width: 320,
      height: 420,
    });
  });

  it("连续拖动 200 次后尺寸仍不增长（回归）", () => {
    let panel = { x: 439, y: 90 };
    for (let i = 0; i < 200; i += 1) {
      const next = quickPanelBoundsFollowing(panel, 1, 1, AREA);
      expect(next.width).toBe(320);
      expect(next.height).toBe(420);
      panel = { x: next.x, y: next.y };
    }
    expect(panel).toEqual({ x: 639, y: 290 });
  });

  it("贴边时仍按工作区夹取，宽高保持固定", () => {
    expect(quickPanelBoundsFollowing({ x: 1100, y: 300 }, 500, 500, AREA)).toEqual({
      x: 1216,
      y: 444,
      width: 320,
      height: 420,
    });
    expect(quickPanelBoundsFollowing({ x: 100, y: 100 }, -500, -500, AREA)).toEqual({
      x: 0,
      y: 0,
      width: 320,
      height: 420,
    });
  });
});
