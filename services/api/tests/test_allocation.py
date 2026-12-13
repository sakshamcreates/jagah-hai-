import unittest

from pydantic import ValidationError

from app.allocation import Hours


class HoursTest(unittest.TestCase):
    def test_overnight_permissions_and_overlap(self):
        overnight = Hours(start="22:00", end="03:00")
        self.assertTrue(overnight.includes(Hours(start="23:00", end="01:00")))
        self.assertTrue(overnight.overlaps(Hours(start="02:00", end="04:00")))
        self.assertFalse(overnight.overlaps(Hours(start="03:00", end="06:00")))
        self.assertFalse(overnight.includes(Hours(start="02:00", end="04:00")))

    def test_adjacent_windows_can_share_a_spot(self):
        morning = Hours(start="08:00", end="10:00")
        self.assertFalse(morning.overlaps(Hours(start="10:00", end="11:00")))
        self.assertTrue(morning.overlaps(Hours(start="09:59", end="11:00")))

    def test_equal_endpoints_are_ambiguous(self):
        with self.assertRaises(ValidationError):
            Hours(start="08:00", end="08:00")
