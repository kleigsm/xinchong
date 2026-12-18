import type { Settings } from "./types";
import type { PrivacyClearResult, PrivacyClearTarget, PrivacyReport } from "./privacy";
import type { AiSpriteSourceKind, AiSpriteStatus } from "./ai-sprite";

/** 设置窗口与主进程之间的接口定义（preload 暴露为 window.api） */

export interface PetListItem {
  id: string;
  name: string;
  /** l2 = 单张立绘自动动画；l3 = 多帧雪碧图 */
  kind: "l2" | "l3";
  /** 缩略图 data URL */
  thumb: string | null;
  /** 当前激活角色的大图 data URL（原图或雪碧图第一帧，仅当前角色返回） */
  preview: string | null;
  active: boolean;
}

export interface PersonalityInfo {
  id: string;
  label: string;
}

/** P2-15 诊断包导出结果（取消时为 null） */
export interface DiagnosticBundleResult {
  /** 落盘路径 */
  path: string;
  /** zip 字节数 */
  bytes: number;
  /** 包内文件清单 */
  entries: string[];
}

export interface SystemInfo {
  version: string;
  electron: string;
  userDataPath: string;
  cpuPercent: number;
  memoryMB: number;
  processes: number;
}

export interface SettingsApi {
  /** 控制中心自绘标题栏：最小化当前窗口 */
  minimizeWindow(): void;
  getSettings(): Promise<Settings>;
  patchSettings(patch: Partial<Settings>): Promise<Settings>;
  listPets(): Promise<PetListItem[]>;
  usePet(id: string): Promise<boolean>;
  removePet(id: string): Promise<boolean>;
  renamePet(id: string, name: string): Promise<boolean>;
  importPet(mode: "l2" | "l3"): Promise<{ ok: boolean }>;
  useBuiltin(personalityId: string): Promise<boolean>;
  getPersonalities(): Promise<PersonalityInfo[]>;
  exportTemplate(): Promise<string | null>;
  chatStatus(): Promise<ChatStatus>;
  chatSaveKey(key: string): Promise<{ ok: boolean; error?: string }>;
  chatClearKey(): Promise<boolean>;
  chatTest(key?: string): Promise<ChatTestResult>;
  chatSend(text: string): Promise<ChatResult>;
  chatHasKey(): Promise<boolean>;
  /** 声音页：已导入的音效包（P2-11） */
  soundPacks(): Promise<SoundPackInfo[]>;
  /** 声音页：选文件夹并做静态校验，返回待校验的文件（data URL） */
  soundImport(dir?: string): Promise<SoundImportPrepared>;
  /** 声音页：时长校验通过后转正 */
  soundImportCommit(token: string): Promise<SoundImportCommitted>;
  /** 声音页：取消导入，清掉 staging */
  soundImportCancel(token: string): Promise<void>;
  /** 声音页：删除音效包（正在使用会自动切回内置） */
  soundRemove(id: string): Promise<SoundPackInfo[]>;
  /** 播放器：音效包的文件清单 */
  soundPackFiles(id: string): Promise<Record<string, string[]> | null>;
  /** 播放器：读某个音频的 data URL */
  soundFile(id: string, file: string): Promise<string | null>;
  /** 让桌宠试播一声（换主题后给即时反馈） */
  soundTrial(): Promise<void>;
  /** 声音页：已导入的台词声音包（P2-9） */
  voicePacks(): Promise<VoicePackInfo[]>;
  /** 声音页：选文件夹导入声音包；通过校验后会复制到本机并自动启用 */
  voiceImport(dir?: string): Promise<VoiceImportResult>;
  /** 声音页：删除声音包；正在使用会自动切回内置音色 */
  voiceRemove(id: string): Promise<VoicePackInfo[]>;
  /** 播放器：声音包的 台词哈希 → 文件名 白名单 */
  voicePackFiles(id: string): Promise<Record<string, string> | null>;
  /** 播放器：按台词哈希读一条用户录音（data URL） */
  voiceFile(id: string, key: string): Promise<string | null>;
  /** 聊天页：每个角色有多少条对话（P2-10） */
  chatHistory(): Promise<ChatHistorySummary[]>;
  /** 聊天页：清空某个角色的对话；不传 key 就是全部清空 */
  chatClearHistory(key?: string): Promise<ChatHistorySummary[]>;
  /** AI 雪碧图：工作流状态快照 + 最近成功结果 + Key 是否已配置 */
  aiSpriteStatus(): Promise<AiSpriteStatus>;
  /** 保存独立的图像 API Key（DPAPI 加密，与聊天 Key 分开） */
  aiSpriteSaveKey(key: string): Promise<{ ok: boolean; error?: string }>;
  aiSpriteClearKey(): Promise<boolean>;
  /** 界面显示的 Key 掩码（只读） */
  aiSpriteKeyHint(): Promise<string | null>;
  /** 选一张透明立绘或照片；sourcePath 仅自动化测试用，界面走系统对话框 */
  aiSpritePickSource(
    kind: AiSpriteSourceKind,
    sourcePath?: string,
  ): Promise<{ ok: boolean; error?: string; canceled?: boolean }>;
  /** 照片 → 角色立绘（1 次调用；consent 必须为 true 才发请求） */
  aiSpriteRedraw(consent: boolean): Promise<{ ok: boolean; error?: string }>;
  /** 确认确认后的角色立绘，解锁动画生成 */
  aiSpriteConfirmCharacter(): Promise<{ ok: boolean; error?: string }>;
  /** 生成 5 批 20 帧雪碧图（consent 必须为 true 才发请求） */
  aiSpriteGenerate(consent: boolean): Promise<{ ok: boolean; error?: string }>;
  /** 手动重试失败批次中的第一批（明确 +1 次调用） */
  aiSpriteRetryFailed(): Promise<{ ok: boolean; error?: string }>;
  /** 取消当前任务并清空临时文件（含原图）；不影响上次成功结果 */
  aiSpriteCancel(): Promise<{ ok: boolean }>;
  aiSpriteReset(): Promise<{ ok: boolean }>;
  /** 预览：source = 当前上传原图；character = 角色立绘；sprite = 最近成功雪碧图 */
  aiSpritePreview(kind: "source" | "character" | "sprite"): Promise<string | null>;
  /** 导出最近成功雪碧图（系统保存对话框；用户可改目录和文件名） */
  aiSpriteExport(exportPath?: string): Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>;
  /** 一键导入并应用最近成功雪碧图（沿用现有 L3 导入流程） */
  aiSpriteImportApply(): Promise<{ ok: boolean; id?: string; error?: string }>;
  /** 主进程状态推送；返回取消订阅函数 */
  onAiSpriteState(callback: (state: AiSpriteStatus) => void): () => void;
  /** 隐私页：清点本机实际存了什么（读文件系统，不是写死的文案） */
  privacyReport(): Promise<PrivacyReport>;
  /** 隐私页：清除本机数据 */
  privacyClear(target: PrivacyClearTarget): Promise<PrivacyClearResult>;
  getSystemInfo(): Promise<SystemInfo>;
  openUserData(): Promise<void>;
  openLogFolder(): Promise<void>;
  /** 外观大厅：在系统浏览器打开官网形象广场 */
  openHall(): Promise<void>;
  /** P2-15：导出脱敏诊断包；用户取消返回 null */
  exportDiagnostics(): Promise<DiagnosticBundleResult | null>;
  resetSettings(): Promise<Settings>;
  confirm(message: string, detail: string): Promise<boolean>;
}

