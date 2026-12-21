"""Dojścia piesze i trasy z OpenStreetMap.

Dla każdego miejsca: od najbliższego punktu, do którego da się dojechać autem
(parking albo koniec publicznej drogi), wyznacza najkrótsze dojście pieszo po
drogach i ścieżkach z OSM (z preferencją znakowanych szlaków), liczy kilometry,
podejście (wysokości z EU-DEM przez opentopodata.org) i czas. Zapisuje dojście,
gdy w jedną stronę idzie się dłużej niż PROG_MIN minut.

Trasy (górskie i spacerowe) opisuje data/trasy-definicje.json; skrypt dorysowuje
ich przebieg po wskazanym szlaku.

Wynik: data/trasy.json. Pobrane dane OSM lądują w pamięci podręcznej
(narzedzia/.osm-cache), więc ponowne uruchomienie jest szybkie.

    python3 narzedzia/trasy.py swietokrzyskie-latest.osm.pbf   # miejsca z tego województwa (nazwa pliku = województwo)
    python3 narzedzia/trasy.py region.osm.pbf lysica    # tylko wskazane miejsca / trasy
    (bez pliku .pbf skrypt pyta serwer Overpass)
"""
import json, math, os, sys, time, urllib.parse, urllib.request
import heapq

import networkx as nx
from shapely.geometry import LineString

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'narzedzia', '.osm-cache')
OVERPASS = 'https://overpass.kumi.systems/api/interpreter'
ELEV = 'https://api.opentopodata.org/v1/eudem25m'
PROMIEN = 5000          # m wokół miejsca
PROG_MIN = 15           # dojście pokazujemy powyżej tylu minut w jedną stronę
SNAP_MAX = 300          # m od miejsca do najbliższej ścieżki
PARKING_ZAPAS = 500     # parking może być tyle metrów dalej niż koniec drogi i i tak wygrywa

WALK = {'footway', 'path', 'track', 'steps', 'pedestrian', 'bridleway', 'cycleway', 'service', 'unclassified',
        'residential', 'tertiary', 'secondary', 'primary', 'living_street', 'road', 'trunk', 'tertiary_link',
        'secondary_link', 'primary_link'}
CAR = {'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'road',
       'tertiary_link', 'secondary_link', 'primary_link', 'service'}
KOSZT = {'trunk': 4, 'primary': 3, 'primary_link': 3, 'secondary': 2, 'secondary_link': 2, 'tertiary': 1.4}
NIE = {'no', 'private'}
KOLORY = {'red': 'czerwony', 'blue': 'niebieski', 'green': 'zielony', 'yellow': 'żółty', 'black': 'czarny'}


def hav(a, b):
    """distance in metres between (lat, lng) pairs"""
    r = 6371000
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


