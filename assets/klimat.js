/* Klimat mapy: mgła wojny, mgiełka od dołu, iskry nad odkrytymi miejscami, dźwięki i dron.
   Wszystko rysowane i syntezowane w przeglądarce, bez plików graficznych i audio. */
(function () {
  'use strict';

  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var PHONE = window.matchMedia('(max-width: 760px)').matches;
  var RES = PHONE ? 0.4 : 0.6;            // fog is soft anyway: draw it at a fraction of the screen
  var map, S;

  function stored(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch (e) { return d; } }
  function store(k, v) { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) { /* private mode */ } }

  /* ---------------- fog texture: soft tileable clouds ---------------- */

  /* Built in floating point and rounded to pixels only once: stacking many faint canvas gradients
     rounds every layer to whole steps, which showed up as a blotchy, rastered pattern in the fog. */
  function cloudTexture(size, blobs, seed) {
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d'), r = seed, acc = new Float32Array(size * size);
    function rnd() { r = (r * 16807) % 2147483647; return r / 2147483647; }
    for (var i = 0; i < blobs; i++) {
      var bx = rnd() * size, by = rnd() * size, rad = size * (0.12 + rnd() * 0.24), a = 0.015 + rnd() * 0.03;
      var x0 = Math.floor(bx - rad), x1 = Math.ceil(bx + rad), y0 = Math.floor(by - rad), y1 = Math.ceil(by + rad);
      for (var y = y0; y <= y1; y++) {
        var py = ((y % size) + size) % size, dy = (y - by) / rad;
        for (var x = x0; x <= x1; x++) {
          var dx = (x - bx) / rad, d = dx * dx + dy * dy;
          if (d >= 1) continue;
          var k = 1 - Math.sqrt(d);                       // same falloff as the old radial gradient, then eased
          acc[py * size + (((x % size) + size) % size)] += a * k * k * (3 - 2 * k);
        }
      }
    }
    var img = g.createImageData(size, size), d8 = img.data;
    for (var j = 0; j < acc.length; j++) {
      d8[j * 4] = 190; d8[j * 4 + 1] = 205; d8[j * 4 + 2] = 200;
      d8[j * 4 + 3] = Math.max(0, Math.min(255, Math.round(acc[j] * 255 + rnd() - rnd())));   // a whisper of random grain hides banding
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  var fog, fogG, mist, mistG, mask, maskG, sparks, sparkG, texA, texB, patA, patB, patMist;
  var maskDirty = true, last = 0, t0 = performance.now();

  function makeCanvas(id) {
    var c = document.createElement('canvas');
    c.id = id;
    c.setAttribute('aria-hidden', 'true');
    document.getElementById('map').insertAdjacentElement('afterend', c);
    return c;
  }
  function size() {
    var w = window.innerWidth, h = window.innerHeight;
    [fog, mist, mask].forEach(function (c) { c.width = Math.ceil(w * RES); c.height = Math.ceil(h * RES); });
    sparks.width = w; sparks.height = h;
    maskDirty = true;
  }

  /* fog-of-war strength: thick over the whole country, gone when you are close enough to read places */
  function fogAlpha(z) { return z <= 6 ? 0.9 : z >= 9.2 ? 0 : 0.9 * (9.2 - z) / 3.2; }

  /* discovered voivodeships cut clear holes in the fog */
  function drawMask() {
    var w = mask.width, h = mask.height;
    maskG.clearRect(0, 0, w, h);
    if (!S || !S.woj) return;
    maskG.save();
    maskG.filter = 'blur(' + Math.round(22 * RES * 2) + 'px)';
    maskG.fillStyle = '#000';
    maskG.beginPath();
    S.woj.features.forEach(function (f) {
      if (f.properties.stan !== 'odkryte') return;
      var polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      polys.forEach(function (poly) {
        poly.forEach(function (ring) {
          ring.forEach(function (c, i) {
            var p = map.project(c);
            if (i) maskG.lineTo(p.x * RES, p.y * RES); else maskG.moveTo(p.x * RES, p.y * RES);
          });
          maskG.closePath();
        });
      });
    });
    maskG.fill('evenodd');
    maskG.restore();
  }

  function drawFog(now) {
    var w = fog.width, h = fog.height, z = map.getZoom(), a = fogAlpha(z);
    var t = REDUCED ? 0 : (now - t0) / 1000;
    var anchor = map.project([19.4, 52.0]);           // fog is pinned to the land, then drifts slowly over it
    var ax = anchor.x * RES, ay = anchor.y * RES;
    fogG.clearRect(0, 0, w, h);
    if (a > 0.005) {
      fogG.globalAlpha = a;
      fogG.save(); fogG.translate(ax * 0.9 + t * 6, ay * 0.9 + t * 2.2); fogG.fillStyle = patA;
      fogG.fillRect(-ax * 0.9 - t * 6, -ay * 0.9 - t * 2.2, w, h); fogG.restore();
      fogG.globalAlpha = a * 0.8;
      fogG.save(); fogG.translate(ax * 0.75 - t * 3.5, ay * 0.75 + t * 1.2); fogG.fillStyle = patB;
      fogG.fillRect(-ax * 0.75 + t * 3.5, -ay * 0.75 - t * 1.2, w, h); fogG.restore();
      fogG.globalAlpha = 1;
      if (maskDirty) { drawMask(); maskDirty = false; }
      fogG.globalCompositeOperation = 'destination-out';
      fogG.drawImage(mask, 0, 0);
      // the lantern: the fog thins out around the cursor
      if (lamp.k > 0.01) {
        var lx = lamp.x * RES, ly = lamp.y * RES, lr = 190 * RES;
        var lg = fogG.createRadialGradient(lx, ly, 0, lx, ly, lr);
        lg.addColorStop(0, 'rgba(0,0,0,' + (0.8 * lamp.k).toFixed(3) + ')');
        lg.addColorStop(0.45, 'rgba(0,0,0,' + (0.45 * lamp.k).toFixed(3) + ')');
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        fogG.fillStyle = lg;
        fogG.fillRect(lx - lr, ly - lr, lr * 2, lr * 2);
      }
      fogG.globalCompositeOperation = 'source-over';
    }
    // low mist rising from the bottom of the screen, always there, barely
    var mh = mist.height, mw = mist.width;
    mistG.clearRect(0, 0, mw, mh);
    mistG.globalAlpha = 0.5;
    mistG.save(); mistG.translate(t * 9, -t * 2.5); mistG.fillStyle = patMist;
    mistG.fillRect(-t * 9, t * 2.5, mw, mh); mistG.restore();
    mistG.globalAlpha = 1;
  }

  /* ---------------- sparks over discovered places ---------------- */

  var parts = [], spawnAt = 0;
  function drawSparks(now, dt) {
    var g = sparkG, z = map.getZoom();
    g.clearRect(0, 0, sparks.width, sparks.height);
    if (REDUCED) return;
    if (z >= 8.6 && now > spawnAt && S && S.places && parts.length < (PHONE ? 50 : 110)) {
      spawnAt = now + 140;
      var w = sparks.width, h = sparks.height, lit = [];
      S.places.forEach(function (p) {
        if (p.status !== 'odkryte' || (S.filterVisible && !S.filterVisible(p))) return;
        var q = map.project(p._lngLat);
        if (q.x > -20 && q.y > -20 && q.x < w + 20 && q.y < h + 20) lit.push(q);
      });
      if (lit.length) {
        var q = lit[Math.floor(Math.random() * lit.length)];
        parts.push({ x: q.x + (Math.random() - 0.5) * 18, y: q.y + (Math.random() - 0.5) * 8, vy: -(10 + Math.random() * 18),
          sway: Math.random() * 6.28, life: 0, max: 1.6 + Math.random() * 1.8, r: 0.7 + Math.random() * 1.2 });
      }
    }
    g.globalCompositeOperation = 'lighter';
    for (var i = parts.length - 1; i >= 0; i--) {
      var s = parts[i];
      s.life += dt;
      if (s.life > s.max) { parts.splice(i, 1); continue; }
      s.y += s.vy * dt;
      s.x += Math.sin(s.sway + s.life * 2.4) * 8 * dt;
      var k = s.life / s.max, al = Math.sin(Math.PI * k) * 0.85;
      g.fillStyle = 'rgba(214,255,120,' + (al * 0.25).toFixed(3) + ')';
      g.beginPath(); g.arc(s.x, s.y, s.r * 3.2, 0, 6.283); g.fill();
      g.fillStyle = 'rgba(236,255,190,' + al.toFixed(3) + ')';
      g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }
  // particles live in screen space: when the map moves, carry them along
  var lastCenter = null;
  function followMap() {
    var c = map.project([19.4, 52.0]);
    if (lastCenter) {
      var dx = c.x - lastCenter.x, dy = c.y - lastCenter.y;
      if (Math.abs(dx) > 200 || Math.abs(dy) > 200) parts = [];
      else parts.forEach(function (s) { s.x += dx; s.y += dy; });
    }
    lastCenter = c;
  }

  /* ---------------- lantern: follows the cursor with a little lag ---------------- */

  var lamp = { x: -999, y: -999, tx: -999, ty: -999, k: 0, on: false };
  function lampStep(dt) {
    var f = Math.min(1, dt * 7);
    lamp.x += (lamp.tx - lamp.x) * f; lamp.y += (lamp.ty - lamp.y) * f;
    lamp.k += ((lamp.on ? 1 : 0) - lamp.k) * Math.min(1, dt * 4);
  }

  /* ---------------- HUD: the cursor's position and height ---------------- */

  var hud, hudC, hudH, tiles = {}, tileCount = 0, lastLL = null;
  function dms(v, pos, neg) {
    var a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), sec = Math.round(((a - d) * 60 - m) * 60);
    if (sec === 60) { sec = 0; m++; } if (m === 60) { m = 0; d++; }
    return d + '°' + (m < 10 ? '0' : '') + m + '′' + (sec < 10 ? '0' : '') + sec + '″' + (v >= 0 ? pos : neg);
  }
  /* heights from Mapzen terrain tiles (terrarium PNG, public on AWS); fetched lazily, kept for the session */
  function tile(z, x, y) {
    var key = z + '/' + x + '/' + y;
    if (tiles[key]) return tiles[key];
    if (tileCount > 120) { tiles = {}; tileCount = 0; }
    tileCount++;
    var t = tiles[key] = { data: null };
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      try {
        var c = document.createElement('canvas'); c.width = c.height = 256;
        var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
        t.data = g.getImageData(0, 0, 256, 256).data;
        if (lastLL) showHud(lastLL);
      } catch (e) { t.failed = true; }
    };
    img.onerror = function () { t.failed = true; };
    img.src = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + key + '.png';
    return t;
  }
  function heightAt(ll) {
    var z = Math.max(8, Math.min(12, Math.round(map.getZoom())));
    var n = Math.pow(2, z), lat = ll.lat * Math.PI / 180;
    var fx = (ll.lng + 180) / 360 * n, fy = (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n;
    var t = tile(z, Math.floor(fx), Math.floor(fy));
    if (!t.data) return null;
    var px = Math.min(255, Math.floor((fx % 1) * 256)), py = Math.min(255, Math.floor((fy % 1) * 256)), i = (py * 256 + px) * 4;
    return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768;
  }
  function showHud(ll) {
    lastLL = ll;
    hudC.textContent = dms(ll.lat, 'N', 'S') + '  ' + dms(ll.lng, 'E', 'W');
    var h = heightAt(ll);
    hudH.textContent = h === null || h < -50 ? '' : Math.round(h) + ' m n.p.m.';
    hud.classList.add('on');
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    var dt = Math.min(0.05, (now - (last || now)) / 1000);
    if (now - last < (PHONE ? 40 : 30)) return;        // ~25–33 fps is plenty for mist
    last = now;
    lampStep(dt || 0.03);
    drawFog(now);
    drawSparks(now, dt || 0.03);
  }

  /* ---------------- sound: synthesised, quiet, eternal ---------------- */

  var A = null, master, sfxBus, reverb, drone = null;
  var sfxOn = stored('wk-dzwieki', true), droneOn = stored('wk-dron', true);

  function impulse(seconds, decay) {
    var rate = A.sampleRate, len = rate * seconds, buf = A.createBuffer(2, len, rate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch), lp = 0;
      for (var i = 0; i < len; i++) {
        lp = lp * 0.82 + (Math.random() * 2 - 1) * 0.18;   // darker tail
        d[i] = lp * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }
  function audio() {
    if (A) { if (A.state === 'suspended') A.resume(); return A; }
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    A = new Ctx();
    master = A.createGain(); master.gain.value = 0.9; master.connect(A.destination);
    reverb = A.createConvolver(); reverb.buffer = impulse(4.2, 2.6);
    var wet = A.createGain(); wet.gain.value = 0.55; reverb.connect(wet); wet.connect(master);
    sfxBus = A.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master); sfxBus.connect(reverb);
    if (droneOn) startDrone();
    return A;
  }
  function env(node, t, peak, attack, release) {
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(peak, t + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
  }
  function tone(freq, t, peak, attack, release, type, dest) {
    var o = A.createOscillator(), g = A.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    env(g, t, peak, attack, release);
    o.connect(g); g.connect(dest || sfxBus);
    o.start(t); o.stop(t + attack + release + 0.05);
  }
  var noiseBuf = null;
  function noise(t, dur, peak, f0, f1, q, dest) {
    if (!noiseBuf) {
      noiseBuf = A.createBuffer(1, A.sampleRate * 2, A.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var s = A.createBufferSource(), f = A.createBiquadFilter(), g = A.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = 'bandpass'; f.Q.value = q || 0.8;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || sfxBus);
    s.start(t); s.stop(t + dur + 0.05);
  }

  var SOUNDS = {
    // opening a place: a low stone bell, struck once
    // opening an unlocked place: the low stone bell, then a short rising shimmer
    open: function (t) {
      [[98, 0.07, 3.2], [196.5, 0.03, 2.2], [270.6, 0.022, 1.8], [529, 0.008, 1.1]].forEach(function (p) { tone(p[0], t, p[1], 0.006, p[2]); });
      noise(t, 0.18, 0.05, 900, 300, 1.2);
      [587.3, 784, 1174.7, 1568].forEach(function (f, i) { tone(f, t + 0.06 + i * 0.055, 0.011 - i * 0.0015, 0.004, 0.9 - i * 0.12); });
    },
    // flying to a region: a slow breath of wind and a deep swell
    region: function (t) {
      noise(t, 1.9, 0.045, 180, 1100, 0.7);
      tone(55, t, 0.06, 0.6, 1.8);
      tone(82.4, t + 0.1, 0.025, 0.7, 1.6);
    },
    // opening a place that is still locked: a heavy latch that won't give, and a low, closed thud
    locked: function (t) {
      noise(t, 0.09, 0.09, 520, 160, 1.4);
      tone(61.7, t, 0.09, 0.004, 0.42, 'sine');
      tone(92.5, t, 0.03, 0.004, 0.25, 'triangle');
      [0, 0.075].forEach(function (d, i) {                // two short rattles of iron
        noise(t + 0.03 + d, 0.05, 0.035 - i * 0.012, 3400, 2200, 6);
        tone(1244 - i * 60, t + 0.03 + d, 0.006, 0.001, 0.09, 'square');
      });
      tone(233.1, t + 0.05, 0.012, 0.004, 0.32, 'triangle');   // a dissonant pair: "no"
      tone(246.9, t + 0.05, 0.012, 0.004, 0.32, 'triangle');
    },
    zoomIn: function (t) { noise(t, 0.55, 0.018, 300, 1500, 0.9); },
    zoomOut: function (t) { noise(t, 0.6, 0.018, 1400, 260, 0.9); },
    close: function (t) { tone(73.4, t, 0.04, 0.01, 0.9); noise(t, 0.12, 0.02, 600, 200, 1); },
    tick: function (t) { tone(880, t, 0.012, 0.002, 0.12, 'triangle'); },
    // marking a place as discovered: a long, inharmonic gong
    discover: function (t) {
      [[65.4, 0.09, 6], [130.8, 0.04, 5], [173.2, 0.03, 4.2], [233.1, 0.02, 3.5], [392.3, 0.01, 2.4], [523.3, 0.006, 1.6]]
        .forEach(function (p) { tone(p[0], t, p[1], 0.012, p[2]); });
      noise(t, 2.4, 0.02, 2400, 700, 3);
    }
  };
  var lastPlay = {};
  function play(name, gap) {
    if (!sfxOn) return;
    var now = performance.now();
    if (lastPlay[name] && now - lastPlay[name] < (gap || 120)) return;
    lastPlay[name] = now;
    if (!audio() || A.state !== 'running') return;
    SOUNDS[name](A.currentTime + 0.01);
  }

  /* the drone: two low voices a fifth apart, breathing through a slow filter, plus a whisper of air */
  function startDrone() {
    if (drone || !A) return;
    var out = A.createGain(); out.gain.value = 0.0001;
    var lp = A.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320; lp.Q.value = 0.4;
    var lfo = A.createOscillator(), lfoG = A.createGain(); lfo.frequency.value = 0.045; lfoG.gain.value = 170;
    lfo.connect(lfoG); lfoG.connect(lp.frequency); lfo.start();
    var oscs = [[55, -4], [55, 5], [82.41, -3], [110, 2]].map(function (v, i) {
      var o = A.createOscillator(), g = A.createGain();
      o.type = i < 2 ? 'sawtooth' : 'triangle'; o.frequency.value = v[0]; o.detune.value = v[1];
      g.gain.value = i < 2 ? 0.18 : 0.12;
      o.connect(g); g.connect(lp); o.start();
      return o;
    });
    if (!noiseBuf) noise(A.currentTime, 0.01, 0.0001, 100, 100);
    var air = A.createBufferSource(), af = A.createBiquadFilter(), ag = A.createGain();
    air.buffer = noiseBuf; air.loop = true; af.type = 'bandpass'; af.frequency.value = 700; af.Q.value = 0.5; ag.gain.value = 0.05;
    air.connect(af); af.connect(ag); ag.connect(out); air.start();
    lp.connect(out); out.connect(master); out.connect(reverb);
    out.gain.exponentialRampToValueAtTime(0.05, A.currentTime + 5);
    drone = { out: out, stop: function () {
      out.gain.cancelScheduledValues(A.currentTime);
      out.gain.setValueAtTime(out.gain.value, A.currentTime);
      out.gain.exponentialRampToValueAtTime(0.0001, A.currentTime + 1.5);
      setTimeout(function () { oscs.forEach(function (o) { o.stop(); }); lfo.stop(); air.stop(); out.disconnect(); }, 1700);
    } };
  }
  function stopDrone() { if (drone) { drone.stop(); drone = null; } }

  /* first interaction unlocks audio (browsers forbid sound before it) */
  function unlock() {
    if (sfxOn || droneOn) audio();
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  }
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);

  function bindButtons() {
    var sfxB = document.getElementById('snd'), droneB = document.getElementById('dron');
    function paint() {
      sfxB.setAttribute('aria-pressed', String(sfxOn));
      droneB.setAttribute('aria-pressed', String(droneOn));
      sfxB.title = sfxOn ? 'Wycisz dźwięki' : 'Włącz dźwięki';
      droneB.title = droneOn ? 'Wyłącz tło dźwiękowe' : 'Włącz tło dźwiękowe';
    }
    sfxB.addEventListener('click', function () { sfxOn = !sfxOn; store('wk-dzwieki', sfxOn); paint(); if (sfxOn) play('tick'); });
    droneB.addEventListener('click', function () {
      droneOn = !droneOn; store('wk-dron', droneOn); paint();
      if (droneOn) { audio(); startDrone(); } else stopDrone();
    });
    paint();
  }

  /* ---------------- wiring ---------------- */

  document.addEventListener('wk:sound', function (e) { play(e.detail); });

  function start() {
    map = window.__mapa; S = window.__wk;
    if (!map || !S) { setTimeout(start, 300); return; }
    fog = makeCanvas('fog'); mist = makeCanvas('mist'); sparks = makeCanvas('sparks');
    mask = document.createElement('canvas');
    fogG = fog.getContext('2d'); mistG = mist.getContext('2d'); maskG = mask.getContext('2d'); sparkG = sparks.getContext('2d');
    texA = cloudTexture(384, 64, 7); texB = cloudTexture(256, 50, 99);
    patA = fogG.createPattern(texA, 'repeat'); patB = fogG.createPattern(texB, 'repeat'); patMist = mistG.createPattern(texA, 'repeat');
    size();
    window.addEventListener('resize', size);
    map.on('move', function () { maskDirty = true; followMap(); });
    document.addEventListener('wk:regions', function () { maskDirty = true; });
    var z0 = null, auto = 0;
    document.addEventListener('wk:sound', function (e) { if (e.detail === 'region' || e.detail === 'open') auto = performance.now(); });
    map.on('zoomstart', function () { z0 = map.getZoom(); });
    map.on('zoomend', function () {
      var dz = map.getZoom() - (z0 === null ? map.getZoom() : z0);
      if (performance.now() - auto > 2600 && Math.abs(dz) >= 0.45) play(dz > 0 ? 'zoomIn' : 'zoomOut', 500);
    });
    hud = document.getElementById('hud'); hudC = document.getElementById('hud-c'); hudH = document.getElementById('hud-h');
    if (!PHONE && window.matchMedia('(hover: hover)').matches) {
      map.on('mousemove', function (e) {
        lamp.tx = e.point.x; lamp.ty = e.point.y;
        if (!lamp.on) { lamp.x = lamp.tx; lamp.y = lamp.ty; lamp.on = true; }
        if (hud) showHud(e.lngLat);
      });
      map.getCanvas().addEventListener('mouseleave', function () { lamp.on = false; if (hud) hud.classList.remove('on'); });
    }
    bindButtons();
    requestAnimationFrame(frame);
  }
  start();
})();
