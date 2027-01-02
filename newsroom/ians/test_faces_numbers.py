"""The number card and the face blur of the Haryana packages (1 Jan 2027).

Run: python3 -m unittest discover -s newsroom/ians -p 'test_*.py' (needs ffmpeg, Pillow, numpy and opencv)."""
import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ians_numbers as num  # noqa: E402

CAPS = [{'start': 0, 'end': 2, 'text': 'पंचायतों को पैसा'}, {'start': 2, 'end': 4, 'text': 'पहली किस्त 576 करोड़'}, {'start': 4, 'end': 6, 'text': 'दूसरी करीब 904 करोड़'}]
ITEMS = [{'label': 'पहली किस्त', 'value': '576.32 करोड़'}, {'label': 'दूसरी किस्त', 'value': '903.94 करोड़'}]


def length(path):
    return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]))


class Numbers(unittest.TestCase):
    def test_values_and_grouping(self):
        self.assertEqual(num.read_value('₹1,480.26 करोड़'), ('₹', 1480.26, 2, 'करोड़'))
        self.assertEqual(num.read_value('१२ लाख'), ('', 12.0, 0, 'लाख'))
        self.assertIsNone(num.read_value('करोड़ों'))
        self.assertEqual([num.grouped(1234567, 0), num.grouped(903.94, 2), num.grouped(6234, 0)], ['12,34,567', '903.94', '6,234'])

    def test_each_figure_comes_when_it_is_spoken(self):
        self.assertEqual(num.spoken_at(ITEMS, CAPS, 0, 6), [2, 4])  # 903.94 is said as 904
        at = num.spoken_at(ITEMS, [], 0, 6)
        self.assertTrue(0 <= at[0] < at[1] <= 6)

    def test_the_card_keeps_length_and_sound(self):
        with tempfile.TemporaryDirectory() as d:
            src, out = os.path.join(d, 'a.mp4'), os.path.join(d, 'b.mp4')
            subprocess.check_call(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=6', '-f', 'lavfi', '-i', 'sine=d=6', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', src])
            self.assertEqual(num.card_over(src, ITEMS, CAPS, out, 6.0), {'start': 1.6, 'at': [2, 4]})
            self.assertAlmostEqual(length(src), length(out), delta=0.05)


class Captions(unittest.TestCase):
    def test_a_number_is_never_cut_at_its_comma(self):
        import ians_story
        line = 'मुख्यमंत्री ने कहा कि पंचायतों को दो किस्तों में कुल करीब 1,480 करोड़ रुपये दिए गए हैं। पहली, दूसरी और १,२०० अलग।'
        caps = [c['text'] for c in ians_story.phrases(line, 0, 10)]
        self.assertEqual(' '.join(caps), line)
        self.assertTrue(any('1,480' in c for c in caps) and any('१,२००' in c for c in caps))
        self.assertTrue(any(c.endswith('पहली,') for c in caps))


@unittest.skipUnless(importlib.util.find_spec('cv2'), 'opencv is not installed here')
class Faces(unittest.TestCase):
    def test_ready_and_a_clip_without_people_is_left_as_it_is(self):
        blur = os.path.join(HERE, 'ians_blur.py')
        self.assertEqual(subprocess.run([sys.executable, blur, '--ready'], capture_output=True).returncode, 0)
        with tempfile.TemporaryDirectory() as d:
            src, out = os.path.join(d, 'a.mp4'), os.path.join(d, 'b.mp4')
            subprocess.check_call(['ffmpeg', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=540x960:r=30:d=1', '-pix_fmt', 'yuv420p', src])
            subprocess.check_call([sys.executable, blur, src, out])
            self.assertAlmostEqual(length(src), length(out), delta=0.1)

    def test_a_big_weak_find_is_no_face_and_a_small_one_counts(self):
        import ians_blur as b
        track = lambda h, score, n=30: [[[100, 100, h * 0.8, h, score]] for _ in range(n)]
        real = lambda h, score, shape=(1000, 1000, 3): len(b.tracks_of(track(h, score), {0}, 30, shape))
        self.assertEqual([real(200, 0.75), real(200, 0.9), real(40, 0.7), real(40, 0.6)], [0, 1, 1, 0])
        self.assertEqual(real(200, 0.62, None), 1)  # behind a speaker nothing is left out for its size


if __name__ == '__main__':
    unittest.main()