export interface ChatStatus {
  hasKey: boolean;
  encryptionAvailable: boolean;
  masked: string | null;
}

export interface ChatTestResult {
  ok: boolean;
  message: string;
}
export type ChatResult =
  | { ok: true; reply: string }
  | { ok: false; reason: string; message: string };
/** 对话存档的一个角色（P2-10） */
export interface ChatHistorySummary {
  /** builtin:shy / custom:<petId> */
  key: string;
  /** 给人看的名字 */
  label: string;
  /** 存了多少条消息（一问一答 = 2 条） */
  turns: number;
  /** 最后更新时间戳 */
  updatedAt: number;
}
/** 用户导入的音效包（P2-11） */
export interface SoundPackInfo {
  id: string;
  name: string;
  license?: string;
  /** 包内音频总大小（字节） */
  bytes: number;
  /** 每种音效的文件列表（相对文件名） */
  sounds: Record<string, string[]>;
}

/** 导入第一步的结果：已复制到 staging，等渲染层按时长校验 */
export interface SoundImportPreview {
  token: string;
  manifest: { id: string; name: string };
  files: Array<{ kind: string; name: string; dataUrl: string; bytes: number }>;
}

export type SoundImportPrepared = { ok: true; preview: SoundImportPreview } | { ok: false; error: string };
export type SoundImportCommitted =
  | { ok: true; id: string; packs: SoundPackInfo[] }
  | { ok: false; error: string };

/** 用户导入的台词声音包（P2-9） */
export interface VoicePackInfo {
  id: string;
  name: string;
  /** 音色说明（如「本人录音·温柔」） */
  voice: string;
  /** 许可/授权说明 */
  license: string;
  /** 授权声明里的权利人 */
  authorizationHolder: string;
  /** 包内音频总大小（字节） */
  bytes: number;
  /** 覆盖的台词条数（manifest.files 的条目数） */
  lines: number;
}

export type VoiceImportResult =
  | { ok: true; id: string; packs: VoicePackInfo[] }
  | { ok: false; error: string };
