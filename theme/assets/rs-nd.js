/* rs-nd.js: the film strip in 3D (New Dawn). A long video as a real ribbon of film; every reel stands in front of the
   moment it was cut from, tied to it with a piece of coloured tape. Used on the landing page (the sample episode), in a
   project (the person's own frames and reels) and on the posting plan (the ribbon is the week). Built on ND.stage.
     RS.film(el, data) -> { select(id), dispose() }
     data = { duration, frames: [image src or canvas, evenly spread over the video], selected, onpick(id), time() -> s or null,
              reels: [{ id, start, end, at, color, label, frame (canvas), style, words }],
              days: [{ label, sub }] (week mode: reels carry `day` instead of start/end) }
   Each click also exists as a normal button in the page. Reduced motion: one still picture. */
(function () {
  'use strict';
  var RS = window.RS, INK = '#1A1033';

  RS.sprite = function (src, cols, rows) {
    return RS.image(src).then(function (im) {
      var out = [], w = Math.floor(im.naturalWidth / cols), h = Math.floor(im.naturalHeight / rows);
      for (var i = 0; i < cols * rows; i++) { var c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(im, (i % cols) * w, Math.floor(i / cols) * h, w, h, 0, 0, w, h); out.push(c); }
      return out;
    });
  };
  RS.image = function (src) {
    if (typeof src !== 'string') return Promise.resolve(src);
    return new Promise(function (ok, no) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = function () { no(new Error('A picture did not load.')); }; im.src = src; });
  };
  function cover(g, im, x, y, w, h) {
    var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, k = Math.max(w / iw, h / ih), sw = w / k, sh = h / k;
    g.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  }
  function drawReel(r) {   // the reel's face, drawn by the app's own renderer
    var c = document.createElement('canvas'); c.width = 360; c.height = 640; var g = c.getContext('2d');
    var s = r.start || 0, e = r.end || s + 6, plan = RS.plan({ start: s, end: e, style: r.style }, r.words || [], null);
    Object.assign(plan.st, { fadeIn: false, fadeOut: false, punch: false, capSize: Math.min(1.7, (plan.st.capSize || 1) * 1.45) }); plan.joins = [];
    var src = r.frame || RS.demoSource(), at = r.at != null ? r.at : s + Math.min(2, (e - s) / 2);
    RS.render(g, 360, 640, src, plan, at, RS.srcToOut(plan, at));
    return c;
  }
  function still(el, d) {
    var box = el.querySelector('.nd-still');
    if (!box) { box = document.createElement('div'); el.insertBefore(box, el.firstChild); }
    box.className = 'nd-still rf-still'; box.setAttribute('aria-hidden', 'true');
    if (box.childElementCount) return;
    var s = document.createElement('div'); s.className = 'rf-strip';
    if (d.days) d.days.forEach(function (x) { var b = document.createElement('b'); b.textContent = x.label; s.appendChild(b); });
    else for (var i = 0; i < 6; i++) { var f = d.frames[Math.floor((i + 0.5) / 6 * d.frames.length)]; if (typeof f === 'string') { var im = document.createElement('img'); im.src = f; im.alt = ''; s.appendChild(im); } }
    box.appendChild(s);
  }

  RS.film = function (el, d) {
    var api = { select: function () {}, dispose: function () {} };
    if (!el || !window.ND) return api;
    still(el, d);
    var gone = false, stage = null, sel = d.selected || null;
    api.dispose = function () { gone = true; if (stage) stage.dispose(); };
    api.select = function (id) { sel = id; if (stage) stage.redraw(); };
    Promise.all([RS.fontsReady ? RS.fontsReady() : null].concat((d.frames || []).map(RS.image))).then(function (x) {
      if (gone) return;   // (the page may not be on screen yet: ND.stage waits for that)
      var pics = x.slice(1);
      stage = window.ND.stage(el, { fov: 30, camera: [0, 1.5, 13], look: [0, 0, 0], build: function (ctx) { return build(ctx, pics); } });
    }).catch(function (e) { console.warn('film strip: ' + e.message); });
    return api;

    function build(ctx, pics) {
      var T = ctx.THREE, scene = ctx.scene, cam = ctx.camera, week = !!d.days, root = new T.Group(); scene.add(root);
      scene.add(new T.HemisphereLight(0xffffff, 0xffd9ec, 1.5));
      var key = new T.DirectionalLight(0xfff3e0, 2.6), fill = new T.DirectionalLight(0x9c85ff, 1.0), rim = new T.DirectionalLight(0xff3d8b, 1.6);
      key.position.set(4, 7, 8); fill.position.set(-7, 2, 5); rim.position.set(0, 4, -8); scene.add(key, fill, rim);
      var RW = 1.3, RH = RW * 16 / 9, FH = week ? 0.95 : 1.3, L = 0, reels = [], world = null, head = null, filmTex = null, pointer = 0, clock = 0, lastU = -1;
      var gBody = slab(T, RW, RH, 0.13, 0.16), gFace = face(T, RW - 0.1, RH - 0.1, 0.11), blob = blobTex(T);
      var faces = d.reels.map(function (r) { var t = new T.CanvasTexture(drawReel(r)); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; });

      /* the ribbon's path: a soft wave with rolled-back ends, like film pulled off a reel */
      function at(u) {
        var x = (u - 0.5) * L, k = (u - 0.5) * 2, end = Math.pow(Math.abs(k), 3);
        return { x: x, y: 1.58 + Math.sin(u * 7.2 + 0.6) * 0.13, z: -0.9 + Math.sin(u * 6.1) * 0.3 - end * 1.1, roll: Math.sin(u * 5 + 1) * 0.1 };
      }
      function u0(r) { return week ? (r.day + 0.5) / d.days.length : (r.start + r.end) / 2 / d.duration; }
      function ribbon() {
        var N = 140, g = new T.PlaneGeometry(1, 1, N, 4), p = g.attributes.position;
        for (var i = 0; i < p.count; i++) {
          var u = p.getX(i) + 0.5, v = p.getY(i), a = at(u);
          p.setXYZ(i, a.x, a.y + v * FH * Math.cos(a.roll), a.z + v * FH * Math.sin(a.roll) - (0.25 - v * v) * 0.18);
        }
        g.computeVertexNormals(); return g;
      }
      function filmCanvas() {
        var H = 256, W = Math.min(ctx.small ? 2048 : 4096, Math.round(H * L / FH)), kx = W / (H * L / FH), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = W; c.height = H;
        g.fillStyle = '#2A1B52'; g.fillRect(0, 0, W, H);
        var top = 36, h = H - top * 2, i;
        if (week) {
          var n = d.days.length, dw = W / n;
          d.days.forEach(function (x, k) {
            g.fillStyle = x.on ? '#C6F432' : k % 2 ? '#FFEEDB' : '#FFF7EC'; g.fillRect(k * dw + 4, top, dw - 8, h);
            g.fillStyle = INK; g.textAlign = 'center'; g.save(); g.translate((k + 0.5) * dw, H / 2); g.scale(kx, 1);
            var px = Math.min(76, dw / kx * 0.34); g.font = '800 ' + px + 'px "Bricolage Grotesque", sans-serif'; g.fillText(x.label, 0, -2); g.font = '700 ' + px * 0.66 + 'px "DM Sans", sans-serif'; g.fillText(x.sub, 0, px * 0.82); g.restore();
          });
        } else {
          var cw = h * 16 / 9 * kx, m = Math.max(1, Math.round(W / cw)); cw = W / m;
          for (i = 0; i < m; i++) { var im = pics[Math.min(pics.length - 1, Math.floor((i + 0.5) / m * pics.length))]; if (im) cover(g, im, i * cw + 3, top, cw - 6, h); }
          // everything that isn't in a reel steps back; each reel's part is framed in its colour
          g.fillStyle = 'rgba(26,16,51,.5)'; var x0 = 0;
          d.reels.slice().sort(function (a, b) { return a.start - b.start; }).forEach(function (r) { var a = r.start / d.duration * W, b = r.end / d.duration * W; if (a > x0) g.fillRect(x0, top, a - x0, h); x0 = Math.max(x0, b); });
          if (d.reels.length && x0 < W) g.fillRect(x0, top, W - x0, h);
          d.reels.forEach(function (r) { var a = r.start / d.duration * W, b = Math.max(a + 14, r.end / d.duration * W); g.lineWidth = 12; g.strokeStyle = r.color; g.strokeRect(a + 6, top - 4, b - a - 12, h + 8); });
        }
        g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
        var step = 34 * kx, holes = Math.round(W / step); step = W / holes;
        for (i = 0; i < holes; i++) [10, H - 28].forEach(function (y) { RS.rr(g, i * step + step * 0.24, y, step * 0.52, 18, 5 * kx); g.fill(); });
        return c;
      }
      function layout() {
        if (world) { root.remove(world); world.traverse(function (o) { if (o.geometry && o.geometry !== gBody && o.geometry !== gFace) o.geometry.dispose(); if (o.material && !o.userData.keep) o.material.dispose(); }); if (filmTex) filmTex.dispose(); }
        world = new T.Group(); root.add(world); ctx.pickables.length = 0; reels = [];
        filmTex = new T.CanvasTexture(filmCanvas()); filmTex.colorSpace = T.SRGBColorSpace; filmTex.anisotropy = 8;
        world.add(new T.Mesh(ribbon(), new T.MeshStandardMaterial({ map: filmTex, alphaTest: 0.5, side: T.DoubleSide, roughness: 0.42, metalness: 0.05, emissive: 0xffffff, emissiveMap: filmTex, emissiveIntensity: 0.28 })));
        // which reels fit, and where they stand: under their own moment, pushed apart until none overlap
        var all = d.reels.map(function (r, i) { return { r: r, i: i, u: u0(r) }; }).sort(function (a, b) { return a.u - b.u; });
        var minS = week ? 0.6 : 0.72, room = L - 0.3, fit = Math.max(1, Math.floor(room / (RW * minS * 1.1))), list = all;
        if (list.length > fit) { var c = Math.max(0, all.findIndex(function (q) { return q.r.id === sel; })), from = Math.max(0, Math.min(all.length - fit, c - Math.floor(fit / 2))); list = all.slice(from, from + fit); }
        var s = Math.min(1, room / (list.length * RW * 1.14 || 1)), gap = RW * s * 1.12, lim = L / 2 - RW * s * 0.55, xs = list.map(function (q) { return Math.max(-lim, Math.min(lim, (q.u - 0.5) * L)); });
        for (var it = 0; it < 60; it++) for (var j = 1; j < xs.length; j++) { var o = gap - (xs[j] - xs[j - 1]); if (o > 0) { xs[j - 1] -= o / 2; xs[j] += o / 2; } if (xs[j] > lim) xs[j] = lim; if (xs[j - 1] < -lim) xs[j - 1] = -lim; }
        list.forEach(function (q, k) {
          var g = new T.Group(), col = new T.Color(q.r.color), body = new T.Mesh(gBody, new T.MeshStandardMaterial({ color: col, roughness: 0.38, metalness: 0.02 }));
          var f = new T.Mesh(gFace, new T.MeshBasicMaterial({ map: faces[q.i], toneMapped: false })); f.position.z = 0.125;
          g.add(body, f); g.scale.setScalar(s);
          var z = 0.55 + (k % 2) * 0.35, y = -1.42 + RH * s / 2; g.position.set(xs[k], y, z);
          body.userData.id = f.userData.id = q.r.id; ctx.pickables.push(body, f);
          var sh = new T.Mesh(new T.PlaneGeometry(RW * s * 1.7, 0.8 * s), new T.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.set(xs[k], -1.44, z + 0.05); world.add(sh);
          // the tape from its moment on the film to the top of the reel
          var a = at(q.u), top = new T.Vector3(xs[k], y + RH * s / 2 - 0.08, z), from = new T.Vector3(a.x, a.y - FH * 0.42, a.z + 0.06);
          var path = new T.CatmullRomCurve3([from, new T.Vector3((from.x * 2 + top.x) / 3, (from.y * 2 + top.y) / 3 - 0.08, from.z + 0.5), top]);
          var tape = new T.Mesh(tapeGeo(T, path, 0.13), new T.MeshStandardMaterial({ color: col, side: T.DoubleSide, roughness: 0.6 })); world.add(tape);
          world.add(g); reels.push({ g: g, tape: tape, sh: sh, r: q.r, u: q.u, y: y, z: z, s: s, hop: 0, pull: 0, turn: (k % 2 ? 1 : -1) * 0.1, ph: k * 1.7 });
        });
        // the playhead: a lime pointer that runs along the film
        head = new T.Group(); var hm = new T.MeshStandardMaterial({ color: 0xc6f432, emissive: 0xc6f432, emissiveIntensity: 0.35, roughness: 0.4 });
        var bar = new T.Mesh(new T.BoxGeometry(0.045, FH + 0.2, 0.05), hm), tip = new T.Mesh(new T.CylinderGeometry(0.15, 0.15, 0.07, 24), hm); tip.rotation.x = Math.PI / 2; tip.position.y = FH / 2 + 0.2; head.add(bar, tip); head.visible = !week; world.add(head);
      }
      function resize(w, h) {
        // fit: always the full height of the scene; the film gets as long as the screen is wide
        var hh = 5, dist = hh / 2 / Math.tan(cam.fov * Math.PI / 360) + 1.2; cam.position.set(0, 1.35, dist); cam.lookAt(0, 0.45, 0);
        var vis = 2 * dist * Math.tan(cam.fov * Math.PI / 360) * w / h, want = Math.max(3.4, Math.min(13, vis * 0.93));
        if (Math.abs(want - L) > L * 0.06) { L = want; layout(); }
        frame(performance.now() / 1000, 0);
      }
      function frame(t, dt) {
        clock += dt;
        var real = d.time ? d.time() : null, u = real != null ? real / d.duration : week ? -1 : ctx.still ? 0.36 : (clock / 16) % 1;
        if (head) { var a = at(Math.max(0, Math.min(1, u))); head.position.set(a.x, a.y, a.z + 0.05); head.rotation.x = -a.roll; }
        reels.forEach(function (q) {
          var on = q.r.id === sel, a0 = week ? 9 : q.r.start / d.duration;
          if (lastU >= 0 && lastU < a0 && u >= a0 && u - lastU < 0.1) q.hop = 1;   // the playhead reaches its moment: the reel pops
          q.hop = Math.max(0, q.hop - dt * 1.5);
          q.pull += ((on ? 1 : 0) - q.pull) * (dt ? Math.min(1, dt * 7) : 1);
          var h = Math.sin(q.hop * Math.PI), live = ctx.still ? 0 : 1;
          q.g.position.y = q.y + h * 0.26 + q.pull * 0.05; q.g.position.z = q.z + q.pull * 0.55;
          q.g.scale.setScalar(q.s * (1 + q.pull * 0.07));
          q.g.rotation.set(-0.03, q.turn * (1 - q.pull) + Math.sin(t * 0.7 + q.ph) * 0.07 * live + h * 0.35, Math.sin(t * 0.9 + q.ph) * 0.012 * live);
          q.sh.material.opacity = 1 - h * 0.5; q.sh.position.z = q.g.position.z + 0.05;
        });
        root.rotation.y += (pointer * 0.09 - root.rotation.y) * Math.min(1, dt * 3);
        lastU = u;
      }
      function move(e) { if (e.pointerType !== 'mouse') return; var b = el.getBoundingClientRect(); pointer = (e.clientX - b.left) / b.width * 2 - 1; }
      function hover(e) { if (e.pointerType === 'mouse') el.style.cursor = d.onpick ? 'pointer' : ''; }
      el.addEventListener('pointermove', move); el.addEventListener('pointerenter', hover);
      return { frame: frame, resize: resize,
        pick: d.onpick ? function (o) { sel = o.userData.id; d.onpick(sel); } : null,
        dispose: function () { el.removeEventListener('pointermove', move); el.removeEventListener('pointerenter', hover); faces.forEach(function (t) { t.dispose(); }); blob.dispose(); } };
    }
  };

  function round(T, w, h, r) {
    var s = new T.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
  }
  function slab(T, w, h, depth, r) {
    var g = new T.ExtrudeGeometry(round(T, w - 0.06, h - 0.06, r), { depth: depth, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 4, curveSegments: 10 });
    g.translate(0, 0, -depth / 2 + 0.02); return g;
  }
  function face(T, w, h, r) {
    var g = new T.ShapeGeometry(round(T, w, h, r), 10), p = g.attributes.position, uv = g.attributes.uv;
    for (var i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
    return g;
  }
  function tapeGeo(T, path, w) {
    var n = 24, pos = [], idx = [];
    path.getPoints(n).forEach(function (q, i) { pos.push(q.x - w / 2, q.y, q.z, q.x + w / 2, q.y, q.z); if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); });
    var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  function blobTex(T) {
    var c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 128; c.height = 64; g.scale(1, 0.5);
    var r = g.createRadialGradient(64, 64, 4, 64, 64, 62); r.addColorStop(0, 'rgba(26,16,51,.5)'); r.addColorStop(0.55, 'rgba(26,16,51,.2)'); r.addColorStop(1, 'rgba(26,16,51,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return new T.CanvasTexture(c);
  }

  /* The posting plan's week (Pages/Plan): data = {days, reels: [{id, day, start, end, style, words, thumb}]} as JSON.
     A tap on a reel goes to its row in the list below. */
  RS.planFilm = function (el, json) {
    var d = JSON.parse(json), C = ['#FF3D8B', '#7B5CFF', '#C6F432', '#FFB23D', '#22E6D0', '#FF8FC1'], h = null, dead = false;
    var old = el.querySelector('.nd-still'); if (old) old.remove();
    Promise.all(d.reels.map(function (r) { return r.thumb ? RS.image(r.thumb).catch(function () { return null; }) : null; })).then(function (t) {
      if (dead) return;
      d.reels.forEach(function (r, i) { r.color = C[i % C.length]; if (t[i]) { var c = document.createElement('canvas'); c.width = t[i].naturalWidth; c.height = t[i].naturalHeight; c.getContext('2d').drawImage(t[i], 0, 0); r.frame = c; } });
      h = RS.film(el, { days: d.days, reels: d.reels, onpick: function (id) {
        document.querySelectorAll('.pn-row').forEach(function (x) { var on = x.getAttribute('data-reel') === id; x.classList.toggle('hit', on); if (on) x.scrollIntoView({ block: 'center', behavior: window.ND.calm() ? 'auto' : 'smooth' }); });
      } });
    });
    return { dispose: function () { dead = true; if (h) h.dispose(); } };
  };

  /* The landing page's example: the app's own sample episode, five moments, five looks. */
  RS.filmDemo = function (el) {
    var M = [[0.6, 7.4, 3, 'pop-star', 0.25], [10.9, 20.8, 14.6, 'comic', 0.25], [23.5, 32.2, 29.7, 'karaoke', 0.26], [33, 41.9, 36.4, 'framed', 0.25], [43.3, 49.6, 47, 'creator', 0.42]], C = ['#FF3D8B', '#7B5CFF', '#C6F432', '#FFB23D', '#22E6D0'];
    return Promise.all([RS.sprite('_/theme/film-sample.webp', 6, 4), RS.sprite('_/theme/film-reels.webp', 1, 5), fetch('_/theme/sample.json').then(function (r) { return r.json(); })]).then(function (x) {
      return RS.film(el, { duration: 52.84, frames: x[0], onpick: function () {}, reels: M.map(function (m, i) {
        var look = RS.LOOKS.filter(function (l) { return l.key === m[3]; })[0];
        return { id: 'd' + i, start: m[0], end: m[1], at: m[2], color: C[i], frame: x[1][i], words: RS.wordsIn(x[2].words, m[0], m[1]), style: RS.applyLook(Object.assign({}, RS.DEFAULT_STYLE, { aspect: '9:16', hook: '', fx: m[4] }), look.style, look.key) };
      }) });
    }).catch(function (e) { console.warn('film example: ' + e.message); });
  };
})();
