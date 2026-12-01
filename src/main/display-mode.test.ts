import { describe, expect, it } from "vitest";
import {
  DISPLAY_MODES,
  isClickThroughEnabled,
  needsHitPolling,
  normalizeDisplayMode,
  shouldAlwaysOnTop,
} from "./display-mode";

describe("normalizeDisplayMode 读取设置", () => {
  it("window / floating 原样保留", () => {
    expect(normalizeDisplayMode("window")).toBe("window");
    expect(normalizeDisplayMode("floating")).toBe("floating");
  });

  it("老配置没有这个字段、或存了看不懂的值，都回落到全局悬浮", () => {
    expect(normalizeDisplayMode(undefined)).toBe("floating");
    expect(normalizeDisplayMode(null)).toBe("floating");
    expect(normalizeDisplayMode("")).toBe("floating");
    expect(normalizeDisplayMode("全局悬浮")).toBe("floating");
    expect(normalizeDisplayMode(1)).toBe("floating");
  });
});

describe("shouldAlwaysOnTop 置顶判定", () => {
  it("全局悬浮：跟随用户的「始终置顶」", () => {
    expect(shouldAlwaysOnTop("floating", true)).toBe(true);
    expect(shouldAlwaysOnTop("floating", false)).toBe(false);
  });

  it("仅窗口内：永远不置顶，哪怕用户开着「始终置顶」", () => {
    expect(shouldAlwaysOnTop("window", true)).toBe(false);
  });
});

describe("穿透与命中检测", () => {
  it("只有全局悬浮才整窗穿透、才需要逐帧命中检测", () => {
    expect(isClickThroughEnabled("floating")).toBe(true);
    expect(isClickThroughEnabled("window")).toBe(false);
    expect(needsHitPolling("floating")).toBe(true);
    expect(needsHitPolling("window")).toBe(false);
  });
});

describe("DISPLAY_MODES 选项", () => {
  it("两个模式都有中文名，且值合法", () => {
    expect(DISPLAY_MODES).toHaveLength(2);
    for (const option of DISPLAY_MODES) {
      expect(normalizeDisplayMode(option.value)).toBe(option.value);
      expect(option.label.length).toBeGreaterThan(0);
    }
  });
});
