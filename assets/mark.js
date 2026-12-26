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
      concept: String(s.concept || '').trim().slice(0, 60) || 'Unlabeled',
      kind: String(s.kind || '').toLowerCase() === 'slip' ? 'slip' : 'gap',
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
      page: Math.max(0, Math.round(num(q.page, 0))),
      steps: steps,
      /* Carried through, so a question whose marks were refused stays refused when the
         already-normalised page is normalised once more on the way to the card. */
      needsReread: !!q.needsReread
    };
  }

  function keyOf(label) {
    var m = String(label || '').match(/\d+/);
    return m ? m[0] : String(label || '').trim().toLowerCase();
  }

  function roundHalf(n) { return Math.round(n * 2) / 2; }

  /* The question is worth what the student typed. If the model's split does not add up to
     that, the split is rescaled here, in the app, not in the model. */
  function fitTotals(steps, declaredMarks) {
    if (!steps.length || !declaredMarks || declaredMarks <= 0) return steps;
    var sum = steps.reduce(function (a, s) { return a + s.marksTotal; }, 0);
    if (sum <= 0) return steps;
    if (Math.abs(sum - declaredMarks) < 0.001) return steps;

    steps.forEach(function (s) {
      s.marksTotal = roundHalf((s.marksTotal * declaredMarks) / sum);
      s.marksAwarded = clamp(s.marksAwarded, 0, s.marksTotal);
    });

    var drift = roundHalf(declaredMarks - steps.reduce(function (a, s) { return a + s.marksTotal; }, 0));
    if (drift !== 0) {
      var biggest = steps[0];
      steps.forEach(function (s) { if (s.marksTotal > biggest.marksTotal) biggest = s; });
      biggest.marksTotal = roundHalf(Math.max(0, biggest.marksTotal + drift));
      biggest.marksAwarded = clamp(biggest.marksAwarded, 0, biggest.marksTotal);
    }
    steps.forEach(function (s) {
      s.verdict = s.verdict === 'missing' ? 'missing' : (s.marksTotal > 0 && s.marksAwarded >= s.marksTotal) ? 'correct' : s.marksAwarded > 0 ? 'partial' : 'wrong';
    });
    return steps;
  }

  /**
   * normalize(raw, declared)
   * declared: the questions the student typed, with their marks. When given, they are the
   * authority: the paper's total is their sum, every question is worth its declared marks,
   * and a question the model skipped still appears, at zero.
   */
  function normalize(raw, declared) {
    var got = ((raw && Array.isArray(raw.questions)) ? raw.questions : []).map(normalizeQuestion);
    var questions;

    if (Array.isArray(declared) && declared.length) {
      var byKey = {};
      got.forEach(function (q) { byKey[keyOf(q.number)] = q; });
      /* Match by number, not by position. A declared question the reply did not cover must
         stay on the card at zero, and borrowing the next answer by index is how it used to
         disappear from the card and from the paper total. Positional matching is kept only
         for a reply whose numbers match none of the paper's questions, which is a reply with
         no usable numbers at all. */
      var matched = 0;
      declared.forEach(function (d) { if (byKey[keyOf(d.number)]) matched++; });
      var positional = matched === 0 && got.length === declared.length;
      questions = declared.map(function (d, i) {
        var marks = Math.max(0, num(d.marks, 0));
        var q = byKey[keyOf(d.number)] || (positional ? got[i] : null) || null;
        if (!q) {
          return {
            id: 'q' + (i + 1), number: String(d.number || ('Q' + (i + 1))), text: String(d.text || ''),
            scheme: String(d.scheme || '').slice(0, 1600),
            marksAwarded: 0, marksTotal: round1(marks), box: null, page: 0, steps: []
          };
        }
        q.number = String(d.number || q.number);
        if (d.text) q.text = String(d.text).slice(0, 800);
        /* The scheme belongs to the question it was typed for, so it travels with it. */
        q.scheme = String(d.scheme || '').slice(0, 1600);
        if (marks > 0) {
          /* A reply that hands this question more marks than it is worth cannot be rescaled:
             scaling it down clamps the award into full marks, which is a fiction. It is
             refused instead, so the question is shown as not marked and the card says why. */
          var rawAward = q.steps.reduce(function (a, s) { return a + s.marksAwarded; }, 0);
          if (rawAward > marks + 0.001) {
            /* The steps stay, because they are what the student wrote and the model did read
               them; only the marks are refused, and they are shown as not seen rather than as
               lost, which would be a claim the reply does not support. */
            q.steps.forEach(function (st) { st.verdict = 'missing'; st.marksAwarded = 0; });
            q.needsReread = true;
            q.marksAwarded = 0;
            q.marksTotal = round1(marks);
            return q;
          }
          fitTotals(q.steps, marks);
          q.marksTotal = round1(marks);
        }
        q.marksAwarded = round1(q.steps.reduce(function (a, s) { return a + s.marksAwarded; }, 0));
        return q;
      });
    } else {
      questions = got;
    }

    /* Two entries for the same question number are one question: keep the fuller reply. */
    var seen = {}, deduped = [];
    questions.forEach(function (q) {
      var k = keyOf(q.number);
      if (!seen[k]) { seen[k] = q; deduped.push(q); return; }
      if ((q.steps || []).length > (seen[k].steps || []).length) {
        deduped[deduped.indexOf(seen[k])] = q;
        seen[k] = q;
      }
    });
    questions = deduped;

    return {
      questions: questions,
      notes: String((raw && raw.notes) || '').slice(0, 600),
      /* Whether a person checked these marks rather than the model: it travels with the card
         so the page can say which one it is looking at. */
      handChecked: !!(raw && raw.handChecked),
      summary: summarize(questions)
    };
  }

  function summarize(questions) {
    var awarded = 0, total = 0, map = {}, slipLost = 0, gapLost = 0;
    questions.forEach(function (q) {
      awarded += q.marksAwarded;
      total += q.marksTotal;
      /* A question that came back with no steps at all still lost its marks. Without this
         the score says 0 out of 11 and the patch says nothing was lost. */
      if (!q.steps.length) {
        var goneHere = Math.max(0, q.marksTotal - q.marksAwarded);
        if (goneHere > 0) {
          var k = map['not read from the page'] || (map['not read from the page'] = { name: 'not read from the page', lost: 0, total: 0, questions: [] });
          k.lost += goneHere;
          k.total += q.marksTotal;
          gapLost += goneHere;
          if (k.questions.indexOf(q.number) < 0) k.questions.push(q.number);
        }
      }
      q.steps.forEach(function (s) {
        var gone = Math.max(0, s.marksTotal - s.marksAwarded);
        if (s.kind === 'slip') slipLost += gone; else gapLost += gone;
        var c = map[s.concept] || (map[s.concept] = { name: s.concept, lost: 0, total: 0, questions: [] });
        c.lost += gone;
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
      lost: round1(slipLost + gapLost),
      slips: round1(slipLost),
      gaps: round1(gapLost),
      concepts: concepts
    };
  }

  /* A student changed a mark: the step's verdict and every total follow it. */
  function setStepMark(step, value) {
    step.marksAwarded = round1(clamp(num(value, 0), 0, step.marksTotal));
    step.verdict = step.marksTotal > 0 && step.marksAwarded >= step.marksTotal ? 'correct'
      : step.marksAwarded > 0 ? 'partial' : 'wrong';
    return step;
  }

  function recompute(card) {
    card.questions.forEach(function (q) {
      q.marksAwarded = round1(q.steps.reduce(function (a, s) { return a + s.marksAwarded; }, 0));
    });
    card.summary = summarize(card.questions);
    return card;
  }

  root.PF = root.PF || {};
  root.PF.mark = {
    normalize: normalize, summarize: summarize, normalizeBox: normalizeBox,
    round1: round1, setStepMark: setStepMark, recompute: recompute, keyOf: keyOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
