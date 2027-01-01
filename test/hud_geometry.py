"""Unit tests for adaptive PC HUD geometry auto-anchoring in scripts/recording/hud_nn.py."""

import sys
import unittest
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/recording"))
from hud_nn import (  # noqa: E402
    E_CENTER,
    E_KEY_CENTER_1440,
    EQ_KEY_DX_1440,
    KEY_BOX_X,
    Q_CENTER,
    Q_KEY_CENTER_1440,
    SLOT_DY_1440,
    SLOT_X_CENTER,
    SLOT_YS,
    cut_box,
    infer_hud_geometry_from_frames,
)


def draw_keycap(img: np.ndarray, cx: float, cy: float, sc: float, glyph: str = "1") -> None:
    """Draw a synthetic white rounded PC keycap with a dark interior glyph."""
    bw = max(10, int(round(40.0 * sc)))
    bh = max(8, int(round(33.0 * sc)))
    x0 = int(round(cx - bw / 2.0))
    y0 = int(round(cy - bh / 2.0))
    x1, y1 = x0 + bw, y0 + bh
    cv2.rectangle(img, (x0, y0), (x1, y1), (235, 235, 235), -1)
    # Dark interior glyph block (robust at any scale).
    gx0, gx1 = x0 + max(2, bw // 3), x1 - max(2, bw // 3)
    gy0, gy1 = y0 + max(2, bh // 4), y1 - max(2, bh // 4)
    cv2.rectangle(img, (gx0, gy0), (gx1, gy1), (45, 45, 45), -1)


def make_pc_frames(
    w: int,
    h: int,
    sc: float,
    party_key_x: float,
    slot1_y: float,
    e_key_x: float,
    q_key_x: float,
    eq_key_y: float,
    *,
    add_r_key: bool = False,
    n_frames: int = 6,
) -> list[np.ndarray]:
    frames = []
    for k in range(n_frames):
        img = np.full((h, w, 3), 65, dtype=np.uint8)
        # Rotate active slot so 3 of 4 keycaps are bright white each frame (matching real Genshin HUD).
        active = k % 4
        for sl in range(4):
            if sl == active:
                continue
            draw_keycap(img, party_key_x, slot1_y + sl * SLOT_DY_1440 * sc, sc, str(sl + 1))
        draw_keycap(img, e_key_x, eq_key_y, sc, "E")
        draw_keycap(img, q_key_x, eq_key_y, sc, "Q")
        if add_r_key:
            # Optional special [R] key sits 128 * sc to the left of [E].
            draw_keycap(img, e_key_x - 128.0 * sc, eq_key_y, sc, "R")
        frames.append(img)
    return frames


class HudGeometryTests(unittest.TestCase):
    def test_standard_16_9_snaps_canonically(self) -> None:
        w, h, sc = 1280, 720, 0.5
        frames = make_pc_frames(
            w,
            h,
            sc,
            KEY_BOX_X * sc,
            SLOT_YS[0] * sc,
            E_KEY_CENTER_1440[0] * sc,
            Q_KEY_CENTER_1440[0] * sc,
            E_KEY_CENTER_1440[1] * sc,
            add_r_key=True,
        )
        g = infer_hud_geometry_from_frames(frames)
        self.assertEqual(g.layout, "pc")
        self.assertTrue(g.anchored_party and g.anchored_eq)
        self.assertAlmostEqual(g.scale, 0.5, places=4)
        self.assertAlmostEqual(g.e_center[0], E_CENTER[0] * sc, delta=1.5)
        self.assertAlmostEqual(g.e_center[1], E_CENTER[1] * sc, delta=1.5)
        self.assertAlmostEqual(g.q_center[0], Q_CENTER[0] * sc, delta=1.5)
        self.assertAlmostEqual(g.slot_ys[0], SLOT_YS[0] * sc, delta=1.5)

    def test_16_10_bottom_anchored_and_pillarboxed_16_9(self) -> None:
        # Native 1152x720 (16:10): sc = 0.45, bottom-anchored party bar.
        sc = 0.45
        w, h = 1152, 720
        slot1_y = h - (1440.0 - SLOT_YS[0]) * sc
        frames = make_pc_frames(
            w,
            h,
            sc,
            w - (2560.0 - KEY_BOX_X) * sc,
            slot1_y,
            w - (2560.0 - E_KEY_CENTER_1440[0]) * sc,
            w - (2560.0 - Q_KEY_CENTER_1440[0]) * sc,
            h - (1440.0 - E_KEY_CENTER_1440[1]) * sc,
        )
        g = infer_hud_geometry_from_frames(frames)
        self.assertEqual(g.layout, "pc")
        self.assertAlmostEqual(g.scale, 0.45, delta=0.01)
        self.assertAlmostEqual(g.slot_ys[0], slot1_y, delta=2.0)
        self.assertAlmostEqual(g.e_center[0], w - (2560.0 - E_CENTER[0]) * sc, delta=2.0)

        # Same 16:10 gameplay pillarboxed with 64px black sidebars inside 1280x720.
        pw = 1280
        pillar = [cv2.copyMakeBorder(fr, 0, 0, 64, 64, cv2.BORDER_CONSTANT, value=(0, 0, 0)) for fr in frames]
        gp = infer_hud_geometry_from_frames(pillar)
        self.assertEqual(gp.layout, "pc")
        self.assertAlmostEqual(gp.scale, 0.45, delta=0.01)
        self.assertAlmostEqual(gp.party_key_x, 64.0 + w - (2560.0 - KEY_BOX_X) * sc, delta=2.0)
        self.assertAlmostEqual(gp.q_center[0], 64.0 + w - (2560.0 - Q_CENTER[0]) * sc, delta=2.0)

    def test_21_9_ultrawide_with_independent_insets_and_titlebar(self) -> None:
        # Mirrors real 1280x552 windowed 21:9 (Windows titlebar + independent party vs EQ safe-zone insets).
        w, h, sc = 1280, 552, 535.0 / 1440.0
        party_key_x = 1192.5
        slot1_y = 153.5
        e_key_x = 1133.5
        q_key_x = e_key_x + EQ_KEY_DX_1440 * sc
        eq_key_y = 534.5
        frames = make_pc_frames(w, h, sc, party_key_x, slot1_y, e_key_x, q_key_x, eq_key_y, add_r_key=True)
        # Add synthetic white Windows title bar at top 17px.
        for fr in frames:
            fr[:17, :] = 240
        g = infer_hud_geometry_from_frames(frames)
        self.assertEqual(g.layout, "pc")
        self.assertTrue(g.anchored_party and g.anchored_eq)
        self.assertAlmostEqual(g.scale, sc, delta=0.012)
        self.assertAlmostEqual(g.party_key_x, party_key_x, delta=2.0)
        self.assertAlmostEqual(g.slot_x_center, party_key_x + (SLOT_X_CENTER - KEY_BOX_X) * g.scale, delta=2.0)
        self.assertAlmostEqual(g.slot_ys[0], slot1_y, delta=2.0)
        self.assertAlmostEqual(g.e_center[0], e_key_x + (E_CENTER[0] - E_KEY_CENTER_1440[0]) * g.scale, delta=2.0)
        self.assertAlmostEqual(g.q_center[0], q_key_x + (Q_CENTER[0] - Q_KEY_CENTER_1440[0]) * g.scale, delta=2.0)

    def test_mobile_touchscreen_detected_as_non_pc(self) -> None:
        # 1280x640 frame with circular mobile touch buttons and no PC keycap boxes.
        frames = []
        for _ in range(6):
            img = np.full((640, 1280, 3), 50, dtype=np.uint8)
            cv2.circle(img, (1080, 520), 48, (200, 200, 200), 2)
            cv2.circle(img, (960, 560), 34, (200, 200, 200), 2)
            frames.append(img)
        g = infer_hud_geometry_from_frames(frames)
        self.assertEqual(g.layout, "non-pc")
        self.assertFalse(g.anchored_party)
        self.assertFalse(g.anchored_eq)

    def test_cut_box_handles_edge_padding_safely(self) -> None:
        img = np.full((100, 100, 3), 120, dtype=np.uint8)
        crop = cut_box(img, 98.0, 98.0, 40.0, 40.0, 48, 48)
        self.assertEqual(crop.shape, (48, 48, 3))


if __name__ == "__main__":
    unittest.main()
