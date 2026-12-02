import { Application, Container, Rectangle, Sprite, Texture } from "pixi.js";
import { DropShadowFilter, GlowFilter, OutlineFilter } from "pixi-filters";

/**
 * P2-12 Step 2 · PixiJS 滤镜 POC。
 *
 * 目的：在**同一个透明窗口、同一套雪碧图、同一帧率**下，比较
 * 「CSS background-position（现状）」与「PixiJS + pixi-filters」的真机开销。
 *
 * 两条关键设计，保证数据可比：
 * 1. **不跑常驻 rAF**：Pixi 默认 ticker 是 60fps 连续渲染，和 CSS 的「变帧才重绘」
 *    根本不是一回事。这里 `ticker.stop()`，只在换帧时 `app.render()` 一次。
 * 2. 两套后端共用同一份帧序列（待机 8 帧 @4fps）、同样的视线摆动与眨眼变换。
 *
 * 用法：`XINCHONG_PIXI_POC=css|pixi` 启动，主进程会开一个同样大小的窗口。
 */

/** 内置「害羞」包：128×128 单帧、4 列 9 行 */
const FRAME = 128;
const COLUMNS = 4;
const ROWS = 9;
const DISPLAY = 160;
/** 待机帧（第 0 行）与帧率，与 src/renderer/pets/index.ts 的 idle 一致 */
const IDLE_FRAMES = [0, 1, 2, 3, 4, 5, 6, 7];
const IDLE_FPS = 4;

const params = new URLSearchParams(location.search);
const mode = params.get("mode") === "pixi" ? "pixi" : "css";

const petEl = document.getElementById("pet") as HTMLElement;
const hostEl = document.getElementById("pixi-host") as HTMLElement;
const badgeEl = document.getElementById("badge") as HTMLElement;
badgeEl.textContent = mode;

/** 雪碧图地址由 Vite 处理成带 hash 的 URL，和正式包用的是同一张图 */
const sheetUrl = new URL("../assets/pet-shy.png", import.meta.url).href;

/** 视线摆动 + 眨眼：两套后端都做，工作量一致 */
let gazeX = 0;
let blinkScale = 1;

function applyTransform(): void {
  const transform = `translate(${gazeX}px, 0) scale(1, ${blinkScale})`;
  if (mode === "css") {
    petEl.style.transform = transform;
  } else if (stage) {
    stage.scale.y = blinkScale;
    stage.x = DISPLAY / 2 + gazeX;
    // 公平对比：CSS 后端每次改 transform 都会重绘，Pixi 这里也要一帧一帧地渲
    app?.render();
  }
}

let frameIndex = 0;
function nextFrame(): void {
  frameIndex = (frameIndex + 1) % IDLE_FRAMES.length;
  const cell = IDLE_FRAMES[frameIndex];
  if (mode === "css") {
    renderCssFrame(cell);
  } else {
    renderPixiFrame(cell);
  }
}

/* ---------------- CSS 后端（现状） ---------------- */

function setupCss(): void {
  petEl.style.backgroundImage = `url("${sheetUrl}")`;
  petEl.style.backgroundSize = `${COLUMNS * 100}% ${ROWS * 100}%`;
  renderCssFrame(IDLE_FRAMES[0]);
  hostEl.remove();
}

function renderCssFrame(cell: number): void {
  const col = cell % COLUMNS;
  const row = Math.floor(cell / COLUMNS);
  const x = (col / (COLUMNS - 1)) * 100;
  const y = (row / (ROWS - 1)) * 100;
  petEl.style.backgroundPosition = `${x}% ${y}%`;
}

/* ---------------- Pixi 后端（POC） ---------------- */

let app: Application | null = null;
let stage: Container | null = null;
let sprite: Sprite | null = null;
let textures: Texture[] = [];

async function setupPixi(): Promise<void> {
  petEl.remove();

  app = new Application();
  await app.init({
    width: DISPLAY,
    height: DISPLAY,
    backgroundAlpha: 0,
    antialias: false,
    // 透明小窗：用 WebGL 即可，不启用 WebGPU（兼容性更好，也和 Electron 现有配置一致）
    preference: "webgl",
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  // 关键：不要 60fps 常驻渲染
  app.ticker.stop();
  hostEl.appendChild(app.canvas);

  const image = new Image();
  image.src = sheetUrl;
  await image.decode();

  const base = Texture.from(image);
  textures = IDLE_FRAMES.map((cell) => {
    const col = cell % COLUMNS;
    const row = Math.floor(cell / COLUMNS);
    return new Texture({
      source: base.source,
      frame: new Rectangle(col * FRAME, row * FRAME, FRAME, FRAME),
    });
  });

  stage = new Container();
  // 容器原点放在画布中心，这样 scale 的缩放中心就是角色中心（和 CSS 的 transform-origin 一致）
  stage.position.set(DISPLAY / 2, DISPLAY / 2);
  app.stage.addChild(stage);

  sprite = new Sprite(textures[0]);
  sprite.anchor.set(0.5, 0.5);
  sprite.scale.set(DISPLAY / FRAME);
  stage.addChild(sprite);

  // 三个滤镜：发光 / 描边 / 投影（就是任务书里说要试的那组）
  sprite.filters = [
    new GlowFilter({ distance: 8, outerStrength: 1.1, innerStrength: 0, color: 0xf06c8a }),
    new OutlineFilter({ thickness: 2, color: 0xffffff, quality: 0.15 }),
    new DropShadowFilter({ offset: { x: 0, y: 6 }, blur: 6, alpha: 0.35 }),
  ];

  applyTransform();
  app.render();
}

function renderPixiFrame(cell: number): void {
  if (!app || !sprite) return;
  const index = IDLE_FRAMES.indexOf(cell);
  if (index >= 0) sprite.texture = textures[index];
  app.render();
}

/* ---------------- 启动 ---------------- */

async function boot(): Promise<void> {
  if (mode === "pixi") {
    await setupPixi();
  } else {
    setupCss();
  }

  // 4fps 换帧：和正式桌宠的待机帧率一致
  const frameTimer = setInterval(nextFrame, 1000 / IDLE_FPS);

  // 视线摆动：±3px、4 秒一个来回
  const gazeTimer = setInterval(() => {
    gazeX = Math.sin(performance.now() / 1273) * 3;
    applyTransform();
  }, 60);

  // 眨眼：5 秒一次、110ms，和 P2-12 的节奏一致
  const blinkTimer = setInterval(() => {
    blinkScale = 0.9;
    applyTransform();
    setTimeout(() => {
      blinkScale = 1;
      applyTransform();
    }, 110);
  }, 5000);

  console.log(`[pixi-poc] ready mode=${mode}`);

  window.addEventListener("beforeunload", () => {
    clearInterval(frameTimer);
    clearInterval(gazeTimer);
    clearInterval(blinkTimer);
    app?.destroy();
  });
}

void boot();
