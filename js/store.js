/* Local reading state: saved items, finished items, last opened, daily streak. */
window.Store = (function () {
  const KEY = 'devstop.state.v1';
  let s = { saved: {}, done: {}, recent: [], days: {}, savedLinks: {}, pos: {}, notes: {}, quiz: { seen: 0, known: 0 } };
  try { s = Object.assign(s, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} };
  const today = () => new Date().toISOString().slice(0, 10);
  return {
    isSaved: k => !!s.saved[k],
    toggleSave(k) { if (s.saved[k]) delete s.saved[k]; else s.saved[k] = Date.now(); persist(); return !!s.saved[k]; },
    isDone: k => !!s.done[k],
    toggleDone(k) { if (s.done[k]) delete s.done[k]; else { s.done[k] = Date.now(); s.days[today()] = (s.days[today()] || 0) + 1; } persist(); return !!s.done[k]; },
    opened(k) { s.recent = [k, ...s.recent.filter(x => x !== k)].slice(0, 12); s.days[today()] = s.days[today()] || 0; persist(); },
    recent: () => s.recent.slice(),
    saved: () => Object.entries(s.saved).sort((a, b) => b[1] - a[1]).map(e => e[0]),
    done: () => Object.keys(s.done),
    saveLink(item) { if (s.savedLinks[item.url]) delete s.savedLinks[item.url]; else s.savedLinks[item.url] = Object.assign({ at: Date.now() }, item); persist(); return !!s.savedLinks[item.url]; },
    isLinkSaved: url => !!s.savedLinks[url],
    savedLinks: () => Object.values(s.savedLinks).sort((a, b) => b.at - a.at),
    pos: k => s.pos[k] || 0,
    setPos(k, v) { s.pos[k] = Math.round(v * 1000) / 1000; clearTimeout(this._t); this._t = setTimeout(persist, 400); },
    note: k => s.notes[k] || '',
    setNote(k, v) { if (v.trim()) s.notes[k] = v; else delete s.notes[k]; persist(); },
    notes: () => Object.entries(s.notes),
    quiz: () => s.quiz,
    quizMark(known) { s.quiz.seen++; if (known) s.quiz.known++; persist(); },
    streak() {
      let n = 0; const d = new Date();
      if (!(today() in s.days)) d.setDate(d.getDate() - 1);
      while (d.toISOString().slice(0, 10) in s.days) { n++; d.setDate(d.getDate() - 1); }
      return n;
    }
  };
})();
