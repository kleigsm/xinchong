import { app, Menu, Tray, dialog, nativeImage } from "electron";
import type { BrowserWindow } from "electron";
import { PERSONALITIES } from "../shared/personalities";
import { runImportFlow } from "./import-flow";
import { hideSettingsWindow, openSettingsWindow } from "./settings-window";
import { loadChatKey } from "./chat-key";
import { openChatInput } from "./chat-input";
import { listPetSummaries } from "./pet-payload";
import { deleteStoredPet, useBuiltInPet, useStoredPet } from "./pet-switch";
import { showPerfDialog } from "./perf";
import { applyAutoStart } from "./autostart";
import { getSettings, updateSettings } from "./store";
import { applyDisplayMode, clampToVisibleArea, rearmInputAfterShow, savePetPosition } from "./window";

/**
 * 32x32 的芯宠图标（珊瑚橙底 + 黄色桌宠头），内嵌 base64。
 * 好处：不依赖资源路径，开发与打包都能用。
 */
const TRAY_ICON_PNG = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAACXBIWXMAAAsTAAALEwEAmpwYAAAEyklEQVRYhc2X60+bVRzH+SMcr3zjC9+YcBf2Yki5yJS2tH16g15oN8q4l12ghZZ7Ka24LLuwLXEZG2ZzxASjM3NOY/SFl81NYExj1GzxhRpljNF7Syn9mvM89GlLL6wSzJ7kl5z2nOf3+Zxznuc552RlPW8Xjrdmb9ibrCG7bmHdpvOEbI0IjR/EOgnrAQStWgTHNAhaNFizNGBtVI0AiREVAsNK+IcV8A8p4B+sh2+wDt4BmcfbL5v3mmVj7mEqOy089HazLGRvcm3YmxCy67BTuG9ADi+Jfhm8Zik8ZonLZaKk6eDhXYTDY5LAbRKHEyRwvDU7k54HLCr4TknhnaSYOCmGb6R+W7jHJIa7j4LbSDldJtkeVoDMeSY9905K4Llai8AtMQKfUnTZe1r0bPBeCq5eEZwGgSU6/Lam+5kMu/cchcANCvhJSQcpe84KnxnuMgrhNNTOswLr9kZ3OvhSfz2uaSsxLClGFzcfXbw86AU56KKYIGU9Nxd6bh6GqCJcVZXhz24hC/dd6IdnRM3CXQYBnD21rpgRSA3/QFcNo7wQt69w4ZurY3udKkib21dqYJAWYFbDgfetQwj9egfBbz+Ee0DOwBkBRAW2wAMTSvhPyXGthYN3eksR/jE9NFmQe84b9mFGVwrfTC88NkUc3NHDjwqsx8D9J+VwT/Pw8PR+9GsKMwZvDZO6EI/O7If7Mg8uO5+FO7p5MQLWzWG3auC5zKcFJltK8MvHgh0L/HxdgHOtxXRO9xQPDgMDdxyLEQhG5tymZhpO82CQ5f2noU82FSRXJK+zj4GvHuPGCIwxD1zApmQbGuvyE5K579bhozNV8NyTZ1RHckXyOvoY+OrRmhgBy+Z7Pp5eoK+xCApRDU6YhRnVxQsw8NUjb0YF1iIfGYsankupBfhlL6N8bwHqeUUZ1bECl0jvGfjTOIHR6MLiOyGhn9hUI/DKSy/CpCvKqC4i4BznsvCnh9+ICgS2rmrjchilBQmJyPxen0w+z+nqjJJ8OMw1cfCVw/tjBEYSl9ReMfMNCN/VYO29NvinOhCcbUF4Mc1T/0CJ4Gwr3ZbcE76nof83iPIS4CtdsQLDieu5kWIEQl9r4Z/qROBiJwLvdiA830D//8cXYji+k9NByrTsfAMC0+10W3LPxjdaVmArfEVfHRXwJ9lMGIWF2Hig2EysQviOFlhUsb397YYQLaIcNIty6DI7CotM2/CCmv5Nchj4eQnwJ/rXYwSGEncyF5WlmH+fl/YjQ5JHJFPFDzM8XJCVJMCfdFbFCAwm7mT+7hbhKJWP0DaAdLG+qMARYS5+b69KgC/HCvhS7GQ+a6zCWGMJgvczlwguKGA5+Co+adiXFL7cURkV8A7IXal2Ml8dqoKen4vZiUo8uimiHzrX98mD1D28KcLsRAX0vBx8qX0tJfxxW7kzVmAh3TZqxSDE5wcqcF6+F+PiomhQTFipQiZEBTgrLcYtVSn+0VenhC+3V2CpvTy6JfOaZWPb7eG2biYiS2pkYUn2nqeCP24vx1IrZ5QVICcWcmj43+BtHMdfzZwXWAFykcMCOTTsPrw8vNRcJo6Dx0mQQ8Mu9jwlPIuVkO0hhwZXj2DO2VPr3jG8rcK91MaZI3OeMOzPw/UvgTZ7XTAMX54AAAAASUVORK5CYII=";

