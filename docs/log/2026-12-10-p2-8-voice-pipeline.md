# 2026-12-10 · P2-8 台词发声（代码链路）

- 处理人：林予炫
- 任务书：`docs/BACKLOG.md` P2-8「174 条台词 × 3 套音色，离线生成 ogg，运行时只播文件」
- 方案：`docs/tasks/voice-plan.md` 阶段 1

## 今天完成了什么 / 卡在哪

| 部分 | 状态 |
|---|---|
| **播放链路**（哈希命名、查表、播放、缺文件静默） | ✅ 完成并实测 |
| **设置项**（发声开关 + 独立语音音量） | ✅ 完成 |
| **音频素材**（174 条 × 3 音色） | ❌ **卡在音色**——本机没有 TTS 引擎（只有 SAPI 一个中文音色），生成不出三套可区分的音色 |

所以 P2-8 现在处于「链路就绪、等素材」：把音频文件按命名规则丢进目录，功能立刻生效，**不需要再改代码**。

## 实现

| 文件 | 作用 |
|---|---|
| `src/renderer/voice.ts` | `voiceKey()` 文本哈希、`resolveVoiceUrl()` 查表、`SpeechPlayer` 播放器、内置 SHA-1 |
| `src/renderer/voice.test.ts` | 13 条单测：SHA-1 标准向量、哈希稳定性、路径匹配、ogg 优先、空表静默 |
| `src/renderer/main.ts` | 新增 `say()` 统一入口：气泡 + 语音，替掉 6 处分散的 `bubble.show(line)` |
| `src/shared/types.ts` / `src/main/store.ts` | `voiceEnabled`（默认开）、`voiceVolume`（默认 1，独立于音效音量） |
| `src/renderer/settings/settings.ts` | 声音页新增「台词发声」卡片（开关 + 音量 + 素材未就绪提示） |

### 文件命名：文本哈希，不是下标

```
src/renderer/assets/voice/<性格>/<sha1(台词文本)[:8]>.ogg
```

用哈希而不是数组下标，是为了**改台词顺序、增删条目都不会错位**。运行时不需要任何 manifest：
拿到台词文本自己算哈希就能定位文件。

支持 `.ogg`（正式）→ `.wav` / `.mp3`（样片），查表时按这个顺序取第一个命中的。

## 实测（真的出声）

临时给 12 条「害羞」点击台词各生成一条 0.25 秒的测试音（440/520Hz 正弦），跑起来点桌宠：

```
[renderer] [voice] glob 命中 12 个 ./assets/voice/shy/19023705.wav, …
[renderer] [voice] 播放 shy/19cd979c（呜…吓我一跳）
[renderer] [voice] 播放 shy/4a97cf6f（别、别突然戳我啦）
[renderer] [voice] 播放 shy/480bb5a3（那个…有事吗）
[renderer] [voice] 没有音频，静默：（蜷成一团）…（e25eb05d）   ← 没生成的那句：静默，不报错
```

验证完测试音频已删除（`.gitignore` 里没有它们，但仓库里也不留假素材）。

### 踩到的坑（值得记）

`import.meta.glob` 的路径是**相对当前文件**的。我第一版写成 `../assets/voice/**`，
指到了 `src/assets/`（不存在），结果 `glob 命中 0 个`——页面不报错，只是永远静默，
和"没有素材"的现象一模一样。改成 `./assets/voice/**` 才对。

## 怎么补素材（给做音频的人）

对每条台词，算 UTF-8 的 SHA-1 取前 8 位：

```powershell
$text = "我在这里啦"
$sha1 = [System.Security.Cryptography.SHA1]::Create().ComputeHash(
  [System.Text.Encoding]::UTF8.GetBytes($text))
$hash = (($sha1 | ForEach-Object { $_.ToString("x2") }) -join "").Substring(0,8)
# → 36681fbc  →  存成 src/renderer/assets/voice/shy/36681fbc.ogg
```

- 三套性格分别放 `assets/voice/shy|cheerful|tsundere/`
- 建议 ogg 64kbps；174 条 × 3 套约 2.5MB（预算 ≤4MB）
- 缺哪条就静默哪条，可以先只放 10 条试听

## 局限 / 待办

- **没有素材就不能算 P2-8 完成**：任务书写的是「174 条 × 3 套音色」，现在只有链路
- 语音音量和音效音量分开存，但没做「单独静音语音、保留音效」的快捷开关（设置里已经够用）
- 没有做播放进度/打断优先级：新台词直接打断旧台词（桌宠场景下这是对的，但如果以后要做长对话需要队列）
- 打包体积：目前 0 增长（没有素材）
