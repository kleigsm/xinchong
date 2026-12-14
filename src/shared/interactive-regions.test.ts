import { describe, expect, it } from "vitest";
import {
  buildInteractiveRegions,
  chatInputRegion,
  isPointInAnyRegion,
  isPointInRegion,
  petRegion,
  sanitizeInteractiveRegions,
  type InteractiveRegion,
} from "./interactive-regions";

describe("interactive-regions", () => {
  it("角色圆覆盖角色中心与边缘内，不覆盖窗口角落", () => {
    const pet = petRegion();
    expect(pet).toMatchObject({ kind: "circle", x: 160, y: 260 });
    expect(isPointInRegion({ x: 160, y: 260 }, pet)).toBe(true);
    expect(isPointInRegion({ x: 160 + 100, y: 260 }, pet)).toBe(true);
    expect(isPointInRegion({ x: 0, y: 0 }, pet)).toBe(false);
  });

  it("输入条矩形覆盖输入条区域，不覆盖角色中心", () => {
    const box = chatInputRegion();
    expect(box).toMatchObject({ kind: "rect", x: 14, y: 114, w: 292, h: 64 });
    expect(isPointInRegion({ x: 160, y: 140 }, box)).toBe(true);
    expect(isPointInRegion({ x: 160, y: 260 }, box)).toBe(false);
  });

  it("输入条关闭时只有角色圆，打开时多出输入条", () => {
    expect(buildInteractiveRegions({ chatInputOpen: false })).toHaveLength(1);
    expect(buildInteractiveRegions({ chatInputOpen: true })).toHaveLength(2);
  });

  it("并集判定：落在任意一个区域就算命中", () => {
    const regions = buildInteractiveRegions({ chatInputOpen: true });
    expect(isPointInAnyRegion({ x: 160, y: 260 }, regions)).toBe(true);
    expect(isPointInAnyRegion({ x: 160, y: 140 }, regions)).toBe(true);
    expect(isPointInAnyRegion({ x: 5, y: 5 }, regions)).toBe(false);
  });

  it("清洗：合法区域原样保留", () => {
    const input: InteractiveRegion[] = [
      { kind: "circle", x: 1, y: 2, r: 3 },
      { kind: "rect", x: 4, y: 5, w: 6, h: 7 },
    ];
    expect(sanitizeInteractiveRegions(input)).toEqual(input);
  });

  it("清洗：非法输入返回 null（调用方保留旧值）", () => {
    expect(sanitizeInteractiveRegions(null)).toBeNull();
    expect(sanitizeInteractiveRegions([])).toBeNull();
    expect(sanitizeInteractiveRegions("nope")).toBeNull();
    expect(sanitizeInteractiveRegions([{ kind: "circle", x: 1, y: 2, r: 0 }])).toBeNull();
    expect(sanitizeInteractiveRegions([{ kind: "rect", x: 1, y: 2, w: -3, h: 4 }])).toBeNull();
    expect(sanitizeInteractiveRegions([{ kind: "circle", x: 1, y: 2, r: 3 }, { kind: "oops" }])).toBeNull();
    expect(sanitizeInteractiveRegions([{ kind: "circle", x: Number.NaN, y: 2, r: 3 }])).toBeNull();
  });
});
