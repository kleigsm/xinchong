import { describe, expect, it } from "vitest";
import {
  checkVoiceFileName,
  checkVoicePackBytes,
  manifestVoiceFiles,
  MAX_VOICE_FILE_BYTES,
  parseVoicePackManifest,
  VOICE_PACK_FORMAT,
  VOICE_PACK_VERSION,
  type VoicePackManifest,
} from "./voice-pack";

function validManifest(overrides: Record<string, unknown> = {}) {
  return {
    format: VOICE_PACK_FORMAT,
    version: VOICE_PACK_VERSION,
    id: "my-own-voice",
    name: "我的声音",
    voice: "本人录音",
    license: "self-recorded",
    authorization: {
      type: "self-recorded",
      holder: "林予炫",
      statement: "我确认这是本人的录音，拥有该声音的使用权，未克隆他人声音",
      confirmed: true,
    },
    files: {
      "5f1a0b9f": "line-01.ogg",
      "259bb4df": "line-02.wav",
    },
    ...overrides,
  };
}

describe("parseVoicePackManifest", () => {
  it("合法 manifest 正常解析（含授权字段）", () => {
    const result = parseVoicePackManifest(JSON.stringify(validManifest()));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const m: VoicePackManifest = result.manifest;
    expect(m.id).toBe("my-own-voice");
    expect(m.files).toEqual({ "5f1a0b9f": "line-01.ogg", "259bb4df": "line-02.wav" });
    expect(m.authorization).toEqual({
      type: "self-recorded",
      holder: "林予炫",
      statement: "我确认这是本人的录音，拥有该声音的使用权，未克隆他人声音",
      confirmed: true,
    });
  });

  it("允许 UTF-8 BOM", () => {
    const result = parseVoicePackManifest("\uFEFF" + JSON.stringify(validManifest()));
    expect(result.ok).toBe(true);
  });

  it("不是合法 JSON / 不是对象都有明确错误", () => {
    expect(parseVoicePackManifest("{")).toMatchObject({ ok: false, error: expect.stringContaining("合法 JSON") });
    expect(parseVoicePackManifest("[]")).toMatchObject({ ok: false, error: expect.stringContaining("必须是对象") });
  });

  it("format / version 不对都拒绝", () => {
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ format: "other" })))).toMatchObject({
      ok: false,
      error: expect.stringContaining("format"),
    });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ version: 2 })))).toMatchObject({
      ok: false,
      error: expect.stringContaining("version"),
    });
  });

  it("id / name / voice / license 必填且有长度限制", () => {
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ id: "" })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ id: "Bad ID" })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ name: "" })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ name: "x".repeat(41) })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ voice: "" })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ license: "" })))).toMatchObject({ ok: false });
  });

  it("缺少 authorization 或授权类型不是 self-recorded 都拒绝", () => {
    const missing = validManifest();
    delete (missing as Record<string, unknown>).authorization;
    expect(parseVoicePackManifest(JSON.stringify(missing))).toMatchObject({ ok: false, error: expect.stringContaining("authorization") });

    const cloned = validManifest({ authorization: { type: "cloned", holder: "x", statement: "x", confirmed: true } });
    expect(parseVoicePackManifest(JSON.stringify(cloned))).toMatchObject({
      ok: false,
      error: expect.stringContaining("self-recorded"),
    });
  });

  it("授权声明 holder / statement / confirmed 必须真实填写", () => {
    const base = validManifest().authorization as Record<string, unknown>;
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ authorization: { ...base, holder: "" } })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ authorization: { ...base, statement: "" } })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ authorization: { ...base, confirmed: false } })))).toMatchObject({
      ok: false,
      error: expect.stringContaining("confirmed"),
    });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ authorization: { ...base, confirmed: "true" } })))).toMatchObject({ ok: false });
  });

  it("files 至少要有一条，且哈希必须是 8 位小写十六进制", () => {
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ files: {} })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ files: { "ABCDEF12": "a.ogg" } })))).toMatchObject({ ok: false });
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ files: { "1234567": "a.ogg" } })))).toMatchObject({ ok: false });
  });

  it("音频文件只允许根目录下的 .ogg/.wav/.mp3，拒绝目录穿越", () => {
    for (const bad of ["../a.ogg", "/a.ogg", "C:\\a.ogg", "sub/a.ogg", "a.exe", "a.txt", ""]) {
      expect(parseVoicePackManifest(JSON.stringify(validManifest({ files: { "5f1a0b9f": bad } })))).toMatchObject({ ok: false });
    }
    for (const good of ["a.ogg", "b.wav", "c.mp3", "A.OGG"]) {
      expect(parseVoicePackManifest(JSON.stringify(validManifest({ files: { "5f1a0b9f": good } })))).toMatchObject({ ok: true });
    }
  });

  it("files 条目超过上限拒绝", () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 201; i++) files[i.toString(16).padStart(8, "0")] = `f${i}.ogg`;
    expect(parseVoicePackManifest(JSON.stringify(validManifest({ files })))).toMatchObject({ ok: false });
  });
});

describe("voice-pack 辅助函数", () => {
  it("checkVoiceFileName 拒绝绝对路径/穿越/非音频", () => {
    expect(checkVoiceFileName("../x.ogg")).toContain("..");
    expect(checkVoiceFileName("D:/x.ogg")).toContain("相对路径");
    expect(checkVoiceFileName("x.exe")).toContain("只支持");
    expect(checkVoiceFileName("ok.mp3")).toBeNull();
  });

  it("manifestVoiceFiles 去重", () => {
    expect(manifestVoiceFiles({ files: { "5f1a0b9f": "same.ogg", "259bb4df": "same.ogg", "00000000": "b.wav" } })).toEqual([
      "same.ogg",
      "b.wav",
    ]);
  });

  it("checkVoicePackBytes 上限校验", () => {
    expect(checkVoicePackBytes(0)).toBeNull();
    expect(checkVoicePackBytes(40 * 1024 * 1024)).toBeNull();
    expect(checkVoicePackBytes(40 * 1024 * 1024 + 1)).toContain("上限");
    expect(MAX_VOICE_FILE_BYTES).toBe(4 * 1024 * 1024);
  });
});
