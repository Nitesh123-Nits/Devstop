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

  // Chrome cuts off long utterances after ~15 s: split them.
  function pieces(text, max = 200) {
    if (text.length <= max) return [text];
    const out = []; let cur = "";
    for (const s of text.match(/[^.!?;:,]+[.!?;:,]*\s*/g) || [text]) {
      if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ""; }
      cur += s;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  let gen = 0, keep = [];
  function cancel() {
    gen++; keep = [];
    const n = nativeTTS();
    if (n) n.stop().catch(() => {}); else if ("speechSynthesis" in window) speechSynthesis.cancel();
  }
  // Queue every text; onEach(i) fires when text i has been spoken. A generation counter drops stale callbacks.
  async function speakAll(texts, onEach, onError, voiceId) {
    cancel();
    const my = gen, v = await voice(voiceId);
    if (my !== gen) return;
    const n = nativeTTS(), rate = S.rate, pitch = S.pitch;
    if (n) {
      texts.forEach((text, i) => n.speak({ text, lang: v?.lang || "en-IN", voice: v?.idx, rate, pitch, queueStrategy: i ? 1 : 0 })
        .then(() => my === gen && onEach(i)).catch(e => my === gen && onError(e)));
      return;
    }
    if (!("speechSynthesis" in window)) return onError(new Error("This browser cannot read aloud"));
    texts.forEach((text, i) => {
      const ps = pieces(text);
      ps.forEach((p, j) => {
        const u = new SpeechSynthesisUtterance(p);
        if (v?.web) u.voice = v.web;
        u.lang = v?.lang || "en-IN"; u.rate = rate; u.pitch = pitch;
        if (j === ps.length - 1) u.onend = () => my === gen && onEach(i);
        u.onerror = e => { if (my === gen && !["interrupted", "canceled"].includes(e.error)) onError(new Error(e.error)); };
        keep.push(u); speechSynthesis.speak(u);
      });
    });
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
  const P = { queue: [], at: 0, segs: [], idx: 0, base: 0, playing: false, open: false, name: "", sleepAt: 0, sleepEnd: false, lock: null, follow: 0, token: 0 };
  const item = id => cfg.items().find(x => x.id === id);
  const curItem = () => item(P.queue[P.at]);

  async function loadTrack(id) {
    const token = ++P.token;
    if (cfg.currentId() !== id) { cfg.open(id); await new Promise(r => setTimeout(r, 80)); } // let the router replace the old page
    for (let i = 0; i < 80; i++) { // wait (max ~12 s) for the page to render
      if (token !== P.token) return null;
      const root = cfg.currentId() === id && cfg.root();
      if (root) { const s = segments(root); if (s.length) return s; }
      await new Promise(r => setTimeout(r, 150));
    }
    return null;
  }

  async function playQueue(ids, at = 0, name = "", seg = 0) {
    if (!supported()) return toast("This browser cannot read aloud. Try Chrome, Edge or Safari.");
    ids = ids.filter(item);
    if (!ids.length) return toast("This playlist is empty");
    cancel(); hooks.onTakeover?.();
    P.queue = ids; P.at = Math.max(0, Math.min(at, ids.length - 1)); P.name = name; P.open = true;
    await playTrack(seg);
  }

  async function playTrack(seg = 0) {
    cancel(); P.playing = true; P.segs = []; P.idx = 0; bar();
    const id = P.queue[P.at];
    const s = await loadTrack(id);
    if (!P.playing || P.queue[P.at] !== id) return;
    if (!s) { pause(); return toast("Could not load this page"); }
    P.segs = s; start(seg === "here" ? Math.max(0, s.findIndex(x => x.el.getBoundingClientRect().bottom > 90)) : seg);
  }

  function start(i) {
    if (!P.segs.length) return playTrack(0);
    P.idx = P.base = Math.max(0, Math.min(i, P.segs.length - 1));
    hooks.onTakeover?.(); P.playing = true; mark(); bar(); lock();
    speakAll(P.segs.slice(P.idx).map(s => s.text), done, e => { pause(); toast("Voice not available (" + e.message + "). Pick another voice."); });
  }

  function done(j) {
    P.idx = P.base + j + 1;
    S.last = { id: P.queue[P.at], idx: P.idx, queue: P.queue, name: P.name }; save();
    if (P.sleepAt && Date.now() >= P.sleepAt) { P.sleepAt = 0; pause(); return toast("Sleep timer: paused"); }
    if (P.idx >= P.segs.length) return trackEnd();
    mark(); bar();
  }

  function trackEnd() {
    if (P.sleepEnd) { P.sleepEnd = false; pause(); P.idx = 0; return toast("Sleep timer: stopped at the end of the page"); }
    if (S.repeat === "one") return start(0);
    step(1, true);
  }

  function step(d, auto) {
    let n = P.at + d;
    if (auto && S.shuffle && P.queue.length > 1) { do n = Math.floor(Math.random() * P.queue.length); while (n === P.at); }
    if (n >= P.queue.length) { if (S.repeat === "all") n = 0; else { pause(); return toast("Playlist finished"); } }
    if (n < 0) n = 0;
    P.at = n; playTrack(0);
  }

  function pause() { cancel(); P.token++; P.playing = false; unlock(); bar(); }
  function stop() { pause(); P.open = false; P.segs = []; unmark(); bar(); }
  const resume = () => (P.segs.length ? start(P.idx >= P.segs.length ? 0 : P.idx) : playTrack(0));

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

  async function lock() { if (!P.lock) try { P.lock = await navigator.wakeLock?.request("screen"); P.lock?.addEventListener("release", () => (P.lock = null)); } catch {} }
  function unlock() { try { P.lock?.release(); } catch {} P.lock = null; }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && P.playing) lock(); });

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

  let barEl, fab, sheetEl;
  function bar() {
    if (!barEl) return;
    const onPage = !!cfg.currentId();
    fab.hidden = P.open || hooks.hideFab?.();
    fab.innerHTML = icon("head") + `<span>${onPage ? "Listen" : "Audio"}</span>`;
    barEl.hidden = !P.open;
    document.body.classList.toggle("lx-on", P.open);
    if (!P.open) return;
    const it = curItem(), v = voiceCache?.find(x => x.id === S.voice) || voiceCache?.find(x => x.lang === "en-IN") || voiceCache?.[0];
    barEl.innerHTML = `<div class="lx-info"><button class="lx-title" data-a="goto">${esc(it?.title || "")}</button>
      <button class="lx-voice" data-a="voice">${esc(v ? v.label : "Default voice")} ▾</button></div>
      <div class="lx-meta">${P.segs.length ? `Paragraph ${Math.min(P.idx + 1, P.segs.length)} of ${P.segs.length}` : "Loading…"}${P.queue.length > 1 ? ` · Track ${P.at + 1} of ${P.queue.length}` : ""}${P.sleepEnd ? " · stops after this page" : P.sleepAt ? ` · stops in ${Math.max(1, Math.round((P.sleepAt - Date.now()) / 60000))} min` : ""}</div>
      <div class="lx-ctrl">
        <button data-a="rate" aria-label="Speed">${S.rate}×</button>
        <button data-a="prev" aria-label="Previous paragraph">${icon("prev")}</button>
        <button class="lx-main" data-a="toggle" aria-label="${P.playing ? "Pause" : "Play"}">${icon(P.playing ? "pause" : "play")}</button>
        <button data-a="next" aria-label="Next paragraph">${icon("next")}</button>
        <button data-a="skip" aria-label="Next track">${icon("skip")}</button>
        <button data-a="list" aria-label="Playlists">${icon("list")}</button>
        <button data-a="close" aria-label="Close player">${icon("x")}</button>
      </div>`;
  }

  function onBar(e) {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "toggle") P.playing ? pause() : resume();
    if (a === "prev") P.idx > 0 ? start(P.idx - 1) : step(-1);
    if (a === "next") P.idx + 1 < P.segs.length ? start(P.idx + 1) : trackEnd();
    if (a === "skip") step(1);
    if (a === "close") stop();
    if (a === "goto") cfg.open(P.queue[P.at]);
    if (a === "voice") hub("voice");
    if (a === "list") hub("lists");
    if (a === "rate") { setRate(RATES[(RATES.indexOf(S.rate) + 1) % RATES.length] || 1); }
  }
  function setRate(r) { S.rate = r; save(); if (P.playing) start(P.idx); else bar(); hooks.onVoiceChange?.(); }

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
      if (d.sleep !== undefined) { const m = +d.sleep; P.sleepEnd = m === -1; P.sleepAt = m > 0 ? Date.now() + m * 60000 : 0; bar(); return toast(m ? "Sleep timer set" : "Sleep timer off"); }
      if (d.try) { if (P.playing) pause(); hooks.onTakeover?.(); return speakAll([SAMPLE], () => {}, () => toast("This voice is not available"), d.try); }
      if (d.voice) { S.voice = d.voice; save(); if (P.playing) start(P.idx); else bar(); hooks.onVoiceChange?.(); toast("Voice selected"); return draw(); }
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
    addEventListener("hashchange", () => { closeHub(); setTimeout(() => { bar(); if (P.open) mark(); }, 60); });
    voices().then(bar);
    bar();
  }

  window.Listen = {
    init, back, hooks, supported, pause, stop, refresh: () => bar(), open: hub,
    get playing() { return P.playing; }, get rate() { return S.rate; }, setRate,
    // One-off narration (used by the video walkthroughs). Pauses the reader first.
    say(text, onEnd, onError) { if (P.playing) pause(); speakAll([text], () => onEnd?.(), e => onError?.(e)); },
    hush: cancel
  };
})();
