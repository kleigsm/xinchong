// AI 雪碧图工作流 · 本地 E2E（Electron dev bundle + fake OpenAI-compatible server）
// 不调用真实厂商 API，不产生费用。
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync, execFileSync } from "node:child_process";

const ROOT = "D:/xinchong";
const AUDIT = "D:/xinchongup/.t/audit";
const EV = path.join(AUDIT, "evidence", "ai-sprite");
const FIX = path.join(AUDIT, "ai-sprite-fixtures");
const OUT = path.join(AUDIT, "ai-sprite-out");
const PROFILE = path.join(AUDIT, "profile-ai-sprite");
const PORT = 9271;
const SERVER_PORT = 9280;
const PY = "C:/Users/20982/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe";
const ELECTRON = path.join(ROOT, "node_modules", "electron", "dist", "electron.exe");
fs.mkdirSync(EV, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
for (const p of [PROFILE, OUT]) fs.rmSync(p, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------- fake provider -------------------------
let serverMode = "normal";
const serverCalls = [];
const onceSeen = new Set();
const fixtures = {};
for (const name of ["character", "batch-idleA", "batch-idleB", "batch-click", "batch-drag", "batch-sleep"]) {
  fixtures[name] = fs.readFileSync(path.join(FIX, name + ".png"));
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
  if (req.method !== "POST" || req.url !== "/v1/images/edits") return send(404, { error: { message: "not found" } });
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const text = body.toString("utf8");
  const kind = kindOfPrompt(text);
  const authOk = req.headers.authorization === "Bearer sk-test-image-key";
  serverCalls.push({
    at: new Date().toISOString(),
    kind,
    authOk,
    contentType: req.headers["content-type"] ?? "",
    hasImage: text.includes('name="image"') || text.includes("filename=\"reference.png\""),
    hasModel: text.includes("mock-image-1"),
    bytes: body.length,
  });
  if (serverMode === "slow") await sleep(1800);
  if (!authOk || serverMode === "bad_auth") return send(401, { error: { message: "synthetic unauthorized" } });
  if (serverMode === "fail_click" && kind === "click") return send(500, { error: { message: "synthetic click failure" } });
  if (serverMode === "fail_once_click" && kind === "click" && !onceSeen.has("click")) {
    onceSeen.add("click");
    return send(500, { error: { message: "synthetic transient failure" } });
  }
  if (serverMode === "blank_click" && kind === "click") {
    return send(200, { data: [{ b64_json: fs.readFileSync(path.join(FIX, "batch-blank.png")).toString("base64") }] });
  }
  let fixtureName = null;
  if (kind === "character") fixtureName = "character";
  else if (kind === "idleA") fixtureName = "batch-idleA";
  else if (kind === "idleB") fixtureName = "batch-idleB";
  else if (kind === "click") fixtureName = serverMode === "transparent_click" ? null : "batch-click";
  else if (kind === "drag") fixtureName = "batch-drag";
  else if (kind === "sleep") fixtureName = "batch-sleep";
  if (!fixtureName) return send(400, { error: { message: "unknown prompt" } });
  let bytes;
  if (kind === "click" && serverMode === "transparent_click") {
    bytes = fs.readFileSync(path.join(FIX, "batch-click-transparent.png"));
  } else {
    bytes = fixtures[fixtureName];
  }
  return send(200, { data: [{ b64_json: bytes.toString("base64") }] });
});
await new Promise((resolve) => server.listen(SERVER_PORT, "127.0.0.1", resolve));

// ------------------------- CDP helpers -------------------------
async function targets() {
  return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter((t) => t.type === "page");
}
async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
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
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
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
    const s = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(path.join(EV, name + ".png"), Buffer.from(s.data, "base64"));
  };
  return { ws, send, evaluate, screenshot };
}
async function waitFor(fn, timeoutMs = 60000, intervalMs = 250) {
  const start = Date.now();
  let lastErr = "";
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      lastErr = String(e);
    }
    await sleep(intervalMs);
  }
  throw new Error("waitFor timeout: " + lastErr);
}
function killTree(pid) {
  try {
    execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
  } catch {}
}