class Local:
    """Whole-region OSM extract (.osm.pbf from Geofabrik) read once, then cut into small areas like Overpass would."""
    def __init__(self, path):
        import osmium
        import numpy as np
        hw_re = WALK
        ways, rels, extra = [], [], []

        class H(osmium.SimpleHandler):
            def node(self, n):
                t = n.tags
                if t.get('amenity') == 'parking' or ('place' in t and t.get('name')):
                    extra.append({'type': 'node', 'id': n.id, 'lat': n.location.lat, 'lon': n.location.lon, 'tags': dict(t)})

            def way(self, w):
                t = w.tags
                hw = t.get('highway')
                if hw in hw_re or t.get('amenity') == 'parking':
                    try:
                        pts = [(nd.ref, nd.lat, nd.lon) for nd in w.nodes]
                    except osmium.InvalidLocationError:
                        pts = [(nd.ref, nd.lat, nd.lon) for nd in w.nodes if nd.location.valid()]
                    if len(pts) < 2 and hw:
                        return
                    if t.get('amenity') == 'parking' and not hw:
                        la = sum(p[1] for p in pts) / len(pts); lo = sum(p[2] for p in pts) / len(pts)
                        extra.append({'type': 'way', 'id': w.id, 'center': {'lat': la, 'lon': lo}, 'tags': dict(t)})
                    else:
                        ways.append((w.id, {k: v for k, v in t if k in KEEP}, pts))

            def relation(self, r):
                if r.tags.get('route') in ('hiking', 'foot'):
                    rels.append({'type': 'relation', 'id': r.id, 'tags': dict(r.tags),
                                 'members': [{'type': 'way', 'ref': m.ref} for m in r.members if m.type == 'w']})

        H().apply_file(path, locations=True)
        self.ways, self.rels, self.extra = ways, rels, extra
        self.bb = np.array([[min(p[1] for p in w[2]), min(p[2] for p in w[2]), max(p[1] for p in w[2]), max(p[2] for p in w[2])] for w in ways])
        print('OSM: %d dróg i ścieżek, %d szlaków, %d parkingów i miejscowości' % (len(ways), len(rels), len(extra)))

    def area(self, s, w, n, e):
        b = self.bb
        idx = ((b[:, 2] >= s) & (b[:, 0] <= n) & (b[:, 3] >= w) & (b[:, 1] <= e)).nonzero()[0]
        els, seen, wid = [], set(), set()
        for i in idx:
            way_id, tags, pts = self.ways[i]
            wid.add(way_id)
            els.append({'type': 'way', 'id': way_id, 'tags': tags, 'nodes': [p[0] for p in pts]})
            for ref, la, lo in pts:
                if ref not in seen:
                    seen.add(ref)
                    els.append({'type': 'node', 'id': ref, 'lat': la, 'lon': lo})
        for r in self.rels:
            if any(m['ref'] in wid for m in r['members']):
                els.append(r)
        for x in self.extra:
            la, lo = (x['lat'], x['lon']) if 'lat' in x else (x['center']['lat'], x['center']['lon'])
            if s <= la <= n and w <= lo <= e:
                els.append(x)
        return {'elements': els}


HW = {}
LOOPS = True
KEEP = {'highway', 'access', 'foot', 'motor_vehicle', 'motorcar', 'service', 'name', 'tracktype'}
LOCAL = None


def around_box(lat, lng, r):
    dlat = r / 111320
    dlng = r / (111320 * math.cos(math.radians(lat)))
    return lat - dlat, lng - dlng, lat + dlat, lng + dlng


def overpass(key, query):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, key + '.json')
    if os.path.exists(path):
        return json.load(open(path))
    for attempt in range(4):
        try:
            body = urllib.parse.urlencode({'data': query}).encode()
            with urllib.request.urlopen(urllib.request.Request(OVERPASS, body), timeout=180) as r:
                d = json.load(r)
            json.dump(d, open(path, 'w'))
            time.sleep(1.5)
            return d
        except Exception as e:  # busy server: wait and retry
            print('  overpass:', e, '- ponawiam')
            time.sleep(10 * (attempt + 1))
    raise RuntimeError('Overpass nie odpowiada')


def query_around(lat, lng, r):
    a = 'around:%d,%f,%f' % (r, lat, lng)
    return _query(a)


def query_bbox(s, w, n, e):
    return _query('%f,%f,%f,%f' % (s, w, n, e))


def _query(area):
    hw = '|'.join(sorted(WALK))
    return f"""[out:json][timeout:170];
way({area})[highway~"^({hw})$"]->.w;
.w out body; .w >; out skel qt;
rel(bw.w)[route~"^(hiking|foot)$"]; out body;
nwr({area})[amenity=parking]; out center tags;
node({area})[place~"^(city|town|village|hamlet|suburb|isolated_dwelling)$"]; out body;"""


