# Wycieczki Krajoznawcze

Interaktywna mapa miejsc w Polsce, które warto zobaczyć: przyroda, ruiny, sacrum, legendy, przemysł i dziwne muzea. Kuratoruje Tomek. Miejsca odwiedzone świecą, pozostałe czekają na odkrycie.

Strona: https://tomaszdubiel666-gif.github.io/wycieczki/

## Edycja na stronie

Przycisk z ołówkiem obok zakładek włącza tryb edycji. Potrzebny jest klucz dostępu z GitHuba (fine-grained personal access token) z dostępem tylko do repozytorium `wycieczki` i uprawnieniem **Contents: Read and write**. Klucz zostaje wyłącznie w przeglądarce, w której go wkleiłeś (localStorage). Nie trafia do repozytorium ani do kodu. Na każdym urządzeniu trzeba go wkleić osobno.

W trybie edycji:

- dwuklik na nazwie miejsca w liście albo na tytule karty zmienia nazwę (na telefonie: ołówek w karcie);
- dwuklik na nazwie kategorii w zakładce Kategorie zmienia nazwę kategorii;
- w karcie: główna kategoria (decyduje o ikonie) z listy, dodatkowe kategorie dodajesz przyciskiem „Dodaj kategorię” i usuwasz krzyżykiem;
- kliknięcie statusu przełącza odblokowane / nieodblokowane (w danych dalej `odkryte` / `do-odkrycia`) (data odkrycia ustawia się na bieżący miesiąc);
- „Dodaj zdjęcia” wgrywa zdjęcia: przeglądarka zmniejsza je do 2000 px, zapisuje jako WebP z miniaturą i usuwa metadane, w tym GPS; krzyżyk na miniaturze usuwa zdjęcie (drugie kliknięcie potwierdza).

Każda zmiana to osobny commit w repozytorium. Ty widzisz ją od razu, inni po około minucie, gdy GitHub Pages przebuduje stronę. W trybie edycji dane wczytują się prosto z repozytorium, więc odświeżenie strony nigdy nie pokaże starszej wersji.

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

- Z daleka widać same granice Polski i województw (bez nazw i bez sąsiednich krajów); nazwa i licznik pokazują się w dymku po najechaniu. Obrys po najechaniu rysuje się wokół województwa (limonkowy, gdy coś jest tam odblokowane, czerwony, gdy nic). Zoom (scroll, +/−) działa wszędzie, od całej Polski po maksymalne przybliżenie; to, jak blisko otwiera się kraj i województwo, ustawiają `HOME_BOOST` i `REGION_BOOST` w `assets/app.js`.
- Po wybraniu województwa mapa przybliża się do niego, a reszta kraju jest przygaszona. Przesuwać i oddalać można tylko w obrębie tego widoku. Kliknięcie sąsiedniego województwa, przy dowolnym przybliżeniu, przenosi na nie.
- Granice województw na mapie pochodzą z `data/wojewodztwa-kontur.geojson`: to prawdziwe granice, w których tylko ostre załamania mają zaokrąglone narożniki (promień około 900 m). Odcinki proste zostają nietknięte, a wspólne granice sąsiadów są identyczne. Plik powstaje skryptem `python3 narzedzia/kontur.py` z `data/wojewodztwa.geojson`.
- Miejsca, które z danego przybliżenia nachodziłyby na siebie, łączą się w kółko z liczbą. Przybliżenie albo kliknięcie kółka je rozdziela. Nazwy miejsc pokazują się tylko tam, gdzie mieszczą się bez zasłaniania innych ikon i nazw (próbują po prawej, lewej, nad i pod ikoną). Nazwę zawsze widać po najechaniu na miejsce i po jego wybraniu.

## Dojścia piesze i trasy

Jeśli do miejsca idzie się od samochodu dłużej niż 15 minut w jedną stronę, po jego wybraniu mapa pokazuje znak P (parking albo koniec publicznej drogi) i przerywaną ścieżkę. W karcie jest blok „Dojście pieszo”: kilometry, czas, podejście i kolor szlaku, a przycisk „Dojazd na start” prowadzi nawigację do P.

Jeśli da się wrócić inną drogą po wyznaczonych szlakach lub ścieżkach (PTTK, przyrodnicze, „Czas w Las”), dojście staje się pętlą. Pętle sprawdzone ręcznie, jak Zelejowa (wejście od zachodu, granią do Łąk, powrót dołem), są opisane w `data/trasy-definicje.json` w sekcji `dojscia` jako punkty, przez które trzeba przejść. Linie na mapie mają zaokrąglone narożniki.

Trasy (górskie i spacerowe) to osobne obiekty z własną kartą i listą miejsc po drodze. Na mapie widać tylko ikonę startu, a linia trasy pojawia się po kliknięciu. Opisuje je `data/trasy-definicje.json`: punkty, przez które trasa ma przejść, i preferowany kolor szlaku.

Wszystko liczy skrypt `narzedzia/trasy.py` z danych OpenStreetMap (paczka województwa z [Geofabrik](https://download.geofabrik.de/europe/poland.html)) i wysokości terenu EU-DEM ([opentopodata.org](https://www.opentopodata.org)). Czas: 4 km/h po płaskim, +10 min na każde 100 m podejścia, +3 min na 100 m zejścia. Wynik ląduje w `data/trasy.json`.

```
python3 narzedzia/trasy.py swietokrzyskie-latest.osm.pbf
```

## Klimat

`assets/klimat.js`: mgła wojny (gęsta nad nieodkrytym, znika nad województwami z odkrytymi miejscami i przy przybliżeniu), mgiełka od dołu, winieta, iskry nad odkrytymi miejscami i dźwięki syntezowane w przeglądarce (Web Audio, bez plików): dzwon z krótkim rozbłyskiem przy otwarciu odblokowanej karty, ciężki zamknięty zatrzask przy nieodblokowanej, powiew przy przelocie i zoomie, gong przy oznaczeniu „odkryte”, cichy dron w tle. Do tego latarka (mgła rzednie wokół kursora) i HUD na dole ekranu ze współrzędnymi kursora i wysokością n.p.m. (Mapzen Terrain Tiles z AWS, pobierane na bieżąco). Dwa przyciski obok „Cała Polska” włączają i wyłączają efekty i dron; wybór zapamiętuje przeglądarka. Ruch wyłącza się przy ustawieniu „ogranicz animacje”.

## Z czego to jest zrobione

- Strona statyczna na GitHub Pages, bez serwera i bez opłat.
- Mapa: [MapLibre GL JS](https://maplibre.org) (licencja BSD) z kafelkami [OpenFreeMap](https://openfreemap.org) i danymi © [OpenStreetMap](https://www.openstreetmap.org/copyright).
- Granice województw: Państwowy Rejestr Granic (GUGiK), w wersji uproszczonej z [polska-geojson](https://github.com/ppatrzyk/polska-geojson) (MIT).
- Szlaki i ścieżki: © współtwórcy [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL); wysokości: EU-DEM (Copernicus).
- Kroje: Cinzel (nagłówki), Space Grotesk i IBM Plex Mono (Google Fonts).

Strona jest publiczna: każdy, kto ma link, może ją zobaczyć.
