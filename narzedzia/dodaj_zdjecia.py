#!/usr/bin/env python3
"""Dodaje zdjęcia do miejsca na mapie.

Użycie (z głównego folderu repozytorium):
    python3 narzedzia/dodaj_zdjecia.py <id-miejsca> zdjecie1.jpg zdjecie2.heic ...
    python3 narzedzia/dodaj_zdjecia.py lysica IMG_1234.jpg "IMG_1240.jpg=Gołoborze o świcie"

Podpis można dopisać po znaku „=”.

Co robi z każdym zdjęciem:
- obraca je zgodnie z orientacją z aparatu,
- zmniejsza do 2000 px po dłuższym boku i zapisuje jako WebP (jakość 82),
- robi miniaturę 640 px,
- zapisuje bez metadanych EXIF, czyli bez lokalizacji GPS, modelu telefonu i daty,
- dopisuje zdjęcie do pola "zdjecia" danego miejsca w data/miejsca.json.

Pliki trafiają do zdjecia/<id-miejsca>/01.webp, 01-m.webp, 02.webp ...
Wymaga Pillow (pip install pillow). Zdjęcia HEIC z iPhone'a wymagają też pillow-heif.
"""
import json
import os
import re
import sys

from PIL import Image, ImageOps

try:
    import pillow_heif  # type: ignore
    pillow_heif.register_heif_opener()
except ImportError:
    pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data', 'miejsca.json')
FULL_EDGE = 2000
MINI_EDGE = 640


def save_webp(img, path, edge, quality):
    im = img.copy()
    im.thumbnail((edge, edge), Image.LANCZOS)
    im.save(path, 'WEBP', quality=quality, method=6)  # no exif= argument, so no metadata is written
    return im.size


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    place_id, items = sys.argv[1], sys.argv[2:]
    with open(DATA, encoding='utf-8') as f:
        data = json.load(f)
    place = next((m for m in data['miejsca'] if m['id'] == place_id), None)
    if not place:
        sys.exit('Nie ma miejsca o id „%s” w data/miejsca.json' % place_id)

    folder = os.path.join(ROOT, 'zdjecia', place_id)
    os.makedirs(folder, exist_ok=True)
    taken = [int(m.group(1)) for n in os.listdir(folder) for m in [re.match(r'(\d+)\.webp$', n)] if m]
    nr = max(taken, default=0)
    photos = place.setdefault('zdjecia', [])

    for item in items:
        path, _, caption = item.partition('=')
        img = ImageOps.exif_transpose(Image.open(path))
        if img.mode not in ('RGB', 'RGBA'):
            img = img.convert('RGB')
        nr += 1
        name = '%02d' % nr
        w, h = save_webp(img, os.path.join(folder, name + '.webp'), FULL_EDGE, 82)
        save_webp(img, os.path.join(folder, name + '-m.webp'), MINI_EDGE, 76)
        photos.append({
            'plik': 'zdjecia/%s/%s.webp' % (place_id, name),
            'mini': 'zdjecia/%s/%s-m.webp' % (place_id, name),
            'w': w, 'h': h,
            'podpis': caption.strip(),
        })
        print('dodane:', photos[-1]['plik'], '%dx%d' % (w, h))

    with open(DATA, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print('Razem zdjęć przy „%s”: %d' % (place['nazwa'], len(photos)))


if __name__ == '__main__':
    main()