def build(d):
    nodes, ways, rels, parkings, places = {}, [], [], [], []
    for e in d['elements']:
        t = e['type']
        tags = e.get('tags', {})
        if t == 'node' and 'lat' in e and not tags:
            nodes[e['id']] = (e['lat'], e['lon'])
        elif t == 'way' and 'highway' in tags:
            ways.append(e)
        elif t == 'relation' and tags.get('route') in ('hiking', 'foot'):
            rels.append(e)
        elif tags.get('amenity') == 'parking':
            c = (e['lat'], e['lon']) if 'lat' in e else (e['center']['lat'], e['center']['lon'])
            if tags.get('access') not in NIE:
                parkings.append((c, tags.get('name')))
        elif t == 'node' and 'place' in tags:
            places.append(((e['lat'], e['lon']), tags.get('name'), tags['place']))
        if t == 'node' and 'lat' in e:
            nodes.setdefault(e['id'], (e['lat'], e['lon']))
    trail = {}
    for r in rels:
        sym = r['tags'].get('osmc:symbol', '')
        parts = sym.split(':')
        # only PTTK-style waymarks (colour stripe on white); pilgrim and cycling routes don't count as a trail colour
        col = KOLORY.get(parts[0]) if len(parts) > 2 and parts[1] == 'white' else None
        for m in r.get('members', []):
            if m['type'] == 'way':
                trail.setdefault(m['ref'], set()).add((col, r['tags'].get('name', '')))
    G = nx.Graph()
    car = set()
    HW.clear()
    HW.update({w['id']: w['tags']['highway'] for w in ways})
    for w in ways:
        tg = w['tags']
        hw = tg['highway']
        if tg.get('access') in NIE and tg.get('foot') not in ('yes', 'designated'):
            continue
        if tg.get('foot') == 'no':
            continue
        k = KOSZT.get(hw, 1.0)
        tr = trail.get(w['id'])
        if tr:
            k *= 0.8
        is_car = hw in CAR and tg.get('access') not in ('no', 'private', 'forestry', 'agricultural', 'destination') \
            and tg.get('motor_vehicle') not in ('no', 'private', 'forestry', 'agricultural') \
            and tg.get('motorcar') not in ('no', 'private') and tg.get('service') not in ('driveway', 'emergency_access')
        ids = [n for n in w['nodes'] if n in nodes]
        for a, b in zip(ids, ids[1:]):
            dist = hav(nodes[a], nodes[b])
            G.add_edge(a, b, d=dist, w=dist * k, way=w['id'])
        if is_car:
            car.update(ids)
    return G, nodes, car, trail, parkings, places


_IDX = {}


def nearest(G, nodes, pt, pool=None):
    import numpy as np
    key = (id(G), id(pool))
    hit = _IDX.get(key)
    if hit is None or hit[0] is not G or hit[1] is not pool:   # ids of freed objects get reused
        ids = list(pool if pool is not None else G.nodes)
        arr = np.array([nodes[n] for n in ids])
        if len(_IDX) > 4:
            _IDX.clear()
        _IDX[key] = hit = (G, pool, ids, arr)
    _, _, ids, arr = hit
    k = math.cos(math.radians(pt[0]))
    d2 = (arr[:, 0] - pt[0]) ** 2 + ((arr[:, 1] - pt[1]) * k) ** 2
    i = int(d2.argmin())
    return ids[i], hav(nodes[ids[i]], pt)


def settlement(places, pt):
    best = None
    for c, name, kind in places:
        if not name:
            continue
        dd = hav(c, pt) * (0.6 if kind in ('town', 'city') else 1)
        if best is None or dd < best[0]:
            best = (dd, name)
    return best[1] if best else None


def elevations(pts):
    out = []
    for i in range(0, len(pts), 100):
        chunk = pts[i:i + 100]
        q = '|'.join('%.5f,%.5f' % p for p in chunk)
        for attempt in range(4):
            try:
                with urllib.request.urlopen(ELEV + '?locations=' + q, timeout=60) as r:
                    res = json.load(r)['results']
                out += [x['elevation'] or 0 for x in res]
                break
            except Exception as e:
                print('  wysokości:', e, '- ponawiam')
                time.sleep(3)
        else:
            raise RuntimeError('brak wysokości')
        time.sleep(1.1)
    return out


def resample(coords, step=40):
    """coords (lat, lng) -> points every `step` metres"""
    out = [coords[0]]
    carry = 0
    for a, b in zip(coords, coords[1:]):
        seg = hav(a, b)
        pos = step - carry
        while pos < seg:
            t = pos / seg
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            pos += step
        carry = (carry + seg) % step
    out.append(coords[-1])
    return out


