import unittest

from app.walkability import public_reading, score_width


class WalkabilityTest(unittest.TestCase):
    def test_bands_and_cap(self):
        for width, score, band in [
            (0, 0, "purple"),
            (1, 1, "red"),
            (30, 20, "red"),
            (60, 40, "orange"),
            (90, 60, "yellow"),
            (120, 80, "green"),
            (150, 100, "green"),
            (500, 100, "green"),
        ]:
            self.assertEqual(score_width(width)["score"], score)
            self.assertEqual(score_width(width)["band"], band)

    def test_missing_is_not_zero(self):
        self.assertIsNone(score_width(None)["score"])
        self.assertEqual(public_reading(None)["state"], "absent")
        self.assertEqual(score_width(0)["score"], 0)

    def test_negative_rejected(self):
        with self.assertRaises(ValueError):
            score_width(-1)
