"""python3 ians/test_package_opening.py (ffmpeg and Pillow with raqm): in the opening of a package each speaker is named over their own
picture. Clips are plain colours, the voice is a tone; nothing is downloaded or posted."""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
FF = ['ffmpeg', '-y', '-v', 'error']


def colour(path, at):
    """The colour in the middle of the clip's area, at one moment."""
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-ss', str(at), '-i', path, '-frames:v', '1', '-vf', 'crop=60:60:510:900,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    return 'red' if raw[0] > raw[2] + 60 else 'blue' if raw[2] > raw[0] + 60 else tuple(raw)


with tempfile.TemporaryDirectory() as d:
    for name, col, size, sound in [('a', '0xC02020', '1080x1920', True), ('b', '0x2020C0', '1280x720', False)]:
        subprocess.check_call(FF + ['-f', 'lavfi', '-i', f'color={col}:s={size}:r=25:d=12'] + (['-f', 'lavfi', '-i', 'sine=300:d=12'] if sound else []) + ['-pix_fmt', 'yuv420p', f'{d}/{name}.mp4'])
    subprocess.check_call(FF + ['-f', 'lavfi', '-i', 'sine=500:d=8', f'{d}/v.mp3'])
    sys.path.insert(0, HERE)
    from ians_package import seconds, vo_part
    clips = [{'file': f'{d}/a.mp4'}, {'file': f'{d}/b.mp4'}]
    said = [{'clip': 0, 'text': 'मनीष तिवारी ने चिंता जताई,', 'from': 0}, {'clip': 1, 'text': 'जबकि सैफ अब्बास ने चेतावनी दी।', 'from': 0.5}]
    text = ' '.join(s['text'] for s in said)
    out = vo_part(clips[0]['file'], f'{d}/v.mp3', text, 'किसने क्या कहा?', f'{d}/o.mp4', hook='किसने क्या कहा?', label='आमने-सामने', opening=said, clips=clips)
    assert abs(seconds(out) - 8.6) < 0.3, seconds(out)
    assert colour(out, 3.5) == 'red' and colour(out, 5.2) == 'blue' and colour(out, 8) == 'blue', [colour(out, t) for t in (3.5, 5.2, 8)]
    # One stretch: as before.
    out = vo_part(clips[0]['file'], f'{d}/v.mp3', text, 'किसने क्या कहा?', f'{d}/o.mp4', hook='किसने क्या कहा?', label='आमने-सामने', opening=[{**said[0], 'text': text}], clips=clips)
    assert colour(out, 3.5) == colour(out, 8) == 'red'
    # Several people named at once: a blurred picture.
    out = vo_part(clips[0]['file'], f'{d}/v.mp3', text, 'किसने क्या कहा?', f'{d}/o.mp4', hook='किसने क्या कहा?', label='आमने-सामने', opening=[{**said[0], 'text': text, 'neutral': True}], clips=clips)
    assert abs(seconds(out) - 8.6) < 0.3 and colour(out, 5) == 'red'
    if len(sys.argv) > 1:
        vo_part(clips[0]['file'], f'{d}/v.mp3', text, 'किसने क्या कहा?', sys.argv[1], hook='किसने क्या कहा?', label='आमने-सामने', opening=said, clips=clips)
print('package opening: ok')
