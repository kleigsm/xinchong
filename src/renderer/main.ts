import { PetView } from "./pet-view";
import { PACKS } from "./pets";
import { PetStateMachine } from "./state-machine";
import { SpeechBubble } from "./bubble";
import { LineEngine } from "./line-engine";
import { INTENT_SCENE, detectIntent, pickComfort } from "./intent";
import { gazeOffset, landingBounce, nextBlinkDelay, pointerSpeed, presenceFlags } from "./presence";
import { SoundPlayer } from "./audio";
import { SpeechPlayer } from "./voice";
import { playPetpet, stopPetpet } from "./petpet";
import { playFx } from "./fx";
import { DEFAULT_PERSONALITY, isPersonalityId } from "../shared/personalities";
import { buildInteractiveRegions, type InteractiveRegion } from "../shared/interactive-regions";
import { chatFailureText } from "../shared/chat-text";
import type { Point, Settings } from "../shared/types";
import type { LineBank } from "../shared/lines";

// 注意：不能叫 pet，否则和 preload 暴露的 window.pet 冲突（P0-1 踩过的坑）
const petEl = document.getElementById("pet") as HTMLElement;
const glowEl = document.getElementById("pet-glow") as HTMLElement;
const handEl = document.getElementById("petpet-hand") as HTMLImageElement;
const fxLayer = document.getElementById("fx-layer") as HTMLElement;
const bubbleEl = document.getElementById("bubble") as HTMLElement;
const chatBox = document.getElementById("chat-box") as HTMLElement;
const chatInput = document.getElementById("chat-input") as HTMLInputElement;

/** 超过这个位移（px）才算拖拽，否则算点击 */
const DRAG_THRESHOLD = 4;

let currentPackId = DEFAULT_PERSONALITY;
/** 是否正在使用用户导入的角色（此时不再跟随性格设置切换） */
let usingUserPet = false;
/** 首次引导是否已经触发过（避免设置回传时重复弹） */
let guideShown = false;

const view = new PetView(petEl, PACKS[currentPackId]);
const bubble = new SpeechBubble(bubbleEl, () => pushInteractiveRegions());
const sound = new SoundPlayer(PACKS[currentPackId]);
/** P2-8：台词发声（缺音频时静默，不影响其它功能） */
const voice = new SpeechPlayer((id, key) => window.api.voiceFile(id, key));

/** 一个角色包的全部台词（预热语音用；同一句出现在多个场景只保留一份 URL 由 cache 处理） */
function allVoiceLines(lines: LineBank): string[] {
  return Object.values(lines).flatMap((pool) => pool ?? []);
}

// 话术引擎：按「性格 × 场景」挑台词，换角色时 setBank 整体替换
let lineEngine = new LineEngine(PACKS[currentPackId].lines);

/* ---------------- 生命感（P2-12）：视线跟随 / 眨眼 / 落地回弹 ---------------- */

/** 视线节流：60ms 一次，够跟手又不烧 CPU */
const GAZE_THROTTLE_MS = 60;

let lastGazeAt = 0;
let blinkTimer: number | null = null;
/** 拖拽速度采样：松手时据此算落地回弹幅度 */
let lastDragSample: { x: number; y: number; t: number } | null = null;
let lastDragSpeed = 0;

/**
 * P2-12 五项生命感效果的开关（设置页「生命感」卡片）。
 * 默认全开；用户关掉哪一项就完全不做那一项的计算/动画，不是只把透明度调低。
 */
const presence = {
  gaze: true,
  blink: true,
  landing: true,
  shadow: true,
  panelMotion: true,
};

/** 阴影、落地回弹靠 body 类名整体关掉；视线和眨眼要顺手把当前状态清掉 */
function applyPresence(): void {
  document.body.classList.toggle("no-pet-shadow", !presence.shadow);
  document.body.classList.toggle("no-landing", !presence.landing);
  console.log(
    `[presence] gaze=${presence.gaze} blink=${presence.blink} landing=${presence.landing} shadow=${presence.shadow} body="${document.body.className}"`,
  );
  if (!presence.gaze) view.clearGaze();
  if (!presence.blink) stopBlink();
}

