# 原神结构化数据与图标资源

本目录收录了从 [gi.yatta.moe](https://gi.yatta.moe/) 中文 API（`v2/chs`）拉取并结构化整理的全量角色、技能、固有天赋、命之座、武器、武器幻形、圣遗物套装、成长曲线与本地 PNG 图标资源（生成于 2026-12-19，约 38 MB，其中图标 17 MB）。

每条记录通过 catalogId 与 inCatalog 字段对应[可模拟目录](../public/catalog.json)。安娜丝塔夏和达妮卡使用 7.3 角色资料。

## 统计概览

| 类别 | 总数 | 覆盖 `public/catalog.json` | 说明 |
|---|---:|---:|---|
| 角色条目 | 140 | 136 / 136 | 含空、荧各 7 种形态。卡齐娜、奈芙尔和两位奇偶仅有资料 |
| 战斗技能 | 426 | — | 普攻 140、战技 140、爆发 140、替代冲刺 2（神里绫华、莫娜）、特殊动作 4 |
| 固有天赋 | 473 | — | 含突破天赋与生活/探索/月兆等天赋 |
| 命之座 | 828 | — | 除奇偶·男性/女性外，138 名角色各 6 命 |
| 武器 | 256 | 255 / 255 | 额外收录炎烈狮牙 |
| 武器幻形 | 26 | — | 独立存放于 `weapon-skins.json`，避免与同名武器（如星锋剑）混淆 |
| 圣遗物套装 | 65 | 57 / 57 | 含套装效果与五件套描述、图标引用 |

## 目录结构

```text
data/
├── manifest.json            # 数据源、生成时间、数量与图标下载校验报告
├── characters.json          # 140 名角色索引（含 90 级基础面板、技能/天赋/命座摘要与图标）
├── characters/<id>.json     # 单角色完整详情（资料、CV、突破材料、等级面板、技能倍率、天赋、命座、词条字典）
├── weapons.json             # 256 把武器完整数据（基础属性、成长、突破、精炼 R1–R5、等级面板）
├── weapon-skins.json        # 26 个武器幻形（外观）元数据
├── artifacts.json           # 65 套圣遗物套装与五件套详情
├── curves.json              # 角色/武器成长曲线及中文属性名映射
├── i18n/<en|ko|ja>.json     # 界面用的外文名称、武器与套装效果、命座描述（来自 genshin-db）
└── icons/                   # 1,921 张本地 PNG 图标（已校验 PNG 文件头，0 缺失）
    ├── characters/          # 128 张（空/荧各形态共用头像）
    ├── skills/              # 275 张（战斗技能图标）
    ├── talents/             # 416 张（固有天赋图标）
    ├── constellations/      # 781 张（命之座图标）
    ├── weapons/             # 256 张（武器图标）
    └── artifacts/           # 65 张（圣遗物套装主图标）
```

## 字段要点

- **图标字段**：每个对象均包含 `{ "name": "UI_...", "path": "icons/<category>/<name>.png", "url": "https://gi.yatta.moe/assets/UI/<name>.png" }`。`path` 相对于 `data/` 目录。
- **角色等级面板 (`statsByLevel`)**：预计算 `1`、`20`、`20+`、`40`、`40+`、`50`、`50+`、`60`、`60+`、`70`、`70+`、`80`、`80+`、`90`、`95`、`100` 级的基础生命、攻击、防御与突破加成（注意：`ascensionStat` 仅含突破增量，不含角色自带的 5% 暴击率 / 50% 暴击伤害 / 100% 充能基础值）。
- **技能倍率 (`skills[].levels[]`)**：包含 1–15 级原始 `params` 数组、格式化后的中文属性列表 `attributes`（`{ label, value, template }`）及升级材料。
- **文本清理**：`description` 已清理颜色标签、平台布局标记、词条链接标记和换行转义，原始富文本保留在 `descriptionRaw` 中。新机制的 `{LINK#...}` 词条释义已展开在角色文件的 `dictionary` 字段下，其中 `{PARAM#...}` 已替换为实际数值。

## 重新生成与更新

依赖 Python 3 标准库（无需额外安装依赖）。原始 API 响应缓存在已被 `.gitignore` 忽略的 `.engine/yatta-raw/` 中。

```sh
# 在线拉取最新数据、生成 JSON 并补齐缺失图标
python3 scripts/fetch_gamedata.py

# 仅使用本地缓存重建 JSON（并校验本地图标）
python3 scripts/fetch_gamedata.py --offline

# 仅下载/补齐 data/ 中引用的图标
python3 scripts/fetch_gamedata.py --icons-only
```

### 外文文本

`i18n/` 由 `scripts/game-text.ts` 从 [genshin-db](https://www.npmjs.com/package/genshin-db)（MIT，当前使用 5.2.18）生成，按中文原文和目录 ID 索引。目录更新后重新生成：

```sh
npm pack genshin-db && tar xzf genshin-db-*.tgz
bun scripts/game-text.ts package/src/min/data.min.json
```

genshin-db 没有的说法（手法名、增益标签、报错等）写在 [game-phrases.ts](../ui/src/lib/locales/game-phrases.ts)，每行依次是中文、英语、韩语、日语。

原轴的七种元素图标单独存放在 `public/lab-*.png`。来源为 `https://gi.yatta.moe/assets/UI/UI_Buff_Element_{Ice,Electric,Wind,Rock,Grass,Water,Fire}.png`，分别对应冰、雷、风、岩、草、水、火。

角色、技能、天赋、武器、圣遗物名称与美术资源版权归属相应权利人，仅供非官方开发与资料整理使用。
