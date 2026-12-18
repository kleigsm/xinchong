import type { PetPack, SoundName } from "./pet-pack";
import type { SoundTheme } from "./sound-themes";
import type { AiImageProvider } from "./ai-sprite";

/** 屏幕坐标点（DIP） */
export interface Point {
  x: number;
  y: number;
}

/**
 * 桌宠显示模式（P1-9 双通道）。
 * - `floating`：全局悬浮，置顶 + 角色以外区域鼠标穿透
 * - `window`：仅窗口内，不置顶、整窗可点（像一个普通小窗口）
 */
export type DisplayMode = "floating" | "window";

/** 可持久化的用户设置 */
export interface Settings {
  /** 静音：不播放音效 */
  muted: boolean;
  /** 勿扰：不主动说话、不发声、不弹气泡 */
  dnd: boolean;
  /** 开机自启（默认关闭） */
  autoStart: boolean;
  /** 当前性格 id（见 shared/personalities.ts） */
  personality: string;
  /** 当前使用的自定义角色 id；null 表示用内置性格角色 */
  activePetId: string | null;
  /** 音量 0–1 */
  volume: number;
  /** 音效主题：跟随性格 / 狗狗 / 猫咪 / 小鸟 / 小猪 */
  soundTheme: SoundTheme;
  /** 多久没互动进入睡觉（毫秒）；0 = 不自动睡 */
  idleToSleepMs: number;
  /** 双击招手 */
  gestureWave: boolean;
  /** 长按摸头 */
  gesturePat: boolean;
  /** 连点生气 */
  gestureAngry: boolean;
  /** 双击触发的动作 */
  doubleClickAction: "wave" | "pat";
  /** 摸头时的手掌样式 */
  patHand: "real" | "cartoon";
  /** 是否已经看过首次引导 */
  hasSeenGuide: boolean;
  /** 上次交互日期（YYYY-MM-DD）。用于判断"当天第一次见面"→ 播 morning 台词 */
  lastActiveDate: string;
  /** 桌宠不透明度 0.5–1 */
  petOpacity: number;
  /** 动画速度倍率：0.5 / 1 / 2 */
  animationSpeed: number;
  /** 是否始终置顶 */
  alwaysOnTop: boolean;
  /** P1-9 显示模式：全局悬浮 / 仅窗口内 */
  displayMode: DisplayMode;
  /** 上次拖动后的桌宠窗口位置（DIP）；null = 还没保存过，用默认右下角（BUG-031） */
  petPositionX: number | null;
  petPositionY: number | null;
  /** 桌宠光晕：开关 */
  glowEnabled: boolean;
  /** 光晕跟随性格（害羞粉 / 开朗橙 / 傲娇玫红） */
  glowFollow: boolean;
  /** 自定义光晕颜色（#RRGGBB）；glowFollow=true 时忽略 */
  glowColor: string;
  /** 光晕强度 0–1 */
  glowIntensity: number;
  /**
   * 久未互动时主动说一句（P2-7 7a）。
   * **默认关闭**：AGENTS 的硬约束是「不主动打扰」，必须用户自己打开。
   */
  proactiveTalk: boolean;
  /** 同一句台词多少分钟内不再出现（跨场景）；0 = 关闭冷却 */
  sceneCooldownMin: number;
  /** 是否在 userData 写运行日志（隐私页可关；默认开） */
  privacyLogs: boolean;
  /**
   * P2-12 生命感开关。五项互相独立，默认全开（与既有行为一致）。
   * 关掉只影响表现层，不动角色素材与状态机。
   */
  /** 视线跟随：光标在窗口内移动时，角色微微看过去 */
  presenceGaze: boolean;
  /** 自动眨眼：3–8 秒随机眨一次 */
  presenceBlink: boolean;
  /** 拖拽落地回弹：松手时按速度压扁再弹起 */
  presenceLanding: boolean;
  /** 脚下软阴影：角色下方那圈落地阴影 */
  presenceShadow: boolean;
  /** 面板过渡：设置页标题/卡片依次淡入 */
  presencePanelMotion: boolean;
  /**
   * 高对比度（P1-14）：手动开关。系统 `prefers-contrast: more` 打开时也会自动生效，
   * 两者取"或"。只作用于设置面板与快捷面板，桌宠透明窗不变。
   */
  highContrast: boolean;
  /** 控制中心主题：跟随系统 / 浅色 / 深色（沉浸式控制中心 P1） */
  theme: "system" | "light" | "dark";
  /** P2-8 台词发声：是否让桌宠把台词念出来（缺音频时本来就不出声） */
  voiceEnabled: boolean;
  /** P2-8 语音音量 0–1，和音效音量互相独立 */
  voiceVolume: number;
  /** P2-9 当前使用的台词声音包 id；null = 内置三套音色 */
  voicePack: string | null;
  /** AI 雪碧图：OpenAI 兼容 Images API 的 Base URL（密钥单独 DPAPI 保存，不在这里） */
  aiImageBaseUrl: string;
  /** AI 雪碧图：图像模型名/接入点 ID（OpenAI 或豆包 Seedream，随接口类型而定） */
  aiImageModel: string;
  /** AI 雪碧图：图像接口协议（openai = Images edits；doubao = 火山方舟 Seedream generations） */
  aiImageProvider: AiImageProvider;
}

