# Wycieczki Krajoznawcze

Interaktywna mapa miejsc w Polsce, które warto zobaczyć: przyroda, ruiny, sacrum, legendy, przemysł i dziwne muzea. Kuratoruje Tomek. Miejsca odwiedzone świecą, pozostałe czekają na odkrycie.

Strona: https://tomaszdubiel666-gif.github.io/wycieczki/

## Jak dodawać i zmieniać miejsca

Najprościej przez czat z Claude: „dodaj na mapę te miejsca”, „oznacz Krzyżtopór jako odkryty, ocena 4, notatka: …”. Claude zmienia plik `data/miejsca.json` i wypycha zmianę, a strona aktualizuje się sama po około minucie.

Każde miejsce w `data/miejsca.json` ma pola:

| Pole | Co to jest |
|---|---|
| `id` | krótka nazwa do adresu strony, bez polskich znaków |
| `nazwa`, `miejscowosc` | to, co widać na karcie |
| `wsp` | współrzędne: `[szerokość, długość]` |
| `typ` | główny typ, decyduje o ikonie (lista w `data/kategorie.json`) |
| `dodatkowe` | dodatkowe oznaczenia, np. `["legenda"]` |
| `status` | `odkryte` albo `do-odkrycia` |
| `odkryte` | kiedy, np. `XI 2026` |
| `opis` | krótki opis |
| `ocena` | 1–5 albo `null` |
| `notatka` | Twoja notatka, może być pusta |
| `mapy` | link do wizytówki w Google Maps |
| `zdjecia` | własne zdjęcia (opcjonalne), patrz niżej |

Województwo każde miejsce dostaje automatycznie ze współrzędnych.

## Własne zdjęcia

Wyślij zdjęcia Claude w czacie z nazwą miejsca. Claude uruchamia:

```
python3 narzedzia/dodaj_zdjecia.py <id-miejsca> zdjecie1.jpg "zdjecie2.jpg=Podpis"
```

Skrypt zmniejsza zdjęcia do 2000 px, zapisuje je jako WebP z miniaturą i **usuwa metadane, w tym lokalizację GPS**. Pliki lądują w `zdjecia/<id-miejsca>/`, a wpis w polu `zdjecia` miejsca. Na karcie pojawiają się miniatury, a po kliknięciu galeria na cały ekran.

Strona i repozytorium są publiczne, więc zdjęcia też. Jedno zdjęcie to około 200–300 KB. GitHub Pages dobrze znosi repozytorium do około 1 GB, czyli kilka tysięcy zdjęć. Przy większej liczbie zdjęcia trzeba będzie przenieść do osobnego magazynu (np. Cloudflare R2).

## Jak działa mapa

- Z daleka widać województwa z licznikami odkrytych miejsc.
- Po wybraniu województwa mapa przybliża się do niego, a reszta kraju jest przygaszona. Przesuwać i oddalać można tylko w obrębie tego widoku. Kliknięcie sąsiedniego województwa, przy dowolnym przybliżeniu, przenosi na nie.
- Podświetlana granica pochodzi z `data/wojewodztwa-kontur.geojson`: uproszczonej i zaokrąglonej wersji granic.

## Z czego to jest zrobione

- Strona statyczna na GitHub Pages, bez serwera i bez opłat.
- Mapa: [MapLibre GL JS](https://maplibre.org) (licencja BSD) z kafelkami [OpenFreeMap](https://openfreemap.org) i danymi © [OpenStreetMap](https://www.openstreetmap.org/copyright).
- Granice województw: Państwowy Rejestr Granic (GUGiK), w wersji uproszczonej z [polska-geojson](https://github.com/ppatrzyk/polska-geojson) (MIT).
- Kroje: Space Grotesk i IBM Plex Mono (Google Fonts).

Strona jest publiczna: każdy, kto ma link, może ją zobaczyć.
