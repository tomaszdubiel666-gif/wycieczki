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
| `mapy` | link do wizytówki w Google Maps (tam są zdjęcia) |

Województwo każde miejsce dostaje automatycznie ze współrzędnych.

## Z czego to jest zrobione

- Strona statyczna na GitHub Pages, bez serwera i bez opłat.
- Mapa: [MapLibre GL JS](https://maplibre.org) (licencja BSD) z kafelkami [OpenFreeMap](https://openfreemap.org) i danymi © [OpenStreetMap](https://www.openstreetmap.org/copyright).
- Granice województw: Państwowy Rejestr Granic (GUGiK), w wersji uproszczonej z [polska-geojson](https://github.com/ppatrzyk/polska-geojson) (MIT).
- Kroje: Space Grotesk i IBM Plex Mono (Google Fonts).

Strona jest publiczna: każdy, kto ma link, może ją zobaczyć.
