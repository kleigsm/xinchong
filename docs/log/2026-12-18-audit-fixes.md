# 2026-12-18 · 审计回归修复（P1-13 隐私独立 tab / P2-8 提示语 / T4 基准）

- 处理人：林予炫
- 背景：2026-12-18 对林予炫负责部分做全量实测，发现控制中心改版（#114）带来的 3 处回归
- 范围：只修这三处，不改隐私数据逻辑、不改语音播放逻辑

## 1. P1-13 隐私恢复为独立一级分区

控制中心 P1（#114）把「隐私」并进「系统」tab，`renderers.system` 同时拼接了系统 + 聊天 + 隐私，
`goto-privacy` 也改成跳到系统页。这与 P1-13 验收「独立的隐私分区」和 2026-11-22 的实现记录不一致。

修改：

- `src/renderer/settings/index.html`：顶部导航加回 `data-page="privacy"` 的「隐私」按钮（共 7 个一级 tab：我的形象 / 外观大厅 / 声音 / 行为 / 系统 / 隐私 / 关于）
- `src/renderer/settings/settings.ts`：
  - `Page` 类型加 `"privacy"`
  - `renderers.system` 只保留 `pageSystem + pageChat`，新增 `privacy: pagePrivacy`
  - `goto-privacy` 动作改为 `render("privacy")`
- 「聊天」「关于」里的隐私入口保持一行 + 按钮（与 `docs/log/2026-11-22-p1-13-privacy.md` 的文案去重口径一致）
- `docs/STATUS.md` 的能力表控制中心一行从「顶部 6 tab」更新为「顶部 7 tab（隐私为独立一级分区）」

## 2. P2-8 声音页删除过期提示

`settings.ts` 的 `voiceHint` 还写着「语音素材还没生成：现在打开也不会出声…」。
素材已在 #118 合入（519 个 ogg / 3.58 MB），2026-12-18 的打包版实测也会播放，提示语已与事实相反。
这次删除了 `voiceHint` 变量和声音页卡片里的那行 note（开关、音量滑块保留）。

## 3. T4 视觉检查清单与基准图按当前控制中心重做

`docs/testing/visual-checklist.md` 原先写的是「设置 10 个页面 / 760×580 / 左侧 10 项 / 深色未实现」，
`src/main/shot-capture.ts` 的 `PAGE_ORDER` 也还是旧 10 页（`personality` `appearance` `chat` `privacy` `help` 已不存在）。
控制中心改版后当前实际是 7 个一级 tab、1040×700（最小 900×620）、支持浅/深主题。

修改：

- `src/main/shot-capture.ts`：
  - `PAGE_ORDER` 改为当前 7 个一级 tab：`pets / hall / sound / behavior / system / privacy / about`
  - 每个 tab 分别截浅色、深色两套：`settings-<page>-<light|dark>.png`
  - 补一张当前 UI 的 `settings-high-contrast.png`（行为页 + 高对比度开关）
  - 截完恢复 `theme: "system"`、高对比度关闭
- 重新生成并清理旧基准图：
  - 删除旧的 10 张（`settings-pets.png` … `settings-about.png`）
  - 新增 15 张浅/深设置页基准 + `settings-high-contrast.png`
  - `quick-panel.png`、`glow-*.png` 用同一轮脚本重新生成
- 重写 `docs/testing/visual-checklist.md`：按 7 个一级 tab 说明各页包含内容、浅/深主题基准路径、高对比度新基准、
  最小窗口 900×620；怎么重新生成基准图的命令同步更新

## 验证

| 项 | 结果 |
|---|---|
| `pnpm typecheck` | ✅ 通过 |
| `pnpm test` | ✅ 16 files / 151 passed |
| `pnpm build` | ✅ 通过 |
| 重新生成 T4 基准 | ✅ `XINCHONG_CAPTURE_BASELINES=1` + `electron . --no-sandbox`，约 20 秒完成，日志 `[shots] 完成` |
| 打包版（`electron-builder --win --dir --x64`）实测 | ✅ 见下 |

打包版（隔离 userData + CDP，`--remote-debugging-port`）实测结果：

```
# 导航 7 项
我的形象(pets) / 外观大厅(hall) / 声音(sound) / 行为(behavior) / 系统(system) / 隐私(privacy) / 关于(about)

# 点击「隐私」
active=privacy，headings=["隐私"]（不再和系统/聊天混在一页）
卡片：[一句话, 本机数据清单, 聊天时会发送什么, 运行日志, 清除数据, 我们的承诺]

# 关于页的「查看隐私设置」/ 系统页的「打开隐私页」
active=privacy，headings=["隐私"]

# 声音页
document.body.innerText.includes("语音素材还没生成") === false

# 键盘导航
在 pets 上按 ArrowLeft → active=about（7 项循环仍正常）
```

证据：

- 新基准：`docs/testing/shots/settings-privacy-light.png`、`settings-sound-light.png`、`settings-high-contrast.png` 等
- 修复验证输出：`D:\xinchongup\.t\audit\evidence\fix-verify.json`（本次审计临时目录，未入库）
- 截图脚本运行日志：`D:\xinchongup\.t\audit\shots-run.log`

## 已知限制

- 未改隐私数据清除逻辑（清单/开关/清除仍走原实现）；T4 是清单与基准更新，不写像素对比脚本。
- 基准图在隔离 userData 下生成，所以隐私页的 userData 路径显示为测试目录，不影响结构/样式对照。
