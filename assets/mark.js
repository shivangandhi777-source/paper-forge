/* Paper Forge — the scorecard: normalise what comes back, then add it up. */
(function (root) {
  'use strict';
  var VERDICTS = ['correct', 'partial', 'wrong', 'missing'];

  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function round1(n) { return Math.round(n * 10) / 10; }

  function normalizeBox(b) {
    if (!b || typeof b !== 'object') return null;
    var x = num(b.x, null), y = num(b.y, null), w = num(b.w, null), h = num(b.h, null);
    if (x === null || y === null || w === null || h === null) return null;
    /* accept 0-100 as well as 0-1 */
    var scale = (Math.max(x + w, y + h) > 1.5) ? 100 : 1;
    x = clamp(x / scale, 0, 1); y = clamp(y / scale, 0, 1);
    w = clamp(w / scale, 0.02, 1 - x); h = clamp(h / scale, 0.02, 1 - y);
    if (w <= 0 || h <= 0) return null;
    return { x: x, y: y, w: w, h: h };
  }

  function normalizeStep(s, i) {
    var total = Math.max(0, num(s.marksTotal, 0));
    var awarded = clamp(num(s.marksAwarded, 0), 0, total);
    /* The marks decide the verdict, so a "partial" can never sit on a zero. */
    var claimed = String(s.verdict || '').toLowerCase();
    var verdict;
    if (claimed === 'missing') verdict = 'missing';
    else if (total > 0 && awarded >= total) verdict = 'correct';
    else if (awarded > 0) verdict = 'partial';
    else verdict = 'wrong';
    return {
      id: 's' + (i + 1),
      label: String(s.label || ('Step ' + (i + 1))).slice(0, 40),
      text: String(s.text || '').slice(0, 600),
      verdict: verdict,
      marksAwarded: round1(awarded),
      marksTotal: round1(total),
      concept: String(s.concept || '').trim().slice(0, 60) || 'Unlabelled',
      note: String(s.note || '').slice(0, 300)
    };
  }

  function normalizeQuestion(q, i) {
    var steps = (Array.isArray(q.steps) ? q.steps : []).map(normalizeStep);
    var awarded = steps.reduce(function (a, s) { return a + s.marksAwarded; }, 0);
    var total = steps.reduce(function (a, s) { return a + s.marksTotal; }, 0);
    if (steps.length === 0) {
      awarded = clamp(num(q.marksAwarded, 0), 0, Math.max(0, num(q.marksTotal, 0)));
      total = Math.max(0, num(q.marksTotal, 0));
    }
    return {
      id: 'q' + (i + 1),
      number: String(q.number || ('Q' + (i + 1))).slice(0, 12),
      text: String(q.text || '').slice(0, 800),
      marksAwarded: round1(awarded),
      marksTotal: round1(total),
      box: normalizeBox(q.box),
      steps: steps
    };
  }

  function normalize(raw) {
    var qs = (raw && Array.isArray(raw.questions)) ? raw.questions : [];
    var questions = qs.map(normalizeQuestion);
    return {
      questions: questions,
      notes: String((raw && raw.notes) || '').slice(0, 600),
      summary: summarize(questions)
    };
  }

  function summarize(questions) {
    var awarded = 0, total = 0, map = {};
    questions.forEach(function (q) {
      awarded += q.marksAwarded;
      total += q.marksTotal;
      q.steps.forEach(function (s) {
        var c = map[s.concept] || (map[s.concept] = { name: s.concept, lost: 0, total: 0, questions: [] });
        c.lost += Math.max(0, s.marksTotal - s.marksAwarded);
        c.total += s.marksTotal;
        if (c.questions.indexOf(q.number) < 0) c.questions.push(q.number);
      });
    });
    var concepts = Object.keys(map).map(function (k) { return map[k]; })
      .filter(function (c) { return c.lost > 0; })
      .map(function (c) {
        return {
          name: c.name,
          lost: round1(c.lost),
          total: round1(c.total),
          questions: c.questions,
          share: total > 0 ? round1(c.lost) / total : 0
        };
      })
      .sort(function (a, b) { return b.lost - a.lost || a.name.localeCompare(b.name); });
    return {
      awarded: round1(awarded),
      total: round1(total),
      percent: total > 0 ? Math.round((awarded / total) * 100) : 0,
      concepts: concepts
    };
  }

  root.PF = root.PF || {};
  root.PF.mark = { normalize: normalize, summarize: summarize, normalizeBox: normalizeBox, round1: round1 };
})(typeof window !== 'undefined' ? window : globalThis);
