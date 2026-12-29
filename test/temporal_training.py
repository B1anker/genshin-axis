"""Training-only checks. Run with the PyTorch training interpreter."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/recording/ml"))
from train_temporal import reviewed_rows, tensors, temporal_loss


class ReviewedHits(unittest.TestCase):
    def groups(self, root, unknown=True, split="train", reversed_frames=False):
        clip = "a" * 20
        (root / (clip + ".json")).write_text(json.dumps(dict(clip=clip, split=split, hud={}, keys=[])))
        hits = []
        for i, text in enumerate(("17543", "65287")):
            f = 1140 if reversed_frames else 1136 + 4 * i
            sample = [f, f / 60, [2, 12, 150, 60], text, "anemo", "normal", .98, .8]
            hits.append(dict(text=text, element="anemo", observations=[sample]))
        hits[0]["count_unknown"] = unknown
        src = root / "review.json"
        src.write_text(json.dumps({clip: [hits]}))
        return list(reviewed_rows(src, root))

    def test_unconfirmed_count_does_not_train_either_boundary_outcome(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            _, y = tensors(self.groups(root)[0])
            self.assertEqual(y.tolist(), [[1., -1.], [1., -1.]])
            pred = torch.zeros_like(y, requires_grad=True)
            temporal_loss(pred, y).backward()
            self.assertTrue(torch.all(pred.grad[:, 0] < 0))
            self.assertTrue(torch.all(pred.grad[:, 1] == 0))
            _, known = tensors(self.groups(root, unknown=False)[0])
            self.assertEqual(known.tolist(), [[1., 0.], [1., 1.]])

    def test_review_must_be_ordered_and_from_training_video(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaises(ValueError):
                self.groups(root, split="val")
            with self.assertRaises(ValueError):
                self.groups(root, reversed_frames=True)


if __name__ == "__main__":
    unittest.main()
