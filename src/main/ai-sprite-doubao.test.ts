import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requestAiImage, requestDoubaoGeneration } from "./ai-sprite-provider";

/**
 * 豆包 / 火山方舟 Seedream 协议本地单测：
 * JSON 请求（不是 OpenAI multipart）、data URL 参考图、2048×2048 / b64_json / watermark=false。
 */

interface Seen {
  url: string;
  method: string;
  auth: string;
  contentType: string;
  body: Record<string, unknown> | null;
}

const seen: Seen[] = [];
let mode: "b64" | "url" | "401" | "500" | "missing" = "b64";
const imageA = Buffer.from("doubao-image-A");
const imageB = Buffer.from("doubao-image-B");
let baseUrl = "";
let server: http.Server;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/files/doubao.png") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(imageB);
      return;
    }
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let body: Record<string, unknown> | null = null;
      try {
        body = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        body = null;
      }
      seen.push({
        url: req.url ?? "",
        method: req.method ?? "",
        auth: String(req.headers.authorization ?? ""),
        contentType: String(req.headers["content-type"] ?? ""),
        body,
      });
      if (mode === "401") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: "AuthenticationError", message: "doubao invalid key" } }));
        return;
      }
      if (mode === "500") {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "doubao upstream error" } }));
        return;
      }
      if (mode === "missing") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: "InvalidEndpointOrModel.NotFound", message: "model not found" } }));
        return;
      }
      const port = (server.address() as AddressInfo).port;
      const data = mode === "url" ? [{ url: `http://127.0.0.1:${port}/files/doubao.png` }] : [{ b64_json: imageA.toString("base64") }];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ model: "doubao-seedream-test", created: 123, data, usage: { generated_images: 1 } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v3`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const baseRequest = () => ({
  baseUrl,
  model: "doubao-seedream-5-0-pro-260628",
  apiKey: "sk-doubao-test",
  prompt: "draw four frames",
  image: Buffer.from("fake-png-bytes-中文"),
});

describe("豆包 / 火山方舟 Seedream", () => {
  it("POST {base}/images/generations：JSON、Bearer、data URL 参考图、2048×2048、b64_json、无 watermark", async () => {
    mode = "b64";
    seen.length = 0;
    const out = await requestDoubaoGeneration(baseRequest());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.images[0].equals(imageA)).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe("POST");
    expect(seen[0].url).toBe("/api/v3/images/generations");
    expect(seen[0].auth).toBe("Bearer sk-doubao-test");
    expect(seen[0].contentType).toContain("application/json");
    const body = seen[0].body!;
    expect(body.model).toBe("doubao-seedream-5-0-pro-260628");
    expect(body.prompt).toBe("draw four frames");
    expect(body.size).toBe("2048x2048");
    expect(body.response_format).toBe("b64_json");
    expect(body.watermark).toBe(false);
    expect(typeof body.image).toBe("string");
    expect(String(body.image).startsWith("data:image/png;base64,")).toBe(true);
    expect(Buffer.from(String(body.image).split(",")[1], "base64").equals(baseRequest().image)).toBe(true);
    expect(body.n).toBeUndefined();
  });

  it("url 响应会再下载图片字节", async () => {
    mode = "url";
    const out = await requestDoubaoGeneration(baseRequest());
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.images[0].equals(imageB)).toBe(true);
  });

  it("401 不重试且错误人话；500 可重试", async () => {
    mode = "401";
    const a = await requestDoubaoGeneration(baseRequest());
    expect(a.ok).toBe(false);
    if (!a.ok) {
      expect(a.retryable).toBe(false);
      expect(a.status).toBe(401);
      expect(a.error).toContain("Key 无效");
      expect(a.error).toContain("doubao invalid key");
    }
    mode = "500";
    const b = await requestDoubaoGeneration(baseRequest());
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.retryable).toBe(true);
  });

  it("HTTP 200 但 error 对象（模型未开通/未找到）报缺 data，可重试", async () => {
    mode = "missing";
    const out = await requestDoubaoGeneration(baseRequest());
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.retryable).toBe(true);
      expect(out.error).toContain("没有返回图片");
    }
  });

  it("未填 Key / 空模型名 / 非 http(s) Base URL 都拒绝", async () => {
    const noKey = await requestDoubaoGeneration({ ...baseRequest(), apiKey: "" });
    expect(noKey.ok).toBe(false);
    const noModel = await requestDoubaoGeneration({ ...baseRequest(), model: " " });
    expect(noModel.ok).toBe(false);
    const badUrl = await requestDoubaoGeneration({ ...baseRequest(), baseUrl: "ftp://host/api/v3" });
    expect(badUrl.ok).toBe(false);
  });

  it("requestAiImage 按 provider 路由：doubao → JSON generations；openai → multipart edits", async () => {
    mode = "b64";
    seen.length = 0;
    const doubao = await requestAiImage({ ...baseRequest(), provider: "doubao" });
    expect(doubao.ok).toBe(true);
    expect(seen[0].url).toBe("/api/v3/images/generations");
    expect(seen[0].contentType).toContain("application/json");
    // OpenAI 兼容路径只验证命中的 URL 与 multipart（响应也返回 b64，可被同一解析器接收）
    seen.length = 0;
    const openai = await requestAiImage({ ...baseRequest(), provider: "openai" });
    expect(openai.ok).toBe(true);
    expect(seen[0].url).toBe("/api/v3/images/edits");
    expect(seen[0].contentType).toContain("multipart/form-data");
  });
});
