# 实战视觉识别模型（飘字 v2–v4 与 HUD v3）训练说明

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
