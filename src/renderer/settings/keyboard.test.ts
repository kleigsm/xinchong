import { describe, expect, it } from "vitest";
import { escapeAction, nextNavIndex, shouldUseHighContrast } from "./keyboard";

describe("nextNavIndex 导航方向键", () => {
  it("↓ 往下走一格，末尾回到开头", () => {
    expect(nextNavIndex(0, 10, "ArrowDown")).toBe(1);
    expect(nextNavIndex(9, 10, "ArrowDown")).toBe(0);
  });

  it("↑ 往上走一格，开头跳到末尾", () => {
    expect(nextNavIndex(1, 10, "ArrowUp")).toBe(0);
    expect(nextNavIndex(0, 10, "ArrowUp")).toBe(9);
  });

  it("Home / End 到首尾", () => {
    expect(nextNavIndex(5, 10, "Home")).toBe(0);
    expect(nextNavIndex(5, 10, "End")).toBe(9);
  });

  it("空列表不会算出 -1", () => {
    expect(nextNavIndex(0, 0, "ArrowUp")).toBe(0);
  });

  it("当前索引越界时给一个合法值（防御性）", () => {
    expect(nextNavIndex(-1, 10, "ArrowDown")).toBe(0);
    expect(nextNavIndex(99, 10, "ArrowUp")).toBe(9);
  });
});

describe("shouldUseHighContrast 高对比度判定", () => {
  it("手动打开就开（不管系统设置）", () => {
    expect(shouldUseHighContrast(true, false)).toBe(true);
  });

  it("系统要求更多对比度也开（不管手动开关）", () => {
    expect(shouldUseHighContrast(false, true)).toBe(true);
  });

  it("两者都没有才关", () => {
    expect(shouldUseHighContrast(false, false)).toBe(false);
    expect(shouldUseHighContrast(undefined, false)).toBe(false);
  });
});

describe("escapeAction Esc 的第一下", () => {
  it("焦点在输入类控件里：只退出输入", () => {
    expect(escapeAction("INPUT")).toBe("blur");
    expect(escapeAction("textarea")).toBe("blur");
    expect(escapeAction("SELECT")).toBe("blur");
  });

  it("焦点在按钮 / 空白处：关窗口", () => {
    expect(escapeAction("BUTTON")).toBe("close");
    expect(escapeAction(null)).toBe("close");
  });
});
