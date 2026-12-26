/* rs-follow.js: the camera that keeps the person talking in the picture (round 2, 2026-12-26). Everything on this device.
   MediaPipe's face landmarker (the same family as the person cut-out) says where faces and lips are. It cannot tell, and is
   never asked, who somebody is: a face here is a place in the picture ("on the left"), nothing more.
     RS.follow.scan(m, s, e, onProgress, signal)   look at [s, e] ten times a second -> {id, s, e, tracks, scenes}
         tracks = [{p: [[t, x, y, h, lips], ...]}]: one face from when it shows up to when it's gone or the shot changes
     RS.follow.shots(scan, analysis)   who to show when -> [[s, e, k, dx, dy], ...]. k = track; -1 = hold still at (dx, dy).
         Whoever moves their lips while there is sound. Turns shorter than about two seconds don't cause a cut.
     RS.follow.path(scan, shots, st, m)   the camera -> [[t, x, y, jump], ...] (style.cam): where the middle of the picture points.
         Dead zone (small movements don't move it), then smoothing that looks both ways, so it neither lags nor trembles.
     RS.camAt(cam, t) / RS.camFrame(...)   used by RS.render, so preview and export show the same picture.
   A reel saves only `shots` and `cam` (numbers). The face positions stay in this browser (RS.vault, follow-<clip>.json). */
