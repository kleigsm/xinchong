/**
 * BUG-038：透明窗在运行中可能丢掉 pointerdown/mousedown（右键仍正常），
 * 而命中检测的 lastInside 不会变，因此不能只等下一次 inside 变化。
 *
 * 命中检测每次确认光标在桌宠上时，除了首次进入时立即 rearm，
 * 还按心跳周期再 rearm 一次，让输入路径有机会从残留状态里恢复。
 * 拖拽中不能改 bounds（会扯到拖拽位置），所以暂停心跳。
 */

export const HIT_TEST_REARM_HEARTBEAT_MS = 2000;

export interface HitTestRearmInput {
  visible: boolean;
  inside: boolean;
  dragging: boolean;
  now: number;
  lastRearmAt: number;
}

export function shouldRearmHitTestInput(state: HitTestRearmInput): boolean {
  if (!state.visible || !state.inside || state.dragging) return false;
  return state.lastRearmAt === 0 || state.now - state.lastRearmAt >= HIT_TEST_REARM_HEARTBEAT_MS;
}
