import { describe, expect, it } from "vitest";
import {
  DEFAULT_DOUBAO_BASE_URL,
  DEFAULT_DOUBAO_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  AI_SPRITE_AUTO_MAX_CALLS,
  AI_SPRITE_BATCHES,
  AI_SPRITE_CELL,
  AI_SPRITE_CHARACTER_PROMPT,
  AI_SPRITE_COLUMNS,
  AI_SPRITE_HEIGHT,
  AI_SPRITE_ROWS,
  AI_SPRITE_TOTAL_FRAMES,
  AI_SPRITE_WIDTH,
  aiDoubaoImageUrl,
  aiImageEditUrl,
  aiImageHost,
  aiProviderUrl,
  aiSpriteBatch,
  aiSpriteHttpError,
  defaultAiSpriteExportName,
  emptyAiSpriteTask,
  normalizeAiBaseUrl,
  normalizeAiImageProvider,
  validateAiProviderFields,
} from "./ai-sprite";

describe("AI 雪碧图规格常量", () => {
  it("4 列 × 5 行 × 每格 256 = 1024×1280 / 20 帧", () => {
    expect(AI_SPRITE_COLUMNS).toBe(4);
    expect(AI_SPRITE_ROWS).toBe(5);
    expect(AI_SPRITE_CELL).toBe(256);
    expect(AI_SPRITE_WIDTH).toBe(1024);
    expect(AI_SPRITE_HEIGHT).toBe(1280);
    expect(AI_SPRITE_TOTAL_FRAMES).toBe(20);
    expect(AI_SPRITE_AUTO_MAX_CALLS).toBe(12);
    expect(emptyAiSpriteTask().failedBatches).toEqual([]);
  });

  it("5 批动画按顺序无缝覆盖 0–19 帧", () => {
    expect(AI_SPRITE_BATCHES.map((b) => b.id)).toEqual(["idleA", "idleB", "click", "drag", "sleep"]);
    const covered = AI_SPRITE_BATCHES.flatMap((b) => Array.from({ length: 4 }, (_, i) => b.firstFrame + i));
    expect(covered).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(aiSpriteBatch("sleep").firstFrame).toBe(16);
  });

  it("所有动画 prompt 都是 2×2 白色背景四格 + 同一角色锁；照片 prompt 是单角色白底", () => {
    for (const batch of AI_SPRITE_BATCHES) {
      expect(batch.prompt).toContain("2x2 grid of four equal sequential animation frames");
      expect(batch.prompt).toContain("pure solid white background");
      expect(batch.prompt).toContain("same character identity");
      expect(batch.prompt.length).toBeGreaterThan(250);
    }
    expect(AI_SPRITE_CHARACTER_PROMPT).toContain("single main subject");
    expect(AI_SPRITE_CHARACTER_PROMPT).toContain("#FFFFFF");
    expect(AI_SPRITE_CHARACTER_PROMPT).toContain("One character only");
  });
});

describe("OpenAI 兼容端点与配置", () => {
  it("Base URL 去尾斜杠；用户贴完整 /images/edits 也接受", () => {
    expect(normalizeAiBaseUrl(" https://api.example.com/v1/ ")).toBe("https://api.example.com/v1");
    expect(normalizeAiBaseUrl("https://api.example.com/v1/images/edits")).toBe("https://api.example.com/v1");
    expect(aiImageEditUrl("http://127.0.0.1:9280/v1/")).toBe("http://127.0.0.1:9280/v1/images/edits");
    expect(aiImageHost("http://127.0.0.1:9280/v1")).toBe("127.0.0.1:9280");
  });

  it("豆包 / 火山方舟走 images/generations；贴完整路径也会被归一", () => {
    expect(normalizeAiBaseUrl("https://ark.cn-beijing.volces.com/api/v3/images/generations")).toBe(
      "https://ark.cn-beijing.volces.com/api/v3",
    );
    expect(aiDoubaoImageUrl("https://ark.cn-beijing.volces.com/api/v3")).toBe(
      "https://ark.cn-beijing.volces.com/api/v3/images/generations",
    );
    expect(DEFAULT_DOUBAO_BASE_URL).toBe("https://ark.cn-beijing.volces.com/api/v3");
    expect(DEFAULT_DOUBAO_MODEL).toContain("doubao-seedream");
    expect(DEFAULT_OPENAI_BASE_URL).toBe("https://api.openai.com/v1");
    expect(DEFAULT_OPENAI_MODEL).toContain("gpt-image");
  });

  it("接口类型只接受 openai / doubao；旧设置或脏值回退 openai", () => {
    expect(normalizeAiImageProvider("doubao")).toBe("doubao");
    expect(normalizeAiImageProvider("openai")).toBe("openai");
    expect(normalizeAiImageProvider(undefined)).toBe("openai");
    expect(normalizeAiImageProvider("evil")).toBe("openai");
  });

  it("只接受 http/https URL + 非空模型名", () => {
    expect(validateAiProviderFields({ baseUrl: "http://localhost:1234/v1", model: "x" })).toBeNull();
    expect(validateAiProviderFields({ baseUrl: "", model: "x" })).toContain("Base URL");
    expect(validateAiProviderFields({ baseUrl: "ftp://host/v1", model: "x" })).toContain("http");
    expect(validateAiProviderFields({ baseUrl: "https://host/v1", model: "   " })).toContain("模型");
    expect(aiProviderUrl("not a url")).toBeNull();
  });

  it("HTTP 错误翻成人话并保留可操作建议", () => {
    expect(aiSpriteHttpError(401)).toContain("Key 无效");
    expect(aiSpriteHttpError(404)).toContain("/v1");
    expect(aiSpriteHttpError(429)).toContain("太频繁");
    expect(aiSpriteHttpError(502, "bad gateway")).toContain("HTTP 502");
    expect(aiSpriteHttpError(400, "detail-x")).toContain("detail-x");
  });

  it("默认导出文件名带日期时间且可由用户通过保存对话框修改", () => {
    expect(defaultAiSpriteExportName(new Date(2026, 11, 18, 21, 5))).toBe("xinchong-sprite-20261218-2105.png");
  });
});
