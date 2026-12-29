"""Exercise the post-OCR tracker without video files or model weights."""
import sys
import unittest
from unittest.mock import Mock
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/recording"))
from combat_vision import damage_crop, verify_digits
from temporal import Context, TemporalReader, choose, features, segments, track_scores
from floating import DamageTracker, Observation, Track, merge_fragmented_tracks


def observations(values, heights=None, x=10, element="cryo"):
    result = []
    for i, value in enumerate(values):
        h = heights[i] if heights else 40
        result.append(Observation(i * 2, i / 30, (x, 0, x + 100, h), element, .9, str(value), .99))
    return result


class FloatingTracks(unittest.TestCase):
    def test_optional_membership_discounts_both_scores(self):
        scores = np.array([[.8, .1], [.4, .9]])
        np.testing.assert_array_equal(track_scores(scores), scores)
        np.testing.assert_allclose(track_scores(np.c_[scores, [1., .25]]), [[.8, .1], [.1, .225]])

    def test_three_simultaneous_blooms_keep_separate_ids(self):
        tracker = DamageTracker()
        for frame, boxes in [
            (2256, [(250, 47, 373, 81), (231, 129, 384, 170), (290, 89, 466, 139)]),
            (2266, [(201, 53, 313, 84), (213, 146, 323, 176), (245, 100, 456, 155)]),
        ]:
            tracker.update(frame, [Observation(frame, frame / 30, box, "dendro", .9, "69002", .99)
                                   for box in boxes])
        hits = tracker.finish()
        self.assertEqual(len(hits), 3)
        for hit in hits:
            self.assertEqual(set(hit["parallel_tids"]), {h["tid"] for h in hits} - {hit["tid"]})

    def test_simultaneous_ids_survive_two_hand_offs(self):
        first, second, a, b = [Track(i, observations([69002] * 2, x=x)).finalize()
                               for i, x in enumerate([10, 300, 10, 300], 1)]
        a.update(first_frame=6, last_frame=8, parallel_tids=[4])
        b.update(first_frame=6, last_frame=8, parallel_tids=[3])
        hits = merge_fragmented_tracks([first, second, a, b])
        self.assertEqual([(h["tid"], h["parallel_tids"]) for h in hits], [(1, [2]), (2, [1])])

    def test_temporal_requires_a_visible_pop_and_cannot_invent_numbers(self):
        obs = observations([60837] * 7, [180, 166, 142, 180, 172, 147, 124], element="anemo")
        tracker = DamageTracker()
        for o in obs:
            tracker.update(o.frame, [o])
        self.assertEqual(len(tracker.finish()), 1)
        reader = object.__new__(TemporalReader)
        reader.splits = reader.changes = 0
        reader.predict = lambda group: np.array([[1., float(i == 3)] for i in range(len(group))])
        hits = merge_fragmented_tracks(tracker.finish(temporal=reader))
        self.assertEqual([h["damage"] for h in hits], [60837, 60837])
        self.assertTrue(hits[1]["temporal_start"])
        self.assertEqual(len(list(segments(observations([60837] * 7), [1.] * 7))), 1)
        self.assertEqual(len(list(segments(obs, [0.] * 7))), 1)

    def test_temporal_reselects_only_observed_pairs_and_updates_the_peak(self):
        group = observations([660837] * 3 + [60837] * 2)
        group[-1].element = group[-2].element = "anemo"
        reader = object.__new__(TemporalReader)
        reader.changes = 0
        reader.predict = lambda obs: np.array([[.1, 0]] * 3 + [[.95, 0]] * 2)
        hit = Track(1, group).finalize(reader)
        self.assertEqual((hit["damage"], hit["element_est"], hit["match_votes"]), (60837, "anemo", 2))
        self.assertIn(hit["peak_frame"], [6, 8])
        self.assertEqual(choose(group[:-1], [.1, .1, .1, 1.], ("660837", "cryo")), ("660837", "cryo"))

    def test_temporal_missing_hud_and_cast_time(self):
        ctx = Context({"party_reads": [["尼可", "—薇斯纳、"]],
                       "stretches": [dict(slot=2, pts=.5, end=2.)],
                       "casts": [dict(slot=2, pts=1., action="E")]}, [1.3])
        self.assertEqual(ctx.party[ctx.active(.6)], "薇斯纳")
        self.assertIsNone(ctx.active(2.))
        self.assertEqual(ctx.features(.8)[-7:], [0.] * 7)
        self.assertEqual(ctx.features(1.3)[-1], 1)
        obs = observations([1533, 1533])
        self.assertEqual(features(obs, ctx).shape, features(obs, Context()).shape)
        self.assertTrue(np.isfinite(features(obs, Context())).all())

    def test_only_unstable_nested_overlap_is_suppressed(self):
        parent = Track(1, observations([60837] * 10, [95] * 10)).finalize()
        tail = Track(2, observations([6737] * 6)).finalize()
        tail.update(first_frame=4, temporal_support=.08, vote_share=.2, match_votes=2)
        reader = object.__new__(TemporalReader)
        kept, review = reader.filter_overlaps([parent, tail])
        self.assertEqual(kept, [parent])
        self.assertEqual(review[0]["hit"]["text"], "6737")
        for edit in (dict(element_est="pyro"), dict(temporal_start=True), dict(temporal_support=.9),
                     dict(last_frame=22), dict(first_bbox=[600, 300, 710, 330])):
            self.assertEqual(reader.filter_overlaps([parent, dict(tail, **edit)])[1], [])

    def test_singletons_need_matching_digits_but_not_matching_elements(self):
        frame = Mock()
        frame.to_ndarray.return_value = np.zeros((100, 200, 3), np.uint8)
        reader = Mock()
        reader.read_digits.side_effect = [
            ("17885", .9, False), ("101352", .95, False), ("675541", .9, False), ("123", .95, True),
        ]
        def single(text):
            return dict(tid=1, track_len=1, match_votes=1, peak_frame=4, peak_pts=.1,
                        peak_bbox=[0, 0, 20, 20], text=text, element_est="dendro")
        multi = dict(track_len=3, match_votes=2, peak_frame=7, text="123")
        hits = [multi, single("17885"), dict(single("701352"), track_len=4), single("6675541"), single("123")]
        result, conflicts = verify_digits(hits, [(3, None), (4, frame), (7, None)], reader)
        self.assertEqual(result, hits[:3])
        self.assertEqual([(c["primary"], c["second"], c["dropped"]) for c in conflicts], [
            ("701352", "101352", False), ("6675541", "675541", True), ("123", "123", True),
        ])
        frame.to_ndarray.assert_called_once_with(format="bgr24")
        self.assertEqual(reader.read_digits.call_count, 4)
        self.assertEqual(reader.read_digits.call_args.args[0].shape, (24, 26, 3))
        self.assertEqual(damage_crop(np.zeros((30, 40, 3)), [30, 20, 40, 30]).shape, (14, 16, 3))
        with self.assertRaises(ValueError):
            verify_digits(hits, [], reader)

    def test_one_box_can_follow_multiple_damage_numbers(self):
        obs = observations([145541] * 7 + [109667] * 6 + [5937] * 9)
        tracker = DamageTracker()
        for o in obs:
            tracker.update(o.frame, [o])
        self.assertEqual(len(tracker.active), 1)
        hits = tracker.finish()
        self.assertEqual([(h["damage"], h["first_frame"], h["last_frame"]) for h in hits],
                         [(145541, 0, 12), (109667, 14, 24), (5937, 26, 42)])
        self.assertEqual(len(set(h["tid"] for h in hits)), 3)
        self.assertEqual(hits, tracker.finish())

    def test_second_pop_survives_fragment_merging(self):
        tracker = DamageTracker()
        for o in observations([17190] * 10, [84, 68, 55, 45, 40, 80, 65, 50, 44, 39]):
            tracker.update(o.frame, [o])
        hits = merge_fragmented_tracks(tracker.finish())
        self.assertEqual([h["first_frame"] for h in hits], [0, 10])

    def test_new_pop_over_an_old_number_starts_its_own_track(self):
        # The new hit is read twice before a neighbour covers it, too briefly to split afterwards.
        tracker = DamageTracker(max_gap=12)
        for o in observations([877] * 7, [72, 50, 38, 34, 34, 78, 64]):
            tracker.update(o.frame, [o])
        self.assertEqual([(h["damage"], h["first_frame"]) for h in tracker.finish()], [(877, 0), (877, 10)])

    def test_gap_limits_follow_time_not_frame_numbers(self):
        # Hidden for 0.27 s: too long for one track, whatever the frame rate.
        for fps, step in ((60, 2), (30, 1)):
            tracker = DamageTracker(max_gap=12, fps=fps)
            for i, o in enumerate(observations([2743] * 10)):
                o.frame = (i + (7 if i >= 5 else 0)) * step
                tracker.update(o.frame, [o])
            self.assertEqual(len(tracker.active) + len(tracker.closed), 2)
            self.assertEqual(len(merge_fragmented_tracks(tracker.finish(), fps=fps)), 1)

    def test_reviewed_same_value_burst_keeps_every_hit(self):
        # Clip 6c09c615d7b205c5d74d, frames 596-634: four hand-reviewed 79795 hits.
        burst = [
            (596, (192, 365, 565, 506), "7795", .894, .352), (598, (3, 375, 519, 524), "79795", .999, .882),
            (600, (35, 388, 457, 505), "79795", .931, .890), (602, (80, 392, 433, 500), "7995", .998, .846),
            (604, (117, 405, 405, 495), "7995", .997, .872),
            (606, (269, 298, 835, 485), "9795", .980, .789), (608, (182, 293, 769, 478), "79795", .950, .563),
            (610, (167, 307, 730, 467), "79795", 1., .792), (612, (259, 323, 674, 446), "79705", .902, .830),
            (614, (0, 235, 458, 434), "7979", .919, .804), (616, (0, 255, 431, 419), "7979", 1., .755),
            (618, (47, 261, 543, 400), "79795", .927, .827), (620, (92, 277, 473, 395), "79795", .996, .885),
            (622, (119, 288, 447, 385), "79795", .946, .857),
            (628, (92, 315, 651, 473), "79795", .997, .879), (630, (145, 319, 612, 480), "79795", .982, .890),
            (632, (178, 342, 567, 459), "79795", .906, .893), (634, (200, 350, 556, 450), "79795", .872, .873),
        ]
        tracker = DamageTracker(max_gap=12)
        for frame, box, text, ocr, det in burst:
            tracker.update(frame, [Observation(frame, frame / 60, box, "anemo", det, text, ocr)])
        hits = merge_fragmented_tracks(tracker.finish())
        self.assertEqual([(h["damage"], h["first_frame"], h["last_frame"]) for h in hits],
                         [(79795, 596, 604), (79795, 606, 612), (79795, 614, 622), (79795, 628, 634)])

    def test_dropped_inner_digit_needs_repeated_complete_readings(self):
        read = lambda values: Track(1, observations(values)).finalize()["damage"]
        self.assertEqual(read([79795] * 2 + [7995] * 3), 79795)
        self.assertEqual(read([79795] + [7995] * 3), 7995)
        self.assertEqual(read([79795] * 2 + [7995] * 6), 7995)
        self.assertEqual(read([17995] * 2 + [7995] * 3), 7995)
        self.assertEqual(read([79953] * 2 + [7995] * 3), 7995)
        # A neighbour's digit can equal the first or last one, as in 2026-12-28 19-16-40.mp4.
        self.assertEqual(read([8877] * 2 + [877] * 3), 877)
        # OBS 2026-12-28 19-16-40, frames 2654–2690. A duplicate
        # first or last digit also satisfies the old matching-ends test.
        self.assertEqual(read([877] * 5 + [8877] * 8 + [8817, 8177, 8977, 3877] + [877] * 7), 877)
        self.assertEqual(read([8777] * 2 + [877] * 3), 877)

    def test_single_scale_spike_and_one_digit_flicker_do_not_split(self):
        tracker = DamageTracker()
        for o in observations([2743] * 9 + [2748] * 5, [40] * 4 + [85] + [40] * 9):
            tracker.update(o.frame, [o])
        hits = tracker.finish()
        self.assertEqual([h["damage"] for h in hits], [2743])

    def test_left_edge_truncation_needs_repeated_evidence(self):
        values = [354492] * 4 + [54492] * 6
        self.assertEqual(Track(1, observations(values, x=0)).finalize()["damage"], 354492)
        self.assertEqual(Track(1, observations(values)).finalize()["damage"], 54492)
        self.assertEqual(Track(1, observations(values[3:], x=0)).finalize()["damage"], 54492)

    def test_neighbours_can_add_digits_on_both_sides(self):
        values = [31361] * 3 + [231361] * 3 + [3136143] * 4 + [31361743] * 3
        hit = Track(1, observations(values)).finalize()
        self.assertEqual((hit["damage"], hit["match_votes"]), (31361, 3))
        self.assertIn(hit["peak_frame"], (0, 2, 4))
        # Do not synthesize an unseen number by taking a common substring.
        self.assertEqual(Track(1, observations(values[3:])).finalize()["damage"], 3136143)

    def test_clipped_hit_before_stable_element_change(self):
        obs = observations([6571, 6571, 6571, 56571, 66571, 66571, 6671, 66371], x=0, element="dendro")
        obs += observations([2189] * 8, x=0, element="pyro")
        tracker = DamageTracker()
        for i, o in enumerate(obs):
            o.frame, o.pts = i * 2, i / 30
            tracker.update(o.frame, [o])
        self.assertEqual([h["damage"] for h in tracker.finish()], [66571, 2189])


if __name__ == "__main__":
    unittest.main()
