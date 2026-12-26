/* rs-net.js: what leaves this computer, counted. Loaded before everything else, so that nothing is sent unseen.
   It wraps the four ways a page can send something (fetch, XMLHttpRequest, WebSocket, sendBeacon) and adds up the contents
   before they go out. Pictures, sound and video count as `media`: files, raw data and pictures written as text (data:image/...).
   Raw data that doesn't say what it is counts as media too: rather too strict than too kind.
     RSNET.media / .total / .hosts     bytes sent since this page was opened
     RSNET.kinds                       the edits saved in an account, by kind (rs-kit.js calls RSNET.saved for each server call)
     RSNET.inn                         what was downloaded, by address (the browser's own list, plus the caption worker's)
     RS.netModal(video)                the page's own report; [data-net] elements open it and show the counter
   Not visible to a page, so not counted: the address line and headers every web request has (about 1 KB each). */
(function () {
  'use strict';
  var N = window.RSNET = { since: Date.now(), media: 0, total: 0, unknown: 0, hosts: {}, kinds: {}, inn: {} };
  var enc = new TextEncoder(), PIC = /data:(?:image|video|audio)\/[^"'\s)]*/g;

  function measure(b) {   // -> [bytes, of which media]
    if (b == null) return [0, 0];
    if (typeof b === 'string') {
      var pics = b.length > 200 && b.indexOf('data:') >= 0 ? b.match(PIC) : null;
      return [enc.encode(b).length, pics ? pics.reduce(function (a, x) { return a + x.length; }, 0) : 0];
    }
    if (b instanceof Blob) return [b.size, /^(text\/|application\/json)/.test(b.type) ? 0 : b.size];
    if (b instanceof ArrayBuffer) return [b.byteLength, b.byteLength];
    if (ArrayBuffer.isView(b)) return [b.byteLength, b.byteLength];
    if (b instanceof URLSearchParams) return measure(b.toString());
    if (b instanceof FormData) { var t = [0, 0]; b.forEach(function (v, k) { var x = measure(v); t[0] += x[0] + k.length; t[1] += x[1]; }); return t; }
    if (window.Document && b instanceof Document) return measure(new XMLSerializer().serializeToString(b));
    N.unknown++;   // a stream: its size can't be known beforehand
    return [0, 0];
  }
  function host(url) { try { return new URL(String(url), location.href).host || location.host; } catch (e) { return location.host; } }
  function sent(url, body) {
    var x = measure(body); if (!x[0]) return;
    var h = host(url), o = N.hosts[h] || (N.hosts[h] = { bytes: 0, media: 0, times: 0 });
    o.bytes += x[0]; o.media += x[1]; o.times++; N.total += x[0]; N.media += x[1];
  }
  N.sent = sent;
  function wrap(obj, name, before) {
    var old = obj && obj[name]; if (!old) return;
    obj[name] = function () { try { before.apply(this, arguments); } catch (e) { N.unknown++; } return old.apply(this, arguments); };
  }
  wrap(window, 'fetch', function (input, init) {
    if (init && init.body != null) sent(input && input.url || input, init.body);
    else if (window.Request && input instanceof Request && input.body) input.clone().arrayBuffer().then(function (b) { sent(input.url, /json|text|urlencoded/.test(input.headers.get('content-type') || '') ? new TextDecoder().decode(b) : b); }, function () { N.unknown++; });
  });
  if (window.XMLHttpRequest) {
    wrap(XMLHttpRequest.prototype, 'open', function (m, url) { this.__rsUrl = url; });
    wrap(XMLHttpRequest.prototype, 'send', function (b) { sent(this.__rsUrl, b); });
  }
  if (window.WebSocket) wrap(WebSocket.prototype, 'send', function (b) { sent(this.url.replace(/^ws/, 'http'), b); });
  if (navigator.sendBeacon) { var sb = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = function (u, b) { sent(u, b); return sb(u, b); }; }
  if (window.RTCDataChannel) wrap(RTCDataChannel.prototype, 'send', function (b) { sent('https://another-computer/', b); });

  /* What the account keeps, by kind. `args` is what the editors hand to the server. */
  var KIND = { project_create: 'details', project_update: 'details', clips_add: 'clips', clip_save: 'clips', brand_save: 'look', template_publish: 'look', projects_import: 'import', show_create: 'shows', show_save: 'shows', project_show: 'shows' };
  N.saved = function (fn, args) {
    var k = KIND[fn]; if (!k) return;
    if (fn === 'project_update' && args[1] && args[1].transcript) k = 'words';
    if (fn === 'project_create' && args[1]) { add('words', args[1]); args = [args[0]]; }
    add(k, args);
  };
  function add(k, v) { N.kinds[k] = (N.kinds[k] || 0) + enc.encode(JSON.stringify(v) || '').length; }

  /* Downloads. Another site only tells a page the size of its files if it chooses to. */
  function came(url, size) { var o = N.inn[url] || (N.inn[url] = { size: 0, times: 0 }); o.times++; if (size) o.size += size; }
  N.came = came;
  try {
    new PerformanceObserver(function (l) {
      l.getEntries().forEach(function (e) { if (/^http/.test(e.name)) came(e.name.split('?')[0], e.transferSize > 300 ? e.transferSize : 0); });
    }).observe({ type: 'resource', buffered: true });
  } catch (e) { N.noList = true; }

  /* ------------------------------------------------------------------ the report */
  function kb(b) { return !b ? '0 KB' : b < 1e3 ? b + ' bytes' : b < 1e6 ? (b / 1e3).toFixed(b < 1e4 ? 1 : 0) + ' KB' : (b / 1e6).toFixed(1) + ' MB'; }
  N.kb = kb;
  function pill() { return N.media ? kb(N.media) + ' of media sent' : '0 MB of video uploaded'; }
  N.pill = function () { return '<button type="button" class="rs-lock nt-pill" data-net title="See what this page has sent">' + UI.icon('lock') + '<span data-net-n>' + pill() + '</span></button>'; };
  setInterval(function () { document.querySelectorAll('[data-net-n]').forEach(function (el) { var t = pill(); if (el.textContent !== t) el.textContent = t; }); }, 1500);

  var KINDS = [['words', 'Captions, as text'], ['clips', 'Clip times, looks and post texts'], ['details', 'The video\'s name, length and size'], ['look', 'Your brand kit and looks'], ['shows', 'Shows and their names list'], ['import', 'Projects moved into your account']];
  var SITES = [[/huggingface|hf\.co/, 'Caption model (once, then kept)'], [/mediapipe-models|storage\.googleapis/, 'Face or person model (once)'], [/jsdelivr/, 'Code that runs those models'], [/gstatic|googleapis/, 'Fonts'], [/prepsto/, 'Feedback button'], [/youtube|ytimg/, 'YouTube player (after you press play)']];
  window.RS = window.RS || {};
  window.RS.netModal = function (video) {
    var esc = UI.esc, m = UI.modal('<div data-nt></div>', { wide: true, onclose: function () { clearInterval(tick); } }), box = m.el.querySelector('[data-nt]');
    function row(a, b, cls) { return '<div' + (cls ? ' class="' + cls + '"' : '') + '><dt>' + esc(a) + '</dt><dd>' + esc(b) + '</dd></div>'; }
    function draw() {
      var saved = 0, kinds = KINDS.filter(function (k) { return N.kinds[k[0]]; }).map(function (k) { saved += N.kinds[k[0]]; return row(k[1], kb(N.kinds[k[0]])); }).join('');
      var hosts = Object.keys(N.hosts).sort(function (a, b) { return N.hosts[b].bytes - N.hosts[a].bytes; });
      var inn = {}; Object.keys(N.inn).forEach(function (u) {
        var h = host(u), l = h === location.host ? 'Reelstuber itself' : (SITES.filter(function (s) { return s[0].test(u); })[0] || [0, h])[1], o = inn[l] || (inn[l] = { size: 0, hidden: 0, hosts: {} });
        o.size += N.inn[u].size; if (!N.inn[u].size) o.hidden++; if (h !== location.host) o.hosts[h] = 1;
      });
      box.innerHTML = '<h2>What left this computer</h2><p class="muted">Counted by this page since you opened it at ' + new Date(N.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.</p>' +
        '<div class="nt-big"><b>' + (N.media ? kb(N.media) : '0 MB') + '</b><span>of video, pictures or sound sent' + (video ? '<br>Your video: ' + RS.size(video.size) + ', read on this device' : '') + '</span></div>' +
        (N.media ? '<p class="nt-warn">Something with pictures, sound or raw data was sent. See which site below, and tell us with Submit feedback: your video should never be in it.</p>' : '') +
        '<div class="nt-cols"><section><h3>Sent out</h3><dl class="nt-dl">' + (kinds || row('Edits saved in an account', UI.me ? 'none yet' : 'none, you are not signed in')) + row('Everything, with sign-in and page traffic', kb(N.total), 'sum') + '</dl>' +
        '<p class="small muted">To: ' + (hosts.length ? hosts.map(function (h) { return esc(h) + ' (' + kb(N.hosts[h].bytes) + ')'; }).join(', ') : 'nobody') + '.' + (N.unknown ? ' ' + N.unknown + ' message(s) had a size this page can\'t read.' : '') + '</p></section>' +
        '<section><h3>Came in</h3><dl class="nt-dl">' + Object.keys(inn).sort(function (a, b) { return inn[b].size - inn[a].size; }).map(function (l) {
          var o = inn[l]; return row(l, o.size ? kb(o.size) + (o.hidden ? ' or more' : '') : 'size not told'); }).join('') + '</dl>' +
        '<p class="small muted">Models and code come to your video, not the other way round. Files the browser kept from last time count as nothing.</p></section></div>' +
        '<details class="nt-check"><summary>Check it yourself in the browser</summary><ol><li>Press F12 (Mac: Option + Command + I) and open <b>Network</b>. Tick <b>Preserve log</b>.</li>' +
        '<li>Reload this page, open your video and export a reel.</li><li>Click any line and open <b>Payload</b>: that is what was sent. For the line of type <b>websocket</b>, open <b>Messages</b>. You will find texts and times. You won\'t find your video.</li>' +
        '<li>Quicker: with a reel open, choose <b>Offline</b> in the same panel (or switch off your internet) and export. The reel still gets made.</li></ol>' +
        '<p class="small muted">This page can\'t see the address line and headers that every web request carries (about 1 KB each), so they are not in the count. Browser extensions are outside it too.</p></details>';
    }
    draw(); var open = false, tick = setInterval(function () { var d = box.querySelector('details'); open = d && d.open; if (!open) draw(); }, 2000);
  };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-net]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var c = RS.media && RS.media.cache || {}, id = decodeURIComponent((location.hash.split('/')[1] || ''));
    RS.netModal(c[id] || null);
  }, true);
})();
