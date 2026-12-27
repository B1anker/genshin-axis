# 从无战报实战录像提取飘字、施放并核对 Rust 引擎

`bun run read:combat` 面向**没有千星奇域左侧战报**的普通 16:9 键鼠实战/深渊/Boss 录像。它在单次解码中同时读取右侧队伍栏与右下角技能图标（复用 `hud.ts`），并用内置的两个轻量 ONNX 小模型（`scripts/recording/models/`）提取画面中的伤害飘字，再通过 Rust 引擎回放与 `fit.ts` 反推普攻、重击和每击来源，输出逐击偏差报告。

## 依赖安装

复用 `bun run read:log` 的同一套 Python 环境（不需要本地安装 PyTorch）：

```sh
python3 -m venv .engine/ocr
.engine/ocr/bin/pip install -r scripts/recording/requirements.txt
```

运行前确认 Rust 引擎已编译（`bun run build:rust`）。

## 使用

```sh
bun run read:combat 实战录像.mp4 --team ~/Downloads/my.txt --enemy-level 110 --stride 2
```

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `--team 文件` | 无 | 队伍配装（计算器导出的 `axis-team.txt`、预设 JSON，或含多角色面板的导入文本）。省略时仅导出 `floating-hits.tsv`、`field.tsv`、`casts.tsv` |
| `--enemy-level` | `110` | 敌人等级（对面板文本/GOOD JSON 导入生效） |
| `--stride` | `2` | 飘字检测抽帧步长：`1` 为逐帧最准，`2` 约 2 倍速（HUD 固定按约 30 fps 读取） |
| `--conf` | `0.35` | YOLO 检测阈值 |
| `--min-conf` | `0.42` | 进入 Rust 回放核验的轨迹综合置信度下限 |
| `--start-sec` / `--end-sec` | 全片 | 截取长录像的战斗时间段（秒） |
| `--yolo` / `--ocr` | `scripts/recording/models/*.onnx` | 覆盖自定义 ONNX 权重路径 |
| `--out 目录` | `.engine/recordings/<录像名>-combat/` | 指定输出目录 |
| `--name 昵称=角色标识` | 无 | 为旅行者等自定义昵称指定角色 ID |

已提取过一次录像后，可直接传入生成的 `vision.json` 跳过视频识别、秒级重跑 Rust 核验：

```sh
bun run read:combat .engine/recordings/实战录像-combat/vision.json --team ~/Downloads/my.txt
```

## 输出文件

- `vision.json`：单遍提取的 HUD 特征帧与飘字轨迹（可复用重跑）
- `floating-hits.tsv`：纯画面追踪去重后的飘字列表（帧号、相对时间、数值、HSV 元素估计、置信度）
- `field.tsv`、`casts.tsv`、`attacks.tsv`、`skills.tsv`：与 `bun run read:log` 同构的站场、施放、反推普攻与逐击归属表
- `reconstructed.txt`：可直接交给 `axis-rust` 复跑的回放脚本
- `report.md`：汇总各角色「实测 / Rust 引擎中位比值」、偏差 ≥ 5% 的已配对命中及高置信度未匹配飘字（附精确录像帧号，便于快速定位引擎机制或倍率差异）

## 内置模型与实测表现

两个权重由 10 段 2K 实机录像（覆盖火/水/冰/雷/草/岩/风/物理全 8 元素、7 位数大数字、月结晶/月绽放/月感电/星超导/星扩散斜体特效，以及 2,000+ 真实中文反应词与 `+治疗` 负样本）零手标挖掘并合成训练得到，训练脚本见 [scripts/recording/ml/README.md](../scripts/recording/ml/README.md)：

- `floating_dmg_yolo_v2.onnx`（10.4 MB）：YOLO11n 2 类检测（`damage` vs `non_damage`），验证集 `damage` mAP50 `98.9%`、`non_damage` mAP50 `98.6%`。
- `floating_dmg_ocr_v2.onnx`（5.2 MB）：`48×224` 轻量 CRNN（`0–9` + `X` 拒识符，8px 左侧留白），验证集单帧整串完全匹配 `96.44%`（1,274/1,321），干扰拒识 `96.74%`。

在 `dec24` 三段录像完全遮蔽左侧战报（且后 20% 严格未参与训练）的盲测结果（`stride=1`）：

| 录像（队伍） | 全片精确率 / 召回率 | 未见后 20% 精确率 / 召回率 | 无战报回放中位比值示例 |
| :--- | :---: | :---: | :--- |
| 月结晶（`geo`） | `81.6%` / `71.3%` | `86.8%` / `78.7%` | 哥伦比娅 `99.99%`、莉奈娅 `100.03%`、兹白 `99.97%` |
| 丝柯克（`frost`） | `74.0%` / `62.2%` | `70.3%` / `62.5%` | 沃雅妮莎 `99.97%` |
| 月绽放（`bloom`） | `63.1%` / `64.8%` | `60.4%` / `65.1%` | *(注：画面含草原核自伤飘字)* |

## 限制

- 仅支持 16:9 键鼠四人界面；多目标或极端白屏爆发帧严重叠字时会有漏检，因此不可替代带战报的 `read:log` 做 100% 全量总伤封账，更适合快速抽查普通实战视频中的技能倍率、增益区间与时序偏差。
- 飘字本身不带角色名：先经 Rust 基础回放（切人 + E/Q）按时间与伤害归属后台/技能命中，再结合队伍元素约束把剩余命中交给当前站场人供 `fit.ts` 反推普攻，最后执行二次跨角色补齐。
- 草原核自伤等“对角色而非对敌人”的飘字也会被检测出来，通常出现在 `report.md` 的未匹配列表中。
