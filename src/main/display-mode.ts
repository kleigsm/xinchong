/**
 * P1-9 双通道：显示模式的纯逻辑。
 *
 * 两种模式：
 * - `floating`（默认）：全局悬浮——置顶、角色以外的透明区域鼠标穿透，桌面上一直可见
 * - `window`：仅窗口内——不置顶、整窗可点，会被其它窗口盖住，像一个普通小窗口
 *
 * 这里只做判定，不碰 Electron API，方便单测（真实应用在 window.ts 的 applyDisplayMode）。
 */
import type { DisplayMode } from "../shared/types";

export const DISPLAY_MODES: ReadonlyArray<{ value: DisplayMode; label: string }> = [
  { value: "floating", label: "全局悬浮" },
  { value: "window", label: "仅窗口内" },
];

/**
 * 把磁盘/渲染层传来的值收敛成合法模式。
 * 老版本 settings.json 没有这个字段，或者用户手改成了别的字符串，一律按默认的全局悬浮处理。
 */
export function normalizeDisplayMode(value: unknown): DisplayMode {
  return value === "window" ? "window" : "floating";
}

/** 该模式下窗口是否应该置顶（仅窗口内模式永远不置顶，哪怕设置里打开了「始终置顶」） */
export function shouldAlwaysOnTop(mode: DisplayMode, userWantsOnTop: boolean): boolean {
  return mode === "floating" ? userWantsOnTop : false;
}

/**
 * 该模式下是否启用「角色以外区域鼠标穿透」。
 * 仅窗口内模式要整窗可点，所以关掉轮询命中检测。
 */
export function isClickThroughEnabled(mode: DisplayMode): boolean {
  return mode === "floating";
}

/** 该模式下是否需要在光标移动时做命中检测（仅全局悬浮需要） */
export function needsHitPolling(mode: DisplayMode): boolean {
  return isClickThroughEnabled(mode);
}