// 光标相对角色中心的方向 → 写进 --pet-gaze（角色只是稍微"看"过去）
window.addEventListener("mousemove", (event: MouseEvent) => {
  const now = performance.now();
  if (now - lastGazeAt < GAZE_THROTTLE_MS) return;
  lastGazeAt = now;

  // 角色中心：窗口底部居中、160×160 → 中心在底部上方 80px
  if (presence.gaze) {
    const center = { x: window.innerWidth / 2, y: window.innerHeight - 80 };
    const offset = gazeOffset({ x: event.clientX, y: event.clientY }, center);
    view.setGaze(offset.x, offset.y);
  }

  if (dragging) {
    const sample = { x: event.clientX, y: event.clientY, t: now };
    lastDragSpeed = pointerSpeed(lastDragSample, sample);
    lastDragSample = sample;
  }
});

window.addEventListener("mouseleave", () => view.clearGaze());

/** 眨眼：3–8 秒随机一次；窗口不可见或用户关掉时不排下一轮（后台不空转） */
function scheduleBlink(): void {
  if (!presence.blink) return;
  blinkTimer = window.setTimeout(() => {
    if (!presence.blink) return;
    if (!document.hidden) view.blink();
    scheduleBlink();
  }, nextBlinkDelay());
}

/** 关掉眨眼时清掉已经排上的定时器，免得下次打开要等很久 */
function stopBlink(): void {
  if (blinkTimer !== null) {
    window.clearTimeout(blinkTimer);
    blinkTimer = null;
  }
}
scheduleBlink();

/** 当前设置快照：勿扰时不出声、不冒台词 */
let currentSettings: Settings | null = null;
const isDoNotDisturb = (): boolean => currentSettings?.dnd === true;