def climb(elev):
    """ascent and descent with 4 m hysteresis against DEM noise"""
    up = down = 0
    ref = elev[0]
    for z in elev[1:]:
        if z - ref >= 4:
            up += z - ref; ref = z
        elif ref - z >= 4:
            down += ref - z; ref = z
    return up, down


def minutes(m, up, down):
    # 4 km/h on the flat, +10 min per 100 m of ascent, +3 min per 100 m of descent
    return m / 1000 / 4 * 60 + up / 100 * 10 + down / 100 * 3


def describe(G, path, nodes, trail):
    coords = [nodes[n] for n in path]
    m = sum(G[a][b]['d'] for a, b in zip(path, path[1:]))
    tr = {}
    for a, b in zip(path, path[1:]):
        for col, name in trail.get(G[a][b]['way'], ()):
            if col:
                tr[col] = tr.get(col, 0) + G[a][b]['d']
    szlaki = [c for c, v in sorted(tr.items(), key=lambda x: -x[1]) if v > 0.25 * m]
    return coords, m, szlaki


def chaikin(pts, n):
    """rounds the corners of the drawn line; distances and times use the raw line"""
    for _ in range(n):
        out = [pts[0]]
        for a, b in zip(pts, pts[1:]):
            out += [(0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]), (0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1])]
        out.append(pts[-1])
        pts = out
    return pts


ROAD = {'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'road',
        'tertiary_link', 'secondary_link', 'primary_link'}


def loop_back(G, ways_hw, path, start, trail):
    """A different way back from the place to the car, on paths rather than roads, if a sensible one exists."""
    used = set(frozenset(e) for e in zip(path, path[1:]))
    there = sum(G[a][b]['d'] for a, b in zip(path, path[1:]))

    def w(a, b, data):
        k = 6 if frozenset((a, b)) in used else 1
        if ways_hw.get(data['way']) in ROAD:
            k *= 2.5
        if data['way'] not in trail:
            k *= 3          # a real loop follows waymarked routes
        return data['w'] * k
    try:
        back = nx.shortest_path(G, path[-1], start, weight=w)
    except nx.NetworkXNoPath:
        return None
    segs = list(zip(back, back[1:]))
    total = sum(G[a][b]['d'] for a, b in segs)
    shared = sum(G[a][b]['d'] for a, b in segs if frozenset((a, b)) in used)
    road = sum(G[a][b]['d'] for a, b in segs if ways_hw.get(G[a][b]['way']) in ROAD and frozenset((a, b)) not in used)
    marked = sum(G[a][b]['d'] for a, b in segs if G[a][b]['way'] in trail and frozenset((a, b)) not in used)
    if total > 1.8 * there or shared > 0.35 * total or road > 0.3 * total or total - shared < 300 \
            or marked < 0.7 * (total - shared):
        return None
    return back


def finish(coords, m, extra_pts=()):
    pts = resample(coords)
    z = elevations(pts)
    up, down = climb(z)
    line = LineString([(c[1], c[0]) for c in coords]).simplify(0.00003)
    pts2 = chaikin(list(line.coords), 2)
    return {
        'km': round(m / 1000, 1),
        'min': int(5 * round(minutes(m, up, down) / 5)) or 5,
        'gora': int(round(up / 10) * 10),
        'dol': int(round(down / 10) * 10),
        'wys': [int(round(min(z))), int(round(max(z)))],
        'linia': [[round(x, 5), round(y, 5)] for x, y in pts2],
    }


