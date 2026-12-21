/* Wycieczki Krajoznawcze: mapa miejsc. Bez frameworków, bez kroku budowania. */
(function () {
  'use strict';

  var LIME = '#C8F53A';
  var POLAND = [[14.07, 48.98], [24.16, 54.86]];
  var TILES = 'https://tiles.openfreemap.org/planet';
  var FONTS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var PHONE = window.matchMedia('(max-width: 760px)');
  var TIER_MID = 7.4;
  var TIER_NEAR = 9.4;
  var WORLD = [[3, 42], [36, 61]];
  var EMPTY = { type: 'FeatureCollection', features: [] };

  var S = {
    places: [], byId: {}, types: {}, groups: [], groupById: {},
    woj: null, labels: null, kontur: null, konturBySlug: {}, wojList: [], wojBySlug: {},
    filter: { groups: [], status: 'all' },
    tab: 'woj', route: { name: 'home' },
    sheet: 1, markers: {}, hoverWoj: null, selWoj: null, ready: false, moveToken: 0
  };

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

  /* ---------------- data ---------------- */

  function pointInRing(pt, ring) {
    var x = pt[0], y = pt[1], inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function inGeometry(pt, g) {
    var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (var i = 0; i < polys.length; i++) {
      if (pointInRing(pt, polys[i][0])) {
        var hole = false;
        for (var h = 1; h < polys[i].length; h++) if (pointInRing(pt, polys[i][h])) hole = true;
        if (!hole) return true;
      }
    }
    return false;
  }
  function bboxOf(g) {
    var b = [180, 90, -180, -90];
    var polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    polys.forEach(function (p) { p[0].forEach(function (c) {
      if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1];
      if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1];
    }); });
    return [[b[0], b[1]], [b[2], b[3]]];
  }

  function groupsOf(p) {
    var out = [];
    [p.typ].concat(p.dodatkowe || []).forEach(function (t) {
      var g = S.types[t] && S.types[t].grupa;
      if (g && out.indexOf(g) < 0) out.push(g);
    });
    return out;
  }
  function visible(p) {
    if (S.filter.status !== 'all' && p.status !== S.filter.status) return false;
    if (!S.filter.groups.length) return true;
    return p._groups.some(function (g) { return S.filter.groups.indexOf(g) >= 0; });
  }
  function placesIn(slug) {
    return S.places.filter(function (p) { return p._woj === slug; }).sort(function (a, b) {
      if (a.status !== b.status) return a.status === 'odkryte' ? -1 : 1;
      return a.nazwa.localeCompare(b.nazwa, 'pl');
    });
  }

  function prepare(miejsca, kat, woj, labels, kontur) {
    S.kontur = kontur;
    kontur.features.forEach(function (f) { S.konturBySlug[f.properties.slug] = f.geometry; });
    S.types = kat.typy;
    S.groups = kat.grupy;
    S.groups.forEach(function (g) { S.groupById[g.id] = g; });
    S.woj = woj;
    S.labels = labels;
    woj.features.forEach(function (f) {
      var w = { slug: f.properties.slug, nazwa: f.properties.nazwa, bbox: bboxOf(f.geometry), geom: f.geometry, total: 0, found: 0 };
      S.wojList.push(w); S.wojBySlug[w.slug] = w;
    });
    S.places = miejsca.miejsca.map(function (p) {
      var pt = [p.wsp[1], p.wsp[0]];
      p._lngLat = pt;
      p._groups = groupsOf(p);
      p._woj = null;
      for (var i = 0; i < S.wojList.length; i++) if (inGeometry(pt, S.wojList[i].geom)) { p._woj = S.wojList[i].slug; break; }
      if (p._woj) { S.wojBySlug[p._woj].total++; if (p.status === 'odkryte') S.wojBySlug[p._woj].found++; }
      S.byId[p.id] = p;
      return p;
    });
    woj.features.forEach(function (f) {
      var w = S.wojBySlug[f.properties.slug];
      f.properties.stan = w.found ? 'odkryte' : (w.total ? 'miejsca' : 'puste');
    });
    labels.features.forEach(function (f) {
      var w = S.wojBySlug[f.properties.slug];
      f.properties.etykieta = f.properties.nazwa.toUpperCase();
      f.properties.licznik = w.total ? (w.found + ' / ' + w.total) : '';
      f.properties.stan = w.found ? 'odkryte' : (w.total ? 'miejsca' : 'puste');
      // regions with places get their label just below their southern edge, so it doesn't sit on the dots
      if (w.total) f.geometry.coordinates = [f.geometry.coordinates[0], w.bbox[0][1] - 0.06];
    });
    S.wojList.sort(function (a, b) { return a.nazwa.localeCompare(b.nazwa, 'pl'); });
  }

  /* ---------------- map style ---------------- */

  function nameExpr() { return ['coalesce', ['get', 'name:pl'], ['get', 'name']]; }

  function buildStyle() {
    return {
      version: 8,
      glyphs: FONTS,
      sources: {
        omt: { type: 'vector', url: TILES },
        woj: { type: 'geojson', data: S.woj, promoteId: 'slug' },
        wojLabels: { type: 'geojson', data: S.labels },
        kontur: { type: 'geojson', data: S.kontur },
        mask: { type: 'geojson', data: EMPTY }
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#111A1D' } },
        { id: 'woj-fill', type: 'fill', source: 'woj', paint: {
          'fill-color': ['interpolate', ['linear'], ['zoom'],
            7, ['case',
              ['boolean', ['feature-state', 'hover'], false], ['match', ['get', 'stan'], 'odkryte', '#3A4B26', 'miejsca', '#34434A', '#2A3438'],
              ['match', ['get', 'stan'], 'odkryte', '#2F3E22', 'miejsca', '#28343A', '#1D2629']],
            9.5, ['match', ['get', 'stan'], 'puste', '#192124', '#1B2427']],
          'fill-opacity': 1 } },
        { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'],
          paint: { 'fill-color': ['interpolate', ['linear'], ['zoom'], 5, '#0B1A20', 9, '#103440'] } },
        { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', minzoom: 6,
          filter: ['==', ['get', 'class'], 'national_park'],
          paint: { 'fill-color': '#2C5A3C', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.35, 9, 0.5, 13, 0.25] } },
        { id: 'park-protected', type: 'fill', source: 'omt', 'source-layer': 'park', minzoom: 8,
          filter: ['in', ['get', 'class'], ['literal', ['nature_reserve', 'protected_area']]],
          paint: { 'fill-color': '#284A34', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0, 9, 0.28, 13, 0.18] } },
        { id: 'park-line', type: 'line', source: 'omt', 'source-layer': 'park', minzoom: 7,
          filter: ['==', ['get', 'class'], 'national_park'],
          paint: { 'line-color': '#5F9572', 'line-width': 0.8, 'line-opacity': 0.6 } },
        { id: 'river', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 8,
          filter: ['==', ['get', 'class'], 'river'],
          paint: { 'line-color': '#17485A', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 12, 2.4] } },
        { id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 8.5,
          filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#323E43', 'line-width': ['interpolate', ['linear'], ['zoom'], 8.5, 0.5, 12, 1.8, 15, 4],
            'line-opacity': ['interpolate', ['linear'], ['zoom'], 8.5, 0, 9.5, 1] } },
        { id: 'roads-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 11,
          filter: ['in', ['get', 'class'], ['literal', ['tertiary', 'minor']]],
          paint: { 'line-color': '#2A3438', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 15, 2] } },
        { id: 'country-line', type: 'line', source: 'omt', 'source-layer': 'boundary',
          filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
          paint: { 'line-color': '#3F4B50', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 10, 1.4] } },
        { id: 'woj-line', type: 'line', source: 'woj', layout: { 'line-join': 'round' }, paint: {
          'line-color': ['case', ['==', ['get', 'stan'], 'odkryte'], '#6F8F36', '#46545A'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 9, 1.3] } },
        { id: 'park-label', type: 'symbol', source: 'omt', 'source-layer': 'park', minzoom: 8,
          filter: ['==', ['get', 'class'], 'national_park'],
          layout: { 'text-field': nameExpr(), 'text-font': ['Noto Sans Italic'], 'text-size': 12, 'text-max-width': 9 },
          paint: { 'text-color': '#86B596', 'text-halo-color': '#0E1517', 'text-halo-width': 1.2 } },
        { id: 'water-label', type: 'symbol', source: 'omt', 'source-layer': 'water_name', minzoom: 9,
          filter: ['==', ['get', 'class'], 'lake'],
          layout: { 'text-field': nameExpr(), 'text-font': ['Noto Sans Italic'], 'text-size': 12 },
          paint: { 'text-color': '#7FA9B8', 'text-halo-color': '#0E1517', 'text-halo-width': 1 } },
        { id: 'village', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 11,
          filter: ['in', ['get', 'class'], ['literal', ['village', 'hamlet']]],
          layout: { 'text-field': nameExpr(), 'text-font': ['Noto Sans Regular'], 'text-size': 11 },
          paint: { 'text-color': '#86918F', 'text-halo-color': '#0E1517', 'text-halo-width': 1 } },
        { id: 'town', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 8.5,
          filter: ['==', ['get', 'class'], 'town'],
          layout: { 'text-field': nameExpr(), 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 13, 14] },
          paint: { 'text-color': '#9AA5A3', 'text-halo-color': '#0E1517', 'text-halo-width': 1.2 } },
        { id: 'city', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 7.5,
          filter: ['all', ['==', ['get', 'class'], 'city'], ['>', ['to-number', ['get', 'capital'], 99], 4]],
          layout: { 'text-field': ['upcase', nameExpr()], 'text-font': ['Noto Sans Regular'], 'text-letter-spacing': 0.12,
            'text-size': ['interpolate', ['linear'], ['zoom'], 7.5, 10.5, 10, 13] },
          paint: { 'text-color': '#B2BBB9', 'text-halo-color': '#0E1517', 'text-halo-width': 1.4 } },
        { id: 'city-major', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 5.5,
          filter: ['all', ['==', ['get', 'class'], 'city'], ['<=', ['to-number', ['get', 'capital'], 99], 4]],
          layout: { 'text-field': ['upcase', nameExpr()], 'text-font': ['Noto Sans Regular'], 'text-letter-spacing': 0.12,
            'text-size': ['interpolate', ['linear'], ['zoom'], 5.5, 10, 10, 13.5] },
          paint: { 'text-color': '#C3CBC9', 'text-halo-color': '#0E1517', 'text-halo-width': 1.4 } },
        { id: 'country', type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 8,
          filter: ['all', ['==', ['get', 'class'], 'country'], ['!=', ['get', 'iso_a2'], 'PL']],
          layout: { 'text-field': ['upcase', nameExpr()], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-letter-spacing': 0.35 },
          paint: { 'text-color': '#66737A', 'text-halo-color': '#111A1D', 'text-halo-width': 1 } },
        { id: 'mask', type: 'fill', source: 'mask',
          paint: { 'fill-color': '#081013', 'fill-opacity': 0.58 } },
        { id: 'kontur-hover', type: 'line', source: 'kontur', filter: ['==', ['get', 'slug'], ''],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#E8EEEC', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.2, 10, 2], 'line-opacity': 0.75 } },
        { id: 'kontur-glow', type: 'line', source: 'kontur', filter: ['==', ['get', 'slug'], ''],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': LIME, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 6, 10, 14], 'line-blur': ['interpolate', ['linear'], ['zoom'], 5, 5, 10, 10], 'line-opacity': 0.3 } },
        { id: 'kontur-sel', type: 'line', source: 'kontur', filter: ['==', ['get', 'slug'], ''],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': LIME, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.8, 10, 2.8] } },
        { id: 'woj-label', type: 'symbol', source: 'wojLabels', maxzoom: 7.6,
          layout: {
            'text-field': ['format', ['get', 'etykieta'], { 'font-scale': 1 }, '\n', {}, ['get', 'licznik'], { 'font-scale': 1.05, 'text-color': LIME }],
            'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-letter-spacing': 0.16, 'text-max-width': 30,
            'text-allow-overlap': false,
            'symbol-sort-key': ['match', ['get', 'stan'], 'odkryte', 0, 'miejsca', 1, 2],
            'text-anchor': ['match', ['get', 'stan'], 'puste', 'center', 'top'] },
          paint: { 'text-color': ['match', ['get', 'stan'], 'puste', '#6E7B80', '#DCE2E0'], 'text-halo-color': '#111A1D', 'text-halo-width': 1.2,
            'text-opacity': ['interpolate', ['linear'], ['zoom'], 7, 1, 7.6, 0] } }
      ]
    };
  }

  /* ---------------- map ---------------- */

  var map;

  function initMap() {
    map = new maplibregl.Map({
      container: 'map',
      style: buildStyle(),
      bounds: POLAND,
      fitBoundsOptions: { padding: padding(false) },
      minZoom: 4.3,
      maxZoom: 16,
      maxBounds: [[3, 42], [36, 61]],
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false
    });
    map.touchZoomRotate.disableRotation();
    window.__mapa = map;
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Granice województw: PRG, GUGiK' }), 'bottom-right');

    map.on('load', function () {
      S.ready = true;
      var attrib = document.querySelector('.maplibregl-ctrl-attrib');
      if (attrib) attrib.classList.remove('maplibregl-compact-show');
      addMarkers();
      updateTier();
      applyRoute(true);
    });
    map.on('zoom', updateTier);

    // Hovering another voivodeship highlights it at any zoom; clicking it flies there.
    map.on('mousemove', 'woj-fill', function (e) {
      var slug = e.features.length ? e.features[0].properties.slug : null;
      if (slug === currentRegion()) slug = null;
      setHoverWoj(slug);
      if (slug && currentRegion() && !PHONE.matches) showRegionTip(slug, e.point);
      else hideTip();
    });
    map.on('mouseleave', 'woj-fill', function () { setHoverWoj(null); hideTip(); });
    map.on('click', 'woj-fill', function (e) {
      if (!e.features.length) return;
      var slug = e.features[0].properties.slug;
      if (slug !== currentRegion()) { hideTip(); go('#/woj/' + slug); }
    });
    window.addEventListener('resize', function () { if (S.ready) lockToRegion(currentRegion(), true); });
  }

  function currentRegion() {
    var r = S.route;
    if (r.name === 'woj') return r.slug;
    if (r.name === 'place') return S.byId[r.id]._woj;
    return null;
  }

  /* Bounds of the whole-voivodeship view: the most you can zoom out or pan while inside one. */
  function regionViewBounds(slug) {
    var cam = map.cameraForBounds(S.wojBySlug[slug].bbox, { padding: padding(false), maxZoom: 9 });
    if (!cam) return WORLD;
    var ws = 512 * Math.pow(2, cam.zoom);
    var c = maplibregl.MercatorCoordinate.fromLngLat(cam.center);
    var el = map.getContainer();
    var dx = el.clientWidth / 2 / ws * 1.03, dy = el.clientHeight / 2 / ws * 1.03;
    var sw = new maplibregl.MercatorCoordinate(c.x - dx, c.y + dy).toLngLat();
    var ne = new maplibregl.MercatorCoordinate(c.x + dx, c.y - dy).toLngLat();
    return [[sw.lng, sw.lat], [ne.lng, ne.lat]];
  }
  function lockToRegion(slug, now) {
    if (!slug) { map.setMaxBounds(WORLD); return; }
    var b = regionViewBounds(slug);
    if (now) map.setMaxBounds(b);
    return b;
  }

  function ringArea(r) {
    var a = 0;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
    return a / 2;
  }
  function maskFor(slug) {
    var g = S.konturBySlug[slug];
    if (!g) return EMPTY;
    var outer = [[-40, 10], [80, 10], [80, 80], [-40, 80], [-40, 10]];
    var rings = [outer];
    var sign = ringArea(outer) > 0;
    (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach(function (poly) {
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
    map.getCanvas().style.cursor = slug ? 'pointer' : '';
  }
  function setSelWoj(slug) {
    if (!S.ready || S.selWoj === slug) return;
    S.selWoj = slug;
    var f = ['==', ['get', 'slug'], slug || ''];
    map.setFilter('kontur-sel', f);
    map.setFilter('kontur-glow', f);
    map.getSource('mask').setData(slug ? maskFor(slug) : EMPTY);
  }

  function updateTier() {
    var z = map.getZoom();
    var tier = z < TIER_MID ? 'far' : (z < TIER_NEAR ? 'mid' : 'near');
    var el = map.getContainer();
    if (el.getAttribute('data-tier') !== tier) el.setAttribute('data-tier', tier);
  }

  function addMarkers() {
    S.places.forEach(function (p) {
      var el = document.createElement('button');
      el.className = 'pin';
      el.setAttribute('data-status', p.status);
      el.setAttribute('data-id', p.id);
      el.setAttribute('aria-label', p.nazwa + (p.status === 'odkryte' ? ', odkryte' : ', do odkrycia'));
      el.innerHTML = '<span class="pin-ping"></span><span class="pin-ping p2"></span><span class="pin-dot"></span>' +
        '<span class="pin-badge">' + icon(p.typ) + '</span><span class="pin-label">' + esc(p.nazwa) + '</span>';
      el.addEventListener('click', function (e) { e.stopPropagation(); go('#/miejsce/' + p.id); });
      el.addEventListener('mouseenter', function () { showTip(p, el); hotRow(p.id, true); });
      el.addEventListener('mouseleave', function () { hideTip(); hotRow(p.id, false); });
      S.markers[p.id] = { el: el, marker: new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(p._lngLat).addTo(map) };
    });
    applyFilter();
  }

  function applyFilter() {
    S.places.forEach(function (p) {
      var m = S.markers[p.id];
      if (m) m.el.classList.toggle('is-filtered', !visible(p));
    });
  }

  function selectMarker(id) {
    Object.keys(S.markers).forEach(function (k) {
      var on = k === id;
      S.markers[k].el.classList.toggle('is-sel', on);
      S.markers[k].el.classList.toggle('is-top', on);
    });
  }

  /* ---------------- tooltip ---------------- */

  var tip;
  function showTip(p, el) {
    if (PHONE.matches) return;
    var r = el.getBoundingClientRect();
    tip.innerHTML = '<strong>' + esc(p.nazwa) + '</strong>' + esc(p.opis);
    tip.hidden = false;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    var x = Math.min(window.innerWidth - w - 12, Math.max(12, r.left + r.width / 2 - w / 2));
    var y = r.top - h - 22;
    if (y < 12) y = r.bottom + 22;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }
  function hideTip() { tip.hidden = true; }
  function showRegionTip(slug, pt) {
    var w = S.wojBySlug[slug];
    var r = map.getContainer().getBoundingClientRect();
    tip.innerHTML = '<strong>' + esc(w.nazwa) + ' →</strong>' + (w.total ? w.found + ' / ' + w.total + ' odkrytych' : 'Kliknij, żeby przejść');
    tip.hidden = false;
    tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - 12, r.left + pt.x + 16) + 'px';
    tip.style.top = Math.max(12, r.top + pt.y - tip.offsetHeight - 12) + 'px';
  }

  /* ---------------- layout helpers ---------------- */

  function sheetPx() {
    var p = $('#panel');
    return p ? p.getBoundingClientRect().height : 0;
  }
  function padding(withCard) {
    if (PHONE.matches) return { top: 80, bottom: Math.min(sheetPx(), window.innerHeight * 0.6) + 24, left: 30, right: 30 };
    return { top: 60, bottom: 60, left: 330 + 60, right: withCard ? 370 + 60 : 80 };
  }
  function dur(ms) { return REDUCED ? 0 : ms; }

  /* ---------------- routing ---------------- */

  function go(hash) {
    if (location.hash === hash) applyRoute(false); else location.hash = hash;
  }
  function parse() {
    var h = location.hash.replace(/^#\/?/, '').split('/');
    if (h[0] === 'woj' && S.wojBySlug[h[1]]) return { name: 'woj', slug: h[1] };
    if (h[0] === 'miejsce' && S.byId[h[1]]) return { name: 'place', id: h[1] };
    return { name: 'home' };
  }

  function applyRoute(first) {
    S.route = parse();
    var r = S.route;
    if (r.name !== 'home') S.tab = 'woj';
    if (r.name === 'place' && PHONE.matches && S.sheet === 0) setSheet(1);
    renderPanel();
    renderCard();
    if (!S.ready) return;
    var place = r.name === 'place' ? S.byId[r.id] : null;
    selectMarker(place ? place.id : null);
    setSelWoj(r.name === 'woj' ? r.slug : (place ? place._woj : null));
    var region = currentRegion();
    var token = ++S.moveToken;
    var instant = first || REDUCED;
    map.stop();
    map.setMaxBounds(WORLD);
    var lock = function () { if (token === S.moveToken) lockToRegion(region, true); };
    if (r.name === 'home') {
      map.fitBounds(POLAND, { padding: padding(false), duration: instant ? 0 : 1600 });
      return;
    }
    if (!instant) map.once('moveend', lock);
    if (r.name === 'woj') {
      map.fitBounds(S.wojBySlug[r.slug].bbox, { padding: padding(false), duration: instant ? 0 : 1800, maxZoom: 9 });
    } else if (place) {
      var opts = { center: place._lngLat, zoom: Math.max(map.getZoom(), 11.2), padding: padding(true) };
      if (instant) map.jumpTo(opts);
      else map.flyTo(Object.assign(opts, { duration: 1900, curve: 1.5, essential: true }));
    }
    if (instant) lock();
  }

  /* ---------------- panel ---------------- */

  var body;

  function renderTabs() {
    $$('.tab').forEach(function (t) { t.setAttribute('aria-selected', String(t.getAttribute('data-tab') === S.tab)); });
    $$('.seg button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-status') === S.filter.status)); });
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
    return '<a class="row' + (active ? ' is-active' : '') + '" href="#/miejsce/' + p.id + '" data-place="' + p.id + '">' +
      '<span class="tok ' + (on ? 'on' : 'off') + '">' + icon(p.typ) + '</span>' +
      '<span class="grow"><span>' + esc(p.nazwa) + '</span><span class="small">' + esc(p.miejscowosc) + '</span></span></a>';
  }

  function regionView(slug, activeId) {
    var w = S.wojBySlug[slug];
    var list = placesIn(slug).filter(visible);
    var h = '<a class="back" href="#/">← Polska</a>' +
      '<div class="region-head"><h2>' + esc(w.nazwa) + '</h2>' +
      (w.total ? '<p>' + w.found + ' odkrytych z ' + w.total + ' miejsc</p>' : '') + '</div>';
    if (!w.total) h += '<p class="empty-note">Tu jeszcze nic nie ma. To województwo czeka na swoją wyprawę.</p>';
    else if (!list.length) h += '<p class="empty-note">Żadne miejsce nie pasuje do wybranych filtrów.</p>';
    h += list.map(function (p) { return placeRow(p, p.id === activeId); }).join('');
    return h;
  }

  function categoriesView() {
    var counts = {};
    S.places.forEach(function (p) {
      if (S.filter.status !== 'all' && p.status !== S.filter.status) return;
      p._groups.forEach(function (g) { counts[g] = (counts[g] || 0) + 1; });
    });
    var h = S.groups.map(function (g) {
      var n = counts[g.id] || 0, on = S.filter.groups.indexOf(g.id) >= 0;
      return '<label class="cat' + (on ? ' is-on' : '') + (n ? '' : ' is-zero') + '">' +
        '<input type="checkbox" data-group="' + g.id + '"' + (on ? ' checked' : '') + (n || on ? '' : ' disabled') + '>' +
        icon(g.ikona) + '<span class="name">' + esc(g.nazwa) + '</span><span class="count">' + n + '</span></label>';
    }).join('');
    var shown = S.places.filter(visible).length;
    h += '<div class="cat-foot"><span>Na mapie ' + shown + ' z ' + S.places.length + ' miejsc</span>' +
      '<button class="btn-ghost" data-clear' + (S.filter.groups.length ? '' : ' disabled') + '>Wyczyść</button></div>';
    return h;
  }

  function renderPanel() {
    renderTabs();
    var r = S.route, h;
    if (S.tab === 'kat') h = categoriesView();
    else if (r.name === 'woj') h = regionView(r.slug);
    else if (r.name === 'place') {
      var p = S.byId[r.id];
      h = PHONE.matches ? cardHTML(p, true) : (p._woj ? regionView(p._woj, p.id) : '');
    } else h = regionRows();
    body.innerHTML = h;
    if (S.tab === 'woj' && r.name === 'place' && !PHONE.matches) {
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

  function cardHTML(p, inline) {
    var on = p.status === 'odkryte';
    var t = S.types[p.typ];
    var woj = p._woj ? S.wojBySlug[p._woj] : null;
    var close = woj ? '#/woj/' + woj.slug : '#/';
    var chips = '<span class="chip main">' + icon(p.typ) + esc(S.groupById[t.grupa].nazwa) + '</span>';
    (p.dodatkowe || []).forEach(function (x) {
      var g = S.types[x] && S.groupById[S.types[x].grupa];
      if (g && g.id !== t.grupa) chips += '<span class="chip">' + icon(x) + esc(g.nazwa) + '</span>';
    });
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
    var dir = 'https://www.google.com/maps/dir/?api=1&destination=' + p.wsp[0] + ',' + p.wsp[1];
    return '<div class="' + (inline ? 'card-inline' : 'card-content') + '">' +
      '<div class="card-top"><span class="badge ' + (on ? 'on' : 'off') + '">' + icon(p.typ) + '</span>' +
      '<a class="x" href="' + close + '" aria-label="Zamknij kartę miejsca">×</a></div>' +
      '<div class="chips">' + chips + '</div>' +
      '<div><h1>' + esc(p.nazwa) + '</h1><div class="where">' + esc(p.miejscowosc) + (woj ? ' · ' + esc(woj.nazwa.toLowerCase()) : '') + '</div></div>' +
      '<span class="status ' + (on ? 'on' : 'off') + '">' + (on ? 'ODKRYTE' + (p.odkryte ? ' · ' + esc(p.odkryte) : '') : 'DO ODKRYCIA') + '</span>' +
      '<p class="desc">' + esc(p.opis) + '</p>' + galleryHTML(p) + mine +
      '<div class="actions"><a class="btn primary" href="' + esc(p.mapy) + '" target="_blank" rel="noopener"><span>Google Maps</span><span aria-hidden="true">↗</span></a>' +
      '<a class="btn outline" href="' + esc(dir) + '" target="_blank" rel="noopener"><span>Dojazd</span><span aria-hidden="true">↗</span></a></div>' +
      '<div class="pager"><a href="' + (sib.prev ? '#/miejsce/' + sib.prev.id : '#') + '"' + (sib.prev ? '' : ' aria-disabled="true" tabindex="-1"') + '>← Poprzednie</a>' +
      '<a href="' + (sib.next ? '#/miejsce/' + sib.next.id : '#') + '"' + (sib.next ? '' : ' aria-disabled="true" tabindex="-1"') + '>Następne →</a></div>' +
      '</div>';
  }

  function galleryHTML(p) {
    var z = p.zdjecia || [];
    if (!z.length) return '';
    var max = 6, h = '<div class="gal' + (z.length === 1 ? ' one' : z.length === 2 ? ' two' : '') + '" aria-label="Nasze zdjęcia">';
    z.slice(0, max).forEach(function (f, i) {
      var more = i === max - 1 && z.length > max ? z.length - max + 1 : 0;
      h += '<button class="thumb" data-gal="' + esc(p.id) + '" data-i="' + i + '" aria-label="Otwórz zdjęcie ' + (i + 1) + ' z ' + z.length + '">' +
        '<img src="' + esc(f.mini || f.plik) + '" alt="' + esc(f.podpis || p.nazwa) + '" loading="lazy" decoding="async">' +
        (more ? '<span class="more">+' + more + '</span>' : '') + '</button>';
    });
    return h + '</div>';
  }

  /* ---------------- lightbox ---------------- */

  var LB = { place: null, i: 0 };
  function openGallery(id, i) {
    var p = S.byId[id];
    if (!p || !p.zdjecia || !p.zdjecia.length) return;
    LB.place = p; LB.last = document.activeElement;
    var lb = $('#lb');
    $('.lb-title', lb).textContent = p.nazwa;
    $('.lb-strip', lb).innerHTML = p.zdjecia.map(function (f, k) {
      return '<button class="lb-th" data-k="' + k + '" aria-label="Zdjęcie ' + (k + 1) + '"><img src="' + esc(f.mini || f.plik) + '" alt="" loading="lazy"></button>';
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
    img.src = f.plik;
    img.alt = f.podpis || LB.place.nazwa;
    if (f.w && f.h) { img.width = f.w; img.height = f.h; }
    img.classList.add(dir > 0 ? 'in-r' : dir < 0 ? 'in-l' : 'in');
    $('.lb-cap', lb).textContent = f.podpis || '';
    $('.lb-count', lb).textContent = (LB.i + 1) + ' / ' + n;
    $$('.lb-th', lb).forEach(function (t, k) { t.classList.toggle('on', k === LB.i); if (k === LB.i) t.scrollIntoView({ block: 'nearest', inline: 'center' }); });
    lb.classList.toggle('single', n < 2);
    [1, -1].forEach(function (d) { var x = z[(LB.i + d + n) % n]; if (x) { var pre = new Image(); pre.src = x.plik; } });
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
  }

  function renderCard() {
    var card = $('#card');
    if (S.route.name === 'place' && !PHONE.matches) {
      card.innerHTML = cardHTML(S.byId[S.route.id], false);
      card.hidden = false;
      card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
    } else {
      card.hidden = true;
      card.innerHTML = '';
    }
  }

  /* ---------------- interactions ---------------- */

  function hotRow(id, on) {
    var row = body && body.querySelector('[data-place="' + id + '"]');
    if (row) row.classList.toggle('is-hot', on);
  }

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
        if (PHONE.matches && S.sheet === 0) setSheet(1);
        renderPanel();
      });
    });
    $$('.seg button').forEach(function (b) {
      b.addEventListener('click', function () {
        S.filter.status = b.getAttribute('data-status');
        applyFilter(); renderPanel(); if (S.route.name === 'place') renderCard();
      });
    });
    body.addEventListener('change', function (e) {
      var g = e.target.getAttribute && e.target.getAttribute('data-group');
      if (!g) return;
      var i = S.filter.groups.indexOf(g);
      if (e.target.checked && i < 0) S.filter.groups.push(g);
      if (!e.target.checked && i >= 0) S.filter.groups.splice(i, 1);
      applyFilter(); renderPanel();
    });
    body.addEventListener('click', function (e) {
      if (e.target.closest('[data-clear]')) { S.filter.groups = []; applyFilter(); renderPanel(); }
    });
    body.addEventListener('mouseover', function (e) {
      var row = e.target.closest('[data-place]');
      Object.keys(S.markers).forEach(function (k) { S.markers[k].el.classList.toggle('is-hot', !!row && row.getAttribute('data-place') === k); });
      var wr = e.target.closest('[data-woj]');
      if (S.ready) setHoverWoj(wr && wr.getAttribute('data-woj') !== currentRegion() ? wr.getAttribute('data-woj') : null);
    });
    body.addEventListener('mouseleave', function () {
      Object.keys(S.markers).forEach(function (k) { S.markers[k].el.classList.remove('is-hot'); });
      if (S.ready) setHoverWoj(null);
    });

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
      if (PHONE.matches !== lastPhone) { lastPhone = PHONE.matches; renderPanel(); renderCard(); }
    });
  }

  /* ---------------- start ---------------- */

  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ': ' + r.status);
      return r.json();
    });
  }

  bindUI();
  bindGallery();
  Promise.all([getJSON('data/miejsca.json'), getJSON('data/kategorie.json'), getJSON('data/wojewodztwa.geojson'), getJSON('data/wojewodztwa-etykiety.geojson'), getJSON('data/wojewodztwa-kontur.geojson')])
    .then(function (d) {
      prepare(d[0], d[1], d[2], d[3], d[4]);
      S.route = parse();
      renderPanel();
      initMap();
    })
    .catch(function (err) {
      console.error(err);
      body.innerHTML = '<p class="empty-note">Nie udało się wczytać danych mapy. Odśwież stronę.</p>';
    });
})();
