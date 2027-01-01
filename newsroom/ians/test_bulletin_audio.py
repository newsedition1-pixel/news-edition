"""The bulletin's sound rules (owner 1 Jan 2027), checked on a real render of short parts:
- under the narrator, no other voice: the clip's own sound is not heard at all;
- the clip's own sound plays in a byte, and never together with the narrator;
- the music bed stays well under the narrator.

Run: python3 -m unittest discover -s newsroom/ians -p 'test_*.py' (needs ffmpeg and Pillow)."""
import os
import re
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ians_bulletin as ib  # noqa: E402
import studio  # noqa: E402


def ff(*args):
    subprocess.run(['ffmpeg', '-y', '-v', 'error', *args], check=True)


def band_level(path, freq):
    """Mean level (dB) of the sound near one frequency."""
    r = subprocess.run(['ffmpeg', '-v', 'info', '-i', path, '-vn', '-af',
                        f'bandpass=f={freq}:width_type=q:w=30,bandpass=f={freq}:width_type=q:w=30,volumedetect',
                        '-f', 'null', '-'], capture_output=True, text=True)
    m = re.search(r'mean_volume:\s*(-?[0-9.]+|-inf) dB', r.stderr)
    return -200.0 if not m or m.group(1) == '-inf' else float(m.group(1))


class BulletinSound(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = tempfile.mkdtemp()
        d = cls.d
        # an upright clip whose own sound is a loud 1000 Hz tone (standing in for a leader's voice)
        cls.clip = f'{d}/clip.mp4'
        ff('-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=25:d=8', '-f', 'lavfi', '-i', 'sine=f=1000:d=8:sample_rate=48000',
           '-af', 'volume=0.8', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', cls.clip)
        cls.voice = f'{d}/voice.mp3'
        ff('-f', 'lavfi', '-i', 'sine=f=440:d=3:sample_rate=44100', '-af', 'volume=0.3', cls.voice)
        cls.music = f'{d}/music.wav'
        ff('-f', 'lavfi', '-i', 'sine=f=250:d=10:sample_rate=48000', '-af', 'volume=0.9', cls.music)
        cls.ctx = {'map': studio.Map(), 'day_label': '31 दिसंबर', 't0': 0.0}
        os.environ['BULLETIN_STEMS'] = f'{d}/stems'

    def test_no_clip_sound_under_the_narrator(self):
        out = f'{self.d}/vo.mp4'
        spec = {'place': 'लखनऊ', 'text': 'एक बात', 'headline': 'एक खबर'}
        ib.part_shots(out, 4.0, [(0.0, 4.0, 'big', spec)], self.ctx, clip=self.clip, cuts=[(1.0, 4.0)], voice=self.voice,
                      vdelay=0.3, music=self.music, bed=True)
        self.assertLess(band_level(out, 1000), -75, 'the clip\'s own sound is heard under the narrator')
        self.assertGreater(band_level(out, 440), -40, 'the narrator is missing')

    def test_the_byte_has_the_clip_sound_only(self):
        out = f'{self.d}/byte.mp4'
        spec = {'speaker': 'नेता', 'post': 'पद', 'quote': 'कुछ शब्द', 'text': ''}
        ib.part_shots(out, 4.0, [(0.0, 4.0, 'byte', spec)], self.ctx, clip=self.clip, cuts=[(1.0, 4.0)], clip_audio=True)
        self.assertGreater(band_level(out, 1000), -40, 'the byte has no sound of its own')
        self.assertLess(band_level(out, 440), -75)
        with self.assertRaises(ValueError):
            ib.part_shots(f'{self.d}/both.mp4', 4.0, [(0.0, 4.0, 'byte', spec)], self.ctx, clip=self.clip, cuts=[(1.0, 4.0)],
                          clip_audio=True, voice=self.voice)

    def test_music_stays_under_the_narrator(self):
        out = f'{self.d}/brief.mp4'
        spec = {'place': 'लखनऊ', 'text': 'एक बात', 'headline': 'एक खबर'}
        ib.part_shots(out, 4.0, [(0.0, 4.0, 'map', spec)], self.ctx, voice=self.voice, vdelay=0.3, music=self.music)
        stems = f'{self.d}/stems'
        v = ib.loudness(f'{stems}/brief-voice.wav')
        m = ib.loudness(f'{stems}/brief-music.wav')
        self.assertGreaterEqual(v - m, 18.0, f'music only {v - m:.1f} LU under the narrator')


if __name__ == '__main__':
    unittest.main()
