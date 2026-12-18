import { describe, expect, it } from "vitest";
import {
  clampWindowToWorkArea,
  getInputRearmBounds,
  isSizeDrifted,
  isWindowPositionUsable,
} from "./window-geometry";

const W = 320;
const H = 340;

describe("clampWindowToWorkArea", () => {
  it("100% 单屏（1920×1080，工作区 1920×1040）：四个角", () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };
    expect(clampWindowToWorkArea(-9999, -9999, W, H, area)).toEqual({ x: -136, y: -236 });
    expect(clampWindowToWorkArea(9999, 9999, W, H, area)).toEqual({ x: 1736, y: 756 });
  });

  it("150% 单屏（1920×1080 / 1.5 → 工作区 1280×680）：四个角", () => {
    const area = { x: 0, y: 0, width: 1280, height: 680 };
    expect(clampWindowToWorkArea(-9999, -9999, W, H, area)).toEqual({ x: -136, y: -236 });
    expect(clampWindowToWorkArea(9999, 9999, W, H, area)).toEqual({ x: 1096, y: 396 });
  });

  it("175% 单屏（1920×1080 / 1.75 → 1098×618 屏幕，工作区 1098×578）", () => {
    const area = { x: 0, y: 0, width: 1098, height: 578 };
    expect(clampWindowToWorkArea(9999, 9999, W, H, area)).toEqual({ x: 914, y: 294 });
  });

  it("200% 单屏（1920×1080 / 2 → 960×540 屏幕，工作区 960×500）", () => {
    const area = { x: 0, y: 0, width: 960, height: 500 };
    expect(clampWindowToWorkArea(9999, 9999, W, H, area)).toEqual({ x: 776, y: 216 });
    expect(clampWindowToWorkArea(-9999, -9999, W, H, area)).toEqual({ x: -136, y: -236 });
  });

  it("已经可见的窗口不做移动", () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };
    expect(clampWindowToWorkArea(1000, 400, W, H, area)).toEqual({ x: 1000, y: 400 });
  });

  it("多显示器：副屏在主屏右侧、150% 缩放（DIP 1706×920，工作区 1706×880）", () => {
    const secondary = { x: 1920, y: 0, width: 1706, height: 880 };
    expect(clampWindowToWorkArea(9999, 9999, W, H, secondary)).toEqual({ x: 3442, y: 596 });
    expect(clampWindowToWorkArea(0, 0, W, H, secondary)).toEqual({ x: 1784, y: 0 });
  });

  it("多显示器：副屏在主屏左侧（负坐标）", () => {
    const left = { x: -1706, y: 0, width: 1706, height: 920 };
    expect(clampWindowToWorkArea(-9999, -9999, W, H, left)).toEqual({ x: -1842, y: -236 });
    expect(clampWindowToWorkArea(9999, 9999, W, H, left)).toEqual({ x: -184, y: 636 });
  });

  it("改缩放后旧位置会被夹回：100% 的 (1500,600) 在 150% 下不能留在外面", () => {
    const areaAt150 = { x: 0, y: 0, width: 1280, height: 680 };
    expect(clampWindowToWorkArea(1500, 600, W, H, areaAt150)).toEqual({ x: 1096, y: 396 });
  });
});

describe("isSizeDrifted", () => {
  it("容忍 2px 的高 DPI 透明窗口取整误差（BUG-028 的 125% 场景）", () => {
    expect(isSizeDrifted(320, 340, { width: 320, height: 340 })).toBe(false);
    expect(isSizeDrifted(322, 342, { width: 320, height: 340 })).toBe(false);
    expect(isSizeDrifted(320, 343, { width: 320, height: 341 })).toBe(false);
    expect(isSizeDrifted(323, 343, { width: 320, height: 341 })).toBe(true);
  });

  it("缩放切换后被 Electron 压小的尺寸会被识别", () => {
    expect(isSizeDrifted(214, 227, { width: 320, height: 340 })).toBe(true);
  });
});

describe("isWindowPositionUsable 记住的位置（BUG-031）", () => {
  const primary = { x: 0, y: 0, width: 1707, height: 1027 };
  const secondary = { x: 1920, y: 0, width: 1280, height: 960 };

  it("在当前允许范围内的位置可用", () => {
    expect(isWindowPositionUsable(600, 300, W, H, [primary])).toBe(true);
  });

  it("拖到屏幕边缘后 clamp 出的位置也算合法（留 8px 高 DPI 取整余量）", () => {
    const clamped = clampWindowToWorkArea(9999, 9999, W, H, primary);
    expect(isWindowPositionUsable(clamped.x, clamped.y, W, H, [primary])).toBe(true);
  });

  it("显示器没了 / 坐标在屏幕外 → 不能原样恢复", () => {
    expect(isWindowPositionUsable(2500, 300, W, H, [primary])).toBe(false);
    expect(isWindowPositionUsable(600, 300, W, H, [secondary])).toBe(false);
    expect(isWindowPositionUsable(NaN, 0, W, H, [primary])).toBe(false);
    expect(isWindowPositionUsable(600, 300, W, H, [])).toBe(false);
  });

  it("多显示器：在副屏上的旧位置只要那块屏还在就可用", () => {
    expect(isWindowPositionUsable(2500, 300, W, H, [primary, secondary])).toBe(true);
  });
});

describe("getInputRearmBounds（BUG-034）", () => {
  it("给出一次 1px 的原生 resize 抖动，随后精确还原原 bounds", () => {
    const bounds = { x: 1426, y: 43, width: 322, height: 343 };
    const { temporary, restored } = getInputRearmBounds(bounds);

    expect(temporary).toEqual({ x: 1426, y: 43, width: 323, height: 343 });
    expect(restored).toEqual(bounds);
    expect(restored).not.toBe(bounds);
    expect(bounds.width).toBe(322);
  });

  it("只动宽度，不改变位置、高度或缩放（DIP）尺寸", () => {
    const bounds = { x: -1706, y: 0, width: 320, height: 340 };
    const { temporary, restored } = getInputRearmBounds(bounds);
    expect(temporary).toEqual({ ...bounds, width: 321 });
    expect(restored).toEqual(bounds);
  });
});
