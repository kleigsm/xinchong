# 2026-12-19 · 关于面板：「角色美术」改为「项目人员」

- 触发：用户要求把控制中心「关于」页里的「角色美术 / 胡汇兴」换成「项目人员」
- 改动：`src/renderer/settings/settings.ts` → `pageAbout()`

## 改动

```diff
- <span class="k">角色美术</span><span>胡汇兴</span>
+ <span class="k">项目人员</span><span>高晟铭、林予炫、胡汇兴、朱哲弘</span>
```

## 验证

- `pnpm typecheck` ✅
- `pnpm test`：23 files / 216 passed ✅
- `pnpm build` ✅
- 重新打包并同步 `E:\XinChongApp`，打开控制中心 → 关于，确认显示「项目人员：高晟铭、林予炫、胡汇兴、朱哲弘」且排版正常
