(function () {
  const D = window.DATA, $ = s => document.querySelector(s), app = $('#app'), e = MD.esc;
  const cache = {};
  let activeFeed = null, observer = null, scrollHandler = null;

  /* ---------------- helpers ---------------- */
  const keyOf = it => `${it.kind}:${it.id}`;
  const hrefOf = it => `#/${it.kind}/${it.id}`;
  const logo = (c, size) => `<span class="logo" style="background:${c.color}${size ? `;width:${size}px;height:${size}px;font-size:${size * .42}px;border-radius:${size * .28}px` : ''}">${c.name[0]}</span>`;
  const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800); };
  const tick = it => Store.isDone(keyOf(it)) ? '<span class="done-tick" title="Finished">✓</span>' : '';

  function paperCard(p) {
    return `<a class="card" href="${hrefOf(p)}">${tick(p)}
      <span class="year-badge">${p.year} · ${e(p.venue)}</span>
      <h3>${e(p.title)}</h3>
      <p>${e(p.authors)}</p>
      <div class="meta"><div class="tags">${p.tags.map(t => `<span class="tag">${e(t)}</span>`).join('')}</div><span>${p.mins} min</span></div>
    </a>`;
  }
  function postCard(x, showCo = true) {
    const c = D.company(x.company);
    return `<a class="card" href="${hrefOf(x)}">${tick(x)}
      ${showCo ? `<div style="display:flex;gap:10px;align-items:center">${logo(c, 26)}<span style="font-size:13px;font-weight:600">${e(c.name)}</span><span class="year-badge" style="margin-left:auto">${x.year}</span></div>` : `<span class="year-badge">${x.year}</span>`}
      <h3>${e(x.title)}</h3>
      <div class="meta"><div class="tags">${x.tags.slice(0, 3).map(t => `<span class="tag">${e(t)}</span>`).join('')}</div><span>${x.mins} min</span></div>
    </a>`;
  }
  const anyCard = it => it.kind === 'paper' ? paperCard(it) : postCard(it);
  function companyCard(c) {
    const n = D.posts.filter(p => p.company === c.id).length;
    return `<a class="card company-card" href="#/company/${c.id}">${logo(c)}<div class="info"><h3>${e(c.name)}</h3><p>${e(c.tagline)}</p><div class="meta" style="padding-top:2px">${n} distilled post${n > 1 ? 's' : ''}</div></div></a>`;
  }
  const footer = () => `<footer class="footer"><span>Distilled — engineering, distilled.</span><span>Papers and summaries are original write-ups. Company names belong to their owners.</span></footer>`;

  function dailyPick() {
    const all = [...D.papers, ...D.posts]; const d = new Date();
    const n = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
    return all[(n * 7) % all.length];
  }

  function setNav(name) {
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === name));
  }
  function cleanup() {
    if (activeFeed) { activeFeed.stop(); activeFeed = null; }
    if (observer) { observer.disconnect(); observer = null; }
    if (scrollHandler) { removeEventListener('scroll', scrollHandler); scrollHandler = null; }
    $('#readProgress').style.width = '0';
  }

  /* ---------------- views ---------------- */
  function home() {
    setNav('home');
    const pick = dailyPick(); const pc = pick.kind === 'blog' ? D.company(pick.company) : null;
    const recent = Store.recent().map(k => D.ref(k)).filter(Boolean).slice(0, 6);
    const featuredPapers = ['dynamo', 'kafka', 'raft', 'spanner', 'attention', 'tail-at-scale'].map(D.paper);
    const freshPosts = [...D.posts].sort((a, b) => b.year - a.year).slice(0, 6);
    app.innerHTML = `<div class="view">
      <section class="hero">
        <div class="hero-copy">
          <span class="eyebrow">A reading room for backend engineers</span>
          <h1>The ideas that built modern systems, <em>distilled</em>.</h1>
          <p>Landmark papers written out in full, the best engineering posts from top tech companies summarised in depth, and an endless feed of must-reads on distributed systems, microservices, system design and AI.</p>
          <div class="hero-stats">
            <div><b>${D.papers.length}</b><span>papers, written in full</span></div>
            <div><b>${D.companies.length}</b><span>top engineering blogs</span></div>
            <div><b>∞</b><span>must-read feed</span></div>
            <div><b>${Store.streak()}</b><span>day streak</span></div>
          </div>
        </div>
        <a class="daily" href="${hrefOf(pick)}">
          <div>
            <span class="eyebrow">Today’s read · ${pick.kind === 'paper' ? 'Paper' : e(pc.name)}</span>
            <h3>${e(pick.title)}</h3>
            <p>${pick.kind === 'paper' ? `${e(pick.authors)} · ${pick.year}` : `${pick.year} · ${pick.tags.join(' · ')}`} · ${pick.mins} min</p>
          </div>
          <span class="btn">Start reading →</span>
        </a>
      </section>

      ${recent.length ? `<section class="section"><div class="section-head"><h2>Continue reading</h2><a href="#/library">Library →</a></div><div class="row-scroll">${recent.map(anyCard).join('')}</div></section>` : ''}

      <section class="section"><div class="section-head"><h2>Top tech blogs</h2><a href="#/companies">All ${D.companies.length} →</a></div>
        <div class="grid c3">${D.companies.slice(0, 6).map(companyCard).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Landmark papers</h2><a href="#/papers">The full library →</a></div>
        <div class="row-scroll">${featuredPapers.map(paperCard).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Recently distilled posts</h2><a href="#/companies">Browse →</a></div>
        <div class="grid c3">${freshPosts.map(x => postCard(x)).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Reading paths</h2><a href="#/paths">All paths →</a></div>
        <div class="grid c3">${D.paths.slice(0, 3).map(pathCard).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Fresh in the must-read feed</h2><a href="#/feed">Open feed →</a></div>
        <div class="feed-list" id="homeFeed">${'<div class="skeleton"></div>'.repeat(3)}</div></section>
      ${footer()}
    </div>`;
    const box = $('#homeFeed'); let shown = 0;
    activeFeed = Feed.create({ topic: 'all', source: 'hn',
      onItems: items => { if (!shown) box.innerHTML = ''; items.slice(0, 5 - shown).forEach(i => box.insertAdjacentHTML('beforeend', Feed.itemHTML(i))); shown = box.children.length; },
      onState: s => { if (s === 'error') box.innerHTML = `<div class="feed-status">The live feed needs an internet connection. <a href="#/feed" style="color:var(--leaf)">Try the feed →</a></div>`; } });
    activeFeed.more();
  }

  function companies() {
    setNav('companies');
    app.innerHTML = `<div class="view">
      <div class="page-head"><span class="eyebrow">Top tech blogs</span><h1>Engineering blogs worth your time</h1>
        <p>${D.companies.length} companies whose engineering writing shaped how we build backends. Each post is summarised in depth — enough that you rarely need to open the original — with a link to it at the end.</p></div>
      <div class="grid c3">${D.companies.map(companyCard).join('')}</div>
      <section class="section"><div class="section-head"><h2>All distilled posts</h2></div>
        <div class="chips" id="tagChips"></div>
        <div class="grid c3" id="postGrid"></div></section>
      ${footer()}</div>`;
    const tags = ['All', ...new Set(D.posts.flatMap(p => p.tags))].slice(0, 18);
    let cur = 'All';
    const draw = () => {
      $('#tagChips').innerHTML = tags.map(t => `<button class="chip ${t === cur ? 'active' : ''}" data-t="${e(t)}">${e(t)}</button>`).join('');
      $('#postGrid').innerHTML = D.posts.filter(p => cur === 'All' || p.tags.includes(cur)).map(x => postCard(x)).join('');
    };
    app.onclick = ev => { const c = ev.target.closest('.chip'); if (c) { cur = c.dataset.t; draw(); } };
    draw();
  }

  function company(id) {
    setNav('companies');
    const c = D.company(id); if (!c) return notFound();
    const list = D.posts.filter(p => p.company === id);
    app.innerHTML = `<div class="view">
      <a class="back" href="#/companies">← All tech blogs</a>
      <div class="co-hero">${logo(c)}<div><h1>${e(c.name)} Engineering</h1><p>${e(c.tagline)}</p></div></div>
      <div class="grid c2">${list.map(x => postCard(x, false)).join('')}</div>
      <p class="muted" style="margin-top:22px;font-size:13.5px">Original blog: <a href="${c.blog}" target="_blank" rel="noopener" style="color:var(--leaf)">${e(c.blog.replace(/^https?:\/\//, ''))}</a></p>
      ${footer()}</div>`;
  }

  function papers() {
    setNav('papers');
    const tags = ['All', 'Foundations', 'Consensus', 'Storage', 'NoSQL', 'Streaming', 'Batch', 'Consistency', 'Reliability', 'Observability', 'Orchestration', 'AI'];
    let cur = 'All', sort = 'year';
    app.innerHTML = `<div class="view">
      <div class="page-head"><span class="eyebrow">The paper library</span><h1>Papers that changed how software is built</h1>
        <p>A fixed canon of ${D.papers.length} landmark papers. Each one is written out in full here: the problem, the design, the trade-offs, what it changed, and how it shows up in the Spring Boot, Kafka and Kubernetes systems you build today. No PDFs needed.</p></div>
      <div class="chips" id="pChips"></div>
      <div class="grid c3" id="pGrid"></div>
      ${footer()}</div>`;
    const draw = () => {
      $('#pChips').innerHTML = tags.map(t => `<button class="chip ${t === cur ? 'active' : ''}" data-t="${t}">${t}</button>`).join('') +
        `<button class="chip" data-sort="1" style="margin-left:auto">${sort === 'year' ? 'Oldest first ↑' : 'Newest first ↓'}</button>`;
      let list = D.papers.filter(p => cur === 'All' || p.tags.includes(cur));
      list = [...list].sort((a, b) => sort === 'year' ? a.year - b.year : b.year - a.year);
      $('#pGrid').innerHTML = list.map(paperCard).join('');
    };
    app.onclick = ev => { const c = ev.target.closest('.chip'); if (!c) return; if (c.dataset.sort) sort = sort === 'year' ? 'new' : 'year'; else cur = c.dataset.t; draw(); };
    draw();
  }

  function feed(params) {
    setNav('feed');
    const topic = Feed.TOPICS[params.get('topic')] ? params.get('topic') : 'all';
    const src = ['all', 'rss', 'hn', 'dev'].includes(params.get('src')) ? params.get('src') : 'all';
    const srcLabel = { all: 'All sources', rss: 'Engineering blogs', hn: 'Hacker News', dev: 'DEV' };
    app.innerHTML = `<div class="view">
      <div class="page-head"><span class="eyebrow">Must-read · live</span><h1>The endless must-read feed</h1>
        <p>Live from engineering blogs, Hacker News and DEV, filtered to distributed systems, microservices, system design, data and AI. Keep scrolling — it doesn’t run out.</p></div>
      <div class="chips">${Object.entries(Feed.TOPICS).map(([k, t]) => `<a class="chip ${k === topic ? 'active' : ''}" href="#/feed?topic=${k}&src=${src}">${t.label}</a>`).join('')}</div>
      <div class="chips" style="margin-top:-8px">${Object.entries(srcLabel).map(([k, l]) => `<a class="chip ${k === src ? 'active' : ''}" href="#/feed?topic=${topic}&src=${k}">${l}</a>`).join('')}</div>
      <div class="feed-list" id="feedList">${'<div class="skeleton"></div>'.repeat(4)}</div>
      <div class="feed-status" id="feedStatus"></div>
      <div id="sentinel" style="height:1px"></div></div>`;
    const list = $('#feedList'), status = $('#feedStatus'); let first = true;
    activeFeed = Feed.create({ topic, source: src,
      onItems: items => { if (first) { list.innerHTML = ''; first = false; } list.insertAdjacentHTML('beforeend', items.map(Feed.itemHTML).join('')); },
      onState: s => {
        if (s === 'loading') status.innerHTML = first ? '' : '<div class="spinner"></div>Loading more…';
        else if (s === 'idle') { status.innerHTML = ''; requestAnimationFrame(() => { const r = $('#sentinel'); if (r && observer) { observer.unobserve(r); observer.observe(r); } }); }
        else if (s === 'end') status.innerHTML = 'You’ve reached the end of this source. Try another topic or “All sources”.';
        else { list.innerHTML = ''; status.innerHTML = `Couldn’t reach the live sources — check your connection.<br><button class="btn" style="margin-top:12px" id="retryFeed">Retry</button>`; }
      } });
    observer = new IntersectionObserver(en => { if (en[0].isIntersecting && activeFeed) activeFeed.more(); }, { rootMargin: '800px' });
    observer.observe($('#sentinel'));
    app.onclick = ev => {
      if (ev.target.id === 'retryFeed') route();
      const b = ev.target.closest('.save-link'); if (b) { const on = Store.saveLink({ url: b.dataset.url, title: b.dataset.title, src: b.dataset.src }); b.textContent = on ? 'Saved ✓' : 'Save'; toast(on ? 'Saved to Library' : 'Removed'); }
    };
    activeFeed.more();
  }

  function pathCard(pth) {
    const items = pth.steps.map(D.ref); const done = items.filter(i => Store.isDone(keyOf(i))).length;
    return `<div class="card path-card"><span class="eyebrow">${items.length} reads · ${items.reduce((a, i) => a + i.mins, 0)} min</span>
      <h3 style="font-size:21px">${e(pth.title)}</h3><p>${e(pth.blurb)}</p>
      <ol class="path-steps">${items.map(i => `<li class="${Store.isDone(keyOf(i)) ? 'done' : ''}"><a href="${hrefOf(i)}">${e(i.title)} <span class="muted" style="font-size:12px">· ${i.kind === 'paper' ? i.year : D.company(i.company).name}</span></a></li>`).join('')}</ol>
      <div class="bar"><i style="width:${Math.round(done / items.length * 100)}%"></i></div>
      <div class="meta">${done}/${items.length} complete</div></div>`;
  }
  function paths() {
    setNav('paths');
    app.innerHTML = `<div class="view"><div class="page-head"><span class="eyebrow">Reading paths</span><h1>Curated paths, in the right order</h1>
      <p>Papers and company posts sequenced so each one builds on the last. Mark reads as finished and your progress shows up here.</p></div>
      <div class="grid c2">${D.paths.map(pathCard).join('')}</div>${footer()}</div>`;
  }

  function library() {
    setNav('library');
    const saved = Store.saved().map(D.ref).filter(Boolean), done = Store.done().map(D.ref).filter(Boolean), links = Store.savedLinks();
    const pDone = D.papers.filter(p => Store.isDone(keyOf(p))).length, bDone = D.posts.filter(p => Store.isDone(keyOf(p))).length;
    app.innerHTML = `<div class="view"><div class="page-head"><span class="eyebrow">Your library</span><h1>Reading progress</h1><p>Saved on this device. Nothing leaves your browser.</p></div>
      <div class="stat-row">
        <div class="stat"><b>${Store.streak()}</b><span>day streak</span></div>
        <div class="stat"><b>${pDone}/${D.papers.length}</b><span>papers finished</span></div>
        <div class="stat"><b>${bDone}/${D.posts.length}</b><span>company posts finished</span></div>
        <div class="stat"><b>${saved.length + links.length}</b><span>saved for later</span></div>
      </div>
      <section class="section"><div class="section-head"><h2>Saved</h2></div>${saved.length ? `<div class="grid c3">${saved.map(anyCard).join('')}</div>` : '<div class="empty">Tap “Save” on any paper or post to keep it here.</div>'}</section>
      <section class="section"><div class="section-head"><h2>Saved from the feed</h2></div>${links.length ? `<div class="feed-list">${links.map(l => `<article class="card feed-item"><div class="feed-src" style="background:${Feed.SRC_STYLE[l.src][1]}">${Feed.SRC_STYLE[l.src][0]}</div><div><a href="${e(l.url)}" target="_blank" rel="noopener"><h3>${e(l.title)}</h3></a><div class="meta"><button class="save-link" data-url="${e(l.url)}" style="border:0;background:none;padding:0;color:var(--clay);font-weight:600;font-size:12.5px">Remove</button></div></div></article>`).join('')}</div>` : '<div class="empty">Save articles from the must-read feed to read later.</div>'}</section>
      <section class="section"><div class="section-head"><h2>Finished</h2></div>${done.length ? `<div class="grid c3">${done.map(anyCard).join('')}</div>` : '<div class="empty">Finished reads appear here.</div>'}</section>
      ${footer()}</div>`;
    app.onclick = ev => { const b = ev.target.closest('.save-link'); if (b) { Store.saveLink({ url: b.dataset.url }); library(); } };
  }

  async function article(kind, id) {
    const it = kind === 'paper' ? D.paper(id) : D.post(id); if (!it) return notFound();
    setNav(kind === 'paper' ? 'papers' : 'companies');
    const k = keyOf(it); Store.opened(k);
    const c = kind === 'blog' ? D.company(it.company) : null;
    app.innerHTML = `<div class="view"><div class="reader"><div class="reader-main">${'<div class="skeleton" style="height:40px;margin-bottom:14px"></div>'.repeat(1)}<div class="skeleton" style="height:300px"></div></div></div></div>`;
    const path = `content/${kind === 'paper' ? 'papers' : 'blogs'}/${id}.md`;
    let text = cache[path];
    try { if (!text) { const r = await fetch(path); if (!r.ok) throw 0; text = cache[path] = await r.text(); } }
    catch (err) { app.innerHTML = `<div class="view empty">Couldn’t load this article. If you’re offline, open it once while online and it will be cached.</div>`; return; }
    if (location.hash.split('?')[0] !== `#/${kind}/${id}`) return; // navigated away
    const { meta, body } = MD.frontMatter(text); const { html, toc } = MD.render(body);
    const seq = kind === 'paper' ? [...D.papers].sort((a, b) => a.year - b.year) : D.posts;
    const next = seq[(seq.indexOf(it) + 1) % seq.length];
    const refs = kind === 'blog' ? `<div class="refs"><h4>Reference</h4>
        <a href="https://www.google.com/search?q=${encodeURIComponent(`${c.name} engineering blog "${it.original}"`)}" target="_blank" rel="noopener">Original post: “${e(it.original)}” — ${e(c.name)}, ${it.year} ↗</a>
        <a href="${c.blog}" target="_blank" rel="noopener">${e(c.name)} engineering blog ↗</a>
        <p class="muted" style="font-size:12.5px;margin:10px 0 0">This summary is an independent write-up in our own words, with added context and interview notes.</p></div>` : '';
    app.innerHTML = `<div class="view"><div class="reader">
      <article class="reader-main">
        <a class="back" href="${kind === 'paper' ? '#/papers' : `#/company/${c.id}`}">← ${kind === 'paper' ? 'Paper library' : `${e(c.name)} Engineering`}</a>
        <header class="article-head">
          <span class="eyebrow">${kind === 'paper' ? `Paper · ${it.year} · ${e(it.venue)}` : `${e(c.name)} Engineering · ${it.year}`}</span>
          <h1>${e(it.title)}</h1>
          <div class="byline">${kind === 'paper' ? `<span>${e(it.authors)}</span>` : ''}<span>${it.mins} min read</span><span>${it.tags.join(' · ')}</span></div>
        </header>
        ${meta.tldr ? `<div class="tldr"><span class="eyebrow">In one breath</span><p>${MD.inline(meta.tldr)}</p></div>` : ''}
        <div class="actions">
          <button class="btn ${Store.isSaved(k) ? 'on' : ''}" id="saveBtn">${Store.isSaved(k) ? 'Saved' : 'Save'}</button>
          <button class="btn ${Store.isDone(k) ? 'on' : ''}" id="doneBtn">${Store.isDone(k) ? 'Finished ✓' : 'Mark finished'}</button>
          <span class="font-ctl"><button data-fs="-1" aria-label="Smaller text">A−</button><button data-fs="1" aria-label="Larger text">A+</button></span>
        </div>
        <div class="prose" id="prose">${html}</div>
        ${refs}
        <div class="next-up"><span class="eyebrow">Up next</span><div style="margin-top:12px">${anyCard(next)}</div></div>
      </article>
      <aside class="toc"><span class="eyebrow">On this page</span>${toc.filter(t => t.lvl > 1).map(t => `<a href="javascript:void 0" data-id="${t.id}" class="h${t.lvl}">${e(t.text)}</a>`).join('')}</aside>
    </div>${footer()}</div>`;
    window.scrollTo(0, 0);
    applyFont();
    $('#saveBtn').onclick = ev => { const on = Store.toggleSave(k); ev.target.classList.toggle('on', on); ev.target.textContent = on ? 'Saved' : 'Save'; toast(on ? 'Saved to Library' : 'Removed from Library'); };
    $('#doneBtn').onclick = ev => { const on = Store.toggleDone(k); ev.target.classList.toggle('on', on); ev.target.textContent = on ? 'Finished ✓' : 'Mark finished'; if (on) toast(`Nice — ${Store.streak()} day streak`); };
    app.onclick = ev => {
      const f = ev.target.closest('[data-fs]'); if (f) { const v = Math.min(21, Math.max(14, (parseFloat(localStorage.getItem('distilled.fs')) || 16.5) + (+f.dataset.fs))); localStorage.setItem('distilled.fs', v); applyFont(); }
      const t = ev.target.closest('.toc a'); if (t) { document.getElementById(t.dataset.id).scrollIntoView({ behavior: 'smooth' }); }
    };
    const heads = [...document.querySelectorAll('#prose h2, #prose h3')];
    scrollHandler = () => {
      const h = document.documentElement; const pct = h.scrollTop / Math.max(1, h.scrollHeight - innerHeight) * 100;
      $('#readProgress').style.width = pct + '%';
      let cur = heads[0]; for (const x of heads) if (x.getBoundingClientRect().top < 120) cur = x;
      document.querySelectorAll('.toc a').forEach(a => a.classList.toggle('active', cur && a.dataset.id === cur.id));
    };
    addEventListener('scroll', scrollHandler, { passive: true }); scrollHandler();
    renderMermaid();
  }
  function applyFont() { const v = parseFloat(localStorage.getItem('distilled.fs')); if (v) document.documentElement.style.setProperty('--read-size', v + 'px'); }

  let mermaidLoading = null;
  function renderMermaid() {
    const nodes = document.querySelectorAll('pre.mermaid'); if (!nodes.length) return;
    mermaidLoading = mermaidLoading || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/mermaid.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    mermaidLoading.then(() => {
      const dark = document.documentElement.dataset.theme === 'dark';
      window.mermaid.initialize({ startOnLoad: false, theme: 'base', securityLevel: 'strict', fontFamily: 'Inter, sans-serif',
        themeVariables: dark ? { primaryColor: '#1D2E26', primaryTextColor: '#E9E4DA', primaryBorderColor: '#74C29A', lineColor: '#868279', secondaryColor: '#33241C', tertiaryColor: '#1A1F25', background: '#1A1F25', noteBkgColor: '#33241C', noteTextColor: '#E9E4DA', actorBkg: '#1D2E26', actorTextColor: '#E9E4DA', signalColor: '#B5B0A6', signalTextColor: '#E9E4DA' }
          : { primaryColor: '#DCE9E0', primaryTextColor: '#1C2229', primaryBorderColor: '#2E6A4F', lineColor: '#7C858F', secondaryColor: '#F3E1D3', tertiaryColor: '#FBF8F2', background: '#FBF8F2', noteBkgColor: '#F3E1D3', actorBkg: '#DCE9E0' } });
      window.mermaid.run({ nodes }).catch(() => {});
    }).catch(() => document.body.classList.add('mm-failed'));
  }

  function notFound() { app.innerHTML = `<div class="view empty">Page not found. <a href="#/" style="color:var(--leaf)">Go home</a></div>`; }

  /* ---------------- router ---------------- */
  function route() {
    cleanup(); app.onclick = null;
    const [p, q] = (location.hash.slice(1) || '/').split('?'); const params = new URLSearchParams(q || '');
    const seg = p.split('/').filter(Boolean);
    if (!seg.length) home();
    else if (seg[0] === 'companies') companies();
    else if (seg[0] === 'company') company(seg[1]);
    else if (seg[0] === 'papers') papers();
    else if (seg[0] === 'paper') article('paper', seg[1]);
    else if (seg[0] === 'blog') article('blog', seg[1]);
    else if (seg[0] === 'feed') feed(params);
    else if (seg[0] === 'paths') paths();
    else if (seg[0] === 'library') library();
    else notFound();
    if (!/^(paper|blog)$/.test(seg[0] || '')) window.scrollTo(0, 0);
  }
  addEventListener('hashchange', route);

  /* ---------------- theme + search ---------------- */
  $('#themeBtn').onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t; try { localStorage.setItem('distilled.theme', t); } catch (e) {}
    if (document.querySelector('.mermaid-wrap svg')) route();
  };

  const index = [
    ...D.papers.map(x => ({ t: x.title, s: `Paper · ${x.year} · ${x.authors}`, h: hrefOf(x), k: `${x.title} ${x.authors} ${x.tags.join(' ')} ${x.venue}` })),
    ...D.posts.map(x => ({ t: x.title, s: `${D.company(x.company).name} · ${x.year}`, h: hrefOf(x), k: `${x.title} ${x.original} ${D.company(x.company).name} ${x.tags.join(' ')}` })),
    ...D.companies.map(c => ({ t: `${c.name} Engineering`, s: 'Tech blog', h: `#/company/${c.id}`, k: `${c.name} ${c.tagline}` })),
    ...D.paths.map(x => ({ t: x.title, s: 'Reading path', h: '#/paths', k: `${x.title} ${x.blurb}` }))
  ];
  const ov = $('#searchOverlay'), inp = $('#searchInput'), res = $('#searchResults');
  let sel = 0;
  const openSearch = () => { ov.hidden = false; inp.value = ''; doSearch(); setTimeout(() => inp.focus(), 30); };
  const closeSearch = () => { ov.hidden = true; };
  function doSearch() {
    const q = inp.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = (q.length ? index.filter(i => q.every(w => i.k.toLowerCase().includes(w))) : index.slice(0, 8)).slice(0, 30);
    sel = 0;
    res.innerHTML = hits.length ? hits.map((h, n) => `<a href="${h.h}" class="${n === 0 ? 'sel' : ''}"><b>${e(h.t)}</b><span>${e(h.s)}</span></a>`).join('') : `<div class="feed-status">No matches. Try the <a href="#/feed" style="color:var(--leaf)">live feed</a>.</div>`;
  }
  $('#searchBtn').onclick = openSearch;
  inp.oninput = doSearch;
  ov.onclick = ev => { if (ev.target === ov || ev.target.closest('a')) closeSearch(); };
  addEventListener('keydown', ev => {
    if ((ev.key === '/' || (ev.key === 'k' && (ev.metaKey || ev.ctrlKey))) && ov.hidden && !/input|textarea/i.test(document.activeElement.tagName)) { ev.preventDefault(); openSearch(); }
    else if (!ov.hidden) {
      const as = [...res.querySelectorAll('a')];
      if (ev.key === 'Escape') closeSearch();
      else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); sel = (sel + (ev.key === 'ArrowDown' ? 1 : -1) + as.length) % as.length; as.forEach((a, n) => a.classList.toggle('sel', n === sel)); as[sel] && as[sel].scrollIntoView({ block: 'nearest' }); }
      else if (ev.key === 'Enter' && as[sel]) { location.hash = as[sel].getAttribute('href'); closeSearch(); }
    }
  });

  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
