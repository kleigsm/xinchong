import { describe, expect, it } from "vitest";
import { alphaBoundingBox, removeConnectedBackground, transparentRatio } from "./ai-sprite-pixels";

function bitmap(width: number, height: number, b = 255, g = 255, r = 255, a = 255): Uint8Array {
  const buf = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 4] = b;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = r;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

function put(buf: Uint8Array, width: number, x: number, y: number, b: number, g: number, r: number, a = 255): void {
  const i = (y * width + x) * 4;
  buf[i] = b;
  buf[i + 1] = g;
  buf[i + 2] = r;
  buf[i + 3] = a;
}

describe("alphaBoundingBox", () => {
  it("只框出非透明像素，忽略透明边缘", () => {
    const w = 6;
    const h = 5;
    const buf = bitmap(w, h, 0, 0, 0, 0);
    put(buf, w, 1, 1, 10, 10, 10);
    put(buf, w, 4, 3, 10, 10, 10);
    expect(alphaBoundingBox(buf, w, h)).toEqual({ x: 1, y: 1, width: 4, height: 3 });
  });

  it("全透明返回 null", () => {
    expect(alphaBoundingBox(bitmap(3, 3, 0, 0, 0, 0), 3, 3)).toBeNull();
  });
});

describe("transparentRatio", () => {
  it("统计 alpha < 250 的像素比例", () => {
    const buf = bitmap(4, 4, 0, 0, 0, 0);
    for (let i = 0; i < 4; i += 1) put(buf, 4, i, 0, 255, 255, 255);
    expect(transparentRatio(buf, 4, 4)).toBe(0.75);
  });
});

describe("removeConnectedBackground（autoMatte 兜底）", () => {
  it("白底 + 深色角色：只清边缘连通白底，角色不透明保留", () => {
    const w = 7;
    const h = 7;
    const buf = bitmap(w, h);
    for (let y = 2; y <= 4; y += 1) for (let x = 2; x <= 4; x += 1) put(buf, w, x, y, 40, 40, 40);
    const result = removeConnectedBackground(buf, w, h);
    expect(result).toEqual({ ok: true, removed: true });
    expect(buf[(0 * w + 0) * 4 + 3]).toBe(0);
    expect(buf[(3 * w + 3) * 4 + 3]).toBe(255);
    expect(transparentRatio(buf, w, h)).toBeGreaterThan(0.3);
  });

  it("角色内部被深色轮廓包围的白色不会被误抠", () => {
    const w = 7;
    const h = 7;
    const buf = bitmap(w, h);
    // (2,2)-(4,4) 外圈深色，中心 (3,3) 仍是白色
    for (let y = 2; y <= 4; y += 1) {
      for (let x = 2; x <= 4; x += 1) {
        if (x === 3 && y === 3) continue;
        put(buf, w, x, y, 40, 40, 40);
      }
    }
    const result = removeConnectedBackground(buf, w, h);
    expect(result.ok).toBe(true);
    expect(buf[(3 * w + 3) * 4 + 3]).toBe(255);
    expect(buf[(1 * w + 1) * 4 + 3]).toBe(0);
  });

  it("已经是透明底的图原样通过（removed=false）", () => {
    const buf = bitmap(4, 4, 0, 0, 0, 0);
    put(buf, 4, 1, 1, 20, 20, 20);
    const result = removeConnectedBackground(buf, 4, 4);
    expect(result).toEqual({ ok: true, removed: false });
    expect(buf[(1 * 4 + 1) * 4 + 3]).toBe(255);
  });

  it("边缘颜色不统一的背景拒绝处理并给出原因", () => {
    const w = 6;
    const h = 6;
    const buf = bitmap(w, h);
    for (let x = 0; x < w; x += 1) put(buf, w, x, 0, 0, 0, 0);
    put(buf, w, 0, 1, 255, 0, 0);
    put(buf, w, 5, 1, 0, 255, 0);
    put(buf, w, 0, 5, 0, 0, 255);
    const result = removeConnectedBackground(buf, w, h);
    expect(result.ok).toBe(false);
    expect(result.removed).toBe(false);
    expect(result.reason).toContain("不统一");
  });
});