/** preload 通过 contextBridge 暴露给渲染进程的 API */
export interface PetApi {
  /** P1-11：把当前可交互区域推给主进程（命中检测只用这一份） */
  setInteractiveRegions(regions: import("./interactive-regions").InteractiveRegion[]): void;
  dragStart(point: Point): void;
  dragMove(point: Point): void;
  dragEnd(): void;
  /** 订阅设置变化，返回取消订阅函数 */
  onSettings(callback: (settings: Settings) => void): () => void;
  /** 渲染层初始化完成，通知主进程可以派发事件了 */
  ready(): void;
  /** 订阅「要用户说话」事件（右键菜单里点「说句话…」） */
  onShowChatInput(callback: () => void): () => void;
  /** 订阅「主进程让我收起输入条」（窗口失焦时触发） */
  onChatClose(callback: () => void): () => void;
  /** 告诉主进程：输入条关了，恢复不可聚焦 */
  chatInputClosed(): void;
  /** 订阅「换回内置角色」事件 */
  onUseBuiltin(callback: (personalityId: string) => void): () => void;
  /** 订阅「试播一声」事件（设置里换音效主题后） */
  onPlaySound(callback: (kind: SoundName) => void): () => void;
  /** 订阅「导入后立即换上」事件 */
  onUsePet(callback: (payload: UserPetPayload) => void): () => void;
  /** 订阅右键/托盘菜单里的「动作」触发 */
  onPlayAction(callback: (name: string) => void): () => void;
  /** 桌宠右键 → 弹出快捷面板（位置由主进程按当前光标算） */
  openQuickPanel(): void;
  /** BUG-026：点聊天失败气泡 → 打开控制中心（设置窗口） */
  openSettings(): void;
}

/** 主进程告知渲染层：换上这个角色（雪碧图已转成 data URL） */
export interface UserPetPayload {
  id: string;
  name: string;
  pack: PetPack;
}

/** 快捷面板（独立窗口）用到的状态 */
export interface QuickPanelState {
  settings: Settings;
  personalities: Array<{ id: string; label: string }>;
}

/** 快捷面板通过 preload 暴露的 API（window.quickPanel） */
export interface QuickPanelApi {
  getState(): Promise<QuickPanelState>;
  patchSettings(patch: Partial<Settings>): Promise<Settings>;
  setPersonality(id: string): Promise<boolean>;
  action(name: "chat" | "wave" | "pat" | "stretch" | "hide"): void;
  openSettings(): void;
  close(): void;
  quit(): void;
}