(function () {
  'use strict';
  var RS = window.RS, F = RS.follow = {}, STEP = 0.1;
  var BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  var MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  var lm = null, loading = null;
  F.load = function () {
    if (lm) return Promise.resolve();
    if (loading) return loading;
    loading = import(BASE + '/vision_bundle.mjs').then(function (V) {
      return V.FilesetResolver.forVisionTasks(BASE + '/wasm').then(function (files) {
        return V.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 4, minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5 });
      });
    }).then(function (x) { lm = x; }, function (e) { loading = null; console.warn('face model', e); throw new Error('The face model couldn\'t load. It is needed once: check your connection and try again.'); });
    return loading;
  };

  /* ---------- faces in one square of the picture. sq = [x, y, side] in pixels of `cv` */
  var small = document.createElement('canvas'); small.width = small.height = 320;
  function look(cv, sq) {
    var g = small.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000'; g.fillRect(0, 0, 320, 320); g.drawImage(cv, sq[0], sq[1], sq[2], sq[2], 0, 0, 320, 320);
    var res; try { res = lm.detect(small); } catch (e) { console.warn('faces', e); return []; }
    return (res.faceLandmarks || []).map(function (p) {
      function at(i) { return [sq[0] + p[i].x * sq[2], sq[1] + p[i].y * sq[2]]; }
      function far(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
      var top = at(10), chin = at(152), l = at(234), r = at(454), h = far(top, chin);
      return { x: (l[0] + r[0] + top[0] + chin[0]) / 4, y: (top[1] + chin[1]) / 2, h: h, lips: h ? far(at(13), at(14)) / h : 0 };
    }).filter(function (f) { return f.h > 8; });
  }
  function addFace(list, f) { if (!list.some(function (o) { return Math.hypot(o.x - f.x, o.y - f.y) < 0.6 * Math.max(o.h, f.h); })) list.push(f); }
  /* The whole picture in overlapping squares; if that finds nobody, in smaller ones (a wide shot has small faces). */
  function lookAll(cv) {
    var W = cv.width, H = cv.height, out = [];
    function grid(side) {
      var nx = Math.max(1, Math.ceil((W - side) / (side * 0.55)) + 1), ny = Math.max(1, Math.ceil((H - side) / (side * 0.55)) + 1);
      for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) look(cv, [nx > 1 ? (W - side) * i / (nx - 1) : (W - side) / 2, ny > 1 ? (H - side) * j / (ny - 1) : (H - side) / 2, side]).forEach(function (f) { addFace(out, f); });
    }
    grid(Math.min(W, H)); if (!out.length) grid(Math.min(W, H) * 0.55);
    return out;
  }

  /* ---------- the pictures, ten a second: played through (quick), stepped where playing isn't possible */
  function frames(m, s, e, signal, each) {
    var scale = Math.min(1, 1100 / Math.max(m.width, m.height)), W = Math.max(2, Math.round(m.width * scale)), H = Math.max(2, Math.round(m.height * scale)), next = s, v;
    function cvs() { var c = document.createElement('canvas'); c.width = W; c.height = H; return c; }
    function check() { if (signal && signal.aborted) throw Object.assign(new Error('Stopped.'), { cancelled: true }); }
    return RS.videoEl(m.url).then(async function (vid) {
      v = vid; v.muted = true;
      try {
        await RS.seek(v, s);
        if ('requestVideoFrameCallback' in v) await new Promise(function (ok, no) {
          var queue = [], free = [], work = false, over = false, beat = performance.now();
          var dog = setInterval(function () { if (!work && !queue.length && (document.hidden || performance.now() - beat > 1500)) end(); }, 300);
          function end(err) { if (over) return; over = true; clearInterval(dog); v.pause(); err ? no(err) : ok(); }
          async function drain() {
            if (work) return; work = true;
            try {
              while (queue.length) {
                check(); var q = queue.shift(); each(q.t, q.c); free.push(q.c); beat = performance.now();
                if (v.paused && queue.length < 3 && !v.ended && next < e) v.play().catch(function () {});
                await new Promise(function (r) { setTimeout(r, 0); });
              }
              work = false; if (next >= e || v.ended) end();
            } catch (x) { work = false; end(x); }
          }
          function frame(now, meta) {
            if (over) return; beat = performance.now();
            if (meta.mediaTime >= next - 0.004 && next < e) {
              var c = free.pop() || cvs(); c.getContext('2d', { willReadFrequently: false }).drawImage(v, 0, 0, W, H);
              queue.push({ t: meta.mediaTime, c: c }); next = Math.max(next + STEP, meta.mediaTime + STEP * 0.6); drain();
              if (queue.length > 7) v.pause();
            }
            if (next >= e) { v.pause(); if (!queue.length && !work) end(); return; }
            v.requestVideoFrameCallback(frame);
          }
          v.onended = function () { if (!queue.length && !work) end(); };
          v.playbackRate = 1.5; v.requestVideoFrameCallback(frame); v.play().catch(function () { end(); });
        });
        var c = cvs();
        while (next < e - 0.02) {   // whatever playing left out
          check(); await RS.seek(v, next); c.getContext('2d').drawImage(v, 0, 0, W, H); each(next, c); next += STEP;
          await new Promise(function (r) { setTimeout(r, 0); });
        }
      } finally { v.pause(); v.removeAttribute('src'); v.load(); }
    });
  }

  F.scan = function (m, s, e, onProgress, signal) {
    var prog = onProgress || function () {};
    prog(0, 'Getting the face model ready…');
    return F.load().then(function () {
      var live = [], all = [], scenes = [], prev = null, lastT = s, lastAll = -9, tiny = document.createElement('canvas'); tiny.width = 32; tiny.height = 18;
      var tg = tiny.getContext('2d', { willReadFrequently: true }), W = 1, H = 1;
      return frames(m, s, e, signal, function (t, cv) {
        W = cv.width; H = cv.height;
        tg.drawImage(cv, 0, 0, 32, 18);
        var px = tg.getImageData(0, 0, 32, 18).data, sum = 0;
        if (prev) for (var i = 0; i < px.length; i += 4) sum += Math.abs(px[i] - prev[i]) + Math.abs(px[i + 1] - prev[i + 1]) + Math.abs(px[i + 2] - prev[i + 2]);
        if (prev && sum / (576 * 3 * 255) > 0.13) { scenes.push([lastT, t, prev, px]); live = []; lastAll = -9; }
        prev = px; lastT = t;
        var lost = false;
        live.forEach(function (k) {   // each known face: look only around where it was
          var a = k.last, side = Math.min(Math.max(a.h * 2.4, 60), Math.max(W, H)), got = look(cv, [a.x - side / 2, a.y - side / 2, side]);
          var f = got.filter(function (o) { return Math.hypot(o.x - a.x, o.y - a.y) < a.h * 0.9; }).sort(function (o, q) { return Math.hypot(o.x - a.x, o.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y); })[0];
          if (f && !live.some(function (o) { return o !== k && o.seen === t && Math.hypot(o.last.x - f.x, o.last.y - f.y) < 0.4 * f.h; })) put(k, t, f); else lost = true;
        });
        if (t - lastAll > (lost ? 0.25 : 1)) {
          lastAll = t;
          lookAll(cv).forEach(function (f) {
            var near = live.filter(function (k) { return Math.hypot(k.last.x - f.x, k.last.y - f.y) < Math.max(k.last.h, f.h) * (k.seen === t ? 0.6 : 1.1); })[0];
            if (near) { if (near.seen !== t) put(near, t, f); return; }
            var k = { p: [], last: f, seen: t }; live.push(k); all.push(k); put(k, t, f);
          });
        }
        live = live.filter(function (k) { return t - k.seen < 0.7; });
        prog(RS.clamp((t - s) / (e - s), 0, 1), 'Watching the faces…');
      }).then(function () { return exactCuts(m, scenes.slice(0, 60), signal); }).then(function (cutsAt) {
        scenes = cutsAt;
        var tracks = all.filter(function (k) { return k.p.length >= 4 && k.p[k.p.length - 1][0] - k.p[0][0] >= 0.4; }).map(function (k) { return { p: k.p }; });
        return { v: 1, id: Math.random().toString(36).slice(2, 10), s: +s.toFixed(3), e: +e.toFixed(3), tracks: tracks, scenes: scenes };
      });
      function put(k, t, f) { k.last = f; k.seen = t; k.p.push([+t.toFixed(3), +(f.x / W).toFixed(4), +(f.y / H).toFixed(4), +(f.h / H).toFixed(4), +f.lips.toFixed(4)]); }
    });
  };

  /* The scan knows a cut in the video to a tenth of a second. The camera has to jump on the very picture: halve the gap until it's there. */
  function exactCuts(m, list, signal) {
    if (!list.length) return Promise.resolve([]);
    var c = document.createElement('canvas'); c.width = 32; c.height = 18; var g = c.getContext('2d', { willReadFrequently: true });
    function diff(a, b) { for (var i = 0, s = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); return s; }
    return RS.videoEl(m.url).then(async function (v) {
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var a = list[i][0], b = list[i][1];
        for (var n = 0; n < 4 && b - a > 0.012; n++) {
          if (signal && signal.aborted) throw Object.assign(new Error('Stopped.'), { cancelled: true });
          var mid = (a + b) / 2; await RS.seek(v, mid); g.drawImage(v, 0, 0, 32, 18); var px = g.getImageData(0, 0, 32, 18).data;
          if (diff(px, list[i][2]) < diff(px, list[i][3])) a = mid; else b = mid;
        }
        out.push(+b.toFixed(3));
      }
      v.removeAttribute('src'); v.load(); return out;
    });
  }

  /* ---------- a face at a moment: between two looks in a straight line; null when it isn't in the picture */
  function at(tr, t) {
    var p = tr.p, n = p.length; if (!n || t < p[0][0] - 0.12 || t > p[n - 1][0] + 0.12) return null;
    var a = 0, b = n - 1; while (b - a > 1) { var c = (a + b) >> 1; if (p[c][0] <= t) a = c; else b = c; }
    var q = p[b][0] - p[a][0], f = q > 0 ? RS.clamp((t - p[a][0]) / q, 0, 1) : 0;
    return [0, 1, 2, 3, 4].map(function (i) { return p[a][i] + (p[b][i] - p[a][i]) * f; });
  }
  F.faceAt = at;
  F.facesAt = function (scan, t) { return scan.tracks.map(function (tr, k) { var f = at(tr, t); return f && { k: k, x: f[1], y: f[2], h: f[3] }; }).filter(Boolean).sort(function (a, b) { return a.x - b.x; }); };

  F.shots = function (scan, A) {
    var n = Math.max(1, Math.round((scan.e - scan.s) / STEP)), K = scan.tracks.length, t, i, k;
    if (!K) return [];
    // how much each mouth moves in the second around t, counted only while there is sound
    var move = scan.tracks.map(function (tr) {
      var d = new Float32Array(n), here = new Uint8Array(n), last = null;
      for (var i = 0; i < n; i++) { var t = scan.s + i * STEP, f = at(tr, t); if (!f) { last = null; continue; } here[i] = 1; if (last != null && RS.speakingAt(A, t)) d[i] = Math.abs(f[4] - last); last = f[4]; }
      var sm = new Float32Array(n); for (i = 0; i < n; i++) { var s = 0, c = 0; for (var j = Math.max(0, i - 6); j <= Math.min(n - 1, i + 6); j++) if (here[j]) { s += d[j]; c++; } sm[i] = c ? s / c : 0; }
      return { talk: sm, here: here };
    });
    // the best run of choices: showing the speaker counts, every cut costs, a face that isn't there can't be shown
    var COST = 0.6, none = -1e9, best = [], from = [];
    for (i = 0; i < n; i++) {
      var sum = 0.004; for (k = 0; k < K; k++) if (move[k].here[i]) sum += move[k].talk[i];
      var prev = best[i - 1], top = -Infinity, topK = 0;
      if (prev) prev.forEach(function (v, q) { if (v > top) { top = v; topK = q; } });
      best[i] = []; from[i] = [];
      for (k = 0; k <= K; k++) {   // K = nobody
        var gain = k === K ? -0.3 : move[k].here[i] ? move[k].talk[i] / sum + 0.02 * Math.min(1, (at(scan.tracks[k], scan.s + i * STEP) || [0, 0, 0, 0])[3] * 3) : none;
        if (!prev) { best[i][k] = gain * STEP; from[i][k] = k; continue; }
        var stay = prev[k], go = top - (move[topK] && move[topK].here[i] ? COST : 0.02);
        best[i][k] = Math.max(stay, go) + gain * STEP; from[i][k] = stay >= go ? k : topK;
      }
    }
    var cur = best[n - 1].indexOf(Math.max.apply(null, best[n - 1])), pick = [];
    for (i = n - 1; i >= 0; i--) { pick[i] = cur; cur = from[i][cur]; }
    var out = [];
    for (i = 0; i < n; i++) { t = +(scan.s + i * STEP).toFixed(3); k = pick[i] === K ? -1 : pick[i]; var l = out[out.length - 1]; if (l && l[2] === k) l[1] = t + STEP; else out.push([t, t + STEP, k, 0, 0]); }
    // nobody for a moment: the camera waits where it is
    for (i = 0; i < out.length; i++) if (out[i][2] === -1 && out.length > 1 && (out[i][1] - out[i][0] < 1.2 || scan.scenes.every(function (c) { return Math.abs(c - out[i][0]) > 0.2; }))) {
      if (i) { out[i - 1][1] = out[i][1]; out.splice(i, 1); i--; } else { out[1][0] = out[0][0]; out.shift(); i--; }
    }
    for (i = 1; i < out.length; i++) if (out[i][2] === out[i - 1][2] && out[i][2] >= 0) { out[i - 1][1] = out[i][1]; out.splice(i, 1); i--; }
    out.forEach(function (x) { if (x[2] === -1) { x[3] = 0.5; x[4] = 0.5; } x[0] = +x[0].toFixed(3); x[1] = +x[1].toFixed(3); });
    out[out.length - 1][1] = scan.e;
    for (i = 1; i < out.length; i++) { var c = scan.scenes.filter(function (z) { return Math.abs(z - out[i][0]) < 0.25; })[0]; if (c != null && c > out[i - 1][0] + 0.05 && c < out[i][1] - 0.05) out[i][0] = out[i - 1][1] = c; }
    return out;
  };

  /* How much of the video's width and height is in the picture. */
  F.view = function (st, m) {
    var d = RS.dims(st.aspect, '720'), w = d[0], h = d[1];
    if (st.layout === 'fit' || st.layout === 'framed') { w = m.width; h = m.height; }
    var sc = Math.max(w / m.width, h / m.height) * (st.zoom || 1);
    return [Math.min(1, w / (m.width * sc)), Math.min(1, h / (m.height * sc))];
  };
  function smooth(a, sigma) {
    var r = Math.ceil(sigma * 3), w = [], out = []; for (var j = -r; j <= r; j++) w.push(Math.exp(-j * j / (2 * sigma * sigma)));
    for (var i = 0; i < a.length; i++) { var s = 0, c = 0; for (j = -r; j <= r; j++) { s += a[RS.clamp(i + j, 0, a.length - 1)] * w[j + r]; c += w[j + r]; } out.push(s / c); }
    return out;
  }
  function median(a) { return a.map(function (_, i) { var s = a.slice(Math.max(0, i - 2), i + 3).sort(function (x, y) { return x - y; }); return s[s.length >> 1]; }); }
  function calm(a, zone) {   // follows only when the face leaves the zone; the zone starts around the usual place, not the first one
    var first = a.slice(0, 12).sort(function (x, y) { return x - y; }), c = first[first.length >> 1];
    return a.map(function (x) { c = RS.clamp(c, x - zone, x + zone); return c; });
  }
  function thin(p, tol) {   // drop points a straight line already passes through
    if (p.length < 3) return p;
    var a = p[0], b = p[p.length - 1], far = 0, at = 0;
    for (var i = 1; i < p.length - 1; i++) { var f = (p[i][0] - a[0]) / (b[0] - a[0] || 1), d = Math.max(Math.abs(a[1] + (b[1] - a[1]) * f - p[i][1]), Math.abs(a[2] + (b[2] - a[2]) * f - p[i][2])); if (d > far) { far = d; at = i; } }
    if (far <= tol) return [a, b];
    return thin(p.slice(0, at + 1), tol).slice(0, -1).concat(thin(p.slice(at), tol));
  }
  F.path = function (scan, shots, st, m) {
    var view = F.view(st, m), out = [], hold = [0.5, 0.5];
    shots.forEach(function (q, n) {
      var tr = scan.tracks[q[2]], pts = [], s = q[0], e = q[1];
      if (!tr) { hold = [q[3], q[4]]; pts = [[s, q[3], q[4]], [e, q[3], q[4]]]; }
      else {
        var ts = [], xs = [], ys = [], keep = null;
        for (var t = s; t < e + STEP / 2; t += STEP) { var f = at(tr, Math.min(t, e)); if (f) keep = f; if (!keep) { for (var a = t; a < e && !keep; a += STEP) keep = at(tr, a); } if (!keep) break; ts.push(Math.min(t, e)); xs.push(keep[1]); ys.push(keep[2]); }
        if (!ts.length) { pts = [[s, hold[0], hold[1]], [e, hold[0], hold[1]]]; }
        else {
          xs = smooth(calm(median(xs), view[0] * 0.07), 4); ys = smooth(calm(median(ys), view[1] * 0.06), 4);
          // the eyes sit above the middle, as in a normal portrait
          pts = thin(ts.map(function (t, i) { return [t, RS.clamp(xs[i] + q[3], 0, 1), RS.clamp(ys[i] + view[1] * 0.08 + q[4], 0, 1)]; }), 0.0012);
        }
      }
      var last = out[out.length - 1], cut = n > 0 && (Math.abs(pts[0][1] - last[1]) > view[0] * 0.22 || Math.abs(pts[0][2] - last[2]) > view[1] * 0.22 || scan.scenes.some(function (c) { return Math.abs(c - s) < 0.25; }));
      if (n && !cut) { pts = pts.filter(function (p, i) { return p[0] > s + 0.5 || i === pts.length - 1; }); out = out.filter(function (p) { return p[0] <= s; }); }   // nearly the same spot: glide there
      pts.forEach(function (p, i) { out.push([+p[0].toFixed(3), +p[1].toFixed(4), +p[2].toFixed(4), !i && cut ? 1 : 0]); });
    });
    for (var tol = 0.002; out.length > 900 && tol < 0.05; tol *= 1.6) out = parts(out).reduce(function (a, p) { var j = p[0][3], x = thin(p, tol); x[0][3] = j; return a.concat(x); }, []);
    return out.slice(0, 1000);
  };
  function parts(c) { var o = []; c.forEach(function (p) { if (p[3] || !o.length) o.push([]); o[o.length - 1].push(p); }); return o; }

  /* ---------- what RS.render asks */
  RS.camAt = function (cam, t) {
    var a = 0, b = cam.length - 1;
    if (t <= cam[0][0]) return [cam[0][1], cam[0][2]];
    if (t >= cam[b][0]) return [cam[b][1], cam[b][2]];
    while (b - a > 1) { var c = (a + b) >> 1; if (cam[c][0] <= t) a = c; else b = c; }
    var p = cam[a], q = cam[b]; if (q[3]) return [p[1], p[2]];
    var f = (t - p[0]) / (q[0] - p[0] || 1);
    return [p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
  };
  /* Camera point -> the framing numbers RS.render uses, kept inside the video. */
  RS.camFrame = function (cam, sw, sh, w, h, zoom) {
    var sc = Math.max(w / sw, h / sh) * zoom, dw = sw * sc, dh = sh * sc;
    return [dw - w > 0.5 ? RS.clamp((cam[0] * dw - w / 2) / (dw - w), 0, 1) : 0.5, dh - h > 0.5 ? RS.clamp((cam[1] * dh - h / 2) / (dh - h), 0, 1) : 0.5];
  };

  /* ---------- for one clip: look (or remember), choose, point. Writes into the style; nothing is saved here. */
  var memo = {};
  F.remember = function (cid) {
    if (memo[cid]) return Promise.resolve(memo[cid]);
    return RS.vault.getJSON('follow-' + cid + '.json').then(function (x) { if (x && x.v === 1) memo[cid] = x; return memo[cid] || null; });
  };
  F.known = function (cid) { return memo[cid] || null; };
  F.run = function (m, C, st, A, onProgress, signal) {
    var s = Math.max(0, C.start - 1.5), e = Math.min(m.duration, C.end + 1.5);
    return F.scan(m, s, e, onProgress, signal).then(function (scan) {
      if (!scan.tracks.length) throw new Error('No face found in this clip. Frame it by hand: drag the picture.');
      memo[C.id] = scan; RS.vault.saveJSON('follow-' + C.id + '.json', scan);
      st.follow = true; st.fid = scan.id; st.shots = F.shots(scan, A); st.cam = F.path(scan, st.shots, st, m);
      if (st.layout === 'split' || st.layout === 'fit' && st.zoom <= 1.01) st.layout = 'fill';
      return scan;
    });
  };
  /* Shape, layout or zoom changed: the dead zone and the height of the eyes depend on them. */
  F.refresh = function (cid, st, m) {
    var scan = memo[cid], key = [st.aspect, st.layout, st.zoom, JSON.stringify(st.shots)].join('|');
    if (!st.follow || !scan || scan.id !== st.fid || !st.shots || !st.shots.length || scan.key === key) return;
    scan.key = key; st.cam = F.path(scan, st.shots, st, m);
  };
  F.cutsIn = function (st, s, e) { return (st.cam || []).filter(function (p) { return p[3] && p[0] > s && p[0] < e; }).length; };

  /* The landing page's little example, drawn: two people, a phone-shaped picture that goes to whoever talks. Tap one to choose. */
  F.demo = function (el) {
    var face = function (who, cls) { return '<button type="button" class="fd-p ' + cls + '" aria-label="' + who + '"><i class="fd-eye"></i><i class="fd-eye"></i><i class="fd-mouth"></i></button>'; };
    el.innerHTML = '<div class="fd" role="group" aria-label="Who is in the picture">' + face('The person on the left', 'l') + face('The person on the right', 'r') + '<div class="fd-crop" aria-hidden="true"></div></div>';
    var box = el.firstChild, p = box.querySelectorAll('.fd-p'), now = 0, wait = 0, still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function show(i) { now = i; box.classList.toggle('right', i === 1); p.forEach(function (b, k) { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', k === i); }); }
    p.forEach(function (b, k) { b.onclick = function () { wait = 3; show(k); }; });
    show(0);
    var t = setInterval(function () { if (!el.isConnected) { clearInterval(t); return; } if (still || document.hidden) return; if (wait > 0) wait--; else show(1 - now); }, 2600);
  };
})();
