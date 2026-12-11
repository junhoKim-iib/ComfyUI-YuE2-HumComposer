"""Extract the score preview's fixed-velocity layer from MuseScore General SF3.

Usage: python tools/extract_score_instruments.py path/to/MuseScore_General.sf3
The original Ogg streams are copied losslessly, grouped by preset for local loading.
"""
import hashlib
import json
from pathlib import Path
import struct
import sys

PROGRAMS = {0: "piano", 4: "electricPiano", 19: "organ", 24: "guitar", 32: "bass",
            40: "violin", 42: "cello", 56: "trumpet", 71: "clarinet", 73: "flute"}
OUTPUT = Path(__file__).resolve().parents[1] / "web/assets/musescore-general"
VELOCITY = 80


def chunks(data):
    pos = 0
    while pos + 8 <= len(data):
        name, size = struct.unpack_from("<4sI", data, pos)
        yield name, data[pos + 8:pos + 8 + size]
        pos += 8 + size + size % 2


def extract(path):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != "5b85b6c2c61d10b2b91cddd41efcce7b25cd31c8271d511c73afafbef20b6fa3":
        raise ValueError("Expected the MuseScore General SF3 distributed in July 2020")
    lists = {v[:4]: dict(chunks(v[4:])) for k, v in chunks(data[12:]) if k == b"LIST"}
    streams = lists[b"sdta"][b"smpl"]

    def rows(tag, fmt):
        return list(struct.iter_unpack("<" + fmt, lists[b"pdta"][tag]))

    presets = rows(b"phdr", "20sHHHIII")
    instruments = rows(b"inst", "20sH")
    samples = rows(b"shdr", "20sIIIIIBbHH")

    def zones(bags, generators, first, last, target):
        common = {}
        for bag in range(first, last):
            zone = dict(generators[bags[bag][0]:bags[bag + 1][0]])
            if target not in zone:
                common = zone
                continue
            zone = common | zone
            velocity = zone.get(44, 0x7f00)
            if velocity & 255 <= VELOCITY <= velocity >> 8:
                yield zone

    pb, pg = rows(b"pbag", "HH"), rows(b"pgen", "Hh")
    ib, ig = rows(b"ibag", "HH"), rows(b"igen", "Hh")
    manifest = {}
    for index, (_, program, bank, bag, *_) in enumerate(presets[:-1]):
        if bank or program not in PROGRAMS:
            continue
        name = PROGRAMS[program]
        packed = bytearray()
        offsets = {}
        layers = []
        for preset in zones(pb, pg, bag, presets[index + 1][3], 41):
            inst = preset[41]
            for zone in zones(ib, ig, instruments[inst][1], instruments[inst + 1][1], 53):
                keys = [level.get(43, 0x7f00) for level in (zone, preset)]
                low, high = max(k & 255 for k in keys), min(k >> 8 for k in keys)
                if low > high:
                    continue
                sample = zone[53]
                _, start, end, loop_a, loop_b, hz, root, correction, _, _ = samples[sample]
                if sample not in offsets:
                    stream = streams[start:end]
                    assert stream.startswith(b"OggS")
                    offsets[sample] = [len(packed), len(stream)]
                    packed.extend(stream)

                def gen(op, default=0):
                    return zone.get(op, default) + preset.get(op, 0)

                def seconds(tc):
                    return round(2 ** (tc / 1200), 6)

                layers.append(dict(keys=[low, high], sample=offsets[sample],
                    root=zone.get(58, root), cents=gen(51) * 100 + gen(52) + correction,
                    offset=(gen(0) + gen(4) * 32768) / hz,
                    loop=[(loop_a + gen(2) + gen(45) * 32768) / hz,
                          (loop_b + gen(3) + gen(50) * 32768) / hz] if gen(54) & 1 else None,
                    pan=max(-1, min(1, gen(17) / 500)), gain=round(10 ** (-gen(48) / 200), 6),
                    attack=seconds(gen(34, -12000)), hold=seconds(gen(35, -12000)),
                    decay=seconds(gen(36, -12000)), sustain=round(10 ** (-gen(37) / 200), 6),
                    release=seconds(gen(38, -12000))))
        assert layers, name
        manifest[name] = layers
        (OUTPUT / (name + ".bin")).write_bytes(packed)
    assert set(manifest) == set(PROGRAMS.values())
    (OUTPUT / "instruments.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    extract(Path(sys.argv[1]))