def approach(p, override=None):
    lat, lng = p['wsp']
    d = LOCAL.area(*around_box(lat, lng, PROMIEN)) if LOCAL else overpass('p-' + p['id'], query_around(lat, lng, PROMIEN))
    G, nodes, car, trail, parkings, places = build(d)
    if not G.number_of_nodes():
        return None, 'brak dróg w OSM'
    target, off = nearest(G, nodes, (lat, lng))
    if off > SNAP_MAX:
        return None, 'miejsce %d m od najbliższej ścieżki' % off
    dist, paths = nx.single_source_dijkstra(G, target, weight='w')
    road = min((n for n in car if n in dist), key=lambda n: dist[n], default=None)
    if road is None:
        return None, 'brak dojazdu w promieniu'
    start, label = road, None
    for c, name in parkings:
        pn, pd = nearest(G, nodes, c)
        if pd < 80 and pn in dist and dist[pn] <= dist[road] + PARKING_ZAPAS and (label is None or dist[pn] < dist[start]):
            start, label = pn, (name or 'Parking')
    walk = dist[start] + off
    if walk / 1000 / 4 * 60 < PROG_MIN * 0.6:      # far below threshold even with climbing: skip DEM
        return None, 'dojście %d m' % walk
    path = list(reversed(paths[start]))
    back = loop_back(G, HW, path, start, trail) if LOOPS and not override else None
    if back:
        path = path + back[1:]
    if override:  # hand-checked walk: through the given points, back by a different way
        def wt(a, b, data):
            return data['w'] * (0.5 if data['way'] in trail else 1)
        path, cur = [start], start
        for pt in override['przez']:
            nb, _ = nearest(G, nodes, tuple(pt))
            seg = nx.shortest_path(G, cur, nb, weight=wt)
            path += seg[1:]
            cur = nb
        back = None
        if override.get('petla'):
            used = set(frozenset(e) for e in zip(path, path[1:]))
            back = nx.shortest_path(G, cur, start, weight=lambda a, b, d: d['w'] * (6 if frozenset((a, b)) in used else 1))
            path += back[1:]
    out_path = list(reversed(paths[start])) if not override else None
    if out_path is not None:     # the one-way walk decides whether the place needs an approach at all
        oc, om, osz = describe(G, out_path, nodes, trail)
        if off > 15:
            oc, om = oc + [(lat, lng)], om + off
        one = finish(oc, om)
        if one['min'] <= PROG_MIN:
            return None, 'dojście %d min' % one['min']
        one['szlak'] = osz
    if back:
        coords, m, szlaki = describe(G, path, nodes, trail)
        info = finish(coords, m)
        info['szlak'] = szlaki
        info['petla'] = True
        if out_path is not None:
            info['tam'] = {'km': one['km'], 'min': one['min']}
    elif out_path is not None:
        info = one
    else:
        coords, m, szlaki = describe(G, path, nodes, trail)
        info = finish(coords, m)
        info['szlak'] = szlaki
    if override and override.get('opis'):
        info['opis'] = override['opis']
    s = nodes[start]
    wies = settlement(places, s)
    info.update({'start': [round(s[0], 5), round(s[1], 5)],
                 'start_nazwa': ', '.join(x for x in [label or 'Koniec drogi', wies] if x)})
    return info, None


def route(defn, miejsca):
    s, w, n, e = defn['bbox']
    d = LOCAL.area(s, w, n, e) if LOCAL else overpass('t-' + defn['id'], query_bbox(s, w, n, e))
    G, nodes, car, trail, parkings, places = build(d)
    pref = defn.get('szlak')
    if pref:  # strongly prefer the named trail colour
        for a, b, data in G.edges(data=True):
            if any(c == pref for c, _ in trail.get(data['way'], ())):
                data['w'] *= 0.25
    pts = [tuple(x) for x in defn['punkty']]
    path = []
    for a, b in zip(pts, pts[1:]):
        na, _ = nearest(G, nodes, a, car if a == pts[0] and defn.get('start_auto') else None)
        nb, _ = nearest(G, nodes, b)
        seg = nx.shortest_path(G, na, nb, weight='w')
        path += seg if not path else seg[1:]
    coords, m, szlaki = describe(G, path, nodes, trail)
    info = finish(coords, m)
    ls = [(c[1], c[0]) for c in coords]
    przez = []
    for p in miejsca:
        best = min(hav((p['wsp'][0], p['wsp'][1]), c) for c in coords)
        if best < 350:
            przez.append((min(range(len(coords)), key=lambda i: hav((p['wsp'][0], p['wsp'][1]), coords[i])), p['id']))
    st = nodes[path[0]]
    info.update({k: defn[k] for k in defn if k not in ('bbox', 'punkty', 'start_auto')})
    park = [(hav(c, st), name) for c, name in parkings if hav(c, st) < 200]
    label = (min(park)[1] or 'Parking') if park else 'Koniec drogi'
    info['start_nazwa'] = ', '.join(x for x in [label, settlement(places, st)] if x)
    info.update({'start': [round(st[0], 5), round(st[1], 5)], 'szlak': szlaki or ([pref] if pref else []),
                 'miejsca': [i for _, i in sorted(przez)]})
    return info


