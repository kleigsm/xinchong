import { BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { WINDOW_HEIGHT, WINDOW_WIDTH } from "../shared/constants";

/**
 * P2-12 Step 2 · PixiJS 滤镜 POC 的专用窗口（**仅开发期**）。
 *
 * 只在 `XINCHONG_PIXI_POC=css|pixi` 时创建，和桌宠窗口同尺寸、同位置、同样透明置顶，
 * 这样两套渲染后端的 CPU/内存才有可比性。正式包不会走到这里（主进程不调用）。
 */
export function openPixiPocWindow(): BrowserWindow | null {
  const mode = process.env.XINCHONG_PIXI_POC;
  if (mode !== "css" && mode !== "pixi") return null;

  const win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, "screen-saver");

  win.once("ready-to-show", () => {
    const { workArea } = screen.getPrimaryDisplay();
    win.setPosition(
      Math.round(workArea.x + workArea.width - WINDOW_WIDTH - 120),
      Math.round(workArea.y + workArea.height - WINDOW_HEIGHT - 60),
    );
    win.show();
    console.log(`[poc] window shown mode=${mode}`);
  });

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void win.loadURL(`${devUrl.replace(/\/$/, "")}/pixi-poc/index.html?mode=${mode}`);
  } else {
    // 注意：loadFile 的路径里不能直接拼 ?mode=xxx（会被百分号编码，导致找不到文件），
    // 要用 query 参数
    void win.loadFile(join(__dirname, "../renderer/pixi-poc/index.html"), {
      query: { mode },
    });
  }

  return win;
}
