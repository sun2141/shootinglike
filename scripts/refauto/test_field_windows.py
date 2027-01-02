import unittest
from scan_field_windows import consistent


class Confirmation(unittest.TestCase):
    def test_support(self):
        for f in ([], [960], [960,960], [960,960,990], [960,960,float('nan')], [0,0,0]):
            self.assertFalse(consistent(f))
        self.assertTrue(consistent([1000,1010,1020]))
        self.assertFalse(consistent([1000,1010,1020,1021]))