/** 本地日期键（YYYY-MM-DD），用于判断「当天第一次交互」 */
function todayKey(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

const machine = new PetStateMachine(view, {
  idleToSleepMs: 30_000,
  onStateChange: (_from, to) => {
    // 动作小特效：纯视觉反馈，勿扰模式下也保留
    if (to === "click" || to === "pat" || to === "angry") {
      playFx(fxLayer, petEl, to, currentSettings?.animationSpeed ?? 1);
    }
    // 摸头是纯视觉反馈，所有形象通用；勿扰模式下也要给反馈
    if (to === "pat") playPetpet(petEl, handEl, currentSettings?.patHand ?? "cartoon");
    if (to === "drag") stopPetpet(petEl, handEl);
    if (isDoNotDisturb()) return;

    if (to === "click") {
      sound.play("click");

      // 当天第一次交互说 morning（BUG-017：这个场景之前没有触发入口）。
      // 用本地日期字符串比较，跨天才会触发一次。
      const today = todayKey();
      const isFirstToday = currentSettings?.lastActiveDate !== today;
      if (isFirstToday) void window.api.patchSettings({ lastActiveDate: today });

      // 优先级：当天第一句 → 深夜（30% 概率）→ 普通点击
      const morningLine = isFirstToday ? lineEngine.pick("morning") : null;
      const nightLine =
        morningLine === null && Math.random() < 0.3 ? lineEngine.pick("night") : null;
      const line = morningLine ?? nightLine ?? lineEngine.pick("click");
      if (line) say(line);
    }

    // 入睡时说一句晚安（场景 sleep）
    if (to === "sleep") {
      const line = lineEngine.pick("sleep");
      if (line) say(line, 4000);
    }

    // 四个性格动作：招手 / 伸懒腰 / 摸头 / 生气
    // 场景名和动作名一一对应，引擎挑不到就自动回退到 click 池
    if (to === "wave" || to === "stretch" || to === "pat" || to === "angry") {
      sound.play(to);
      const line = lineEngine.pick(to);
      if (line) say(line, 2500);
    }
  },
});
machine.start();

/* ---------------- 久未互动主动说话（P2-7 7a）---------------- */

/** 多久没互动算「久」：任务书定的 5 分钟 */
const IDLE_TALK_AFTER_MS = 5 * 60_000;
/** 检查间隔 30 秒：每次只比两个时间戳，开销可以忽略（不新增高频定时器） */
const IDLE_TALK_CHECK_MS = 30_000;

let lastInteractionAt = Date.now();
let lastIdleTalkAt = 0;
let idleTalkTimer: number | null = null;

/** 任何一次真实交互都重置「多久没动」 */
function markInteraction(): void {
  lastInteractionAt = Date.now();
}

function stopIdleTalk(): void {
  if (idleTalkTimer !== null) {
    window.clearInterval(idleTalkTimer);
    idleTalkTimer = null;
  }
}

/** 只有用户自己打开「主动说话」才起定时器；关掉立刻停 */
function syncIdleTalk(): void {
  if (currentSettings?.proactiveTalk !== true) {
    stopIdleTalk();
    return;
  }
  if (idleTalkTimer !== null) return;
  idleTalkTimer = window.setInterval(maybeTalkWhenIdle, IDLE_TALK_CHECK_MS);
}

function maybeTalkWhenIdle(): void {
  if (currentSettings?.proactiveTalk !== true) return;
  // 勿扰、睡着、正在播动作，都不算「闲得发慌」
  if (isDoNotDisturb() || machine.current !== "idle") return;

  const now = Date.now();
  if (now - lastInteractionAt < IDLE_TALK_AFTER_MS) return;
  // 说过一句之后重新计时，否则每分钟都会说
  if (now - lastIdleTalkAt < IDLE_TALK_AFTER_MS) return;

  const line = lineEngine.pick("idleLong");
  if (!line) return;

  lastIdleTalkAt = now;
  bubble.show(line, 4000);
  console.log("[idle] 主动说了一句");
}

/**
 * 说一句台词：气泡 + 语音（P2-8）。
 *
 * 为什么要统一入口：台词散落在 8 处 ubble.show() 调用里，
 * 如果每处各加一次语音，早晚会漏掉一处（而且要记得判断静音/勿扰）。
 */
function say(text: string, duration?: number): void {
  bubble.show(text, duration);
  // 静音 / 勿扰都不出声（任务书要求）；语音开关由 SpeechPlayer 自己判断
  if (currentSettings?.muted || isDoNotDisturb()) return;
  voice.play(currentPackId, text);
}

let pressOrigin: Point | null = null;
let dragging = false;
let patTimer: number | null = null;
let patTriggered = false;
let lastClickAt = 0;
let rapidCount = 0;

/**
 * 拖拽兜底（BUG-014）：拖到屏幕边缘时窗口被主进程夹住，光标跑到窗口外面，
 * 松手事件落在别的窗口上，这里永远收不到 mouseup / mousemove(buttons=0)。
 * 拖拽标志一直为 true，主进程那边就会无限期暂停命中检测，桌宠变成"点不动"。
 * 所以：拖拽中超过 3 秒没有任何移动事件，就按松手处理。
 */
const DRAG_EVENT_TIMEOUT_MS = 3000;
let lastDragEventAt = 0;

window.setInterval(() => {
  if (!dragging) return;
  if (performance.now() - lastDragEventAt <= DRAG_EVENT_TIMEOUT_MS) return;
  console.warn("[drag] 3s 没有移动事件，按松手处理");
  endDrag();
}, 1000);

function clearPatTimer(): void {
  if (patTimer !== null) {
    window.clearTimeout(patTimer);
    patTimer = null;
  }
}

window.addEventListener("mousedown", (event: MouseEvent) => {
  // 只响应左键，右键留给菜单
  if (event.button !== 0) return;
  // 点在输入框里：只聚焦，不启动拖拽
  if (chatBox.contains(event.target as Node)) return;
  // BUG-026：可点击的失败气泡只执行气泡自己的动作，不能顺带触发桌宠点击/拖拽
  if (bubbleEl.classList.contains("clickable") && bubbleEl.contains(event.target as Node)) return;
  markInteraction();
  // 输入条开着时，点角色或任何非输入框的地方都算"点外面"：先收起（BUG-010）
  if (!chatBox.hidden) closeChatInput();
  pressOrigin = { x: event.screenX, y: event.screenY };
  dragging = false;
  patTriggered = false;
  clearPatTimer();

  // 按下就立刻开始主进程的拖拽跟踪，并且用"按下那一刻"的位置当锚点。
  // 不能等第一次 mousemove：那时光标已经移动了一段，会被永久算成偏移（BUG-021）；
  // 而且快速拖动时光标可能已经离开角色，窗口被判定为穿透，拖拽根本起不来。
  window.pet.dragStart({ x: event.screenX, y: event.screenY });
  // 长按 1.2 秒 = 摸头。
  // 之所以不用更短的 0.65s：用户按住想拖、手抖停顿一下就会被判定成摸头，
  // 而且旧实现里摸头之后会锁住拖拽，体验很糟。
  patTimer = window.setTimeout(() => {
    if (currentSettings?.gesturePat === false) return;
    if (pressOrigin && !dragging && !patTriggered) {
      patTriggered = true;
      machine.playPat();
    }
  }, 1200);
});

window.addEventListener("mousemove", (event: MouseEvent) => {
  if (!pressOrigin) return;

  // 松手事件可能丢失（光标已经移出窗口，例如拖到屏幕边缘时），
  // 用 buttons 状态兜底：拖动中却没有按键按下，说明早就松手了。
  if (dragging && event.buttons === 0) {
    endDrag();
    return;
  }

  if (!dragging) {
    const dx = event.screenX - pressOrigin.x;
    const dy = event.screenY - pressOrigin.y;
    if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      clearPatTimer();
      // 摸头之后用户又想拖：允许。摸头动画会被拖拽打断，这是符合直觉的。
      patTriggered = false;
      dragging = true;
      petEl.classList.add("dragging");
      machine.onDragStart();
      // 被拎起来：阴影变大变淡，同时开始采样速度（P2-12）
      view.setAirborne(presence.landing || presence.shadow);
      lastDragSample = { x: event.clientX, y: event.clientY, t: performance.now() };
      lastDragSpeed = 0;
      lastDragEventAt = performance.now();
      if (!isDoNotDisturb()) {
        sound.play("drag");
        const line = lineEngine.pick("drag");
        if (line) say(line);
      }
      // 拖拽已经在 mousedown 时通知过主进程了，这里只切状态和动画
    }
    return;
  }

  lastDragEventAt = performance.now();
  window.pet.dragMove({ x: event.screenX, y: event.screenY });
});