def region_of(pbf):
    """Voivodeship slug from the Geofabrik file name, e.g. swietokrzyskie-latest.osm.pbf -> swietokrzyskie."""
    from shapely.geometry import shape
    base = os.path.basename(pbf).lower()
    for f in json.load(open(os.path.join(ROOT, 'data', 'wojewodztwa.geojson')))['features']:
        slug = f['properties']['slug']
        if base.startswith(slug + '-') or base.startswith(slug + '.'):
            return slug, shape(f['geometry'])
    raise SystemExit('Nie rozpoznaję województwa z nazwy pliku %s (oczekuję np. swietokrzyskie-latest.osm.pbf)' % base)


def main(only, region=None):
    from shapely.geometry import Point
    miejsca = json.load(open(os.path.join(ROOT, 'data', 'miejsca.json')))['miejsca']
    if region:  # only places (and routes) inside the voivodeship the extract covers; others keep their data
        slug, poly = region
        miejsca_all = miejsca
        miejsca = [p for p in miejsca if poly.contains(Point(p['wsp'][1], p['wsp'][0]))]
        print('Województwo %s: %d miejsc' % (slug, len(miejsca)))
    alld = json.load(open(os.path.join(ROOT, 'data', 'trasy-definicje.json')))
    defs, overrides = alld['trasy'], alld.get('dojscia', {})
    out_path = os.path.join(ROOT, 'data', 'trasy.json')
    out = json.load(open(out_path)) if os.path.exists(out_path) else {'dojscia': {}, 'trasy': []}
    ids = {p['id'] for p in (miejsca_all if region else miejsca)}
    out['dojscia'] = {k: v for k, v in out['dojscia'].items() if k in ids}
    for p in miejsca:
        if only and p['id'] not in only:
            continue
        info, why = approach(p, overrides.get(p['id']))
        if info:
            out['dojscia'][p['id']] = info
            print('%-28s %4.1f km %3d min ↑%d  %s %s' % (p['id'], info['km'], info['min'], info['gora'], info['start_nazwa'], info['szlak']))
        else:
            out['dojscia'].pop(p['id'], None)
            print('%-28s — %s' % (p['id'], why))
    trasy = {t['id']: t for t in out['trasy']}
    for d in defs:
        if only and d['id'] not in only:
            continue
        if region and not region[1].contains(Point(d['punkty'][0][1], d['punkty'][0][0])):
            continue
        t = route(d, miejsca)
        trasy[d['id']] = t
        print('TRASA %-22s %4.1f km %3d min ↑%d ↓%d %s %s' % (d['id'], t['km'], t['min'], t['gora'], t['dol'], t['szlak'], t['miejsca']))
    out['trasy'] = [trasy[d['id']] for d in defs if d['id'] in trasy]
    with open(out_path, 'w') as f:
        f.write(json.dumps(out, ensure_ascii=False, separators=(',', ':')).replace('},"', '},\n"') + '\n')


if __name__ == '__main__':
    args = sys.argv[1:]
    pbf = [a for a in args if a.endswith('.pbf')]
    region = None
    if pbf:
        region = region_of(pbf[0])
        LOCAL = Local(pbf[0])
    main(set(a for a in args if not a.endswith('.pbf')), region)
