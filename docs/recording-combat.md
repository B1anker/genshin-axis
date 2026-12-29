# 从无战报实战录像提取飘字、施放并核对 Rust 引擎

`bun run read:combat` 面向**没有千星奇域左侧战报**的普通 16:9 键鼠实战/深渊/Boss 录像。它使用托管在 Hugging Face（[seavey/genshin-combat-vision](https://huggingface.co/seavey/genshin-combat-vision)）的轻量 ONNX 模型（按需自动下载到 `.engine/models/` 并校验 SHA-256）提取右侧队伍切人、E/Q 施放（支持 OBS 9 键悬浮窗融合、HUD v3 时空神经模型或旧版规则回退）以及画面中心的伤害飘字，再桥接到 Rust 引擎回放与 `fit.ts` 反推普攻、重击和每击来源，输出逐击偏差报告。

## 依赖与模型安装

复用 `bun run read:log` 的同一套 Python 环境（不需要本地安装 PyTorch，需 Python 3.9–3.13，推荐 3.12）：

```sh
bun run setup:ocr
```

脚本会优先通过 `uv` 自动拉取独立的 Python 3.12 并安装到 `.engine/ocr`（即使系统默认 Python 是 3.14+/3.15 或未装 Python 也可直接完成）；未装 `uv` 时会自动探测本机兼容的 Python 3.9–3.13 并用 `venv` + `pip` 安装，同时从 Hugging Face 拉取 5 个视觉权重（共 21.2 MB）到 `.engine/models/` 并逐一校验 SHA-256。

- 国内网络下载慢时可设置镜像：`HF_ENDPOINT=https://hf-mirror.com bun run setup:ocr`
- 仅运行 `bun run read:combat` 时若本地缺少权重也会自动补齐下载；可用 `GENSHIN_AXIS_MODELS_DIR` 自定义模型缓存目录，或用 `bun run setup:ocr --check` 一并校验 Python 依赖与本地模型完整性。

运行前确认 Rust 引擎已编译（`bun run build:rust`）。

## 使用

```sh
bun run read:combat 实战录像.mp4 --team ~/Downloads/my.txt --enemy-level 110
```

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `--team 文件` | 无 | 队伍配装（计算器导出的 `axis-team.txt`、预设 JSON，或含多角色面板的导入文本）。省略时仅导出 `floating-hits.tsv`、`field.tsv`、`casts.tsv`（以及 OBS 模式下的 `obs_keys.tsv`） |
| `--hud-mode` | `auto` | HUD 识别模式：`auto`（检测到左下角 OBS 9 键悬浮窗时自动走 `obs`，否则走 `nn` HUD v3）、`obs`、`nn` 或 `rules`（旧版 `ocr.py` + `hud.ts` 规则） |
| `--enemy-level` | `110` | 敌人等级（对面板文本/GOOD JSON 导入生效） |
| `--stride` | 按帧率 | 飘字检测抽帧步长。默认每秒约取 30 帧，即 60 帧录像隔帧读取，30 帧录像逐帧读取。`1` 为逐帧（HUD 固定按约 30 fps 读取；`obs` 模式按原生帧率读按键） |
| `--conf` | `0.35` | YOLO 检测阈值 |
| `--min-conf` | `0.42` | 进入 Rust 回放核验的轨迹综合置信度下限 |
| `--start-sec` / `--end-sec` | 全片 | 截取长录像的战斗时间段（秒） |
| `--yolo` / `--ocr` | `.engine/models/*.onnx`（自动从 HF 下载） | 覆盖自定义飘字 ONNX 权重路径 |
| `--temporal` | 关闭 | 使用飘字时序模型的 ONNX 文件。仅适用于原始录像，可与 `--ocr` 和 `--verify-ocr` 组合。根据轨迹中已出现的数字和元素、尺寸变化、位置以及可用的队伍和技能线索选读、拆分和过滤。模型标记的新一击会保留到去重阶段。与读取站场及技能的 `--hud-temporal` 独立。 |
| `--verify-ocr` | 关闭 | 指定第二套 OCR 的 ONNX 文件，用原录像复核只有一帧支持最终数字的轨迹。若复核拒读或数字不一致，只丢弃整条轨迹仅一帧的飘字，较长轨迹保留主模型读数。所有冲突记录到 `vision.json` 的 `ocr_conflicts`，含原片帧号、时间、位置、两次读数与是否排除。`meta` 中的 `single_vote_checks` 和 `singletons_rejected` 分别为复核数和排除数。需要额外解码到最后一个待复核帧，仍可能误删短暂伤害。 |
| `--hud-encoder` / `--hud-temporal` | `.engine/models/hud_*_v3*.onnx`（自动从 HF 下载） | 覆盖自定义 HUD ONNX 权重路径 |
| `--out 目录` | `.engine/recordings/<录像名>-combat/` | 指定输出目录 |
| `--name 昵称=角色标识` | 无 | 为旅行者等自定义昵称指定角色 ID |

使用 `--temporal` 后，`vision.json` 的 `meta` 会记录时序模型拆分次数 `temporal_splits`、改读次数 `temporal_changes` 和重叠过滤数 `temporal_filtered`。可在 `temporal_conflicts` 检查被过滤的轨迹及相邻轨迹编号。模型只从可见候选中选择，不按预期技能段数填补没有图像证据的伤害。

已提取过一次录像后，可用原来的 `vision.json` 和配装重新核验，跳过视频识别。下面的命令会把新报告写入单独的目录，保留原报告。

```sh
bun run read:combat .engine/recordings/实战录像-combat/vision.json --team ~/Downloads/my.txt --out .engine/recordings/实战录像-复核-combat
```

旧版 `vision.json` 只保存汇总后的飘字轨迹。复用它可以重新过滤、去重和核验已有轨迹。要重新拆分同一位置先后出现的伤害，或用多帧投票纠正重叠数字，请用原视频重新提取。拆分时会检查连续多帧的读数和飘字大小变化，去重时还会比较位置、时间和各数字获得的票数。若多笔伤害始终互相遮挡，仍可能漏读或重复计数。

## HUD 识别模式与 OBS 按键悬浮窗

- **`obs` 模式（本地自录推荐）**：若录屏时在左下角放置 9 键输入悬浮窗（`1 / 2 / 3 / 4 / Q / E / SPACE / LMB / RMB`，空闲暗灰、按下亮青），`scripts/recording/obs_keys.py` 会按原生 60fps 读取物理按键，并结合 HUD v3 与紧致中心区域 `[24:58, 16:64]` 冷却数字 OCR 过滤冷却期误按、保留多充能战技与长按 E 时长（`hold=true`），同时输出完整 `obs_keys.tsv`。
- **`nn` 模式（外部/B 站压缩视频推荐）**：无键显时直接运行 HUD v3 ONNX 双阶段模型（`hud_encoder_v3.onnx` + `hud_temporal_v3_1a.onnx`，共 5.6 MB），仅对约 8 帧抽样调用 RapidOCR 读队友名字，在 720p H.264 压缩视频下速度约为旧版逐帧 OCR 规则的 3.3 倍，且显著降低压缩模糊导致的漏检。
- **`rules` 模式**：回退到原 `ocr.py` + `hud.ts` 逐帧像素与冷却 OCR 规则，适合与旧版结果对照排查。

## 输出文件

- `vision.json`：提取的 HUD 结果（`hud_nn` 或 `hud`）与飘字轨迹（可复用重跑）
- `floating-hits.tsv`：纯画面追踪去重后的飘字列表（帧号、相对时间、数值、HSV 元素估计、置信度）
- `obs_keys.tsv`：仅 `obs` 模式输出，记录战斗窗口内 60fps 普攻/重击/冲刺/跳跃按键与按住毫秒数
- `field.tsv`、`casts.tsv`、`attacks.tsv`、`skills.tsv`：与 `bun run read:log` 同构的站场、施放、反推普攻与逐击归属表
- `reconstructed.txt`：可直接交给 `axis-rust` 复跑的回放脚本
- `report.md`：汇总各角色「实测 / Rust 引擎中位比值」、偏差 ≥ 5% 的已配对命中及高置信度未匹配飘字（附精确录像帧号，便于快速定位引擎机制或倍率差异）
- `combat.json`：结构化实战核验报告数据，供本机可视化页面读取

分析完成后，可在[实战核验报告](http://127.0.0.1:4371/combat.html)页面可视化浏览全部结果（也兼容旧版仅含 TSV 与 `report.md` 的输出目录）：包含全队核验概览、各角色实测/Rust 中位比值与偏移条、多轨交互时间轴（站场切换 / E·Q 施放 / 伤害散点 / 比值基线 / 分段 DPS）、误差分布直方图、逐击筛选表以及本地录像跳帧联动。

### 核对万叶 E 后的伤害

每次 E 单独判断，包括祭礼剑重置后的第二次。程序在切人或下一次施放前查找落地飘字，有 OBS 按键记录时还会核对万叶在空中是否按过攻击。判断为下落时，回放脚本会在该次 E 后接 `high_plunge`。万叶一行分别列出下落风伤（`High Plunge`）和染色附加伤（`Soumon Swordsmanship (A1)`）。扩散在「剧变反应」一行，和同色后台伤害按最终回放的时间和数值分别配对。

时间轴取飘字首次识别时间。同值数字缩小后再次放大弹出时，程序会保留新的一击。一出现就已缩小的同值数字，若紧跟着前一击，或在前一击缩小后与其短暂重叠，会并入前一击，避免镜头转动或轨迹交接时重复计数。残影只错读一位数字时也会并入。这些间隔都按时间计算，帧率记录在 `vision.json` 的 `meta.fps`；旧文件没有这一项，会按 60 帧处理，30 帧录像需要从原视频重新识别。默认时间轴包含已配对但数值偏离的命中，点「显示未匹配飘字」还可以查看回放没能解释的数字。

## 模型权重与实测表现

模型权重统一托管在 [seavey/genshin-combat-vision](https://huggingface.co/seavey/genshin-combat-vision)，版本与 SHA-256 锁定在 [scripts/recording/models.json](../scripts/recording/models.json)；训练与评测脚本见 [scripts/recording/ml/README.md](../scripts/recording/ml/README.md)。

### 1. 飘字检测与数字识别（v2，15.6 MB）

由 10 段 2K 实机录像（覆盖火/水/冰/雷/草/岩/风/物理全 8 元素、7 位数大数字、月结晶/月绽放/月感电/星超导/星扩散斜体特效，以及 2,000+ 真实中文反应词与 `+治疗` 负样本）零手标挖掘并合成训练：

- `floating_dmg_yolo_v2.onnx`（10.4 MB）：YOLO11n 2 类检测（`damage` vs `non_damage`），验证集 `damage` mAP50 `98.9%`、`non_damage` mAP50 `98.6%`。
- `floating_dmg_ocr_v2.onnx`（5.2 MB）：`48×224` 轻量 CRNN（`0–9` + `X` 拒识符，8px 左侧留白），验证集单帧整串完全匹配 `96.44%`（1,274/1,321），干扰拒识 `96.74%`。

在 `dec24` 三段录像完全遮蔽左侧战报（且后 20% 严格未参与训练）的盲测结果（`stride=1`）：

| 录像（队伍） | 全片精确率 / 召回率 | 未见后 20% 精确率 / 召回率 | 无战报回放中位比值示例 |
| :--- | :---: | :---: | :--- |
| 月结晶（`geo`） | `81.6%` / `71.3%` | `86.8%` / `78.7%` | 哥伦比娅 `99.99%`、莉奈娅 `100.03%`、兹白 `99.97%` |
| 丝柯克（`frost`） | `74.0%` / `62.2%` | `70.3%` / `62.5%` | 沃雅妮莎 `99.97%` |
| 月绽放（`bloom`） | `63.1%` / `64.8%` | `60.4%` / `65.1%` | *(注：画面含草原核自伤飘字)* |

### 2. 时空神经 HUD（v3，5.6 MB）

由 39 段 OBS 物理按键金标录像（裁剪排除左下角键显，零泄漏）与 8 段 2K 审计录像联合训练（`77,911` 训练帧、`674` E、`244` Q、`52,547` 连续冷却回归帧），严格保留 2 段完全未见角色 2K 录像（那维莱特、桑多涅）作为零样本测试集：

- `hud_encoder_v3.onnx`（4.1 MB）：帧级 CNN 编码器，输出 E/Q/4 槽位视觉嵌入、干净 5 类状态、冷却属性与连续归一化 E 冷却值。
- `hud_temporal_v3_1a.onnx`（1.5 MB）+ `hud_v3_1a_meta.json`：98 维角色无关时序网络（含同槽位冷却跳变差分），输出平滑站场槽位（跨大招动画）与视觉对齐的 E/Q 施放峰值。

| 评测集 | HUD v3 (`nn`) E F1 | HUD v3 (`nn`) Q F1 | 对比旧版规则 (`rules`) |
| :--- | :---: | :---: | :--- |
| 实机 `ffmpeg` H.264 720p CRF30（未见那维莱特） | **`82.8%`**（`3.29s`，18ms 误差） | **`100.0%`** | 规则 E F1 `66.7%`（`10.84s`，慢 3.3×） |
| 零样本未见角色测试集（2K / 模拟 720p） | `85.3%` / `83.6%` | **`100.0%`** / **`100.0%`** | 2K 规则 `97.1%`（720p 下显著退化） |
| OBS 金标验证集（含四星无动画 Q、多充能 E） | — | **`95.9%`**（`35/36`） | `obs` 物理按键融合模式可消除特效误检并区分长按 E |

端到端回放实测示例：
- `ffmpeg` 720p 压缩那维莱特队（纯 `nn` 无键显模式）：那维莱特 `99.98%`（64 击）、希诺宁 `99.98%`（12 击）。
- 幽境危战 1080p 玛薇卡/万叶/希诺宁/班尼特（`obs` 模式，对齐 Lv.100 玛薇卡与祭礼剑万叶后）：玛薇卡火环/大招 `99.99%`、重击 A4 衰减档差 `100.01%`、万叶扩散 `99.92%`、希诺宁/班尼特 `99.4% ~ 100.0%`。

## 限制

- 仅支持 16:9 键鼠四人界面；多目标或极端白屏爆发帧严重叠字时会有漏检，因此不可替代带战报的 `read:log` 做 100% 全量总伤封账，更适合快速抽查普通实战视频中的技能倍率、增益区间与时序偏差。
- 无键显 `nn` 模式下，弓系角色开镜蓄力导致 E 图标短暂隐藏/复现时可能触发个别 E 误报；自录实战推荐使用 `obs` 按键悬浮窗模式。
- 飘字本身不带角色名：先经 Rust 基础回放（切人 + E/Q）按时间与伤害归属后台/技能命中，再结合队伍元素约束把剩余命中交给当前站场人供 `fit.ts` 反推普攻，最后执行二次跨角色补齐。
- 草原核自伤等“对角色而非对敌人”的飘字也会被检测出来，通常出现在 `report.md` 的未匹配列表中。
