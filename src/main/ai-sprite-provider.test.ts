import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requestImageEdits } from "./ai-sprite-provider";

/**
 * 只测本地 HTTP 事实：multipart、Bearer、b64_json / url 两种响应、错误分类。
 * 不访问真实厂商、不产生费用。
 */

interface Seen {
  url: string;
  auth: string;
  contentType: string;
  body: string;
}

const seen: Seen[] = [];
let mode: "b64" | "url" | "401" | "500" | "badjson" | "empty" = "b64";
const imageA = Buffer.from("fake-png-A");
const imageB = Buffer.from("fake-png-B");
let baseUrl = "";
let server: http.Server;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/files/A.png") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(imageB);
      return;
    }
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      seen.push({ url: req.url ?? "", auth: String(req.headers.authorization ?? ""), contentType: String(req.headers["content-type"] ?? ""), body });
      if (mode === "401") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "bad key from test" } }));
        return;
      }
      if (mode === "500") {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "synthetic upstream" } }));
        return;
      }
      if (mode === "badjson") {
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end("<html>not json</html>");
        return;
      }
      if (mode === "empty") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [] }));
        return;
      }
      const port = (server.address() as AddressInfo).port;
      const data =
        mode === "url"
          ? [{ url: `http://127.0.0.1:${port}/files/A.png` }]
          : [{ b64_json: imageA.toString("base64") }];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const baseRequest = () => ({
  baseUrl,
  model: "mock-image-1",
  apiKey: "sk-test-key",
  prompt: "hello prompt 中文",
  image: Buffer.from("reference-bytes"),
});

describe("requestImageEdits", () => {
  it("POST 到 {base}/images/edits，multipart 带 model/prompt/n/size/image，Authorization Bearer", async () => {
    mode = "b64";
    seen.length = 0;
    const out = await requestImageEdits(baseRequest());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.images[0].equals(imageA)).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("/v1/images/edits");
    expect(seen[0].auth).toBe("Bearer sk-test-key");
    expect(seen[0].contentType.startsWith("multipart/form-data;")).toBe(true);
    expect(seen[0].body).toContain('name="model"');
    expect(seen[0].body).toContain("mock-image-1");
    expect(seen[0].body).toContain('name="prompt"');
    expect(seen[0].body).toContain("hello prompt");
    expect(seen[0].body).toContain('name="n"');
    expect(seen[0].body).toContain('name="size"');
    expect(seen[0].body).toContain("1024x1024");
    expect(seen[0].body).toContain('name="image"');
    expect(seen[0].body).toContain("reference.png");
  });

  it("url 响应会再下载图片字节", async () => {
    mode = "url";
    const out = await requestImageEdits(baseRequest());
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.images[0].equals(imageB)).toBe(true);
  });

  it("401 不重试（retryable=false），消息点明 Key 无效", async () => {
    mode = "401";
    const out = await requestImageEdits(baseRequest());
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.retryable).toBe(false);
      expect(out.status).toBe(401);
      expect(out.error).toContain("Key 无效");
      expect(out.error).toContain("bad key from test");
    }
  });

  it("500 / 空 data 可重试", async () => {
    mode = "500";
    const a = await requestImageEdits(baseRequest());
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.retryable).toBe(true);
    mode = "empty";
    const b = await requestImageEdits(baseRequest());
    expect(b.ok).toBe(false);
    if (!b.ok) {
      expect(b.retryable).toBe(true);
      expect(b.error).toContain("没有返回图片");
    }
  });

  it("不是 JSON / 没填 Key 都明确报错", async () => {
    mode = "badjson";
    const a = await requestImageEdits(baseRequest());
    expect(a.ok).toBe(false);
    if (!a.ok) {
      expect(a.retryable).toBe(false);
      expect(a.error).toContain("不是 JSON");
    }
    const b = await requestImageEdits({ ...baseRequest(), apiKey: "   " });
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error).toContain("还没有配置图像 API Key");
  });
});
