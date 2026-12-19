import { describe, expect, it } from "vitest";
import {
  HIT_TEST_REARM_HEARTBEAT_MS,
  shouldRearmHitTestInput,
} from "./hit-test-rearm";

describe("BUG-038 命中检测输入心跳 rearm", () => {
  const base = { visible: true, inside: true, dragging: false, now: 10_000, lastRearmAt: 0 };

  it("光标在桌宠上且从未 rearm 时立即触发", () => {
    expect(shouldRearmHitTestInput(base)).toBe(true);
  });

  it("光标在桌宠上超过心跳周期后再次触发", () => {
    expect(
      shouldRearmHitTestInput({
        ...base,
        lastRearmAt: base.now - HIT_TEST_REARM_HEARTBEAT_MS,
      }),
    ).toBe(true);
    expect(
      shouldRearmHitTestInput({
        ...base,
        lastRearmAt: base.now - HIT_TEST_REARM_HEARTBEAT_MS + 1,
      }),
    ).toBe(false);
  });

  it("光标不在桌宠上、窗口隐藏或正在拖拽时都不触发", () => {
    expect(shouldRearmHitTestInput({ ...base, inside: false })).toBe(false);
    expect(shouldRearmHitTestInput({ ...base, visible: false })).toBe(false);
    expect(shouldRearmHitTestInput({ ...base, dragging: true })).toBe(false);
  });
});
