// 豆包 / 火山方舟 Seedream 协议 E2E（本地 fake server，不调用真实豆包、不产生费用）
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn, execFileSync, spawnSync } from "node:child_process";

const ROOT = "D:/xinchong";
const AUDIT = "D:/xinchongup/.t/audit";
const EV = path.join(AUDIT, "evidence", "ai-sprite-doubao");
const FIX = path.join(AUDIT, "ai-sprite-fixtures");
const PROFILE = path.join(AUDIT, "profile-ai-sprite-doubao");
const OUT = path.join(AUDIT, "ai-sprite-out-doubao");
const PORT = 9274;
const SERVER_PORT = 9281;
const ARK = "https://ark.cn-beijing.volces.com/api/v3";
const LOCAL_BASE = `http://127.0.0.1:${SERVER_PORT}/api/v3`;
const MODEL = "doubao-seedream-5-0-pro-260628";
const ELECTRON = path.join(ROOT, "node_modules", "electron", "dist", "electron.exe");
const PY = "C:/Users/20982/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe";
fs.mkdirSync(EV, { recursive: true });
for (const p of [PROFILE, OUT]) fs.rmSync(p, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let serverMode = "normal";
const calls = [];
const fix = {};
for (const name of ["character", "batch-idleA", "batch-idleB", "batch-click", "batch-drag", "batch-sleep"]) {
  fix[name] = fs.readFileSync(path.join(FIX, name + ".png"));
}
function kindOfPrompt(text) {
  if (text.includes("Redraw the single main subject")) return "character";
  if (text.includes("idle breathing loop, frames 1-4")) return "idleA";
  if (text.includes("idle breathing loop, frames 5-8")) return "idleB";
  if (text.includes("happy reaction to a gentle poke")) return "click";
  if (text.includes("picked up by the collar")) return "drag";
  if (text.includes("falling asleep")) return "sleep";
  return "unknown";
}
const server = http.createServer(async (req, res) => {
  const send = (code, obj) => {
    if (res.writableEnded) return;
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (req.method !== "POST" || req.url !== "/api/v3/images/generations") return send(404, { error: { message: "not found" } });
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  let body = null;
  try {
    body = JSON.parse(raw);
  } catch {}
  const kind = body ? kindOfPrompt(String(body.prompt ?? "")) : "unknown";
  const rec = {
    at: new Date().toISOString(),
    path: req.url,
    contentType: req.headers["content-type"] ?? "",
    authOk: req.headers.authorization === "Bearer sk-doubao-test-key",
    model: body?.model ?? null,
    kind,
    promptLen: typeof body?.prompt === "string" ? body.prompt.length : 0,
    imageDataUrl: typeof body?.image === "string" ? body.image.startsWith("data:image/png;base64,") : false,
    imageBytes: typeof body?.image === "string" ? Math.floor((body.image.length - 22) * 0.75) : 0,
    size: body?.size ?? null,
    response_format: body?.response_format ?? null,
    watermark: body?.watermark,
    n: body?.n,
    hasBackground: body ? Object.prototype.hasOwnProperty.call(body, "background") : null,
    hasOutputFormat: body ? Object.prototype.hasOwnProperty.call(body, "output_format") : null,
  };
  calls.push(rec);
  if (serverMode === "slow") await sleep(1500);
  if (!rec.authOk || serverMode === "bad_auth") return send(401, { error: { code: "AuthenticationError", message: "synthetic doubao unauthorized" } });
  if (serverMode === "fail_click" && kind === "click") return send(500, { error: { message: "synthetic doubao failure" } });
  const map = {
    character: "character",
    idleA: "batch-idleA",
    idleB: "batch-idleB",
    click: "batch-click",
    drag: "batch-drag",
    sleep: "batch-sleep",
  };
  const fixture = map[kind];
  if (!fixture) return send(400, { error: { code: "InvalidParameter", message: "unknown prompt" } });
  return send(200, {
    model: MODEL,
    created: Math.floor(Date.now() / 1000),
    data: [{ b64_json: fix[fixture].toString("base64"), size: "2048x2048" }],
    usage: { generated_images: 1 },
  });
});
await new Promise((resolve) => server.listen(SERVER_PORT, "127.0.0.1", resolve));

async function targets() {
  return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter((t) => t.type === "page");
}
async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res, { once: true }); ws.addEventListener("error", rej, { once: true }); });
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, { resolve, reject });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  await send("Runtime.enable");
  await send("Page.enable");
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error("eval: " + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  const screenshot = async (name) => {
    const s = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(EV, name + ".png"), Buffer.from(s.data, "base64"));
  };
  return { ws, send, evaluate, screenshot };
}
async function waitFor(fn, timeoutMs = 60000, intervalMs = 250) {
  const start = Date.now();
  let lastErr = "";
  while (Date.now() - start < timeoutMs) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      lastErr = String(e);
    }
    await sleep(intervalMs);
  }
  throw new Error("waitFor timeout: " + lastErr);
}
function killTree(pid) {
  try { execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
}
const logStream = fs.createWriteStream(path.join(EV, "electron.log"));
let child = null;
let S = null;
async function launch() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.XINCHONG_OPEN_SETTINGS = "1";
  child = spawn(ELECTRON, [".", "--no-sandbox", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`], {
    cwd: ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(logStream, { end: false });
  child.stderr.pipe(logStream, { end: false });
  let all = [];
  await waitFor(async () => {
    all = await targets();
    return all.some((t) => t.url.includes("/settings/index.html"));
  }, 30000, 500);
  const t = all.find((x) => x.url.includes("/settings/index.html"));
  S = await connect(t);
  await waitFor(async () => S.evaluate(`!!document.getElementById('ai-provider')`), 20000);
}
function verifyPng(file) {
  const code = [
    "from PIL import Image; import sys,json",
    "im=Image.open(sys.argv[1]).convert('RGBA'); w,h=im.size; px=im.load(); cells=[]; white=0",
    "for r in range(5):",
    "  for c in range(4):",
    "    n=0",
    "    for y in range(r*256,(r+1)*256,2):",
    "      for x in range(c*256,(c+1)*256,2):",
    "        if px[x,y][3] > 24: n+=1",
    "        if px[x,y][3] > 0 and px[x,y][:3]==(255,255,255): white+=1",
    "    cells.append(n>0)",
    "print(json.dumps({'w':w,'h':h,'nonEmpty':sum(cells),'opaqueWhiteSamples':white,'alphaCorners':[px[0,0][3],px[w-1,0][3],px[0,h-1][3],px[w-1,h-1][3]]}))",
  ].join("\n");
  const r = spawnSyncSafe(PY, ["-c", code, file]);
  return r ? JSON.parse(r) : { error: "python verify failed" };
}
function spawnSyncSafe(exe, args) {
  const r = spawnSync(exe, args, { encoding: "utf8" });
  if (r.status !== 0) return null;
  return r.stdout.trim();
}

const checks = {};
const out = { at: new Date().toISOString(), checks };
function check(id, pass, detail) {
  checks[id] = { pass: !!pass, detail: detail ?? null };
  console.log(`${pass ? "PASS" : "FAIL"} ${id}`);
}
const profileTmp = () => path.join(PROFILE, "ai-sprites", "tmp");

const snap = async (name) => {
  const target = name.includes("config") ? "document.getElementById('ai-base-url')?.closest('.card')" : "document.getElementById('ai-sprite-dynamic')";
  await S.evaluate(`${target}?.scrollIntoView({ block: 'center' })`);
  await sleep(350);
  await S.screenshot(name);
};

try {
  await launch();
  let st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("initial: idle, no result, no key; provider default openai", st.task.stage === "idle" && st.result === null && st.hasKey === false && (await S.evaluate(`document.getElementById('ai-provider').value`)) === "openai", st);
  const options = await S.evaluate(`[...document.querySelectorAll('#ai-provider option')].map(o => o.value)`);
  check("UI: interface selector has openai + doubao options", JSON.stringify(options) === JSON.stringify(["openai", "doubao"]), options);

  // UI: choose doubao -> default base/model auto fill
  await S.evaluate(`(() => { const s=document.getElementById('ai-provider'); s.value='doubao'; s.dispatchEvent(new Event('change', {bubbles:true})); return true; })()`);
  await sleep(200);
  const filled = await S.evaluate(`({ base: document.getElementById('ai-base-url').value, model: document.getElementById('ai-model-input').value, hint: document.getElementById('ai-provider-hint').textContent })`);
  check("UI choose doubao: default base URL = Ark Beijing v3", filled.base === ARK, filled.base);
  check("UI choose doubao: default model = current Seedream 5.0 pro id (editable)", filled.model === MODEL, filled.model);
  check("UI choose doubao: hint explains images/generations + JSON", filled.hint.includes("images/generations") && filled.hint.includes("Base URL"), filled.hint);
  check("config autofill did not call any API yet", calls.length === 0, calls.length);

  // fill key and save through actual UI. 把 Base URL 改成自定义地址（指向本地 fake），
  // 验证豆包协议的自定义 Base URL 覆盖；绝不把 fake Key 发给真实火山域名。
  await S.evaluate(`(() => { document.getElementById('ai-base-url').value=${JSON.stringify(LOCAL_BASE)}; document.getElementById('ai-image-key').value='sk-doubao-test-key'; document.querySelector('[data-action="ai-save-config"]').click(); return true; })()`);
  await waitFor(async () => {
    const s = await S.evaluate(`window.api.getSettings()`);
    const x = await S.evaluate(`window.api.aiSpriteStatus()`);
    return s.aiImageProvider === "doubao" && s.aiImageBaseUrl === LOCAL_BASE && s.aiImageModel === MODEL && x.hasKey === true;
  }, 15000);
  await sleep(500);
  check("save config: provider/base/model persisted, key saved, no API call", calls.length === 0 && (await S.evaluate(`window.api.aiSpriteKeyHint()`)) !== null, { calls: calls.length });
  await snap("01-doubao-config");

  // illustration flow through UI generate button
  const pick = await S.evaluate(`window.api.aiSpritePickSource('illustration', ${JSON.stringify(path.join(FIX, "illustration.png"))})`);
  check("doubao illustration pick accepted", pick.ok === true, pick);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-generate"]')`), 8000);
  await S.evaluate(`(() => { const c=document.getElementById('ai-consent'); if(!c.checked) c.click(); document.querySelector('[data-action="ai-generate"]').click(); return true; })()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "ready", 60000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("doubao illustration: ready after 5 JSON generations calls", st.task.usedCalls === 5 && calls.length === 5 && st.result?.width === 1024 && st.result?.height === 1280, { used: st.task.usedCalls, calls: calls.map((c) => c.kind), result: st.result });
  check(
    "every doubao request: POST /api/v3/images/generations JSON, Bearer, data URL image, model/size/response_format/watermark",
    calls.every((c) => c.path === "/api/v3/images/generations" && String(c.contentType).includes("application/json") && c.authOk && c.model === MODEL && c.imageDataUrl && c.imageBytes > 1000 && c.size === "2048x2048" && c.response_format === "b64_json" && c.watermark === false && c.kind !== "unknown" && c.promptLen > 200),
    calls.map((c) => ({ kind: c.kind, path: c.path, model: c.model, size: c.size, b64: c.response_format, watermark: c.watermark, imageDataUrl: c.imageDataUrl, imageBytes: c.imageBytes })),
  );
  check("doubao request does NOT send OpenAI-only n; no background/output_format guesses", calls.every((c) => c.n === undefined && c.hasBackground === false && c.hasOutputFormat === false), calls.map((c) => ({ n: c.n, background: c.hasBackground, output_format: c.hasOutputFormat })));
  const spritePath = path.join(PROFILE, "ai-sprites", "current", "sprite.png");
  const png = verifyPng(spritePath);
  check("doubao generated sprite PNG: 1024x1280, 20 non-empty cells, transparent corners, no opaque white squares", png.w === 1024 && png.h === 1280 && png.nonEmpty === 20 && png.opaqueWhiteSamples === 0 && png.alphaCorners.every((a) => a === 0), png);
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-export"]') && document.querySelector('img[data-ai-preview="sprite"]')?.src?.startsWith('data:image')`), 8000);
  await snap("02-doubao-ready");

  // export via test path
  const ex = await S.evaluate(`window.api.aiSpriteExport(${JSON.stringify(path.join(OUT, "豆包测试雪碧图"))})`);
  check("doubao sprite exports to a user-named PNG", ex.ok === true && fs.existsSync(path.join(OUT, "豆包测试雪碧图.png")), ex);

  // photo flow: redraw + confirm + 5 batches => 6 calls via doubao
  await S.evaluate(`window.api.aiSpriteReset()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle");
  const beforePhoto = calls.length;
  await S.evaluate(`window.api.aiSpritePickSource('photo', ${JSON.stringify(path.join(FIX, "photo.png"))})`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-redraw"]')`), 8000);
  await S.evaluate(`(() => { const c=document.getElementById('ai-consent'); if(!c.checked) c.click(); document.querySelector('[data-action="ai-redraw"]').click(); return true; })()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "character-ready", 30000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("doubao photo: 1 redraw call -> character-ready, waits for confirmation", calls.length === beforePhoto + 1 && calls[beforePhoto].kind === "character" && st.task.stage === "character-ready" && st.hasCharacter === true, { calls: calls.slice(beforePhoto).map((c) => c.kind), stage: st.task.stage });
  await S.evaluate(`document.querySelector('[data-action="ai-confirm-character"]').click()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "character-confirmed", 8000);
  await S.evaluate(`document.querySelector('[data-action="ai-generate"]').click()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "ready", 60000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("doubao photo: total 6 calls, result sourceKind photo, usedCalls 6", calls.length === beforePhoto + 6 && st.task.usedCalls === 6 && st.result?.sourceKind === "photo", { calls: calls.slice(beforePhoto).map((c) => c.kind), used: st.task.usedCalls });
  check("doubao photo requests all JSON data URL & same endpoint", calls.slice(beforePhoto).every((c) => c.authOk && c.imageDataUrl && c.imageBytes > 1000 && c.size === "2048x2048" && c.response_format === "b64_json"));
  check("doubao temp dir cleaned after success", !fs.existsSync(profileTmp()));
  await snap("03-doubao-photo-ready");

  // auth failure: stops after 1 call, no wasted loop (server-mode 401)
  await S.evaluate(`window.api.aiSpriteReset()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle");
  serverMode = "bad_auth";
  const beforeBad = calls.length;
  await S.evaluate(`window.api.aiSpritePickSource('illustration', ${JSON.stringify(path.join(FIX, "illustration.png"))})`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await S.evaluate(`window.api.aiSpriteGenerate(true)`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "failed", 20000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("doubao 401: only 1 call, failed task lists all batches, human-readable 401", calls.length === beforeBad + 1 && st.task.usedCalls === 1 && st.task.failedBatches.length === 5 && String(st.task.error).includes("401"), { calls: calls.length - beforeBad, used: st.task.usedCalls, error: st.task.error });
  await snap("04-doubao-auth-error");
} catch (error) {
  check("doubao E2E completed without exception", false, String(error?.stack ?? error));
  console.error(error);
} finally {
  try { if (child && !child.killed) killTree(child.pid); } catch {}
  server.close();
  logStream.end();
}

const summary = { passed: Object.values(checks).filter((c) => c.pass).length, failed: Object.values(checks).filter((c) => !c.pass).length, total: Object.keys(checks).length };
fs.writeFileSync(path.join(EV, "doubao-e2e.json"), JSON.stringify(out, null, 2));
fs.writeFileSync(path.join(EV, "doubao-e2e-summary.json"), JSON.stringify({ at: out.at, summary, checks }, null, 2));
console.log("SUMMARY " + JSON.stringify(summary));
process.exit(summary.failed ? 1 : 0);
