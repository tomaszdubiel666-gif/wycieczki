#!/usr/bin/env python3
"""Rysuje obrys województw do podświetlenia: prawdziwa granica, tylko narożniki zaokrąglone.

Bierze data/wojewodztwa.geojson i zapisuje data/wojewodztwa-kontur.geojson.
Każdy wierzchołek, w którym granica skręca o więcej niż MIN_TURN stopni, zamienia na łuk
o promieniu do RADIUS metrów (nie dłuższy niż połowa sąsiednich odcinków). Proste odcinki
zostają proste, a wspólne granice sąsiadów wychodzą identyczne, bo nic nie jest upraszczane.
"""
import json
import math
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RADIUS = 900
MIN_TURN = 18
K = math.cos(math.radians(52))
MX, MY = 111320 * K, 110540


def fillet(ring):
    pts = [(x * MX, y * MY) for x, y in ring[:-1]]
    out = []
    n_pts = len(pts)
    for i in range(n_pts):
        p, v, n = pts[i - 1], pts[i], pts[(i + 1) % n_pts]
        ax, ay, bx, by = p[0] - v[0], p[1] - v[1], n[0] - v[0], n[1] - v[1]
        la, lb = math.hypot(ax, ay), math.hypot(bx, by)
        if la == 0 or lb == 0:
            continue
        th = math.acos(max(-1, min(1, (ax * bx + ay * by) / (la * lb))))
        turn = math.pi - th
        if math.degrees(turn) < MIN_TURN or th < 1e-3:
            out.append(v)
            continue
        t = min(RADIUS / math.tan(th / 2), 0.5 * la, 0.5 * lb)
        t1 = (v[0] + ax / la * t, v[1] + ay / la * t)
        t2 = (v[0] + bx / lb * t, v[1] + by / lb * t)
        steps = max(2, math.ceil(math.degrees(turn) / 22))
        for k in range(steps + 1):
            s = k / steps
            out.append(((1 - s) ** 2 * t1[0] + 2 * (1 - s) * s * v[0] + s * s * t2[0],
                        (1 - s) ** 2 * t1[1] + 2 * (1 - s) * s * v[1] + s * s * t2[1]))
    res = [[round(x / MX, 4), round(y / MY, 4)] for x, y in out]
    ded = [res[0]]
    for q in res[1:]:
        if q != ded[-1]:
            ded.append(q)
    ded.append(ded[0])
    return ded


def main():
    src = json.load(open(os.path.join(ROOT, 'data', 'wojewodztwa.geojson'), encoding='utf-8'))
    feats = []
    for f in src['features']:
        g = f['geometry']
        polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
        out = [[fillet(r) for r in poly] for poly in polys]
        geom = {'type': 'Polygon', 'coordinates': out[0]} if len(out) == 1 else {'type': 'MultiPolygon', 'coordinates': out}
        feats.append({'type': 'Feature', 'properties': {'slug': f['properties']['slug'], 'nazwa': f['properties']['nazwa']}, 'geometry': geom})
    path = os.path.join(ROOT, 'data', 'wojewodztwa-kontur.geojson')
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump({'type': 'FeatureCollection', 'features': feats}, fh, separators=(',', ':'))
    print(path, os.path.getsize(path), 'B')


if __name__ == '__main__':
    main()
