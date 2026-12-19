/**
 * BUG-036：显示模式重写 `setIgnoreMouseEvents()` 后，命中检测要重新应用一次
 * 当前 inside 状态，不能把旧的 `lastInside` 当作窗口此刻的穿透状态。
 *
 * `applyDisplayMode()` 在全局悬浮模式下会无条件调用
 * `setIgnoreMouseEvents(true, { forward: true })`；如果当时光标正落在桌宠上，
 * hit-test 的 lastInside 仍是 true，下一 tick 看到 inside 没变就不会再关掉穿透。
 * 结果就是「topmost=true，但 WS_EX_TRANSPARENT=true」，看起来点不动。
 */

let hitTestEpoch = 0;

export function invalidateHitTestState(): void {
  hitTestEpoch += 1;
}

export function getHitTestEpoch(): number {
  return hitTestEpoch;
}
