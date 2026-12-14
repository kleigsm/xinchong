import { describe, expect, it } from "vitest";
import { clampWindowToWorkArea, isSizeDrifted } from "./window-geometry";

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
  it("最多容忍 1px 的透明窗口边框", () => {
    expect(isSizeDrifted(320, 340, { width: 320, height: 340 })).toBe(false);
    expect(isSizeDrifted(321, 341, { width: 320, height: 340 })).toBe(false);
    expect(isSizeDrifted(322, 342, { width: 320, height: 340 })).toBe(true);
  });

  it("缩放切换后被 Electron 压小的尺寸会被识别", () => {
    expect(isSizeDrifted(214, 227, { width: 320, height: 340 })).toBe(true);
  });
});
