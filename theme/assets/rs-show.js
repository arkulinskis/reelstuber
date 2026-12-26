/* rs-show.js: rules on the words of an episode (round 2, 2026-12-26). Plain arithmetic, no server, no AI service.
     RS.names      the names list of a show ("sounds like" -> "write it like this"); without a show, the list kept in this browser
     RS.applyNames(words, list)   -> {words, n, changes: [{t, from, to}]}; whole words only, word times kept
     RS.withWords(transcript, words, source)   new words into a transcript, with its translations brought up to date
     RS.hooks(words, clip, analysis, cuts)     up to three opening lines from later in the clip, each with the reason
     RS.taste      what someone keeps and skips, in this browser: words(), rank(), extra(), reset()
     RS.tr         captions in another language: lines, pasting, the browser's own translator, cues for RS.plan
     RS.kitFor(P, analysis)       the episode kit: reels, quote, titles, show notes, all taken from the transcript
     RS.verbatim(text, words)     is this said word for word?
     RS.zip([{name, blob}])       a .zip without compression (videos don't get smaller) */
(function () {
  'use strict';
  var RS = window.RS;
  var NOSPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
  var EDGE_L = /^[^\p{L}\p{N}\p{M}]+/u, EDGE_R = /[^\p{L}\p{N}\p{M}]+$/u;

  /* ---------- fix names once */
  function norm(w) { return String(w == null ? '' : w).normalize('NFC').toLowerCase().replace(/[’ʼ]/g, '\'').replace(EDGE_L, '').replace(EDGE_R, ''); }
  RS.normWord = norm;
  function parts(t) { return String(t || '').trim().split(/\s+/).map(norm).filter(Boolean); }
  function shown(w) { return String(w).normalize('NFC').replace(EDGE_L, '').replace(EDGE_R, ''); }
  /* One wrong spelling -> {words, n, changes}. A 's at the end stays; commas and quotes around the words stay. */
  function fixOne(words, find, repl) {
    var f = parts(find), r = String(repl || '').trim().split(/\s+/).filter(Boolean), rn = r.map(norm), out = [], changes = [];
    if (!f.length || !r.length) return { words: words.slice(), n: 0, changes: [] };
    if (NOSPACE.test(find)) return fixInside(words, String(find).trim().normalize('NFC'), r.join(' '));
    function hit(i, list) {   // -> '' or 's when it matches, null when not
      if (i + list.length > words.length) return null;
      for (var k = 0; k < list.length; k++) {
        var w = norm(words[i + k][2]);
        if (w === list[k]) { if (k === list.length - 1) return ''; continue; }
        if (k === list.length - 1 && (w === list[k] + '\'s' || w === list[k] + '\'')) return String(words[i + k][2]).match(/['’ʼ]s?(?=[^\p{L}\p{N}]*$)/iu)[0];
        return null;
      }
      return null;
    }
    for (var i = 0; i < words.length; i++) {
      if (r.length > f.length && hit(i, rn) != null) { for (var k = 0; k < r.length; k++) out.push(words[i + k]); i += r.length - 1; continue; }   // already right
      var own = hit(i, f);
      if (own == null) { out.push(words[i]); continue; }
      var run = words.slice(i, i + f.length), from = run.map(function (w) { return shown(w[2]); }).join(' '), to = r.join(' ') + own;
      if (from === to) { run.forEach(function (w) { out.push(w); }); i += f.length - 1; continue; }
      var lead = (String(run[0][2]).match(EDGE_L) || [''])[0], tail = (String(run[run.length - 1][2]).match(EDGE_R) || [''])[0];
      var texts = r.slice(); texts[0] = lead + texts[0]; texts[texts.length - 1] += own + tail;
      if (texts.length === run.length) texts.forEach(function (t, k) { out.push([run[k][0], run[k][1], t.slice(0, 40)].concat(run[k].slice(3))); });   // same number of words: every word keeps its own time
      else out = out.concat(RS.spread(texts.join(' '), run[0][0], Math.max(run[0][0] + 0.1, run[run.length - 1][1])));
      changes.push({ t: run[0][0], from: from, to: to }); i += f.length - 1;
    }
    return { words: out, n: changes.length, changes: changes };
  }
  /* Chinese, Japanese, Thai ...: no spaces, so the name is looked for inside the running text, at word edges only. */
  function fixInside(words, find, repl) {
    var text = '', from = [], out = words.map(function (w) { return w.slice(); }), changes = [], at = 0, edges = null;
    words.forEach(function (w, i) { var t = String(w[2]).normalize('NFC'); for (var k = 0; k < t.length; k++) from.push([i, k]); text += t; });
    if (window.Intl && Intl.Segmenter) { edges = {}; Array.from(new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)).forEach(function (s) { edges[s.index] = 1; edges[s.index + s.segment.length] = 1; }); }
    var spots = [];
    while ((at = text.indexOf(find, at)) >= 0) {
      if ((!edges || edges[at] && edges[at + find.length]) && text.substr(at, repl.length) !== repl) spots.push(at);
      at += find.length;
    }
    spots.reverse().forEach(function (p) {
      var a = from[p], b = from[p + find.length - 1], wa = out[a[0]], wb = out[b[0]], tail = String(wb[2]).normalize('NFC').slice(b[1] + 1);
      changes.unshift({ t: words[a[0]][0], from: find, to: repl });
      if (a[0] === b[0]) { wa[2] = (String(wa[2]).normalize('NFC').slice(0, a[1]) + repl + tail).slice(0, 40); return; }
      wa[2] = (String(wa[2]).normalize('NFC').slice(0, a[1]) + repl).slice(0, 40); wa[1] = tail ? wb[0] : wb[1];
      for (var k = a[0] + 1; k < b[0]; k++) out[k] = null;
      if (tail) wb[2] = tail; else out[b[0]] = null;
    });
    return { words: out.filter(Boolean), n: changes.length, changes: changes };
  }
  RS.fixWords = function (words, find, repl) { return RS.applyNames(words, [{ f: find, r: repl }]); };
  RS.countWord = function (words, find, repl) { return RS.fixWords(words, find, String(repl || '').trim() || '\u0001').n; };
  /* list = [{f: 'reel stuber, real stuber', r: 'Reelstuber'}]; commas separate the ways it gets misheard. */
  RS.applyNames = function (words, list) {
    var ws = (words || []).slice(), changes = [];
    (list || []).forEach(function (x) {
      String(x.f || '').split(/[,،、;]/).map(function (v) { return v.trim(); }).filter(Boolean).sort(function (a, b) { return b.length - a.length; }).forEach(function (v) {
        var res = fixOne(ws, v, x.r); ws = res.words; changes = changes.concat(res.changes);
      });
    });
    changes.sort(function (a, b) { return a.t - b.t; });
    return { words: ws, n: changes.length, changes: changes };
  };
  RS.names = {
    of: function (P) { return P && P.show ? P.show.words || [] : RS.fixes.list(); },
    save: function (P, list) {
      list = list.filter(function (x) { return parts(x.f).length && String(x.r || '').trim(); }).slice(0, 300);
      if (!(P && P.show)) { RS.fixes.save(list); return Promise.resolve(list); }
      return RS.db.showSave(P.show.id, { words: list }).then(function (s) { P.show.words = s.words; return s.words; });
    },
    /* The same right spelling twice becomes one line with both ways it was misheard. */
    add: function (P, f, r) {
      var list = RS.names.of(P).map(function (x) { return { f: x.f, r: x.r }; }), key = parts(f).join(' '), old;
      r = String(r).trim().slice(0, 80); f = String(f).trim().slice(0, 120);
      list = list.map(function (x) { x.f = x.f.split(',').filter(function (v) { return parts(v).join(' ') !== key; }).join(',').trim(); return x; }).filter(function (x) { return x.f; });
      old = list.filter(function (x) { return x.r === r; })[0];
      if (old && (old.f + ', ' + f).length <= 200) old.f += ', ' + f; else list.unshift({ f: f, r: r });
      return RS.names.save(P, list);
    }
  };

  /* Every change to the words goes through here, so the translations never drift away from them unseen. */
  RS.withWords = function (transcript, words, source) {
    var t = transcript || {}, out = { source: source || t.source || 'manual', words: words };
    if (t.lang) out.lang = t.lang;
    if (t.tr && Object.keys(t.tr).length) { out.tr = {}; Object.keys(t.tr).forEach(function (k) { out.tr[k] = { lines: RS.tr.sync(t.tr[k].lines, words) }; }); }
    return out;
  };

  /* ---------- sentences of a stretch: [{s, e, text, words, i, j}] */
  RS.sentencesOf = function (words, s, e) {
    var out = [], cur = null;
    (words || []).forEach(function (w, k) {
      if (w[0] < s - 0.05 || w[1] > e + 0.05) { cur = null; return; }
      if (!cur) { cur = { s: w[0], words: [], whole: k === 0 || /[.!?…。！？؟]["”’)]*$/.test(words[k - 1][2]) }; }
      cur.words.push(w); cur.e = w[1];
      if (/[.!?…。！？؟]["”’)]*$/.test(w[2])) { cur.text = cur.words.map(function (x) { return x[2]; }).join(' '); if (cur.whole) out.push(cur); cur = null; }
    });
    return out;
  };

  /* ---------- hook first: rules anyone can read. The line is a whole sentence; the clip itself doesn't change. */
  var LEAN = /^(and|but|so|or|because|cause|then|it|its|it's|that|that's|this|these|those|he|she|they|him|her|them|which|who|also|too|yes|no|yeah|well|et|mais|donc|alors|il|elle|ils|elles|ça|c'est|cela|y|pero|entonces|eso|esto|él|ella|ellos|porque)$/;
  var TAKEN_BACK = /^(but|just kidding|kidding|not really|actually|except|at least|or so|i mean|mais|enfin|en fait|je rigole|pero|bueno|es broma)\b/;
  var NOT_MEANT = /^(if|imagine|suppose|people say|some say|they say|he said|she said|everyone says|si|imagine|on dit|imagina|dicen)\b/;
  var STRONG = /^(never|always|secret|best|worst|biggest|mistake|wrong|truth|nobody|everybody|everyone|insane|incredible|impossible|hate|love|stop|free|first|only|jamais|toujours|pire|meilleur|erreur|personne|incroyable|nunca|siempre|peor|mejor|nadie|increíble|secreto)$/;
  RS.hooks = function (words, clip, A, cuts) {
    var from = clip.start + Math.max(3, (clip.end - clip.start) * 0.25), all = RS.sentencesOf(RS.keptWords(words, cuts), clip.start, clip.end), out = [];
    all.forEach(function (x, i) {
      var n = x.words.length, len = x.e - x.s, low = x.words.map(function (w) { return norm(w[2]); }), text = low.join(' '), next = all[i + 1], why = [], pts = 0;
      if (x.s < from || n < 4 || len < 1 || len > 7) return;
      if (LEAN.test(low[0]) || NOT_MEANT.test(text)) return;   // makes no sense, or means something else, without what came before
      if (next && TAKEN_BACK.test(next.words.map(function (w) { return norm(w[2]); }).join(' '))) return;   // taken back right after
      if ((cuts || []).some(function (c) { return c[0] < x.e && c[1] > x.s; })) return;
      if (/[?？؟]["”’)]*$/.test(x.text)) { why.push('It asks a question'); pts += 3; }
      if (/[!！]["”’)]*$/.test(x.text)) { why.push('It is said with force'); pts += 2; }
      if (low.some(function (w) { return /\d/.test(w); })) { why.push('It has a number in it'); pts += 2; }
      var st = x.words.filter(function (w) { return STRONG.test(norm(w[2])); })[0];
      if (st) { why.push('It uses a strong word: “' + shown(st[2]) + '”'); pts += 2; }
      if (A && A.env) { var l = 0, c = 0; for (var t = x.s; t < x.e; t += 0.1) { l += RS.levelAt(A, t); c++; } x.loud = l / Math.max(1, c); }
      out.push({ s: Math.max(clip.start, +(x.s - 0.06).toFixed(3)), e: Math.min(clip.end, +(x.e + 0.12).toFixed(3)), text: x.text, why: why, pts: pts + (len < 4 ? 1 : 0), loud: x.loud || 0, prev: all[i - 1], next: next, at: x.s });
    });
    var top = Math.max.apply(null, [0].concat(out.map(function (x) { return x.loud; })));
    out.forEach(function (x) {
      if (top > 0.2 && x.loud === top && out.length > 1) { x.why.push('It is the loudest line in the clip'); x.pts += 2; }
      // never into the neighbouring sentence
      if (x.prev) x.s = Math.max(x.s, Math.min(x.at, x.prev.e + 0.02)); if (x.next) x.e = Math.min(x.e, Math.max(x.e - 0.12, x.next.s - 0.02));
      delete x.prev; delete x.next;
      if (!x.why.length) x.why.push('It is a whole sentence that stands on its own');
    });
    return out.sort(function (a, b) { return b.pts - a.pts || a.s - b.s; }).slice(0, 3);
  };

  /* ---------- keep learning my taste: a short list of kept and skipped, counted. In this browser only. */
  var TKEY = 'rs-taste';
  function traits(c, words) {
    var ws = RS.wordsIn(words, c.start, c.end), text = ws.map(function (w) { return w[2]; }).join(' '), len = c.end - c.start;
    return { len: Math.round(len), q: /[?？؟]/.test(text) ? 1 : 0, n: /\d/.test(text) ? 1 : 0, x: /[!！]/.test(text) ? 1 : 0, f: ws.length > 5 ? (ws.length / len > 2.7 ? 1 : 0) : -1 };
  }
  var SAY = { q: ['with a question in them', 'without questions'], n: ['with a number in them', 'without numbers'], x: ['with exclamations', 'without exclamations'], f: ['with quick talking', 'with calm talking'] };
  function box(P) { var d = UI.store.get(TKEY, {}) || {}, k = P && P.show ? 's' + P.show.id : 'all'; return { all: d, k: k, list: Array.isArray(d[k]) ? d[k] : [] }; }
  function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[a.length >> 1] : 0; }
  var T = RS.taste = {
    MIN: 6,
    on: function () { return UI.store.get(TKEY + '-off', false) !== true; },
    set: function (on) { UI.store.set(TKEY + '-off', !on); },
    note: function (P, c, keep, words) {
      if (!T.on()) return;
      var b = box(P), x = traits(c, words); x.k = keep ? 1 : 0; x.id = c.id;
      b.all[b.k] = b.list.filter(function (y) { return y.id !== c.id; }).concat([x]).slice(-80);
      try { UI.store.set(TKEY, b.all); } catch (e) { console.warn('taste', e); }
    },
    forget: function (P, c) { var b = box(P); b.all[b.k] = b.list.filter(function (y) { return y.id !== c.id; }); UI.store.set(TKEY, b.all); },
    count: function (P) { return box(P).list.length; },
    reset: function (P) { var b = box(P); delete b.all[b.k]; UI.store.set(TKEY, b.all); },
    /* -> {len: seconds or 0, q, n, x, f: -1..1}. Only what clearly differs between kept and skipped counts. */
    learn: function (P) {
      var l = box(P).list, kept = l.filter(function (x) { return x.k; }), skip = l.filter(function (x) { return !x.k; }), out = { len: 0, w: {} };
      if (!T.on() || l.length < T.MIN || kept.length < 2 || skip.length < 2) return null;
      var a = med(kept.map(function (x) { return x.len; })), b = med(skip.map(function (x) { return x.len; }));
      if (Math.abs(a - b) / Math.max(a, b) > 0.2) { out.len = a; out.shorter = a < b; }
      ['q', 'n', 'x', 'f'].forEach(function (k) {
        var ks = kept.filter(function (x) { return x[k] >= 0; }), ss = skip.filter(function (x) { return x[k] >= 0; }); if (ks.length < 2 || ss.length < 2) return;
        var d = ks.reduce(function (s, x) { return s + x[k]; }, 0) / ks.length - ss.reduce(function (s, x) { return s + x[k]; }, 0) / ss.length;
        if (Math.abs(d) >= 0.34) out.w[k] = d;
      });
      return out;
    },
    words: function (P) {
      var m = T.learn(P), out = []; if (!m) return out;
      if (m.len) out.push('You keep the ' + (m.shorter ? 'shorter' : 'longer') + ' clips, around ' + m.len + ' seconds.');
      Object.keys(m.w).forEach(function (k) { out.push('You keep clips ' + SAY[k][m.w[k] > 0 ? 0 : 1] + '.'); });
      return out;
    },
    score: function (P, c, words) {
      var m = T.learn(P); if (!m) return 0;
      var x = traits(c, words), s = 0;
      if (m.len) s += 1 - Math.min(2, Math.abs(x.len - m.len) / (m.len * 0.4));
      Object.keys(m.w).forEach(function (k) { if (x[k] >= 0) s += (x[k] ? 1 : -1) * m.w[k]; });
      return s;
    },
    /* The usual picks always stay. Up to two more join them when they look like what this person keeps. */
    extra: function (P, A, words, opt, base) {
      var m = T.learn(P); if (!m) return [];
      var o = Object.assign({}, opt, { count: 20 }), more = RS.findClips(A, words, o);
      if (m.len) more = more.concat(RS.findClips(A, words, Object.assign({}, o, { length: RS.clamp(m.len, 8, 120) })));
      var out = [];
      more.map(function (c) { return { c: c, s: T.score(P, c, words) }; }).filter(function (x) { return x.s > 0.5; }).sort(function (a, b) { return b.s - a.s; }).forEach(function (x) {
        if (out.length >= 2 || base.concat(out).some(function (b) { return x.c.start < b.end - 1 && x.c.end > b.start + 1; })) return;
        x.c.label = '💜 Your taste'; out.push(x.c);
      });
      return out;
    }
  };

  /* ---------- captions in another language. transcript.tr = {lv: {lines: [[s, e, said, translated, checked], ...]}} */
  var RTL = /^(ar|he|fa|ur|ps|yi|dv)\b/, GLUE = /^(zh|ja|th|lo|km|my)\b/;
  RS.tr = {
    PER: 8,
    LANGS: [['en', 'English'], ['fr', 'French'], ['es', 'Spanish'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['pl', 'Polish'], ['lv', 'Latvian'], ['lt', 'Lithuanian'], ['et', 'Estonian'], ['fi', 'Finnish'], ['sv', 'Swedish'], ['no', 'Norwegian'], ['da', 'Danish'], ['cs', 'Czech'], ['ro', 'Romanian'], ['hu', 'Hungarian'], ['el', 'Greek'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['ru', 'Russian'], ['ar', 'Arabic'], ['he', 'Hebrew'], ['fa', 'Persian'], ['hi', 'Hindi'], ['id', 'Indonesian'], ['vi', 'Vietnamese'], ['th', 'Thai'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean']],
    name: function (k) { return (RS.tr.LANGS.filter(function (x) { return x[0] === k; })[0] || [k, k])[1]; },
    rtl: function (k) { return RTL.test(k); },
    lines: function (words) { return RS.cues(words, -1, 1e9, RS.tr.PER).map(function (c) { return [c.words[0][0], c.words[c.words.length - 1][1], c.text, '', 0]; }); },
    /* The captions changed: lines that still say the same keep their translation; a changed line keeps it too, but unchecked. */
    sync: function (old, words) {
      old = old || []; var used = {};
      return RS.tr.lines(words).map(function (n) {
        var best = -1, score = 0;
        old.forEach(function (o, i) {
          if (used[i]) return;
          var over = Math.min(n[1], o[1]) - Math.max(n[0], o[0]), s = over > 0 ? over / Math.max(0.1, n[1] - n[0]) + (o[2] === n[2] ? 1 : 0) : o[2] === n[2] && Math.abs(o[0] - n[0]) < 5 ? 0.6 : 0;
          if (s > score && s > 0.4) { score = s; best = i; }
        });
        if (best >= 0) { used[best] = 1; n[3] = old[best][3]; n[4] = old[best][2] === n[2] ? old[best][4] : 0; }
        return n;
      });
    },
    words: function (text, lang) {
      text = String(text || '').trim(); if (!text) return [];
      if (GLUE.test(lang) && window.Intl && Intl.Segmenter) {
        var out = [];
        Array.from(new Intl.Segmenter(lang, { granularity: 'word' }).segment(text)).forEach(function (s) { if (s.isWordLike || !out.length) out.push(s.segment); else out[out.length - 1] += s.segment; });
        return out.map(function (x) { return x.trim(); }).filter(Boolean);
      }
      return text.split(/\s+/);
    },
    /* Lines -> captions for RS.plan. The translated words share the time the line is on screen (longer word, longer share);
       parts cut out of the reel take no words with them. A line nobody translated yet shows what was said. */
    cues: function (t, lang, clip, st, body) {
      if (!t || !t.lines) return null;
      var out = [], per = st.capWords, glue = GLUE.test(lang), rtl = RTL.test(lang);
      t.lines.forEach(function (l) {
        var a = Math.max(l[0], clip.start), b = Math.min(l[1], clip.end); if (b - a < 0.05 || (l[0] + l[1]) / 2 < clip.start || (l[0] + l[1]) / 2 > clip.end) return;
        var keep = []; body.forEach(function (g) { var x = Math.max(a, g[0]), y = Math.min(b, g[1]); if (y - x > 0.03) keep.push([x, y]); });
        if (!keep.length) return;
        var done = !!l[3], ws = done ? RS.tr.words(l[3], lang) : String(l[2]).split(/\s+/), len = keep.reduce(function (s, k) { return s + k[1] - k[0]; }, 0), tot = ws.reduce(function (s, w) { return s + w.length + 2; }, 0), acc = 0, cur = [];
        function at(p, end) { var left = p * len; for (var i = 0; i < keep.length; i++) { var d = keep[i][1] - keep[i][0]; if (left < d - 1e-6 || (end && left <= d + 1e-6) || i === keep.length - 1) return keep[i][0] + Math.min(left, d); left -= d; } }
        ws.forEach(function (w, i) {
          var s = at(acc / tot, false); acc += w.length + 2; var e = at(acc / tot, true);
          cur.push([s, Math.max(s, e), w]);
          if (cur.length >= per || i === ws.length - 1 || /[.!?…。！？؟]$/.test(w)) { out.push({ s: cur[0][0], e: cur[cur.length - 1][1], words: cur, text: cur.map(function (x) { return x[2]; }).join(glue && done ? '' : ' '), glue: glue && done, rtl: rtl && done, line: l }); cur = []; }
        });
      });
      out.forEach(function (c, i) { c.e = out[i + 1] ? Math.max(c.e, Math.min(out[i + 1].s, c.e + 0.5)) : c.e + 0.4; });
      return out;
    },
    sheet: function (lines) { return lines.map(function (l, i) { return (i + 1) + '. ' + l[2]; }).join('\n'); },
    /* Pasted text -> {got: {line index: text}} or {error}. Numbers decide the place; without numbers the count has to fit. */
    parse: function (text, count) {
      text = String(text || '').replace(/\r/g, '').replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x660); }).replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x6f0); });
      var got = {}, rows;
      if (text.indexOf('-->') >= 0) {
        var blocks = text.split(/\n\s*\n/).filter(function (b) { return b.indexOf('-->') >= 0; }).map(function (b) { var l = b.split('\n'), i = l.findIndex(function (x) { return x.indexOf('-->') >= 0; }); return l.slice(i + 1).join(' ').trim(); });
        if (blocks.length !== count) return { error: 'That subtitle file has ' + blocks.length + ' lines, these captions have ' + count + '. Use the numbered list instead: copy it, translate it, paste it back.' };
        blocks.forEach(function (b, i) { if (b) got[i] = b.slice(0, 300); }); return { got: got };
      }
      rows = text.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      if (!rows.length) return { error: 'Paste the translated lines first.' };
      var num = rows.map(function (x) { return x.match(/^(\d{1,4})\s*[.):\-。、\t]\s*(.*)$/); }), n = num.filter(function (m) { return m && +m[1] >= 1 && +m[1] <= count; }).length;
      if (n >= rows.length * 0.6) {
        var last = -1, twice = [];
        rows.forEach(function (x, i) {
          var m = num[i], k = m ? +m[1] - 1 : -1;
          if (m && k >= 0 && k < count) { if (got[k] != null) twice.push(k + 1); got[k] = m[2].slice(0, 300); last = k; }
          else if (last >= 0) got[last] = (got[last] + ' ' + x).trim().slice(0, 300);   // a line the translator broke in two
        });
        if (twice.length) return { error: 'Line ' + twice[0] + ' is in there twice. Every number should come once.' };
        Object.keys(got).forEach(function (k) { if (!got[k]) delete got[k]; });
        return { got: got };
      }
      if (rows.length !== count) return { error: 'You pasted ' + rows.length + ' lines, these captions have ' + count + '. Keep the numbers in front of the lines, then the order can\'t go wrong.' };
      rows.forEach(function (x, i) { got[i] = x.slice(0, 300); });
      return { got: got };
    },
    /* The translator some browsers have built in. It works on this computer; the browser downloads the language itself. */
    canAuto: function (from, to) {
      if (!('Translator' in window)) return Promise.resolve('none');
      return window.Translator.availability({ sourceLanguage: from, targetLanguage: to }).catch(function () { return 'unavailable'; });
    },
    auto: function (from, to, texts, onProgress, signal) {
      return window.Translator.create({ sourceLanguage: from, targetLanguage: to, monitor: function (m) { m.addEventListener('downloadprogress', function (e) { onProgress(0, 'Your browser is fetching the language, once: ' + Math.round(e.loaded * 100) + '%'); }); } }).then(async function (tr) {
        var out = [];
        for (var i = 0; i < texts.length; i++) { if (signal && signal.aborted) break; out.push(texts[i] ? await tr.translate(texts[i]) : ''); onProgress((i + 1) / texts.length, 'Line ' + (i + 1) + ' of ' + texts.length); }
        if (tr.destroy) tr.destroy(); return out;
      });
    }
  };

  /* ---------- the episode kit. Everything in it is something that was said; nothing is made up. */
  RS.verbatim = function (text, words) {
    var a = parts(text).join(' ').replace(/…/g, ''); if (!a) return false;
    return (' ' + (words || []).map(function (w) { return norm(w[2]); }).filter(Boolean).join(' ') + ' ').indexOf(' ' + a + ' ') >= 0;
  };
  function lowOf(x) { return x.words.map(function (w) { return norm(w[2]); }).join(' '); }
  RS.kitFor = function (P, A) {
    var ws = P.transcript && P.transcript.words || [], D = P.duration, all = RS.sentencesOf(ws, -1, D + 5);
    // a line the speaker takes back in the next sentence, or only imagines, is no quote and no title
    var sound = all.filter(function (x, i) { var nx = all[i + 1]; return !NOT_MEANT.test(lowOf(x)) && !(nx && TAKEN_BACK.test(lowOf(nx))); }); if (!sound.length) sound = all;
    function pts(x) {
      var n = x.words.length, low = x.words.map(function (w) { return norm(w[2]); });
      return (/[?？؟]/.test(x.text) ? 2 : 0) + (/[!！]/.test(x.text) ? 2 : 0) + (/\d/.test(x.text) ? 1.5 : 0) + low.filter(function (w) { return STRONG.test(w); }).length * 1.5 - (LEAN.test(low[0]) ? 3 : 0) - Math.abs(n - 10) * 0.12;
    }
    var ranked = sound.map(function (x) { return { x: x, p: pts(x) }; }).sort(function (a, b) { return b.p - a.p; }).map(function (r) { return r.x; });
    var quote = ranked.filter(function (x) { return x.words.length >= 6 && x.words.length <= 24 && !/[?？؟]/.test(x.text); })[0] || ranked.filter(function (x) { return x.words.length >= 4 && x.words.length <= 30; })[0] || ranked[0];
    var titles = ranked.filter(function (x) { return x.words.length >= 3 && x.words.length <= 12; }).slice(0, 3).map(function (x) { return x.text.replace(/[.。]+$/, ''); });
    var order = { ready: 0, exported: 1, draft: 2 }, reels = P.clips.slice().sort(function (a, b) { return (order[a.status] - order[b.status]) || ((b.score || 0) - (a.score || 0)); }).slice(0, 5).sort(function (a, b) { return a.start - b.start; });
    // time stamps: the first whole sentence at evenly spread moments
    var stops = [], every = Math.max(20, D / 8);
    for (var t = 0; t < D - 5; t += every) { var x = all.filter(function (q) { return q.s >= t && q.s < t + every && q.words.length >= 4; })[0]; if (x) stops.push(x); }
    var kws = RS.keywords(ws, 6), notes = [];
    if (all.length) notes.push(all.filter(function (q) { return q.words.length >= 4; }).slice(0, 2).map(function (q) { return q.text; }).join(' '));
    if (stops.length > 1) notes.push('In this episode\n' + stops.map(function (q) { return RS.fmt(q.s) + ' ' + short(q.text, 80); }).join('\n'));
    if (quote) notes.push('Said in the episode\n“' + quote.text + '” (' + RS.fmt(quote.s) + ')');
    if (kws.length) notes.push('Words that came up most: ' + kws.join(', '));
    return { reels: reels.map(function (c) { return c.id; }), quote: quote ? quote.text : '', at: quote ? quote.s : 0, titles: titles, notes: notes.filter(Boolean).join('\n\n') };
  };
  function short(t, n) { return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '…'; }

  function lum(hex) { var c = [1, 3, 5].map(function (i) { var v = parseInt(hex.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  /* The quote as a picture, 1080 x 1350, in the show's colours and caption font. */
  RS.quoteImage = function (text, kit, line, sub) {
    return RS.fontsReady().then(function () {
      var W = 1080, H = 1350, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = W; c.height = H;
      var bg = /^#[0-9a-f]{6}$/i.test(kit.bg || '') ? kit.bg : '#FF3D8B', hl = /^#[0-9a-f]{6}$/i.test(kit.hl || '') ? kit.hl : '#C6F432', ink = lum(bg) > 0.3 ? '#1A1033' : '#FFFFFF';
      if (Math.abs(lum(hl) - lum(bg)) < 0.08) hl = ink;
      var fam = (RS.FONT_CSS[kit.capFont] || RS.FONT_CSS['Bricolage Grotesque']), size = 128, rows, words = /\s/.test(text) || !NOSPACE.test(text) ? String(text).split(/\s+/) : Array.from(text), gap = /\s/.test(text) || !NOSPACE.test(text) ? ' ' : '';
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      for (; size > 30; size -= 4) {
        g.font = fam.replace('{s}', size); rows = []; var cur = '';
        words.forEach(function (w) { var t = cur ? cur + gap + w : w; if (cur && g.measureText(t).width > W - 200) { rows.push(cur); cur = w; } else cur = t; });
        rows.push(cur);
        if (rows.length * size * 1.16 < 830 && rows.every(function (r) { return g.measureText(r).width <= W - 200; })) break;
      }
      var rtl = /[\u0590-\u08ff]/.test(text), x = rtl ? W - 100 : 100; g.direction = rtl ? 'rtl' : 'ltr'; g.textAlign = rtl ? 'right' : 'left'; g.textBaseline = 'alphabetic';
      g.save(); g.fillStyle = hl; g.font = '800 300px "Bricolage Grotesque", sans-serif'; g.fillText('“', x - (rtl ? -10 : 10), 330); g.restore();
      g.fillStyle = ink; var y = 330 + (830 - rows.length * size * 1.16) / 2 + size * 0.7;
      rows.forEach(function (r, i) { g.fillText(r, x, y + i * size * 1.16); });
      g.fillStyle = hl; g.fillRect(rtl ? W - 220 : 100, 1195, 120, 10);
      g.fillStyle = ink; g.font = '700 38px "DM Sans", sans-serif'; g.fillText(short(String(line || ''), 44), x, 1262);
      if (sub) { g.font = '500 30px "DM Sans", sans-serif'; g.fillText(short(String(sub), 60), x, 1304); }
      return c;
    });
  };

  /* ---------- .zip, store only */
  var CRC = null;
  function crc(b) {
    if (!CRC) { CRC = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    var r = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) r = CRC[(r ^ b[i]) & 255] ^ (r >>> 8); return (r ^ 0xFFFFFFFF) >>> 0;
  }
  RS.zip = async function (files) {
    var out = [], dir = [], at = 0, enc = new TextEncoder(), d = new Date(), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, day = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate(), used = {};
    for (var i = 0; i < files.length; i++) {
      var name = files[i].name, dot = name.lastIndexOf('.'), n = 2; while (used[name]) name = files[i].name.slice(0, dot) + '-' + (n++) + files[i].name.slice(dot); used[name] = 1;
      var nb = enc.encode(name), data = new Uint8Array(await files[i].blob.arrayBuffer()), sum = crc(data), head = new Uint8Array(30 + nb.length), v = new DataView(head.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x800, true); v.setUint16(10, time, true); v.setUint16(12, day, true); v.setUint32(14, sum, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, nb.length, true); head.set(nb, 30);
      var ce = new Uint8Array(46 + nb.length), w = new DataView(ce.buffer);
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x800, true); w.setUint16(12, time, true); w.setUint16(14, day, true); w.setUint32(16, sum, true); w.setUint32(20, data.length, true); w.setUint32(24, data.length, true); w.setUint16(28, nb.length, true); w.setUint32(42, at, true); ce.set(nb, 46);
      out.push(head, files[i].blob); dir.push(ce); at += head.length + data.length;
      if (at > 3.9e9) throw new Error('That is too much for one .zip. Download the reels one by one.');
    }
    var size = dir.reduce(function (a, x) { return a + x.length; }, 0), end = new Uint8Array(22), z = new DataView(end.buffer);
    z.setUint32(0, 0x06054b50, true); z.setUint16(8, files.length, true); z.setUint16(10, files.length, true); z.setUint32(12, size, true); z.setUint32(16, at, true);
    return new Blob(out.concat(dir, [end]), { type: 'application/zip' });
  };
})();