function endDrag(): void {
  clearPatTimer();
  window.pet.dragEnd();
  petEl.classList.remove("dragging");
  machine.onDragEnd();

  // 落地回弹（P2-12）：幅度按松手前速度算 —— 慢慢放下是小弹，甩出去是大弹
  if (presence.landing) {
    const bounce = landingBounce(lastDragSpeed);
    petEl.style.setProperty("--landing-lift", `${bounce.lift}px`);
    petEl.style.setProperty("--landing-squash", String(bounce.squash));
  }
  view.setAirborne(false);
  if (presence.landing) view.playLanding();
  lastDragSample = null;
  lastDragSpeed = 0;

  pressOrigin = null;
  dragging = false;
}

// 拖到一半切窗口/失焦：主进程的跟踪要停，否则它会一直跟着光标走
window.addEventListener("blur", () => {
  if (pressOrigin) endDrag();
});

window.addEventListener("mouseup", () => {
  if (!pressOrigin) return;
  clearPatTimer();

  // 长按已经触发摸头，松手不要再补一次点击
  if (patTriggered) {
    patTriggered = false;
    pressOrigin = null;
    dragging = false;
    // 主进程的拖拽跟踪从 mousedown 就开始了，这里必须收尾（BUG-022）
    window.pet.dragEnd();
    return;
  }

  if (dragging) {
    endDrag();
  } else {
    // 只是点击：主进程的跟踪同样在跑，必须收尾，否则它会一直跟着光标走
    window.pet.dragEnd();
    const now = performance.now();
    rapidCount = now - lastClickAt < 1200 ? rapidCount + 1 : 1;
    lastClickAt = now;

    if (rapidCount >= 3 && currentSettings?.gestureAngry !== false) {
      rapidCount = 0;
      machine.playAngry();
    } else if (rapidCount === 2) {
      const action = currentSettings?.doubleClickAction ?? "pat";
      if (action === "pat" && currentSettings?.gesturePat !== false) {
        machine.playPat();
      } else if (action === "wave" && currentSettings?.gestureWave !== false) {
        machine.playWave();
      } else {
        machine.onPetClick();
      }
    } else {
      machine.onPetClick();
    }

    pressOrigin = null;
    dragging = false;
  }
});

