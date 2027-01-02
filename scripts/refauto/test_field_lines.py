import unittest

import cv2
import numpy as np

from field_lines import separate


class Markings(unittest.TestCase):
    def scene(self, width, tilt, arc=True):
        frame = np.full((480,640,3), (42,118,47), np.uint8)
        x = np.arange(640)
        y = 270 + tilt*(x-320)
        for row in [y, y+33]:
            cv2.polylines(frame, [np.column_stack((x,row)).round().astype(np.int32)],False,(220,220,220),2)
        if arc:
            curve = y+25-.00024*(x-320)**2
            cv2.polylines(frame,[np.column_stack((x,curve)).round().astype(np.int32)], False,(245,245,245),2)
        return cv2.resize(frame,(width,width*3//4))

    def test_parallel_lines_are_not_an_arc(self):
        self.assertIsNone(separate(self.scene(640,0,False)))
        self.assertIsNone(separate(np.zeros((360,640,3),np.uint8)))

    def test_tilt_and_resize(self):
        for w, slope in ((640,.03),(1280,-.09)):
            a = separate(self.scene(w,slope))
            self.assertIsNotNone(a)
            box, arc = [p*640/w for p in a]
            for points, gap in ((box,0),(arc,25-.00024*(arc[:,0]-320)**2)):
                residual = points[:,1] - 270 - slope*(points[:,0]-320) - gap
                self.assertLess(np.median(abs(residual)),1)


if __name__ == "__main__":
    unittest.main()
