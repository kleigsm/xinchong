import { describe, expect, it } from "vitest";
import {
  GAZE_MAX_PX,
  allPresenceOn,
  gazeOffset,
  landingBounce,
  nextBlinkDelay,
  pointerSpeed,
  presenceFlags,
} from "./presence";

/**
 * P2-12 单测：生命感的纯计算部分。
 * 重点测「不会飞出去」「不会抖」「节奏有上下限」。
 */
describe("gazeOffset 视线跟随", () => {
  const center = { x: 100, y: 100 };

  it("光标在角色右侧 → 往右看，且不超上限", () => {
    const offset = gazeOffset({ x: 400, y: 100 }, center);
    expect(offset.x).toBeGreaterThan(0);
    expect(Math.abs(offset.x)).toBeLessThanOrEqual(GAZE_MAX_PX);
    expect(offset.y).toBeCloseTo(0, 5);
  });

  it("光标在左下方 → x 负、y 正（垂直有衰减）", () => {
    const offset = gazeOffset({ x: -200, y: 400 }, center);
    expect(offset.x).toBeLessThan(0);
    expect(offset.y).toBeGreaterThan(0);
    expect(Math.abs(offset.y)).toBeLessThan(Math.abs(offset.x) || GAZE_MAX_PX);
  });

  it("光标正好在中心 → 不抖（返回 0,0）", () => {
    expect(gazeOffset({ x: 100, y: 100 }, center)).toEqual({ x: 0, y: 0 });
  });

  it("距离很近（<1px）也不抖", () => {
    expect(gazeOffset({ x: 100.3, y: 100.2 }, center)).toEqual({ x: 0, y: 0 });
  });

  it("无论多远，偏移都封顶在 max", () => {
    const far = gazeOffset({ x: 99999, y: -99999 }, center);
    expect(Math.abs(far.x)).toBeLessThanOrEqual(GAZE_MAX_PX);
    expect(Math.abs(far.y)).toBeLessThanOrEqual(GAZE_MAX_PX);
  });

  it("非法坐标不产生 NaN", () => {
    const offset = gazeOffset({ x: Number.NaN, y: 100 }, center);
    expect(Number.isNaN(offset.x)).toBe(false);
    expect(Number.isNaN(offset.y)).toBe(false);
  });
});

describe("nextBlinkDelay 眨眼节奏", () => {
  it("兜在 3–8 秒之间", () => {
    for (const r of [0, 0.25, 0.5, 0.99, 1]) {
      const delay = nextBlinkDelay(() => r);
      expect(delay).toBeGreaterThanOrEqual(3000);
      expect(delay).toBeLessThanOrEqual(8000);
    }
  });

  it("random 越界也不越界", () => {
    expect(nextBlinkDelay(() => -5)).toBe(3000);
    expect(nextBlinkDelay(() => 5)).toBe(8000);
  });
});

describe("landingBounce 落地回弹", () => {
  it("静止落下也有基础回弹", () => {
    const bounce = landingBounce(0);
    expect(bounce.lift).toBeGreaterThan(0);
    expect(bounce.squash).toBeGreaterThan(0);
  });

  it("速度越快回弹越大，但有上限", () => {
    const slow = landingBounce(0.2);
    const fast = landingBounce(1.2);
    expect(fast.lift).toBeGreaterThan(slow.lift);
    expect(landingBounce(999).lift).toBeLessThanOrEqual(21);
    expect(landingBounce(999).squash).toBeLessThanOrEqual(0.1);
  });

  it("非法速度当作 0", () => {
    expect(landingBounce(Number.NaN).lift).toBe(landingBounce(0).lift);
  });
});

describe("pointerSpeed 拖拽速度", () => {
  it("两个采样点算距离/时间", () => {
    const speed = pointerSpeed({ x: 0, y: 0, t: 0 }, { x: 30, y: 40, t: 100 });
    expect(speed).toBeCloseTo(0.5, 5); // 50px / 100ms
  });

  it("没有上一个点 / 时间差 ≤0 → 0", () => {
    expect(pointerSpeed(null, { x: 1, y: 1, t: 100 })).toBe(0);
    expect(pointerSpeed({ x: 0, y: 0, t: 100 }, { x: 10, y: 0, t: 100 })).toBe(0);
  });
});

describe("presenceFlags 设置开关", () => {
  it("老设置文件里没有这些字段时全部视为开", () => {
    const flags = presenceFlags({});
    expect(flags).toEqual({
      gaze: true,
      blink: true,
      landing: true,
      shadow: true,
      panelMotion: true,
    });
    expect(allPresenceOn(flags)).toBe(true);
  });

  it("显式 false 才算关，缺省 / undefined 都算开", () => {
    const flags = presenceFlags({ presenceGaze: false, presenceShadow: undefined });
    expect(flags.gaze).toBe(false);
    expect(flags.shadow).toBe(true);
    expect(allPresenceOn(flags)).toBe(false);
  });

  it("五项互相独立", () => {
    const flags = presenceFlags({ presenceBlink: false });
    expect(flags.blink).toBe(false);
    expect(flags.gaze && flags.landing && flags.shadow && flags.panelMotion).toBe(true);
  });
});
