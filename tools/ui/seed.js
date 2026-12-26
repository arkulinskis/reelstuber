/* For screenshots of member pages: sign up a fresh account and add one item. Resolves to window.SEED.
   Extend it so every member page has something to show (the app's own main objects). */
(async function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(fn, what, ms) {
    const end = Date.now() + (ms || 30000);
    while (Date.now() < end) { try { const v = fn(); if (v) return v; } catch (e) {} await sleep(150); }
    throw new Error('timed out waiting for: ' + what);
  }
  const $ = (s) => document.querySelector(s), $$ = (s) => Array.from(document.querySelectorAll(s));
  function type(input, value) {
    input.focus(); input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  try {
    if (location.hash !== '#auth/signup') window.UI_READY = false;
    location.hash = '#auth/signup';
    await until(() => window.UI_READY && $$('.au-card input').length >= 3, 'sign-up');
    const inputs = $$('.au-card input[type=text], .au-card input[type=email], .au-card input[type=password]');
    type(inputs[0], 'Sam Rivera'); type(inputs[1], 'shots' + Date.now() + '@example.com'); type(inputs[2], 'Hb-' + Math.random().toString(36).slice(2) + '-Kq7');
    const tick = $('.au-card input[type=checkbox]'); if (tick && !tick.checked) tick.click();
    $$('.anvil-role-btn-block button').find((b) => /Create account/.test(b.textContent)).click();
    await until(() => location.hash === '#home' && window.UI_READY, 'home', 60000);
    // the sample project with its reels, three of them on the posting plan (server side, as a member)
    RS.startSample();
    await until(() => /^#project\//.test(location.hash) && window.UI_READY && $('.ui-main video, .ui-main canvas'), 'sample project', 90000);
    const pid = decodeURIComponent(location.hash.split('/')[1]);
    await until(() => $('[data-clip]'), 'reels found', 90000);
    const p = await RS.db.project(pid), day = (n) => new Date(Date.now() + n * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10) + 'T18:00';
    for (let i = 0; i < Math.min(5, p.clips.length); i++) await RS.db.saveClip(p.clips[i].id, i < 3 ? { status: 'ready', post: { at: day(i), caption: 'Snack time', hashtags: '#snacks' } } : { status: 'ready' });
    // a show with its own look and a names list, the sample project in it, one reel exported
    const sh = await RS.db.showCreate('Snack Talks');
    await RS.db.showSave(sh.id, { words: [{ f: 'reel stuber', r: 'Reelstuber' }, { f: 'zoe', r: 'Zoé' }] });
    await RS.db.projectShow(pid, sh.id);
    await RS.db.logExport(p.clips[p.clips.length - 1].id, { seconds: 21.4, format: 'mp4' });
    window.SEED = { show: '#show/' + encodeURIComponent(sh.id), brand: '#brand/' + encodeURIComponent(sh.id), home: '#home', project: '#project/' + encodeURIComponent(pid), clip: '#clip/' + encodeURIComponent(pid) + '/' + encodeURIComponent(p.clips[0].id) };
    return window.SEED;
  } catch (e) {
    return { error: String(e && e.message || e) };
  }
})();
