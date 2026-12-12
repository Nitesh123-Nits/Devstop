(function () {
  const D = window.DATA, $ = s => document.querySelector(s), app = $('#app'), e = MD.esc;
  let activeFeed = null, observer = null, scrollHandler = null;

  /* ---------------- content loading (articles are markdown files) ---------------- */
  const DIR = { paper: 'papers', blog: 'blogs', concept: 'concepts', guide: 'guides' };
  const Content = (function () {
    const cache = {}; let allPromise = null;
    async function get(it) {
      const path = `content/${DIR[it.kind]}/${it.id}.md`;
      if (!cache[path]) cache[path] = fetch(path).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).catch(err => { delete cache[path]; throw err; });
      return cache[path];
    }
    function parse(it, text) {
      const { meta, body } = MD.frontMatter(text);
      const plain = body.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*`|\[\]]/g, ' ').replace(/\(https?:[^)]+\)/g, ' ').replace(/\s+/g, ' ');
      return { it, meta, body, plain };
    }
    function all() {
      if (!allPromise) allPromise = (async () => {
        const items = D.all(); const out = []; let i = 0;
        async function worker() { while (i < items.length) { const it = items[i++]; try { out.push(parse(it, await get(it))); } catch (err) {} } }
        await Promise.all(Array.from({ length: 6 }, worker));
        return out;
      })();
      return allPromise;
    }
    return { get, parse, all };
  })();

  /* ---------------- engineering radar (data/radar.json, refreshed by GitHub Actions) ---------------- */
  const Radar = (function () {
    let p = null;
    const load = () => (p = p || fetch('data/radar.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : { items: [] }).catch(() => { p = null; return { items: [], offline: true }; }));
    const CAT = { 'Migration': '#B8602F', 'Incident': '#B23A3A', 'New System': '#2E6A4F', 'Scaling': '#3B6FB6', 'Database': '#7A4FB0', 'Streaming': '#2C7F86', 'Infrastructure': '#5A6470', 'Architecture': '#8A6A2F', 'AI / ML': '#B04F86', 'Security': '#6B4E3D' };
    function ago(iso) { if (!iso) return 'not yet'; const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; }
    function card(it) {
      const c = D.company(it.companyId) || { name: it.company, color: '#4A535D' };
      const saved = Store.isLinkSaved(it.url);
      return `<article class="card radar-item">
        <div class="radar-top">${logo(c, 28)}<span class="radar-co">${e(it.company)}</span><span class="year-badge">${e(it.date)}</span></div>
        <a href="${e(it.url)}" target="_blank" rel="noopener"><h3>${e(it.title)}</h3></a>
        <div class="radar-cats">${it.categories.map(k => `<span class="rcat" style="--c:${CAT[k] || '#5A6470'}">${e(k)}</span>`).join('')}</div>
        ${it.summary ? `<details class="radar-sum"><summary>Devstop summary</summary><div class="prose">${MD.render(it.summary).html}</div></details>` : (it.excerpt ? `<p>${e(it.excerpt)}</p>` : '')}
        <div class="meta"><a href="${e(it.url)}" target="_blank" rel="noopener" style="color:var(--leaf);font-weight:600">Read the original ↗</a><span>·</span>
          <button class="save-link" data-url="${e(it.url)}" data-title="${e(it.title)}" data-src="radar" style="border:0;background:none;padding:0;color:var(--leaf);font-weight:600;font-size:12.5px">${saved ? 'Saved ✓' : 'Save'}</button></div>
      </article>`;
    }
    const empty = d => d.offline ? '<div class="empty">The radar needs a connection the first time. Open it online once and it will be cached.</div>'
      : '<div class="empty">The radar fills itself automatically: a GitHub Action collects new engineering stories every Monday and Thursday. The first run happens right after deployment — check back in a few minutes.</div>';
    return { load, card, ago, empty, CAT };
  })();
  function radarSection(title, items, data, moreHref = '#/radar') {
    return `<section class="section"><div class="section-head"><h2>${title}</h2><a href="${moreHref}">Full radar →</a></div>
      ${data.generatedAt ? `<p class="muted radar-updated">Updated ${Radar.ago(data.generatedAt)} · ${data.newThisRun || 0} new in the last refresh</p>` : ''}
      ${items.length ? `<div class="grid c3">${items.map(Radar.card).join('')}</div>` : Radar.empty(data)}</section>`;
  }
  // one global handler for radar "Save" buttons (feed/library pages handle their own)
  document.addEventListener('click', ev => { const b = ev.target.closest('.save-link[data-src="radar"]'); if (!b) return; const on = Store.saveLink({ url: b.dataset.url, title: b.dataset.title, src: 'radar' }); b.textContent = on ? 'Saved ✓' : 'Save'; toast(on ? 'Saved to Library' : 'Removed'); });
  function bindSaveLinks() {}

  /* ---------------- helpers ---------------- */
  const keyOf = it => `${it.kind}:${it.id}`;
  const hrefOf = it => `#/${it.kind}/${it.id}`;
  const slugTag = t => encodeURIComponent(t.toLowerCase());
  const logo = (c, size) => `<span class="logo" style="background:${c.color}${size ? `;width:${size}px;height:${size}px;font-size:${size * .42}px;border-radius:${size * .28}px` : ''}">${c.name[0]}</span>`;
  const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800); };
  const tick = it => Store.isDone(keyOf(it)) ? '<span class="done-tick" title="Finished">✓</span>' : '';
  const kindLabel = it => it.kind === 'paper' ? 'Paper' : it.kind === 'concept' ? 'Primer' : it.kind === 'guide' ? 'Playbook' : D.company(it.company).name;
  const sub = it => it.kind === 'paper' ? it.year : it.kind === 'concept' ? 'Primer' : it.kind === 'guide' ? 'Playbook' : D.company(it.company).name;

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
  function conceptCard(x) {
    return `<a class="card concept-card" href="${hrefOf(x)}">${tick(x)}
      <span class="eyebrow">Primer · ${x.mins} min</span>
      <h3>${e(x.title)}</h3>
      <p>${e(x.blurb)}</p>
      <div class="meta"><div class="tags">${x.tags.map(t => `<span class="tag leaf">${e(t)}</span>`).join('')}</div></div>
    </a>`;
  }
  function guideCard(x, n) {
    return `<a class="card guide-card" href="${hrefOf(x)}">${tick(x)}
      <span class="eyebrow">${n ? `Playbook ${n} · ` : 'Playbook · '}${e(x.step)} · ${x.mins} min</span>
      <h3>${e(x.title)}</h3>
      <p>${e(x.blurb)}</p>
      <div class="meta"><div class="tags">${x.tags.map(t => `<span class="tag">${e(t)}</span>`).join('')}</div></div>
    </a>`;
  }
  const anyCard = it => it.kind === 'paper' ? paperCard(it) : it.kind === 'concept' ? conceptCard(it) : it.kind === 'guide' ? guideCard(it) : postCard(it);
  function companyCard(c) {
    const n = D.posts.filter(p => p.company === c.id).length;
    return `<a class="card company-card" href="#/company/${c.id}">${logo(c)}<div class="info"><h3>${e(c.name)}</h3><p>${e(c.tagline)}</p><div class="meta" style="padding-top:2px">${n} distilled posts</div></div></a>`;
  }
  const footer = () => `<footer class="footer"><span>Devstop — the one stop for serious backend engineers.</span><span>Papers, primers and summaries are original write-ups. Company names belong to their owners.</span></footer>`;

  function dailyPick() {
    const all = [...D.papers, ...D.posts]; const d = new Date();
    const n = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
    return all[(n * 7) % all.length];
  }
  function related(it, n = 3) {
    const tags = new Set(it.tags.map(t => t.toLowerCase()));
    return D.all().filter(x => x !== it).map(x => {
      let s = x.tags.filter(t => tags.has(t.toLowerCase())).length * 3;
      if (it.company && x.company === it.company) s += 1;
      if (x.kind !== it.kind) s += 0.5; // prefer mixing papers, posts and primers
      if (Store.isDone(keyOf(x))) s -= 1;
      return [s, x];
    }).filter(([s]) => s >= 3).sort((a, b) => b[0] - a[0]).slice(0, n).map(([, x]) => x);
  }
  function pathsContaining(it) { const k = keyOf(it); return D.paths.filter(p => p.steps.includes(k)); }
  function allTags() {
    const m = new Map();
    D.all().forEach(x => x.tags.forEach(t => { const k = t.toLowerCase(); const v = m.get(k) || { label: t, n: 0 }; v.n++; m.set(k, v); }));
    return [...m.values()].filter(v => v.n >= 2).sort((a, b) => b.n - a.n);
  }

  function setNav(name) { document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === name)); }
  function cleanup() {
    if (activeFeed) { activeFeed.stop(); activeFeed = null; }
    if (observer) { observer.disconnect(); observer = null; }
    if (scrollHandler) { removeEventListener('scroll', scrollHandler); scrollHandler = null; }
    $('#readProgress').style.width = '0';
  }
  const quickTiles = () => `<div class="tiles">
      <a class="tile" href="#/radar"><b>Engineering Radar</b><span>Fresh stories from top tech blogs, auto-updated</span></a>
      <a class="tile" href="#/playbooks"><b>Playbooks</b><span>API design, versioning, security & scaling guides</span></a>
      <a class="tile" href="#/concepts"><b>Concepts</b><span>${D.concepts.length} primers that connect everything</span></a>
      <a class="tile" href="#/interview"><b>Interview Prep</b><span>Every interview question, plus quiz mode</span></a>
      <a class="tile" href="#/paths"><b>Reading Paths</b><span>${D.paths.length} curated tracks with progress</span></a>
      <a class="tile" href="#/library"><b>Your Library</b><span>Saved, finished, notes, streak</span></a>
    </div>`;

  /* ---------------- views ---------------- */
  function home() {
    setNav('home');
    const pick = dailyPick(); const pc = pick.kind === 'blog' ? D.company(pick.company) : null;
    const recent = Store.recent().map(k => D.ref(k)).filter(Boolean).slice(0, 6);
    const featuredPapers = ['dynamo', 'kafka', 'raft', 'spanner', 'attention', 'vllm', 'dataflow-model', 'tail-at-scale'].map(D.paper);
    const freshPosts = [...D.posts].sort((a, b) => b.year - a.year).slice(0, 6);
    app.innerHTML = `<div class="view">
      <section class="hero">
        <div class="hero-copy">
          <span class="eyebrow">The one stop for serious backend engineers</span>
          <h1>The ideas that built modern systems, <em>distilled</em>.</h1>
          <p>Landmark papers written out in full, the best engineering posts from top tech companies summarised in depth, primers that connect them, and an endless feed of must-reads on distributed systems, microservices, system design and AI.</p>
          <div class="hero-stats">
            <div><b>${D.papers.length}</b><span>papers in full</span></div>
            <div><b>${D.posts.length}</b><span>company posts</span></div>
            <div><b>${D.concepts.length}</b><span>primers</span></div>
            <div><b>∞</b><span>live feed</span></div>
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
      ${quickTiles()}
      <div id="homeRadar"></div>

      ${recent.length ? `<section class="section"><div class="section-head"><h2>Continue reading</h2><a href="#/library">Library →</a></div><div class="row-scroll">${recent.map(anyCard).join('')}</div></section>` : ''}

      <section class="section"><div class="section-head"><h2>Staff-level playbooks</h2><a href="#/playbooks">All playbooks →</a></div>
        <div class="row-scroll">${D.guides.map((x, i) => guideCard(x, i + 1)).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Start with the fundamentals</h2><a href="#/concepts">All primers →</a></div>
        <div class="row-scroll">${D.concepts.slice(0, 8).map(conceptCard).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Top tech blogs</h2><a href="#/companies">All ${D.companies.length} →</a></div>
        <div class="grid c3">${D.companies.slice(0, 6).map(companyCard).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Landmark papers</h2><a href="#/papers">The full library →</a></div>
        <div class="row-scroll">${featuredPapers.map(paperCard).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Recently distilled posts</h2><a href="#/companies">Browse →</a></div>
        <div class="grid c3">${freshPosts.map(x => postCard(x)).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Reading paths</h2><a href="#/paths">All paths →</a></div>
        <div class="grid c3">${['interview', 'consensus', 'ai'].map(id => pathCard(D.paths.find(p => p.id === id))).join('')}</div></section>

      <section class="section"><div class="section-head"><h2>Fresh in the must-read feed</h2><a href="#/feed">Open feed →</a></div>
        <div class="feed-list" id="homeFeed">${'<div class="skeleton"></div>'.repeat(3)}</div></section>
      ${footer()}
    </div>`;
    Radar.load().then(d => { const el = $('#homeRadar'); if (el && (d.items || []).length) el.innerHTML = radarSection('This week on the Engineering Radar', d.items.slice(0, 6), d); });
    bindSaveLinks();
    const box = $('#homeFeed'); let shown = 0;
    activeFeed = Feed.create({ topic: 'all', source: 'hn',
      onItems: items => { if (!shown) box.innerHTML = ''; items.slice(0, 5 - shown).forEach(i => box.insertAdjacentHTML('beforeend', Feed.itemHTML(i))); shown = box.children.length; },
      onState: s => { if (s === 'error') box.innerHTML = `<div class="feed-status">The live feed needs an internet connection. <a href="#/feed" style="color:var(--leaf)">Try the feed →</a></div>`; } });
    activeFeed.more();
  }

  function playbooks() {
    setNav('playbooks');
    app.innerHTML = `<div class="view">
      <div class="page-head"><span class="eyebrow">Playbooks</span><h1>How staff engineers design and scale systems</h1>
        <p>Long-form, opinionated guides that walk every decision in order — designing APIs that survive retries, races and outages; evolving them without breaking web, mobile or partner clients; securing them; and scaling the API, the database and the whole system from zero to 100 million users. Each ends with a checklist and interview answers.</p></div>
      <div class="grid c2">${D.guides.map((x, i) => guideCard(x, i + 1)).join('')}</div>
      <section class="section"><div class="section-head"><h2>Read them as a path</h2><a href="#/paths">All paths →</a></div>
        <div class="grid c2">${pathCard(D.paths.find(p => p.id === 'playbooks'))}</div></section>
      ${footer()}</div>`;
  }

  function concepts() {
    setNav('concepts');
    app.innerHTML = `<div class="view">
      <div class="page-head"><span class="eyebrow">Concepts</span><h1>Primers that connect everything</h1>
        <p>Short, dense explanations of the building blocks that papers and engineering posts assume you know. Each primer links out to the papers and company posts where the idea was born or battle-tested.</p></div>
      <div class="grid c3">${D.concepts.map(conceptCard).join('')}</div>${footer()}</div>`;
  }

  function companies() {
    setNav('companies');
    app.innerHTML = `<div class="view">
      <div class="page-head"><span class="eyebrow">Top tech blogs</span><h1>Engineering blogs worth your time</h1>
        <p>${D.companies.length} companies whose engineering writing shaped how we build backends. ${D.posts.length} landmark posts, each summarised in depth — enough that you rarely need to open the original — with the reference at the end.</p></div>
      <div id="coRadar"><div class="skeleton" style="height:120px"></div></div>
      <section class="section"><div class="section-head"><h2>The companies</h2></div><div class="grid c3">${D.companies.map(companyCard).join('')}</div></section>
      <section class="section"><div class="section-head"><h2>All distilled posts</h2></div>
        <div class="chips" id="tagChips"></div>
        <div class="grid c3" id="postGrid"></div></section>
      ${footer()}</div>`;
    const counts = {}; D.posts.forEach(p => p.tags.forEach(t => counts[t] = (counts[t] || 0) + 1));
    const tags = ['All', ...Object.keys(counts).sort((a, b) => counts[b] - counts[a]).slice(0, 16)];
    let cur = 'All';
    const draw = () => {
      $('#tagChips').innerHTML = tags.map(t => `<button class="chip ${t === cur ? 'active' : ''}" data-t="${e(t)}">${e(t)}</button>`).join('');
      $('#postGrid').innerHTML = D.posts.filter(p => cur === 'All' || p.tags.includes(cur)).map(x => postCard(x)).join('');
    };
    app.onclick = ev => { const c = ev.target.closest('.chip'); if (c) { cur = c.dataset.t; draw(); } };
    bindSaveLinks();
    Radar.load().then(d => { const el = $('#coRadar'); if (el) el.innerHTML = radarSection('Engineering Radar — latest from the tech giants', (d.items || []).slice(0, 6), d).replace('<section class="section">', '<section class="section" style="margin-top:8px">'); });
    draw();
  }

  function radar(params) {
    setNav('radar');
    app.innerHTML = `<div class="view"><div class="page-head"><span class="eyebrow">Engineering Radar · auto-updated</span><h1>What the tech giants are building and fixing</h1>
      <p>New engineering stories from top company blogs — migrations, outages and postmortems, new systems, scaling and database changes — collected automatically every Monday and Thursday.</p></div>
      <div id="radarBody"><div class="skeleton" style="height:200px"></div></div>${footer()}</div>`;
    let cat = params.get('cat') || 'All', co = params.get('co') || 'All';
    bindSaveLinks();
    Radar.load().then(d => {
      const box = $('#radarBody'); if (!box) return;
      const items = d.items || [];
      if (!items.length) { box.innerHTML = Radar.empty(d); return; }
      const cats = ['All', ...Object.keys(Radar.CAT).filter(k => items.some(i => i.categories.includes(k)))];
      const cos = ['All', ...[...new Set(items.map(i => i.company))].sort()];
      const draw = () => {
        const list = items.filter(i => (cat === 'All' || i.categories.includes(cat)) && (co === 'All' || i.company === co));
        const groups = {}; list.forEach(i => { const m = i.date.slice(0, 7); (groups[m] = groups[m] || []).push(i); });
        box.innerHTML = `<p class="muted radar-updated">Last refreshed ${Radar.ago(d.generatedAt)} · ${items.length} stories tracked · ${Object.values(d.sources || {}).filter(s => s.ok).length} blogs monitored</p>
          <div class="chips">${cats.map(k => `<button class="chip ${k === cat ? 'active' : ''}" data-cat="${e(k)}">${e(k)}</button>`).join('')}</div>
          <div class="chips" style="margin-top:-8px">${cos.map(k => `<button class="chip ${k === co ? 'active' : ''}" data-co="${e(k)}">${e(k)}</button>`).join('')}</div>
          ${list.length ? Object.entries(groups).map(([m, l]) => `<section class="section" style="margin-top:26px"><div class="section-head"><h2>${new Date(m + '-01T00:00:00').toLocaleString('en', { month: 'long', year: 'numeric' })}</h2><span class="muted">${l.length}</span></div><div class="grid c2">${l.map(Radar.card).join('')}</div></section>`).join('') : '<div class="empty">No stories match these filters.</div>'}`;
      };
      box.onclick = ev => { const a = ev.target.closest('[data-cat]'), b = ev.target.closest('[data-co]'); if (a) { cat = a.dataset.cat; draw(); } if (b) { co = b.dataset.co; draw(); } };
      draw();
    });
  }

  function company(id) {
    setNav('companies');
    const c = D.company(id); if (!c) return notFound();
    const list = D.posts.filter(p => p.company === id);
    app.innerHTML = `<div class="view">
      <a class="back" href="#/companies">← All tech blogs</a>
      <div class="co-hero">${logo(c)}<div><h1>${e(c.name)} Engineering</h1><p>${e(c.tagline)}</p></div></div>
      <div class="grid c2">${list.map(x => postCard(x, false)).join('')}</div>
      <div id="coLatest"></div>
      <p class="muted" style="margin-top:22px;font-size:13.5px">Original blog: <a href="${c.blog}" target="_blank" rel="noopener" style="color:var(--leaf)">${e(c.blog.replace(/^https?:\/\//, ''))}</a></p>
      ${footer()}</div>`;
    bindSaveLinks();
    Radar.load().then(d => { const el = $('#coLatest'); const l = (d.items || []).filter(i => i.companyId === id).slice(0, 6); if (el && l.length) el.innerHTML = radarSection(`Latest from ${e(c.name)} — on the radar`, l, d, `#/radar?co=${encodeURIComponent(l[0].company)}`); });
  }

  function papers() {
    setNav('papers');
    const tags = ['All', 'Foundations', 'Consensus', 'Storage', 'NoSQL', 'Streaming', 'Batch', 'Consistency', 'Caching', 'Reliability', 'Observability', 'Orchestration', 'Security', 'AI'];
    let cur = 'All', sort = 'year';
    app.innerHTML = `<div class="view">
      <div class="page-head"><span class="eyebrow">The paper library</span><h1>Papers that changed how software is built</h1>
        <p>A fixed canon of ${D.papers.length} landmark papers — from Lamport’s clocks to LLM serving. Each one is written out in full: the problem, the design, the trade-offs, what it changed, and how it shows up in the Spring Boot, Kafka and Kubernetes systems you build today. No PDFs needed.</p></div>
      <div class="chips" id="pChips"></div>
      <div class="grid c3" id="pGrid"></div>
      ${footer()}</div>`;
    const draw = () => {
      $('#pChips').innerHTML = tags.map(t => `<button class="chip ${t === cur ? 'active' : ''}" data-t="${t}">${t}</button>`).join('') +
        `<button class="chip" data-sort="1">${sort === 'year' ? 'Oldest first ↑' : 'Newest first ↓'}</button>`;
      let list = D.papers.filter(p => cur === 'All' || p.tags.includes(cur));
      list = [...list].sort((a, b) => sort === 'year' ? a.year - b.year : b.year - a.year);
      $('#pGrid').innerHTML = list.map(paperCard).join('');
    };
    app.onclick = ev => { const c = ev.target.closest('.chip'); if (!c) return; if (c.dataset.sort) sort = sort === 'year' ? 'new' : 'year'; else cur = c.dataset.t; draw(); };
    draw();
  }

  function topic(tag) {
    setNav('');
    const t = decodeURIComponent(tag).toLowerCase();
    const items = D.all().filter(x => x.tags.some(y => y.toLowerCase() === t));
    const label = (items[0] && items[0].tags.find(y => y.toLowerCase() === t)) || t;
    const group = (k, title) => { const l = items.filter(x => x.kind === k); return l.length ? `<section class="section"><div class="section-head"><h2>${title}</h2><span class="muted">${l.length}</span></div><div class="grid c3">${l.map(anyCard).join('')}</div></section>` : ''; };
    app.innerHTML = `<div class="view"><a class="back" href="#/more">← All topics</a>
      <div class="page-head"><span class="eyebrow">Topic</span><h1>${e(label)}</h1><p>${items.length} reads across primers, papers and company posts.</p>
      <p style="margin-top:12px"><a class="btn" href="#/feed?q=${encodeURIComponent(label)}">Live feed on ${e(label)} →</a></p></div>
      ${items.length ? group('guide', 'Playbooks') + group('concept', 'Primers') + group('paper', 'Papers') + group('blog', 'Company posts') : '<div class="empty">Nothing here yet.</div>'}
      ${footer()}</div>`;
  }

  function more() {
    setNav('more');
    app.innerHTML = `<div class="view"><div class="page-head"><span class="eyebrow">Explore</span><h1>Everything on Devstop</h1></div>
      ${quickTiles()}
      <section class="section"><div class="section-head"><h2>Browse by topic</h2></div>
      <div class="chips topic-cloud">${allTags().map(t => `<a class="chip" href="#/topic/${slugTag(t.label)}">${e(t.label)} <span class="muted">${t.n}</span></a>`).join('')}</div></section>
      ${footer()}</div>`;
  }

  function feed(params) {
    setNav('feed');
    const q = (params.get('q') || '').trim();
    const topicId = Feed.TOPICS[params.get('topic')] ? params.get('topic') : 'all';
    const src = ['all', 'rss', 'hn', 'dev'].includes(params.get('src')) ? params.get('src') : 'all';
    const srcLabel = { all: 'All sources', rss: 'Engineering blogs', hn: 'Hacker News', dev: 'DEV' };
    const qs = (o) => '#/feed?' + new URLSearchParams(Object.assign({ topic: topicId, src }, q ? { q } : {}, o)).toString();
    app.innerHTML = `<div class="view">
      <div class="page-head"><span class="eyebrow">Must-read · live</span><h1>${q ? `Live: “${e(q)}”` : 'The endless must-read feed'}</h1>
        <p>Live from engineering blogs, Hacker News and DEV, filtered to distributed systems, microservices, system design, data and AI. Keep scrolling — it doesn’t run out.</p></div>
      <form class="feed-search" id="feedSearch"><input name="q" type="search" placeholder="Search the live feed — e.g. Kafka, CRDT, vector database" value="${e(q)}" /><button class="btn primary">Search</button>${q ? `<a class="btn ghost" href="${qs({ q: '' }).replace(/&?q=/, '')}">Clear</a>` : ''}</form>
      ${q ? '' : `<div class="chips">${Object.entries(Feed.TOPICS).filter(([k]) => !k.startsWith('__')).map(([k, t]) => `<a class="chip ${k === topicId ? 'active' : ''}" href="${qs({ topic: k })}">${t.label}</a>`).join('')}</div>`}
      <div class="chips" style="margin-top:-8px">${Object.entries(srcLabel).map(([k, l]) => `<a class="chip ${k === src ? 'active' : ''}" href="${qs({ src: k })}">${l}</a>`).join('')}</div>
      <div class="feed-list" id="feedList">${'<div class="skeleton"></div>'.repeat(4)}</div>
      <div class="feed-status" id="feedStatus"></div>
      <div id="sentinel" style="height:1px"></div></div>`;
    $('#feedSearch').onsubmit = ev => { ev.preventDefault(); const v = new FormData(ev.target).get('q').trim(); location.hash = v ? qs({ q: v }) : qs({}).replace(/&?q=[^&]*/, ''); };
    const list = $('#feedList'), status = $('#feedStatus'); let first = true;
    activeFeed = Feed.create({ topic: topicId, source: src, query: q,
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
    const next = items.find(i => !Store.isDone(keyOf(i)));
    return `<div class="card path-card" id="path-${pth.id}"><span class="eyebrow">${items.length} reads · ${items.reduce((a, i) => a + i.mins, 0)} min</span>
      <h3 style="font-size:21px">${e(pth.title)}</h3><p>${e(pth.blurb)}</p>
      <ol class="path-steps">${items.map(i => `<li class="${Store.isDone(keyOf(i)) ? 'done' : ''}"><a href="${hrefOf(i)}">${e(i.title)} <span class="muted" style="font-size:12px">· ${e(String(sub(i)))}</span></a></li>`).join('')}</ol>
      <div class="bar"><i style="width:${Math.round(done / items.length * 100)}%"></i></div>
      <div class="meta">${done}/${items.length} complete${next ? ` · <a href="${hrefOf(next)}" style="color:var(--leaf);font-weight:600">${done ? 'Continue' : 'Start'} →</a>` : ' · path complete 🎉'}</div></div>`;
  }
  function paths() {
    setNav('paths');
    app.innerHTML = `<div class="view"><div class="page-head"><span class="eyebrow">Reading paths</span><h1>Curated paths, in the right order</h1>
      <p>Primers, papers and company posts sequenced so each one builds on the last. Mark reads as finished and your progress shows up here.</p></div>
      <div class="grid c2">${D.paths.map(pathCard).join('')}</div>${footer()}</div>`;
  }

  /* ---------------- interview prep ---------------- */
  function extractQuestions(docs) {
    const qs = [];
    for (const d of docs) {
      const m = d.body.match(/^> \[!INTERVIEW\][^\n]*\n((?:>.*\n?)*)/m); if (!m) continue;
      m[1].split('\n').map(l => l.replace(/^>\s?/, '')).filter(l => /^\s*-\s/.test(l)).forEach(l => {
        const t = l.replace(/^\s*-\s*/, '');
        const mm = t.match(/^\*([^*]+)\*\s*(.*)$/);
        if (mm) qs.push({ q: mm[1].trim(), a: mm[2].trim(), it: d.it }); else qs.push({ q: t, a: '', it: d.it });
      });
    }
    return qs;
  }
  async function interview(params) {
    setNav('interview');
    app.innerHTML = `<div class="view"><div class="page-head"><span class="eyebrow">Interview prep</span><h1>Every interview angle, in one place</h1><p>Questions collected from every paper, post and primer, with crisp model answers. Practise in quiz mode, then jump to the source for depth.</p></div><div class="skeleton" style="height:200px"></div></div>`;
    const docs = await Content.all(); if (!location.hash.startsWith('#/interview')) return;
    const qs = extractQuestions(docs); const kinds = { all: 'All', guide: 'Playbooks', concept: 'Primers', paper: 'Papers', blog: 'Company posts' };
    let filter = 'all', quizMode = params.get('mode') === 'quiz', order = [], idx = 0, shown = false;
    const pool = () => qs.filter(x => filter === 'all' || x.it.kind === filter);
    const shuffle = () => { order = pool().map((_, i) => i).sort(() => Math.random() - .5); idx = 0; shown = false; };
    function draw() {
      const list = pool(); const qz = Store.quiz();
      const head = `<div class="page-head"><span class="eyebrow">Interview prep</span><h1>Every interview angle, in one place</h1><p>${qs.length} questions from ${new Set(qs.map(x => keyOf(x.it))).size} reads, with model answers. Practise in quiz mode, then jump to the source for depth.</p></div>
        <div class="chips">${Object.entries(kinds).map(([k, l]) => `<button class="chip ${k === filter ? 'active' : ''}" data-f="${k}">${l}</button>`).join('')}
        <button class="chip ${quizMode ? 'active' : ''}" data-quiz="1">${quizMode ? '✓ Quiz mode' : 'Quiz mode'}</button></div>`;
      if (quizMode) {
        if (!order.length) shuffle();
        const x = list[order[idx % order.length]];
        app.innerHTML = `<div class="view">${head}
          <div class="quiz-card"><span class="eyebrow">Question ${idx % order.length + 1} of ${order.length} · from ${e(kindLabel(x.it))}</span>
            <h2>${MD.inline(x.q)}</h2>
            ${shown ? `<div class="quiz-answer prose">${x.a ? MD.inline(x.a) : 'Open the source to review the full answer.'}</div>
              <div class="actions"><button class="btn" data-mark="0">Need to revise</button><button class="btn on" data-mark="1">Knew it</button><a class="btn ghost" href="${hrefOf(x.it)}">Read: ${e(x.it.title)} →</a></div>`
              : `<div class="actions"><button class="btn primary" id="reveal">Reveal answer</button><button class="btn ghost" data-skip="1">Skip</button></div>`}
            <div class="meta" style="margin-top:14px">Session record: ${qz.known}/${qz.seen} known</div></div>${footer()}</div>`;
      } else {
        const groups = {}; list.forEach(x => (groups[keyOf(x.it)] = groups[keyOf(x.it)] || { it: x.it, qs: [] }).qs.push(x));
        app.innerHTML = `<div class="view">${head}<div class="iv-list">${Object.values(groups).map(g => `<section class="card iv-group">
          <a href="${hrefOf(g.it)}" class="iv-src"><span class="eyebrow">${e(kindLabel(g.it))}</span><h3>${e(g.it.title)}</h3></a>
          ${g.qs.map(x => `<details><summary>${MD.inline(x.q)}</summary>${x.a ? `<p>${MD.inline(x.a)}</p>` : ''}</details>`).join('')}</section>`).join('')}</div>${footer()}</div>`;
      }
    }
    app.onclick = ev => {
      const f = ev.target.closest('[data-f]'); if (f) { filter = f.dataset.f; shuffle(); draw(); return; }
      if (ev.target.closest('[data-quiz]')) { quizMode = !quizMode; shuffle(); draw(); return; }
      if (ev.target.id === 'reveal') { shown = true; draw(); return; }
      const mk = ev.target.closest('[data-mark]'); if (mk) { Store.quizMark(mk.dataset.mark === '1'); idx++; shown = false; draw(); window.scrollTo(0, 0); return; }
      if (ev.target.closest('[data-skip]')) { idx++; shown = false; draw(); }
    };
    draw();
  }

  function library() {
    setNav('library');
    const saved = Store.saved().map(D.ref).filter(Boolean), done = Store.done().map(D.ref).filter(Boolean), links = Store.savedLinks();
    const notes = Store.notes().map(([k, v]) => [D.ref(k), v]).filter(([x]) => x);
    const pDone = D.papers.filter(p => Store.isDone(keyOf(p))).length, bDone = D.posts.filter(p => Store.isDone(keyOf(p))).length, cDone = D.concepts.filter(p => Store.isDone(keyOf(p))).length;
    const qz = Store.quiz();
    app.innerHTML = `<div class="view"><div class="page-head"><span class="eyebrow">Your library</span><h1>Reading progress</h1><p>Saved on this device. Nothing leaves your browser.</p></div>
      <div class="stat-row">
        <div class="stat"><b>${Store.streak()}</b><span>day streak</span></div>
        <div class="stat"><b>${cDone}/${D.concepts.length}</b><span>primers finished</span></div>
        <div class="stat"><b>${pDone}/${D.papers.length}</b><span>papers finished</span></div>
        <div class="stat"><b>${bDone}/${D.posts.length}</b><span>company posts finished</span></div>
        <div class="stat"><b>${qz.seen ? Math.round(qz.known / qz.seen * 100) + '%' : '—'}</b><span>quiz accuracy (${qz.seen} answered)</span></div>
      </div>
      <section class="section"><div class="section-head"><h2>Saved</h2></div>${saved.length ? `<div class="grid c3">${saved.map(anyCard).join('')}</div>` : '<div class="empty">Tap “Save” on any paper, primer or post to keep it here.</div>'}</section>
      <section class="section"><div class="section-head"><h2>Your notes</h2></div>${notes.length ? `<div class="grid c2">${notes.map(([x, v]) => `<a class="card" href="${hrefOf(x)}#notes"><span class="eyebrow">${e(kindLabel(x))}</span><h3>${e(x.title)}</h3><p class="note-preview">${e(v.slice(0, 220))}${v.length > 220 ? '…' : ''}</p></a>`).join('')}</div>` : '<div class="empty">Notes you write at the end of any article appear here.</div>'}</section>
      <section class="section"><div class="section-head"><h2>Saved from the feed</h2></div>${links.length ? `<div class="feed-list">${links.map(l => `<article class="card feed-item"><div class="feed-src" style="background:${Feed.SRC_STYLE[l.src][1]}">${Feed.SRC_STYLE[l.src][0]}</div><div><a href="${e(l.url)}" target="_blank" rel="noopener"><h3>${e(l.title)}</h3></a><div class="meta"><button class="save-link" data-url="${e(l.url)}" style="border:0;background:none;padding:0;color:var(--clay);font-weight:600;font-size:12.5px">Remove</button></div></div></article>`).join('')}</div>` : '<div class="empty">Save articles from the must-read feed to read later.</div>'}</section>
      <section class="section"><div class="section-head"><h2>Finished</h2></div>${done.length ? `<div class="grid c3">${done.map(anyCard).join('')}</div>` : '<div class="empty">Finished reads appear here.</div>'}</section>
      ${footer()}</div>`;
    app.onclick = ev => { const b = ev.target.closest('.save-link'); if (b) { Store.saveLink({ url: b.dataset.url }); library(); } };
  }

  /* ---------------- reader ---------------- */
  async function article(kind, id, anchor) {
    const it = kind === 'paper' ? D.paper(id) : kind === 'concept' ? D.concept(id) : kind === 'guide' ? D.guide(id) : D.post(id); if (!it) return notFound();
    setNav(kind === 'paper' ? 'papers' : kind === 'concept' ? 'concepts' : kind === 'guide' ? 'playbooks' : 'companies');
    const k = keyOf(it); Store.opened(k);
    const c = kind === 'blog' ? D.company(it.company) : null;
    app.innerHTML = `<div class="view"><div class="reader"><div class="reader-main"><div class="skeleton" style="height:40px;margin-bottom:14px"></div><div class="skeleton" style="height:300px"></div></div></div></div>`;
    let text;
    try { text = await Content.get(it); }
    catch (err) { app.innerHTML = `<div class="view empty">Couldn’t load this article. If you’re offline, open it once while online and it will be cached.</div>`; return; }
    if (!location.hash.startsWith(`#/${kind}/${id}`)) return; // navigated away while loading
    const { meta, body } = MD.frontMatter(text); const { html, toc } = MD.render(body);
    const words = body.split(/\s+/).length;
    const seq = kind === 'paper' ? [...D.papers].sort((a, b) => a.year - b.year) : kind === 'concept' ? D.concepts : kind === 'guide' ? D.guides : D.posts;
    const next = seq[(seq.indexOf(it) + 1) % seq.length];
    const rel = related(it); const inPaths = pathsContaining(it);
    const back = kind === 'paper' ? ['#/papers', 'Paper library'] : kind === 'concept' ? ['#/concepts', 'All primers'] : kind === 'guide' ? ['#/playbooks', 'All playbooks'] : [`#/company/${c.id}`, `${c.name} Engineering`];
    const eyebrow = kind === 'paper' ? `Paper · ${it.year} · ${e(it.venue)}` : kind === 'concept' ? 'Concept primer' : kind === 'guide' ? `Staff-level playbook · ${e(it.step)}` : `${e(c.name)} Engineering · ${it.year}`;
    const refs = kind === 'blog' ? `<div class="refs"><h4>Reference</h4>
        <a href="https://www.google.com/search?q=${encodeURIComponent(`${c.name} engineering blog "${it.original}"`)}" target="_blank" rel="noopener">Original post: “${e(it.original)}” — ${e(c.name)}, ${it.year} ↗</a>
        <a href="${c.blog}" target="_blank" rel="noopener">${e(c.name)} engineering blog ↗</a>
        <p class="muted" style="font-size:12.5px;margin:10px 0 0">This summary is an independent write-up in our own words, with added context and interview notes.</p></div>` : '';
    const pathBox = inPaths.length ? `<div class="path-ctx">${inPaths.map(p => { const i = p.steps.indexOf(k); const nx = p.steps[i + 1] && D.ref(p.steps[i + 1]);
        return `<div><span class="eyebrow">Path · ${e(p.title)} · step ${i + 1} of ${p.steps.length}</span>${nx ? `<a href="${hrefOf(nx)}">Next in path: ${e(nx.title)} →</a>` : '<span>Final step of this path 🎉</span>'}</div>`; }).join('')}</div>` : '';
    const pos = Store.pos(k);
    app.innerHTML = `<div class="view"><div class="reader">
      <article class="reader-main">
        <a class="back" href="${back[0]}">← ${e(back[1])}</a>
        <header class="article-head">
          <span class="eyebrow">${eyebrow}</span>
          <h1>${e(it.title)}</h1>
          <div class="byline">${kind === 'paper' ? `<span>${e(it.authors)}</span>` : ''}<span>${it.mins} min read · ${words.toLocaleString()} words</span>
            <span class="tag-links">${it.tags.map(t => `<a href="#/topic/${slugTag(t)}">${e(t)}</a>`).join('')}</span></div>
        </header>
        ${meta.tldr ? `<div class="tldr"><span class="eyebrow">In one breath</span><p>${MD.inline(meta.tldr)}</p></div>` : ''}
        <div class="actions">
          ${pos > 0.08 && pos < 0.95 ? `<button class="btn primary" id="resumeBtn">Resume at ${Math.round(pos * 100)}%</button>` : ''}
          <button class="btn ${Store.isSaved(k) ? 'on' : ''}" id="saveBtn">${Store.isSaved(k) ? 'Saved' : 'Save'}</button>
          <button class="btn ${Store.isDone(k) ? 'on' : ''}" id="doneBtn">${Store.isDone(k) ? 'Finished ✓' : 'Mark finished'}</button>
          <button class="btn ghost" id="shareBtn">Share</button>
          <span class="font-ctl"><button data-fs="-1" aria-label="Smaller text">A−</button><button data-fs="1" aria-label="Larger text">A+</button></span>
        </div>
        ${pathBox}
        <div class="prose" id="prose">${html}</div>
        ${refs}
        <section class="notes-box" id="notes"><h4>Your notes</h4><textarea id="noteArea" placeholder="Write what you learned, how it maps to your system, or questions to revisit… (saved on this device)">${e(Store.note(k))}</textarea><div class="meta" id="noteStatus">${Store.note(k) ? 'Saved' : ''}</div></section>
        <div class="end-actions"><button class="btn ${Store.isDone(k) ? 'on' : ''}" id="doneBtn2">${Store.isDone(k) ? 'Finished ✓' : 'Mark as finished'}</button></div>
        ${rel.length ? `<div class="next-up"><span class="eyebrow">Related reads</span><div class="grid c3" style="margin-top:12px">${rel.map(anyCard).join('')}</div></div>` : ''}
        <div class="next-up"><span class="eyebrow">Up next</span><div style="margin-top:12px">${anyCard(next)}</div></div>
      </article>
      <aside class="toc"><span class="eyebrow">On this page</span>${toc.filter(t => t.lvl > 1).map(t => `<a href="javascript:void 0" data-id="${t.id}" class="h${t.lvl}">${e(t.text)}</a>`).join('')}</aside>
    </div>${footer()}</div>`;
    window.scrollTo(0, 0);
    applyFont();
    const setDone = on => ['#doneBtn', '#doneBtn2'].forEach(s => { const b = $(s); b.classList.toggle('on', on); b.textContent = on ? 'Finished ✓' : (s === '#doneBtn' ? 'Mark finished' : 'Mark as finished'); });
    $('#saveBtn').onclick = ev => { const on = Store.toggleSave(k); ev.target.classList.toggle('on', on); ev.target.textContent = on ? 'Saved' : 'Save'; toast(on ? 'Saved to Library' : 'Removed from Library'); };
    $('#doneBtn').onclick = $('#doneBtn2').onclick = () => { const on = Store.toggleDone(k); setDone(on); if (on) toast(`Nice — ${Store.streak()} day streak`); };
    $('#shareBtn').onclick = async () => { const url = location.href; try { if (navigator.share) await navigator.share({ title: it.title, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (err) {} };
    const rb = $('#resumeBtn'); if (rb) rb.onclick = () => { const h = document.documentElement; window.scrollTo({ top: pos * (h.scrollHeight - innerHeight), behavior: 'smooth' }); };
    let nt; $('#noteArea').oninput = ev => { $('#noteStatus').textContent = 'Saving…'; clearTimeout(nt); nt = setTimeout(() => { Store.setNote(k, ev.target.value); $('#noteStatus').textContent = ev.target.value.trim() ? 'Saved' : ''; }, 500); };
    app.onclick = ev => {
      const f = ev.target.closest('[data-fs]'); if (f) { const v = Math.min(21, Math.max(14, (parseFloat(localStorage.getItem('devstop.fs')) || 16.5) + (+f.dataset.fs))); localStorage.setItem('devstop.fs', v); applyFont(); }
      const t = ev.target.closest('.toc a'); if (t) { document.getElementById(t.dataset.id).scrollIntoView({ behavior: 'smooth' }); }
    };
    const heads = [...document.querySelectorAll('#prose h2, #prose h3')];
    scrollHandler = () => {
      const h = document.documentElement; const pct = h.scrollTop / Math.max(1, h.scrollHeight - innerHeight);
      $('#readProgress').style.width = pct * 100 + '%';
      if (h.scrollTop > 200) Store.setPos(k, pct);
      let cur = heads[0]; for (const x of heads) if (x.getBoundingClientRect().top < 120) cur = x;
      document.querySelectorAll('.toc a').forEach(a => a.classList.toggle('active', cur && a.dataset.id === cur.id));
    };
    addEventListener('scroll', scrollHandler, { passive: true }); scrollHandler();
    if (anchor === 'notes') setTimeout(() => $('#notes').scrollIntoView(), 50);
    renderMermaid();
  }
  function applyFont() { const v = parseFloat(localStorage.getItem('devstop.fs')); if (v) document.documentElement.style.setProperty('--read-size', v + 'px'); }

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
    const raw = location.hash.slice(1) || '/';
    const [pathPart, q] = raw.split('?'); const params = new URLSearchParams(q || '');
    const [p, anchor] = pathPart.split('#');
    const seg = p.split('/').filter(Boolean);
    const views = { companies, papers, paths, library, concepts, more, playbooks };
    if (!seg.length) home();
    else if (views[seg[0]]) views[seg[0]]();
    else if (seg[0] === 'company') company(seg[1]);
    else if (seg[0] === 'paper' || seg[0] === 'blog' || seg[0] === 'concept' || seg[0] === 'guide') article(seg[0], seg[1], anchor);
    else if (seg[0] === 'topic') topic(seg[1] || '');
    else if (seg[0] === 'feed') feed(params);
    else if (seg[0] === 'interview') interview(params);
    else if (seg[0] === 'radar') radar(params);
    else notFound();
    if (!/^(paper|blog|concept|guide)$/.test(seg[0] || '')) window.scrollTo(0, 0);
    app.focus({ preventScroll: true });
  }
  addEventListener('hashchange', route);

  /* ---------------- listen: read articles aloud, playlists ---------------- */
  const audioGroups = { guide: 'Playbooks', concept: 'Concept primers', paper: 'Papers', blog: 'Tech blogs' };
  const audioId = () => { const m = location.hash.match(/^#\/(paper|blog|concept|guide)\/([^?#/]+)/); return m ? `${m[1]}/${m[2]}` : null; };
  setTimeout(() => window.Listen.init({
    app: 'devstop',
    items: () => D.all().map(x => ({ id: `${x.kind}/${x.id}`, title: x.title, group: x.kind === 'blog' ? `${D.company(x.company).name} blog` : audioGroups[x.kind] })),
    currentId: audioId,
    open: id => { location.hash = '#/' + id; },
    root: () => (audioId() && $('#prose') ? $('.reader-main') : null)
  }));

  /* ---------------- theme + search ---------------- */
  $('#themeBtn').onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t; try { localStorage.setItem('devstop.theme', t); } catch (e) {}
    if (document.querySelector('.mermaid-wrap svg')) route();
  };

  const titleIndex = [
    ...D.all().map(x => ({ t: x.title, s: `${x.kind === 'paper' ? `Paper · ${x.year} · ${x.authors}` : x.kind === 'concept' ? 'Primer' : x.kind === 'guide' ? 'Playbook' : `${D.company(x.company).name} · ${x.year}`}`, h: hrefOf(x), k: `${x.title} ${x.authors || ''} ${x.original || ''} ${x.blurb || ''} ${x.company ? D.company(x.company).name : ''} ${x.tags.join(' ')}`.toLowerCase(), it: x })),
    ...D.companies.map(c => ({ t: `${c.name} Engineering`, s: 'Tech blog', h: `#/company/${c.id}`, k: `${c.name} ${c.tagline}`.toLowerCase() })),
    ...D.paths.map(x => ({ t: x.title, s: 'Reading path', h: '#/paths', k: `${x.title} ${x.blurb}`.toLowerCase() })),
    ...allTags().map(t => ({ t: `Topic: ${t.label}`, s: `${t.n} reads`, h: `#/topic/${slugTag(t.label)}`, k: t.label.toLowerCase() }))
  ];
  const ov = $('#searchOverlay'), inp = $('#searchInput'), res = $('#searchResults');
  let sel = 0, docsLoaded = null;
  const openSearch = () => { ov.hidden = false; inp.value = ''; doSearch(); setTimeout(() => inp.focus(), 30); docsLoaded = docsLoaded || Content.all(); };
  const closeSearch = () => { ov.hidden = true; };
  function snippet(plain, words) {
    const low = plain.toLowerCase(); let i = -1; for (const w of words) { i = low.indexOf(w); if (i >= 0) break; }
    if (i < 0) return '';
    const s = Math.max(0, i - 60), out = plain.slice(s, i + 110);
    let h = e((s ? '…' : '') + out + '…'); words.forEach(w => { h = h.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig'), '<mark>$1</mark>'); });
    return h;
  }
  async function doSearch() {
    const raw = inp.value.trim().toLowerCase(); const q = raw.split(/\s+/).filter(Boolean);
    let hits = q.length ? titleIndex.filter(i => q.every(w => i.k.includes(w))) : titleIndex.slice(0, 8);
    const render = (extra = []) => {
      const all = [...hits.map(h => ({ ...h, sn: '' })), ...extra].slice(0, 40); sel = 0;
      res.innerHTML = all.length ? all.map((h, n) => `<a href="${h.h}" class="${n === 0 ? 'sel' : ''}"><b>${e(h.t)}</b><span>${e(h.s)}</span>${h.sn ? `<span class="sn">${h.sn}</span>` : ''}</a>`).join('')
        : `<div class="feed-status">No matches in Devstop. <a href="#/feed?q=${encodeURIComponent(inp.value.trim())}" style="color:var(--leaf)">Search the live feed →</a></div>`;
    };
    render();
    if (q.length && raw.length >= 3) {
      const docs = await (docsLoaded || Content.all()); if (inp.value.trim().toLowerCase() !== raw) return;
      const seen = new Set(hits.map(h => h.h));
      const body = docs.filter(d => !seen.has(hrefOf(d.it)) && q.every(w => d.plain.toLowerCase().includes(w)))
        .map(d => ({ t: d.it.title, s: `Mentioned in · ${kindLabel(d.it)}`, h: hrefOf(d.it), sn: snippet(d.plain, q) }));
      render(body);
    }
  }
  $('#searchBtn').onclick = openSearch;
  inp.oninput = doSearch;
  ov.onclick = ev => { if (ev.target === ov || ev.target.closest('a')) closeSearch(); };
  addEventListener('keydown', ev => {
    if ((ev.key === '/' || (ev.key === 'k' && (ev.metaKey || ev.ctrlKey))) && ov.hidden && !/input|textarea/i.test(document.activeElement.tagName)) { ev.preventDefault(); openSearch(); }
    else if (!ov.hidden) {
      const as = [...res.querySelectorAll('a')];
      if (ev.key === 'Escape') closeSearch();
      else if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && as.length) { ev.preventDefault(); sel = (sel + (ev.key === 'ArrowDown' ? 1 : -1) + as.length) % as.length; as.forEach((a, n) => a.classList.toggle('sel', n === sel)); as[sel].scrollIntoView({ block: 'nearest' }); }
      else if (ev.key === 'Enter' && as[sel]) { location.hash = as[sel].getAttribute('href'); closeSearch(); }
    }
  });

  route();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  }
})();
