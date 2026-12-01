/**
 * 桌宠「生命感」（P2-12）：视线跟随、眨眼节奏、落地回弹参数。
 *
 * 设计原则：
 * 1. 这里只放**纯计算**，不碰 DOM —— DOM 写入在 `pet-view.ts`
 * 2. 动画一律走 CSS 变量 / transform，不新增逐帧 JS 定时器（性能红线）
 * 3. 随机源与阈值可注入，方便单测
 */

export interface Point2D {
  x: number;
  y: number;
}

/** 视线最大偏移（px）：再大就不像"看"，像"飘" */
export const GAZE_MAX_PX = 6;

/**
 * 视线跟随：把「光标相对角色中心」的向量，压成长度 ≤ max 的偏移。
 *
 * - 距离很近时（<1px）返回 0，避免抖动
 * - 距离越远偏移越大，但封顶 max（角色不会"飞出"原位）
 * - 垂直方向再乘 0.6：上下摆动比左右更容易显得怪
 */
export function gazeOffset(
  cursor: Point2D,
  center: Point2D,
  max: number = GAZE_MAX_PX,
): Point2D {
  const dx = cursor.x - center.x;
  const dy = cursor.y - center.y;
  const distance = Math.hypot(dx, dy);

  if (!Number.isFinite(distance) || distance < 1) return { x: 0, y: 0 };

  // 240px 内线性增强，超出后保持最大偏移
  const strength = Math.min(1, distance / 240) * max;

  return {
    x: clamp((dx / distance) * strength, -max, max),
    y: clamp((dy / distance) * strength * 0.6, -max, max),
  };
}

/** 眨眼间隔：默认 3–8 秒随机（太频繁会显得神经质） */
export function nextBlinkDelay(
  random: () => number = Math.random,
  minMs = 3000,
  maxMs = 8000,
): number {
  const t = Math.min(1, Math.max(0, random()));
  return Math.round(minMs + (maxMs - minMs) * t);
}

/**
 * 落地回弹幅度：拖拽速度越快，回弹越明显，但有上限。
 * 返回 lift（向上弹起 px）与 squash（压扁比例）。
 */
export function landingBounce(speedPxPerMs: number): { lift: number; squash: number } {
  const speed = Number.isFinite(speedPxPerMs) ? Math.min(1.5, Math.max(0, speedPxPerMs)) : 0;
  return {
    lift: Math.round(6 + speed * 10),
    squash: Number((0.04 + speed * 0.04).toFixed(3)),
  };
}

/**
 * 拖拽速度（px/ms）：用最近两个采样点的位移除以时间。
 * 采样点不足 / 时间差 ≤ 0 时返回 0。
 */
export function pointerSpeed(
  previous: { x: number; y: number; t: number } | null,
  current: { x: number; y: number; t: number },
): number {
  if (!previous) return 0;
  const dt = current.t - previous.t;
  if (!Number.isFinite(dt) || dt <= 0) return 0;

  const distance = Math.hypot(current.x - previous.x, current.y - previous.y);
  return distance / dt;
}

/** 五项生命感效果的实际开关（与设置页一一对应） */
export interface PresenceFlags {
  gaze: boolean;
  blink: boolean;
  landing: boolean;
  shadow: boolean;
  panelMotion: boolean;
}

/**
 * 设置 → 效果开关。
 *
 * 缺省视为**开**：老用户的 settings.json 里没有这几个字段，
 * 不能因为升级就把效果全关掉（和项目里其它开关的 `!== false` 写法一致）。
 */
export function presenceFlags(settings: {
  presenceGaze?: boolean;
  presenceBlink?: boolean;
  presenceLanding?: boolean;
  presenceShadow?: boolean;
  presencePanelMotion?: boolean;
}): PresenceFlags {
  return {
    gaze: settings.presenceGaze !== false,
    blink: settings.presenceBlink !== false,
    landing: settings.presenceLanding !== false,
    shadow: settings.presenceShadow !== false,
    panelMotion: settings.presencePanelMotion !== false,
  };
}

/** 是否五项全开（设置页和测试用来判断「有没有动过」） */
export function allPresenceOn(flags: PresenceFlags): boolean {
  return flags.gaze && flags.blink && flags.landing && flags.shadow && flags.panelMotion;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
