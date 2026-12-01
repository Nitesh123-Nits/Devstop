/* Tiny markdown renderer: headings, paragraphs, lists (nested by indent), code fences
   (```mermaid becomes a diagram), blockquotes, callouts (> [!TIP] Title), tables, hr, inline. */
(function () {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const slug = s => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = esc(s);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
      const ext = /^https?:/.test(u);
      return `<a href="${u}"${ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
    return s;
  }

  function renderList(lines) {
    // lines: raw lines that belong to a list block
    const root = { children: [], indent: -1 };
    const stack = [root];
    for (const raw of lines) {
      const m = raw.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
      if (!m) { // continuation line
        const cur = stack[stack.length - 1];
        const last = cur.children[cur.children.length - 1];
        if (last) last.text += ' ' + raw.trim();
        continue;
      }
      const indent = m[1].length, ordered = /\d/.test(m[2]);
      while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
      let parent = stack[stack.length - 1];
      const item = { text: m[3], children: [], indent, ordered };
      if (parent !== root) {
        const p = parent;
        p.sub = p.sub || { children: [], ordered };
        p.sub.children.push(item);
      } else root.children.push(item);
      stack.push(item);
    }
    const build = (items, ordered) => {
      const tag = ordered ? 'ol' : 'ul';
      return `<${tag}>` + items.map(i => `<li>${inline(i.text)}${i.sub ? build(i.sub.children, i.sub.ordered) : ''}</li>`).join('') + `</${tag}>`;
    };
    return build(root.children, root.children[0] && root.children[0].ordered);
  }

  function render(src, opts = {}) {
    const lines = src.replace(/\r/g, '').split('\n');
    const out = [], toc = [];
    let i = 0;
    while (i < lines.length) {
      let line = lines[i];
      if (!line.trim()) { i++; continue; }

      const fence = line.match(/^```(\w*)/);
      if (fence) {
        const lang = fence[1]; const buf = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        if (lang === 'mermaid') out.push(`<div class="mermaid-wrap"><pre class="mermaid">${esc(buf.join('\n'))}</pre></div>`);
        else out.push(`<pre><code class="lang-${lang}">${esc(buf.join('\n'))}</code></pre>`);
        continue;
      }
      const h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        const lvl = h[1].length, text = inline(h[2]), id = slug(h[2]);
        if (lvl <= 3) toc.push({ lvl, id, text: h[2].replace(/[`*]/g, '') });
        out.push(`<h${lvl} id="${id}">${text}</h${lvl}>`); i++; continue;
      }
      if (/^(---|\*\*\*)\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (/^>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
        const c = buf[0].match(/^\[!(\w+)\]\s*(.*)$/);
        if (c) {
          const kind = c[1].toLowerCase();
          const title = c[2] || ({ tip: 'Key insight', interview: 'Interview angle', note: 'Note' }[kind] || kind);
          out.push(`<div class="callout ${kind}"><span class="callout-title">${inline(title)}</span>${render(buf.slice(1).join('\n')).html}</div>`);
        } else out.push(`<blockquote>${render(buf.join('\n')).html}</blockquote>`);
        continue;
      }
      if (/^\|/.test(line)) {
        const rows = [];
        while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
        const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        const head = cells(rows[0]); const body = rows.slice(2).map(cells);
        out.push(`<table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
        continue;
      }
      if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && (/^\s*([-*]|\d+\.)\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && buf.length))) buf.push(lines[i++]);
        out.push(renderList(buf));
        continue;
      }
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>|\||\s*([-*]|\d+\.)\s)/.test(lines[i])) buf.push(lines[i++].trim());
      out.push(`<p>${inline(buf.join(' '))}</p>`);
    }
    return { html: out.join('\n'), toc };
  }

  function frontMatter(text) {
    const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
    if (!m) return { meta: {}, body: text };
    const meta = {};
    m[1].split('\n').forEach(l => { const k = l.indexOf(':'); if (k > 0) meta[l.slice(0, k).trim()] = l.slice(k + 1).trim(); });
    return { meta, body: text.slice(m[0].length) };
  }

  window.MD = { render, frontMatter, inline, esc, slug };
})();
