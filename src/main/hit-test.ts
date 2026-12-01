import type { BrowserWindow } from "electron";
import { screen } from "electron";
import {
  CHAT_BOX_BOTTOM,
  CHAT_BOX_HEIGHT,
  CHAT_BOX_WIDTH,
  HIT_MARGIN,
  HIT_RADIUS,
  PET_SIZE,
  POLL_INTERVAL_MS,
} from "../shared/constants";
import { isChatInputOpen } from "./chat-input";
import { MAX_HIT_PAUSE_MS } from "./ipc";

/**
 * 光标命中检测：定时查询光标位置，判断是否落在角色圆形范围内，
 * 据此切换窗口的鼠标穿透状态。
 *
 * 为什么不用 setIgnoreMouseEvents(..., { forward: true })？
 * P0-1 实测：在该窗口配置下转发事件不触发，页面收不到 mousemove。
 * 轮询方案稳定且开销极低（50ms 一次坐标比较）。
 *
 * ⚠️ 聊天输入条例外：它画在角色**上方**，不在命中圆里。
 * 如果只认角色，光标一挪到输入框上窗口就变穿透，输入框点不动（2026-11-08 的 bug）。
 * 所以输入条打开期间，额外放行它那块矩形。
 *
 * ⚠️ 拖拽期间不切穿透状态，否则拖到一半会丢鼠标捕获；
 * 但暂停必须**有上限**：松手事件一旦丢失（光标在窗口外松开），
 * 拖拽标志会一直是 true，命中检测就永久停摆，窗口停在"穿透"——
 * 桌宠看得到、点不动，只能重启（BUG-014）。超过 MAX_HIT_PAUSE_MS 强制恢复。
 */

/** 诊断开关：XINCHONG_DEBUG_HIT=1 每 2 秒打一行命中状态（排查 BUG-014 用） */
const DEBUG = process.env.XINCHONG_DEBUG_HIT === "1";
const DEBUG_INTERVAL_MS = 2000;

export function startHitTesting(
  win: BrowserWindow,
  isDragging: () => boolean,
  /** P1-9：只有「全局悬浮」模式才需要逐帧切换穿透；仅窗口内模式整窗可点 */
  isClickThroughEnabled: () => boolean = () => true,
): () => void {
  let lastInside: boolean | null = null;
  let dragPausedAt = 0;
  /** 拖拽卡死时强制恢复检测后置位，直到这次拖拽真正结束才复位 */
  let dragStuck = false;
  let lastDebugAt = 0;
  /** 仅窗口内模式：穿透已经关过一次，不用每帧重复设 */
  let clickThroughOff = false;

  const timer = setInterval(() => {
    if (win.isDestroyed()) return;
    // 被托盘隐藏时不做检测
    if (!win.isVisible()) return;

    if (!isClickThroughEnabled()) {
      if (!clickThroughOff) {
        clickThroughOff = true;
        lastInside = null;
        dragPausedAt = 0;
        dragStuck = false;
        win.setIgnoreMouseEvents(false);
        console.log("[hit] 仅窗口内模式：整窗可点，停止命中检测");
      }
      return;
    }
    if (clickThroughOff) {
      clickThroughOff = false;
      console.log("[hit] 切回全局悬浮：恢复命中检测");
    }

    const now = Date.now();

    if (!isDragging()) {
      dragPausedAt = 0;
      dragStuck = false;
    } else if (!dragStuck) {
      if (dragPausedAt === 0) {
        dragPausedAt = now;
        if (DEBUG) debugLog(win, lastInside, true);
        return;
      }
      if (now - dragPausedAt < MAX_HIT_PAUSE_MS) {
        if (DEBUG) debugLog(win, lastInside, true);
        return;
      }
      dragStuck = true;
      console.warn(
        `[hit] 拖拽已持续 ${Math.round((now - dragPausedAt) / 1000)}s，恢复命中检测（拖拽标志疑似卡死）`,
      );
    }

    const inside =
      isCursorOnPet(win) || (isChatInputOpen() && isCursorOnChatBox(win));

    if (DEBUG && now - lastDebugAt >= DEBUG_INTERVAL_MS) {
      lastDebugAt = now;
      debugLog(win, lastInside, false, inside);
    }

    if (inside === lastInside) return;
    lastInside = inside;

    win.setIgnoreMouseEvents(!inside, { forward: true });
    console.log(`[hit] cursor ${inside ? "on" : "off"} pet → ignore=${!inside}`);
  }, POLL_INTERVAL_MS);

  function debugLog(
    target: BrowserWindow,
    knownInside: boolean | null,
    dragging: boolean,
    computed?: boolean,
  ): void {
    lastDebugAt = Date.now();
    const cursor = screen.getCursorScreenPoint();
    const bounds = target.getBounds();
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height - PET_SIZE / 2;
    console.log(
      `[dbg] bounds=${bounds.x},${bounds.y},${bounds.width}x${bounds.height} ` +
        `petCenter=${Math.round(cx)},${Math.round(cy)} cursor=${cursor.x},${cursor.y} ` +
        `inside=${computed ?? knownInside} dragging=${dragging}`,
    );
  }

  return () => clearInterval(timer);
}

function isCursorOnPet(win: BrowserWindow): boolean {
  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  // 角色贴在窗口底部：水平居中，垂直取底部 PET_SIZE 区域的中点
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height - PET_SIZE / 2;
  const dx = cursor.x - cx;
  const dy = cursor.y - cy;
  return dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS;
}

/** 聊天输入条那块矩形（含少量余量，贴边点击时不至于突然变穿透） */
function isCursorOnChatBox(win: BrowserWindow): boolean {
  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();

  const left = bounds.x + (bounds.width - CHAT_BOX_WIDTH) / 2 - HIT_MARGIN;
  const right = left + CHAT_BOX_WIDTH + HIT_MARGIN * 2;
  const bottom = bounds.y + bounds.height - CHAT_BOX_BOTTOM + HIT_MARGIN;
  const top = bottom - CHAT_BOX_HEIGHT - HIT_MARGIN;

  return cursor.x >= left && cursor.x <= right && cursor.y >= top && cursor.y <= bottom;
}
