/* Paper Forge — storage. Everything lives in this browser's localStorage. */
(function (root) {
  'use strict';
  var KEY = 'paperforge.v1';
  var DEFAULTS = {
    settings: { apiKey: '', model: 'gemini-flash-lite-latest' },
    papers: [],
    activeId: null,
    horizon: 7,
    draft: null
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
      draft: raw.draft || null
    };
  }

  function save(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false; /* usually the quota, from a very large photo */
    }
  }

  function clear() {
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  }

  function uid(prefix) {
    return (prefix || 'p') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  root.PF = root.PF || {};
  root.PF.store = { load: load, save: save, clear: clear, uid: uid, KEY: KEY };
})(typeof window !== 'undefined' ? window : globalThis);
