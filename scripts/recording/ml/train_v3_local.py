#!/usr/bin/env python3
"""Train Floating Damage v3 (CRNN Digit+8-Element+3-Style & YOLO11n 2-class) locally on CUDA / Apple MPS / CPU.

Example:
  .engine/ml-venv/bin/python scripts/recording/ml/train_v3_local.py \
    --dataset /Users/seavey/code/genshin-axis/.engine/ml/dataset_v3 \
    --out /Users/seavey/code/genshin-axis/.engine/models
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import shutil
from pathlib import Path

import cv2
import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader, Dataset

CHARS = "0123456789X"
CHAR2IDX = {c: i + 1 for i, c in enumerate(CHARS)}
IDX2CHAR = {i + 1: c for i, c in enumerate(CHARS)}
ELEMENTS = ["pyro", "hydro", "cryo", "electro", "anemo", "geo", "dendro", "physical"]
ELEM2IDX = {e: i for i, e in enumerate(ELEMENTS)}
STYLES = ["normal", "lunar", "stellar"]
STYLE2IDX = {s: i for i, s in enumerate(STYLES)}
IMG_H, IMG_W = 48, 224
LEFT_PAD = 8


def pick_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def preprocess_crop(img_bgr: np.ndarray, augment: bool = False) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    if augment:
        if random.random() < 0.45 and w > 24 and h > 18:
            dx0 = random.randint(0, max(1, int(w * 0.04)))
            dx1 = random.randint(0, max(1, int(w * 0.04)))
            dy0 = random.randint(0, max(1, int(h * 0.06)))
            dy1 = random.randint(0, max(1, int(h * 0.06)))
            img_bgr = img_bgr[dy0 : h - dy1, dx0 : w - dx1]
            h, w = img_bgr.shape[:2]
        if random.random() < 0.60:
            nw = max(16, int(w * random.uniform(0.76, 1.30)))
            img_bgr = cv2.resize(img_bgr, (nw, h), interpolation=cv2.INTER_LINEAR)
        # Simulate full-screen burst glare (cyan Kazuha Q, white flash, warm pyro/geo, electro purple)
        if random.random() < 0.35:
            tint = np.array(
                random.choice(
                    [
                        (235, 220, 120),
                        (245, 245, 245),
                        (130, 185, 245),
                        (230, 140, 210),
                    ]
                ),
                dtype=np.float32,
            )
            alpha = random.uniform(0.12, 0.36)
            img_bgr = np.clip(img_bgr.astype(np.float32) * (1.0 - alpha) + tint * alpha, 0, 255).astype(np.uint8)
        # Simulate adjacent overlapping different-element floating number bleed at crop edge
        if random.random() < 0.25 and w > 24:
            edge_col = np.array(random.choice([(180, 235, 130), (90, 170, 245), (240, 215, 110)]), dtype=np.float32)
            ew = max(4, int(w * random.uniform(0.10, 0.28)))
            sl = slice(0, ew) if random.random() < 0.5 else slice(w - ew, w)
            img_bgr[:, sl] = np.clip(img_bgr[:, sl].astype(np.float32) * 0.6 + edge_col * 0.4, 0, 255).astype(np.uint8)
        gain = random.uniform(0.76, 1.24)
        bias = random.uniform(-18, 36)
        img_bgr = np.clip(img_bgr.astype(np.float32) * gain + bias, 0, 255).astype(np.uint8)
        if random.random() < 0.30:
            k = random.choice([3, 5])
            img_bgr = cv2.GaussianBlur(img_bgr, (k, k), 0)
        if random.random() < 0.25:
            _, enc = cv2.imencode(".jpg", img_bgr, [cv2.IMWRITE_JPEG_QUALITY, random.randint(45, 80)])
            img_bgr = cv2.imdecode(enc, cv2.IMREAD_COLOR)

    h, w = img_bgr.shape[:2]
    avail_w = IMG_W - LEFT_PAD * 2
    scale = min(avail_w / max(1, w), IMG_H / max(1, h))
    nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
    resized = cv2.resize(img_bgr, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    canvas = np.zeros((IMG_H, IMG_W, 3), dtype=np.uint8)
    oy = (IMG_H - nh) // 2
    ox = LEFT_PAD + (random.randint(-3, 4) if augment else 0)
    ox = max(2, min(IMG_W - nw, ox))
    canvas[oy : oy + nh, ox : ox + nw] = resized
    return canvas.astype(np.float32).transpose(2, 0, 1) / 255.0


class MultiTaskOCRDataset(Dataset):
    def __init__(self, root: Path, tsv_name: str, augment: bool = False):
        self.root = root
        self.augment = augment
        self.rows: list[tuple[str, str, int, int, int]] = []
        with (root / tsv_name).open("r", encoding="utf-8") as f:
            for row in csv.DictReader(f, delimiter="\t"):
                if not all(c in CHAR2IDX for c in row["text"]):
                    continue
                is_rej = int(row["is_reject"])
                el_id = -1 if is_rej else ELEM2IDX.get(row["element"], -1)
                st_id = -1 if is_rej else STYLE2IDX.get(row.get("style", "normal"), 0)
                self.rows.append((row["image"], row["text"], el_id, st_id, is_rej))
        if augment:
            specials = [r for r in self.rows if r[3] in (1, 2)]
            if specials:
                self.rows.extend(specials * 2)

    def __len__(self) -> int:
        return len(self.rows)

    def __getitem__(self, idx: int):
        rel, text, el_id, st_id, is_rej = self.rows[idx]
        img = cv2.imread(str(self.root / rel))
        x = preprocess_crop(img, self.augment)
        y = [CHAR2IDX[c] for c in text]
        return torch.from_numpy(x), torch.tensor(y, dtype=torch.long), el_id, st_id, text, is_rej


def collate(batch):
    xs = torch.stack([b[0] for b in batch])
    ys = torch.cat([b[1] for b in batch])
    lens = torch.tensor([len(b[1]) for b in batch], dtype=torch.long)
    els = torch.tensor([b[2] for b in batch], dtype=torch.long)
    sts = torch.tensor([b[3] for b in batch], dtype=torch.long)
    texts = [b[4] for b in batch]
    rejs = [b[5] for b in batch]
    return xs, ys, lens, els, sts, texts, rejs


class DigitCRNNv3(nn.Module):
    def __init__(self, num_chars: int = len(CHARS) + 1, num_elems: int = len(ELEMENTS), num_styles: int = len(STYLES)):
        super().__init__()
        self.cnn = nn.Sequential(
            nn.Conv2d(3, 32, 3, 1, 1), nn.BatchNorm2d(32), nn.ReLU(True), nn.MaxPool2d(2, 2),
            nn.Conv2d(32, 64, 3, 1, 1), nn.BatchNorm2d(64), nn.ReLU(True), nn.MaxPool2d(2, 2),
            nn.Conv2d(64, 128, 3, 1, 1), nn.BatchNorm2d(128), nn.ReLU(True), nn.MaxPool2d((2, 1), (2, 1)),
            nn.Conv2d(128, 192, 3, 1, 1), nn.BatchNorm2d(192), nn.ReLU(True), nn.MaxPool2d((2, 1), (2, 1)),
            nn.Conv2d(192, 256, 3, 1, 1), nn.BatchNorm2d(256), nn.ReLU(True),
        )
        self.rnn = nn.GRU(256, 128, num_layers=2, bidirectional=True, batch_first=True, dropout=0.15)
        self.fc = nn.Linear(256, num_chars)
        self.attr_head = nn.Sequential(nn.Linear(256 * 2, 192), nn.ReLU(True), nn.Dropout(0.15))
        self.elem_fc = nn.Linear(192, num_elems)
        self.style_fc = nn.Linear(192, num_styles)

    def forward(self, x: torch.Tensor):
        feat = self.cnn(x)
        seq = feat.mean(dim=2).permute(0, 2, 1)
        h, _ = self.rnn(seq)
        logits = self.fc(h)
        top_pool = feat[:, :, :2, :].mean(dim=(2, 3))
        bot_pool = feat[:, :, 1:, :].mean(dim=(2, 3))
        attr = self.attr_head(torch.cat([top_pool, bot_pool], dim=1))
        return logits, self.elem_fc(attr), self.style_fc(attr)


def ctc_greedy_decode(logits: torch.Tensor) -> list[str]:
    preds = logits.argmax(dim=-1).cpu().numpy()
    out: list[str] = []
    for seq in preds:
        chars, prev = [], 0
        for idx in seq:
            if idx != 0 and idx != prev:
                chars.append(IDX2CHAR[int(idx)])
            prev = idx
        out.append("".join(chars))
    return out


def train_ocr(dataset_dir: Path, out_dir: Path, epochs: int, device: torch.device) -> dict:
    ocr_root = dataset_dir / "ocr"
    train_ds = MultiTaskOCRDataset(ocr_root, "labels_train.tsv", augment=True)
    val_ds = MultiTaskOCRDataset(ocr_root, "labels_val.tsv", augment=False)
    print(f"[OCR v3] device={device} | train={len(train_ds)}, val={len(val_ds)}, epochs={epochs}", flush=True)

    train_dl = DataLoader(train_ds, batch_size=96, shuffle=True, num_workers=0, collate_fn=collate)
    val_dl = DataLoader(val_ds, batch_size=96, shuffle=False, num_workers=0, collate_fn=collate)

    net = DigitCRNNv3().to(device)
    opt = torch.optim.AdamW(net.parameters(), lr=1.8e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs)
    # MPS doesn't implement native CTCLoss backward cleanly in all PyTorch versions; run CTC loss on CPU tensor (fast, tiny!)
    ctc = nn.CTCLoss(blank=0, zero_infinity=True)
    ce = nn.CrossEntropyLoss(ignore_index=-1, label_smoothing=0.03)

    best_score = 0.0
    best_metrics: dict = {}
    ckpt_path = out_dir / "floating_dmg_ocr_v3.pt"

    for epoch in range(1, epochs + 1):
        net.train()
        for xs, ys, ylens, els, sts, _, _ in train_dl:
            xs = xs.to(device)
            els, sts = els.to(device), sts.to(device)
            logits, elem_l, style_l = net(xs)
            if device.type == "mps":
                logp = logits.log_softmax(dim=-1).permute(1, 0, 2).cpu()
                in_lens = torch.full((xs.size(0),), logits.size(1), dtype=torch.long)
                ctc_loss = ctc(logp, ys, in_lens, ylens).to(device)
            else:
                logp = logits.log_softmax(dim=-1).permute(1, 0, 2)
                in_lens = torch.full((xs.size(0),), logits.size(1), dtype=torch.long, device=device)
                ctc_loss = ctc(logp, ys.to(device), in_lens, ylens.to(device))
            loss = ctc_loss + 0.35 * ce(elem_l, els) + 0.35 * ce(style_l, sts)
            opt.zero_grad()
            loss.backward()
            opt.step()
        sched.step()

        if epoch % 5 == 0 or epoch == epochs:
            net.eval()
            d_ok = d_tot = r_ok = r_tot = e_ok = e_tot = s_ok = s_tot = 0
            with torch.no_grad():
                for xs, _, _, els, sts, texts, rejs in val_dl:
                    logits, elem_l, style_l = net(xs.to(device))
                    preds = ctc_greedy_decode(logits)
                    ep = elem_l.argmax(dim=-1).cpu().tolist()
                    sp = style_l.argmax(dim=-1).cpu().tolist()
                    for p, t, is_r, et, st, e_pred, s_pred in zip(
                        preds, texts, rejs, els.tolist(), sts.tolist(), ep, sp
                    ):
                        if is_r:
                            r_ok += int("X" in p)
                            r_tot += 1
                        else:
                            d_ok += int(p == t)
                            d_tot += 1
                            if et >= 0:
                                e_ok += int(e_pred == et)
                                e_tot += 1
                            if st >= 0:
                                s_ok += int(s_pred == st)
                                s_tot += 1
            d_acc = d_ok / max(1, d_tot)
            r_acc = r_ok / max(1, r_tot)
            e_acc = e_ok / max(1, e_tot)
            s_acc = s_ok / max(1, s_tot)
            score = 0.60 * d_acc + 0.10 * r_acc + 0.15 * e_acc + 0.15 * s_acc
            print(
                f"Epoch {epoch:02d}/{epochs} | digit={d_acc:.4f} ({d_ok}/{d_tot}) | rej={r_acc:.4f} ({r_ok}/{r_tot}) | "
                f"elem={e_acc:.4f} ({e_ok}/{e_tot}) | style={s_acc:.4f} ({s_ok}/{s_tot})",
                flush=True,
            )
            if score >= best_score:
                best_score = score
                best_metrics = {
                    "epoch": epoch,
                    "digit_acc": round(d_acc, 4),
                    "reject_acc": round(r_acc, 4),
                    "elem_acc": round(e_acc, 4),
                    "style_acc": round(s_acc, 4),
                    "score": round(score, 4),
                }
                torch.save(net.state_dict(), ckpt_path)

    net.load_state_dict(torch.load(ckpt_path, map_location="cpu"))
    net.to("cpu").eval()
    dummy = torch.randn(1, 3, IMG_H, IMG_W)
    onnx_path = out_dir / "floating_dmg_ocr_v3.onnx"
    torch.onnx.export(
        net,
        dummy,
        str(onnx_path),
        input_names=["images"],
        output_names=["logits", "elem_logits", "style_logits"],
        dynamic_axes={
            "images": {0: "batch"},
            "logits": {0: "batch"},
            "elem_logits": {0: "batch"},
            "style_logits": {0: "batch"},
        },
        opset_version=17,
        dynamo=False,
    )
    print(f"[OCR v3] Exported ONNX -> {onnx_path} | {best_metrics}", flush=True)
    return best_metrics


def train_yolo(dataset_dir: Path, out_dir: Path, epochs: int, device: torch.device) -> None:
    from ultralytics import YOLO

    yolo_dir = dataset_dir / "yolo"
    yaml_path = yolo_dir / "data.yaml"
    yaml_path.write_text(
        f"path: {yolo_dir.resolve()}\ntrain: images/train\nval: images/val\nnames:\n  0: damage\n  1: non_damage\n",
        encoding="utf-8",
    )
    dev_arg: str | int = 0 if device.type == "cuda" else "mps" if device.type == "mps" else "cpu"
    batch_sz = 24 if device.type in ("cuda", "mps") else 8
    print(f"[YOLO v3] device={dev_arg}, epochs={epochs}, batch={batch_sz}", flush=True)

    model = YOLO("yolo11n.pt")
    model.train(
        data=str(yaml_path),
        epochs=epochs,
        imgsz=960,
        batch=batch_sz,
        workers=4,
        device=dev_arg,
        project=str(out_dir / "runs_v3"),
        name="floating_dmg_yolo_v3",
        exist_ok=True,
        hsv_h=0.015,
        hsv_s=0.30,
        hsv_v=0.35,
        degrees=3.0,
        flipud=0.0,
        fliplr=0.0,
        mosaic=0.45,
        close_mosaic=10,
    )
    best_pt = out_dir / "runs_v3" / "floating_dmg_yolo_v3" / "weights" / "best.pt"
    exported = YOLO(str(best_pt)).export(format="onnx", imgsz=960, opset=17, simplify=True)
    shutil.copy2(exported, out_dir / "floating_dmg_yolo_v3.onnx")
    shutil.copy2(best_pt, out_dir / "floating_dmg_yolo_v3.pt")
    print(f"[YOLO v3] Exported ONNX -> {out_dir / 'floating_dmg_yolo_v3.onnx'}", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--ocr-epochs", type=int, default=80)
    parser.add_argument("--yolo-epochs", type=int, default=50)
    parser.add_argument("--skip-yolo", action="store_true")
    parser.add_argument("--skip-ocr", action="store_true")
    args = parser.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    device = pick_device()
    metrics = {}
    if not args.skip_ocr:
        metrics["ocr"] = train_ocr(args.dataset, args.out, args.ocr_epochs, device)
    if not args.skip_yolo:
        train_yolo(args.dataset, args.out, args.yolo_epochs, device)
    (args.out / "v3_metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
