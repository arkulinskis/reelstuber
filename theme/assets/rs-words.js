/* rs-words.js: editing a reel by its words, and what happens after the export (New Dawn, 2026-12-25). No server, no
   uploads: everything here is plain arithmetic on the transcript [[start, end, word], ...] in source seconds.
     RS.isCut / cutsFor / setCuts    style.cuts = [[s, e], ...]: parts taken out of the reel (RS.plan removes them)
     RS.findFillers(words, s, e)     ums and words said twice -> word indexes to suggest
     RS.snapWords(words, data, rate, t0)   word times that hug the voice (the model lets a word swallow the pause before it)
     RS.strays(words, a, s, e)       sounds no caption word covers: the ums the model left out -> [[s, e, '', 1], ...]
     RS.finishSentence(...)          a clip that starts and ends on whole sentences
     RS.shiftWords(...)              move caption words earlier or later
     RS.SAFE / safeIssues(style)     what the apps' own buttons would cover, per app
     RS.ics(events) / RS.receipt()   the posting plan as a calendar file, the privacy receipt as a picture */
(function () {
  'use strict';
  var RS = window.RS;

  /* ---------- cut by words */
  RS.isCut = function (cuts, w) {
    var m = (w[0] + w[1]) / 2;
    return (cuts || []).some(function (c) { return m >= c[0] && m < c[1]; });
  };
  /* The words of [s, e] that stay in the reel. */
  RS.keptWords = function (words, cuts) {
    return cuts && cuts.length ? (words || []).filter(function (w) { return !RS.isCut(cuts, w); }) : (words || []);
  };
  /* Word indexes to cut -> time ranges. A short pause after a cut word goes with it, so no hole is left behind. */
  RS.cutsFor = function (words, idx, s, e) {
    var out = [];
    idx.slice().sort(function (a, b) { return a - b; }).forEach(function (i) {
      var w = words[i], prev = words[i - 1], next = words[i + 1];
      var a = prev && w[0] - prev[1] < 0.06 ? (prev[1] + w[0]) / 2 : w[0] - 0.03;
      var b = next && next[0] - w[1] < 0.6 ? Math.max(w[1], next[0] - 0.04) : w[1] + 0.08;
      a = Math.max(s, a); b = Math.min(e, b);
      if (b - a < 0.04) return;
      var last = out[out.length - 1];
      if (last && a - last[1] < 0.12) last[1] = Math.max(last[1], b); else out.push([a, b]);
    });
    return out.map(function (c) { return [+c[0].toFixed(3), +c[1].toFixed(3)]; }).slice(0, 200);
  };
  /* [[s, e], ...] without the cut parts. Slivers under a tenth of a second go too. Never returns nothing. */
  RS.minusCuts = function (segs, cuts) {
    if (!cuts || !cuts.length) return segs;
    var out = segs.map(function (x) { return x.slice(); });
    cuts.forEach(function (c) {
      var next = [];
      out.forEach(function (g) {
        if (c[1] <= g[0] || c[0] >= g[1]) { next.push(g); return; }
        if (c[0] > g[0]) next.push([g[0], c[0]]);
        if (c[1] < g[1]) next.push([c[1], g[1]]);
      });
      out = next;
    });
    out = out.filter(function (g) { return g[1] - g[0] >= 0.1; });
    return out.length ? out : segs;
  };
  var UM = /^(u+m+|u+h+|e+r+m*|h+m+|m{2,}|a+h+m+)$/, TWICE_OK = /^(no|yes|yeah|very|really|so|hey|okay|ok|bye|ha|haha|go|wow|more|now|please|wait|never)$/;
  /* Ums, and a word or a short run of words said twice in a row (the first take goes). -> word indexes */
  RS.findFillers = function (words, s, e) {
    var ids = [], hit = {};
    words.forEach(function (w, i) { if (w[1] > s && w[0] < e) ids.push(i); });
    var n = ids.map(function (i) { return RS.normWord(words[i][2]); });
    n.forEach(function (w, k) { if (UM.test(w)) hit[ids[k]] = 1; });
    for (var len = 3; len >= 1; len--) {
      for (var k = 0; k + len * 2 <= n.length; k++) {
        var same = true;
        for (var j = 0; j < len && same; j++) same = !!n[k + j] && n[k + j] === n[k + len + j] && !/[.!?]$/.test(words[ids[k + j]][2]);
        if (!same || (len === 1 && TWICE_OK.test(n[k])) || words[ids[k + len]][0] - words[ids[k + len - 1]][1] > 1.2) continue;
        for (j = 0; j < len; j++) hit[ids[k + j]] = 1;
      }
    }
    return Object.keys(hit).map(Number).sort(function (a, b) { return a - b; });
  };

  /* ---------- the voice itself: where is there sound? */
  function runs(on, n, join) {  // [from, to) index runs where on(i); holes up to `join` long are bridged
    var out = [];
    for (var i = 0; i < n; i++) {
      if (!on(i)) continue;
      var last = out[out.length - 1];
      if (last && i - last[1] <= join) last[1] = i + 1; else out.push([i, i + 1]);
    }
    return out;
  }
  RS.snapWords = function (words, data, rate, t0) {
    var H = 0.01, hop = Math.round(rate * H), n = Math.floor(data.length / hop), env = new Float32Array(n), i, j;
    if (n < 50) return words;
    for (i = 0; i < n; i++) { var q = 0, o = i * hop; for (j = 0; j < hop; j++) q += data[o + j] * data[o + j]; env[i] = 10 * Math.log10(q / hop + 1e-9); }
    var so = Array.from(env).sort(function (a, b) { return a - b; }), floor = so[Math.floor(n * 0.1)], loud = so[Math.floor(n * 0.95)];
    if (loud - floor < 15) return words;  // music or noise all the way through: nothing to hold on to
    var thr = Math.max(floor + (loud - floor) * 0.3, loud - 35);
    return words.map(function (w) {
      var a = Math.max(0, Math.round((w[0] - t0) / H)), b = Math.min(n, Math.round((w[1] - t0) / H));
      var ps = runs(function (k) { return env[a + k] > thr; }, b - a, 11).filter(function (p) { return p[1] - p[0] >= 3; });
      if (!ps.length) return w;
      var pick = [ps[0][0], ps[ps.length - 1][1]], len = String(w[2]).replace(/[^\p{L}\p{N}]/gu, '').length;
      if (ps.length > 1 && (b - a) * H > 0.25 + 0.07 * len) {  // far too long for its letters: two sounds under one word
        if (/[.!?,;:…]$/.test(w[2])) pick = ps[0];
        else if (b - a - ps[ps.length - 1][1] <= 3) pick = ps[ps.length - 1];
        else pick = ps.reduce(function (x, y) { return y[1] - y[0] > x[1] - x[0] ? y : x; });
      }
      var s = a + pick[0], e = a + pick[1];
      if (e - s < 12) { if (b - e <= 3) s = Math.max(a, e - 12); else e = Math.min(b, s + 12); }
      return [+(t0 + s * H).toFixed(3), +(t0 + e * H).toFixed(3)].concat(w.slice(2));
    });
  };
  RS.strays = function (words, a, s, e) {
    if (!a || !a.env || !words || !words.length || a.loud - a.floor < 15) return [];
    var H = a.hop, i0 = Math.floor(s / H), n = Math.min(a.env.length, Math.ceil(e / H)) - i0, thr = Math.max(a.thr, a.loud - 28);
    if (n < 1) return [];
    var said = new Uint8Array(n);
    words.forEach(function (w) { for (var i = Math.max(0, Math.floor((w[0] - 0.06) / H) - i0); i < Math.min(n, Math.ceil((w[1] + 0.06) / H) - i0); i++) said[i] = 1; });
    return runs(function (i) { return !said[i] && a.env[i0 + i] > thr; }, n, 1).filter(function (r) { var d = (r[1] - r[0]) * H; return d > 0.17 && d < 3; })
      .map(function (r) { return [+((i0 + r[0]) * H).toFixed(3), +((i0 + r[1]) * H).toFixed(3), '', 1]; });
  };

  /* ---------- whole sentences */
  function ends(words, k) { return k < 0 || k >= words.length - 1 || /[.!?…]["”’)]*$/.test(words[k][2]) || words[k + 1][0] - words[k][1] > 0.9; }
  function inside(words, s, e) {
    var i = -1, j = -1;
    words.forEach(function (w, k) { var m = (w[0] + w[1]) / 2; if (m >= s && m <= e) { if (i < 0) i = k; j = k; } });
    return i < 0 ? null : [i, j];
  }
  RS.endsMidSentence = function (words, s, e) { var r = inside(words || [], s, e); return !!r && !ends(words, r[1]); };
  /* A start and end on sentence edges. The end is the point of the clip, so it may grow up to `max` seconds; if the
     sentence is longer than that, the clip stops at the last finished sentence instead. null = nothing to improve. */
  RS.finishSentence = function (words, s, e, D, max) {
    words = words || [];
    var r = inside(words, s, e); if (!r) return null;
    var i = r[0], j = r[1], len = e - s; max = max || Math.max(len * 1.4, len + 8);
    var a = i, b = j;
    while (a > 0 && !ends(words, a - 1)) a--;
    if (words[i][0] - words[a][0] > 5) { a = i; while (a < j && !ends(words, a - 1)) a++; if (words[a][0] - s > len * 0.25) a = i; }
    while (b < words.length - 1 && !ends(words, b)) b++;
    if (words[b][1] - words[a][0] > max) { b = j; while (b > a && !ends(words, b)) b--; if (words[b][1] - words[a][0] < len * 0.5) b = j; }
    var ns = a === i && ends(words, i - 1) ? s : words[a][0] - 0.15, ne = b === j && ends(words, j) ? Math.max(e, words[j][1] + 0.1) : words[b][1] + 0.35;
    if (a > 0) ns = Math.max(ns, Math.min(words[a][0], words[a - 1][1] + 0.02));
    if (b < words.length - 1) ne = Math.min(ne, Math.max(words[b][1], words[b + 1][0] - 0.05));
    ns = +Math.max(0, ns).toFixed(2); ne = +Math.min(D || 1e9, ne).toFixed(2);
    if (ne - ns < 1 || ne - ns > 600 || (Math.abs(ns - s) < 0.05 && Math.abs(ne - e) < 0.05)) return null;
    return { start: ns, end: ne };
  };

  /* ---------- caption timing: move the words of [s, e) by d seconds, never past their neighbours */
  RS.shiftWords = function (words, s, e, d) {
    var on = words.map(function (w) { return w[0] >= s - 0.001 && w[0] < e - 0.001; }), i = on.indexOf(true), j = on.lastIndexOf(true);
    if (i < 0) return { words: words, d: 0 };
    if (d < 0) d = Math.max(d, (i ? words[i - 1][0] + 0.05 : 0) - words[i][0]);
    else if (words[j + 1]) d = Math.min(d, words[j + 1][0] - 0.05 - words[j][0]);
    if (Math.abs(d) < 0.01 || (d > 0) !== (d >= 0.01)) return { words: words, d: 0 };
    return { d: d, words: words.map(function (w, k) { return on[k] ? [+Math.max(0, w[0] + d).toFixed(3), +Math.max(0.05, w[1] + d).toFixed(3), w[2]] : w; }) };
  };

  /* ---------- safe zones: what each app's own buttons and texts cover, in pixels of a 1080 x 1920 reel. The apps don't
     publish fixed numbers for normal posts; these come from a guide with one table per app, checked on the date below. */
  RS.SAFE = {
    checked: '26 December 2026',
    apps: [
      { k: 'all', name: 'All three', top: 210, bottom: 320, left: 60, right: 120 },
      { k: 'tiktok', name: 'TikTok', top: 108, bottom: 320, left: 60, right: 120 },
      { k: 'reels', name: 'Reels', top: 210, bottom: 310, left: 0, right: 84 },
      { k: 'shorts', name: 'Shorts', top: 120, bottom: 300, left: 0, right: 96 }],
    sources: [['Adaptly: safe zones per app', 'https://adaptlypost.com/blog/social-media-safe-zones-2026-complete-guide'], ['Reap: why there is no fixed box', 'https://reap.video/blog/short-form-video-safe-zones']],
    app: function () { var k = UI.store.get('rs-safe-app', 'all'); return RS.SAFE.apps.filter(function (a) { return a.k === k; })[0] || RS.SAFE.apps[0]; },
    zone: function () { var a = RS.SAFE.app(); return { top: a.top / 1920, bottom: 1 - a.bottom / 1920, left: a.left / 1080, right: 1 - a.right / 1080, name: a.name }; }
  };
  RS.safeIssues = function (st) {
    var out = [], Z = RS.SAFE.zone();
    if (st.aspect !== '9:16') return out;
    if (st.captions && (st.capPos > Z.bottom - 0.035 || st.capPos < Z.top + 0.03)) out.push({ k: 'cap', txt: 'The captions' });
    if (st.handle && (st.handlePos === 'bl' || st.handlePos === 'br')) out.push({ k: 'handle', txt: 'Your handle' });
    var L = (st.layers || []).filter(function (l) { return l.y > Z.bottom || l.y < Z.top || l.x > Z.right || l.x < Z.left; });
    if (L.length) out.push({ k: 'layers', txt: L.length === 1 ? 'A sticker or text' : L.length + ' stickers or texts' });
    return out;
  };
  RS.makeSafe = function (st) {
    var Z = RS.SAFE.zone();
    st.capPos = +RS.clamp(st.capPos, Z.top + 0.06, Math.min(0.74, Z.bottom - 0.06)).toFixed(3);
    if (st.handlePos === 'bl') st.handlePos = 'tl'; if (st.handlePos === 'br') st.handlePos = 'tr';
    (st.layers || []).forEach(function (l) { l.y = RS.clamp(l.y, Z.top + 0.04, Z.bottom - 0.05); l.x = RS.clamp(l.x, Z.left + 0.04, Z.right - 0.09); });
    return st;
  };

  /* ---------- the landing page's try-it line: the real thing (cutsFor, findFillers) on one sentence of the sample */
  RS.wordDemo = function (el) {
    var W = [], t = 0, cuts = [], cut = {};
    [['Um,', .5], ['pickle', .4], ['flavored', .5], ['popcorn.', .9], ['I', .2], ['was,', .5], ['I', .2], ['was', .3], ['ready', .4], ['to', .2], ['hate', .4], ['it.', .8], ['But', .3], ['this', .3], ['is', .3], ['incredible!', .9]].forEach(function (x) { W.push([t, t + x[1] * .85, x[0]]); t += x[1]; });
    function draw() {
      cuts = RS.cutsFor(W, Object.keys(cut).map(Number), 0, t);
      var left = RS.minusCuts([[0, t]], cuts).reduce(function (a, s) { return a + s[1] - s[0]; }, 0), n = Object.keys(cut).length;
      el.innerHTML = '<p class="wd-line">' + W.map(function (w, i) { return '<button type="button" class="ct-w' + (cut[i] ? ' cut' : '') + '" data-i="' + i + '" aria-pressed="' + !!cut[i] + '">' + w[2] + '</button>'; }).join(' ') + '</p>' +
        '<div class="wd-bar" aria-hidden="true">' + W.map(function (w, i) { return '<i class="' + (cut[i] ? 'cut' : '') + '" style="flex-grow:' + (cut[i] ? 0.0001 : w[1] - w[0]) + '"></i>'; }).join('') + '</div>' +
        '<div class="wd-foot"><b aria-live="polite">' + left.toFixed(1) + ' seconds</b><button type="button" class="ui-btn sm ' + (n ? '' : 'lime') + '" data-um>' + (n ? 'Bring everything back' : 'Cut the um and the repeat') + '</button></div>';
    }
    el.onclick = function (e) {
      var b = e.target.closest('[data-i]'), u = e.target.closest('[data-um]'), i = b && b.getAttribute('data-i');
      if (b) { if (cut[i]) delete cut[i]; else if (Object.keys(cut).length < W.length - 1) cut[i] = 1; draw(); el.querySelector('[data-i="' + i + '"]').focus({ preventScroll: true }); }
      else if (u) { if (Object.keys(cut).length) cut = {}; else RS.findFillers(W, 0, t).forEach(function (k) { cut[k] = 1; }); draw(); el.querySelector('[data-um]').focus({ preventScroll: true }); }
    };
    draw();
  };

  /* ---------- the posting plan as a calendar file. A post goes out at one moment, so times are
     written in UTC: every calendar shows them in its own zone, and none has to guess (some read a time without a zone as UTC). */
  function icsText(t) { return String(t || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }
  function fold(line) {  // lines are at most 75 bytes; never split inside a character
    var enc = new TextEncoder(), out = [], cur = '', n = 0;
    Array.from(line).forEach(function (ch) { var b = enc.encode(ch).length; if (n + b > 73) { out.push(cur); cur = ' '; n = 1; } cur += ch; n += b; });
    out.push(cur); return out.join('\r\n');
  }
  function stamp(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); }  // 20261230T230000Z
  RS.ics = function (events) {
    var now = stamp(new Date()), L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Reelstuber//Posting plan//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    events.forEach(function (x) {
      if (isNaN(new Date(x.at))) return;
      var a = new Date(x.at), b = new Date(a.getTime() + 15 * 60000);
      L.push('BEGIN:VEVENT', 'UID:' + String(x.id).replace(/[^\w-]/g, '-') + '@reelstuber', 'DTSTAMP:' + now, 'DTSTART:' + stamp(a), 'DTEND:' + stamp(b),
        'SUMMARY:' + icsText('Post: ' + x.title), 'DESCRIPTION:' + icsText(x.text), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText('Post: ' + x.title), 'TRIGGER:PT0S', 'END:VALARM', 'END:VEVENT');
    });
    return L.concat('END:VCALENDAR').map(fold).join('\r\n') + '\r\n';
  };
  RS.downloadIcs = function (json) { RS.download(new Blob([RS.ics(JSON.parse(json))], { type: 'text/calendar' }), 'reelstuber-posting-plan.ics'); };

  /* ---------- the privacy receipt: a picture people can share (1080 x 1350) */
  RS.receipt = function (o) {
    return RS.fontsReady().then(function () {
      var c = document.createElement('canvas'), g = c.getContext('2d'), W = c.width = 1080; c.height = 1350;
      g.fillStyle = '#7B5CFF'; g.fillRect(0, 0, W, 1350);
      g.save(); g.translate(540, 675); g.rotate(-0.025); g.translate(-540, -675);
      function paper(x, y, col) {
        g.fillStyle = col; g.beginPath(); g.moveTo(170 + x, 130 + y); g.lineTo(910 + x, 130 + y); g.lineTo(910 + x, 1200 + y);
        for (var i = 0; i <= 20; i++) g.lineTo(910 + x - i * 37, 1200 + y + (i % 2 ? 26 : 0)); g.closePath(); g.fill();
      }
      paper(16, 16, '#1A1033'); paper(0, 0, '#FFF7EC');
      g.fillStyle = '#1A1033'; g.textAlign = 'center'; g.font = '800 64px "Bricolage Grotesque", sans-serif'; g.fillText('Privacy receipt', 540, 235);
      g.font = '500 30px "DM Sans", sans-serif'; g.fillText('Reelstuber, on my own device', 540, 285);
      var y = 380;
      o.rows.forEach(function (r) {
        g.setLineDash([3, 9]); g.lineWidth = 3; g.strokeStyle = '#1A1033'; g.beginPath(); g.moveTo(220, y - 52); g.lineTo(860, y - 52); g.stroke(); g.setLineDash([]);
        g.textAlign = 'left'; g.font = '500 34px "DM Sans", sans-serif'; g.fillText(r[0], 220, y);
        g.textAlign = 'right'; g.font = '700 38px "DM Sans", sans-serif'; g.fillText(r[1], 860, y); y += 98;
      });
      g.fillStyle = '#C6F432'; g.strokeStyle = '#1A1033'; g.lineWidth = 6; RS.rr(g, 220, 985, 640, 130, 28); g.fill(); g.stroke();
      g.fillStyle = '#1A1033'; g.textAlign = 'center'; g.font = '800 44px "Bricolage Grotesque", sans-serif'; g.fillText(o.sent ? RSNET.kb(o.sent) + ' of media sent' : '0 bytes of video uploaded', 540, 1068);
      g.restore();
      g.textAlign = 'center'; g.fillStyle = '#FFFFFF'; g.font = '700 32px "DM Sans", sans-serif'; g.fillText('reelstuber.arvifun.com', 540, 1310);
      return c;
    });
  };
})();
