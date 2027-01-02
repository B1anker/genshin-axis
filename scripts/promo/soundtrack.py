#!/usr/bin/env python3
"""Synthesize the promo's soundtrack: 120 BPM, one chord per two-second bar.

Scene changes fall on bar lines. During the recorded-fight scene every real hit
clicks, and the large ones pluck a note whose pitch and volume follow the damage.
Needs NumPy. Usage: python3 scripts/promo/soundtrack.py .engine/promo
"""

import json
from pathlib import Path
import sys
import wave

import numpy as np

RATE = 48000
LENGTH = 26.0
SAMPLES = int(RATE * (LENGTH + 1))
rng = np.random.default_rng(7)

dry = np.zeros((SAMPLES, 2))
wet = np.zeros((SAMPLES, 2))  # goes to the reverb
ducked = np.zeros((SAMPLES, 2))  # dips under each kick


def times(seconds):
    return np.arange(int(seconds * RATE)) / RATE


def noise(t):
    return rng.normal(size=len(t))


def pitch(note):
    return 440 * 2 ** ((note - 69) / 12)


def put(bus, sound, at, gain=1.0, pan=0.0):
    start = int(at * RATE)
    if start < 0:
        sound, start = sound[-start:], 0
    n = min(len(sound), SAMPLES - start)
    if n <= 0:
        return
    bus[start : start + n, 0] += sound[:n] * gain * np.cos((pan + 1) * np.pi / 4) * 1.3
    bus[start : start + n, 1] += sound[:n] * gain * np.sin((pan + 1) * np.pi / 4) * 1.3


def band(x, low=None, high=None, order=2):
    spectrum = np.fft.rfft(x, axis=0)
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    shape = np.ones_like(f)
    if high:
        shape /= np.sqrt(1 + (f / high) ** (2 * order))
    if low:
        shape *= (f / low) ** order / np.sqrt(1 + (f / low) ** (2 * order))
    return np.fft.irfft(spectrum * (shape if x.ndim == 1 else shape[:, None]), len(x), axis=0)