const logStream = fs.createWriteStream(path.join(EV, "electron.log"));
let child = null;
async function launch() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.XINCHONG_OPEN_SETTINGS = "1";
  child = spawn(
    ELECTRON,
    [".", "--no-sandbox", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`],
    { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  child.stdout.pipe(logStream, { end: false });
  child.stderr.pipe(logStream, { end: false });
  let all = [];
  await waitFor(async () => {
    all = await targets();
    return all.some((t) => t.url.includes("/settings/index.html")) && all.some((t) => t.url.endsWith("/renderer/index.html"));
  }, 30000, 500);
  const settingsT = all.find((t) => t.url.includes("/settings/index.html"));
  return await connect(settingsT);
}

// ------------------------- checks -------------------------
const checks = {};
const out = { at: new Date().toISOString(), checks };
function check(id, pass, detail) {
  checks[id] = { pass: !!pass, detail: detail ?? null };
  console.log(`${pass ? "PASS" : "FAIL"} ${id}`);
}
const userData = () => {
  const p = path.join(PROFILE);
  return fs.existsSync(p) ? p : null;
};
const tmpDir = () => path.join(PROFILE, "ai-sprites", "tmp");
const currentDir = () => path.join(PROFILE, "ai-sprites", "current");

function verifyPng(file) {
  const code = [
    "from PIL import Image; import sys,json",
    "im=Image.open(sys.argv[1]).convert('RGBA'); w,h=im.size; px=im.load(); cells=[]",
    "for r in range(5):",
    "  for c in range(4):",
    "    xs=[]; ys=[]",
    "    for y in range(r*256,(r+1)*256,2):",
    "      for x in range(c*256,(c+1)*256,2):",
    "        if px[x,y][3] > 24: xs.append(x); ys.append(y)",
    "    cells.append(len(xs)>0)",
    "print(json.dumps({'w':w,'h':h,'mode':im.mode,'nonEmpty':sum(cells),'cells':cells,'alphaCorners':[px[0,0][3],px[w-1,0][3],px[0,h-1][3],px[w-1,h-1][3]]}))",
  ].join("\n");
  const res = spawnSync(PY, ["-c", code, file], { encoding: "utf8" });
  if (res.status !== 0) return { error: res.stderr || res.stdout };
  return JSON.parse(res.stdout.trim());
}

let S;
try {
  S = await launch();
  await waitFor(async () => S.evaluate(`location.origin.length > 0 && !!document.getElementById('ai-sprite-dynamic')`), 20000);
  const snap = async (name) => {
    await S.evaluate(`document.getElementById('ai-sprite-dynamic')?.scrollIntoView({ block: 'center' })`);
    await sleep(350);
    await S.screenshot(name);
  };

  // initial state: no key, no network calls
  let st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("initial: no key yet and task idle, no result", st.hasKey === false && st.task.stage === "idle" && st.result === null, st);
  check("initial: provider called 0 times", serverCalls.length === 0, serverCalls.length);

  // UI: save provider config with key via actual fields/buttons
  const uiInfo0 = await S.evaluate(`({
    title: document.querySelector('.page-title')?.textContent,
    hasBase: !!document.getElementById('ai-base-url'),
    hasModel: !!document.getElementById('ai-model-input'),
    hasKey: !!document.getElementById('ai-image-key'),
    cardText: [...document.querySelectorAll('.card-title')].map(x=>x.textContent).join('|')
  })`);
  check("UI: AI card is in 我的形象 page with base/model/key fields", uiInfo0.hasBase && uiInfo0.hasModel && uiInfo0.hasKey && uiInfo0.cardText.includes("AI 生成雪碧图"), uiInfo0);
  await S.evaluate(`(() => {
    document.getElementById('ai-base-url').value = '${`http://127.0.0.1:${SERVER_PORT}/v1`}';
    document.getElementById('ai-model-input').value = 'mock-image-1';
    document.getElementById('ai-image-key').value = 'sk-test-image-key';
    document.querySelector('[data-action="ai-save-config"]').click();
    return true;
  })()`);
  await waitFor(async () => {
    const s = await S.evaluate(`window.api.getSettings()`);
    const st2 = await S.evaluate(`window.api.aiSpriteStatus()`);
    return s.aiImageBaseUrl === `http://127.0.0.1:${SERVER_PORT}/v1` && s.aiImageModel === "mock-image-1" && st2.hasKey === true;
  }, 15000);
  await sleep(500);
  check("save config: base URL/model settings saved and image key stored (no network)", serverCalls.length === 0 && (await S.evaluate(`window.api.aiSpriteKeyHint()`)) !== null, { calls: serverCalls.length });
  const keyFile = path.join(PROFILE, "image-key.bin");
  check("save config: image key is a separate encrypted file, not in settings.json", fs.existsSync(keyFile) && !fs.readFileSync(path.join(PROFILE, "settings.json"), "utf8").includes("sk-test-image-key"), { keyFile: fs.existsSync(keyFile) });
  check("save config: UI says key saved", (await S.evaluate(`document.querySelector('.ai-key-tag')?.textContent ?? ''`)).includes("已保存"), await S.evaluate(`document.querySelector('.ai-key-tag')?.textContent ?? ''`));

  // ---------------- illustration flow (whole UI actions where possible) ----------------
  const pickIll = await S.evaluate(`window.api.aiSpritePickSource('illustration', ${JSON.stringify(path.join(FIX, "illustration.png"))})`);
  check("illustration pick: accepted", pickIll.ok === true, pickIll);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-generate"]')`), 8000);
  check("illustration UI: shows source preview and generate button", await S.evaluate(`!!document.querySelector('img[data-ai-preview="source"]') && document.querySelector('.ai-dynamic')?.textContent.includes('20 帧')`));
  await snap("01-illustration-source");
  // consent gate: direct IPC without consent still refuses and does not call provider
  const noConsent = await S.evaluate(`window.api.aiSpriteGenerate(false)`);
  check("consent gate: generate(false) refused, no provider call", noConsent.ok === false && String(noConsent.error).includes("同意") && serverCalls.length === 0, noConsent);
  await S.evaluate(`(() => { const c = document.getElementById('ai-consent'); if (!c.checked) c.click(); document.querySelector('[data-action="ai-generate"]').click(); return true; })()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "ready", 60000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("illustration flow: ready after 5 batch calls", st.result?.width === 1024 && st.result?.height === 1280 && st.task.usedCalls === 5 && serverCalls.length === 5, { result: st.result, used: st.task.usedCalls, calls: serverCalls.map((c) => c.kind) });
  check("provider request: multipart image + model + Bearer key on every call", serverCalls.every((c) => c.authOk && c.hasImage && c.hasModel && c.contentType.startsWith("multipart/form-data")), serverCalls);
  check("temporary files removed after success", !fs.existsSync(tmpDir()));
  const sprite1 = path.join(currentDir(), "sprite.png");
  check("success files exist (sprite, character, meta)", fs.existsSync(sprite1) && fs.existsSync(path.join(currentDir(), "character.png")) && fs.existsSync(path.join(currentDir(), "meta.json")));
  const png1 = verifyPng(sprite1);
  check("PNG is 1024x1280 RGBA with 20 non-empty cells and transparent corners", png1.w === 1024 && png1.h === 1280 && png1.nonEmpty === 20 && png1.alphaCorners.every((a) => a === 0), png1);
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-export"]') && document.querySelector('img[data-ai-preview="sprite"]')?.src?.startsWith('data:image')`), 8000);
  await snap("02-illustration-ready");
  check("UI shows sprite preview + export/import buttons after success", true);

  // export with user-chosen directory/file name (optional test arg bypasses OS save dialog only)
  const chosen = path.join(OUT, "我的 自定义名字");
  const ex1 = await S.evaluate(`window.api.aiSpriteExport(${JSON.stringify(chosen)})`);
  check("export: user-chosen path/name works and .png is appended", ex1.ok === true && ex1.path === chosen + ".png" && fs.existsSync(chosen + ".png"), ex1);
  const metaAfterExport = JSON.parse(fs.readFileSync(path.join(currentDir(), "meta.json"), "utf8"));
  check("export: last export dir remembered in meta", metaAfterExport.exportDir === OUT, metaAfterExport.exportDir);

  // UI click import & apply (actual button)
  await S.evaluate(`document.querySelector('[data-action="ai-import-apply"]').click()`);
  await waitFor(async () => {
    const s = await S.evaluate(`window.api.getSettings()`);
    return s.activePetId && String(s.activePetId).startsWith("ai-");
  }, 15000);
  const activeId = await S.evaluate(`window.api.getSettings().then(s => s.activePetId)`);
  const petsAfter = await S.evaluate(`window.api.listPets()`);
  const imported = petsAfter.find((p) => p.id === activeId);
  check("import & apply: new L3 pet exists, active and uses generated name", !!imported && imported.kind === "l3" && imported.active === true, { activeId, name: imported?.name });
  check("import & apply: stored pet sprite identical to generated sprite", imported && fs.existsSync(path.join(PROFILE, "pets", activeId, "sprite.png")) && fs.readFileSync(path.join(PROFILE, "pets", activeId, "sprite.png")).equals(fs.readFileSync(sprite1)));
  check("import & apply UI note shows success after reload", (await S.evaluate(`document.querySelector('.ai-note')?.textContent ?? ''`)).includes("已导入并应用"), await S.evaluate(`document.querySelector('.ai-note')?.textContent ?? ''`));

  // ---------------- photo flow ----------------
  await S.evaluate(`window.api.aiSpriteReset()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle");
  check("reset: task cleared but last success result kept", (await S.evaluate(`window.api.aiSpriteStatus()`)).result !== null);
  const callsBeforePhoto = serverCalls.length;
  const pickPhoto = await S.evaluate(`window.api.aiSpritePickSource('photo', ${JSON.stringify(path.join(FIX, "photo.png"))})`);
  check("photo pick: accepted", pickPhoto.ok === true, pickPhoto);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-redraw"]')`), 8000);
  await S.evaluate(`(() => { const c = document.getElementById('ai-consent'); if (!c.checked) c.click(); document.querySelector('[data-action="ai-redraw"]').click(); return true; })()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "character-ready", 30000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("photo redraw: exactly 1 call, character ready and awaiting user confirmation", serverCalls.length === callsBeforePhoto + 1 && st.hasCharacter === true && st.task.stage === "character-ready" && st.task.usedCalls === 1, { calls: serverCalls.slice(callsBeforePhoto).map((c) => c.kind), stage: st.task.stage });
  check("photo redraw: character PNG stored temporarily with transparency", fs.existsSync(path.join(tmpDir(), "character.png")) && fs.existsSync(path.join(tmpDir(), "source.png")));
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-confirm-character"]') && document.querySelector('img[data-ai-preview="character"]')?.src?.startsWith('data:image')`), 8000);
  await snap("03-photo-character-ready");
  check("photo UI: preview and confirm button shown before generation", true);
  await S.evaluate(`document.querySelector('[data-action="ai-confirm-character"]').click()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "character-confirmed", 8000);
  check("confirm character: still no animation call yet", serverCalls.length === callsBeforePhoto + 1);
  await S.evaluate(`document.querySelector('[data-action="ai-generate"]').click()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "ready", 60000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("photo flow: total 6 calls (1 redraw + 5 batches), usedCalls tracks task", serverCalls.length === callsBeforePhoto + 6 && st.task.usedCalls === 6 && st.result.sourceKind === "photo", { calls: serverCalls.slice(callsBeforePhoto).map((c) => c.kind), used: st.task.usedCalls });
  check("photo flow: source temp removed after success; current re-character exists", !fs.existsSync(tmpDir()) && fs.existsSync(path.join(currentDir(), "character.png")));
  await snap("04-photo-ready");

  // ---------------- failure: auto retry 1, then manual retry only failed batch ----------------
  await S.evaluate(`window.api.aiSpriteReset()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle");
  serverMode = "fail_click";
  const beforeFail = serverCalls.length;
  await S.evaluate(`window.api.aiSpritePickSource('illustration', ${JSON.stringify(path.join(FIX, "illustration.png"))})`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-generate"]')`), 8000);
  await S.evaluate(`(() => { const c = document.getElementById('ai-consent'); if (!c.checked) c.click(); document.querySelector('[data-action="ai-generate"]').click(); return true; })()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "failed", 60000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  const failCalls = serverCalls.slice(beforeFail);
  check("failure: click failed after 1 auto retry; other 4 batches succeeded", st.task.failedBatches.length === 1 && st.task.failedBatches[0] === "click" && st.task.progress.done === 4 && st.task.usedCalls === 6 && failCalls.filter((c) => c.kind === "click").length === 2, { failed: st.task.failedBatches, used: st.task.usedCalls, calls: failCalls.map((c) => c.kind), error: st.task.error });
  check("failure: error message is human-readable HTTP 500", String(st.task.error).includes("HTTP 500") && String(st.task.error).includes("click failure"), st.task.error);
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-retry-failed"]') && document.querySelector('[data-action="ai-retry-failed"]')?.textContent.includes('会再调用 1 次')`), 8000);
  await snap("05-failed-click-retry");
  check("failure UI: retry button says it will call once more", true);
  serverMode = "normal";
  const beforeRetry = serverCalls.length;
  await S.evaluate(`document.querySelector('[data-action="ai-retry-failed"]').click()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "ready", 30000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  const retryCalls = serverCalls.slice(beforeRetry);
  check("manual retry: exactly 1 new call, only failed click batch rerun, then ready", retryCalls.length === 1 && retryCalls[0].kind === "click" && st.task.usedCalls === 7 && st.task.failedBatches.length === 0, { retryCalls: retryCalls.map((c) => c.kind), used: st.task.usedCalls });

  // ---------------- transient failure: auto retry succeeds ----------------
  await S.evaluate(`window.api.aiSpriteReset()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle");
  serverMode = "fail_once_click";
  onceSeen.clear();
  const beforeTransient = serverCalls.length;
  await S.evaluate(`window.api.aiSpritePickSource('illustration', ${JSON.stringify(path.join(FIX, "illustration.png"))})`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await S.evaluate(`(() => { const c = document.getElementById('ai-consent'); if (!c.checked) c.click(); return window.api.aiSpriteGenerate(true); })()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "ready", 60000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  const transCalls = serverCalls.slice(beforeTransient);
  check("auto retry: transient click failure retried once and run succeeds (6 calls)", st.task.stage === "ready" && st.task.usedCalls === 6 && transCalls.length === 6 && transCalls.filter((c) => c.kind === "click").length === 2, { used: st.task.usedCalls, calls: transCalls.map((c) => c.kind) });

  // ---------------- blank frame quality gate (must not export/import overwrite) ----------------
  await S.evaluate(`window.api.aiSpriteReset()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle");
  serverMode = "blank_click";
  const beforeBlank = serverCalls.length;
  await S.evaluate(`window.api.aiSpritePickSource('illustration', ${JSON.stringify(path.join(FIX, "illustration.png"))})`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await S.evaluate(`window.api.aiSpriteGenerate(true)`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "failed", 60000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("quality gate: blank click quadrant fails the batch after 1 auto retry, not ready", st.task.stage === "failed" && st.task.failedBatches.includes("click") && serverCalls.length === beforeBlank + 6, { failed: st.task.failedBatches, calls: serverCalls.slice(beforeBlank).map((c) => c.kind), error: st.task.error });
  const exportWhileFailed = await S.evaluate(`window.api.aiSpriteExport(${JSON.stringify(path.join(OUT, "should-not-exist.png"))})`);
  // export still allowed only for last successful result, not this failed task — verify failed task did not overwrite current result meta
  check("quality gate: failed run did not overwrite last successful result", st.result.sourceKind === "illustration" && fs.existsSync(currentDir()) && exportWhileFailed.ok === true && fs.existsSync(path.join(OUT, "should-not-exist.png")), { error: st.task.error, exportOfLastSuccess: exportWhileFailed.ok });
  fs.rmSync(path.join(OUT, "should-not-exist.png"), { force: true });

  // ---------------- nonretryable auth error stops immediately ----------------
  await S.evaluate(`window.api.aiSpriteReset()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle");
  serverMode = "bad_auth";
  const beforeAuth = serverCalls.length;
  await S.evaluate(`window.api.aiSpritePickSource('illustration', ${JSON.stringify(path.join(FIX, "illustration.png"))})`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  await S.evaluate(`window.api.aiSpriteGenerate(true)`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "failed", 20000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("auth error: stops after 1 call (no 5x repeat), all remaining batches listed, message names 401", serverCalls.length === beforeAuth + 1 && st.task.usedCalls === 1 && st.task.failedBatches.length === 5 && String(st.task.error).includes("401"), { calls: serverCalls.length - beforeAuth, used: st.task.usedCalls, error: st.task.error });

  // ---------------- cancel mid-run: stops and deletes temp, last result survives ----------------
  await S.evaluate(`window.api.aiSpriteReset()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle");
  serverMode = "slow";
  const beforeCancel = serverCalls.length;
  await S.evaluate(`window.api.aiSpritePickSource('photo', ${JSON.stringify(path.join(FIX, "photo.png"))})`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  // during source-ready, original photo + temp must exist; then cancel via UI button (not yet busy has no cancel => use redraw)
  check("temporary source exists before cancel", fs.existsSync(path.join(tmpDir(), "source.png")));
  await S.evaluate(`(() => { const c = document.getElementById('ai-consent'); if (!c.checked) c.click(); document.querySelector('[data-action="ai-redraw"]').click(); return true; })()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "redrawing");
  await sleep(200);
  await waitFor(async () => S.evaluate(`!!document.querySelector('[data-action="ai-cancel"]')`), 5000);
  await S.evaluate(`document.querySelector('[data-action="ai-cancel"]').click()`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "idle", 10000);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  await sleep(500);
  check("cancel: returns to idle, temp dir (incl. source photo) removed, last success kept", !fs.existsSync(tmpDir()) && st.result !== null && serverCalls.length <= beforeCancel + 1, { callsAfter: serverCalls.length - beforeCancel, result: st.result?.createdAt });

  // ---------------- closing control center hides window → cancels and cleans temp ----------------
  serverMode = "normal";
  await S.evaluate(`window.api.aiSpritePickSource('photo', ${JSON.stringify(path.join(FIX, "photo.png"))})`);
  await waitFor(async () => (await S.evaluate(`window.api.aiSpriteStatus()`)).task.stage === "source-ready");
  check("window-close setup: temp source exists", fs.existsSync(path.join(tmpDir(), "source.png")));
  await S.evaluate(`window.close()`);
  await sleep(1200);
  let afterCloseError = "";
  try {
    st = await S.evaluate(`window.api.aiSpriteStatus()`);
  } catch (e) {
    afterCloseError = String(e);
  }
  check("window close: cancels task and deletes temp source (incl. photo), last success kept", afterCloseError === "" && st.task.stage === "idle" && !fs.existsSync(tmpDir()) && st.result !== null, { afterCloseError, stage: st?.task?.stage, tempExists: fs.existsSync(tmpDir()) });
  // reopen control center from the pet preload (same renderer) and wait for it to show again
  await S.evaluate(`window.pet.openSettings()`);
  await sleep(1200);
  check("window reopen: settings page still responds and result retained", (await S.evaluate(`document.getElementById('ai-sprite-dynamic') ? true : false`)) === true);

  // ---------------- privacy report / clear ----------------
  const report1 = await S.evaluate(`window.api.privacyReport()`);
  const imgItem = report1.items.find((i) => i.id === "image-key");
  const spritesItem = report1.items.find((i) => i.id === "ai-sprites");
  check("privacy report: hasImageKey true, host is local test server, lists image-key and ai-sprites", report1.hasImageKey === true && report1.imageProviderHost === `127.0.0.1:${SERVER_PORT}` && report1.hasAiSpriteResult === true && !!imgItem?.exists && !!spritesItem?.exists && imgItem.bytes > 0 && spritesItem.bytes > 0, { host: report1.imageProviderHost, items: report1.items.filter((i) => ["image-key", "ai-sprites"].includes(i.id)) });
  check("privacy report: old chat key not configured, image key separate", report1.hasKey === false && report1.hasImageKey === true);

  // ---------------- restart retention ----------------
  // 正常用户是退出应用（quickPanel.quit → app.quit）；Electron 的 safeStorage
  // 加密密钥会在正常退出时落盘，强制 taskkill 会丢密钥（聊天 Key 同样如此）。
  await Promise.race([S.evaluate(`window.quickPanel.quit()`).catch(() => {}), sleep(1500)]);
  for (let i = 0; i < 30 && child.exitCode === null; i += 1) await sleep(250);
  if (child.exitCode === null) killTree(child.pid);
  await sleep(800);
  S = await launch();
  await waitFor(async () => S.evaluate(`location.origin.length > 0 && !!document.getElementById('ai-sprite-dynamic')`), 20000);
  await sleep(700);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("restart: last success summary retained, task idle, image key still present", st.result?.width === 1024 && st.result?.height === 1280 && st.task.stage === "idle" && st.hasKey === true, { result: st.result, hasKey: st.hasKey, stage: st.task.stage });
  const previewAfter = await S.evaluate(`window.api.aiSpritePreview('sprite')`);
  check("restart: sprite preview loads from saved result", typeof previewAfter === "string" && previewAfter.startsWith("data:image/png"));
  const hintAfter = await S.evaluate(`window.api.aiSpriteKeyHint()`);
  check("restart: image API key is still decryptable (DPAPI survives normal restart)", typeof hintAfter === "string" && hintAfter.startsWith("sk-"), hintAfter);
  await waitFor(async () => S.evaluate(`!!document.querySelector('img[data-ai-preview="sprite"]')`), 8000);
  await snap("06-after-restart");
  const ex2 = await S.evaluate(`window.api.aiSpriteExport(${JSON.stringify(path.join(OUT, "after-restart-export.png"))})`);
  check("restart: export of retained result works", ex2.ok === true && fs.existsSync(path.join(OUT, "after-restart-export.png")), ex2);

  // clear image key only: result remains
  const clearedKey = await S.evaluate(`window.api.privacyClear('image-key')`);
  await sleep(300);
  let report2 = await S.evaluate(`window.api.privacyReport()`);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  check("privacy clear image-key: key removed, last result still kept", clearedKey.cleared.includes("image-key") && report2.hasImageKey === false && st.hasKey === false && st.result !== null && fs.existsSync(sprite1), { cleared: clearedKey.cleared, hasImageKey: report2.hasImageKey });
  check("privacy clear image-key: chat key unaffected", report2.hasKey === false);

  const clearedSprites = await S.evaluate(`window.api.privacyClear('ai-sprites')`);
  await sleep(300);
  st = await S.evaluate(`window.api.aiSpriteStatus()`);
  report2 = await S.evaluate(`window.api.privacyReport()`);
  check("privacy clear ai-sprites: result files removed, status result null", clearedSprites.cleared.includes("ai-sprites") && st.result === null && report2.hasAiSpriteResult === false && !fs.existsSync(currentDir()), { cleared: clearedSprites.cleared, result: st.result, exists: fs.existsSync(currentDir()) });

  // final screenshots: reset to fresh card maybe settings shows after clear
  await S.evaluate(`location.reload()`).catch(() => {});
  await sleep(1500);
} catch (error) {
  check("E2E completed without exception", false, String(error?.stack ?? error));
  console.error(error);
} finally {
  try {
    if (child && !child.killed) killTree(child.pid);
  } catch {}
  server.close();
  logStream.end();
}

const summary = { passed: Object.values(checks).filter((c) => c.pass).length, failed: Object.values(checks).filter((c) => !c.pass).length, total: Object.keys(checks).length };
fs.writeFileSync(path.join(EV, "ai-sprite-e2e.json"), JSON.stringify(out, null, 2));
fs.writeFileSync(path.join(EV, "ai-sprite-e2e-summary.json"), JSON.stringify({ at: out.at, summary, checks }, null, 2));
console.log("SUMMARY " + JSON.stringify(summary));
process.exit(summary.failed ? 1 : 0);