// 右键：弹出快捷面板（P1-12）。托盘菜单仍是原生菜单，不受影响
window.addEventListener("contextmenu", (event: MouseEvent) => {
  event.preventDefault();
  window.pet.openQuickPanel();
});

/** 换性格：整个角色包（图 + 台词）一起换 */
function switchPersonality(id: string): void {
  const nextId = isPersonalityId(id) ? id : DEFAULT_PERSONALITY;
  // 正在用用户角色时，即使目标内置角色和上次相同也要真的换回来
  if (nextId === currentPackId && !usingUserPet) return;

  usingUserPet = false;
  currentPackId = nextId;
  const pack = PACKS[nextId];

  lineEngine.setBank(pack.lines);

  view.setPack(pack);
  sound.setPack(pack);
  // P2-8 延迟：切性格后立刻预热这个性格的台词音频，点击时不再临时加载
  voice.warmUp(nextId, allVoiceLines(pack.lines));
  machine.start(); // 重新进入待机，重置睡眠计时
  sound.play("appear");

  bubble.show(`我是${pack.name}版哦`);
  console.log(`[personality] switched to ${nextId}`);
}

/** 光晕跟随性格时的默认色：害羞粉 / 开朗橙 / 傲娇玫红 */
const GLOW_BY_PERSONALITY: Record<string, string> = {
  shy: "#F06C8A",
  cheerful: "#FF9A62",
  tsundere: "#E85D8A",
};

