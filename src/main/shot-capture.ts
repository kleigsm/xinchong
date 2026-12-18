import { app, BrowserWindow } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openSettingsWindow, getSettingsWindow } from "./settings-window";
import { openQuickPanel } from "./quick-panel";
import { updateSettings } from "./store";

/**
 * T4 视觉基线截图（**仅开发期**：`XINCHONG_CAPTURE_BASELINES=1`）。
 *
 * 为什么要自动化：`docs/testing/visual-checklist.md` 要求每个界面都有基准图，
 * 手工一张张截既慢又容易漏（8 个设置页 × 浅/深主题 + 高对比度 + 快捷面板 + 3 种光晕）。
 * 这里用 `webContents.capturePage()` 直接抓窗口内容，不依赖系统焦点、不被其他窗口遮挡。
 *
 * 产物：`docs/testing/shots/*.png`（进仓库，作为"改 UI 后该长什么样"的参照）
 */

const PAGE_ORDER = [
  "pets",
  "appearance",
  "sound",
  "behavior",
  "chat",
  "system",
  "privacy",
  "about",
] as const;

const THEMES = ["light", "dark"] as const;

const GLOW_COLORS = [
  { name: "shy-pink", color: "#F06C8A" },
  { name: "cheerful-orange", color: "#FF9A62" },
  { name: "tsundere-rose", color: "#E85D8A" },
];

function shotsDir(): string {
  return join(app.getAppPath(), "docs", "testing", "shots");
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function save(win: BrowserWindow, name: string): Promise<void> {
  const image = await win.webContents.capturePage();
  writeFileSync(join(shotsDir(), `${name}.png`), image.toPNG());
  console.log(`[shots] ${name}.png`);
}

/** 设置窗：浅/深两套主题 × 8 个一级 tab 逐页截图，再补一张高对比度 */
async function captureSettings(): Promise<void> {
  const win = openSettingsWindow();
  await new Promise<void>((resolve) => win.webContents.once("did-finish-load", () => resolve()));
  await wait(1200);

  for (const theme of THEMES) {
    // 主题是主进程设置项；改完后重载渲染层，保证截图与设置值一致
    updateSettings({ theme });
    const loaded = new Promise<void>((resolve) =>
      win.webContents.once("did-finish-load", () => resolve()),
    );
    win.webContents.reload();
    await loaded;
    await wait(1200);

    for (const page of PAGE_ORDER) {
      await win.webContents.executeJavaScript(
        `document.querySelector('#nav [data-page="${page}"]')?.click();`,
      );
      await wait(500);
      await save(win, `settings-${page}-${theme}`);
      if (page === "pets") {
        // AI 雪碧图卡片在「我的形象」页下半部分，普通首屏截图看不到；单独给一张基准图
        await win.webContents.executeJavaScript(
          `document.getElementById('ai-base-url')?.closest('.card')?.scrollIntoView({ block: 'start' });`,
        );
        await wait(400);
        await save(win, `settings-ai-sprite-${theme}`);
      }
    }
  }

  // P1-14 高对比度：浅色主题下补一张当前 UI 的基准图
  updateSettings({ theme: "light" });
  const loaded = new Promise<void>((resolve) =>
    win.webContents.once("did-finish-load", () => resolve()),
  );
  win.webContents.reload();
  await loaded;
  await wait(1200);
  await win.webContents.executeJavaScript(
    `document.querySelector('#nav [data-page="appearance"]')?.click();`,
  );
  await wait(500);
  await win.webContents.executeJavaScript(
    `document.querySelector('[data-action="toggle"][data-key="highContrast"]')?.click();`,
  );
  await wait(700);
  await save(win, "settings-high-contrast");
  await win.webContents.executeJavaScript(
    `document.querySelector('[data-action="toggle"][data-key="highContrast"]')?.click();`,
  );
  await wait(500);
  // 恢复「跟随系统」，别把浅色主题留成开发机默认
  await win.webContents.executeJavaScript(
    `document.querySelector('[data-action="segment"][data-key="theme"][data-value="system"]')?.click();`,
  );
  await wait(500);

  const settings = getSettingsWindow();
  if (settings) settings.hide();
}

/** 快捷面板：直接打开并截图（含 3 秒后自动关闭的行为不做处理） */
async function captureQuickPanel(): Promise<void> {
  openQuickPanel({ x: 0, y: 0 });
  await wait(1200);
  const panel = BrowserWindow.getAllWindows().find((win) => win.getTitle().includes("快捷面板"));
  if (!panel) {
    console.warn("[shots] 没找到快捷面板窗口");
    return;
  }
  await save(panel, "quick-panel");
  panel.hide();
}

/** 光晕三色：改设置 → 等重绘 → 抓桌宠窗口（透明底 PNG） */
async function captureGlow(): Promise<void> {
  const pet = BrowserWindow.getAllWindows().find((win) => win.getTitle() === "芯宠");
  if (!pet) {
    console.warn("[shots] 没找到桌宠窗口");
    return;
  }

  updateSettings({ glowEnabled: true, glowFollow: false, glowIntensity: 0.55 });
  for (const { name, color } of GLOW_COLORS) {
    updateSettings({ glowColor: color });
    await wait(900);
    await save(pet, `glow-${name}`);
  }
  updateSettings({ glowFollow: true });
}

export async function captureVisualBaselines(): Promise<void> {
  mkdirSync(shotsDir(), { recursive: true });
  console.log(`[shots] 输出目录 ${shotsDir()}`);

  await captureSettings();
  await captureQuickPanel();
  await captureGlow();

  console.log("[shots] 完成");
}