let tray: Tray | null = null;

export function createTray(win: BrowserWindow): Tray {
  const image = nativeImage.createFromDataURL("data:image/png;base64," + TRAY_ICON_PNG);
  tray = new Tray(image);
  tray.setToolTip("芯宠");
  tray.setContextMenu(buildMenu(win));
  tray.on("click", () => toggleWindow(win));
  console.log("[tray] created");
  return tray;
}

/** 菜单状态变化后重新挂载，保证勾选状态是最新的 */
export function refreshMenu(win: BrowserWindow): void {
  tray?.setContextMenu(buildMenu(win));
}

/** 把最新设置推给渲染进程 */
export function notifySettings(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  win.webContents.send("settings-changed", getSettings());
}

/** 托盘菜单与宠物右键菜单共用 */
export function buildMenu(win: BrowserWindow): Menu {
  const settings = getSettings();
  const myPets = listPetSummaries();

  const petItems: Electron.MenuItemConstructorOptions[] = myPets.map((pet) => ({
    label: pet.name,
    type: "radio" as const,
    checked: settings.activePetId === pet.id,
    click: () => {
      useStoredPet(win, pet.id);
      refreshMenu(win);
      notifySettings(win);
    },
  }));

  if (petItems.length > 0) {
    petItems.push({ type: "separator" });
  }
  petItems.push({
    label: "导入立绘（单张，自动动画）…",
    click: () => {
      void runImportFlow(win, "l2");
    },
  });
  petItems.push({
    label: "导入雪碧图（多帧）…",
    click: () => {
      void runImportFlow(win, "l3");
    },
  });
  if (settings.activePetId) {
    petItems.push({
      label: "删除当前角色",
      click: () => {
        deleteStoredPet(win, settings.activePetId as string, settings.activePetId);
        refreshMenu(win);
        notifySettings(win);
      },
    });
  }

  return Menu.buildFromTemplate([
    // ── 常用 ──（P1-11：三组 + 图标，见 docs/design/ui-spec.md 第六节）
    { label: "常用", enabled: false },
    {
      label: "💬 说句话…",
      click: () => {
        if (!loadChatKey()) {
          void dialog.showMessageBox(win, {
            type: "info",
            title: "还没有配置",
            message: "要先填一个 API Key 才能聊天",
            detail:
              "打开「设置…」→「聊天」，填入你自己的 DeepSeek Key。\n不填也没关系，桌宠会继续说内置台词。",
            buttons: ["知道了"],
          });
          return;
        }
        openChatInput(win);
      },
    },
    {
      label: "🎭 换性格",
      submenu: PERSONALITIES.map((personality) => ({
        label: personality.label,
        type: "radio" as const,
        checked: settings.personality === personality.id,
        click: () => {
          // 自定义角色下也要能切回内置形象：useBuiltInPet 会清 activePetId 并通知渲染层
          useBuiltInPet(win, personality.id);
          refreshMenu(win);
          notifySettings(win);
        },
      })),
    },
    {
      label: "🧸 我的角色",
      submenu: petItems,
    },
    {
      label: "✋ 动作",
      submenu: [
        { label: "招手", click: () => win.webContents.send("play-action", "wave") },
        { label: "伸懒腰", click: () => win.webContents.send("play-action", "stretch") },
        { label: "摸头", click: () => win.webContents.send("play-action", "pat") },
        { label: "生气", click: () => win.webContents.send("play-action", "angry") },
      ],
    },
    { type: "separator" },
    // ── 安静 ──
    { label: "安静", enabled: false },
    {
      label: "🔕 静音",
      type: "checkbox",
      checked: settings.muted,
      click: (item) => {
        updateSettings({ muted: item.checked });
        refreshMenu(win);
        notifySettings(win);
      },
    },
    {
      label: "🌙 勿扰模式",
      type: "checkbox",
      checked: settings.dnd,
      click: (item) => {
        updateSettings({ dnd: item.checked });
        refreshMenu(win);
        notifySettings(win);
      },
    },
    {
      label: "🔊 音量",
      submenu: [0, 0.25, 0.5, 0.75, 1].map((level) => ({
        label: `${Math.round(level * 100)}%`,
        type: "radio" as const,
        checked: Math.abs(settings.volume - level) < 0.01,
        click: () => {
          updateSettings({ volume: level });
          refreshMenu(win);
          notifySettings(win);
        },
      })),
    },
    { type: "separator" },
    // ── 系统 ──
    { label: "系统", enabled: false },
    {
      label: "🖥 显示 / 隐藏",
      click: () => toggleWindow(win),
    },
    {
      // BUG-014 的兜底出口：万一桌宠被拖到看不见的地方 / 状态卡住，
      // 用户还能从这里把它叫回来，不用重启
      label: "🧭 把桌宠叫回屏幕",
      click: () => {
        const wasHidden = !win.isVisible();
        if (wasHidden) win.show();
        clampToVisibleArea(win);
        savePetPosition(win);
        applyDisplayMode(win);
        // BUG-025（P2）：用户主动叫回时一次性置前。
        // 「仅窗口内」模式不置顶，但被其它窗口盖住时也必须能被叫到最前。
        win.moveTop();
        // BUG-034：hide→show 后 Chromium 会丢 mousedown，必须触发一次原生 resize 重新激活输入。
        if (wasHidden) rearmInputAfterShow(win);
      },
    },
    {
      label: "⚡ 开机自启",
      type: "checkbox",
      checked: settings.autoStart,
      click: (item) => {
        applyAutoStart(item.checked);
        refreshMenu(win);
        notifySettings(win);
      },
    },
    {
      label: "📊 性能信息",
      click: () => {
        void showPerfDialog();
      },
    },
    {
      label: "⚙ 设置…",
      click: () => {
        openSettingsWindow();
      },
    },
    { type: "separator" },
    {
      label: "👋 退出芯宠",
      click: () => {
        // 走统一的退出生命周期（before-quit 里会清理面板/设置窗口和托盘）
        app.quit();
      },
    },
  ]);
}

function toggleWindow(win: BrowserWindow): void {
  if (win.isDestroyed()) return;

  if (win.isVisible()) {
    win.hide();
    // 收起来就一起收：别只剩一个设置窗口飘在桌面上（BUG-023）
    hideSettingsWindow();
    console.log("[tray] window hidden");
    return;
  }

  win.show();
  // 用户可能在「外观」里关掉了置顶、或切到了「仅窗口内」，这里不能无条件置顶；
  // 但用户主动「显示」时必须一次性置前（BUG-025 P2）：moveTop ≠ 置顶。
  applyDisplayMode(win);
  win.moveTop();
  // BUG-034：hide→show 后 Chromium 会丢 mousedown；在这里重新激活输入。
  rearmInputAfterShow(win);
  console.log("[tray] window shown");
}

export function destroyTray(): void {
  tray?.destroy();
  tray = null;
}