function hexToRgb(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const value = match[1];
  const full =
    value.length === 3
      ? value.split("").map((c) => c + c).join("")
      : value;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/**
 * 光晕只改这一层的 CSS 变量，不碰 #pet 的 filter。
 * 强度 0 等价于关闭；glowFollow=true 时忽略用户颜色。
 */
function applyGlow(settings: Settings): void {
  const enabled = settings.glowEnabled !== false;
  glowEl.style.display = enabled ? "" : "none";
  if (!enabled) return;

  const color =
    settings.glowFollow !== false
      ? (GLOW_BY_PERSONALITY[settings.personality] ?? "#F06C8A")
      : (settings.glowColor ?? "#F06C8A");
  const rgb = hexToRgb(color) ?? [240, 108, 138];
  const intensity = Math.max(0, Math.min(1, settings.glowIntensity ?? 0.55));

  glowEl.style.setProperty("--glow-rgb", `${rgb[0]} ${rgb[1]} ${rgb[2]}`);
  glowEl.style.setProperty("--glow-alpha", String(intensity));
}

/** P2-9：按设置切换用户台词声音包；缺失/读不到时回退内置三套音色 */
let voicePackSeq = 0;
let loadedVoicePackId: string | null | undefined;

async function syncVoicePack(id: string | null): Promise<void> {
  if (loadedVoicePackId === id) return;
  loadedVoicePackId = id;
  const seq = ++voicePackSeq;
  if (!id) {
    voice.setVoicePack(null, null);
    console.log("[voice] 使用内置音色");
    return;
  }
  try {
    const files = await window.api.voicePackFiles(id);
    if (seq !== voicePackSeq) return;
    voice.setVoicePack(id, files ?? {});
    console.log(`[voice] 使用声音包 ${id}（${files ? Object.keys(files).length : 0} 条）`);
  } catch (error) {
    if (seq !== voicePackSeq) return;
    voice.setVoicePack(null, null);
    console.warn(`[voice] 读取声音包 ${id} 失败，回退内置音色：${String(error)}`);
  }
}

/** 设置变化：性格、静音、勿扰、音量、行为 */
function applySettings(settings: Settings): void {
  currentSettings = settings;
  applyGlow(settings);
  sound.setMuted(settings.muted);
  sound.setVolume(settings.volume ?? 0.6);
  sound.setTheme(settings.soundTheme ?? "personality");
  machine.setIdleTimeout(settings.idleToSleepMs ?? 30_000);
  // 台词冷却（P2-7 7b）：设置改了立刻生效，不用重启
  lineEngine.setCooldownMs(Math.max(0, settings.sceneCooldownMin ?? 5) * 60_000);
  // 主动说话（P2-7 7a）：默认关；打开才起定时器
  syncIdleTalk();
  // 外观：速度与透明度都由播放器持有，改一次立刻生效
  view.setSpeed(settings.animationSpeed ?? 1);
  view.setOpacity(settings.petOpacity ?? 1);
  // P2-8 台词发声：开关与音量都独立于音效
  voice.setEnabled(settings.voiceEnabled !== false);
  voice.setVolume(settings.voiceVolume ?? 1);
  // P2-9 台词声音包：切换后立即生效，没录到的台词继续用内置音色
  void syncVoicePack(settings.voicePack ?? null);
  // 生命感（P2-12）：五项单独开关，改完立刻生效；重新打开眨眼时补排下一轮
  const wasBlinking = presence.blink;
  Object.assign(presence, presenceFlags(settings));
  applyPresence();
  if (!wasBlinking && presence.blink) scheduleBlink();
  // 首次启动：冒一句引导，告诉用户还能怎么玩（只说一次）
  if (!guideShown && settings.hasSeenGuide === false) {
    guideShown = true;
    bubble.show("双击我、长按我都可以试试～右键还有更多", 7000);
    void window.api.patchSettings({ hasSeenGuide: true });
  }

  if (!usingUserPet && settings.personality) switchPersonality(settings.personality);
  // 初始性格如果是 shy（switchPersonality 会提前 return）也要预热一次
  voice.warmUp(currentPackId, allVoiceLines(PACKS[currentPackId].lines));

  if (settings.dnd) {
    bubble.show("勿扰中，先不打扰你啦", 2000);
  } else if (settings.muted) {
    bubble.show("好，我安静一会儿", 2000);
  }
}

window.pet.onSettings(applySettings);

// 设置里换音效主题：立刻试播一声，用户不用再点桌宠（BUG-024）
window.pet.onPlaySound((kind) => {
  sound.play(kind);
});

// 托盘 / 右键菜单里的「动作」主动触发
window.pet.onPlayAction((name) => {
  markInteraction();
  if (name === "wave") machine.playWave();
  else if (name === "stretch") machine.playStretch();
  else if (name === "pat") machine.playPat();
  else if (name === "angry") machine.playAngry();
});

// 用户导入角色成功后，立即换上（不重启程序）
window.pet.onUsePet((payload) => {
  usingUserPet = true;

  lineEngine.setBank(payload.pack.lines);

  view.setPack(payload.pack);
  sound.setPack(payload.pack);
  machine.start();

  bubble.show(`换上了「${payload.name}」`, 2500);
  console.log(`[pet] 切换到用户角色 ${payload.id}`);
});

// 换回内置性格角色
window.pet.onUseBuiltin((personalityId) => {
  switchPersonality(personalityId);
  bubble.show("换回内置角色啦", 2000);
  console.log(`[pet] 换回内置角色 ${personalityId}`);
});

window.addEventListener("beforeunload", () => {
  if (blinkTimer !== null) window.clearTimeout(blinkTimer);
  stopIdleTalk();
  machine.destroy();
  bubble.destroy();
});

// 初始交互区域（只有角色圆；输入条关着）
pushInteractiveRegions();
console.log("[renderer] ready");
// 告诉主进程：监听器都已注册，可以派发事件了
window.pet.ready();

// 窗口被托盘隐藏时停止动画，避免后台空转烧 CPU
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    view.stop();
    // 窗口被隐藏时连主动说话的定时器一起停，别在后台空转
    stopIdleTalk();
  } else {
    machine.start();
    syncIdleTalk();
  }
});

