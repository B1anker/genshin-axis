# 实战视觉识别模型（飘字 v2–v4、v6–v8 实验与 HUD v3）训练说明

本目录保存用于训练 [seavey/genshin-combat-vision](https://huggingface.co/seavey/genshin-combat-vision)（清单见 `scripts/recording/models.json`，本地缓存在 `.engine/models/`）轻量 ONNX 权重的完整离线脚本。

## OBS 实战标注与 v4 导出

在项目根目录运行以下命令。标注页只在默认的本机地址启用。扫描和服务可分别在两个终端运行，每扫完一段就能刷新列表开始复核。

```bash
# 首次准备 Python 环境
bun run setup:ocr
# 默认查找 ~/Downloads/OBS录像，也可传入一个或多个文件、目录
bun run label:obs
bun run label:obs "/path/to/OBS" --jobs 2 --stride 8 --first 16-04-08
bun run dev
```

扫描需要本地 `.engine/models/floating_dmg_yolo_v3.onnx` 和 `.engine/models/floating_dmg_ocr_v3.onnx`。导出需要已解压的 `.engine/ml/dataset_v3/{ocr,yolo}`。这三项需从现有训练目录准备，`setup:ocr` 不提供 v3 训练集。可用 `TEYVAT_ENGINE_DIR` 指定引擎目录。

### 快速标注 · OCR

1. 在 [实战飘字标注](http://127.0.0.1:4371/label.html) 选择录像。队列将跨帧元素冲突排在前面。若扫描时存在同名实战报告，也会按数值和邻近原片帧标出未匹配的伤害，供优先复核。置信度结合检测、数字识别和数字投票，元素票数单独显示。时间为原片时间，和战斗报告的相对秒数有偏移。
2. 对照黄框和放大图。点下方的其他采样帧可换图，拖动黄框所在画面可重画边界。每条轨迹只保留一个已选切片。改好数字、元素、样式后点「确认并继续」。在数字框中可按 Enter 确认。↑ ↓ 切换候选，未确认的修改不保存。
3. 计时器、反应文字或治疗等选「非伤害」，导出为 X。遮挡到无法辨认或同一击的重复片段选「跳过」。漏检可以拖动时间滑块后点「补标」并框选。已保存的其他框显示为绿色。可在「已处理」里更正或取消标注。
4. 确认一个切片即可用于 OCR。快速标注只影响切片，切换到整帧标注后可以直接查看当前帧。

### 整帧标注 · YOLO

1. 点击「整帧标注 · YOLO」。也可以用 `/label.html?clip=<录像 ID>&frame=<采样帧号>` 直接打开某一帧。左侧列出所有采样帧，可搜原片帧号，也可以只看「待确认 · 有伤害框」。黄框为伤害，蓝框为干扰。未确认帧展示 YOLO 在置信度筛选和去重后返回的所有框，包括 OCR 没读出数字的框。右侧编号与画面对应，百分比是检测置信度。
2. 点框或编号检查放大图。拖框移位，拖四角改大小，用右侧按钮改类别或删除误框。空白处拖动可补伤害框。要在现有框上补画，先点「＋ 伤害」或「＋ 干扰」。干扰包括计时器、反应文字和治疗数字等。可撤销上一步或恢复 YOLO 预测。
3. 核对完整后点「确认整帧并继续」，保存当前所有框并跳到筛选范围内的下一张待确认帧。无需录入数字、元素和样式。没有任何目标的帧可手动确认为纯背景。不确定时直接换帧，未确认的预测和草稿均不导出。
4. 已确认的帧显示上次保存的框，含旧版勾选框确认时的标注。可恢复 YOLO 预测再补标，重新确认后替换上次结果。「取消整帧确认」可将帧移出 YOLO，不影响 OCR 切片。

按录像内容生成 ID。每段的 `tracks.json`、`detections.json`、采样的战斗区域 JPEG 和 `labels.json` 位于 `.engine/ml/obs_v4/<ID>/`。旧版队列再次运行 `bun run label:obs` 会按原采样间隔补齐 YOLO 框，保留原候选编号及人工标注。相同录像再次运行会跳过已完成的扫描，改名也不会覆盖标注。默认每 8 帧采样一次，未采样的瞬间无法直接补标。切换采样间隔重扫时请先另存原有目录。不要同时启动两次扫描。

### 训练数据与 Colab

- 新录像按文件内容固定分到训练集或验证集。在标注区可切换整段用途。尽量让两边都覆盖风、水、冰、强光和叠字，同一场战斗的不同剪辑分到同一侧。另留几场完全未参与过挖掘的录像做最终盲测。
- 点击「导出 v4」→「生成 ZIP」。所有录像中已确认的伤害和干扰加入本机 v3 基础集，未确认和跳过的候选均排除。每次从头生成 `.engine/ml/dataset_v4.zip`，成功才替换上次导出。压缩包不带原片、绝对路径或未确认的实战帧。需要保留多个版本时请先另存。
- `ocr/labels_{train,val}.tsv` 记录切片、数字或 X、元素、样式、拒识标记、录像 ID。`yolo/` 为两类检测数据，0 是伤害，1 是非伤害。`manifest.json` 列出新增标注的来源帧、框和拆分。新切片的上下文边距与线上推理一致。
- 基础集去除了 v3 的 OBS 负例切片，保留原有打桩切片和合成检测图。原有合成图可能含 OBS 背景和干扰。实战验证指标仅用于开发，不能代替独立盲测。
- 将 ZIP 放到 Google Drive 的 `MyDrive/genshin-combat-ml/`。在 Colab 打开 [colab_train_v4.ipynb](colab_train_v4.ipynb)，选择 GPU，依次运行。根据新增训练样本分别开启 OCR 和 YOLO 训练。只标整帧可以单独训练 YOLO，只标切片可以单独训练 OCR。每次运行在 `weights_v4/<UTC 时间>/` 下保存日志、最优权重、ONNX 和清单。OCR 日志单列新增验证正例中数字与元素同时正确的比例。

## v6 飘字检测实验

使用已有的 `dataset_v5.zip` 对比不同的预训练检测器，保持两类标签、960 输入和现有 ONNX 推理接口。先将本地官方权重和训练数据放到下面指定的位置。训练使用独立的 Python 环境，需 PyTorch、Ultralytics、onnx、onnxslim、onnxruntime 和 NumPy。本次实验使用 Ultralytics 8.4.264。仅生成训练清单与对应图片、标签时加 `--prepare-only`，无需安装训练依赖或提供权重。

```sh
# 每次实验使用一个新目录。CUDA 设备可用 --device 0
python scripts/recording/ml/train_v6.py \
  --dataset .engine/ml/v5/dataset_v5.zip \
  --base .engine/ml/v6/yolo11s.pt --device mps \
  --out .engine/ml/v6/run-11s
```

- 同样的命令可换成 `yolo11n.pt` 或 `yolo26s.pt`，并指定不同的输出目录。三个底座都从各自的 COCO 权重开始微调。训练脚本固定保留 OBS 训练帧，抽取 192 张旧合成图，再从同色、同值、异色和大小差异四类重叠场景各抽 45 张。验证集只使用留出的 OBS 整帧。抽样和训练分别使用固定种子。
- `train/weights/best.pt` 通过 ONNX Runtime 有限值、输入与输出形状检查后，导出为实验目录下的 `floating_dmg_yolo_v6.onnx`。YOLO26 保留外部 NMS 分支。免 NMS 分支的输出格式不同，不能直接传给当前读取器。
- 用 `bun run read:combat 录像.mp4 --yolo 检测器.onnx --ocr 主模型.onnx --out 输出目录` 单独试用。若有第二套数字识别权重，可额外加 `--verify-ocr 复核模型.onnx`，对最终数字只有一票的轨迹复读。单帧轨迹若有冲突会被排除，其余冲突仅记录，见[复核参数](../../../docs/recording-combat.md#使用)。脚本不会替换默认权重。
- 比较时保持视频、时间窗、抽帧步长、OCR 和识别阈值一致。先统计真实整帧的漏框、多框，再逐击检查视频中的数值、元素和重复计数。检测 mAP 不包含 OCR、轨迹合并和最终去重。

## v7 飘字检测：按录像交叉验证

v4 到 v6 的检测效果只在 23 张 OBS 帧（75 个伤害框）上比较，差几个框就会改变结论。在 Colab 打开 [colab_train_v7.ipynb](colab_train_v7.ipynb)，用已有的 `dataset_v5.zip` 按录像分 3 折，让全部 395 张实战帧（1,175 个伤害框）各被未见过该录像的模型检测一次，比较 v5 配比与提高实战图占比的效果，再训练并导出 `floating_dmg_yolo_v7.onnx`。

- 按线上阈值分别统计叠字、独立和小字的召回，并把漏框分为置信度不足、误判成非伤害、框不准或粘连、完全无框。
- 结果和权重保存在 `weights_v7/<RUN>/`。`RUN` 不变时，重新运行会跳过已完成的部分。
- 这里只评估检测框，不包含数字识别、轨迹合并和去重。替换默认权重前仍需逐击回测。

首轮结果（`run1`，3 折、10 轮，线上阈值）：

| 检测器 | 找到 / 1,175 | 召回 | 精确 | 多框 | 叠字漏框 / 330 |
|---|---|---|---|---|---|
| v2（起点） | 1,086 | 92.4% | 76.9% | 327 | 57 |
| `v5_mix` | 1,133 | 96.4% | 96.8% | 38 | 29 |
| `real_heavy`（v7 采用） | 1,139 | 96.9% | 97.4% | 30 | 23 |

- 两种配比的差距不显著（只有一方找到的框为 7 比 13，符号检验 p=0.26）。
- 在原来的 23 张验证帧上，v4、v5、v7 分别找到 75 个伤害框中的 60、63、65 个，置信区间大幅重叠。
- 单帧召回已接近 97%，而 PR 76 的逐击召回约 75%。两者样本不同，不能直接相减，但下一步应先查轨迹合并、去重和叠字读数，再考虑继续训练检测器。

## v8 飘字数字识别：叠字读数

逐帧核对一段实战录像后，剩余的错误读数主要来自两个数字重叠。原来的 193 张实战验证切片只有 12 张叠字，v4、v5 在其中 164 个伤害数字上都读对 160 个，看不出这类差距。在 Colab 打开 [colab_train_v8.ipynb](colab_train_v8.ipynb)，用已有的 `dataset_v5.zip` 训练：

- 从独立的真实切片拆出 0–9 的字形，随机组成新数字，以相同或不同的元素颜色叠在目标上方或下方。标签始终是切片居中的数字。边上一位被切掉大半的切片标为 `X` 拒识。
- 按录像分 3 折，让全部 43 段实战录像各由未见过它的模型读取，比较不加叠字的 `baseline` 与加入叠字的 `overlap`，分别统计叠字、独立、训练中没出现过的数字和非伤害拒识。
- 旧的 `mix5_` 合成切片没有逐张记录来源录像，不参与训练。最终模型还会留出录像 `fa6d30d63f52e9c0632c`，供难例测试使用。
- 可选的 `reader_challenge_v8.zip` 含该录像的 68 张人工核对切片：39 张可读、20 张残缺、9 张非伤害。v4、v5 单张都只读对 39 张中的 25 张，20 张残缺切片全部被当成完整数字。
- 结果和权重保存在 `weights_v8/<RUN>/`。`RUN` 不变时，重新运行会跳过已完成的部分。输入输出与 v4 相同，两种方案分别导出 `floating_dmg_ocr_v8_baseline.onnx` 和 `floating_dmg_ocr_v8_overlap.onnx`，用 `--ocr` 逐击回测后再决定是否替换默认权重。

首轮结果（`run1`，3 折、5,000 步，每张切片都由没见过该录像的模型读取）：

| 方案 | 伤害数字 / 1,224 | 叠字 / 191 | 独立 / 1,033 | 非伤害拒识 / 264 |
|---|---|---|---|---|
| `baseline` | 1,201（98.1%） | 180 | 1,021 | 260 |
| `overlap` | 1,200（98.0%） | 180 | 1,020 | 258 |

- 两种方案打平（只有一方读对的为 14 比 13，符号检验 p=1.0）。已标注的叠字有 94% 能读对，这组数据分不出加入叠字是否有用。
- 最终模型都没有见过难例所在的录像。难例上 `overlap` 与 v4 有 10 张结果不同，其中 9 张 `overlap` 读对（符号检验 p=0.02）；与 `baseline` 有 9 张不同，其中 7 张 `overlap` 读对（p=0.18）：

| 数字模型 | 原来的验证数字 / 164 | 可读难例 / 39 | 残缺拒识 / 20 | 非伤害拒识 / 9 |
|---|---|---|---|---|
| v4 | 160 | 25 | 0 | 1 |
| v5 | 160 | 25 | 0 | 2 |
| `baseline` | 159 | 28 | 0 | 2 |
| `overlap` | 159 | 33 | 2 | 3 |

- 难例取自 v4、v7 检测结果不一致的时刻，读数都来自 v4 数字模型，因此会偏多地收入 v4 的错误，且只来自一段录像。残缺数字和「Lv.110」标签仍基本被当成伤害。
- 在 `2026-12-27 16-04-08` 整段录像上，v7 检测器和去重不变，只把数字模型从 v4 换成 `overlap`，结果从 277 条变为 261 条，其中 246 条相同。只在一方出现的条目已对照截图：v4 的 31 条中 1 条是真实命中（15314），其余为混读、残缺、场景或重复；`overlap` 的 15 条中 8 条是真实命中，6 条误读或残缺，1 条重复。相同的 246 条没有逐条核对。
- PR 76 的 16 段、179 击回测。这些片段所在的录像都没有参与 v4、v7、v8 的训练。检测框和读数重新提取，「改前」是按帧号合并的旧追踪，「改后」按时间合并，30 帧录像逐帧读取：

| 检测器 | 数字模型 | 改前读对 / 错读或多报 | 改后读对 / 错读或多报 | 改后 F1 | 改前改后符号检验 |
|---|---|---|---|---|---|
| v4 | v4 | 126 / 30 | 134 / 39 | 76.1% | p=0.08 |
| v4 | `baseline` | 131 / 24 | 136 / 38 | 77.1% | p=0.27 |
| v4 | `overlap` | 132 / 26 | 142 / 32 | 80.5% | p=0.02 |
| v7 | v4 | 122 / 31 | 142 / 38 | 79.1% | p<0.001 |
| v7 | `baseline` | 134 / 28 | 145 / 33 | 81.2% | p=0.01 |
| v7 | `overlap` | 130 / 25 | 150 / 30 | 83.6% | p<0.001 |

- PR 76 的最好组合（v4 检测、v5 读数、v4 复核加 v6 时序）为 134 击、27 错，当时使用的是旧版追踪代码。
- 提升几乎都来自 30 帧的 B 站录像（161 击，v7 搭配 `overlap` 从 118 升到 137）。旧代码的间隔上限按 60 帧录像写死，又隔帧抽样，30 帧录像上连续命中容易并成一击。60 帧录像只有 18 击，各组合读对的变化都在 1 击以内。
- 读对的变多，错读或多报也变多：v4 检测器多 6 到 14 条，v7 多 5 到 7 条。
- 新追踪的规则只在另外 13 段画面上调整，共 149 击，由看截图标注，标注前没有看模型输出，其中一击在与读数不一致时重看截图后改正。它们与这 16 段取自同样的录像，但时间不重叠。规则提交后，16 段只计算了一次。这 16 段更早时用来修正过同值飘字的去重规则，因此仍不能当作全新录像上的表现。
- 在 `2026-12-28 19-16-40` 整段 60 帧录像上，v7 搭配 `overlap` 从 264 条变为 255 条。对照了其中 4 处截图，多数被删条目是镜头转动时旧数字的残影，但有一击真实的 1206（第 3396 帧）从读对变成误读为 8206。其余差异没有逐条核对。燃烧伤害中相隔不到 0.15 秒的同值重复从 30 条降到 21 条，仍有残留。
- 用新追踪在两段全新录像上对照原默认权重。录像是 30 帧的 B 站深渊视频（恰斯卡 1280×640、雷九万班 1280×720），文件名不在已有的训练和回测清单里，各取 5 段、每段 2.5 秒，只按时间选取。标注时没有运行过模型，标出 105 击能确认的命中，看不清的不计分。标注和参数在算分后没有改动：

| 检测器 | 数字模型 | 读对 | 错读或多报 | 其中倒计时 |
|---|---|---|---|---|
| v2 | v2（原默认） | 64 | 37 | 15 |
| v2 | `overlap` | 67 | 37 | 22 |
| v7 | v2 | 72 | 24 | 0 |
| v7 | `overlap`（现默认） | 75 | 17 | 0 |

- 与原默认相比，现默认多读对 12 击、少读对 1 击（31879 误读为 81879），符号检验 p=0.003。两组都漏掉的有 29 击，多为叠在一起的大数字，或有一部分超出识别区域。
- 对照用的 v2 检测器由 `.pt` 重新导出，换成应用原先下载的 ONNX 复测，计数完全相同。两段都是 30 帧录像，60 帧还没有用全新素材测过。

## v6 大型数字识别与跨帧模型

这两套权重都可单独替换。数字模型沿用 48×224 的 BGR 切片、CTC 字符表、元素和字形输出，给原有卷积与双向 GRU 加了四层列注意力。跨帧模型用另一个双向 GRU 对逐帧观测打分，分别估计当前数字与元素是否可信、此处是否开始了另一击。

### 训练与验证

训练环境需要 Python 3.12、PyTorch、NumPy、OpenCV、ONNX 和 ONNX Runtime。回放和构建录像窗口使用 `bun run setup:ocr` 创建的环境。以下命令从解压后的训练包开始，其中 `ocr/` 含 `labels_train_mix.tsv`、`labels_val.tsv` 及引用的图片，`windows/` 含逐录像的时序数据，`reviewed.json` 是可选的连击复核记录。重新训练时使用新的输出目录。用与训练包对应的 v4 数字模型作为起点。

```sh
data=.engine/ml/v6/sequence
out=.engine/ml/v6/retrain
python scripts/recording/ml/train_digit_transformer.py \
  --data "$data/ocr" --base "$data/floating_dmg_ocr_v4.pt" --out "$out/reader"
python scripts/recording/ml/train_temporal.py \
  --data "$data/windows" --review "$data/reviewed.json" --out "$out/temporal"
```

数字训练默认跑 16 轮，按验证分数保留最佳权重。时序训练默认跑 22 轮，传入 `--review` 时再用复核连击和原数据混合微调 5 轮。省略该选项可训练基础版。两个脚本各导出一套 ONNX 并核对 PyTorch 输出。模型对照应复用相同的检测器、片段、抽帧间隔、阈值与复核设置。

### 从 OBS 录像重新提取时序数据

训练包中的窗口已包含提取时所用数字模型和检测器的散列值。更换数字识别权重后，可从原片重新提取与之对应的窗口。下面的 `--hud` 指向已有的完整 OBS 录像识别结果目录，其中每个 `vision.json` 需要保留原视频文件名和 `hud_nn`。请使用同一批视频的结果，每段录像一份。缺失时先运行 `bun run read:combat`。如果只从 v5 开始训练，先把 v5 数据包的 `ocr/` 解压到数据目录，再训练数字模型。

```sh
.engine/ocr/bin/python scripts/recording/ml/build_temporal.py \
  --archive .engine/ml/v5/dataset_v5.zip --videos "$HOME/Downloads/OBS录像" \
  --hud .engine/ml/first_review/reactions .engine/ml/first_review/dendro --out "$out/windows" \
  --yolo .engine/ml/v6/candidate/floating_dmg_yolo_v4.onnx \
  --ocr "$out/reader/floating_dmg_ocr_v6.onnx"
```

- 按原片内容标识继承训练与验证划分，在每个已确认伤害框前后各取 12 帧，每隔两帧重新检测。只按同帧位置匹配标注。单帧轨迹、位置不明或标签冲突的记录列在 `excluded.json`。其他未标注飘字不作为负样本。
- 角色信息来自 HUD 的队伍姓名、当前槽位、最近 E/Q 和 OBS 按键。名字缺失时保留可用特征。训练会随机移除这部分信息，也使用从真实轨迹拼接的重复命中样本。角色和技能提示不会自动生成伤害。
- `reviewed.json` 以训练录像 ID 为键，每组按时间排列各击的人工确认数字、元素及其原始观测。每条观测依次为原帧号、原片秒数、战斗区域内的框、OCR 数字、元素、字形、识别分数、检测分数。只纳入可确认的段落。若数字可读但次数不确定，为该组中的相应记录加上 `count_unknown: true`，训练时整组只监督读数，忽略分段损失。更换识别模型后重新核对复核数据。
- `results.json` 中的单轨准确率只评估已匹配的轨迹，无法衡量漏框和重复计数。另用留出的完整片段对照 `floating-hits.tsv`，对同值连击做一对一匹配。模型试用方式见[实战识别参数](../../../docs/recording-combat.md#使用)。

## 一、飘字检测与数字识别模型（v2）

- `mine_v2.py`：从带左侧「近期出伤顺序」战报的 16:9 实机打桩录像中，零手标自动配对挖掘画面中心真实飘字切片（覆盖全 8 元素、7 位数大数字及月/星反应斜体特效），并同步收集真实干扰负样本（中文反应词与绿色 `+治疗` 数字）和无数字战斗背景帧。
- `build_dataset_v2.py`：用真实抠图贴纸做 Copy-Paste 合成，生成 100% 完整标注的 2 类 YOLO 数据集（`0: damage`、`1: non_damage`），同时导出带 `X` 拒识类的真实切片 OCR 数据集。
- `colab_train_v2.ipynb`：可在 Google Colab（T4 / L4 GPU）一键复现训练并导出 `floating_dmg_yolo_v2.onnx`（YOLO11n）与 `floating_dmg_ocr_v2.onnx`（`48×224` CRNN，8px 左侧安全留白，字符表 `0123456789X`）。
- `eval_floating_v2.py`：遮掉左侧战报后，拿实机真值表（如 `examples/validation/field/dec24/*.tsv`）做盲测评估。

### 飘字模型复现流程

```bash
# 1. 从本地打桩录像挖掘真实正负样本与背景帧
.engine/ocr/bin/python scripts/recording/ml/mine_v2.py \
  --videos /path/to/videos/*.mp4 \
  --out .engine/ml/mined_v2

# 2. 生成 YOLO v2 + CRNN OCR v2 训练集并打包
.engine/ocr/bin/python scripts/recording/ml/build_dataset_v2.py \
  --mined .engine/ml/mined_v2 \
  --out .engine/ml/dataset_v2
(cd .engine/ml/dataset_v2 && zip -qr ../dataset_v2.zip yolo ocr)

# 3. 上传 dataset_v2.zip 到 Google Drive 并运行 colab_train_v2.ipynb，
#    将导出的两个 .onnx 放入 .engine/models/ 本地验证，确认后上传 Hugging Face 并更新 scripts/recording/models.json

# 4. 本地盲测回归
.engine/ocr/bin/python scripts/recording/ml/eval_floating_v2.py \
  --video /path/to/geo.mp4 \
  --truth examples/validation/field/dec24/geo.tsv \
  --cutoff-frame 2172
```

## 二、时空神经 HUD 模型（v3）

- `build_hud_v3_dataset.py`：用 `scripts/recording/obs_keys.py` 对带左下角 9 键 OBS 按键悬浮窗的实战录像做「物理按键 × HUD × 紧致冷却数字 OCR」交叉验证，导出无键显泄漏的 256×256 HUD 拼图（仅含 E / Q / 4 名队友栏）与逐帧连续冷却回归标签 `manifest_v3.json.gz`。
- `colab_train_hud_v3.ipynb`：GPU 向量化增强（720p YUV420p 压缩、彩色特效光斑与环形遮挡），两阶段训练并导出 `hud_encoder_v3.onnx`（Stage 1 帧编码 + 连续冷却回归）与 `hud_temporal_v3.onnx`（Stage 2 98 维角色无关时序网络）。
- `train_hud_stage2_v3_1.py`：将 OBS 物理按下帧对齐至 HUD 视觉起变帧后微调 Stage 2，严格在验证集校准阈值并导出发布的 `hud_temporal_v3_1a.onnx` 与 `hud_v3_1a_meta.json`。
- `benchmark_hud.py`：在 2K 验证集、OBS 金标验证集、零样本未见角色测试集及 720p 压缩退化下，与规则版 `ocr.py + hud.ts` 做同口径对比评测。

### HUD v3 复现流程

```bash
# 1. 从带 OBS 9 键悬浮窗的录像构建 HUD v3 数据集（可按需传入 --old-manifest 合并 2K 审计集）
.engine/ocr/bin/python scripts/recording/ml/build_hud_v3_dataset.py \
  --obs-dir /path/to/obs_videos \
  --out .engine/ml/dataset_hud_v3

# 2. 打包 frames/ 与 manifest_v3.json.gz 上传至 Google Drive，
#    在 Colab 运行 colab_train_hud_v3.ipynb 与 train_hud_stage2_v3_1.py，
#    将导出的 hud_encoder_v3.onnx、hud_temporal_v3_1a.onnx、hud_v3_1a_meta.json
#    放入 .engine/models/ 验证，确认后上传 Hugging Face 并更新 scripts/recording/models.json

# 3. 本地对比评测
.engine/ocr/bin/python scripts/recording/ml/benchmark_hud.py \
  --manifest .engine/ml/dataset_hud_v3/manifest_v3.json
```
