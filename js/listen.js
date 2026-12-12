/* Listen: read-aloud player with playlists and a voice picker. Self-contained and app-agnostic.
 * Android app → native TTS plugin (@capacitor-community/text-to-speech); web → speechSynthesis.
 * An app calls Listen.init({ app, items, currentId, open, root }):
 *   items()     ordered [{ id, title, group }] of everything that can be read
 *   currentId() id of the item on screen, or null
 *   open(id)    navigate to that item (may render asynchronously)
 *   root()      element holding the rendered text of the item on screen, or null while loading
 */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const RATES = [0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];
  const STYLES = [["Smooth", 0.95, 1], ["Calm", 0.85, 0.95], ["Deep", 0.95, 0.8], ["Bright", 1.05, 1.15], ["Revision", 1.5, 1]];
  const SAMPLE = "This is how I will sound. A request reaches the load balancer, then the service, then the cache.";

  let cfg = null, KEY = "lx.v1", S = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

  // ---------- engine ----------
  const nativeTTS = () => (window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.TextToSpeech : null);
  const supported = () => !!nativeTTS() || "speechSynthesis" in window;

  // Gender of Google TTS voices on Android by voice code (the API does not report gender).
  const GENDER = {
    "en-in-x-ena": "f", "en-in-x-enc": "f", "en-in-x-end": "m", "en-in-x-ene": "m",
    "en-us-x-sfg": "f", "en-us-x-iob": "f", "en-us-x-iog": "f", "en-us-x-tpc": "f", "en-us-x-tpf": "f",
    "en-us-x-iol": "m", "en-us-x-iom": "m", "en-us-x-tpd": "m",
    "en-gb-x-gba": "f", "en-gb-x-gbc": "f", "en-gb-x-gbg": "f", "en-gb-x-gbb": "m", "en-gb-x-gbd": "m", "en-gb-x-rjs": "m",
    "en-au-x-aua": "f", "en-au-x-auc": "f", "en-au-x-aub": "m", "en-au-x-aud": "m",
    "hi-in-x-hia": "f", "hi-in-x-hic": "f", "hi-in-x-hid": "m", "hi-in-x-hie": "m"
  };
  const F_NAMES = /female|woman|zira|heera|neerja|swara|kalpana|lekha|veena|samantha|karen|moira|tessa|victoria|susan|hazel|catherine|fiona|kate|serena|aria|jenny|sonia|libby|natasha|clara|emma|ava|allison|ananya|aditi|raveena|kajal/i;
  const M_NAMES = /\bmale\b|\bman\b|ravi|prabhat|hemant|madhur|david|mark\b|daniel|rishi|alex\b|fred\b|george|james|guy\b|ryan|thomas|oliver|aaron|arthur|gordon|\btom\b|reed|kunal|aarav/i;
  const gender = (id, name) => GENDER[id.toLowerCase().replace(/-(local|network)$/, "")] || (F_NAMES.test(name) ? "f" : M_NAMES.test(name) ? "m" : "");
  const REGION = { "en-IN": "Indian English", "hi-IN": "Hindi voice, Indian accent", "en-GB": "British English", "en-US": "American English", "en-AU": "Australian English" };
  const rank = l => (l === "en-IN" ? 0 : l === "hi-IN" ? 1 : l === "en-GB" ? 2 : 3);

  let voiceCache = null;
  async function voices() {
    if (voiceCache?.length) return voiceCache;
    let raw = [];
    const n = nativeTTS();
    if (n) {
      try { raw = (await n.getSupportedVoices()).voices.map((v, idx) => ({ id: v.voiceURI, lang: (v.lang || "").replace("_", "-"), name: v.voiceURI, offline: v.localService, idx })); } catch {}
      const seen = new Map(); // Android lists most voices twice (-local / -network): keep one, offline first.
      for (const v of raw) { const b = v.id.replace(/-(local|network)$/, ""); const p = seen.get(b); if (!p || (!p.offline && v.offline)) seen.set(b, v); }
      raw = [...seen.values()];
    } else if ("speechSynthesis" in window) {
      const get = () => speechSynthesis.getVoices();
      let list = get();
      if (!list.length) list = await new Promise(r => { const t = setTimeout(() => r(get()), 1500); speechSynthesis.addEventListener?.("voiceschanged", () => { clearTimeout(t); r(get()); }, { once: true }); });
      raw = list.map(v => ({ id: v.voiceURI || v.name, lang: v.lang.replace("_", "-"), name: v.name, offline: v.localService, web: v }));
    }
    raw = raw.filter(v => v.lang?.startsWith("en") || v.lang === "hi-IN")
      .sort((a, b) => rank(a.lang) - rank(b.lang) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
    const count = {};
    voiceCache = raw.map(v => {
      const g = gender(v.id, v.name), k = v.lang + g; count[k] = (count[k] || 0) + 1;
      const nice = v.web ? v.name.replace(/^(Microsoft|Google|Apple)\s+/, "").replace(/\s*[-–(].*$/, "") : "";
      return { ...v, gender: g, region: REGION[v.lang] || v.lang, label: nice || `${g === "f" ? "Female" : g === "m" ? "Male" : "Voice"} ${count[k]}` };
    });
    return voiceCache;
  }
  async function voice(id) {
    const vs = await voices();
    return vs.find(v => v.id === (id || S.voice)) || vs.find(v => v.lang === "en-IN") || vs[0] || null;
  }

  // Sentence-sized chunks: nothing is ever queued in the engine, so pause takes effect at once.
  function chunks(text, max = 180) {
    const out = [];
    for (const sentence of text.match(/.+?(?:[.!?;](?=\s|$)|$)\s*/g) || [text]) {
      let rest = sentence.trim();
      while (rest.length > max) {
        let cut = rest.lastIndexOf(", ", max);
        if (cut < max / 3) cut = rest.lastIndexOf(" ", max);
        if (cut < 1) cut = max;
        out.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim();
      }
      if (rest) out.push(rest);
    }
    return out;
  }

  let gen = 0, keep = null, dog = 0, onRange = null, rangeHooked = false, busy = false;
  function cancel() {
    const my = ++gen; busy = false; keep = null; onRange = null; clearTimeout(dog);
    const n = nativeTTS();
    if (n) return void n.stop().catch(() => {});
    if (!("speechSynthesis" in window)) return;
    speechSynthesis.cancel();
    // Some Android browsers ignore the first cancel: repeat it if nothing new has started since.
    setTimeout(() => { if (my === gen && !busy) speechSynthesis.cancel(); }, 150);
  }
  // Speak exactly one chunk. on.boundary(charIndex) reports the word being spoken, for exact resume.
  async function speak(text, on = {}, voiceId) {
    cancel();
    const my = gen, v = await voice(voiceId);
    if (my !== gen) return;
    const n = nativeTTS(), rate = S.rate, pitch = S.pitch;
    let finished = false;
    const end = () => { if (my === gen && !finished) { finished = true; clearTimeout(dog); on.end?.(); } };
    const fail = e => { if (my === gen && !finished) { finished = true; clearTimeout(dog); on.error?.(e); } };
    const watch = () => { clearTimeout(dog); dog = setTimeout(end, 8000 + (text.length / (9 * rate)) * 1000); }; // some engines never report the end
    if (n) {
      if (!rangeHooked) { rangeHooked = true; Promise.resolve(n.addListener?.("onRangeStart", r => onRange?.(r.start))).catch(() => {}); }
      onRange = i => my === gen && on.boundary?.(i);
      watch();
      n.speak({ text, lang: v?.lang || "en-IN", voice: v?.idx, rate, pitch, queueStrategy: 0 }).then(end).catch(fail);
      return;
    }
    if (!("speechSynthesis" in window)) return fail(new Error("This browser cannot read aloud"));
    const u = new SpeechSynthesisUtterance(text);
    if (v?.web) u.voice = v.web;
    u.lang = v?.lang || "en-IN"; u.rate = rate; u.pitch = pitch;
    u.onend = end;
    u.onboundary = e => { if (my === gen) on.boundary?.(e.charIndex); };
    u.onerror = e => { if (!["interrupted", "canceled"].includes(e.error)) fail(new Error(e.error)); };
    keep = u; busy = true; watch();
    speechSynthesis.resume?.(); speechSynthesis.speak(u);
  }

  // ---------- turning a page into speakable text ----------
  const SKIP = "pre, .code, .mmd, .mermaid, .mermaid-wrap, svg, button, textarea, nav, .lx-skip, .copy, .tbl-hint, .vx, .outline, .pager, .done-box, .end, .end-actions, .refs, .notes-box, .path-ctx, .back, .byline, .actions, .chips";
  const BLOCK = "h1, h2, h3, h4, h5, p, li, tr, figcaption, .ct";
  function segments(root) {
    const out = [];
    for (const el of $$(BLOCK, root)) {
      if (el.closest(SKIP)) continue;
      if (el.parentElement.closest("p, li, tr") && root.contains(el.parentElement.closest("p, li, tr"))) continue;
      let text;
      if (el.tagName === "TR") {
        if (el.closest("thead")) continue;
        const head = $$("thead th", el.closest("table")).map(c => c.textContent.trim());
        text = [...el.cells].map((c, i) => (i && head[i] ? head[i] + ": " : "") + c.textContent.trim()).join(". ");
      } else {
        const c = el.cloneNode(true); $$(SKIP + ", ul, ol", c).forEach(x => x.remove()); text = c.textContent;
      }
      text = text.replace(/\s*(→|->|=>)\s*/g, " to ").replace(/[←↔]/g, " ").replace(/\s+/g, " ").trim();
      if (!/[\p{L}\p{N}]/u.test(text)) continue;
      out.push({ el, text: /[.!?:;]$/.test(text) ? text : text + "." });
    }
    return out;
  }

  // ---------- player ----------
  // Only one thing ever speaks: the reader (below) or an external source such as a video.
  const P = { queue: [], at: 0, segs: [], idx: 0, part: 0, pos: 0, playing: false, open: false, name: "", sleepAt: 0, sleepEnd: false, lock: null, follow: 0, token: 0 };
  let X = null; // external source shown in the dock: { title, sub, playing, progress, hidden, toggle, pause, prev, next, restart, goto, close }
  const item = id => cfg.items().find(x => x.id === id);
  const curItem = () => item(P.queue[P.at]);

  // Other tabs and sibling apps on the same site pause when this one starts.
  const channel = "BroadcastChannel" in window ? new BroadcastChannel("nk-audio") : null;
  const me = Math.random().toString(36).slice(2);
  if (channel) channel.onmessage = e => { if (e.data !== me) pauseAll(); };
  const announce = () => channel?.postMessage(me);

  async function loadTrack(id, token) {
    if (cfg.currentId() !== id) { cfg.open(id); await new Promise(r => setTimeout(r, 80)); } // let the router replace the old page
    for (let i = 0; i < 80; i++) { // wait (max ~12 s) for the page to render
      if (token !== P.token) return null;
      const root = cfg.currentId() === id && cfg.root();
      if (root) { const s = segments(root); if (s.length) return s; }
      await new Promise(r => setTimeout(r, 150));
    }
    return null;
  }

  // The reader takes the speaker from whatever had it.
  function claim() { if (X) { X.pause(); X = null; } hooks.onTakeover?.(); announce(); }

  async function playQueue(ids, at = 0, name = "", seg = 0) {
    if (!supported()) return toast("This browser cannot read aloud. Try Chrome, Edge or Safari.");
    ids = ids.filter(item);
    if (!ids.length) return toast("This playlist is empty");
    cancel(); claim();
    P.queue = ids; P.at = Math.max(0, Math.min(at, ids.length - 1)); P.name = name; P.open = true;
    await playTrack(seg);
  }

  async function playTrack(seg = 0) {
    cancel();
    const token = ++P.token, id = P.queue[P.at];
    P.playing = true; P.segs = []; P.idx = 0; P.part = 0; P.pos = 0; bar();
    const s = await loadTrack(id, token);
    if (token !== P.token) return; // paused or replaced while the page was loading
    if (!s) { pause(); return toast("Could not load this page"); }
    P.segs = s; start(seg === "here" ? Math.max(0, s.findIndex(x => x.el.getBoundingClientRect().bottom > 90)) : seg);
  }

  function start(i) {
    if (!P.segs.length) return playTrack(0);
    P.idx = Math.max(0, Math.min(i, P.segs.length - 1)); P.part = 0; P.pos = 0;
    claim(); P.playing = true; lock(); mark(); bar(); say();
  }

  // Speak the current chunk from the current character.
  function say() {
    const token = ++P.token, list = chunks(P.segs[P.idx].text), text = list[P.part];
    if (text === undefined) return nextSegment();
    const from = P.pos < text.length ? P.pos : 0;
    const live = () => token === P.token && P.playing;
    speak(text.slice(from), {
      boundary: i => { if (live()) P.pos = from + i; },
      end: () => { if (!live()) return; P.part++; P.pos = 0; P.part < list.length ? say() : nextSegment(); },
      error: e => { if (live()) { pause(); toast("Voice not available (" + e.message + "). Pick another voice."); } }
    });
  }

  function nextSegment() {
    P.idx++; P.part = 0; P.pos = 0;
    S.last = { id: P.queue[P.at], idx: P.idx, queue: P.queue, name: P.name }; save();
    if (P.sleepAt && Date.now() >= P.sleepAt) { P.sleepAt = 0; pause(); return toast("Sleep timer: paused"); }
    if (P.idx >= P.segs.length) return trackEnd();
    mark(); bar(); say();
  }

  function trackEnd() {
    if (P.sleepEnd) { P.sleepEnd = false; pause(); P.idx = 0; return toast("Sleep timer: stopped at the end of the page"); }
    if (S.repeat === "one") return start(0);
    step(1, true);
  }

  function step(d, auto) {
    let n = P.at + d;
    if (!auto && n >= P.queue.length) { // skipping past the end of the list carries on with the app's next page
      const all = cfg.items(), next = all[all.findIndex(x => x.id === P.queue[P.at]) + 1];
      if (next) P.queue = [...P.queue, next.id];
    }
    if (auto && S.shuffle && P.queue.length > 1) { do n = Math.floor(Math.random() * P.queue.length); while (n === P.at); }
    if (n >= P.queue.length) { if (S.repeat === "all") n = 0; else { pause(); return toast("Playlist finished"); } }
    if (n < 0) n = 0;
    P.at = n; claim(); playTrack(0);
  }

  // Keeps idx / part / pos, so resume continues from the same word.
  function pause() { P.token++; P.playing = false; cancel(); unlock(); bar(); }
  function stop() { pause(); P.open = false; P.segs = []; unmark(); bar(); }
  function resume() {
    if (!P.segs.length) return playTrack(0);
    if (P.idx >= P.segs.length) return start(0);
    claim(); P.playing = true; lock(); mark(); bar(); say();
  }

  function pauseAll() { X?.pause(); if (P.playing) pause(); }

  // Minimised, screen off or tab hidden.
  function leave() {
    if (X?.playing) X.pause();
    if (P.playing && !S.background) pause();
  }

  const unmark = () => $$(".lx-speaking").forEach(e => e.classList.remove("lx-speaking"));
  function mark() {
    unmark();
    let s = P.segs[P.idx];
    if (s && !s.el.isConnected && cfg.currentId() === P.queue[P.at] && cfg.root()) { P.segs = segments(cfg.root()); s = P.segs[P.idx]; }
    if (!s?.el.isConnected) return;
    s.el.classList.add("lx-speaking");
    if (document.visibilityState === "visible" && Date.now() > P.follow) s.el.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  ["touchmove", "wheel"].forEach(ev => addEventListener(ev, () => { if (P.playing) P.follow = Date.now() + 8000; }, { passive: true }));
  // Tap any paragraph of the page being read to continue from there.
  function onTapText(e) {
    if (!P.open || !P.segs.length || e.target.closest("a, button, input, label, summary, textarea, .lx-bar, .lx-sheet, .vx")) return;
    if (String(getSelection())) return;
    const i = P.segs.findIndex(s => s.el.isConnected && s.el.contains(e.target));
    if (i >= 0) { P.follow = 0; start(i); }
  }

  async function lock() { if (!P.lock) try { P.lock = await navigator.wakeLock?.request("screen"); P.lock?.addEventListener("release", () => (P.lock = null)); if (!P.playing) unlock(); } catch {} }
  function unlock() { try { P.lock?.release(); } catch {} P.lock = null; }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leave(); else if (P.playing) lock(); });
  addEventListener("pagehide", () => { pauseAll(); cancel(); });

  // ---------- UI ----------
  const I = {
    head: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
    play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
    prev: '<path d="M15 6l-6 6 6 6"/>', next: '<path d="M9 6l6 6-6 6"/>', skip: '<path d="M6 5l9 7-9 7z"/><path d="M18 5v14"/>',
    list: '<path d="M4 6h16M4 12h10M4 18h10"/><path d="M17 14l4 3-4 3z"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
  let tt;
  function toast(msg) {
    let t = $(".lx-toast"); if (!t) { t = document.createElement("div"); t.className = "lx-toast"; t.setAttribute("role", "status"); document.body.append(t); }
    t.textContent = msg; t.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("on"), 2600);
  }

  // ---------- dock ----------
  let barEl, fab, sheetEl;
  const EQ = '<span class="lx-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  function build() {
    barEl.innerHTML = `<div class="lx-prog"><i></i></div>
      <div class="lx-now"><button class="lx-art" data-a="goto" aria-label="Open the page being played">${EQ}</button>
        <button class="lx-info" data-a="goto"><b class="lx-title"></b><small class="lx-meta"></small></button>
        <button class="lx-main" data-a="toggle"></button>
        <button class="lx-x" data-a="close" aria-label="Stop and close">${icon("x")}</button></div>
      <div class="lx-ctrl"><button class="lx-chip" data-a="rate" aria-label="Speed"></button>
        <button data-a="prev" aria-label="Previous">${icon("prev")}</button>
        <button data-a="next" aria-label="Next">${icon("next")}</button>
        <button data-a="skip" aria-label="Next page">${icon("skip")}</button>
        <button class="lx-chip lx-voice" data-a="voice"></button>
        <button data-a="list" aria-label="Playlists">${icon("list")}</button></div>`;
  }

  // Updates the dock in place (no re-render), so buttons never vanish under a finger.
  function bar() {
    if (!barEl) return;
    const onPage = !!cfg.currentId(), show = X ? !X.hidden : P.open;
    fab.hidden = !!(X || P.open);
    fab.innerHTML = icon("head") + `<span>${onPage ? "Listen" : "Audio"}</span>`;
    barEl.hidden = !show;
    document.body.classList.toggle("lx-on", show);
    if (!show) return;
    if (!barEl.firstChild) build();
    const playing = X ? X.playing : P.playing;
    const v = voiceCache?.find(x => x.id === S.voice) || voiceCache?.find(x => x.lang === "en-IN") || voiceCache?.[0];
    let title, meta, progress;
    if (X) { title = X.title; meta = `${playing ? "Playing" : "Paused"} · ${X.sub}`; progress = X.progress; }
    else {
      title = curItem()?.title || "";
      meta = !P.segs.length ? (P.playing ? "Loading…" : "Paused") : `${P.playing ? "Reading" : "Paused"} · ${Math.min(P.idx + 1, P.segs.length)} of ${P.segs.length}`
        + (P.queue.length > 1 ? ` · track ${P.at + 1}/${P.queue.length}` : "")
        + (P.sleepEnd ? " · stops after page" : P.sleepAt ? ` · ${Math.max(1, Math.round((P.sleepAt - Date.now()) / 60000))} min left` : "");
      progress = P.segs.length ? Math.min(1, P.idx / P.segs.length) : 0;
    }
    barEl.classList.toggle("playing", playing);
    barEl.classList.toggle("video", !!X);
    $(".lx-title", barEl).textContent = title;
    $(".lx-meta", barEl).textContent = meta;
    $(".lx-prog i", barEl).style.width = progress * 100 + "%";
    const main = $(".lx-main", barEl);
    if (main.dataset.on !== String(playing)) { main.dataset.on = String(playing); main.innerHTML = icon(playing ? "pause" : "play"); main.setAttribute("aria-label", playing ? "Pause" : "Play"); }
    $('[data-a="rate"]', barEl).textContent = S.rate + "×";
    $(".lx-voice", barEl).textContent = v ? v.label : "Voice";
    $('[data-a="skip"]', barEl).hidden = $('[data-a="list"]', barEl).hidden = !!X;
  }

  function onBar(e) {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "voice") return hub("voice");
    if (a === "rate") return setRate(RATES[(RATES.indexOf(S.rate) + 1) % RATES.length] || 1);
    if (X) {
      if (a === "toggle") X.toggle();
      if (a === "prev") X.prev();
      if (a === "next") X.next();
      if (a === "goto") X.goto();
      if (a === "close") { const x = X; X = null; x.close(); bar(); }
      return;
    }
    if (a === "toggle") P.playing ? pause() : resume();
    if (a === "prev") P.idx > 0 ? start(P.idx - 1) : step(-1);
    if (a === "next") P.idx + 1 < P.segs.length ? start(P.idx + 1) : trackEnd();
    if (a === "skip") step(1);
    if (a === "close") stop();
    if (a === "goto") { P.follow = 0; if (cfg.currentId() === P.queue[P.at]) mark(); else cfg.open(P.queue[P.at]); }
    if (a === "list") hub("lists");
  }
  // Apply a new voice or speed to whatever is playing right now.
  function restart() { if (X) { if (X.playing) X.restart(); } else if (P.playing) { P.pos = 0; say(); } bar(); }
  function setRate(r) { S.rate = r; save(); restart(); }

  // ---------- hub sheet: playlists and voices ----------
  let tab = "lists", editing = null, gf = "";
  function closeHub() { sheetEl.hidden = true; editing = null; }
  function hub(t) { tab = t || tab; editing = null; sheetEl.hidden = false; draw(); }

  const groupIds = id => { const g = item(id)?.group; return cfg.items().filter(x => x.group === g).map(x => x.id); };

  async function draw() {
    const body = $(".lx-body", sheetEl);
    $$(".lx-tabs button", sheetEl).forEach(b => b.classList.toggle("on", b.dataset.t === tab));
    const keepY = body.scrollTop;
    if (tab === "voice") await drawVoices(body); else if (editing !== null) drawEditor(body); else drawLists(body);
    body.scrollTop = keepY;
  }

  function drawLists(body) {
    const cur = cfg.currentId(), all = cfg.items(), last = S.last && item(S.last.id) ? S.last : null;
    const row = (act, title, sub, extra = "") => `<div class="lx-row"><button class="lx-pick" data-do="${act}"><span class="lx-ic">${icon("play")}</span><span><b>${esc(title)}</b><small>${esc(sub)}</small></span></button>${extra}</div>`;
    const groups = [...new Set(all.map(x => x.group))];
    body.innerHTML = `
      ${cur ? row("this", "This page", item(cur)?.title || "") + row("here", "From where I am", "Start at the paragraph on screen") + row("fromhere", "This page and everything after", "Plays on to the next pages") : ""}
      ${last ? row("resume", "Resume", `${item(last.id).title} · paragraph ${last.idx + 1}`) : ""}
      ${P.open && P.queue.length > 1 ? `<h4>Up next</h4>${P.queue.slice(P.at, P.at + 8).map((id, i) => `<button class="lx-track ${i ? "" : "on"}" data-jump="${P.at + i}">${esc(item(id).title)}</button>`).join("")}` : ""}
      <div class="lx-opts"><button data-do="shuffle" class="${S.shuffle ? "on" : ""}">Shuffle ${S.shuffle ? "on" : "off"}</button><button data-do="repeat" class="${S.repeat ? "on" : ""}">Repeat ${S.repeat || "off"}</button></div>
      <h4>My playlists</h4>
      ${S.lists.map((l, i) => row("list:" + i, l.name, `${l.ids.filter(item).length} tracks`, `<button class="lx-mini" data-edit="${i}">Edit</button>`)).join("") || `<p class="lx-note">No playlists yet. Make one and add any pages to it.</p>`}
      <div class="lx-opts"><button data-do="new">+ New playlist</button>${cur && S.lists.length ? `<button data-do="add">+ Add this page to…</button>` : ""}</div>
      <div id="lx-add"></div>
      <h4>Ready-made</h4>
      ${row("all", "Play everything", `${all.length} tracks`)}
      ${groups.map((g, i) => row("group:" + i, g, `${all.filter(x => x.group === g).length} tracks`)).join("")}`;
    body.onclick = e => {
      const j = e.target.closest("[data-jump]"); if (j) { P.at = +j.dataset.jump; closeHub(); return playTrack(0); }
      const ed = e.target.closest("[data-edit]"); if (ed) { editing = +ed.dataset.edit; return draw(); }
      const ad = e.target.closest("[data-addto]"); if (ad) { const l = S.lists[+ad.dataset.addto]; if (!l.ids.includes(cur)) l.ids.push(cur); save(); toast("Added to " + l.name); return draw(); }
      const d = e.target.closest("[data-do]")?.dataset.do; if (!d) return;
      const [k, v] = d.split(":"), ids = all.map(x => x.id);
      if (k === "shuffle") { S.shuffle = !S.shuffle; save(); return draw(); }
      if (k === "repeat") { S.repeat = S.repeat === "" ? "all" : S.repeat === "all" ? "one" : ""; save(); return draw(); }
      if (k === "new") { const name = prompt("Playlist name", `My playlist ${S.lists.length + 1}`); if (!name?.trim()) return; S.lists.push({ name: name.trim().slice(0, 60), ids: cur ? [cur] : [] }); editing = S.lists.length - 1; save(); return draw(); }
      if (k === "add") { $("#lx-add", body).innerHTML = S.lists.map((l, i) => `<button class="lx-track" data-addto="${i}">${esc(l.name)}</button>`).join(""); return; }
      closeHub();
      if (k === "this") playQueue([cur]);
      if (k === "here") playQueue(groupIds(cur), groupIds(cur).indexOf(cur), item(cur).group, "here");
      if (k === "fromhere") playQueue(ids, ids.indexOf(cur), "All");
      if (k === "resume") playQueue(last.queue, last.queue.indexOf(last.id), last.name, last.idx);
      if (k === "list") playQueue(S.lists[+v].ids, 0, S.lists[+v].name);
      if (k === "all") playQueue(ids, 0, "All");
      if (k === "group") { const g = groups[+v]; playQueue(all.filter(x => x.group === g).map(x => x.id), 0, g); }
    };
  }

  function drawEditor(body) {
    const l = S.lists[editing], all = cfg.items();
    const groups = [...new Set(all.map(x => x.group))];
    body.innerHTML = `<div class="lx-opts"><button data-do="back">← Back</button><button data-do="play">▶ Play</button><button data-do="rename">Rename</button><button data-do="del">Delete</button></div>
      <h4>${esc(l.name)} · ${l.ids.length} tracks</h4>
      ${l.ids.filter(item).map((id, i) => `<div class="lx-row"><span class="lx-name">${i + 1}. ${esc(item(id).title)}</span><button class="lx-mini" data-up="${esc(id)}" aria-label="Move up">↑</button><button class="lx-mini" data-rm="${esc(id)}" aria-label="Remove">✕</button></div>`).join("") || `<p class="lx-note">Tick pages below to add them.</p>`}
      <h4>Add pages</h4>
      ${groups.map(g => `<details><summary>${esc(g)}</summary>${all.filter(x => x.group === g).map(x => `<label class="lx-check"><input type="checkbox" data-id="${esc(x.id)}" ${l.ids.includes(x.id) ? "checked" : ""}>${esc(x.title)}</label>`).join("")}</details>`).join("")}`;
    body.onclick = e => {
      const up = e.target.closest("[data-up]"), rm = e.target.closest("[data-rm]");
      if (up) { const i = l.ids.indexOf(up.dataset.up); if (i > 0) [l.ids[i - 1], l.ids[i]] = [l.ids[i], l.ids[i - 1]]; save(); return draw(); }
      if (rm) { l.ids = l.ids.filter(x => x !== rm.dataset.rm); save(); return draw(); }
      const d = e.target.closest("[data-do]")?.dataset.do;
      if (d === "back") { editing = null; draw(); }
      if (d === "play") { closeHub(); playQueue(l.ids, 0, l.name); }
      if (d === "rename") { const n = prompt("Playlist name", l.name); if (n?.trim()) { l.name = n.trim().slice(0, 60); save(); draw(); } }
      if (d === "del" && confirm(`Delete playlist "${l.name}"?`)) { S.lists.splice(editing, 1); editing = null; save(); draw(); }
    };
    body.onchange = e => {
      const id = e.target.dataset.id; if (!id) return;
      if (e.target.checked) l.ids.push(id); else l.ids = l.ids.filter(x => x !== id);
      save(); const open = $$("details", body).map(x => x.open);
      drawEditor(body); $$("details", body).forEach((x, i) => (x.open = open[i]));
    };
  }

  async function drawVoices(body) {
    const vs = await voices(), cur = await voice();
    const shown = vs.filter(v => !gf || (gf === "in" ? v.lang.endsWith("-IN") : v.gender === gf));
    const groups = [...new Set(shown.map(v => v.region))];
    const n = nativeTTS();
    body.innerHTML = `
      <h4>Style</h4><div class="lx-opts">${STYLES.map(([name, r, p], i) => `<button data-style="${i}" class="${S.rate === r && S.pitch === p ? "on" : ""}">${name}</button>`).join("")}</div>
      <h4>Speed</h4><div class="lx-opts">${RATES.map(r => `<button data-r="${r}" class="${S.rate === r ? "on" : ""}">${r}×</button>`).join("")}</div>
      <h4>Tone <small>(${S.pitch.toFixed(2)}: left is deeper, right is lighter)</small></h4><input type="range" class="lx-pitch" min="0.7" max="1.4" step="0.05" value="${S.pitch}" aria-label="Tone">
      <h4>Sleep timer</h4><div class="lx-opts">${[[0, "Off"], [15, "15 min"], [30, "30 min"], [60, "60 min"], [-1, "End of page"]].map(([m, l]) => `<button data-sleep="${m}">${l}</button>`).join("")}</div>
      <h4>When you leave the app</h4><div class="lx-opts"><button data-bg="0" class="${S.background ? "" : "on"}">Pause</button><button data-bg="1" class="${S.background ? "on" : ""}">Keep reading</button></div>
      <h4>Voice</h4><div class="lx-opts">${[["", "All"], ["f", "Female"], ["m", "Male"], ["in", "Indian"]].map(([k, l]) => `<button data-g="${k}" class="${gf === k ? "on" : ""}">${l}</button>`).join("")}</div>
      ${groups.map(g => `<h5>${esc(g)}</h5>${shown.filter(v => v.region === g).map(v => `<div class="lx-row ${cur?.id === v.id ? "on" : ""}"><button class="lx-pick" data-voice="${esc(v.id)}"><span class="lx-radio"></span><span><b>${esc(v.label)}</b><small>${v.gender === "f" ? "Female" : v.gender === "m" ? "Male" : "Voice"} · ${v.offline ? "works offline" : "needs internet"}</small></span></button><button class="lx-mini" data-try="${esc(v.id)}">Hear</button></div>`).join("")}`).join("")
        || `<p class="lx-note">${vs.length ? "No voice matches this filter on this device." : "No English or Hindi voice was found on this device."}</p>`}
      <p class="lx-note">${n ? `The list comes from your phone. For more voices, <button class="lx-link" data-install>install voice data</button> (English (India) and Hindi (India) in Speech Services by Google), then reopen this list.` : "The list comes from your browser and device, so it differs between them. Microsoft Edge has natural Indian female and male voices. The Android app offers the phone's full voice list."} Female and male labels are a best guess: tap Hear to check.</p>`;
    body.onchange = null;
    body.oninput = e => { if (e.target.matches(".lx-pitch")) { S.pitch = +e.target.value; save(); } };
    body.onclick = e => {
      const t = e.target.closest("button, input"); if (!t) return;
      const d = t.dataset;
      if (t.matches(".lx-pitch")) return;
      if (d.style) { const [, r, p] = STYLES[+d.style]; S.pitch = p; setRate(r); return draw(); }
      if (d.r) { setRate(+d.r); return draw(); }
      if (d.g !== undefined) { gf = d.g; return draw(); }
      if (d.bg !== undefined) { S.background = d.bg === "1"; save(); return draw(); }
      if (d.sleep !== undefined) { const m = +d.sleep; P.sleepEnd = m === -1; P.sleepAt = m > 0 ? Date.now() + m * 60000 : 0; bar(); return toast(m ? "Sleep timer set" : "Sleep timer off"); }
      if (d.try) { pauseAll(); return speak(SAMPLE, { error: () => toast("This voice is not available") }, d.try); }
      if (d.voice) { S.voice = d.voice; save(); restart(); toast("Voice selected"); return draw(); }
      if (d.install !== undefined) n.openInstall().catch(() => toast("Open Android Settings, then Text-to-speech"));
    };
  }

  const hooks = {};
  // Android back button: close the audio sheet first. Returns true if it did.
  function back() { if (!sheetEl || sheetEl.hidden) return false; closeHub(); return true; }
  function init(c) {
    cfg = c; KEY = c.app + ".listen";
    try { S = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { S = {}; }
    S.rate ||= 1; S.pitch ||= 1; S.lists ||= []; S.repeat ||= ""; S.voice ||= "";
    fab = document.createElement("button"); fab.className = "lx-fab"; fab.setAttribute("aria-label", "Listen"); fab.onclick = () => hub("lists");
    barEl = document.createElement("div"); barEl.className = "lx-bar"; barEl.setAttribute("role", "region"); barEl.setAttribute("aria-label", "Audio player"); barEl.onclick = onBar;
    sheetEl = document.createElement("div"); sheetEl.className = "lx-sheet"; sheetEl.hidden = true;
    sheetEl.innerHTML = `<div class="lx-scrim"></div><div class="lx-panel" role="dialog" aria-label="Audio"><div class="lx-tabs"><button data-t="lists">Playlists</button><button data-t="voice">Voice &amp; speed</button><button data-close aria-label="Close">${icon("x")}</button></div><div class="lx-body"></div></div>`;
    sheetEl.addEventListener("click", e => {
      if (e.target.matches(".lx-scrim") || e.target.closest("[data-close]")) return closeHub();
      const t = e.target.closest("[data-t]"); if (t) { tab = t.dataset.t; editing = null; draw(); }
    });
    document.body.append(fab, barEl, sheetEl);
    document.addEventListener("click", onTapText);
    addEventListener("hashchange", () => { closeHub(); setTimeout(() => { bar(); if (P.open && !X) mark(); }, 60); });
    window.Capacitor?.Plugins?.App?.addListener("appStateChange", state => { if (!state.isActive) leave(); });
    cancel(); // silence anything left over from before a reload
    voices().then(bar);
    bar();
  }

  window.Listen = {
    init, back, hooks, supported, pause, stop, refresh: () => bar(), open: hub,
    get playing() { return P.playing; }, get rate() { return S?.rate || 1; }, setRate,
    // External sources (the video walkthroughs): source(obj) takes over the speaker and the dock.
    source(x) { if (x) { if (P.open) stop(); if (X && X !== x) X.pause(); X = x; announce(); } else X = null; bar(); },
    speak, hush: cancel, owns: x => !!x && X === x
  };
})();
