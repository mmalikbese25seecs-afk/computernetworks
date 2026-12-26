"""Small checks for the data split. Run with python src/test_data.py."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import cv2
import numpy as np
import data_utils


# Use tiny black and white photos to spot a mix-up between train and val.
class SplitTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory(prefix='test_validation_')
        self.addCleanup(temp.cleanup)
        self.raw = Path(temp.name) / 'raw'
        self.out = Path(temp.name) / 'yolo'
        for split, colour in [('train', 0), ('val', 255)]:
            folder = self.raw / 'images' / split
            folder.mkdir(parents=True)
            cv2.imwrite(str(folder / '1.jpg'), np.full((16, 16, 3), colour, dtype='uint8'))
            labels = dict(images=[dict(id=1, file_name='1.jpg', width=16, height=16)],
                          categories=[dict(id=1, name='swimmer')],
                          annotations=[dict(image_id=1, category_id=1, bbox=[4, 4, 8, 8])])
            (self.raw / f'instances_{split}.json').write_text(json.dumps(labels))

    def test_repeated_filename(self):
        data_utils.build_yolo_dataset(str(self.raw), str(self.out))
        for split, colour in [('train', 0), ('val', 255)]:
            photo = cv2.imread(str(self.out / 'images' / split / '1.jpg'))
            self.assertEqual(photo.mean(), colour)
            row = (self.out / 'labels' / split / '1.txt').read_text()
            self.assertEqual(list(map(float, row.split())), [0, .5, .5, .5, .5])

    def test_same_image_in_both_splits(self):
        # Both annotations now point at the only image left.
        (self.raw / 'images/val/1.jpg').rename(self.raw / 'images/val/other.jpg')
        with self.assertRaisesRegex(ValueError, 'both train and val'):
            data_utils.build_yolo_dataset(str(self.raw), str(self.out))


if __name__ == '__main__':
    unittest.main()
