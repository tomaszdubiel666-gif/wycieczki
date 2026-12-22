/* Wycieczki Krajoznawcze: mapa miejsc. Bez frameworków, bez kroku budowania. */
(function () {
  'use strict';

  var LIME = '#5BE38C';                  // unlocked (the name stays from the lime days)
  var ACC = '#F2F2EF';
  var GLOW_IN = -1;                      // which side of a ring is inside, for the inner glow                   // interface accent: routes, the P, selection
  var EMBER = '#F0473C';                 // locked
  var BG = '#0B0B0C';                 // locked: nothing unlocked there yet
  var STAN_COL = ['case', ['==', ['get', 'stan'], 'odkryte'], LIME, EMBER];
  var INK = '#0B0B0C';
  var POLAND = [[14.07, 48.98], [24.16, 54.86]];
  var WORLD = [[3, 42], [36, 61]];
  var TILES = 'https://tiles.openfreemap.org/planet';
  var FONTS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var PHONE = window.matchMedia('(max-width: 760px)');
  var TIER_MID = 7.4;
  var EMPTY = { type: 'FeatureCollection', features: [] };
  var REPO = { owner: 'tomaszdubiel666-gif', name: 'wycieczki', branch: 'main' };
  var RAW = 'https://raw.githubusercontent.com/' + REPO.owner + '/' + REPO.name + '/' + REPO.branch + '/';
  var TOKEN_KEY = 'wk-klucz-edycji';
  var ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  var ODK = ['==', ['get', 'status'], 'odkryte'];
  var PIN_LAYERS = ['pin-hot', 'cluster', 'pins', 'pin-labels', 'dots', 'walk-route'];

  var S = {
    places: [], byId: {}, types: {}, groups: [], groupById: {}, kat: null,
    woj: null, labels: null, wojList: [], wojBySlug: {},
    filter: { groups: [], types: [], status: 'all', stat: { 'odkryte': true, 'do-odkrycia': true } }, expanded: {},
    tab: 'woj', route: { name: 'home' },
    sheet: 1, hoverWoj: null, selWoj: null, hotId: null, ready: false, moveToken: 0,
    edit: false, saveQ: Promise.resolve(),
    routes: [], trasy: { dojscia: {}, trasy: [] }
  };

  function snd(name) { document.dispatchEvent(new CustomEvent('wk:sound', { detail: name })); }
  window.__wk = S;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function icon(typeId) {
    var t = S.types[typeId];
    return '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="' + (t ? t.d : '') + '"/></svg>';
  }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function stored(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function dur(ms) { return REDUCED ? 0 : ms; }

  /* ---------------- geometry ---------------- */

  function pointInRing(pt, ring) {
    var x = pt[0], y = pt[1], inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function polysOf(g) { return g.type === 'Polygon' ? [g.coordinates] : g.coordinates; }
  function inGeometry(pt, g) {
    return polysOf(g).some(function (poly) {
      if (!pointInRing(pt, poly[0])) return false;
      for (var h = 1; h < poly.length; h++) if (pointInRing(pt, poly[h])) return false;
      return true;
    });
  }
  function bboxOf(g) {
    var b = [180, 90, -180, -90];
    polysOf(g).forEach(function (p) { p[0].forEach(function (c) {
      if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1];
      if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1];
    }); });
    return [[b[0], b[1]], [b[2], b[3]]];
  }
  function ringArea(r) {
    var a = 0;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
    return a / 2;
  }

  /* ---------------- data ---------------- */

  function groupsOf(p) {
    var out = [];
    [p.typ].concat(p.dodatkowe || []).forEach(function (t) {
      var g = S.types[t] && S.types[t].grupa;
      if (g && out.indexOf(g) < 0) out.push(g);
    });
    return out;
  }
  S.filterVisible = function (p) { return visible(p); };
  function visible(p) {
    if (S.filter.status !== 'all' && p.status !== S.filter.status) return false;
    if (!S.filter.groups.length && !S.filter.types.length) return true;
    if (p._groups.some(function (g) { return S.filter.groups.indexOf(g) >= 0; })) return true;
    return [p.typ].concat(p.dodatkowe || []).some(function (t) { return S.filter.types.indexOf(t) >= 0; });
  }
  function allItems() { return S.places.concat(S.routes); }
  function hrefOf(id) { var p = S.byId[id]; return (p && p._route ? '#/trasa/' : '#/miejsce/') + id; }
  function walkOf(p) { return p && !p._route ? S.trasy.dojscia[p.id] : null; }
  function fmtMin(m) { return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : ''); }
  function fmtKm(k) { return String(k).replace('.', ','); }
  function lineBounds(coords) {
    var b = [[180, 90], [-180, -90]];
    coords.forEach(function (c) {
      b[0][0] = Math.min(b[0][0], c[0]); b[0][1] = Math.min(b[0][1], c[1]);
      b[1][0] = Math.max(b[1][0], c[0]); b[1][1] = Math.max(b[1][1], c[1]);
    });
    return b;
  }
  function placesIn(slug) {
    // order is fixed when data loads, so renaming or changing status never makes a row jump; a reload re-sorts
    return allItems().filter(function (p) { return p._woj === slug; }).sort(function (a, b) { return a._rank - b._rank; });
  }
  function stanOf(w) { return w.found ? 'odkryte' : (w.total ? 'miejsca' : 'puste'); }

  function initGeo(woj, labels) {
    S.woj = woj; S.labels = labels;
    woj.features.forEach(function (f) {
      var w = { slug: f.properties.slug, nazwa: f.properties.nazwa, bbox: bboxOf(f.geometry), geom: f.geometry, total: 0, found: 0 };
      S.wojList.push(w); S.wojBySlug[w.slug] = w;
    });
    labels.features.forEach(function (f) { f.properties.xy = f.geometry.coordinates.slice(); });
    S.wojList.sort(function (a, b) { return a.nazwa.localeCompare(b.nazwa, 'pl'); });
  }

  function enrich(p) {
    p._lngLat = [p.wsp[1], p.wsp[0]];
    p._groups = groupsOf(p);
    p._woj = null;
    for (var i = 0; i < S.wojList.length; i++) if (inGeometry(p._lngLat, S.wojList[i].geom)) { p._woj = S.wojList[i].slug; break; }
    S.byId[p.id] = p;
    return p;
  }

  function setData(miejsca, kat) {
    S.kat = kat;
    S.types = kat.typy;
    S.groups = kat.grupy;
    S.groupById = {};
    S.groups.forEach(function (g) { S.groupById[g.id] = g; });
    S.byId = {};
    S.places = miejsca.miejsca.map(enrich);
    S.routes = (S.trasy.trasy || []).map(function (t) {
      var r = Object.assign({}, t, { _route: true, typ: 'trasa-' + t.typ, dodatkowe: [], wsp: t.start, miejscowosc: t.start_nazwa });
      return enrich(r);
    });
    allItems().sort(function (a, b) {
      if (a.status !== b.status) return a.status === 'odkryte' ? -1 : 1;
      return a.nazwa.localeCompare(b.nazwa, 'pl');
    }).forEach(function (p, i) { p._rank = i; });
    recount();
    refreshPlaces();
  }

  function recount() {
    S.wojList.forEach(function (w) { w.total = 0; w.found = 0; });
    allItems().forEach(function (p) {
      if (!p._woj) return;
      var w = S.wojBySlug[p._woj];
      w.total++; if (p.status === 'odkryte') w.found++;
    });
    S.woj.features.forEach(function (f) { f.properties.stan = stanOf(S.wojBySlug[f.properties.slug]); });
    S.labels.features.forEach(function (f) {
      var w = S.wojBySlug[f.properties.slug], xy = f.properties.xy;
      f.properties.etykieta = f.properties.nazwa.toUpperCase();
      f.properties.licznik = w.total ? (w.found + ' / ' + w.total) : '';
      f.properties.stan = stanOf(w);
      // regions with places get their label just below their southern edge, off the pins
      f.geometry.coordinates = w.total ? [xy[0], w.bbox[0][1] - 0.06] : xy.slice();
    });
    if (S.ready) {
      map.getSource('woj').setData(S.woj);
      map.getSource('wojLabels').setData(S.labels);
    }
    document.dispatchEvent(new CustomEvent('wk:regions'));
  }

  function placesFC() {
    return { type: 'FeatureCollection', features: allItems().filter(visible).map(function (p) {
      var on = p.status === 'odkryte';
      return { type: 'Feature', geometry: { type: 'Point', coordinates: p._lngLat },
        properties: { id: p.id, nazwa: p.nazwa, status: p.status, icon: 'ico-' + p.typ + '-' + (on ? 'on' : 'off'), sort: on ? 0 : 1 } };
    }) };
  }
  function refreshPlaces() {
    if (!S.ready) return;
    var fc = placesFC();
    map.getSource('pts').setData(fc);
    map.getSource('pts-dots').setData(fc);
  }
  /* the selected place's walking approach, or the selected route, drawn with its car start */
  function refreshWalk() {
    if (!S.ready) return;
    var p = S.route.name === 'place' ? S.byId[S.route.id] : null, w = walkOf(p), fs = [];
    var line = p && p._route ? p.linia : w ? w.linia : null;
    var start = p && p._route ? p.start : w ? w.start : null;
    if (line) fs.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: line }, properties: { kind: p._route ? 'route' : 'walk' } });
    if (start) fs.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [start[1], start[0]] }, properties: { kind: 'start' } });
    map.getSource('walk').setData({ type: 'FeatureCollection', features: fs });
  }

  /* ---------------- map style ---------------- */

  /* Poland as one coarse shape: names of towns and cities outside it are not drawn */
  var plShape = null;
  function inPoland() {
    if (!plShape) {
      var polys = [];
      S.woj.features.forEach(function (f) {
        polysOf(f.geometry).forEach(function (poly) {
          var ring = poly[0].filter(function (c, i, a) { return i % 6 === 0 || i === a.length - 1; });
          if (ring.length > 3) polys.push([ring]);
        });
      });
      plShape = { type: 'MultiPolygon', coordinates: polys };
    }
    return ['within', plShape];
  }
  /* every voivodeship border as separate lines, so a gradient can run along each of them */
  function wojLines() {
    var fs = [];
    S.woj.features.forEach(function (f) {
      polysOf(f.geometry).forEach(function (poly) {
        fs.push({ type: 'Feature', properties: { slug: f.properties.slug, dir: ringArea(poly[0]) > 0 ? 1 : -1 }, geometry: { type: 'LineString', coordinates: poly[0] } });
      });
    });
    return { type: 'FeatureCollection', features: fs };
  }
  /* a border drawn up to p (0–1), growing both ways from its start point */
  function drawn(p, col) {
    var none = 'rgba(0,0,0,0)';
    if (p <= 0) return ['step', ['line-progress'], none, 0.5, none];
    if (p >= 1) return ['step', ['line-progress'], col, 0.5, col];
    return ['step', ['line-progress'], col, p / 2, none, 1 - p / 2, col];
  }
  function nameExpr() { return ['coalesce', ['get', 'name:pl'], ['get', 'name']]; }
  function pinFilter(exclude) { return ['all', ['!', ['has', 'point_count']], ['!', ['in', ['get', 'id'], ['literal', exclude]]]]; }

  function buildStyle() {
    return {
      version: 8,
      glyphs: FONTS,
      sources: {
        omt: { type: 'vector', url: TILES },
        woj: { type: 'geojson', data: S.woj, promoteId: 'slug' },
        wojLines: { type: 'geojson', data: wojLines(), lineMetrics: true },
        wojLabels: { type: 'geojson', data: S.labels },
        mask: { type: 'geojson', data: EMPTY },
        pts: { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 32, clusterMaxZoom: 16, clusterMinPoints: 2,
          clusterProperties: { found: ['+', ['case', ODK, 1, 0]] } },
        'pts-dots': { type: 'geojson', data: EMPTY },
        walk: { type: 'geojson', data: EMPTY, tolerance: 0, buffer: 64 }
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': BG } },
        { id: 'woj-fill', type: 'fill', source: 'woj', paint: {
          'fill-color': ['interpolate', ['linear'], ['zoom'],
            7.6, ['case', ['boolean', ['feature-state', 'hover'], false], ['case', ['==', ['get', 'stan'], 'odkryte'], '#122219', '#231212'], BG],
            9.5, ['case', ['boolean', ['feature-state', 'hover'], false], ['case', ['==', ['get', 'stan'], 'odkryte'], '#16241C', '#271616'],
              ['match', ['get', 'stan'], 'puste', '#111113', '#141416']]] } },
        { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'],
          paint: { 'fill-color': ['interpolate', ['linear'], ['zoom'], 6, '#04080B', 8, '#081419', 9.5, '#0F2129'] } },
        { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', minzoom: 6,
          filter: ['==', ['get', 'class'], 'national_park'],
          paint: { 'fill-color': '#2C5A3C', 'fill-opacity': 0 } },
        { id: 'park-protected', type: 'fill', source: 'omt', 'source-layer': 'park', minzoom: 8,
          filter: ['in', ['get', 'class'], ['literal', ['nature_reserve', 'protected_area']]],
          paint: { 'fill-color': '#284A34', 'fill-opacity': 0 } },
        { id: 'park-line', type: 'line', source: 'omt', 'source-layer': 'park', minzoom: 7,
          filter: ['==', ['get', 'class'], 'national_park'],
          paint: { 'line-color': '#5F9572', 'line-width': 0.8, 'line-opacity': 0 } },
        { id: 'river', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 8,
          filter: ['==', ['get', 'class'], 'river'],
          paint: { 'line-color': '#1B3F4F', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 12, 2.4], 'line-opacity': 0 } },
        { id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 8.5,
          filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#38383C', 'line-width': ['interpolate', ['linear'], ['zoom'], 8.5, 0.5, 12, 1.8, 15, 4],
            'line-opacity': 0 } },
        { id: 'roads-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11,
          filter: ['in', ['get', 'class'], ['literal', ['tertiary', 'minor']]],
          paint: { 'line-color': '#2C2C30', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 15, 2], 'line-opacity': 0 } },
        { id: 'country-line', type: 'line', source: 'omt', 'source-layer': 'boundary',
          filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
          paint: { 'line-color': '#3A3A3F', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 10, 1.2], 'line-opacity': 0.8 } },
        { id: 'woj-line', type: 'line', source: 'woj', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
          'line-color': ['case', ['==', ['get', 'stan'], 'odkryte'], '#3F8A5A', '#4A4A4E'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 9, 1.3] } },
        { id: 'park-label', type: 'symbol', source: 'omt', 'source-layer': 'park', minzoom: 8,
          filter: ['==', ['get', 'class'], 'national_park'],
          layout: { 'text-field': nameExpr(), 'text-font': ['Noto Sans Italic'], 'text-size': 12, 'text-max-width': 9 },
          paint: { 'text-opacity': 0, 'text-color': '#86B596', 'text-halo-color': '#0B0B0C', 'text-halo-width': 1.2 } },
        { id: 'water-label', type: 'symbol', source: 'omt', 'source-layer': 'water_name', minzoom: 9,
          filter: ['==', ['get', 'class'], 'lake'],
          layout: { 'text-field': nameExpr(), 'text-font': ['Noto Sans Italic'], 'text-size': 12 },
          paint: { 'text-opacity': 0, 'text-color': '#8AA6B3', 'text-halo-color': '#0B0B0C', 'text-halo-width': 1 } },
        { id: 'village', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 11,
          filter: ['all', ['in', ['get', 'class'], ['literal', ['village', 'hamlet']]], inPoland()],
          layout: { 'text-field': nameExpr(), 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
          paint: { 'text-opacity': 0, 'text-color': '#88888A', 'text-halo-color': '#0B0B0C', 'text-halo-width': 1 } },
        { id: 'town', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 8.5,
          filter: ['all', ['==', ['get', 'class'], 'town'], inPoland()],
          layout: { 'text-field': nameExpr(), 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 13, 14] },
          paint: { 'text-opacity': 0, 'text-color': '#9C9C99', 'text-halo-color': '#0B0B0C', 'text-halo-width': 1.2 } },
        { id: 'city', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 7.5,
          filter: ['all', ['all', ['==', ['get', 'class'], 'city'], ['>', ['to-number', ['get', 'capital'], 99], 4]], inPoland()],
          layout: { 'text-field': ['upcase', nameExpr()], 'text-font': ['Noto Sans Regular'], 'text-letter-spacing': 0.12,
            'text-size': ['interpolate', ['linear'], ['zoom'], 7.5, 10.5, 10, 13] },
          paint: { 'text-opacity': 0, 'text-color': '#B3B3B0', 'text-halo-color': '#0B0B0C', 'text-halo-width': 1.4 } },
        { id: 'city-major', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 5.5,
          filter: ['all', ['all', ['==', ['get', 'class'], 'city'], ['<=', ['to-number', ['get', 'capital'], 99], 4]], inPoland()],
          layout: { 'text-field': ['upcase', nameExpr()], 'text-font': ['Noto Sans Regular'], 'text-letter-spacing': 0.12,
            'text-size': ['interpolate', ['linear'], ['zoom'], 7, 11, 10, 13.5] },
          paint: { 'text-opacity': 0, 'text-color': '#C4C4C1', 'text-halo-color': '#0B0B0C', 'text-halo-width': 1.4 } },
        { id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#0A0A0B', 'fill-opacity': 0.58 } },
        // hover: the border draws itself around the voivodeship (gradient along the line, animated in setHoverWoj)
        { id: 'kontur-hover', type: 'line', source: 'wojLines', filter: ['==', ['get', 'slug'], ''],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-gradient': drawn(0, LIME), 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.4, 10, 2.2], 'line-opacity': 0.95 } },
        { id: 'kontur-hover-glow', type: 'line', source: 'wojLines', filter: ['==', ['get', 'slug'], ''],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-gradient': drawn(0, LIME), 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 10, 10, 24],
            'line-blur': ['interpolate', ['linear'], ['zoom'], 5, 10, 10, 24],
            'line-offset': ['interpolate', ['linear'], ['zoom'], 5, ['*', ['get', 'dir'], GLOW_IN * 5], 10, ['*', ['get', 'dir'], GLOW_IN * 12]],
            'line-opacity': 0.2 } },
        { id: 'kontur-glow', type: 'line', source: 'woj', filter: ['==', ['get', 'slug'], ''],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': STAN_COL, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 6, 10, 14], 'line-blur': ['interpolate', ['linear'], ['zoom'], 5, 5, 10, 10], 'line-opacity': 0.3 } },
        { id: 'kontur-sel', type: 'line', source: 'woj', filter: ['==', ['get', 'slug'], ''],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': STAN_COL, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.8, 10, 2.8], 'line-opacity': 1 } },
        // selected: walking approach (dashed) or the whole route (bright), with the car start
        { id: 'walk-casing', type: 'line', source: 'walk', filter: ['==', ['geometry-type'], 'LineString'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#0A0A0B', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 5, 14, 8], 'line-opacity': 0.8 } },
        { id: 'walk-route', type: 'line', source: 'walk', filter: ['==', ['get', 'kind'], 'route'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': ACC, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.6, 14, 4.5] } },
        { id: 'walk-line', type: 'line', source: 'walk', filter: ['==', ['get', 'kind'], 'walk'],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': ACC, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.4, 14, 4], 'line-dasharray': [0.1, 1.9] } },
        { id: 'walk-start', type: 'circle', source: 'walk', filter: ['==', ['get', 'kind'], 'start'],
          paint: { 'circle-radius': 11, 'circle-color': '#0B0B0C', 'circle-stroke-color': ACC, 'circle-stroke-width': 2 } },
        { id: 'walk-start-p', type: 'symbol', source: 'walk', filter: ['==', ['get', 'kind'], 'start'],
          layout: { 'text-field': 'P', 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true, 'text-ignore-placement': true },
          paint: { 'text-color': ACC } },
        // far away: every place is a small dot
        { id: 'dots', type: 'circle', source: 'pts-dots', maxzoom: TIER_MID, paint: {
          'circle-radius': ['case', ODK, 5, 3.8],
          'circle-color': ['case', ODK, LIME, '#141416'],
          'circle-stroke-color': ['case', ODK, '#0B0B0C', '#A8A8A5'],
          'circle-stroke-width': 1.3 } },
        // names of single places: only where they fit, trying right, left, above, below; they also avoid icons and groups
        { id: 'pin-labels', type: 'symbol', source: 'pts', minzoom: TIER_MID, filter: pinFilter([]),
          layout: {
            'text-field': ['get', 'nazwa'], 'text-font': ['Noto Sans Regular'], 'text-size': 12.5, 'text-max-width': 10,
            'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 1.75, 'text-justify': 'auto',
            'text-padding': 3, 'symbol-sort-key': ['get', 'sort'] },
          paint: { 'text-color': ['case', ODK, '#ECECEA', '#B8B8B5'], 'text-halo-color': '#0B0B0C', 'text-halo-width': 1.6,
            'text-opacity': ['interpolate', ['linear'], ['zoom'], TIER_MID, 0, 8.1, 1] } },
        // icons of single places: always shown, placed before the names
        { id: 'pins', type: 'symbol', source: 'pts', minzoom: TIER_MID, filter: pinFilter([]),
          layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-padding': 0,
            'icon-size': ['interpolate', ['linear'], ['zoom'], TIER_MID, 0.85, 9.4, 1], 'symbol-sort-key': ['get', 'sort'] } },
        // closer: places that would overlap fold into a numbered group
        { id: 'cluster', type: 'symbol', source: 'pts', minzoom: TIER_MID, filter: ['has', 'point_count'],
          layout: { 'icon-image': ['case', ['>', ['get', 'found'], 0], 'clu-on', 'clu-off'], 'icon-allow-overlap': true,
            'text-field': ['to-string', ['get', 'point_count']], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true },
          paint: { 'text-color': '#F2F2EF' } },
        // hovered or selected place, always on top with its name
        { id: 'pin-hot', type: 'symbol', source: 'pts-dots', minzoom: TIER_MID, filter: ['in', ['get', 'id'], ['literal', []]],
          layout: { 'icon-image': ['get', 'icon'], 'icon-size': 1.22, 'icon-allow-overlap': true, 'icon-ignore-placement': true } }
      ]
    };
  }

  /* Map icons are drawn on a canvas from the same glyphs as the panel. */
  function drawImage(id) {
    var m = /^ico-(.+)-(on|off)$/.exec(id), c = /^clu-(on|off)$/.exec(id);
    if (!m && !c) return null;
    var size = c ? 34 : 30, pad = 6, px = 2, full = size + pad * 2;
    var cv = document.createElement('canvas');
    cv.width = cv.height = full * px;
    var g = cv.getContext('2d');
    g.scale(px, px);
    var on = (m ? m[2] : c[1]) === 'on', solid = !!m && on, cx = full / 2, r = size / 2 - 1;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 6; g.shadowOffsetY = 2;
    g.beginPath(); g.arc(cx, cx, r, 0, Math.PI * 2);
    g.fillStyle = solid ? LIME : '#141416';
    g.fill();
    g.restore();
    if (!solid) {
      g.beginPath(); g.arc(cx, cx, r - 0.8, 0, Math.PI * 2);
      g.lineWidth = c ? 1.8 : 1.3; g.strokeStyle = on ? LIME : '#A8A8A5'; g.stroke();
    }
    if (m && S.types[m[1]] && window.Path2D) {
      g.save(); g.translate(cx - 8, cx - 8);
      g.lineWidth = 1.6; g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = on ? INK : '#C2C2BF';
      g.stroke(new Path2D(S.types[m[1]].d));
      g.restore();
    }
    var d = g.getImageData(0, 0, cv.width, cv.height);
    return { width: cv.width, height: cv.height, data: d.data };
  }

  /* ---------------- map ---------------- */

  var map, selMarker;

  function initMap() {
    map = new maplibregl.Map({
      container: 'map',
      style: buildStyle(),
      bounds: POLAND,
      fitBoundsOptions: { padding: padding(false) },
      minZoom: 4.3, maxZoom: 17.5, maxBounds: WORLD,
      attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false
    });
    map.touchZoomRotate.disableRotation();
    window.__mapa = map;
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Granice województw: PRG, GUGiK · Szlaki © OpenStreetMap · Wysokości EU-DEM · Wysokość kursora: Mapzen Terrain Tiles (AWS)' }), 'bottom-right');
    map.on('styleimagemissing', function (e) {
      if (map.hasImage(e.id)) return;
      var img = drawImage(e.id);
      if (img) map.addImage(e.id, img, { pixelRatio: 2 });
    });

    map.on('load', function () {
      S.ready = true;
      setLimits();
      var attrib = document.querySelector('.maplibregl-ctrl-attrib');
      if (attrib) attrib.classList.remove('maplibregl-compact-show');
      var el = document.createElement('div');
      el.className = 'sel-ping';
      el.innerHTML = '<span class="pin-ping"></span><span class="pin-ping p2"></span>';
      selMarker = new maplibregl.Marker({ element: el, anchor: 'center' });
      refreshPlaces();
      applyRoute(true);
    });

    map.on('mousemove', function (e) {
      if (!S.ready) return;
      var f = hitPlace(e.point);
      if (f) {
        setHoverWoj(null);
        map.getCanvas().style.cursor = 'pointer';
        if (f.layer.id === 'cluster') { setHot(null); hideTip(); }
        else if (f.properties.id) { setHot(f.properties.id); showTip(S.byId[f.properties.id], e.point); }
        return;
      }
      setHot(null);
      var w = map.queryRenderedFeatures(e.point, { layers: ['woj-fill'] });
      var slug = w.length ? w[0].properties.slug : null;
      if (slug === currentRegion()) slug = null;
      setHoverWoj(slug);
      map.getCanvas().style.cursor = slug ? 'pointer' : '';
      if (slug && !PHONE.matches) showRegionTip(slug, e.point); else hideTip();
    });
    map.getCanvas().addEventListener('mouseleave', function () { setHot(null); setHoverWoj(null); hideTip(); });
    map.on('click', function (e) {
      if (!S.ready) return;
      var f = hitPlace(e.point);
      hideTip();
      if (f) {
        if (f.layer.id === 'cluster') expandCluster(f);
        else if (f.properties.id) go(hrefOf(f.properties.id));
        else if (S.route.name === 'place') go(hrefOf(S.route.id));
        return;
      }
      var w = map.queryRenderedFeatures(e.point, { layers: ['woj-fill'] });
      if (w.length && w[0].properties.slug !== currentRegion()) go('#/woj/' + w[0].properties.slug);
    });
    window.addEventListener('resize', function () { if (S.ready) setLimits(); });
  }

  function hitPlace(pt) {
    var f = map.queryRenderedFeatures([[pt.x - 4, pt.y - 4], [pt.x + 4, pt.y + 4]], { layers: PIN_LAYERS });
    return f.length ? f[0] : null;
  }
  function expandCluster(f) {
    // fit the whole group in view, so it opens into all of its places at once
    Promise.resolve(map.getSource('pts').getClusterLeaves(f.properties.cluster_id, Infinity, 0)).then(function (leaves) {
      var b = lineBounds(leaves.map(function (l) { return l.geometry.coordinates; }));
      var pad = padding(S.route.name === 'place');
      ['top', 'bottom', 'left', 'right'].forEach(function (k) { pad[k] += 50; });
      map.fitBounds(b, { padding: pad, maxZoom: 17, duration: dur(900) });
    });
  }

  function currentRegion() {
    var r = S.route;
    if (r.name === 'woj') return r.slug;
    if (r.name === 'place' && S.byId[r.id]) return S.byId[r.id]._woj;
    return null;
  }

  /* Extra map detail fades in and out with the zoom instead of popping. Thresholds were set for a screen where the
     whole country sits at zoom 6; on larger screens everything shifts by the difference. [layer, property, from, to, full] */
  var FADES = [
    ['park', 'fill-opacity', 7.0, 8.2, 0.45], ['park-line', 'line-opacity', 7.2, 8.4, 0.6],
    ['park-protected', 'fill-opacity', 8.2, 9.2, 0.26], ['river', 'line-opacity', 7.8, 8.8, 1],
    ['roads', 'line-opacity', 8.4, 9.6, 1], ['roads-minor', 'line-opacity', 10.8, 11.8, 1],
    ['park-label', 'text-opacity', 8.0, 8.9, 1], ['water-label', 'text-opacity', 8.9, 9.8, 1],
    ['village', 'text-opacity', 11, 11.8, 1], ['town', 'text-opacity', 8.5, 9.4, 1],
    ['city', 'text-opacity', 7.6, 8.4, 1], ['city-major', 'text-opacity', 7.2, 8.0, 1]
  ];
  function setFades(base) {
    var off = Math.max(-0.5, base - 6);
    FADES.forEach(function (f) {
      var a = f[2] + off, b = f[3] + off;
      if (!map.getLayer(f[0])) return;
      map.setLayerZoomRange(f[0], a - 0.01, 24);          // hidden names don't take space from visible ones
      map.setPaintProperty(f[0], f[1], ['interpolate', ['linear'], ['zoom'], a, 0, b, f[4]]);
    });
  }
  /* smooth change of a numeric paint property */
  var tweens = {};
  function tween(layer, prop, to, ms, done) {
    var key = layer + '|' + prop, from = map.getPaintProperty(layer, prop);
    if (typeof from !== 'number') from = 0;
    if (tweens[key]) cancelAnimationFrame(tweens[key]);
    var t0 = performance.now();
    (function step() {
      var k = REDUCED || !ms ? 1 : Math.min(1, (performance.now() - t0) / ms), e = k * k * (3 - 2 * k);
      map.setPaintProperty(layer, prop, from + (to - from) * e);
      if (k < 1) tweens[key] = requestAnimationFrame(step); else { delete tweens[key]; if (done) done(); }
    })();
  }

  /* How close the country and a voivodeship open, compared with just fitting them on screen (+1 = twice as close). */
  var HOME_BOOST = 0.3, REGION_BOOST = 0.4;
  function frameOf(bbox, boost, maxZoom) {
    var cam = map.cameraForBounds(bbox, { padding: padding(false) });
    var z = cam ? cam.zoom + boost : 6;
    return { center: [(bbox[0][0] + bbox[1][0]) / 2, (bbox[0][1] + bbox[1][1]) / 2], zoom: Math.min(z, maxZoom || 20), padding: padding(false) };
  }
  /* Zoom and pan are free everywhere, from the whole country down to the closest zoom: the limit is just Poland fitted on screen. */
  function setLimits() {
    var cam = map.cameraForBounds(POLAND, { padding: padding(false) });
    if (!cam) return;
    var z = cam.zoom - 0.15;
    setFades(cam.zoom);
    map.setMaxBounds(null);
    map.setMinZoom(z);
    var ws = 512 * Math.pow(2, z);
    var c = maplibregl.MercatorCoordinate.fromLngLat(cam.center);
    var el = map.getContainer();
    var dx = el.clientWidth / 2 / ws * 1.04, dy = el.clientHeight / 2 / ws * 1.04;
    var sw = new maplibregl.MercatorCoordinate(c.x - dx, c.y + dy).toLngLat();
    var ne = new maplibregl.MercatorCoordinate(c.x + dx, c.y - dy).toLngLat();
    map.setMaxBounds([[sw.lng, sw.lat], [ne.lng, ne.lat]]);
  }

  function maskFor(slug) {
    var g = S.wojBySlug[slug] && S.wojBySlug[slug].geom;
    if (!g) return EMPTY;
    var outer = [[-40, 10], [80, 10], [80, 80], [-40, 80], [-40, 10]];
    var rings = [outer], sign = ringArea(outer) > 0;
    polysOf(g).forEach(function (poly) {
      var hole = poly[0].slice();
      if ((ringArea(hole) > 0) === sign) hole.reverse();
      rings.push(hole);
    });
    return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: rings } }] };
  }

  function setHoverWoj(slug) {
    if (!S.ready || S.hoverWoj === slug) return;
    if (S.hoverWoj) map.setFeatureState({ source: 'woj', id: S.hoverWoj }, { hover: false });
    S.hoverWoj = slug;
    if (slug) map.setFeatureState({ source: 'woj', id: slug }, { hover: true });
    map.setFilter('kontur-hover', ['==', ['get', 'slug'], slug || '']);
    map.setFilter('kontur-hover-glow', ['==', ['get', 'slug'], slug || '']);
    drawBorder(slug);
  }
  var drawRaf = 0;
  function drawBorder(slug) {
    cancelAnimationFrame(drawRaf);
    if (!slug) return;
    var col = S.wojBySlug[slug].found ? LIME : EMBER, t0 = performance.now(), DUR = REDUCED ? 0 : 560;
    (function step() {
      var k = DUR ? Math.max(0, Math.min(1, (performance.now() - t0) / DUR)) : 1, p = 1 - Math.pow(1 - k, 3);
      var g = drawn(p, col);
      map.setPaintProperty('kontur-hover', 'line-gradient', g);
      map.setPaintProperty('kontur-hover-glow', 'line-gradient', g);
      if (k < 1 && S.hoverWoj === slug) drawRaf = requestAnimationFrame(step);
    })();
  }
  function setSelWoj(slug) {
    if (!S.ready || S.selWoj === slug) return;
    var had = S.selWoj;
    S.selWoj = slug;
    var tok = S.selTok = (S.selTok || 0) + 1;
    if (slug) {
      var f = ['==', ['get', 'slug'], slug];
      if (!had) { map.setPaintProperty('mask', 'fill-opacity', 0); map.setPaintProperty('kontur-sel', 'line-opacity', 0); map.setPaintProperty('kontur-glow', 'line-opacity', 0); }
      map.setFilter('kontur-sel', f);
      map.setFilter('kontur-glow', f);
      map.getSource('mask').setData(maskFor(slug));
      tween('mask', 'fill-opacity', 0.58, 900);
      tween('kontur-sel', 'line-opacity', 1, 700);
      tween('kontur-glow', 'line-opacity', 0.3, 900);
    } else {
      tween('kontur-sel', 'line-opacity', 0, 600);
      tween('kontur-glow', 'line-opacity', 0, 600);
      tween('mask', 'fill-opacity', 0, 900, function () {
        if (tok !== S.selTok) return;
        map.getSource('mask').setData(EMPTY);
        map.setFilter('kontur-sel', ['==', ['get', 'slug'], '']);
        map.setFilter('kontur-glow', ['==', ['get', 'slug'], '']);
      });
    }
  }

  function refreshHot() {
    if (!S.ready) return;
    var ids = [];
    if (S.route.name === 'place') ids.push(S.route.id);
    if (S.hotId && ids.indexOf(S.hotId) < 0) ids.push(S.hotId);
    map.setFilter('pin-hot', ['in', ['get', 'id'], ['literal', ids]]);
    map.setFilter('pins', pinFilter(ids));
    // the name stays exactly where it was; it only lights up (and the selected one wins any collision)
    map.setPaintProperty('pin-labels', 'text-color', ['case', ['in', ['get', 'id'], ['literal', ids]], '#FFFFFF', ODK, '#ECECEA', '#B8B8B5']);
    map.setPaintProperty('pin-labels', 'text-halo-width', ['case', ['in', ['get', 'id'], ['literal', ids]], 2.4, 1.6]);
    var sel = S.route.name === 'place' ? S.route.id : '';
    if (sel !== S.sortSel) {
      S.sortSel = sel;
      map.setLayoutProperty('pin-labels', 'symbol-sort-key', ['case', ['==', ['get', 'id'], sel], -1, ['get', 'sort']]);
    }
  }
  /* zoom at which a place stands apart from its nearest neighbour (no group, room for names) */
  function zoomFor(p) {
    var near = Infinity;
    allItems().forEach(function (q) {
      if (q === p || !visible(q)) return;
      var dx = (q._lngLat[0] - p._lngLat[0]) * Math.cos(p._lngLat[1] * Math.PI / 180), dy = q._lngLat[1] - p._lngLat[1];
      near = Math.min(near, Math.sqrt(dx * dx + dy * dy) * 111320);
    });
    var mPerPx = 156543 * Math.cos(p._lngLat[1] * Math.PI / 180);
    return Math.max(11.2, Math.min(16.8, Math.log(56 * mPerPx / near) / Math.LN2));
  }
  function setHot(id) {
    if (S.hotId === id) return;
    S.hotId = id;
    refreshHot();
    $$('[data-place].is-hot', body).forEach(function (r) { r.classList.remove('is-hot'); });
    var row = id && body.querySelector('[data-place="' + id + '"]');
    if (row) row.classList.add('is-hot');
  }

  /* ---------------- tooltip ---------------- */

  var tip;
  function placeTip(x, y) {
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, x - w / 2)) + 'px';
    tip.style.top = (y - h - 26 < 12 ? y + 26 : y - h - 26) + 'px';
  }
  function showTip(p, pt) {
    if (PHONE.matches || !p) return;
    var r = map.getContainer().getBoundingClientRect();
    tip.innerHTML = '<strong>' + esc(p.nazwa) + '</strong><span class="tip-where">' + esc(p._route ? p.start_nazwa : p.miejscowosc) + '</span>' + esc(p.opis);
    tip.hidden = false;
    placeTip(r.left + pt.x, r.top + pt.y);
  }
  function showRegionTip(slug, pt) {
    var w = S.wojBySlug[slug], r = map.getContainer().getBoundingClientRect();
    tip.innerHTML = '<strong>' + esc(w.nazwa) + ' →</strong>' + (w.total ? w.found + ' / ' + w.total + ' odblokowanych' : 'Kliknij, żeby przejść');
    tip.hidden = false;
    placeTip(r.left + pt.x + 60, r.top + pt.y);
  }
  function hideTip() { if (tip) tip.hidden = true; }

  /* ---------------- layout helpers ---------------- */

  function sheetPx() {
    var p = $('#panel');
    return p ? p.getBoundingClientRect().height : 0;
  }
  function padding(withCard) {
    if (PHONE.matches) return { top: 80, bottom: Math.min(sheetPx(), window.innerHeight * 0.6) + 24, left: 30, right: 30 };
    return { top: 60, bottom: 60, left: 330 + 60, right: withCard ? 370 + 60 : 80 };
  }

  /* ---------------- routing ---------------- */

  function go(hash) {
    if (location.hash === hash) applyRoute(false); else location.hash = hash;
  }
  function parse() {
    var h = location.hash.replace(/^#\/?/, '').split('/');
    if (h[0] === 'woj' && S.wojBySlug[h[1]]) return { name: 'woj', slug: h[1] };
    if ((h[0] === 'miejsce' || h[0] === 'trasa') && S.byId[h[1]]) return { name: 'place', id: h[1] };
    return { name: 'home' };
  }

  function applyRoute(first) {
    var prev = S.route;
    S.route = parse();
    var r = S.route;
    if (!first) {
      var pp = prev && prev.name === 'place' && S.byId[prev.id];
      if (r.name === 'place') snd(S.byId[r.id].status === 'odkryte' || S.byId[r.id]._route ? 'open' : 'locked');
      else if (r.name === 'woj' && pp && pp._woj === r.slug) snd('close');
      else if (!(prev && prev.name === r.name && prev.slug === r.slug)) snd('region');
    }
    if (r.name !== 'home') S.tab = 'woj';
    if (r.name === 'place' && PHONE.matches && S.sheet === 0) setSheet(1);
    renderPanel();
    renderCard();
    if (!S.ready) return;
    var place = r.name === 'place' ? S.byId[r.id] : null;
    refreshHot();
    refreshWalk();
    if (place && !place._route) selMarker.setLngLat(place._lngLat).addTo(map); else selMarker.remove();
    var region = currentRegion();
    setSelWoj(region);
    var instant = first || REDUCED;
    map.stop();
    if (r.name === 'home' || r.name === 'woj') {
      var fr = r.name === 'home' ? frameOf(POLAND, HOME_BOOST) : frameOf(S.wojBySlug[r.slug].bbox, REGION_BOOST, 11);
      if (instant) map.jumpTo(fr); else map.flyTo(Object.assign(fr, { duration: r.name === 'home' ? 1600 : 1800, curve: 1.3, essential: true }));
      return;
    }
    if (place) {
      var wk = walkOf(place), line = place._route ? place.linia : wk ? wk.linia.concat([place._lngLat]) : null;
      if (line) {
        map.fitBounds(lineBounds(line), { padding: padding(true), maxZoom: place._route ? 13 : 14.5, duration: instant ? 0 : 1900, essential: true });
      } else {
        var opts = { center: place._lngLat, zoom: Math.max(map.getZoom(), zoomFor(place)), padding: padding(true) };
        if (instant) map.jumpTo(opts);
        else map.flyTo(Object.assign(opts, { duration: 1900, curve: 1.5, essential: true }));
      }
    }
  }

  /* ---------------- panel ---------------- */

  var body;

  function renderTabs() {
    $$('.tab').forEach(function (t) { t.setAttribute('aria-selected', String(t.getAttribute('data-tab') === S.tab)); });
    $$('.seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(!!S.filter.stat[b.getAttribute('data-status')])); });
  }

  function regionRows() {
    var withPlaces = S.wojList.filter(function (w) { return w.total; });
    var empty = S.wojList.filter(function (w) { return !w.total; });
    var h = withPlaces.map(function (w) {
      return '<a class="row" href="#/woj/' + w.slug + '" data-woj="' + w.slug + '"><span class="grow">' + esc(w.nazwa) + '</span>' +
        '<span class="count"><b>' + w.found + '</b> / ' + w.total + '</span></a>';
    }).join('');
    if (withPlaces.length && empty.length) h += '<div class="divider" aria-hidden="true"></div>';
    h += empty.map(function (w) {
      return '<a class="row is-empty" href="#/woj/' + w.slug + '" data-woj="' + w.slug + '">' + esc(w.nazwa) + '</a>';
    }).join('');
    return h;
  }

  function placeRow(p, active) {
    var on = p.status === 'odkryte';
    var sub = p._route ? (S.types[p.typ] ? S.types[p.typ].nazwa : 'Trasa') + ' · ' + fmtKm(p.km) + ' km · ' + fmtMin(p.min) : p.miejscowosc;
    return '<a class="row' + (active ? ' is-active' : '') + '" href="' + hrefOf(p.id) + '" data-place="' + p.id + '">' +
      '<span class="tok ' + (on ? 'on' : 'off') + '">' + icon(p.typ) + '</span>' +
      '<span class="grow"><span class="nm">' + esc(p.nazwa) + '</span><span class="small">' + esc(sub) + '</span></span></a>';
  }

  function regionView(slug, activeId) {
    var w = S.wojBySlug[slug];
    var list = placesIn(slug).filter(visible);
    var h = '<a class="back" href="#/">← Polska</a>' +
      '<div class="region-head"><h2>' + esc(w.nazwa) + '</h2>' +
      (w.total ? '<p>' + w.found + ' odblokowanych z ' + w.total + ' miejsc</p>' : '') + '</div>';
    if (!w.total) h += '<p class="empty-note">Tu jeszcze nic nie ma. To województwo czeka na swoją wyprawę.</p>';
    else if (!list.length) h += '<p class="empty-note">Żadne miejsce nie pasuje do wybranych filtrów.</p>';
    h += list.map(function (p) { return placeRow(p, p.id === activeId); }).join('');
    return h;
  }

  var LOCKED_GROUP = 'trasy';
  function isRouteType(t) { return t === 'trasa-gorska' || t === 'trasa-spacerowa'; }
  function typeUse(t) {
    return S.places.filter(function (p) { return p.typ === t || (p.dodatkowe || []).indexOf(t) >= 0; }).length;
  }
  function katToggle() {
    return '<div class="kat-mode seg" role="group" aria-label="Widok kategorii">' +
      '<button data-km="filter" aria-pressed="' + (S.katMode !== 'edit') + '">Filtruj</button>' +
      '<button data-km="edit" aria-pressed="' + (S.katMode === 'edit') + '">Edytuj kategorie</button></div>';
  }
  /* edit mode: groups ("kategorie") with their types ("podkategorie") */
  function managerView() {
    var gcount = {};
    allItems().forEach(function (p) { p._groups.forEach(function (g) { gcount[g] = (gcount[g] || 0) + 1; }); });
    var h = katToggle();
    S.groups.forEach(function (g, gi) {
      var locked = g.id === LOCKED_GROUP;
      var types = Object.keys(S.types).filter(function (t) { return S.types[t].grupa === g.id; });
      h += '<section class="kg" data-g="' + g.id + '">' +
        '<div class="kg-head"><button class="kg-ico" data-k="gicon" title="Zmień ikonę kategorii">' + icon(g.ikona) + '</button>' +
        '<span class="kg-name" data-k="grename" title="Dwuklik zmienia nazwę">' + esc(g.nazwa) + '</span>' +
        '<span class="count">' + (gcount[g.id] || 0) + '</span>' +
        '<span class="kg-tools"><button data-k="gup" aria-label="W górę"' + (gi ? '' : ' disabled') + '>↑</button>' +
        '<button data-k="gdown" aria-label="W dół"' + (gi < S.groups.length - 1 ? '' : ' disabled') + '>↓</button>' +
        (locked ? '' : '<button data-k="gdel" aria-label="Usuń kategorię">×</button>') + '</span></div>' +
        types.map(function (t) {
          var rt = isRouteType(t), n = rt ? S.routes.filter(function (r) { return r.typ === t; }).length : typeUse(t);
          return '<div class="kt" data-t="' + t + '"><button class="kt-ico" data-k="ticon" title="Zmień ikonę">' + icon(t) + '</button>' +
            '<span class="kt-name" data-k="trename" title="Dwuklik zmienia nazwę">' + esc(S.types[t].nazwa) + '</span>' +
            '<span class="count">' + n + '</span>' +
            (rt ? '' : '<label class="kt-move" title="Przenieś do innej kategorii">↪<select data-k="tmove" aria-label="Przenieś do kategorii">' +
              S.groups.filter(function (x) { return x.id !== LOCKED_GROUP; }).map(function (x) {
                return '<option value="' + x.id + '"' + (x.id === g.id ? ' selected' : '') + '>' + esc(x.nazwa) + '</option>';
              }).join('') + '</select></label>' +
              '<button class="kt-del" data-k="tdel" aria-label="Usuń podkategorię">×</button>') + '</div>';
        }).join('') +
        (locked ? '' : '<button class="kt-add" data-k="tadd">+ Podkategoria</button>') + '</section>';
    });
    h += '<button class="kg-add" data-k="gadd">+ Nowa kategoria</button>';
    h += '<p class="edit-hint">Dwuklik na nazwie zmienia ją. Ikonę zmienisz kliknięciem. Liczby to miejsca, które mają daną (pod)kategorię.</p>';
    return h;
  }

  function typesOf(gid) { return Object.keys(S.types).filter(function (t) { return S.types[t].grupa === gid; }); }
  function toggleGroup(g, on) {
    S.filter.types = S.filter.types.filter(function (t) { return S.types[t] && S.types[t].grupa !== g; });
    S.filter.groups = S.filter.groups.filter(function (x) { return x !== g; });
    if (on) { S.filter.groups.push(g); S.expanded[g] = true; }
  }
  function toggleType(t, on) {
    var g = S.types[t].grupa, all = typesOf(g);
    if (S.filter.groups.indexOf(g) >= 0) {          // whole group was on: keep all but this one
      S.filter.groups = S.filter.groups.filter(function (x) { return x !== g; });
      S.filter.types = S.filter.types.concat(all.filter(function (x) { return x !== t; }));
    } else if (on) S.filter.types.push(t);
    else S.filter.types = S.filter.types.filter(function (x) { return x !== t; });
    var picked = all.filter(function (x) { return S.filter.types.indexOf(x) >= 0; });
    if (picked.length === all.length) toggleGroup(g, true);   // every subcategory picked = the whole group
  }

  function categoriesView() {
    if (S.edit && S.katMode === 'edit') return managerView();
    var counts = {}, tcounts = {};
    allItems().forEach(function (p) {
      if (S.filter.status !== 'all' && p.status !== S.filter.status) return;
      p._groups.forEach(function (g) { counts[g] = (counts[g] || 0) + 1; });
      uniq([p.typ].concat(p.dodatkowe || [])).forEach(function (t) { tcounts[t] = (tcounts[t] || 0) + 1; });
    });
    var h = S.groups.map(function (g) {
      var n = counts[g.id] || 0, on = S.filter.groups.indexOf(g.id) >= 0, types = typesOf(g.id);
      var part = !on && types.some(function (t) { return S.filter.types.indexOf(t) >= 0; });
      var open = types.length > 1 && (S.expanded[g.id] || part);
      var row = '<label class="cat' + (on ? ' is-on' : '') + (part ? ' is-part' : '') + (n ? '' : ' is-zero') + '">' +
        '<input type="checkbox" data-group="' + g.id + '"' + (on ? ' checked' : '') + (n || on || part ? '' : ' disabled') + '>' +
        icon(g.ikona) + '<span class="name" data-gid="' + g.id + '">' + esc(g.nazwa) + '</span><span class="count">' + n + '</span>' +
        (types.length > 1 ? '<button class="cat-exp' + (open ? ' open' : '') + '" data-exp="' + g.id + '" aria-label="' + (open ? 'Zwiń' : 'Rozwiń') + ' podkategorie" aria-expanded="' + open + '"><svg viewBox="0 0 16 16"><path d="M4 6l4 4 4-4"/></svg></button>' : '') +
        '</label>';
      if (open) row += '<div class="cat-subs">' + types.map(function (t) {
        var tn = tcounts[t] || 0, ton = on || S.filter.types.indexOf(t) >= 0;
        return '<label class="cat sub' + (ton ? ' is-on' : '') + (tn ? '' : ' is-zero') + '">' +
          '<input type="checkbox" data-type="' + t + '"' + (ton ? ' checked' : '') + (tn || ton ? '' : ' disabled') + '>' +
          icon(t) + '<span class="name" data-tid="' + t + '">' + esc(S.types[t].nazwa) + '</span><span class="count">' + tn + '</span></label>';
      }).join('') + '</div>';
      return row;
    }).join('');
    var shown = allItems().filter(visible).length;
    h += '<div class="cat-foot"><span>Na mapie ' + shown + ' z ' + allItems().length + ' miejsc</span>' +
      '<button class="btn-ghost" data-clear' + (S.filter.groups.length || S.filter.types.length ? '' : ' disabled') + '>Wyczyść</button></div>';
    if (S.edit) h = katToggle() + h + '<p class="edit-hint">Dwuklik na nazwie zmienia ją.</p>';
    return h;
  }

  function panelKey() {
    var r = S.route;
    if (S.tab === 'kat') return 'kat';
    if (r.name === 'woj') return 'woj:' + r.slug;
    if (r.name === 'place') return PHONE.matches ? 'card:' + r.id : 'woj:' + S.byId[r.id]._woj;
    return 'home';
  }
  function renderPanel(stay) {
    renderTabs();
    var r = S.route, h, key = panelKey(), same = key === S.panelKey;
    S.panelKey = key;
    if (same) stay = true;
    body.classList.toggle('anim', !same);
    if (S.tab === 'kat') h = categoriesView();
    else if (r.name === 'woj') h = regionView(r.slug);
    else if (r.name === 'place') {
      var p = S.byId[r.id];
      h = PHONE.matches ? cardHTML(p, true) : (p._woj ? regionView(p._woj, p.id) : '');
    } else h = regionRows();
    var keep = body.scrollTop;
    body.innerHTML = h;
    if (stay) {
      body.scrollTop = keep;
      var a2 = S.tab === 'woj' && r.name === 'place' && !PHONE.matches && $('.row.is-active', body);
      if (a2) a2.scrollIntoView({ block: 'nearest' });
    } else if (S.tab === 'woj' && r.name === 'place' && !PHONE.matches) {
      body.scrollTop = keep;
      var act = $('.row.is-active', body);
      if (act) act.scrollIntoView({ block: 'nearest' });
    } else body.scrollTop = 0;
  }

  /* ---------------- card ---------------- */

  function siblings(p) {
    var list = p._woj ? placesIn(p._woj).filter(visible) : [p];
    var i = list.indexOf(p);
    return { prev: i > 0 ? list[i - 1] : null, next: i >= 0 && i < list.length - 1 ? list[i + 1] : null };
  }

  function typeOptions(selected, exclude) {
    return S.groups.map(function (g) {
      if (g.id === 'trasy') return '';
      var opts = Object.keys(S.types).filter(function (t) { return S.types[t].grupa === g.id && exclude.indexOf(t) < 0; });
      if (!opts.length) return '';
      return '<optgroup label="' + esc(g.nazwa) + '">' + opts.map(function (t) {
        return '<option value="' + t + '"' + (t === selected ? ' selected' : '') + '>' + esc(S.types[t].nazwa) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }

  function chipsHTML(p) {
    var t = S.types[p.typ];
    if (!S.edit) {
      var h = '<span class="chip main">' + icon(p.typ) + esc(S.groupById[t.grupa].nazwa) + '</span>';
      (p.dodatkowe || []).forEach(function (x) {
        var g = S.types[x] && S.groupById[S.types[x].grupa];
        if (g && g.id !== t.grupa) h += '<span class="chip">' + icon(x) + esc(g.nazwa) + '</span>';
      });
      return '<div class="chips">' + h + '</div>';
    }
    var used = [p.typ].concat(p.dodatkowe || []);
    var e = '<label class="chip main editable" title="Główna kategoria (ikona na mapie)">' + icon(p.typ) +
      '<select data-act="typ" aria-label="Główna kategoria">' + typeOptions(p.typ, []) + '</select></label>';
    (p.dodatkowe || []).forEach(function (x) {
      if (!S.types[x]) return;
      e += '<span class="chip">' + icon(x) + esc(S.types[x].nazwa) +
        '<button class="chip-x" data-act="rm-extra" data-t="' + x + '" aria-label="Usuń kategorię ' + esc(S.types[x].nazwa) + '">×</button></span>';
    });
    e += '<label class="chip add">+<select data-act="add-extra" aria-label="Dodaj kategorię"><option value="">Dodaj kategorię</option>' + typeOptions('', used) + '</select></label>';
    return '<div class="chips">' + e + '</div>';
  }

  function photoSrc(f, mini) {
    if (mini) return f._mini || f.mini || f.plik;
    return f._src || f.plik;
  }

  function galleryHTML(p) {
    var z = p.zdjecia || [];
    if (!z.length && !S.edit) return '';
    var max = S.edit ? 99 : 6;
    var cls = z.length === 1 && !S.edit ? ' one' : z.length === 2 && !S.edit ? ' two' : '';
    var h = '<div class="gal' + cls + '" aria-label="Nasze zdjęcia">';
    z.slice(0, max).forEach(function (f, i) {
      var more = i === max - 1 && z.length > max ? z.length - max + 1 : 0;
      h += '<div class="thumb-wrap"><button class="thumb" data-gal="' + esc(p.id) + '" data-i="' + i + '" aria-label="Otwórz zdjęcie ' + (i + 1) + ' z ' + z.length + '">' +
        '<img src="' + esc(photoSrc(f, true)) + '" data-path="' + esc(f.mini || f.plik) + '" alt="' + esc(f.podpis || p.nazwa) + '" loading="lazy" decoding="async">' +
        (more ? '<span class="more">+' + more + '</span>' : '') + '</button>' +
        (S.edit ? '<button class="thumb-x" data-act="rm-photo" data-i="' + i + '" aria-label="Usuń zdjęcie ' + (i + 1) + '">×</button>' : '') + '</div>';
    });
    if (S.edit) h += '<label class="thumb-wrap add"><input type="file" accept="image/*" multiple data-act="upload"><span>+<br>Dodaj albo<br>upuść zdjęcia</span></label>';
    return h + '</div>';
  }

  var TRAIL = { 'czerwony': 1, 'niebieski': 1, 'zielony': 1, 'żółty': 1, 'czarny': 1 };
  function trailHTML(list) {
    if (!list || !list.length) return '';
    return '<span class="trail">' + list.map(function (c) {
      return '<span class="tr" data-c="' + (TRAIL[c] ? esc(c) : '') + '"></span>szlak ' + esc(c);
    }).join(', ') + '</span>';
  }
  function statsHTML(x, route) {
    var s = '<span><b>' + fmtKm(x.km) + '</b> km</span><span><b>' + fmtMin(x.min) + '</b></span>';
    if (x.gora) s += '<span>↑ <b>' + x.gora + '</b> m</span>';
    if (route && x.dol) s += '<span>↓ <b>' + x.dol + '</b> m</span>';
    return '<div class="walk-stats">' + s + '</div>';
  }
  function walkHTML(p) {
    if (p._route) {
      var along = (p.miejsca || []).map(function (id) { return S.byId[id]; }).filter(Boolean);
      return '<div class="walk"><div class="walk-h">Trasa w jedną stronę</div>' + statsHTML(p, true) +
        '<div class="walk-from"><span class="p">P</span><span>Start: ' + esc(p.start_nazwa) + (p.meta_nazwa ? ' → ' + esc(p.meta_nazwa) : '') + '<br>' + navLink(p.start) + '</span></div>' +
        (p.wys ? '<div class="walk-from">Wysokość ' + p.wys[0] + '–' + p.wys[1] + ' m n.p.m.</div>' : '') + trailHTML(p.szlak) +
        (along.length ? '<div class="walk-h along">Po drodze</div>' + along.map(function (q) { return placeRow(q, false); }).join('') : '') + '</div>';
    }
    var w = walkOf(p);
    if (!w) return '';
    return '<div class="walk"><div class="walk-h">' + (w.petla ? 'Pętla piesza · tam i z powrotem inną drogą' : 'Dojście pieszo · w jedną stronę') + '</div>' + statsHTML(w, false) +
      '<div class="walk-from"><span class="p">P</span><span>Start' + (w.petla ? ' i meta' : '') + ': ' + esc(w.start_nazwa) + '<br>' + navLink(w.start) + '</span></div>' +
      (w.tam ? '<div class="walk-from">Do samego miejsca ' + fmtKm(w.tam.km) + ' km, ' + fmtMin(w.tam.min) + '</div>' : '') +
      (w.opis ? '<div class="walk-from">' + esc(w.opis) + '</div>' : '') + trailHTML(w.szlak) + '</div>';
  }

  function photosURL(p) {
    var q = p._route ? p.nazwa : p.nazwa + ' ' + (p.miejscowosc || '');
    return 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q.trim());
  }
  function navURL(pt) { return 'https://www.google.com/maps/dir/?api=1&destination=' + pt[0] + ',' + pt[1]; }
  function navLink(pt) { return '<a class="walk-nav" href="' + esc(navURL(pt)) + '" target="_blank" rel="noopener">Nawiguj do P ↗</a>'; }

  function cardHTML(p, inline) {
    var on = p.status === 'odkryte';
    var ed = S.edit && !p._route;
    var woj = p._woj ? S.wojBySlug[p._woj] : null;
    var close = woj ? '#/woj/' + woj.slug : '#/';
    var mine = '';
    if (p.ocena || p.notatka) {
      mine = '<div class="mine">';
      if (p.ocena) {
        var pips = '';
        for (var i = 1; i <= 5; i++) pips += '<span class="' + (i <= p.ocena ? 'on' : '') + '"></span>';
        mine += '<div class="mine-row"><span>Moja ocena</span><span class="pips" role="img" aria-label="Ocena ' + p.ocena + ' na 5">' + pips + '</span></div>';
      }
      if (p.notatka) mine += '<p>' + esc(p.notatka) + '</p>';
      mine += '</div>';
    }
    var sib = siblings(p);
    var dir = navURL(p._route ? p.start : p.wsp);
    var statusText = on ? 'ODBLOKOWANE' + (p.odkryte ? ' · ' + esc(p.odkryte) : '') : 'NIEODBLOKOWANE';
    var status = ed
      ? '<button class="status ' + (on ? 'on' : 'off') + ' editable" data-act="status" title="Kliknij, żeby zmienić">' + statusText + '<span class="status-alt">' + (on ? '→ nieodblokowane' : '→ odblokowane') + '</span></button>'
      : '<span class="status ' + (on ? 'on' : 'off') + '">' + statusText + '</span>';
    var title = '<h1' + (ed ? ' data-rename="' + esc(p.id) + '" title="Dwuklik zmienia nazwę"' : '') + '>' + esc(p.nazwa) + '</h1>';
    return '<div class="' + (inline ? 'card-inline' : 'card-content') + '" data-pid="' + esc(p.id) + '">' +
      '<div class="card-top"><span class="badge ' + (on ? 'on' : 'off') + '">' + icon(p.typ) + '</span>' +
      '<div class="card-top-r">' + (ed ? '<button class="x" data-act="rename" aria-label="Zmień nazwę">✎</button>' : '') +
      '<a class="x" href="' + close + '" aria-label="Zamknij kartę miejsca">×</a></div></div>' +
      (p._route ? '<div class="chips"><span class="chip main">' + icon(p.typ) + esc(S.types[p.typ] ? S.types[p.typ].nazwa : 'Trasa') + '</span></div>' : chipsHTML(p)) +
      '<div>' + title + '<div class="where">' + esc([p._route ? '' : p.miejscowosc, woj ? woj.nazwa.toLowerCase() : ''].filter(Boolean).join(' · ')) + '</div></div>' +
      status +
      (p.opis ? '<p class="desc">' + esc(p.opis) + '</p>' : '') + walkHTML(p) + (p._route ? '' : galleryHTML(p)) + mine +
      '<div class="actions"><a class="btn primary" href="' + esc(p.mapy || dir) + '" target="_blank" rel="noopener"><span>Google Maps</span><span aria-hidden="true">↗</span></a>' +
      '<a class="btn outline" href="' + esc(photosURL(p)) + '" target="_blank" rel="noopener"><span>Zdjęcia</span><span aria-hidden="true">↗</span></a></div>' +
      '<div class="pager"><a href="' + (sib.prev ? hrefOf(sib.prev.id) : '#') + '"' + (sib.prev ? '' : ' aria-disabled="true" tabindex="-1"') + '>← Poprzednie</a>' +
      '<a href="' + (sib.next ? hrefOf(sib.next.id) : '#') + '"' + (sib.next ? '' : ' aria-disabled="true" tabindex="-1"') + '>Następne →</a></div>' +
      (S.edit && !p._route ? '<button class="del-place" data-act="del-place">Usuń miejsce z mapy</button>' : '') +
      '</div>';
  }

  function renderCard(animate) {
    var card = $('#card');
    if (S.route.name === 'place' && !PHONE.matches) {
      var keep = card.scrollTop, wasOpen = !card.hidden;
      card.innerHTML = cardHTML(S.byId[S.route.id], false);
      card.hidden = false;
      if (animate !== false) { card.style.animation = 'none'; void card.offsetWidth; card.style.animation = ''; }
      if (wasOpen && animate === false) card.scrollTop = keep;
    } else {
      card.hidden = true;
      card.innerHTML = '';
    }
  }
  function rerender() { renderPanel(true); renderCard(false); }

  /* ---------------- lightbox ---------------- */

  var LB = { place: null, i: 0 };
  function openGallery(id, i) {
    var p = S.byId[id];
    if (!p || !p.zdjecia || !p.zdjecia.length) return;
    LB.place = p; LB.last = document.activeElement;
    var lb = $('#lb');
    $('.lb-title', lb).textContent = p.nazwa;
    $('.lb-strip', lb).innerHTML = p.zdjecia.map(function (f, k) {
      return '<button class="lb-th" data-k="' + k + '" aria-label="Zdjęcie ' + (k + 1) + '"><img src="' + esc(photoSrc(f, true)) + '" data-path="' + esc(f.mini || f.plik) + '" alt="" loading="lazy"></button>';
    }).join('');
    lb.hidden = false;
    requestAnimationFrame(function () { lb.classList.add('on'); });
    showPhoto(i, 0);
    $('.lb-x', lb).focus();
  }
  function closeGallery() {
    var lb = $('#lb');
    lb.classList.remove('on');
    setTimeout(function () { lb.hidden = true; $('.lb-img', lb).removeAttribute('src'); }, REDUCED ? 0 : 280);
    if (LB.last && LB.last.focus) LB.last.focus();
    LB.place = null;
  }
  function showPhoto(i, dir) {
    var z = LB.place.zdjecia, n = z.length;
    LB.i = (i + n) % n;
    var f = z[LB.i], lb = $('#lb'), img = $('.lb-img', lb);
    img.classList.remove('in-l', 'in-r', 'in');
    void img.offsetWidth;
    img.removeAttribute('data-raw');
    img.setAttribute('data-path', f.plik);
    img.src = photoSrc(f, false);
    img.alt = f.podpis || LB.place.nazwa;
    if (f.w && f.h) { img.width = f.w; img.height = f.h; }
    img.classList.add(dir > 0 ? 'in-r' : dir < 0 ? 'in-l' : 'in');
    $('.lb-cap', lb).textContent = f.podpis || '';
    $('.lb-count', lb).textContent = (LB.i + 1) + ' / ' + n;
    $$('.lb-th', lb).forEach(function (t, k) {
      t.classList.toggle('on', k === LB.i);
      if (k === LB.i) t.scrollIntoView({ block: 'nearest', inline: 'center' });
    });
    lb.classList.toggle('single', n < 2);
    [1, -1].forEach(function (d) { var x = z[(LB.i + d + n) % n]; if (x && !x._src) { var pre = new Image(); pre.src = x.plik; } });
  }
  function bindGallery() {
    var lb = $('#lb');
    document.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-gal]');
      if (t) { e.preventDefault(); openGallery(t.getAttribute('data-gal'), +t.getAttribute('data-i')); }
    });
    $('.lb-x', lb).addEventListener('click', closeGallery);
    $('.lb-nav.prev', lb).addEventListener('click', function () { showPhoto(LB.i - 1, -1); });
    $('.lb-nav.next', lb).addEventListener('click', function () { showPhoto(LB.i + 1, 1); });
    $('.lb-strip', lb).addEventListener('click', function (e) {
      var t = e.target.closest('.lb-th');
      if (t) { var k = +t.getAttribute('data-k'); showPhoto(k, k > LB.i ? 1 : -1); }
    });
    lb.addEventListener('click', function (e) {
      if (Date.now() - (LB.swipedAt || 0) < 350) return;
      if (e.target === lb || e.target.classList.contains('lb-stage') || e.target.classList.contains('lb-fig')) closeGallery();
    });
    document.addEventListener('keydown', function (e) {
      if (!LB.place) return;
      if (e.key === 'Escape') closeGallery();
      else if (e.key === 'ArrowRight') showPhoto(LB.i + 1, 1);
      else if (e.key === 'ArrowLeft') showPhoto(LB.i - 1, -1);
    });
    var x0 = null;
    lb.addEventListener('pointerdown', function (e) { x0 = e.clientX; });
    lb.addEventListener('pointerup', function (e) {
      if (x0 === null || !LB.place) return;
      var dx = e.clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) { LB.swipedAt = Date.now(); showPhoto(LB.i + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); }
    });
    // A photo just uploaded is not on the public site for about a minute; fall back to the repository copy.
    document.addEventListener('error', function (e) {
      var t = e.target;
      if (t && t.tagName === 'IMG' && t.getAttribute('data-path') && !t.getAttribute('data-raw')) {
        t.setAttribute('data-raw', '1');
        t.src = RAW + t.getAttribute('data-path');
      }
    }, true);
  }

  /* ---------------- editing: GitHub as the database ---------------- */

  var GH = {
    token: stored(TOKEN_KEY),
    req: function (path, opt) {
      opt = opt || {};
      var h = { Authorization: 'Bearer ' + GH.token, 'X-GitHub-Api-Version': '2022-11-28',
        Accept: opt.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' };
      if (opt.body) h['Content-Type'] = 'application/json';
      return fetch('https://api.github.com/repos/' + REPO.owner + '/' + REPO.name + path, {
        method: opt.method || 'GET', headers: h, cache: 'no-store', body: opt.body ? JSON.stringify(opt.body) : undefined
      }).then(function (r) {
        if (!r.ok) { var e = new Error('GitHub ' + r.status); e.status = r.status; throw e; }
        return opt.raw ? r.text() : (r.status === 204 ? null : r.json());
      });
    },
    read: function (path, ref) {
      return GH.req('/contents/' + path.split('/').map(encodeURIComponent).join('/') + '?ref=' + (ref || REPO.branch), { raw: true });
    },
    /* One commit with all changed files. build(read) returns [{path, text} | {path, base64} | {path, remove: true}]. */
    commit: function (message, build) {
      var attempt = 0;
      function run() {
        var head, base;
        return GH.req('/git/ref/heads/' + REPO.branch).then(function (ref) {
          head = ref.object.sha;
          return GH.req('/git/commits/' + head);
        }).then(function (c) {
          base = c.tree.sha;
          return build(function (p) { return GH.read(p, head); });
        }).then(function (files) {
          var tree = [];
          return files.reduce(function (pr, f) {
            return pr.then(function () {
              if (f.remove) { tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null }); return; }
              return GH.req('/git/blobs', { method: 'POST', body: f.base64 != null ? { content: f.base64, encoding: 'base64' } : { content: f.text, encoding: 'utf-8' } })
                .then(function (b) { tree.push({ path: f.path, mode: '100644', type: 'blob', sha: b.sha }); });
            });
          }, Promise.resolve()).then(function () { return tree; });
        }).then(function (tree) {
          return GH.req('/git/trees', { method: 'POST', body: { base_tree: base, tree: tree } });
        }).then(function (t) {
          return GH.req('/git/commits', { method: 'POST', body: { message: message + '\n\nZmiana ze strony (tryb edycji).', tree: t.sha, parents: [head] } });
        }).then(function (nc) {
          return GH.req('/git/refs/heads/' + REPO.branch, { method: 'PATCH', body: { sha: nc.sha } });
        }).catch(function (e) {
          if (e.status === 422 && attempt++ < 2) return run(); // someone else committed meanwhile: redo on top
          throw e;
        });
      }
      return run();
    }
  };

  function saveError(e) {
    if (e.status === 401) return 'Klucz nie działa albo wygasł. Wyłącz edycję i wklej nowy klucz.';
    if (e.status === 403 || e.status === 404) return 'Klucz nie ma prawa zapisu do repozytorium „wycieczki”.';
    return 'Nie udało się zapisać (' + (e.message || e) + '). Odśwież stronę, żeby zobaczyć zapisaną wersję.';
  }
  function save(message, build) {
    if (!S.edit) return Promise.resolve(false);
    toast('Zapisuję…', 'busy');
    var job = S.saveQ.then(function () { return GH.commit(message, build); })
      .then(function () { toast('Zapisane. Wersja dla innych odświeży się za około minutę.', 'ok'); return true; })
      .catch(function (e) { toast(saveError(e), 'err', 9000); return false; });
    S.saveQ = job;
    return job;
  }
  function jsonText(d) { return JSON.stringify(d, null, 1) + '\n'; }
  function savePlace(id, fn, message, extraFiles) {
    return save(message, function (read) {
      return read('data/miejsca.json').then(function (txt) {
        var d = JSON.parse(txt);
        var q = d.miejsca.filter(function (x) { return x.id === id; })[0];
        if (!q) throw new Error('nie ma miejsca ' + id);
        var more = fn(q) || [];
        return (extraFiles || []).concat(more, [{ path: 'data/miejsca.json', text: jsonText(d) }]);
      });
    });
  }

  /* change a place here and in the repository */
  function editPlace(id, fn, message) {
    var p = S.byId[id];
    fn(p);
    p._groups = groupsOf(p);
    recount(); refreshPlaces(); refreshHot(); rerender();
    return savePlace(id, function (q) { fn(q); }, message);
  }
  function editKat(fn, message) { return editKatPlaces(fn, null, message); }

  function slug(s) {
    var map = { 'ą': 'a', 'ć': 'c', 'ę': 'e', 'ł': 'l', 'ń': 'n', 'ó': 'o', 'ś': 's', 'ź': 'z', 'ż': 'z' };
    return s.toLowerCase().replace(/[ąćęłńóśźż]/g, function (c) { return map[c]; }).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kategoria';
  }
  function freeId(base, taken) { var id = base, i = 2; while (taken(id)) id = base + '-' + i++; return id; }
  /* icons drawn on the map are cached: drop them so a changed icon is redrawn */
  function dropIcons(t) {
    if (!S.ready) return;
    ['on', 'off'].forEach(function (s) { if (map.hasImage('ico-' + t + '-' + s)) map.removeImage('ico-' + t + '-' + s); });
  }
  function afterKat() {
    S.places.forEach(function (p) { p._groups = groupsOf(p); });
    S.routes.forEach(function (r) { r._groups = groupsOf(r); });
    recount(); refreshPlaces(); refreshHot(); rerender();
  }
  /* change categories (and, if needed, the places using them) here and in the repository, in one commit */
  function editKatPlaces(fnKat, fnPlaces, message) {
    fnKat(S.kat);
    if (fnPlaces) S.places.forEach(fnPlaces);
    S.types = S.kat.typy; S.groups = S.kat.grupy;
    S.groupById = {}; S.groups.forEach(function (g) { S.groupById[g.id] = g; });
    afterKat();
    return save(message, function (read) {
      return Promise.all([read('data/kategorie.json'), fnPlaces ? read('data/miejsca.json') : null]).then(function (t) {
        var k = JSON.parse(t[0]); fnKat(k);
        var out = [{ path: 'data/kategorie.json', text: jsonText(k) }];
        if (fnPlaces) { var m = JSON.parse(t[1]); m.miejsca.forEach(fnPlaces); out.push({ path: 'data/miejsca.json', text: jsonText(m) }); }
        return out;
      });
    });
  }

  function iconChoices(current) {
    var seen = {}, out = '';
    Object.keys(S.types).forEach(function (t) {
      var d = S.types[t].d;
      if (seen[d]) return;
      seen[d] = 1;
      out += '<button class="ico-pick' + (t === current ? ' on' : '') + '" data-pick="' + t + '" title="' + esc(S.types[t].nazwa) + '">' + icon(t) + '</button>';
    });
    return '<div class="ico-grid">' + out + '</div>';
  }
  /* small dialog builder on top of #dlg; ok(values) returns false to keep it open */
  function askDialog(title, body, okLabel, ok) {
    var d = $('#dlg'), box = $('.dlg-box', d);
    box.innerHTML = '<h2 id="dlg-title">' + esc(title) + '</h2>' + body + '<p class="small" id="dlg-msg"></p>' +
      '<div class="dlg-actions"><button class="btn-ghost" data-dlg="close">Anuluj</button><button class="btn-ok" data-dlg="ok">' + esc(okLabel) + '</button></div>';
    S.dlgOk = ok;
    d.hidden = false;
    requestAnimationFrame(function () { d.classList.add('on'); });
    var f = $('input[type=text]', box) || $('[data-dlg="ok"]', box);
    if (f) f.focus();
  }
  function dlgValues() {
    var box = $('#dlg .dlg-box'), pick = $('.ico-pick.on', box), name = $('#dlg-name', box), sel = $('#dlg-sel', box);
    return { name: name ? name.value.trim().replace(/\s+/g, ' ') : '', icon: pick ? pick.getAttribute('data-pick') : null, sel: sel ? sel.value : null };
  }

  function addGroup() {
    askDialog('Nowa kategoria', '<label class="fld"><span>Nazwa</span><input type="text" id="dlg-name" autocomplete="off"></label><p class="small">Ikona</p>' + iconChoices(''), 'Dodaj', function (v) {
      if (!v.name) { $('#dlg-msg').textContent = 'Wpisz nazwę.'; return false; }
      if (!v.icon) { $('#dlg-msg').textContent = 'Wybierz ikonę.'; return false; }
      var id = freeId(slug(v.name), function (x) { return S.groupById[x]; });
      editKatPlaces(function (k) {
        if (!k.grupy.some(function (g) { return g.id === id; })) k.grupy.splice(Math.max(0, k.grupy.length), 0, { id: id, nazwa: v.name, ikona: v.icon });
      }, null, 'Nowa kategoria: ' + v.name);
    });
  }
  function addType(gid) {
    askDialog('Nowa podkategoria w: ' + S.groupById[gid].nazwa, '<label class="fld"><span>Nazwa</span><input type="text" id="dlg-name" autocomplete="off"></label><p class="small">Ikona na mapie</p>' + iconChoices(''), 'Dodaj', function (v) {
      if (!v.name) { $('#dlg-msg').textContent = 'Wpisz nazwę.'; return false; }
      if (!v.icon) { $('#dlg-msg').textContent = 'Wybierz ikonę.'; return false; }
      var id = freeId(slug(v.name), function (x) { return S.types[x]; }), d = S.types[v.icon].d;
      editKatPlaces(function (k) { if (!k.typy[id]) k.typy[id] = { nazwa: v.name, grupa: gid, d: d }; }, null,
        'Nowa podkategoria: ' + v.name + ' (' + S.groupById[gid].nazwa + ')');
    });
  }
  function pickIcon(kind, id) {
    var cur = kind === 'g' ? S.groupById[id].ikona : id;
    askDialog('Ikona: ' + (kind === 'g' ? S.groupById[id].nazwa : S.types[id].nazwa), iconChoices(cur), 'Zapisz', function (v) {
      if (!v.icon || v.icon === cur) return;
      if (kind === 'g') {
        var ic = v.icon;
        editKatPlaces(function (k) { k.grupy.forEach(function (g) { if (g.id === id) g.ikona = ic; }); }, null, 'Ikona kategorii: ' + S.groupById[id].nazwa);
      } else {
        var d = S.types[v.icon].d;
        dropIcons(id);
        editKatPlaces(function (k) { if (k.typy[id]) k.typy[id].d = d; }, null, 'Ikona podkategorii: ' + S.types[id].nazwa);
      }
    });
  }
  function moveGroup(id, dir) {
    editKatPlaces(function (k) {
      var i = k.grupy.findIndex(function (g) { return g.id === id; }), j2 = i + dir;
      if (i < 0 || j2 < 0 || j2 >= k.grupy.length) return;
      var g = k.grupy.splice(i, 1)[0]; k.grupy.splice(j2, 0, g);
    }, null, 'Kolejność kategorii: ' + S.groupById[id].nazwa + (dir < 0 ? ' w górę' : ' w dół'));
  }
  function deleteGroup(id) {
    var types = Object.keys(S.types).filter(function (t) { return S.types[t].grupa === id; });
    if (types.length) { toast('Najpierw przenieś albo usuń podkategorie z „' + S.groupById[id].nazwa + '”.', 'err', 6000); return; }
    var name = S.groupById[id].nazwa;
    askDialog('Usunąć kategorię „' + name + '”?', '<p>Jest pusta, nic na mapie się nie zmieni.</p>', 'Usuń', function () {
      S.filter.groups = S.filter.groups.filter(function (g) { return g !== id; });
      editKatPlaces(function (k) { k.grupy = k.grupy.filter(function (g) { return g.id !== id; }); }, null, 'Usunięta kategoria: ' + name);
    });
  }
  function moveType(t, gid) {
    var from = S.groupById[S.types[t].grupa].nazwa;
    editKatPlaces(function (k) { if (k.typy[t]) k.typy[t].grupa = gid; }, null, 'Podkategoria ' + S.types[t].nazwa + ': ' + from + ' → ' + S.groupById[gid].nazwa);
  }
  function deleteType(t) {
    var name = S.types[t].nazwa, n = typeUse(t);
    var others = Object.keys(S.types).filter(function (x) { return x !== t && !isRouteType(x); });
    var def = others.filter(function (x) { return S.types[x].grupa === S.types[t].grupa; })[0] || others[0];
    var body = n
      ? '<p>Ma ją ' + n + ' ' + (n === 1 ? 'miejsce' : 'miejsc') + '. Jeśli to ich główna podkategoria, dostaną tę:</p>' +
        '<label class="fld"><span>Zamiast niej</span><select id="dlg-sel">' + S.groups.filter(function (g) { return g.id !== LOCKED_GROUP; }).map(function (g) {
          var opts = others.filter(function (x) { return S.types[x].grupa === g.id; });
          return opts.length ? '<optgroup label="' + esc(g.nazwa) + '">' + opts.map(function (x) { return '<option value="' + x + '"' + (x === def ? ' selected' : '') + '>' + esc(S.types[x].nazwa) + '</option>'; }).join('') + '</optgroup>' : '';
        }).join('') + '</select></label><p class="small">Jako dodatkowa po prostu zniknie z tych miejsc.</p>'
      : '<p>Nie ma jej żadne miejsce.</p>';
    askDialog('Usunąć podkategorię „' + name + '”?', body, 'Usuń', function (v) {
      var rep = v.sel;
      S.filter.types = S.filter.types.filter(function (x) { return x !== t; });
      editKatPlaces(function (k) {
        delete k.typy[t];
        k.grupy.forEach(function (g) {
          if (g.ikona === t) g.ikona = Object.keys(k.typy).filter(function (x) { return k.typy[x].grupa === g.id; })[0] || rep || Object.keys(k.typy)[0];
        });
      }, n ? function (p) {
        if (p.typ === t) { p.typ = rep; p.dodatkowe = (p.dodatkowe || []).filter(function (x) { return x !== rep; }); }
        if (p.dodatkowe) p.dodatkowe = p.dodatkowe.filter(function (x) { return x !== t; });
      } : null, 'Usunięta podkategoria: ' + name + (n ? ' (zamiana na ' + S.types[rep].nazwa + ')' : ''));
    });
  }
  function renameType(t, el) {
    var cur = S.types[t].nazwa, inp = document.createElement('input');
    inp.className = 'rename'; inp.value = cur;
    el.textContent = ''; el.appendChild(inp); inp.focus(); inp.select();
    var done = false;
    function finish(ok) {
      if (done) return; done = true;
      var v = inp.value.trim().replace(/\s+/g, ' ');
      if (!ok || !v || v === cur) { rerender(); return; }
      editKatPlaces(function (k) { if (k.typy[t]) k.typy[t].nazwa = v; }, null, 'Podkategoria: ' + cur + ' → ' + v);
    }
    inp.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false); });
    inp.addEventListener('blur', function () { finish(true); });
  }

  function bindManager() {
    body.addEventListener('click', function (e) {
      var km = e.target.closest('[data-km]');
      if (km) { S.katMode = km.getAttribute('data-km'); renderPanel(true); return; }
      var b = e.target.closest('[data-k]');
      if (!b || !S.edit || S.katMode !== 'edit' || b.tagName === 'SELECT') return;
      var k = b.getAttribute('data-k'), g = b.closest('[data-g]'), t = b.closest('[data-t]');
      var gid = g && g.getAttribute('data-g'), tid = t && t.getAttribute('data-t');
      if (k === 'gadd') addGroup();
      else if (k === 'tadd') addType(gid);
      else if (k === 'gup') moveGroup(gid, -1);
      else if (k === 'gdown') moveGroup(gid, 1);
      else if (k === 'gdel') deleteGroup(gid);
      else if (k === 'tdel') deleteType(tid);
      else if (k === 'gicon') pickIcon('g', gid);
      else if (k === 'ticon') pickIcon('t', tid);
    });
    body.addEventListener('dblclick', function (e) {
      if (!S.edit || S.katMode !== 'edit') return;
      var n = e.target.closest('[data-k="grename"], [data-k="trename"]');
      if (!n) return;
      e.preventDefault();
      if (n.getAttribute('data-k') === 'grename') startRename('g', n.closest('[data-g]').getAttribute('data-g'), n);
      else renameType(n.closest('[data-t]').getAttribute('data-t'), n);
    });
    body.addEventListener('change', function (e) {
      if (e.target.getAttribute('data-k') !== 'tmove' || !S.edit) return;
      var t = e.target.closest('[data-t]').getAttribute('data-t');
      if (e.target.value !== S.types[t].grupa) moveType(t, e.target.value);
    });
    $('#dlg').addEventListener('click', function (e) {
      var p = e.target.closest('.ico-pick');
      if (p) { $$('.ico-pick', $('#dlg')).forEach(function (x) { x.classList.toggle('on', x === p); }); return; }
      var ok = e.target.closest('[data-dlg="ok"]');
      if (ok && S.dlgOk) { var keep = S.dlgOk(dlgValues()) === false; if (!keep) { S.dlgOk = null; closeDialog(); } }
    });
    $('#dlg').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.id === 'dlg-name' && S.dlgOk) { e.preventDefault(); $('[data-dlg="ok"]', $('#dlg')).click(); }
    });
  }

  function startRename(kind, id, el) {
    if (!el || !S.edit || (kind === 'p' && S.byId[id] && S.byId[id]._route)) return;
    var cur = kind === 'p' ? S.byId[id].nazwa : S.groupById[id].nazwa;
    var inp = document.createElement('input');
    inp.className = 'rename';
    inp.value = cur;
    inp.setAttribute('aria-label', 'Nowa nazwa');
    el.textContent = '';
    el.appendChild(inp);
    inp.focus(); inp.select();
    var done = false;
    function finish(ok) {
      if (done) return;
      done = true;
      var v = inp.value.trim().replace(/\s+/g, ' ');
      if (!ok || !v || v === cur) { rerender(); return; }
      if (kind === 'p') editPlace(id, function (q) { q.nazwa = v; }, 'Nazwa: ' + cur + ' → ' + v);
      else editKat(function (k) { k.grupy.forEach(function (g) { if (g.id === id) g.nazwa = v; }); }, 'Kategoria: ' + cur + ' → ' + v);
    }
    inp.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') finish(false);
    });
    inp.addEventListener('blur', function () { finish(true); });
    inp.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); });
  }

  function monthNow() { var d = new Date(); return ROMAN[d.getMonth()] + ' ' + d.getFullYear(); }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }

  /* photos are resized and re-encoded in the browser, which also drops EXIF (GPS, phone model) */
  function encode(bmp, edge, q) {
    var s = Math.min(1, edge / Math.max(bmp.width, bmp.height));
    var w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    return new Promise(function (res, rej) {
      c.toBlob(function (b) {
        if (!b) return rej(new Error('kodowanie'));
        if (b.type === 'image/webp') return res({ blob: b, w: w, h: h, ext: 'webp' });
        c.toBlob(function (j) { res({ blob: j, w: w, h: h, ext: 'jpg' }); }, 'image/jpeg', q + 0.04);
      }, 'image/webp', q);
    });
  }
  function blobB64(b) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(',')[1]); };
      r.onerror = rej;
      r.readAsDataURL(b);
    });
  }
  function processImage(file) {
    return createImageBitmap(file, { imageOrientation: 'from-image' })
      .catch(function () { return createImageBitmap(file); })
      .catch(function () { throw new Error('nie umiem otworzyć „' + file.name + '” (zapisz je jako JPG)'); })
      .then(function (bmp) { return Promise.all([encode(bmp, 2000, 0.82), encode(bmp, 640, 0.76)]); })
      .then(function (r) {
        return Promise.all([blobB64(r[0].blob), blobB64(r[1].blob)]).then(function (b) {
          return { full64: b[0], mini64: b[1], w: r[0].w, h: r[0].h, ext: r[0].ext,
            fullURL: URL.createObjectURL(r[0].blob), miniURL: URL.createObjectURL(r[1].blob) };
        });
      });
  }
  function photoNr(f) { var m = /\/(\d+)\.\w+$/.exec(f.plik || ''); return m ? +m[1] : 0; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function uploadPhotos(id, fileList) {
    var p = S.byId[id], files = Array.prototype.slice.call(fileList), prepared = [];
    if (!files.length) return;
    toast('Przygotowuję zdjęcia: 0 z ' + files.length, 'busy');
    files.reduce(function (pr, file, k) {
      return pr.then(function () {
        return processImage(file).then(function (x) {
          prepared.push(x);
          toast('Przygotowuję zdjęcia: ' + (k + 1) + ' z ' + files.length, 'busy');
        });
      });
    }, Promise.resolve()).then(function () {
      var added = [];
      return savePlace(id, function (q) {
        q.zdjecia = q.zdjecia || [];
        var nr = q.zdjecia.reduce(function (m, f) { return Math.max(m, photoNr(f)); }, 0), out = [];
        added = [];
        prepared.forEach(function (x) {
          nr++;
          var base = 'zdjecia/' + id + '/' + pad2(nr);
          var entry = { plik: base + '.' + x.ext, mini: base + '-m.' + x.ext, w: x.w, h: x.h, podpis: '' };
          out.push({ path: entry.plik, base64: x.full64 }, { path: entry.mini, base64: x.mini64 });
          q.zdjecia.push(entry);
          added.push(Object.assign({}, entry, { _src: x.fullURL, _mini: x.miniURL }));
        });
        return out;
      }, 'Zdjęcia: ' + p.nazwa + ' (+' + prepared.length + ')').then(function (ok) {
        if (!ok) return;
        p.zdjecia = (p.zdjecia || []).concat(added);
        rerender();
      });
    }).catch(function (e) { toast('Nie udało się dodać zdjęć: ' + (e.message || e), 'err', 9000); });
  }

  function removePhoto(id, i) {
    var p = S.byId[id], f = p.zdjecia && p.zdjecia[i];
    if (!f) return;
    p.zdjecia.splice(i, 1);
    rerender();
    savePlace(id, function (q) {
      var gone = [];
      q.zdjecia = (q.zdjecia || []).filter(function (x) {
        if (x.plik !== f.plik) return true;
        gone.push({ path: x.plik, remove: true });
        if (x.mini) gone.push({ path: x.mini, remove: true });
        return false;
      });
      return gone;
    }, 'Zdjęcie usunięte: ' + p.nazwa);
  }

  function deletePlace(id) {
    var p = S.byId[id], n = (p.zdjecia || []).length;
    askDialog('Usunąć „' + p.nazwa + '”?', '<p>Miejsce zniknie z mapy' + (n ? ' razem z ' + n + ' ' + (n === 1 ? 'zdjęciem' : 'zdjęciami') : '') +
      '. Gdybyś zmienił zdanie, poproś Claude: wszystko zostaje w historii repozytorium i da się przywrócić.</p>', 'Usuń', function () {
      var woj = p._woj, name = p.nazwa;
      S.places = S.places.filter(function (x) { return x.id !== id; });
      delete S.byId[id];
      recount(); refreshPlaces();
      go(woj ? '#/woj/' + woj : '#/');
      save('Usunięte miejsce: ' + name, function (read) {
        return read('data/miejsca.json').then(function (txt) {
          var d = JSON.parse(txt), gone = [];
          d.miejsca = d.miejsca.filter(function (x) {
            if (x.id !== id) return true;
            (x.zdjecia || []).forEach(function (f) { gone.push({ path: f.plik, remove: true }); if (f.mini) gone.push({ path: f.mini, remove: true }); });
            return false;
          });
          return gone.concat([{ path: 'data/miejsca.json', text: jsonText(d) }]);
        });
      });
    });
  }

  /* drop photos straight onto a place card */
  function bindDrop() {
    function isFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; }
    function zone(e) { var c = e.target.closest && e.target.closest('[data-pid]'); return c && !S.byId[c.getAttribute('data-pid')]._route ? c : null; }
    document.addEventListener('dragover', function (e) {
      if (!S.edit || !isFiles(e)) return;
      e.preventDefault();                       // never let the browser open the dropped file
      var z = zone(e);
      e.dataTransfer.dropEffect = z ? 'copy' : 'none';
      $$('.drop-on').forEach(function (x) { if (x !== z) x.classList.remove('drop-on'); });
      if (z) z.classList.add('drop-on');
    });
    document.addEventListener('dragleave', function (e) {
      if (!e.relatedTarget) $$('.drop-on').forEach(function (x) { x.classList.remove('drop-on'); });
    });
    document.addEventListener('drop', function (e) {
      if (!S.edit || !isFiles(e)) return;
      e.preventDefault();
      $$('.drop-on').forEach(function (x) { x.classList.remove('drop-on'); });
      var z = zone(e);
      if (!z) return;
      var files = Array.prototype.filter.call(e.dataTransfer.files, function (f) { return /^image\//.test(f.type) || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name); });
      if (files.length) uploadPhotos(z.getAttribute('data-pid'), files);
      else toast('To nie wygląda na zdjęcie.', 'err');
    });
  }

  function bindEditing() {
    // card and phone panel: category selects, status, photos
    document.addEventListener('change', function (e) {
      var t = e.target, act = t.getAttribute && t.getAttribute('data-act');
      if (!act || !S.edit) return;
      var host = t.closest('[data-pid]'), id = host && host.getAttribute('data-pid');
      if (!id) return;
      var p = S.byId[id];
      if (act === 'typ' && t.value && t.value !== p.typ) {
        var v = t.value;
        editPlace(id, function (q) { q.typ = v; q.dodatkowe = (q.dodatkowe || []).filter(function (x) { return x !== v; }); },
          'Kategoria główna: ' + p.nazwa + ' → ' + S.types[v].nazwa);
      } else if (act === 'add-extra' && t.value) {
        var a = t.value;
        editPlace(id, function (q) { q.dodatkowe = uniq((q.dodatkowe || []).concat([a])); }, 'Kategoria dodana: ' + p.nazwa + ' + ' + S.types[a].nazwa);
      } else if (act === 'upload' && t.files && t.files.length) {
        uploadPhotos(id, t.files);
        t.value = '';
      }
    });
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-act]');
      if (!b || !S.edit || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
      var act = b.getAttribute('data-act'), host = b.closest('[data-pid]'), id = host && host.getAttribute('data-pid');
      if (!id) return;
      var p = S.byId[id];
      if (act === 'rm-extra') {
        var t = b.getAttribute('data-t');
        e.preventDefault();
        editPlace(id, function (q) { q.dodatkowe = (q.dodatkowe || []).filter(function (x) { return x !== t; }); }, 'Kategoria usunięta: ' + p.nazwa + ' − ' + S.types[t].nazwa);
      } else if (act === 'status') {
        var toOn = p.status !== 'odkryte', when = monthNow();
        snd(toOn ? 'discover' : 'close');
        editPlace(id, function (q) { q.status = toOn ? 'odkryte' : 'do-odkrycia'; q.odkryte = toOn ? when : null; },
          (toOn ? 'Odblokowane: ' : 'Nieodblokowane: ') + p.nazwa);
      } else if (act === 'del-place') {
        deletePlace(id);
      } else if (act === 'rename') {
        startRename('p', id, $('[data-rename]', host));
      } else if (act === 'rm-photo') {
        e.preventDefault(); e.stopPropagation();
        if (!b.classList.contains('confirm')) {
          b.classList.add('confirm'); b.textContent = 'Usuń?';
          setTimeout(function () { if (b.isConnected) { b.classList.remove('confirm'); b.textContent = '×'; } }, 3000);
          return;
        }
        removePhoto(id, +b.getAttribute('data-i'));
      }
    });
    document.addEventListener('dblclick', function (e) {
      if (!S.edit) return;
      var h = e.target.closest && e.target.closest('[data-rename]');
      if (h) { e.preventDefault(); startRename('p', h.getAttribute('data-rename'), h); }
    });

    // left panel: one click opens, a double click renames (rows re-render on navigation, so we wait a moment)
    var clickT = null, clickKey = null;
    body.addEventListener('click', function (e) {
      if (!S.edit || (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') || e.target.closest('[data-exp]')) return;
      var row = e.target.closest('a[data-place]'), catEl = e.target.closest('.cat'), gname = catEl && catEl.querySelector('.name');
      if (!row && !gname) return;
      var tid = gname && gname.getAttribute('data-tid');
      var key = row ? 'p:' + row.getAttribute('data-place') : tid ? 't:' + tid : 'g:' + gname.getAttribute('data-gid');
      e.preventDefault();
      if (clickT && clickKey === key) {
        clearTimeout(clickT); clickT = null;
        if (row) startRename('p', row.getAttribute('data-place'), $('.nm', row));
        else if (tid) renameType(tid, gname);
        else startRename('g', gname.getAttribute('data-gid'), gname);
        return;
      }
      clearTimeout(clickT);
      clickKey = key;
      var href = row && row.getAttribute('href'), cb = gname && gname.parentNode.querySelector('input');
      clickT = setTimeout(function () {
        clickT = null;
        if (href) go(href);
        else if (cb && !cb.disabled) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change', { bubbles: true })); }
      }, 260);
    });

    $('#key').addEventListener('click', openEditDialog);
    $('#dlg').addEventListener('click', function (e) {
      var a = e.target.closest('[data-dlg]');
      if (e.target.id === 'dlg' || (a && a.getAttribute('data-dlg') === 'close')) closeDialog();
      else if (a && a.getAttribute('data-dlg') === 'logout') { GH.token = null; store(TOKEN_KEY, null); setEdit(false); closeDialog(); toast('Edycja wyłączona.', 'ok'); }
      else if (a && a.getAttribute('data-dlg') === 'login') login();
    });
    $('#dlg').addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeDialog();
      if (e.key === 'Enter' && e.target.id === 'dlg-token') login();
    });
  }

  function openEditDialog() {
    var d = $('#dlg'), box = $('.dlg-box', d);
    box.innerHTML = S.edit
      ? '<h2 id="dlg-title">Tryb edycji jest włączony</h2>' +
        '<p>Dwuklik na nazwie miejsca w liście lub w karcie zmienia nazwę. W karcie zmienisz kategorie i status oraz dodasz zdjęcia. W zakładce Kategorie → „Edytuj kategorie” dodasz, usuniesz, przestawisz i przeniesiesz kategorie i podkategorie.</p>' +
        '<p class="small">Klucz jest zapisany tylko w tej przeglądarce.</p>' +
        '<div class="dlg-actions"><button class="btn-ghost" data-dlg="logout">Wyłącz edycję</button><button class="btn-ok" data-dlg="close">Gotowe</button></div>'
      : '<h2 id="dlg-title">Tryb edycji</h2>' +
        '<p>Wklej klucz dostępu do repozytorium <b>wycieczki</b> z GitHuba. Zostaje tylko w tej przeglądarce i nikt inny go nie zobaczy.</p>' +
        '<label class="fld"><span>Klucz</span><input type="password" id="dlg-token" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></label>' +
        '<p class="small" id="dlg-msg"></p>' +
        '<div class="dlg-actions"><button class="btn-ghost" data-dlg="close">Anuluj</button><button class="btn-ok" data-dlg="login">Włącz edycję</button></div>';
    d.hidden = false;
    requestAnimationFrame(function () { d.classList.add('on'); });
    var f = $('#dlg-token') || $('[data-dlg="close"]', d);
    if (f) f.focus();
  }
  function closeDialog() {
    var d = $('#dlg');
    d.classList.remove('on');
    setTimeout(function () { d.hidden = true; }, REDUCED ? 0 : 200);
  }
  function login() {
    var inp = $('#dlg-token'), msg = $('#dlg-msg');
    if (!inp) return;
    var t = inp.value.trim();
    if (!t) { msg.textContent = 'Wklej klucz.'; return; }
    msg.textContent = 'Sprawdzam…';
    GH.token = t;
    GH.req('/git/ref/heads/' + REPO.branch).then(function () {
      store(TOKEN_KEY, t);
      return loadFresh();
    }).then(function () {
      setEdit(true); closeDialog();
      toast('Edycja włączona.', 'ok');
    }).catch(function (e) {
      GH.token = stored(TOKEN_KEY);
      msg.textContent = e.status === 401 ? 'Ten klucz nie działa. Sprawdź, czy skopiowałeś go w całości.' : 'Klucz nie ma dostępu do repozytorium „wycieczki”.';
    });
  }
  function setEdit(on) {
    S.edit = on;
    document.body.classList.toggle('editing', on);
    $('#key').setAttribute('aria-pressed', String(on));
    rerender();
  }
  /* in edit mode data comes straight from the repository, so a reload never shows an older version */
  function loadFresh() {
    return Promise.all([GH.read('data/miejsca.json'), GH.read('data/kategorie.json')]).then(function (d) {
      setData(JSON.parse(d[0]), JSON.parse(d[1]));
      S.route = parse();
      if (S.ready) applyRoute(true);
    });
  }

  var toastT;
  function toast(text, kind, ms) {
    var t = $('#toast');
    t.textContent = text;
    t.className = 'toast glass ' + (kind || '');
    t.hidden = false;
    clearTimeout(toastT);
    if (kind !== 'busy') toastT = setTimeout(function () { t.hidden = true; }, ms || 3500);
  }

  /* ---------------- interactions ---------------- */

  function setSheet(n) {
    S.sheet = Math.max(0, Math.min(2, n));
    $('#panel').setAttribute('data-sheet', String(S.sheet));
    $('[data-sheet-dir="up"]').disabled = S.sheet >= 2;
    $('[data-sheet-dir="down"]').disabled = S.sheet <= 0;
  }

  function bindUI() {
    body = $('#panel-body');
    tip = $('#tip');

    $$('.tab').forEach(function (t) {
      t.addEventListener('click', function () {
        S.tab = t.getAttribute('data-tab');
        snd('tick');
        if (PHONE.matches && S.sheet === 0) setSheet(1);
        renderPanel();
      });
    });
    $$('.seg button').forEach(function (b) {
      b.addEventListener('click', function () {
        var st = S.filter.stat, k = b.getAttribute('data-status');
        st[k] = !st[k];
        // both on = everything, one on = only those, none = nothing
        S.filter.status = st['odkryte'] && st['do-odkrycia'] ? 'all' : st['odkryte'] ? 'odkryte' : st['do-odkrycia'] ? 'do-odkrycia' : 'none';
        renderTabs();
        snd('tick');
        refreshPlaces(); renderPanel(); if (S.route.name === 'place') renderCard(false);
      });
    });
    body.addEventListener('change', function (e) {
      var g = e.target.getAttribute && e.target.getAttribute('data-group'), t = e.target.getAttribute && e.target.getAttribute('data-type');
      if (!g && !t) return;
      snd('tick');
      if (g) toggleGroup(g, e.target.checked);
      else toggleType(t, e.target.checked);
      refreshPlaces(); renderPanel();
    });
    body.addEventListener('click', function (e) {
      var ex = e.target.closest('[data-exp]');
      if (ex) { e.preventDefault(); e.stopPropagation(); var gx = ex.getAttribute('data-exp'); S.expanded[gx] = !ex.classList.contains('open'); renderPanel(true); return; }
      if (e.target.closest('[data-clear]')) { S.filter.groups = []; S.filter.types = []; refreshPlaces(); renderPanel(); }
    });
    body.addEventListener('mouseover', function (e) {
      var row = e.target.closest('[data-place]');
      if (S.ready) setHot(row ? row.getAttribute('data-place') : null);
      var wr = e.target.closest('[data-woj]');
      if (S.ready) setHoverWoj(wr && wr.getAttribute('data-woj') !== currentRegion() ? wr.getAttribute('data-woj') : null);
    });
    body.addEventListener('mouseleave', function () { if (S.ready) { setHot(null); setHoverWoj(null); } });

    $$('[data-sheet-dir]').forEach(function (b) {
      b.addEventListener('click', function () { setSheet(S.sheet + (b.getAttribute('data-sheet-dir') === 'up' ? 1 : -1)); });
    });
    setSheet(1);

    $$('[data-ctl]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = b.getAttribute('data-ctl');
        if (!S.ready) return;
        if (c === 'in') map.zoomIn({ duration: dur(350) });
        else if (c === 'out') map.zoomOut({ duration: dur(350) });
        else go('#/');
      });
    });

    window.addEventListener('hashchange', function () { applyRoute(false); });
    var lastPhone = PHONE.matches;
    window.addEventListener('resize', function () {
      if (PHONE.matches !== lastPhone) { lastPhone = PHONE.matches; rerender(); }
    });
  }

  /* ---------------- start ---------------- */

  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ': ' + r.status);
      return r.json();
    });
  }
  function loadContent() {
    if (!GH.token) return Promise.all([getJSON('data/miejsca.json'), getJSON('data/kategorie.json')]);
    return Promise.all([GH.read('data/miejsca.json'), GH.read('data/kategorie.json')]).then(function (d) {
      S.edit = true;
      return [JSON.parse(d[0]), JSON.parse(d[1])];
    }).catch(function () {
      toast('Klucz edycji nie zadziałał, pokazuję wersję publiczną. Włącz edycję ponownie.', 'err', 8000);
      return Promise.all([getJSON('data/miejsca.json'), getJSON('data/kategorie.json')]);
    });
  }

  /* the name in two lines, both exactly as wide as the panel */
  function fitBrand() {
    var b = $('.brand');
    if (!b || !b.clientWidth) return;
    $$('.brand-t', b).forEach(function (t) {           // each line stretched to the same width
      t.style.fontSize = '100px';
      var w = t.getBoundingClientRect().width;
      if (w) t.style.fontSize = (100 * b.clientWidth / w).toFixed(2) + 'px';
    });
  }
  fitBrand();
  if (document.fonts) document.fonts.ready.then(fitBrand);
  window.addEventListener('resize', fitBrand);
  bindUI();
  bindGallery();
  bindEditing();
  bindManager();
  bindDrop();
  Promise.all([loadContent(), getJSON('data/wojewodztwa-kontur.geojson'), getJSON('data/wojewodztwa-etykiety.geojson'),
    getJSON('data/trasy.json').catch(function () { return { dojscia: {}, trasy: [] }; })])
    .then(function (d) {
      initGeo(d[1], d[2]);
      S.trasy = d[3];
      setData(d[0][0], d[0][1]);
      if (S.edit) { document.body.classList.add('editing'); $('#key').setAttribute('aria-pressed', 'true'); }
      S.route = parse();
      renderPanel();
      initMap();
    })
    .catch(function (err) {
      console.error(err);
      body.innerHTML = '<p class="empty-note">Nie udało się wczytać danych mapy. Odśwież stronę.</p>';
    });
})();
