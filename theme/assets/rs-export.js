/* rs-export.js: exports that are right on any computer (New Dawn, 2026-12-25). Replaces the MediaRecorder export, which
   recorded in real time: every stall and every late start made the file longer and dropped pictures.
   Here every frame gets its time from the reel, not from the clock: frame k is drawn and stamped at k / 30 s, the sound is
   mixed offline to exactly the same length, and a small MP4 writer puts them together. A slow computer takes longer; the
   file is the same.
     RS.exactExport()                 Promise<{video, audio} | null>: the encoder settings this browser supports
     RS.exportClip(m, plan, opts)     same call and reply as before (rs-engine.js); browsers without the encoders (Firefox)
                                      still use the recorder there (RS.recordClip)
     RS.mp4({W, H, fps, video, audio, avcC, asc})   the MP4 file as a Blob (H.264 + AAC, index in front) */
(function () {
  'use strict';
  var RS = window.RS, FPS = 30, RATE = 48000, LONG = 15 * 60;   // longer videos: listen to the reel's parts instead of decoding everything
  RS.recordClip = RS.exportClip;

  /* ---------- what this browser can do */
  var support = {};
  RS.exactExport = function (W, H) {
    W = W || 1080; H = H || 1920; var k = W + 'x' + H;
    if (!support[k]) support[k] = (function () {
      if (!window.VideoEncoder || !window.AudioEncoder || !window.VideoFrame || !window.AudioData || !window.OfflineAudioContext) return Promise.resolve(null);
      var audio = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: 160000 }, list = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];
      return AudioEncoder.isConfigSupported(audio).then(function (a) {
        if (!a.supported) return null;
        return (function next(i) {
          if (i >= list.length) return null;
          var c = { codec: list[i], width: W, height: H, bitrate: W * H > 1e6 ? 9e6 : 5e6, framerate: FPS, avc: { format: 'avc' } };
          return VideoEncoder.isConfigSupported(c).then(function (v) { return v.supported ? { video: c, audio: audio } : next(i + 1); }, function () { return next(i + 1); });
        })(0);
      }).catch(function () { return null; });
    })();
    return support[k];
  };
  RS.exactExport().then(function (s) { RS.exact = !!s; });
  var oldCan = RS.canExport; RS.canExport = function () { return !!RS.exact || oldCan(); };
  RS.exportExt = function () { return RS.exact || /mp4/.test(RS.recorderType() || '') ? 'mp4' : 'webm'; };

  function cancelled() { return Object.assign(new Error('Export cancelled.'), { cancelled: true }); }
  function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

  RS.exportClip = function (m, plan, opts) {
    opts = opts || {};
    var d = RS.dims(plan.st.aspect, opts.quality || plan.st.quality);
    return RS.exactExport(d[0], d[1]).then(function (cfg) {
      if (!cfg) return RS.recordClip(m, plan, opts);
      return exact(m, plan, opts, d[0], d[1], cfg).catch(function (e) {
        if (e.cancelled || !oldCan()) throw e;
        console.warn('frame-timed export failed, recording instead: ' + e.message);
        return RS.recordClip(m, plan, opts);
      });
    });
  };

  async function exact(m, plan, opts, W, H, cfg) {
    var st = plan.st, sig = opts.signal || {}, clean = [], fail = null;
    function check() { if (sig.aborted) throw cancelled(); if (fail) throw fail; }
    try {
      await RS.fontsReady();
      var pip = null;
      if (plan.pipSrc && plan.pipSrc.src) pip = await RS.videoEl(plan.pipSrc.src).then(function (v) { v.muted = true; clean.push(drop(v)); return v; }, function () { return null; });
      plan = Object.assign({}, plan, { pipSrc: pip });
      if (st.layers.some(function (L) { return L.behind; })) await RS.person.load().catch(function () {});
      check();
      var total = Math.max(1, Math.round(plan.outDur * FPS)), dur = total / FPS;
      var sound = mix(m, plan, dur, opts.music, sig, clean);   // runs beside the pictures
      sound.catch(function () {});

      /* pictures */
      var vid = [], avcC = null;
      var ve = new VideoEncoder({ error: function (e) { fail = e; }, output: function (c, meta) {
        if (meta && meta.decoderConfig && meta.decoderConfig.description) avcC = bytes(meta.decoderConfig.description);
        var b = new Uint8Array(c.byteLength); c.copyTo(b); vid.push({ d: b, t: c.timestamp, key: c.type === 'key' });
      } });
      clean.push(function () { if (ve.state !== 'closed') ve.close(); });
      ve.configure(cfg.video);
      var canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
      var g = canvas.getContext('2d', { alpha: false }), k = 0;
      var v = await RS.videoEl(m.url); clean.push(drop(v)); v.muted = true;
      function put(tSrc) {   // frame k of the reel, showing what's in the video element now
        RS.render(g, W, H, v, plan, tSrc, Math.min(k / FPS, plan.outDur - 0.001));
        var f = new VideoFrame(canvas, { timestamp: Math.round(k * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
        ve.encode(f, { keyFrame: k % (FPS * 2) === 0 }); f.close(); k++;
        if (opts.onProgress) opts.onProgress(k / total * 0.98, canvas);
      }
      var room = async function () { while (ve.encodeQueueSize > 4) { check(); await sleep(4); } };
      var base = 0, pace = { rate: 1, good: 0 };
      for (var i = 0; i < plan.segs.length; i++) {
        var s = plan.segs[i], len = (s[1] - s[0]) / st.speed, last = i === plan.segs.length - 1;
        var seg = { s: s, base: base, upto: last ? total : Math.min(total, Math.round((base + len) * FPS)) };
        await RS.seek(v, s[0]);
        if (!pip && 'requestVideoFrameCallback' in v) await playThrough(seg);
        await stepThrough(seg);   // whatever is left: hidden tab, a stall, picture in picture, or no frame callbacks
        base += len;
      }
      v.pause();
      await ve.flush(); check();

      function srcAt(q) { return Math.max(q.s[0], Math.min(q.s[1] - 0.001, q.s[0] + (k / FPS - q.base) * st.speed)); }
      async function stepThrough(q) {
        while (k < q.upto) {
          check(); var t = srcAt(q);
          await RS.seek(v, t);
          if (pip && pip.duration > 0) await RS.seek(pip, (k / FPS) % pip.duration);
          await room(); put(t);
        }
      }
      /* Quick way: let the video play and take each frame as it appears. It plays slower when this computer can't keep up
         and faster when it can. Its own time decides which reel frame a picture belongs to, never the clock. */
      function playThrough(q) {
        return new Promise(function (ok, no) {
          var over = false, seen = null, wait = 0, prevT = null;
          function end(e) { if (over) return; over = true; clearInterval(dog); v.pause(); e ? no(e) : ok(); }
          var lastBeat = performance.now(), dog = setInterval(function () { if (document.hidden || performance.now() - lastBeat > 1500) end(); }, 250);
          function speed(r) { pace.rate = RS.clamp(r, 0.25, 3); pace.good = 0; try { v.playbackRate = pace.rate; } catch (e) {} }
          function frame(now, meta) {
            if (over) return;
            lastBeat = performance.now();
            try {
              check();
              var t = meta.mediaTime, o = q.base + (t - q.s[0]) / st.speed;
              if (seen != null && meta.presentedFrames - seen > 1) { if (pace.rate > 0.25) speed(pace.rate * 0.75); }   // a picture went by unseen
              else if (++pace.good > 40 && ve.encodeQueueSize < 2) speed(pace.rate * 1.2);
              seen = meta.presentedFrames;
              if (t >= q.s[0] - 0.05) while (k < q.upto && k / FPS <= o + 0.5 / FPS && k / FPS >= q.base - 1) put(srcAt(q));
              if (k >= q.upto || t >= q.s[1] - 0.001 || v.ended) { while (k < q.upto && q.upto - k <= 3) put(srcAt(q)); return end(); }
              if (ve.encodeQueueSize > 6) { v.pause(); speed(pace.rate * 0.8); wait = 1; room().then(function () { wait = 0; lastBeat = performance.now(); if (over) return; v.requestVideoFrameCallback(frame); seen = null; return v.play(); }).catch(end); return; }
              v.requestVideoFrameCallback(frame);
            } catch (e) { end(e); }
          }
          v.onended = function () { if (!wait) end(); };
          speed(pace.rate); v.requestVideoFrameCallback(frame);
          v.play().catch(function () { end(); });   // not allowed to play: the step way still works
        });
      }

      /* sound */
      var pcm = await sound; check();
      var aud = [], asc = null, ae = new AudioEncoder({ error: function (e) { fail = e; }, output: function (c, meta) {
        if (meta && meta.decoderConfig && meta.decoderConfig.description) asc = bytes(meta.decoderConfig.description);
        var b = new Uint8Array(c.byteLength); c.copyTo(b); aud.push({ d: b });
      } });
      clean.push(function () { if (ae.state !== 'closed') ae.close(); });
      ae.configure(cfg.audio);
      var n = pcm.length, L = pcm.getChannelData(0), R = pcm.getChannelData(1);
      for (var a = 0; a < n; a += 4800) {
        var z = Math.min(4800, n - a), buf = new Float32Array(z * 2); buf.set(L.subarray(a, a + z), 0); buf.set(R.subarray(a, a + z), z);
        var ad = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: z, numberOfChannels: 2, timestamp: Math.round(a / RATE * 1e6), data: buf }); ae.encode(ad); ad.close();
      }
      await ae.flush(); check();
      if (!avcC || !vid.length) throw new Error('the encoder gave no pictures');
      var blob = RS.mp4({ W: W, H: H, fps: FPS, video: vid, audio: aud, avcC: avcC, asc: asc || new Uint8Array([0x11, 0x90]), samples: n });
      if (opts.onProgress) opts.onProgress(1, canvas);
      return { blob: blob, mime: 'video/mp4', ext: 'mp4', seconds: +dur.toFixed(1), width: W, height: H, exact: true };
    } finally { clean.forEach(function (f) { try { f(); } catch (e) {} }); }
  }
  function drop(v) { return function () { v.pause(); v.removeAttribute('src'); v.load(); }; }
  function bytes(b) { return b instanceof ArrayBuffer ? new Uint8Array(b.slice(0)) : new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }

  /* ---------- the sound, mixed offline: the kept parts end to end, fades, music that ducks under speech */
  var decoded = { m: null, p: null };
  function decode(blob) { return blob.arrayBuffer().then(function (b) { return new OfflineAudioContext(2, 1, RATE).decodeAudioData(b); }); }
  async function mix(m, plan, dur, music, sig, clean) {
    var st = plan.st, n = Math.round(dur * RATE), oc = new OfflineAudioContext(2, n, RATE), main = oc.createGain(), parts = null;
    main.connect(oc.destination);
    if (st.vol > 0) {
      if (st.speed === 1 && m.duration <= LONG && m.blob.size < 6e8) {
        if (decoded.m !== m) decoded = { m: m, p: decode(m.blob) };
        parts = await decoded.p.then(function (ab) { return plan.segs.map(function (s) { return { ab: ab, from: s[0], len: s[1] - s[0] }; }); }, function (e) { decoded = { m: null, p: null }; console.warn('sound: decoding failed, listening instead', e.message); return null; });
      }
      if (!parts) parts = await listen(m, plan, sig, clean);
    }
    if (sig.aborted) throw cancelled();
    var at = 0;
    (parts || []).forEach(function (p, i) {
      var src = oc.createBufferSource(), e = oc.createGain(), len = Math.min(p.len, dur - at); src.buffer = p.ab; src.connect(e); e.connect(main);
      if (len > 0.02) {   // 4 ms ramps: no click at a cut
        e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(1, at + 0.004); e.gain.setValueAtTime(1, at + len - 0.004); e.gain.linearRampToValueAtTime(0, at + len);
        src.start(at, Math.max(0, p.from), len);
      }
      at += p.len;
    });
    main.gain.setValueAtTime(st.fadeIn ? 0 : st.vol, 0);
    if (st.fadeIn) main.gain.linearRampToValueAtTime(st.vol, Math.min(0.3, dur / 2));
    if (st.fadeOut) { main.gain.setValueAtTime(st.vol, Math.max(0.3, dur - 0.4)); main.gain.linearRampToValueAtTime(0, dur); }
    if (music) {
      var mb = await decode(music).catch(function () { throw new Error('This music file can\'t be read. Try an MP3 or M4A.'); });
      var ms = oc.createBufferSource(), mg = oc.createGain(); ms.buffer = mb; ms.loop = true; ms.connect(mg); mg.connect(oc.destination); ms.start(0);
      var before = null;
      for (var o = 0; o < dur; o += 0.05) {
        var want = st.musicVol * (st.duck && RS.speakingAt(plan.analysis, RS.outToSrc(plan, o)) ? 0.35 : 1);
        if (o === 0) mg.gain.setValueAtTime(want, 0); else if (want !== before) mg.gain.setTargetAtTime(want, o, 0.12);
        before = want;
      }
      if (st.fadeOut) mg.gain.setTargetAtTime(0, Math.max(0, dur - 0.6), 0.16);
    }
    return oc.startRendering();
  }

  /* Long videos and changed speed: play just the reel's parts on a second, silent-to-you player and keep the samples. Where a
     part starts in them is read from the player's own time, so a late start doesn't shift the sound. */
  var WORKLET = 'registerProcessor("rs-keep",class extends AudioWorkletProcessor{process(i){var a=i[0];if(a.length)this.port.postMessage([currentFrame,a[0].slice(),(a[1]||a[0]).slice()]);else this.port.postMessage([currentFrame,null]);return true}})';
  async function listen(m, plan, sig, clean) {
    var ac = new AudioContext({ sampleRate: RATE }); clean.push(function () { ac.close(); });
    var url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    await Promise.race([ac.resume(), sleep(4000)]);
    if (ac.state !== 'running') throw new Error('The browser is keeping the sound off. Click on the page and export again.');
    var v = await RS.videoEl(m.url); clean.push(drop(v));
    var node = new AudioWorkletNode(ac, 'rs-keep', { numberOfInputs: 1, numberOfOutputs: 1 }), src = ac.createMediaElementSource(v), got = [];
    node.port.onmessage = function (e) { got.push(e.data); };
    src.connect(node); node.connect(ac.destination);   // the node puts out silence; connected so that it runs
    v.muted = false; v.volume = 1; v.playbackRate = plan.st.speed; if ('preservesPitch' in v) v.preservesPitch = true;
    var out = [];
    for (var i = 0; i < plan.segs.length; i++) {
      var s = plan.segs[i], len = (s[1] - s[0]) / plan.st.speed, marks = [];
      await RS.seek(v, Math.max(0, s[0] - 0.15)); got = [];
      await v.play();
      var stuck = performance.now(), lastT = -1;
      while (v.currentTime < s[1] + 0.12 && !v.ended) {
        if (sig.aborted) throw cancelled();
        if (v.currentTime !== lastT) { lastT = v.currentTime; stuck = performance.now(); if (v.currentTime > s[0] - 0.05) marks.push(ac.currentTime - (v.currentTime - s[0]) / plan.st.speed); }
        else if (performance.now() - stuck > 8000) throw new Error('The sound stopped playing.');
        await sleep(20);
      }
      v.pause(); await sleep(60);
      marks.sort(function (a, b) { return a - b; });
      var zero = Math.round((marks.length ? marks[marks.length >> 1] : ac.currentTime) * RATE), size = Math.ceil(len * RATE), ab = new AudioBuffer({ length: size, sampleRate: RATE, numberOfChannels: 2 }), c0 = ab.getChannelData(0), c1 = ab.getChannelData(1);
      got.forEach(function (q) { if (!q[1]) return; for (var j = 0, at = q[0] - zero; j < q[1].length; j++) if (at + j >= 0 && at + j < size) { c0[at + j] = q[1][j]; c1[at + j] = q[2][j]; } });
      out.push({ ab: ab, from: 0, len: len });
    }
    return out;
  }

  /* ---------- the MP4 file: H.264 + AAC, index in front, half a second of each in turn */
  function cat(list) { var n = 0, o = 0; list.forEach(function (x) { n += x.length; }); var r = new Uint8Array(n); list.forEach(function (x) { r.set(x, o); o += x.length; }); return r; }
  function u8() { return new Uint8Array(arguments); }
  function u16() { var a = arguments, r = new Uint8Array(a.length * 2), d = new DataView(r.buffer); for (var i = 0; i < a.length; i++) d.setUint16(i * 2, a[i] & 65535); return r; }
  function u32s(a) { var r = new Uint8Array(a.length * 4), d = new DataView(r.buffer); for (var i = 0; i < a.length; i++) d.setUint32(i * 4, a[i] >>> 0); return r; }
  function u32() { return u32s(Array.prototype.slice.call(arguments)); }
  function str(s) { return new Uint8Array(Array.from(s).map(function (c) { return c.charCodeAt(0); })); }
  function box(type) { var body = cat(Array.prototype.slice.call(arguments, 1)); return cat([u32(body.length + 8), str(type), body]); }
  function full(type, ver, flags) { return box.apply(null, [type, u32((ver << 24) | flags)].concat(Array.prototype.slice.call(arguments, 3))); }
  function runs(list) { var out = []; list.forEach(function (x) { var l = out[out.length - 1]; if (l && l[1] === x) l[0]++; else out.push([1, x]); }); return out; }
  RS.mp4 = function (o) {
    var VT = 90000, step = VT / o.fps, MATRIX = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000), vN = o.video.length, aN = o.audio.length;
    var vDur = vN * step, aDur = aN * 1024, ms = Math.round(vN / o.fps * 1000);
    // chunks: half a second of pictures, then the sound for it
    var data = [], V = { size: [], off: [], per: [] }, A = { size: [], off: [], per: [] }, pos = 0, vi = 0, ai = 0;
    function put(tr, list, from, to) { if (to <= from) return; tr.off.push(pos); tr.per.push(to - from); for (var i = from; i < to; i++) { tr.size.push(list[i].d.length); data.push(list[i].d); pos += list[i].d.length; } }
    while (vi < vN || ai < aN) {
      var vTo = Math.min(vN, vi + Math.round(o.fps / 2)), aTo = vTo >= vN ? aN : Math.min(aN, Math.ceil(vTo / o.fps * RATE / 1024));
      put(V, o.video, vi, vTo); put(A, o.audio, ai, aTo); vi = vTo; ai = Math.max(ai, aTo);
    }
    // some encoders store pictures out of order: then each one says how far its show time is from its place in the file
    var shift = o.video.map(function (x, i) { return Math.round(x.t * VT / 1e6) - i * step; }), mixed = shift.some(function (x) { return Math.abs(x) > 2; });
    function stsc(tr) { var out = [], prev = 0; tr.per.forEach(function (n, i) { if (n !== prev) { out.push(i + 1, n, 1); prev = n; } }); return full('stsc', 0, 0, u32(out.length / 3), u32s(out)); }
    function table(tr, n, stsd, stts, extra, base) {
      return box.apply(null, ['stbl', stsd, stts].concat(extra, [stsc(tr), full('stsz', 0, 0, u32(0, n), u32s(tr.size)), full('stco', 0, 0, u32(tr.off.length), u32s(tr.off.map(function (x) { return x + base; })))]));
    }
    var dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
    var avc1 = box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(o.W, o.H), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 65535), box('avcC', o.avcC), box('colr', str('nclx'), u16(1, 1, 1), u8(0)));
    function desc(tag, body) { return cat([u8(tag, 0x80, 0x80, 0x80, body.length), body]); }
    var esds = full('esds', 0, 0, desc(3, cat([u16(2), u8(0), desc(4, cat([u8(0x40, 0x15, 0, 0, 0), u32(192000, 160000), desc(5, o.asc)])), desc(6, u8(2))])));
    var mp4a = box('mp4a', new Uint8Array(6), u16(1), new Uint8Array(8), u16(2, 16, 0, 0), u32(RATE * 65536), esds);
    function trak(id, w, h, vol, scale, dur, name, kind, head, stbl) {
      return box('trak', full('tkhd', 0, 3, u32(0, 0, id, 0, ms, 0, 0), u16(0, id === 2 ? 1 : 0, vol, 0), MATRIX, u32(w * 65536, h * 65536)),
        box('edts', full('elst', 0, 0, u32(1, ms, 0, 65536))),
        box('mdia', full('mdhd', 0, 0, u32(0, 0, scale, dur), u16(0x55C4, 0)), full('hdlr', 0, 0, u32(0), str(kind), new Uint8Array(12), str(name + '\0')), box('minf', head, dinf, stbl)));
    }
    function moov(base) {
      var keys = []; o.video.forEach(function (x, i) { if (x.key) keys.push(i + 1); });
      var extra = [full('stss', 0, 0, u32(keys.length), u32s(keys))];
      if (mixed) { var rr = runs(shift); extra.push(full('ctts', 1, 0, u32(rr.length), u32s([].concat.apply([], rr)))); }
      var list = [full('mvhd', 0, 0, u32(0, 0, 1000, ms, 65536), u16(256, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(3)),
        trak(1, o.W, o.H, 0, VT, vDur, 'Reelstuber video', 'vide', full('vmhd', 0, 1, new Uint8Array(8)), table(V, vN, full('stsd', 0, 0, u32(1), avc1), full('stts', 0, 0, u32(1, vN, step)), extra, base))];
      if (aN) list.push(trak(2, 0, 0, 256, RATE, aDur, 'Reelstuber sound', 'soun', full('smhd', 0, 0, new Uint8Array(4)), table(A, aN, full('stsd', 0, 0, u32(1), mp4a), full('stts', 0, 0, u32(1, aN, 1024)), [], base)));
      return box.apply(null, ['moov'].concat(list));
    }
    var ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41')), base = ftyp.length + moov(0).length + 8;
    return new Blob([ftyp, moov(base), u32(pos + 8), str('mdat')].concat(data), { type: 'video/mp4' });
  };
})();