def pluck(note, seconds=1.4, bright=0.5):
    """Karplus-Strong string, computed one period at a time."""
    period = int(RATE / pitch(note))
    n = int(seconds * RATE)
    string = rng.uniform(-1, 1, period)
    smooth = np.convolve(np.r_[string * bright, string[:8] * bright], np.ones(9) / 9, "valid")[:period]
    string = string * bright + (1 - bright) * smooth
    loss = 0.9965 if note < 72 else 0.993
    periods = []
    for _ in range(n // period + 1):
        periods.append(string)
        string = loss * (0.5 * string + 0.5 * np.roll(string, 1))
    x = np.concatenate(periods)[:n]
    x -= x.mean()
    return x / np.abs(x).max() * np.minimum(1, (n - np.arange(n)) / (RATE * 0.08))


def make_kick():
    t = times(0.42)
    body = np.sin(2 * np.pi * (46 * t + (150 / 28) * (1 - np.exp(-28 * t)))) * np.exp(-t * 8)
    return body + 0.25 * noise(t) * np.exp(-t * 400)


def make_clap():
    t = times(0.3)
    tail = noise(t) * np.exp(-t * 22)
    hands = sum(np.where(t >= d, np.exp(-(t - d) * 160), 0) for d in (0, 0.011, 0.022))
    return band(tail * 0.6 + noise(t) * hands, 900, 7500)


def make_hat(seconds):
    t = times(seconds * 4)
    return band(noise(t) * np.exp(-t / seconds * 1.6), 7000)


def saw(frequency, seconds, detune=(-0.09, -0.04, 0, 0.05, 0.1)):
    t = times(seconds)
    return sum(2 * ((frequency * 2 ** (c / 12) * t + rng.random()) % 1) - 1 for c in detune) / len(detune)


def whoosh(seconds=0.55, peak=0.55):
    t = times(seconds) / seconds
    x = noise(t)
    level = np.where(t < peak, (t / peak) ** 2.5, ((1 - t) / (1 - peak)) ** 1.6)
    return (band(x, 300, 1400) * (1 - t) + band(x, 1200, 5000) * t) * level


def impact(seconds=1.6):
    t = times(seconds)
    body = np.sin(2 * np.pi * (34 * t + 6 * (1 - np.exp(-9 * t)))) * np.exp(-t * 2.8)
    return body + 0.35 * band(noise(t), None, 2500) * np.exp(-t * 7)


def bell(note, seconds=1.2):
    t, f = times(seconds), pitch(note)
    ring = 1.6 * np.exp(-t * 7) * np.sin(2 * np.pi * f * 3.01 * t)
    return np.sin(2 * np.pi * f * t + ring) * np.exp(-t * 4.5)


kick, clap, hat, open_hat = make_kick(), make_clap(), make_hat(0.05), make_hat(0.16)

B_MINOR = (47, [59, 62, 66, 69])
G = (43, [59, 62, 67, 69])
D = (50, [57, 62, 66, 69])
A = (45, [57, 61, 64, 69])
BARS = [B_MINOR, G, A, D, B_MINOR, G, D, A, B_MINOR, G, A, D, D]
FULL = range(3, 8)  # from the drop at 6 s to the recorded fight at 16 s

_ = None
MELODY = {  # eighth notes
    0: [71, _, 74, 76, 78, _, 76, 74],
    1: [74, _, 71, 69, 71, _, 74, 76],
    2: [76, 76, 78, 78, 81, 81, 83, _],
    3: [86, _, 83, 81, _, 83, 86, 88],
    4: [86, _, 83, 81, 78, _, 81, 83],
    5: [83, _, 81, 78, _, 76, 78, 81],
    6: [86, _, 83, 81, _, 83, 86, 90],
    7: [88, _, 86, 83, 81, 83, 86, _],
    11: [74, _, 78, 81, 86, _, 83, 86],
    12: [90],
}


def play_chord(bar, start, root, chord):
    full, ending = bar in FULL, bar >= 11
    seconds = 2.0 if bar < 12 else 2.9
    t = times(seconds + 0.3)
    level = np.minimum(1, t / 0.25) * np.minimum(1, (seconds + 0.3 - t) / 0.35)
    for note, pan in zip(chord, (-0.6, 0.5, -0.3, 0.6)):
        pad = band(saw(pitch(note), seconds + 0.3), 120, 2600 if full else 1600 if ending else 1300) * level
        put(ducked, pad, start, 0.055 if full else 0.045, pan)
        put(wet, pad, start, 0.02, -pan)
    if full:
        t = times(0.24)
        level = np.minimum(1, t / 0.004) * np.minimum(1, (0.24 - t) / 0.03)
        for beat in (0, 0.75, 1.0, 1.5, 1.75):
            sub = np.sin(2 * np.pi * pitch(root - 12 + (12 if beat == 1.75 else 0)) * t)
            put(ducked, (sub + 0.5 * band(saw(pitch(root - 12), 0.24, (0,)), None, 500)) * level, start + beat, 0.30)
    elif bar >= 1:
        t = times(1.9)
        sub = np.sin(2 * np.pi * pitch(root - 12) * t) * np.minimum(1, t / 0.02) * np.exp(-t * 1.1)
        put(dry, sub, start, 0.24)


def play_drums(bar, start):
    if bar in FULL:
        for k in range(4):
            put(dry, kick, start + k * 0.5, 0.62)
            put(dry, open_hat, start + k * 0.5 + 0.25, 0.085, -0.25)
        for beat in (0.5, 1.5):
            put(dry, clap, start + beat, 0.30)
        put(wet, clap, start + 1.5, 0.06)
        for k in range(16):
            put(dry, hat, start + k * 0.125, 0.075 if k % 2 else 0.045, 0.25)
        if bar == FULL[-1]:
            for k in range(6):
                put(dry, clap, start + 1.25 + k * 0.125, 0.09 + 0.03 * k)
    elif bar in (1, 8, 9):
        for beat in (0, 1.0):
            put(dry, kick, start + beat, 0.5 if bar == 1 else 0.30)
        for k in range(8):
            put(dry, hat, start + k * 0.25, 0.05 if bar == 1 else 0.035, 0.25)
    elif bar == 2:
        for k in range(6):
            put(dry, kick, start + k * 0.25, 0.25 + 0.04 * k)
        for k in range(12):
            put(dry, clap, start + k * 0.125, 0.03 + 0.012 * k)
    elif bar == 10:
        for k in range(4):
            put(dry, kick, start + k * 0.5, 0.45 if k else 1.05)
            put(dry, open_hat, start + k * 0.5 + 0.25, 0.06)
        for beat in (0.5, 1.5):
            put(dry, clap, start + beat, 0.22)


def play_melody(bar, start, notes):
    for k, note in enumerate(notes):
        if note is None:
            continue
        string, at, pan = pluck(note, 1.6, 0.6), start + k * 0.25, (-0.25, 0.25)[k % 2]
        put(dry, string, at, 0.20 if bar in FULL else 0.22, pan)
        put(wet, string, at, 0.12, -pan)
        if bar in FULL:
            put(wet, bell(note, 0.7), at, 0.035, pan)


def play_party_scene():
    for i in range(4):
        put(dry, whoosh(0.4, 0.4), i * 0.07 - 0.12, 0.16, (-0.6, 0.6)[i % 2])
        put(dry, bell([81, 83, 86, 88][i], 0.5), 1.0 + i * 0.06, 0.06, 0.2 * i - 0.3)
        put(dry, clap, 1 + i * 0.06, 0.05)
    put(dry, impact(1.0), 0, 0.35)
    put(dry, whoosh(0.55, 0.7), 1.75, 0.17)
    put(dry, impact(0.8), 3.25, 0.3)  # the first DPS figure lands
    put(dry, bell(74, 0.8), 3.25, 0.07)
    for i in range(7):  # the turns trade places
        put(dry, band(clap, 1500), 4.05 + i * 0.07, 0.10, (-0.5, 0.5)[i % 2])
    t = times(1.9)
    rise = band(noise(t), 900, 9000) * (t / 1.9) ** 2.6
    put(dry, rise, 4.05, 0.20)
    put(wet, rise, 4.05, 0.06)
    phase = 2 * np.pi * np.cumsum(220 * 2 ** (t / 1.9 * 2)) / RATE
    put(dry, band(np.sin(phase) + 0.3 * np.sin(2 * phase), 200) * (t / 1.9) ** 2, 4.05, 0.06)
    put(dry, impact(2.2), 6, 0.72)  # the drop
    put(wet, impact(1.0), 6, 0.14)
    t = times(2.4)
    put(wet, band(noise(t) * np.exp(-t * 2.2), 4000), 6, 0.10)


def play_app_scenes(tried):
    scale = [74, 76, 78, 81, 83, 86, 88, 90, 93]
    for n in range(1, len(tried)):  # one note for every rotation tried
        at = 7.6 + n / 60
        if tried[n] > tried[n - 1] and 8.1 < at < 11.9:
            put(dry, bell(scale[tried[n] // 5 % 9], 0.18), at, 0.022, np.sin(tried[n]) * 0.6)
    crit = bell(93, 1.6) + 0.6 * bell(98, 1.6) + 0.5 * bell(86, 1.6)
    put(dry, crit, 14, 0.11)
    put(wet, crit, 14, 0.10)
    put(dry, impact(1.2), 14, 0.34)


def play_fight(audit):
    click = band(clap, 2500)[: int(0.05 * RATE)]
    notes = [71, 74, 78, 81, 83, 86, 90]
    peak = max(row["recorded"] or 0 for row in audit["rows"])
    for row in audit["rows"]:
        if not row["recorded"]:
            continue
        at, share = 16.6 + row["t"] / audit["duration"] * 3.1, row["recorded"] / peak
        put(dry, click, at, 0.012 + 0.02 * share**0.5, -0.4)
        if share > 0.14:
            note = notes[min(6, int(share**0.6 * 7))]
            put(dry, pluck(note, 0.9, 0.7), at, 0.05 + 0.13 * share, 0.2)
            put(wet, pluck(note, 0.6), at, 0.05)
    t = times(0.9)
    put(dry, band(noise(t), 900, 8000) * (t / 0.9) ** 2.5, 19.1, 0.12)
    put(dry, impact(1.8), 20, 0.6)
    put(wet, bell(86, 1.2) + bell(81, 1.2), 20, 0.09)


def master():
    duck = np.ones(SAMPLES)
    t = times(0.34)
    for bar in FULL:
        for k in range(4):
            i = int((bar * 2 + k * 0.5) * RATE)
            duck[i : i + len(t)] = 0.25 + 0.75 * (t / 0.34) ** 1.3
    t = times(2.2)
    room = band(rng.normal(size=(len(t), 2)) * np.exp(-t * 3.1)[:, None], 250, 6500, 1)
    room /= np.sqrt((room**2).sum(0))
    n = SAMPLES + len(room)
    echo = np.fft.irfft(np.fft.rfft(wet, n, axis=0) * np.fft.rfft(room, n, axis=0), n, axis=0)[:SAMPLES]
    mix = band(dry + ducked * duck[:, None] + echo * 1.1, 28, None, 1)
    breath = np.ones(SAMPLES)  # a short silence before the drop
    breath[int(5.86 * RATE) : int(5.985 * RATE)] = 0.12
    mix *= np.convolve(breath, np.ones(240) / 240, "same")[:, None]
    mix = np.tanh(mix * 1.25)[: int(LENGTH * RATE)]
    fade = int(1.1 * RATE)
    mix[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 1.5
    return mix / np.abs(mix).max() * 0.94


def main(work):
    audit = json.loads((work / "data.json").read_text())["audit"]
    tried = json.loads((work / "en/footage.json").read_text())["tried"]
    for bar, (root, chord) in enumerate(BARS):
        play_chord(bar, bar * 2.0, root, chord)
        play_drums(bar, bar * 2.0)
        play_melody(bar, bar * 2.0, MELODY.get(bar, []))
    play_party_scene()
    play_app_scenes(tried)
    play_fight(audit)
    for start in (8, 12, 16, 22):
        put(dry, whoosh(0.62, 0.5), start - 0.32, 0.30)
        put(dry, impact(1.0), start, 0.28)
    put(dry, whoosh(0.4, 0.4), 22.7, 0.10)  # the address slides in
    put(dry, clap, 22.75, 0.10)
    with wave.open(str(work / "soundtrack.wav"), "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes((master() * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    main(Path(sys.argv[1]))
