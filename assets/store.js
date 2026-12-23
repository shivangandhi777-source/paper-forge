/* Paper Forge — storage. Everything lives in this browser's localStorage. */
(function (root) {
  'use strict';
  var KEY = 'paperforge.v1';
  var DEFAULTS = {
    settings: { apiKey: '', model: 'gemini-flash-lite-latest' },
    papers: [],
    activeId: null,
    horizon: 7,
    draft: null,
    rev: 0
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function load() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') return clone(DEFAULTS);
    return {
      settings: Object.assign({}, DEFAULTS.settings, raw.settings || {}),
      papers: Array.isArray(raw.papers) ? raw.papers : [],
      activeId: raw.activeId || null,
      horizon: raw.horizon || DEFAULTS.horizon,
      draft: raw.draft || null,
      rev: typeof raw.rev === 'number' ? raw.rev : 0
    };
  }

  function save(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return { ok: true };
    } catch (e) {
      /* Usually the quota, from a very large photo. Say so instead of pretending. */
      var quota = !!(e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22));
      return { ok: false, quota: quota, reason: e && e.name ? e.name : 'unknown' };
    }
  }

  /* Last resort when the browser is full: keep the marks, the questions and the plan,
     and drop page images, which are the part that fills a browser up. The paper the student
     is working on keeps its pages, so Mark again still has something to send. */
  function saveWithoutPages(state) {
    var copy;
    try { copy = JSON.parse(JSON.stringify(state)); } catch (e) { return { ok: false, quota: false }; }
    if (copy.draft) copy.draft.pages = [];
    var keep = state.activeId;
    (copy.papers || []).forEach(function (p) { if (!keep || p.id !== keep) p.pages = []; });
    try {
      localStorage.setItem(KEY, JSON.stringify(copy));
      return { ok: true };
    } catch (e) {
      return { ok: false, quota: true };
    }
  }

  function clear() {
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  }

  function uid(prefix) {
    return (prefix || 'p') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  root.PF = root.PF || {};
  root.PF.store = { load: load, save: save, saveWithoutPages: saveWithoutPages, clear: clear, uid: uid, KEY: KEY };
})(typeof window !== 'undefined' ? window : globalThis);
