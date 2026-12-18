import { describe, expect, it } from "vitest";
import { shouldRotateLog } from "./log-rotation";

describe("shouldRotateLog（BUG-033）", () => {
  it("没到 1MB 不轮转", () => {
    expect(shouldRotateLog(1024, 200, 1024 * 1024)).toBe(false);
  });

  it("即将超过上限时轮转", () => {
    expect(shouldRotateLog(1024 * 1024, 1, 1024 * 1024)).toBe(true);
    expect(shouldRotateLog(1024 * 1024 - 100, 101, 1024 * 1024)).toBe(true);
  });

  it("正好等于上限不轮转", () => {
    expect(shouldRotateLog(1024 * 1024 - 100, 100, 1024 * 1024)).toBe(false);
  });

  it("空文件 / 不合法输入不轮转", () => {
    expect(shouldRotateLog(0, 1024 * 1024 + 1, 1024 * 1024)).toBe(false);
    expect(shouldRotateLog(-1, 10, 1024 * 1024)).toBe(false);
    expect(shouldRotateLog(100, 0, 1024 * 1024)).toBe(false);
  });
});
