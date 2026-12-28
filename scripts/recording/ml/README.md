# 飘字检测与数字识别模型（v2）训练说明

本目录保存用于训练 `scripts/recording/models/` 中两个轻量 ONNX 权重的完整离线脚本：

- `mine_v2.py`：从带左侧「近期出伤顺序」战报的 16:9 实机打桩录像中，零手标自动配对挖掘画面中心真实飘字切片（覆盖全 8 元素、7 位数大数字及月/星反应斜体特效），并同步收集真实干扰负样本（中文反应词与绿色 `+治疗` 数字）和无数字战斗背景帧。
- `build_dataset_v2.py`：用真实抠图贴纸做 Copy-Paste 合成，生成 100% 完整标注的 2 类 YOLO 数据集（`0: damage`、`1: non_damage`），同时导出带 `X` 拒识类的真实切片 OCR 数据集。
- `colab_train_v2.ipynb`：可在 Google Colab（T4 / L4 GPU）一键复现训练并导出 `floating_dmg_yolo_v2.onnx`（YOLO11n）与 `floating_dmg_ocr_v2.onnx`（`48×224` CRNN，8px 左侧安全留白，字符表 `0123456789X`）。
- `eval_floating_v2.py`：遮掉左侧战报后，拿实机真值表（如 `examples/validation/field/dec24/*.tsv`）做盲测评估。

## 复现流程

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
#    将导出的两个 .onnx 覆盖回 scripts/recording/models/

# 4. 本地盲测回归
.engine/ocr/bin/python scripts/recording/ml/eval_floating_v2.py \
  --video /path/to/geo.mp4 \
  --truth examples/validation/field/dec24/geo.tsv \
  --cutoff-frame 2172
```