/** P1-11：把当前可交互区域推给主进程（命中检测只用这一份） */
function pushInteractiveRegions(): void {
  const regions: InteractiveRegion[] = buildInteractiveRegions({ chatInputOpen: !chatBox.hidden });
  // BUG-026：可点击的失败提示气泡也要能被真实鼠标点到（否则透明窗口会穿透）
  if (bubbleEl.classList.contains("clickable") && bubbleEl.classList.contains("visible")) {
    const rect = bubbleEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      regions.push({ kind: "rect", x: rect.x, y: rect.y, w: rect.width, h: rect.height });
    }
  }
  window.pet.setInteractiveRegions(regions);
}

/** 显示聊天输入条 */
function openChatInput(): void {
  chatBox.hidden = false;
  chatInput.value = "";
  pushInteractiveRegions();

  // 窗口刚拿到焦点时输入框可能还没就绪，补两次聚焦（第二次能治"第二次打不了字"）
  requestAnimationFrame(() => chatInput.focus());
  window.setTimeout(() => {
    chatInput.focus();
    chatInput.select();
  }, 120);
}

function closeChatInput(): void {
  if (chatBox.hidden) return;
  chatBox.hidden = true;
  chatInput.blur();
  pushInteractiveRegions();
  window.pet.chatInputClosed();
}

/** 发一句话给桌宠；失败就回落到内置台词，绝不让它"哑火" */
async function sendChat(): Promise<void> {
  const text = chatInput.value.trim();
  closeChatInput();
  if (!text) return;

  markInteraction();

  // P2-7 7c：常见的话本地就接住了，不花 API、也不用等网络
  const intent = detectIntent(text);
  if (intent !== "none") {
    const scene = INTENT_SCENE[intent];
    const line = scene ? lineEngine.pick(scene) : null;
    say(line ?? pickComfort(), 4000);
    console.log(`[chat] 本地意图=${intent}，未调用 API`);
    return;
  }

  bubble.show("……", 20000);

  const result = await window.api.chatSend(text);
  if (result.ok) {
    bubble.show(result.reply, 12000);
    return;
  }

  // 失败回落：先让人看清为什么失败（可点气泡打开控制中心），再回落到内置台词
  console.log(`[chat] 失败(${result.reason}): ${result.message}`);
  const fallback = lineEngine.pick("click") ?? "嗯……";
  const hint = chatFailureText(result.reason, result.message);
  bubble.showAction(`${hint}\n我先说：${fallback}`, 12000, () => window.pet.openSettings());
  if (!(currentSettings?.muted || isDoNotDisturb())) {
    // 语音念回落的内置台词，不念整段错误文案
    voice.play(currentPackId, fallback);
  }
}

chatBox.addEventListener("mousedown", () => chatInput.focus());

chatInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    void sendChat();
  }
  if (event.key === "Escape") {
    event.preventDefault();
    closeChatInput();
  }
});

window.pet.onShowChatInput(() => openChatInput());
window.pet.onChatClose(() => closeChatInput());
