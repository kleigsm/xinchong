import { describe, expect, it } from "vitest";
import { getHitTestEpoch, invalidateHitTestState } from "./hit-test-state";

describe("BUG-036 命中检测状态失效", () => {
  it("显示模式重写穿透设置后，epoch 递增并迫使 hit-test 重新应用 inside", () => {
    const before = getHitTestEpoch();
    invalidateHitTestState();
    expect(getHitTestEpoch()).toBeGreaterThan(before);
  });
});
