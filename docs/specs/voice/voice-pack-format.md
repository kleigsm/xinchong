# 台词声音包格式与合规要求（P2-9）

> 适用范围：**台词发声**的用户自定义声音包（不是音效包；音效包见 `docs/specs/sounds/custom-sound-integration.md`）。
> 合规依据：`docs/DECISIONS.md` D-009、D-010。

## 一、产品口径

- 只允许导入**用户本人的录音**（`self-recorded`）；**不允许**克隆家人、朋友、偶像等真人声音。
- 导入前必须在设置页勾选授权确认；`voice-pack.json` 里还必须带完整授权字段，两道闸缺一不可。
- 声音包只存在本机 `userData/voice-packs/<id>/`，不上传、不参与打包；隐私页可查看/清除。
- 声音包只覆盖它包含的台词；没录到的台词继续用内置三套音色（害羞 / 开朗 / 傲娇）。
- 未成年人内容规则沿用现有口径：不做亲密向表达。

## 二、目录结构

```
my-own-voice/
├── voice-pack.json      ← 必需：元数据 + 授权声明 + 哈希→文件映射
├── LICENSE.md           ← 可选：你的授权/许可原文（会一并复制）
├── line-001.ogg         ← 音频文件必须放在包根目录
├── line-002.wav
└── line-003.mp3
```

## 三、voice-pack.json

```json
{
  "format": "xinchong-voice-pack",
  "version": 1,
  "id": "my-own-voice",
  "name": "我的声音",
  "voice": "本人录音·温柔",
  "license": "self-recorded（仅限本机使用）",
  "authorization": {
    "type": "self-recorded",
    "holder": "你的名字或昵称",
    "statement": "我确认这是本人的录音，拥有该声音的使用权，未克隆他人声音",
    "confirmed": true
  },
  "files": {
    "5f1a0b9f": "line-001.ogg",
    "259bb4df": "line-002.wav"
  }
}
```

### 字段说明

| 字段 | 必需 | 规则 |
|---|---|---|
| `format` | ✅ | 必须是 `xinchong-voice-pack` |
| `version` | ✅ | 必须是 `1` |
| `id` | ✅ | 小写字母/数字/短横线，最长 39；导入后作为目录名；同名包要先删除 |
| `name` | ✅ | 显示名，最多 40 字 |
| `voice` | ✅ | 音色说明，最多 40 字 |
| `license` | ✅ | 授权/许可说明，最多 120 字 |
| `authorization.type` | ✅ | **只能是 `self-recorded`**；其它值（包括 `cloned`）一律拒绝 |
| `authorization.holder` | ✅ | 权利人姓名/昵称，不能为空，最多 60 字 |
| `authorization.statement` | ✅ | 授权声明原文，不能为空，最多 200 字 |
| `authorization.confirmed` | ✅ | 必须显式为 `true`（字符串 `"true"` 不算） |
| `files` | ✅ | 至少 1 条，最多 200 条；key 是 8 位小写十六进制台词哈希；value 是包根目录下的音频文件名 |

### 台词哈希怎么算

key 是 **`sha1(trim(台词文本))` 的前 8 位小写十六进制**，与 `src/renderer/voice.ts` 的 `voiceKey()` 一致。
`trim` 去掉首尾空白，按 UTF-8 编码。

PowerShell 示例：

```powershell
$text = "我在这里啦"
$sha1 = [System.Security.Cryptography.SHA1]::Create().ComputeHash(
  [System.Text.Encoding]::UTF8.GetBytes($text.Trim())
)
($sha1 | ForEach-Object { $_.ToString("x2") }) -join "" | ForEach-Object { $_.Substring(0, 8) }
```

## 四、文件限制

- 只支持 `.ogg` / `.wav` / `.mp3`，必须放包根目录；不允许 `..`、绝对路径、子目录。
- 单个文件非空且 ≤ 4 MB；整个包 ≤ 40 MB。
- 导入时会校验 manifest、文件存在、扩展名、大小；损坏的音频不会崩溃，播放时会回退内置音色。

## 五、导入、使用与删除

1. 设置 → 声音 → 台词声音包 → 先勾选授权确认 → 点「选择文件夹…」。
2. 校验通过后复制到 `%APPDATA%/xinchong/voice-packs/<id>/` 并自动启用（`settings.voicePack = id`）。
3. 声音包列表可以切回「内置音色」；点某个包的「使用」立即切过去（不用重启）。
4. 删除声音包会二确认；如果正在使用，自动切回内置音色。
5. 隐私页的「本机数据清单」多一行「我导入的声音包」，可单项清除；一键清除全部也会删除它并恢复内置音色。

## 六、为什么这样限制

| 限制 | 原因 |
|---|---|
| 只收 `self-recorded` + 双重确认 | D-009 明确不做真人声音克隆；授权声明保存在包里可追溯 |
| 文件必须在根目录、无目录穿越 | 与音效包一致，避免相对路径逃逸 |
| 大小/条数上限 | 防止误导入整张专辑或超大文件 |
| 缺失台词回退内置 | 用户不必一次录完 174 条，先录几条也能用 |
