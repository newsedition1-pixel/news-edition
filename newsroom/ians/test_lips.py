"""python3 ians/test_lips.py: the verdict of ians_lips.py on made-up curves (no video, no face finder)."""
import numpy as np

from ians_lips import verdict as judge

rng = np.random.default_rng(7)
N = 220
talk = np.clip(np.convolve(rng.random(N + 8) ** 3, np.ones(3) / 3, 'same')[:N], 0, None)
talk[60:75] = talk[150:162] = 0  # two pauses
env = (talk, talk)
verdict = lambda m, e: judge(m, *e)
mouth = lambda shift, noise=0.05: list(np.roll(talk, shift) + noise * rng.random(N))

good = verdict(mouth(-1), env)
assert good['ok'], good
assert not verdict(mouth(3), env)['ok'] and not verdict(mouth(-6), env)['ok'], 'lips that are late or early'
assert not verdict(list(rng.random(N)), env)['ok'], 'a mouth of its own'
assert not verdict(list(np.full(N, 0.2)), env)['ok'], 'a still mouth'
assert not verdict([None] * 40 + mouth(-1)[40:], env)['ok'], 'a mouth that is not seen'
print('lips: ok')
