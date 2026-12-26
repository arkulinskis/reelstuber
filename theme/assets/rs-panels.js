/* rs-panels.js: the pieces of the two editor screens added in round 2 (2026-12-26). The rules are in rs-show.js and rs-follow.js.
     RS.namesPanel(el, o)    fix names once: list, what changed, undo (Captions dialog)
     RS.showModal(P, done)   put a project in a show
     RS.tasteModal(P, done)  what the app thinks someone likes, reset, off
     RS.kitModal(o)          the episode kit
     RS.followAll(o)         speaker follow for every clip of a project
     RS.clipExtras(x)        parts of the clip editor: follow (Look), opening line and joins (Cut), languages (Captions).
                             x = {P, C, M, A(), st(), plan(), player(), words(), set, redraw, retry, saveWords} */
(function () {
  'use strict';
  var RS = window.RS, UI = window.UI, esc = UI.esc;
  function btn(attr, icon, label, cls) { return '<button type="button" class="ui-btn sm ' + (cls || '') + '" ' + attr + '>' + (icon ? UI.icon(icon) : '') + label + '</button>'; }
  function copy(text, said) { return navigator.clipboard.writeText(text).then(function () { UI.toast(said || 'Copied', 'ok'); }, function () { UI.toast('Couldn\'t copy. Select the text and copy it yourself.', 'error'); }); }
  RS.copyText = copy;

  /* ------------------------------------------------------------------ fix names once */
  RS.namesPanel = function (el, o) {
    var P = o.P, undo = null, last = [];
    function draw() {
      var list = RS.names.of(P), has = o.words().length;
      el.innerHTML = '<h4>' + UI.icon('search') + ' Fix names once</h4><p class="small muted">' + (P.show ? 'The names of <b>' + esc(P.show.name) + '</b>. Every video in this show uses them.' : 'Used for every caption written in this browser. A project in a show uses the show\'s own list.') + '</p>' +
        '<div class="pf-row"><label class="ui-field"><span>It hears</span><input type="text" data-nm-f maxlength="120" placeholder="reel stuber, real stuber" autocomplete="off"></label>' +
        '<label class="ui-field"><span>Write</span><input type="text" data-nm-r maxlength="80" placeholder="Reelstuber" autocomplete="off"></label></div>' +
        '<div class="pf-go"><span class="small muted" data-nm-n aria-live="polite">Whole words only. Separate several spellings with commas.</span><span class="ui-spacer"></span>' + btn('data-nm-add disabled', 'check', has ? 'Keep and fix' : 'Keep', 'primary') + '</div>' +
        (list.length ? '<div class="pf-chips">' + list.map(function (x, i) { return '<span class="pf-chip"><span>' + esc(x.f) + ' → <b>' + esc(x.r) + '</b></span><button type="button" data-nm-del="' + i + '" aria-label="Forget ' + esc(x.r) + '">' + UI.icon('x') + '</button></span>'; }).join('') + '</div>' : '') +
        '<div class="ui-row">' + (list.length && has ? btn('data-nm-all', 'refresh', 'Fix the captions already written') : '') + (P.show && list.length ? btn('data-nm-show', '', 'In every video of this show', 'ghost') : '') + '</div>' +
        (undo ? '<div class="sh-changes" role="status"><p><b>Changed ' + UI.plural(last.length, 'place') + '</b> ' + btn('data-nm-undo', 'refresh', 'Undo') + '</p><ul>' + last.slice(0, 60).map(function (c) { return '<li><span>' + RS.fmt(c.t) + '</span> <s>' + esc(c.from) + '</s> → <b>' + esc(c.to) + '</b></li>'; }).join('') + (last.length > 60 ? '<li>and ' + (last.length - 60) + ' more</li>' : '') + '</ul></div>' : '');
    }
    function run(list) {
      var before = o.words(), res = RS.applyNames(before, list);
      if (!res.n) { undo = null; draw(); UI.toast('Nothing to change: these names are written right already, or never said.'); return Promise.resolve(); }
      return o.save(res.words).then(function () { undo = before; last = res.changes; draw(); });
    }
    el.addEventListener('input', function () {
      var f = el.querySelector('[data-nm-f]').value, r = el.querySelector('[data-nm-r]').value.trim(), go = el.querySelector('[data-nm-add]'), n = el.querySelector('[data-nm-n]');
      go.disabled = !(RS.normWord(f) && r);
      if (o.words().length && RS.normWord(f)) { var k = RS.countWord(o.words(), f, r); n.textContent = k ? UI.plural(k, 'place') + ' in this project' : 'Not in this project\'s captions. It will be fixed when it comes up.'; }
      else n.textContent = 'Whole words only. Separate several spellings with commas.';
    });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('[data-nm-f],[data-nm-r]')) { e.preventDefault(); var g = el.querySelector('[data-nm-add]'); if (!g.disabled) g.click(); } });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button'), d; if (!b) return;
      if (b.matches('[data-nm-add]')) {
        var f = el.querySelector('[data-nm-f]').value, r = el.querySelector('[data-nm-r]').value.trim();
        UI.busy(b, RS.names.add(P, f, r).then(function () { return o.words().length ? RS.countWord(o.words(), f, r) ? run([{ f: f, r: r }]) : draw() : draw(); })).then(function () { el.querySelector('[data-nm-f]').focus(); });
      } else if ((d = b.getAttribute('data-nm-del')) != null) { var l = RS.names.of(P).slice(); l.splice(+d, 1); UI.busy(b, RS.names.save(P, l)).then(draw); }
      else if (b.matches('[data-nm-all]')) UI.busy(b, run(RS.names.of(P)));
      else if (b.matches('[data-nm-undo]')) { var w = undo; UI.busy(b, o.save(w)).then(function () { undo = null; draw(); UI.toast('Back to how it was', 'ok'); }); }
      else if (b.matches('[data-nm-show]')) UI.busy(b, RS.fixShow(P.show, P.id)).then(function (r) { UI.toast(r.places ? 'Fixed ' + UI.plural(r.places, 'place') + ' in ' + UI.plural(r.videos, 'other video') + '.' : 'The other videos in this show had nothing to fix.', 'ok'); });
    });
    draw();
  };
  /* The names list on every caption already written in a show. -> {places, videos, changes, undo()} */
  RS.fixShow = function (show, except) {
    return RS.db.showGet(show.id).then(async function (r) {
      var out = { places: 0, videos: 0, changes: [], before: [] };
      for (var i = 0; i < r.projects.length; i++) {
        if (r.projects[i].id === except || !r.projects[i].has_transcript) continue;
        var p = await RS.db.project(r.projects[i].id), res = RS.applyNames(p.transcript.words, r.show.words);
        if (!res.n) continue;
        await RS.db.updateProject(p.id, { transcript: RS.withWords(p.transcript, res.words) });
        out.places += res.n; out.videos++; out.before.push([p.id, p.transcript]);
        res.changes.forEach(function (c) { out.changes.push({ t: RS.fmt(c.t), from: c.from, to: c.to, video: p.title }); });
      }
      RS._showUndo = out.before; return out;
    });
  };
  RS.undoShow = async function () { var l = RS._showUndo || []; for (var i = 0; i < l.length; i++) await RS.db.updateProject(l[i][0], { transcript: l[i][1] }); RS._showUndo = null; return l.length; };

  /* ------------------------------------------------------------------ a project's show */
  RS.newShow = function (have, name) {   // -> the new show, or null when the offer was closed
    return new Promise(function (ok, no) {
      var go = function () { RS.db.showCreate(name).then(ok, no); };
      if (UI.me && have >= 2) { RS.gate('More than two shows', false, go); } else go();
    });
  };
  RS.showModal = function (P, done) {
    RS.db.shows().then(function (list) {
      var cur = P.show ? P.show.id : '', m = UI.modal('<h2>Which show is this for?</h2><p class="muted">A show keeps its own look, names list and exports together. Only you can see it.</p><div class="sh-pick" role="group" aria-label="Shows">' +
        [{ id: '', name: 'No show' }].concat(list).map(function (s) { return '<button type="button" class="rs-chip' + (s.id === cur ? ' on' : '') + '" aria-pressed="' + (s.id === cur) + '" data-sh="' + esc(s.id) + '">' + esc(s.name) + '</button>'; }).join('') + '</div>' +
        '<form class="sh-new" data-sh-form><label class="ui-field"><span>Or a new show</span><input type="text" name="name" maxlength="60" placeholder="Kitchen Talks" autocomplete="off"></label><button class="ui-btn">' + UI.icon('plus') + 'Make it</button></form>');
      function put(id, b) { UI.busy(b, RS.db.projectShow(P.id, id || null)).then(function (s) { P.show = s; m.close(); RS.useKit(P); done(); UI.toast(s ? 'In ' + s.name + ' now. New clips get its look.' : 'Not in a show any more.', 'ok'); }); }
      m.el.addEventListener('click', function (e) { var b = e.target.closest('[data-sh]'); if (b) put(b.getAttribute('data-sh'), b); });
      m.el.querySelector('form').addEventListener('submit', function (e) {
        e.preventDefault(); var b = e.target.querySelector('button');
        RS.newShow(list.length, e.target.elements.name.value).then(function (s) { put(s.id, b); }, function (x) { UI.toast(x.message, 'error'); });
      });
    });
  };

  /* ------------------------------------------------------------------ my taste */
  RS.tasteLine = function (P) {
    var n = RS.taste.count(P), w = RS.taste.words(P);
    return !RS.taste.on() ? 'Learning my taste is off' : w.length ? w[0] : n ? 'Learning your taste: ' + Math.min(n, RS.taste.MIN) + ' of ' + RS.taste.MIN + ' choices' : 'Learns what you keep';
  };
  RS.tasteModal = function (P, done) {
    var m = UI.modal('<div data-ts></div>', { onclose: done });
    function draw() {
      var n = RS.taste.count(P), w = RS.taste.words(P), on = RS.taste.on();
      m.el.querySelector('[data-ts]').innerHTML = '<h2>What you seem to like</h2>' +
        (w.length ? '<ul class="sh-taste">' + w.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p>' + (n >= RS.taste.MIN ? 'You keep all sorts: nothing stands out yet.' : 'Nothing yet. After ' + RS.taste.MIN + ' clips kept or skipped in Review there is something to go on (' + n + ' so far).') + '</p>') +
        '<p class="muted">It changes two things: your kind of clip comes first in Review, and Find reels adds up to two extra picks marked “Your taste”. No pick is ever left out. ' + (P.show ? 'This is for ' + esc(P.show.name) + ' only, and it' : 'It') + ' stays in this browser.</p>' +
        RS.switchHtml('taste', 'Learn from what I keep and skip', on) + '<div class="ui-row end">' + (n ? btn('data-ts-reset', 'trash', 'Forget my ' + UI.plural(n, 'choice'), 'danger') : '') + '<button type="button" class="ui-btn" data-close>Done</button></div>';
    }
    m.el.addEventListener('change', function (e) { if (e.target.matches('[data-k="taste"]')) { RS.taste.set(e.target.checked); draw(); } });
    m.el.addEventListener('click', function (e) { if (e.target.closest('[data-ts-reset]')) { RS.taste.reset(P); draw(); UI.toast('Forgotten', 'ok'); } });
    draw();
  };

  /* ------------------------------------------------------------------ the episode kit. o = {P, M, A, words(), exportReels(list, collect)} */
  RS.kitModal = function (o) {
    var P = o.P, words = o.words(), fresh = RS.kitFor(P, o.A), saved = P.settings && P.settings.kit, K = saved && (saved.quote || saved.notes) ? Object.assign({}, fresh, JSON.parse(JSON.stringify(saved))) : fresh;
    if (!words.length) { UI.modal('<h2>Episode kit</h2><p>The quote, the titles and the show notes are taken from what is said. Write the captions of the whole video first.</p><div class="ui-row end"><button type="button" class="ui-btn primary" data-close data-kt-cap>' + UI.icon('cc') + 'Captions</button></div>').el.querySelector('[data-kt-cap]').onclick = function () { setTimeout(o.captions, 0); }; return; }
    var clips = function () { return K.reels.map(function (id) { return P.clips.filter(function (c) { return c.id === id; })[0]; }).filter(Boolean); };
    var part = words[words.length - 1][1] - words[0][0] < P.duration * 0.6;
    var line = P.show ? P.show.name : P.title, sub = [P.show ? P.title : '', RS.kit.handle ? (RS.kit.handle.charAt(0) === '@' ? '' : '@') + RS.kit.handle : ''].filter(Boolean).join(' · ');
    var m = UI.modal('<h2>Episode kit</h2><p class="muted">Taken from what is said in this episode. Change anything you like; it is saved with the project.</p>' + (part ? '<p class="nt-warn">Only part of this video has captions, so the kit only knows that part.</p>' : '') +
      '<div class="kt"><section><h3>Quote</h3><div class="kt-q"><canvas data-kt-cv aria-label="The quote as a picture"></canvas><div><label class="ui-field"><span>Text on the picture</span><textarea data-kt="quote" rows="4" maxlength="400">' + esc(K.quote) + '</textarea></label><p class="small" data-kt-true role="status"></p>' + btn('data-kt-png', 'image', 'Save the picture') + '</div></div></section>' +
      '<section><h3>Titles</h3>' + [0, 1, 2].map(function (i) { return '<div class="kt-t"><input type="text" data-kt-title="' + i + '" maxlength="160" aria-label="Title ' + (i + 1) + '" value="' + esc(K.titles[i] || '') + '">' + btn('data-kt-copy="' + i + '" aria-label="Copy title ' + (i + 1) + '"', 'copy', '') + '</div>'; }).join('') + '</section>' +
      '<section><h3>Show notes</h3><textarea data-kt="notes" rows="12" maxlength="8000" aria-label="Show notes">' + esc(K.notes) + '</textarea><div class="ui-row">' + btn('data-kt-notes', 'copy', 'Copy') + btn('data-kt-txt', 'download', 'Save as text') + btn('data-kt-again', 'refresh', 'Start over from the captions', 'ghost') + '</div></section>' +
      '<section><h3>Reels <span class="muted" data-kt-n></span></h3><div class="kt-r" data-kt-r></div></section></div>' +
      '<div class="ui-row end">' + (o.M && RS.canExport() ? btn('data-kt-reels', 'download', 'Export the reels') + btn('data-kt-zip', 'download', 'Everything as one .zip', 'primary') : '') + '</div>', { wide: true, onclose: function () { save.flush(); } }), el = m.el, cv = el.querySelector('[data-kt-cv]');
    var save = RS.debounce(function () { P.settings = Object.assign({}, P.settings, { kit: { quote: K.quote, titles: K.titles, notes: K.notes, reels: K.reels } }); RS.db.updateProject(P.id, { settings: { kit: P.settings.kit } }).catch(function (e) { UI.toast('The kit wasn\'t saved: ' + e.message, 'error'); }); }, 700);
    function picture() { return RS.quoteImage(K.quote, RS.kit, line, sub); }
    var pic = RS.debounce(function () { picture().then(function (c) { cv.width = 432; cv.height = 540; cv.getContext('2d').drawImage(c, 0, 0, 432, 540); }); }, 120);
    function truth() { var ok = RS.verbatim(K.quote, words), n = el.querySelector('[data-kt-true]'); n.className = 'small ' + (ok ? 'kt-ok' : 'kt-no'); n.textContent = ok ? 'Word for word as it was said.' : 'Edited: this is no longer word for word what was said.'; }
    function reels() {
      var on = K.reels; el.querySelector('[data-kt-n]').textContent = '(' + clips().length + ' of 5)';
      el.querySelector('[data-kt-r]').innerHTML = P.clips.length ? P.clips.map(function (c, i) { var y = on.indexOf(c.id) >= 0; return '<label class="kt-reel"><input type="checkbox" data-kt-reel="' + esc(c.id) + '"' + (y ? ' checked' : '') + (!y && clips().length >= 5 ? ' disabled' : '') + '><span>#' + (i + 1) + ' ' + esc(c.title) + '</span><small>' + Math.round(c.end - c.start) + ' s</small></label>'; }).join('') : '<p class="muted">No clips yet. Find reels first, then five of them go into the kit.</p>';
    }
    function png() { return picture().then(function (c) { return new Promise(function (ok, no) { c.toBlob(function (b) { b ? ok(b) : no(new Error('The picture couldn\'t be made.')); }, 'image/png'); }); }); }
    function text(t) { return new Blob([t.replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }); }
    el.addEventListener('input', function (e) {
      var k = e.target.getAttribute('data-kt'), t = e.target.getAttribute('data-kt-title');
      if (k) { K[k] = e.target.value; if (k === 'quote') { truth(); pic(); } } else if (t != null) K.titles[+t] = e.target.value; else return;
      save();
    });
    el.addEventListener('change', function (e) { var id = e.target.getAttribute('data-kt-reel'); if (!id) return; K.reels = P.clips.map(function (c) { return c.id; }).filter(function (x) { return x === id ? e.target.checked : K.reels.indexOf(x) >= 0; }); reels(); save(); });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button'), name = RS.slug(P.title); if (!b) return;
      if (b.hasAttribute('data-kt-copy')) copy(K.titles[+b.getAttribute('data-kt-copy')] || '');
      else if (b.hasAttribute('data-kt-notes')) copy(K.notes);
      else if (b.hasAttribute('data-kt-txt')) RS.download(text(K.notes), name + '-show-notes.txt');
      else if (b.hasAttribute('data-kt-png')) UI.busy(b, png()).then(function (x) { RS.download(x, name + '-quote.png'); });
      else if (b.hasAttribute('data-kt-again')) { UI.confirm({ title: 'Start over?', text: 'Your changes to the quote, titles and notes are replaced.', ok: 'Start over' }).then(function (yes) { if (yes) { var r = K.reels; K = RS.kitFor(P, o.A); K.reels = r; el.querySelector('[data-kt="quote"]').value = K.quote; el.querySelector('[data-kt="notes"]').value = K.notes; el.querySelectorAll('[data-kt-title]').forEach(function (x, i) { x.value = K.titles[i] || ''; }); truth(); pic(); save(); } }); }
      else if (b.hasAttribute('data-kt-reels')) { if (clips().length) { m.close(); o.exportReels(clips()); } else UI.toast('Tick at least one reel.'); }
      else if (b.hasAttribute('data-kt-zip')) RS.gate('The episode kit as one .zip', false, function () {
        var rest = function (files) {
          return png().then(function (q) {
            files.push({ name: 'quote.png', blob: q }, { name: 'titles.txt', blob: text(K.titles.filter(Boolean).join('\n')) }, { name: 'show-notes.txt', blob: text(K.notes) });
            return RS.zip(files);
          }).then(function (z) { RS.download(z, name + '-kit.zip'); UI.toast('The kit is in your downloads: ' + UI.plural(files.length, 'file') + '.', 'ok'); });
        };
        save.flush();
        if (clips().length) { m.close(); o.exportReels(clips(), function (files) { return rest(files); }); } else UI.busy(b, rest([]));
      });
    });
    truth(); reels(); pic();
  };

  /* ------------------------------------------------------------------ follow the speaker in every clip */
  RS.followAll = function (o) {
    var list = o.P.clips.filter(function (c) { var s = RS.fullStyle(c.style); return !s.follow && s.layout !== 'split'; }), sig = { aborted: false }, made = 0, none = 0;
    if (!list.length) { UI.toast('Every clip follows the speaker already.'); return; }
    var m = UI.modal('<h2>Following the speaker</h2><p class="muted">In ' + UI.plural(list.length, 'clip') + '. You can change who is shown in each clip, under Look.</p><b data-fa-msg>Getting ready…</b><div class="rs-progress"><i data-fa-bar></i></div><div class="ui-row end"><button type="button" class="ui-btn" data-close>Stop</button></div>', { onclose: function () { sig.aborted = true; } });
    (async function () {
      for (var i = 0; i < list.length && !sig.aborted; i++) {
        var c = list[i], st = RS.fullStyle(c.style);
        try {
          await RS.follow.run(o.M, c, st, o.A, function (f, t) { m.el.querySelector('[data-fa-bar]').style.width = Math.round((i + f) / list.length * 100) + '%'; m.el.querySelector('[data-fa-msg]').textContent = (i + 1) + ' of ' + list.length + ': ' + t; }, sig);
          Object.assign(c, await RS.db.saveClip(c.id, { style: st })); made++;
        } catch (e) { if (e.cancelled) break; if (/No face/.test(e.message)) none++; else { m.close(); UI.toast(e.message, 'error'); break; } }
      }
      var said = UI.plural(made, 'clip') + (made === 1 ? ' follows' : ' follow') + ' the speaker now' + (none ? '. In ' + none + ' there was no face to follow' : '') + '.';
      m.close(); o.done(); UI.toast(said, made ? 'ok' : '');
    })();
  };

  /* ------------------------------------------------------------------ parts of the clip editor */
  RS.clipExtras = function (x) {
    var P = x.P, C = x.C, F = RS.follow, shot = -1, run = null, X = {}, TINT = ['#FF3D8B', '#7B5CFF', '#22E6D0', '#FFB23D', '#C6F432', '#FF8FC1'];
    function scan() { var s = F.known(C.id); return s && s.id === x.st().fid ? s : null; }
    function hintOf(t) { return '<p class="ui-hint">' + t + '</p>'; }

    /* ---------- Look: the camera that follows the speaker */
    function side(sc, k, t) { var f = F.facesAt(sc, t), i = f.findIndex(function (y) { return y.k === k; }); return i < 0 ? 'out of the picture' : f.length < 2 ? 'the person' : i === 0 ? 'on the left' : i === f.length - 1 ? 'on the right' : 'in the middle'; }
    function live() { var st = x.st(); return (st.shots || []).map(function (q, i) { return { q: q, i: i, s: Math.max(q[0], C.start), e: Math.min(q[1], C.end) }; }).filter(function (y) { return y.e - y.s > 0.05; }); }
    X.follow = function () {
      var st = x.st(), sc = scan();
      if (st.layout === 'split') return hintOf('Following the speaker needs one picture: choose another layout than Split.');
      if (run) return '<div class="fo-run"><b data-fo-msg>Getting ready…</b><div class="rs-progress"><i data-fo-bar></i></div>' + btn('data-fo-stop', 'x', 'Stop', 'ghost') + '</div>';
      if (!st.follow) return '<div class="fo-start">' + btn('data-fo-go' + (x.M ? '' : ' disabled'), 'user', st.shots ? 'Follow the speaker again' : 'Follow the speaker', 'lime') + '<span class="small muted">Keeps whoever is talking in the picture, by their face and lips. On this device.</span></div>';
      var list = live(), h = '<div class="fo"><div class="fo-top"><b>Following the speaker</b>' + btn('data-fo-off', '', 'Frame it by hand') + '</div>';
      if (list.length) h += '<div class="fo-strip" role="group" aria-label="Who is shown when">' + list.map(function (y) {
        var who = y.q[2] < 0 ? 'holding still' : sc ? side(sc, y.q[2], (y.s + y.e) / 2) : 'a person';
        return '<button type="button" data-fo-shot="' + y.i + '" class="' + (y.i === shot ? 'on' : '') + '" aria-pressed="' + (y.i === shot) + '" style="flex-grow:' + (y.e - y.s).toFixed(2) + ';--t:' + (y.q[2] < 0 ? 'var(--c-line)' : TINT[y.q[2] % 6]) + '" aria-label="' + RS.fmt(y.s - C.start, true) + ' to ' + RS.fmt(y.e - C.start, true) + ', ' + who + '" title="' + who + '"></button>'; }).join('') + '</div>';
      if (!sc) h += hintOf('The faces were found in another browser. The camera works as it is; to change who is shown, look again.') + btn('data-fo-go', 'refresh', 'Look again');
      else {
        var y = (st.shots || [])[shot];
        if (y) h += '<div class="fo-edit"><p><b>' + RS.fmt(Math.max(0, y[0] - C.start), true) + ' to ' + RS.fmt(Math.min(C.end, y[1]) - C.start, true) + '</b> shows</p><div class="fo-faces" data-fo-faces></div><div class="ui-row">' + btn('data-fo-hold', 'pause', 'Hold still', y[2] < 0 ? 'lime' : '') + btn('data-fo-split', 'scissors', 'Split at the playhead') + (shot > 0 ? btn('data-fo-join', '', 'Same as before it', 'ghost') : '') + '</div>' + hintOf('Drag the preview to shift the picture for this part only.') + '</div>';
        else h += hintOf('Tap a part to choose somebody else. Who is talking is a guess from lips and sound: a covered mouth, a laugh or two voices at once can fool it.');
        if (C.start < sc.s - 0.1 || C.end > sc.e + 0.1) h += '<p class="pj-mid"><span>The clip got longer than what was looked at.</span>' + btn('data-fo-go', 'refresh', 'Look again') + '</p>';
      }
      return h + '</div>';
    };
    X.after = function () {   // the little faces, once the panel is on the page
      var box = document.querySelector('[data-fo-faces]'), sc = scan(), y = (x.st().shots || [])[shot]; if (!box || !sc || !y || !x.M) return;
      var v = x.M.el, t = v.currentTime, f = F.facesAt(sc, t); if (t < y[0] || t > y[1]) return;
      box.innerHTML = f.map(function (q) { return '<button type="button" class="fo-face' + (q.k === y[2] ? ' on' : '') + '" aria-pressed="' + (q.k === y[2]) + '" data-fo-face="' + q.k + '"><canvas width="96" height="96"></canvas>' + (f.length < 2 ? 'This person' : side(sc, q.k, t).replace(/^./, function (c) { return c.toUpperCase(); })) + '</button>'; }).join('') || '<span class="muted">No face here</span>';
      box.querySelectorAll('canvas').forEach(function (c, i) { var h = f[i].h * v.videoHeight * 1.5; try { c.getContext('2d').drawImage(v, f[i].x * v.videoWidth - h / 2, f[i].y * v.videoHeight - h / 2, h, h, 0, 0, 96, 96); } catch (e) { console.warn(e); } });
    };
    function repath() { var st = x.st(), sc = scan(); if (sc) { delete sc.key; st.cam = F.path(sc, st.shots, st, x.M); } x.set('cam', st.cam, true); }
    function goShot(i) { shot = i; var q = x.st().shots[i]; if (x.player()) { x.player().pause(); var t = (Math.max(q[0], C.start) + Math.min(q[1], C.end)) / 2, now = x.M.el.currentTime; (now >= q[0] && now <= q[1] ? Promise.resolve() : x.player().seekSrc(t)).then(x.redraw); } else x.redraw(); }
    X.following = function () { return !!x.st().follow; };
    /* Dragging the preview: the part under the playhead moves. d = [x, y] in shares of the video's width and height. */
    X.dragFrom = function () { var st = x.st(), sc = scan(), t = x.M.el.currentTime, i = (st.shots || []).findIndex(function (q) { return t >= q[0] && t <= q[1]; }); return sc && i >= 0 ? { i: i, x: st.shots[i][3], y: st.shots[i][4] } : null; };
    X.drag = function (from, dx, dy) {
      var st = x.st(), q = st.shots[from.i], lo = q[2] < 0 ? 0 : -0.5, hi = q[2] < 0 ? 1 : 0.5;
      q[3] = +RS.clamp(from.x - dx, lo, hi).toFixed(4); q[4] = +RS.clamp(from.y - dy, lo, hi).toFixed(4); shot = from.i;
      st.cam = F.path(scan(), st.shots, st, x.M); x.set('cam', st.cam);
    };

    /* ---------- Cut: open with a line from later on */
    var picks = [];
    X.hook = function () {
      var st = x.st(), hk = st.hookCut, ws = x.words(); picks = RS.hooks(ws, C, x.A(), st.cuts);
      var h = '<div class="ce-sec hk"><h4>Open with a line from later on</h4>';
      if (hk) {
        var inside = hk[0] >= C.start - 0.01 && hk[1] <= C.end + 0.01, txt = RS.wordsIn(ws, hk[0] + 0.05, hk[1] - 0.05).map(function (w) { return w[2]; }).join(' ');
        return h + '<div class="hk-on"><q>' + esc(txt) + '</q><p class="small muted">' + (inside ? 'Plays first (' + x.plan().leadOut.toFixed(1) + ' s) and again at its own moment, ' + RS.fmt(hk[0] - C.start, true) + ' into the clip.' : 'This line is outside the clip now, so it isn\'t played.') + '</p><div class="ui-row">' + (inside && x.M ? btn('data-hk-hear', 'play', 'Play the start') : '') + btn('data-hk-off', 'x', 'Start normally', 'ghost') + '</div></div></div>';
      }
      if (!picks.length) return h + hintOf('No line in the later part of this clip works on its own. A line is only offered when it is a whole sentence, doesn\'t start with words like “and” or “that”, and isn\'t taken back right after.') + '</div>';
      return h + '<ul class="hk-list">' + picks.map(function (p, i) { return '<li><q>' + esc(p.text) + '</q><p class="small muted">' + RS.fmt(p.s - C.start, true) + '. ' + esc(p.why.join('. ')) + '.</p><div class="ui-row">' + (x.M ? btn('data-hk-try="' + i + '"', 'play', 'Try it') : '') + btn('data-hk-use="' + i + '"', 'check', 'Use it') + '</div></li>'; }).join('') + '</ul>' + hintOf('The line is played first; the clip follows whole, so what you said keeps its meaning.') + '</div>';
    };
    function styled(over) { return RS.plan(Object.assign({}, C, { style: Object.assign({}, x.st(), over) }), x.words(), x.A(), P.transcript && P.transcript.tr); }
    function shiftLayers(d) { (x.st().layers || []).forEach(function (L) { if (L.all || L.at != null) return; L.s = +Math.max(0, L.s + d).toFixed(2); L.e = +Math.max(0.3, L.e + d).toFixed(2); }); }
    function setHook(v) { var was = x.plan().leadOut; x.st().hookCut = v; shiftLayers(styled({}).leadOut - was); x.set('hookCut', v, true); }

    /* ---------- Cut: listen to every join */
    function joins() {
      var plan = x.plan(), out = [];
      for (var i = plan.lead + 1; i < plan.segs.length; i++) out.push({ i: i, a: plan.segs[i - 1][1], b: plan.segs[i][0], at: RS.partToOut(plan, i, plan.segs[i][0]) });
      return out;
    }
    X.joins = function () {
      var st = x.st(), list = joins(); if (!list.length || !x.M) return '';
      return '<details class="ce-sec jn"' + (X.jnOpen ? ' open' : '') + ' data-jn><summary><b>Listen to the joins (' + list.length + ')</b></summary><ul>' + list.map(function (j, n) {
        var ws = x.words().filter(function (w) { var c = (w[0] + w[1]) / 2; return c >= j.a && c < j.b; }).map(function (w) { return w[2]; }).join(' '), own = (st.cuts || []).some(function (c) { return c[0] < j.b && c[1] > j.a; });
        return '<li><span><b>' + RS.fmt(j.at, true) + '</b> ' + (ws ? 'without “' + esc(ws.length > 60 ? ws.slice(0, 57) + '…' : ws) + '”' : own ? 'a sound of ' + (j.b - j.a).toFixed(1) + ' s' : 'a pause of ' + (j.b - j.a).toFixed(1) + ' s') + '</span><span class="ui-row">' + btn('data-jn-before="' + n + '"', 'play', 'Before') + btn('data-jn-after="' + n + '"', 'play', 'After') + (own ? btn('data-jn-back="' + n + '"', 'refresh', 'Bring back', 'ghost') : '') + '</span></li>'; }).join('') + '</ul></details>';
    };
    function without(i) {   // the same reel with one join healed
      var plan = x.plan(), segs = plan.segs.map(function (s) { return s.slice(); }); segs[i - 1][1] = segs[i][1]; segs.splice(i, 1);
      var len = segs.reduce(function (a, s) { return a + s[1] - s[0]; }, 0), ws = x.words(), gap = [plan.segs[i - 1][1], plan.segs[i][0]], cuts = (plan.st.cuts || []).filter(function (c) { return c[1] <= gap[0] || c[0] >= gap[1]; });
      return Object.assign({}, plan, { segs: segs, body: segs.slice(plan.lead), srcLen: len, outDur: len / plan.st.speed, joins: [], cues: plan.lang ? plan.cues : plan.st.captions ? RS.cues(RS.keptWords(ws, cuts), C.start, C.end, plan.st.capWords) : [] });
    }

    /* ---------- Captions: other languages */
    function tr() { return P.transcript && P.transcript.tr || {}; }
    function mine(lines) { return lines.filter(function (l) { var c = (l[0] + l[1]) / 2; return c >= C.start && c <= C.end; }); }
    X.state = function (lang) { var l = mine(tr()[lang].lines); return { n: l.length, empty: l.filter(function (y) { return !y[3]; }).length, open: l.filter(function (y) { return y[3] && !y[4]; }).length }; };
    X.note = function (lang) { var s = X.state(lang), t = []; if (s.empty) t.push(UI.plural(s.empty, 'line') + ' not translated, shown as said'); if (s.open) t.push(UI.plural(s.open, 'line') + ' not checked'); return t.length ? t.join(', ') : 'Every line is checked'; };
    X.langs = function () {
      var st = x.st(), have = Object.keys(tr()); if (!x.words().length) return '';
      return '<div class="ce-sec"><h4>Language on the reel</h4><div class="rs-chips"><button type="button" class="rs-chip' + (st.capLang && tr()[st.capLang] ? '' : ' on') + '" data-tr-lang="">As spoken</button>' + have.map(function (k) { return '<button type="button" class="rs-chip' + (st.capLang === k ? ' on' : '') + '" data-tr-lang="' + esc(k) + '">' + esc(RS.tr.name(k)) + '</button>'; }).join('') +
        (have.length < 4 ? '<select class="tr-add" data-tr-add aria-label="Add a language"><option value="">Add a language…</option>' + RS.tr.LANGS.filter(function (l) { return have.indexOf(l[0]) < 0; }).map(function (l) { return '<option value="' + l[0] + '">' + l[1] + '</option>'; }).join('') + '</select>' : '') + '</div>' +
        (st.capLang && tr()[st.capLang] ? '<p class="tr-state"><span>' + X.note(st.capLang) + '.</span>' + btn('data-tr-edit', 'edit', 'Edit the ' + esc(RS.tr.name(st.capLang))) + '</p>' + (st.cuts && st.cuts.length ? hintOf('You cut words out of this reel. The translation doesn\'t know that: check that its lines still match.') : '') : '') + '</div>';
    };
    function trModal(lang) {
      var T = tr()[lang], all = T.lines, name = RS.tr.name(lang), rtl = RS.tr.rtl(lang), whole = false, stop = { aborted: false }, dirty = false, from = P.transcript.lang || 'en';
      var m = UI.modal('<h2>Captions in ' + esc(name) + '</h2><p class="muted">Each line keeps the time of the line that was said. Tick a line once somebody who reads ' + esc(name) + ' has checked it.</p>' +
        '<div class="tr-bar"><label class="rs-switch"><span>The whole video, not only this clip</span><input type="checkbox" data-tr-all></label><span data-tr-auto></span></div>' +
        '<details class="tr-paste"><summary><b>Use a translator you like</b></summary><ol><li>' + btn('data-tr-copy', 'copy', 'Copy the lines') + ' They have numbers in front: leave those in.</li><li>Translate them anywhere, then paste the result here.</li></ol><textarea data-tr-text rows="5" aria-label="Translated lines"' + (rtl ? ' dir="rtl"' : '') + '></textarea><div class="ui-row">' + btn('data-tr-fill', 'check', 'Put them on the lines', 'primary') + '</div></details>' +
        '<div class="tr-lines" data-tr-lines></div><div class="ui-row end">' + btn('data-tr-del', 'trash', 'Remove ' + esc(name), 'danger') + '<span class="ui-spacer"></span><button type="button" class="ui-btn primary" data-close>Done</button></div>', { wide: true, onclose: function () { stop.aborted = true; if (dirty) x.saveWords(); x.set('capLang', x.st().capLang, true); } }), el = m.el;
      function rows() { return whole ? all : mine(all); }
      function draw() {
        el.querySelector('[data-tr-lines]').innerHTML = rows().map(function (l, i) { return '<div class="tr-line" data-i="' + i + '"><p><small>' + (i + 1) + '</small> ' + esc(l[2]) + '</p><input type="text" value="' + esc(l[3]) + '" maxlength="300" aria-label="Line ' + (i + 1) + ' in ' + esc(name) + '"' + (rtl ? ' dir="rtl"' : '') + ' lang="' + lang + '"><label class="tr-ok"><input type="checkbox"' + (l[4] ? ' checked' : '') + (l[3] ? '' : ' disabled') + '> Checked</label></div>'; }).join('') || '<p class="muted">No captions in this clip.</p>';
      }
      function changed() { dirty = true; x.replan(); if (x.player()) x.player().draw(); }
      RS.tr.canAuto(from, lang).then(function (a) {
        el.querySelector('[data-tr-auto]').innerHTML = a === 'none' || a === 'unavailable' ? '<span class="small muted">' + (a === 'none' ? 'This browser has no translator of its own (Chrome and Edge on a computer do).' : 'This browser\'s translator doesn\'t know this pair of languages.') + '</span>' : btn('data-tr-run', 'wand', 'Translate the empty lines here', 'lime') + '<span class="small muted" data-tr-prog>By your browser, on this computer. Check every line.</span>';
      });
      el.addEventListener('input', function (e) { var r = e.target.closest('.tr-line'); if (!r || e.target.type === 'checkbox') return; var l = rows()[+r.getAttribute('data-i')], ok = r.querySelector('[type=checkbox]'); l[3] = e.target.value.trim(); if (!l[3]) l[4] = 0; ok.disabled = !l[3]; if (!l[3]) ok.checked = false; changed(); });
      el.addEventListener('change', function (e) {
        if (e.target.matches('[data-tr-all]')) { whole = e.target.checked; draw(); return; }
        var r = e.target.closest('.tr-line'); if (r && e.target.type === 'checkbox') { rows()[+r.getAttribute('data-i')][4] = e.target.checked ? 1 : 0; dirty = true; }
      });
      el.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b.hasAttribute('data-tr-copy')) copy(RS.tr.sheet(rows()), 'Copied ' + UI.plural(rows().length, 'line'));
        else if (b.hasAttribute('data-tr-fill')) {
          var got = RS.tr.parse(el.querySelector('[data-tr-text]').value, rows().length); if (got.error) { UI.toast(got.error, 'error'); return; }
          var n = 0; Object.keys(got.got).forEach(function (k) { var l = rows()[k]; if (l[3] !== got.got[k]) { l[3] = got.got[k]; l[4] = 0; } n++; });
          changed(); draw(); el.querySelector('[data-tr-text]').value = ''; el.querySelector('.tr-paste').open = false; UI.toast(n === rows().length ? 'All ' + n + ' lines are in. Check them now.' : n + ' of ' + rows().length + ' lines are in. The others were left as they are.', 'ok');
        } else if (b.hasAttribute('data-tr-run')) {
          var todo = rows().filter(function (l) { return !l[3]; }), pr = el.querySelector('[data-tr-prog]'); if (!todo.length) { UI.toast('There are no empty lines.'); return; }
          UI.busy(b, RS.tr.auto(from, lang, todo.map(function (l) { return l[2]; }), function (f, t) { pr.textContent = t; }, stop).then(function (out) { out.forEach(function (t, i) { todo[i][3] = String(t).slice(0, 300); todo[i][4] = 0; }); changed(); draw(); pr.textContent = 'Done. Now check every line.'; }, function (er) { pr.textContent = 'The browser\'s translator didn\'t work: ' + er.message; }));
        } else if (b.hasAttribute('data-tr-del')) UI.confirm({ title: 'Remove ' + name + '?', text: 'The translated lines of the whole video are deleted.', ok: 'Remove', danger: true }).then(function (yes) { if (!yes) return; delete P.transcript.tr[lang]; if (!Object.keys(P.transcript.tr).length) delete P.transcript.tr; x.st().capLang = ''; dirty = true; m.close(); });
      });
      draw();
    }

    /* ---------- clicks */
    X.click = function (t) {
      var b, st = x.st();
      if (!(b = t.closest('button'))) return false;
      function a(n) { return b.getAttribute(n); }
      if (b.hasAttribute('data-fo-go')) {
        run = { aborted: false }; shot = -1; if (x.player()) x.player().pause(); x.redraw();
        var got = Object.assign({}, st);   // the look can change while this runs: only the camera is put into it afterwards
        F.run(x.M, C, got, x.A(), function (f, msg) { var bar = document.querySelector('[data-fo-bar]'), ms = document.querySelector('[data-fo-msg]'); if (bar) { bar.style.width = Math.round(f * 100) + '%'; ms.textContent = msg; } }, run)
          .then(function (sc) { run = null; var now = x.st(); ['follow', 'fid', 'shots', 'layout'].forEach(function (k) { now[k] = got[k]; }); x.set('cam', got.cam, true); UI.toast(sc.tracks.length > 1 && live().length > 1 ? 'Done. The picture changes ' + UI.plural(live().length - 1, 'time') + ' in this clip.' : 'Done. The picture follows the face now.', 'ok'); },
            function (e) { run = null; x.redraw(); if (!e.cancelled) UI.toast(e.message, 'error'); });
      } else if (b.hasAttribute('data-fo-stop')) run.aborted = true;
      else if (b.hasAttribute('data-fo-off')) { var now = st.cam && RS.camAt(st.cam, x.M ? x.M.el.currentTime : C.start), v = F.view(st, x.M || P); if (now) { var f = [0, 1].map(function (i) { return v[i] < 0.999 ? +RS.clamp((now[i] - v[i] / 2) / (1 - v[i]), 0, 1).toFixed(3) : 0.5; }); st.fx = f[0]; st.fy = f[1]; } x.set('follow', false, true); }
      else if (a('data-fo-shot')) { if (+a('data-fo-shot') === shot) { shot = -1; x.redraw(); } else goShot(+a('data-fo-shot')); }
      else if (a('data-fo-face')) { st.shots[shot][2] = +a('data-fo-face'); st.shots[shot][3] = st.shots[shot][4] = 0; repath(); }
      else if (b.hasAttribute('data-fo-hold')) { var c = RS.camAt(st.cam, x.M.el.currentTime); st.shots[shot] = [st.shots[shot][0], st.shots[shot][1], -1, c[0], c[1]]; repath(); }
      else if (b.hasAttribute('data-fo-split')) { var tt = +x.M.el.currentTime.toFixed(3), q = st.shots[shot]; if (tt < q[0] + 0.4 || tt > q[1] - 0.4) { UI.toast('Move the playhead further into this part first.'); return true; } st.shots.splice(shot + 1, 0, [tt, q[1], q[2], q[3], q[4]]); q[1] = tt; shot++; repath(); }
      else if (b.hasAttribute('data-fo-join')) { st.shots[shot - 1][1] = st.shots[shot][1]; st.shots.splice(shot, 1); shot--; repath(); }
      else if (a('data-hk-try')) { var p = picks[+a('data-hk-try')], pl = styled({ hookCut: [p.s, p.e] }); x.retry(pl, 0, pl.leadOut + 3); }
      else if (a('data-hk-use')) { var u = picks[+a('data-hk-use')]; setHook([u.s, u.e]); UI.toast('The reel now opens with that line.', 'ok'); }
      else if (b.hasAttribute('data-hk-off')) setHook(null);
      else if (b.hasAttribute('data-hk-hear')) x.player().playOut(0, x.plan().leadOut + 3);
      else if (a('data-jn-after')) { var j = joins()[+a('data-jn-after')]; x.player().playOut(Math.max(0, j.at - 1.4), j.at + 1.6); }
      else if (a('data-jn-before')) { var k = joins()[+a('data-jn-before')]; x.retry(without(k.i), Math.max(0, k.at - 1.4), k.at + (k.b - k.a) / x.plan().st.speed + 1.6); }
      else if (a('data-jn-back')) { var g = joins()[+a('data-jn-back')]; X.jnOpen = true; x.set('cuts', st.cuts.filter(function (y) { return y[1] <= g.a + 0.001 || y[0] >= g.b - 0.001; }), true); }
      else if (b.hasAttribute('data-tr-lang')) x.set('capLang', a('data-tr-lang'), true);
      else if (b.hasAttribute('data-tr-edit')) trModal(st.capLang);
      else return false;
      return true;
    };
    X.change = function (t) {
      if (!t.matches('[data-tr-add]') || !t.value) return false;
      var k = t.value; P.transcript.tr = P.transcript.tr || {}; P.transcript.tr[k] = { lines: RS.tr.lines(x.words()) }; x.st().captions = true; x.set('capLang', k, true); x.saveWords(); trModal(k); return true;
    };
    X.destroy = function () { if (run) run.aborted = true; };
    F.remember(C.id).then(function (s) { if (s && x.st().follow) { x.replan(); x.redraw(); } });
    return X;
  };
})();
