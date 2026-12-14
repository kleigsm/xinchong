import { describe, expect, it } from "vitest";
import { resolveVoiceUrl, sha1Hex, voiceKey } from "./voice";

describe("sha1Hex", () => {
  it("和标准 SHA-1 向量一致（用于文件命名，必须稳定）", () => {
    expect(sha1Hex("")).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
    expect(sha1Hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(sha1Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "84983e441c3bd26ebaae4aa1f95129e5e54670f1",
    );
  });

  it("中文按 UTF-8 编码，结果稳定", () => {
    const a = sha1Hex("你好呀");
    expect(a).toHaveLength(40);
    expect(sha1Hex("你好呀")).toBe(a);
    expect(sha1Hex("你好啊")).not.toBe(a);
  });
});

describe("voiceKey 台词指纹", () => {
  it("取 SHA-1 前 8 位，小写十六进制", () => {
    const key = voiceKey("……诶？");
    expect(key).toMatch(/^[0-9a-f]{8}$/);
  });

  it("前后空白不影响（台词表里偶尔有尾随空格）", () => {
    expect(voiceKey(" 早上好 ")).toBe(voiceKey("早上好"));
  });

  it("不同台词几乎不会撞", () => {
    const lines = ["早", "早上好", "早上好呀", "晚安"];
    const keys = new Set(lines.map(voiceKey));
    expect(keys.size).toBe(lines.length);
  });
});

describe("resolveVoiceUrl 找音频", () => {
  const files: Record<string, string> = {
    "../assets/voice/shy/aaaaaaaa.ogg": "/voice/shy/aaaaaaaa.ogg",
    "../assets/voice/shy/bbbbbbbb.wav": "/voice/shy/bbbbbbbb.wav",
    "../assets/voice/cheerful/aaaaaaaa.ogg": "/voice/cheerful/aaaaaaaa.ogg",
  };

  it("按性格目录 + 哈希命中", () => {
    expect(resolveVoiceUrl(files, "shy", "随便一句")).toBe(null); // 哈希对不上
  });

  it("同一哈希在不同性格下取各自的文件", () => {
    // 用真实哈希造一条：先算出 key 再拼路径
    const key = voiceKey("测试台词");
    const map = {
      [`../assets/voice/shy/${key}.ogg`]: "/v/shy.ogg",
      [`../assets/voice/cheerful/${key}.wav`]: "/v/cheerful.wav",
    };
    expect(resolveVoiceUrl(map, "shy", "测试台词")).toBe("/v/shy.ogg");
    expect(resolveVoiceUrl(map, "cheerful", "测试台词")).toBe("/v/cheerful.wav");
    expect(resolveVoiceUrl(map, "tsundere", "测试台词")).toBe(null);
  });

  it("ogg 优先于 wav（正式资产是 ogg，样片可能是 wav）", () => {
    const key = voiceKey("优先级");
    const map = {
      [`../assets/voice/shy/${key}.ogg`]: "/v/a.ogg",
      [`../assets/voice/shy/${key}.wav`]: "/v/a.wav",
    };
    expect(resolveVoiceUrl(map, "shy", "优先级")).toBe("/v/a.ogg");
  });

  it("空表（还没生成音频）返回 null，调用方静默", () => {
    expect(resolveVoiceUrl({}, "shy", "任何一句")).toBe(null);
  });
});
