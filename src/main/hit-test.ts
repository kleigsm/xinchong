import type { BrowserWindow } from "electron";
import { screen } from "electron";
import { PET_SIZE, POLL_INTERVAL_MS } from "../shared/constants";
import { isPointInAnyRegion } from "../shared/interactive-regions";
import { MAX_HIT_PAUSE_MS } from "./ipc";
import { getInteractiveRegions } from "./interactive-regions";
import { getHitTestEpoch } from "./hit-test-state";
import { shouldRearmHitTestInput } from "./hit-test-rearm";

/**
 * 光标命中检测：定时查询光标位置，判断是否落在「当前交互区域」里，
 * 据此切换窗口的鼠标穿透状态。
 *
 * 交互区域由渲染层通过 `interactive-regions` 推送（P1-11 重构），
 * 主进程不再写死角色圆 / 输入条矩形——加 UI 元素时只改渲染层。
 * 推过来之前默认只有角色圆（启动瞬间也能点）。
 *
 * 为什么不用 setIgnoreMouseEvents(..., { forward: true })？
 * P0-1 实测：在该窗口配置下转发事件不触发，页面收不到 mousemove。
 * 轮询方案稳定且开销极低（80ms 一次坐标比较）。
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
  /**
   * BUG-038：透明窗运行时可能丢掉 pointerdown/mousedown（右键仍正常）。
   * 光标在桌宠上时由命中检测调用它 rearm：进入时立即一次 + 心跳一次。
   */
  rearmInput?: () => void,
): () => void {
  let lastInside: boolean | null = null;
  let dragPausedAt = 0;
  /** 拖拽卡死时强制恢复检测后置位，直到这次拖拽真正结束才复位 */
  let dragStuck = false;
  let lastDebugAt = 0;
  /** BUG-036：显示模式重写 setIgnoreMouseEvents 后要强制下一 tick 重新应用 inside */
  let seenEpoch = getHitTestEpoch();
  /** 仅窗口内模式：穿透已经关过一次，不用每帧重复设 */
  let clickThroughOff = false;
  /** 上一次 rearm 的时间戳（0 = 本次进入后还没做过） */
  let lastRearmAt = 0;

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

    const inside = isCursorOnInteractiveArea(win);

    if (DEBUG && now - lastDebugAt >= DEBUG_INTERVAL_MS) {
      lastDebugAt = now;
      debugLog(win, lastInside, false, inside);
    }

    const epoch = getHitTestEpoch();
    if (inside === lastInside && epoch === seenEpoch) {
      // BUG-038：inside 没变不代表输入路径还健康——右键能弹出面板、左键
      // pointerdown 却不送达的现场里，命中检测也一直认为 inside=true。
      // 光标停留期间按心跳重新 rearm，不依赖用户先把光标移出再移入。
      if (
        rearmInput &&
        shouldRearmHitTestInput({
          visible: true,
          inside,
          dragging: isDragging(),
          now,
          lastRearmAt,
        })
      ) {
        rearmInput();
        lastRearmAt = now;
      }
      return;
    }
    lastInside = inside;
    seenEpoch = epoch;

    win.setIgnoreMouseEvents(!inside, { forward: true });
    console.log(`[hit] cursor ${inside ? "on" : "off"} pet → ignore=${!inside}`);
    if (inside && rearmInput) {
      // BUG-038：光标每次进入命中区都重新激活一次输入路径；此前只有窗口
      // 状态变化（applyDisplayMode / tray show）才 rearm，遗漏了运行中
      // 偶发的 pointerdown 丢失。此时 lastInside 已经是 true，心跳会接着兜底。
      rearmInput();
      lastRearmAt = now;
    }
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

/** 光标是否落在任意一个交互区域里（区域由渲染层推送，坐标为窗口内坐标） */
function isCursorOnInteractiveArea(win: BrowserWindow): boolean {
  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  return isPointInAnyRegion(
    { x: cursor.x - bounds.x, y: cursor.y - bounds.y },
    getInteractiveRegions(),
  );
}
