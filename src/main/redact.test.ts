import { describe, expect, it } from "vitest";
import { redactSettings, redactText } from "./redact";

const HOME = "C:\\Users\\20982";
const CTX = { home: HOME, user: "20982" };

describe("redactText 家目录脱敏", () => {
  it("Windows 反斜杠路径整体替换成 %USER%", () => {
    const text = `userData=${HOME}\\AppData\\Roaming\\xinchong`;
    expect(redactText(text, CTX)).toBe("userData=%USER%\\AppData\\Roaming\\xinchong");
  });

  it("同样路径用正斜杠出现时也替换", () => {
    const text = `C:/Users/20982/AppData/Roaming/xinchong`;
    expect(redactText(text, CTX)).toBe("%USER%/AppData/Roaming/xinchong");
  });

  it("大小写不同的路径也替换（Windows 路径不区分大小写）", () => {
    const text = "c:\\users\\20982\\Desktop";
    expect(redactText(text, CTX)).toBe("%USER%\\Desktop");
  });

  it("单独出现的用户名也替换掉", () => {
    expect(redactText("owner=20982, ok", CTX)).toBe("owner=%USER%, ok");
  });

  it("用户名出现在更长的数字串里时不误伤", () => {
    // 20982 是 1209824 的子串，不能替换
    expect(redactText("id=1209824", CTX)).toBe("id=1209824");
  });
});

describe("redactText 密钥脱敏", () => {
  it("sk- 开头的 Key 被抹掉", () => {
    const text = "Authorization: sk-abcdefgh12345678";
    expect(redactText(text, CTX)).toContain("[REDACTED-KEY]");
    expect(redactText(text, CTX)).not.toContain("abcdefgh12345678");
  });

  it("Bearer token 被抹掉", () => {
    const text = "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload";
    expect(redactText(text, CTX)).toContain("Bearer [REDACTED]");
    expect(redactText(text, CTX)).not.toContain("eyJhbGciOiJIUzI1NiJ9");
  });

  it("没有敏感信息的文本原样返回", () => {
    const text = "app=0.1.1 electron=45.2.1 platform=win32-x64";
    expect(redactText(text, CTX)).toBe(text);
  });
});

describe("redactSettings 设置对象脱敏", () => {
  it("丢掉 key / token / secret / password 字段", () => {
    const settings = {
      volume: 0.6,
      personality: "shy",
      chatKey: "sk-should-not-leak",
      apiToken: "abc",
      clientSecret: "xyz",
      dbPassword: "p",
    };
    const out = redactSettings(settings);
    expect(out).toEqual({ volume: 0.6, personality: "shy" });
  });

  it("普通字段一个不少", () => {
    const out = redactSettings({ a: 1, b: true, c: "x" });
    expect(Object.keys(out)).toEqual(["a", "b", "c"]);
  });
});
