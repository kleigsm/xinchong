# 2026-12-18 · P2-9 声音资产化（可导入台词声音包）

- 处理人：林予炫
- 合规依据：`docs/DECISIONS.md` D-009、**D-010（本次新增，合规闸口径固化）**
- 格式规格：`docs/specs/voice/voice-pack-format.md`
- 范围：台词音色的用户声音包；音效类自定义包由 P2-11 负责，不重复实现

## 做了什么

### 1. 合规闸（D-010）

- 只允许 **本人录音**：`voice-pack.json` 的 `authorization.type` 只能是 `self-recorded`，
  其它值（包括 `cloned`）被校验拒绝；不做任何真人声音克隆。
- 两道确认：
  1. manifest 必须带 `license` + `authorization`（`holder` / `statement` / `confirmed: true`）；
  2. 设置页导入前必须勾选「我确认：这是我本人的录音，拥有该声音的使用权；没有克隆他人声音」，
     未勾选直接提示，连文件夹选择框都不会打开。
- 声音包只存在本机 `userData/voice-packs/<id>/`，不上传、不参与打包；
  隐私页的数据清单新增「我导入的声音包」，可单项清除；一键清除全部也会清掉并回退内置音色。

### 2. 声音包格式（`voice-pack.json` + 音频）

纯函数校验在 `src/shared/voice-pack.ts`：

- 必需字段：`format`（`xinchong-voice-pack`）、`version`（1）、`id`、`name`、`voice`、`license`、
  `authorization`、`files`；
- `files`：`台词哈希 → 音频文件名`，哈希 = `sha1(trim(台词))[:8]`；每包 1–200 条；
- 音频只接受根目录下 `.ogg/.wav/.mp3`，拒绝 `..` / 绝对路径 / 子目录；单文件 ≤4 MB，总包 ≤40 MB；
- 报错具体到字段/文件；`src/shared/voice-pack.test.ts` 新增 13 条单测覆盖。

### 3. 主进程存储与 IPC

- `src/main/voice-store.ts`：列出/读取/导入/删除声音包；导入先校验 manifest 与文件，复制到 staging 再转正；
  同名包拒绝；删除当前声音包自动切回内置音色；目录名安全校验。
- `src/main/api.ts` + `src/preload/index.ts`：新增 `voicePacks / voiceImport / voiceRemove / voicePackFiles / voiceFile`；
  导入时传 `sourceDir` 可跳过系统文件夹选择（测试用），导入成功后 `settings.voicePack = id` 并广播。
- `Settings` 新增 `voicePack: string | null`，默认 `null`；旧配置/非法值回退内置。

### 4. 播放链路（`SpeechPlayer`）

- `src/renderer/voice.ts`：新增 `setVoicePack(packId, files)`；
  命中声音包的台词用用户音频（懒加载 + data URL 缓存 + 竞态序号，避免快速连点时旧音频回放）；
  没命中或读取失败时回退内置三套音色；播放失败也回退内置，不打断桌宠。
- `src/renderer/main.ts`：设置变化时异步加载当前声音包的哈希→文件表并切给播放器。

### 5. 设置页「台词声音包」

设置 → 声音新增卡片：当前音色/切回内置、已导入声音包列表（名称、音色、条数、大小、许可、授权人）、
使用/删除按钮、格式说明、选择文件夹按钮、授权确认勾选框、导入结果提示。

## 验证

| 项 | 结果 |
|---|---|
| `pnpm typecheck` | ✅ |
| `pnpm test` | ✅ 17 files / **164 passed**（新增 `voice-pack.test.ts` 13 条） |
| `pnpm build` + `electron-builder --win --dir --x64` | ✅ |
| 打包版 E2E（隔离 userData + CDP） | ✅ 见下 |

打包版实测输出（`D:\xinchongup\.t\audit\evidence\p29-e2e.json`、`p29-playback.json`）：

```
声音页卡片: [音量, 台词发声, 台词声音包, 音效主题, 自定义音效包, 安静模式]
过期提示 "语音素材还没生成" 存在 = false

# 合规闸（UI）
未勾选授权确认点「选择文件夹…」→「请先勾选授权确认：只允许导入你本人的录音，并确认拥有该声音的使用权。」
userData/voice-packs 目录保持不存在

# 合规闸（manifest 后端）
authorization.type = cloned    → 拒绝：authorization.type 只能是 self-recorded：只允许导入你本人的录音，不允许克隆他人声音
缺 authorization             → 拒绝：voice-pack.json 缺少 authorization（授权声明）
两个非法包都没落盘

# 合法导入
importOk=true id=audit-own-voice lines=1
settings.voicePack=audit-own-voice
userData/voice-packs/audit-own-voice/{voice-pack.json, recording.ogg}
日志: [voice-pack] 已导入 audit-own-voice（1 条，6.7 KB）
      [renderer] [voice] 使用声音包 audit-own-voice（1 条）

# 设置页列表（重载后）
卡片显示「正在使用声音包：审计测试声音」，列表：本人录音·测试 · 1 条台词 · 6.7 KB · self-recorded… · 授权人：林予炫
按钮：切回内置音色 / 使用中 / 删除
隐私清单: voice-packs exists=true bytes=7449 files=2 clearable=true

# 实际播放（173 条全映射测试包）
[renderer] [voice] 播放 shy/324f744b（你也刚醒吗） [声音包 audit-all-voice]

# 未命中回退内置
声音包 audit-none-voice 已启用（1 条，哈希不匹配）
[renderer] [voice] 播放 shy/36681fbc（我在这里啦）   ← 无 [声音包] 后缀，走内置

# 切换/删除
点「切回内置音色」→ settings.voicePack=null，日志「[voice] 使用内置音色」
再点「使用」→ settings.voicePack=audit-own-voice，日志「[voice] 使用声音包 audit-own-voice（1 条）」
删除正在使用的声音包 → voice-packs 被删、settings.voicePack=null、日志「当前声音包被删除，已切回内置音色」
隐私 API privacyClear('voice-packs') → cleared=["voice-packs"]，清单 exists=false，目录删除，voicePack=null
```

截图证据（本次审计临时目录，未入库）：

- `D:\xinchongup\.t\audit\evidence\p29-01-sound-page.png`：声音页初始（台词声音包卡片 + 授权勾选框）
- `D:\xinchongup\.t\audit\evidence\p29-02-sound-imported.png`：导入后列表/当前/使用中/删除
- `D:\xinchongup\.t\audit\evidence\p29-03-pet-user-voice.png`：桌宠播放用户声音包时的气泡

## 说明与限制

- 本次 E2E 用的是**临时测试声音包**（把已有 ogg 复制并配 manifest，放在仓库外的
  `D:\xinchongup\.t\audit\packs\`），仓库内没有提交任何测试音频或假素材；测试后隔离 profile 的
  `voice-packs` 已通过 `privacyClear` 清空。
- 导入按钮的**系统文件夹选择对话框**没有在自动化里点击（用 `voiceImport(sourceDir)` 等价入口验证了后面的校验/复制/启用流程）；
  UI 的授权勾选闸单独测过，未勾选时不会调用导入。
- 损坏音频不会崩：播放失败会回退内置音色；本次未用真实损坏文件单独覆盖（单测覆盖了 manifest 校验；播放回退代码有日志路径）。
- T4 基准图因声音页新增「台词声音包」卡片、隐私页新增数据项已重新生成（`XINCHONG_CAPTURE_BASELINES=1`，约 20 秒完成）。
