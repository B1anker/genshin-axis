# 实战视觉识别模型（飘字 v2 & HUD v3）训练说明

本目录保存用于训练 [seavey/genshin-combat-vision](https://huggingface.co/seavey/genshin-combat-vision)（清单见 `scripts/recording/models.json`，本地缓存在 `.engine/models/`）轻量 ONNX 权重的完整离线脚本。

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
