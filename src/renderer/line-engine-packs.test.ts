import { describe, expect, it } from "vitest";
import { PACKS } from "./pets";
import { LineEngine } from "./line-engine";

/**
 * P2-7 验收（真实内置台词库）：15 次 click + 5 次 drag 的 20 句不能重复。
 *
 * 之前每个性格 click 只有 12 句，第 13 次就会轮回到前 3 句；
 * 现在 click 池冷却期内用完后接力 idleLong / stretch（都是有录音的轻量短句）。
 */
describe("P2-7 验收 · 真实三套性格台词库", () => {
  for (const id of ["shy", "cheerful", "tsundere"] as const) {
    it(`${id}：15 次 click + 5 次 drag = 20 句不重复`, () => {
      const engine = new LineEngine(PACKS[id].lines, {
        now: () => new Date("2026-12-18T12:00:00"),
        cooldownMs: 5 * 60_000,
      });
      const picked = [
        ...Array.from({ length: 15 }, () => engine.pick("click")),
        ...Array.from({ length: 5 }, () => engine.pick("drag")),
      ];
      expect(picked.every(Boolean)).toBe(true);
      expect(new Set(picked).size).toBe(20);
    });
  }
});
