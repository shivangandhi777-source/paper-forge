/* Paper Forge — the patch. Turns lost marks into dated work at 1, 3, 7, 14 or 30 days. */
(function (root) {
  'use strict';

  var HORIZONS = [1, 3, 7, 14, 30];

  /* The ladder: relearn it, use it, prove it under time, mix it, then let it go. */
  var RUNGS = {
    0:  { action: 'reteach',  title: 'Reteach', minutes: 12 },
    1:  { action: 'practice', title: 'Practice', minutes: 10 },
    3:  { action: 'retest',   title: 'Retest',   minutes: 9 },
    7:  { action: 'mixed',    title: 'Mix',      minutes: 9 },
    14: { action: 'mixed',    title: 'Mix',      minutes: 9 },
    30: { action: 'final',    title: 'Final check', minutes: 7 }
  };

  var PLAN = {
    1:  [0],
    3:  [0, 1, 3],
    7:  [0, 1, 3, 7],
    14: [0, 1, 3, 7, 14],
    30: [0, 1, 3, 7, 14, 30]
  };

  function dayOffsets(horizon) {
    return (PLAN[horizon] || PLAN[7]).slice();
  }

  /* Bigger losses get a little more time, never enough to swamp the day. */
  function minutesFor(concept, rung) {
    return Math.min(30, rung.minutes + Math.min(6, Math.ceil(concept.lost * 2)));
  }

  function taskFor(concept, rung) {
    var name = concept.name;
    if (rung.action === 'reteach') {
      return 'Read that section, then rewrite the step you lost from memory, once. If you cannot, that is the gap.';
    }
    if (rung.action === 'practice') {
      return 'Three fresh questions, no notes. Check the answers only after all three.';
    }
    if (rung.action === 'retest') {
      return 'Timed set: five questions, in the exam time for those marks. Mark them here and compare with today.';
    }
    if (rung.action === 'mixed') {
      return 'Mixed set: this beside your other weak concepts, so you have to choose the method, not repeat it.';
    }
    return 'One full question under exam conditions. Clean, and it leaves the patch.';
  }

  function isoDate(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function addDays(base, n) {
    var d = new Date(base.getTime());
    d.setDate(d.getDate() + n);
    return d;
  }

  function labelFor(offset) {
    if (offset === 0) return 'Today';
    if (offset === 1) return 'Tomorrow';
    return 'In ' + offset + ' days';
  }

  /**
   * build({concepts, horizon, start, subject, chapter})
   * -> {horizon, days:[{offset,date,weekday,label,minutes,tasks}], totalMinutes, covered, triage}
   */
  function build(opts) {
    var concepts = (opts.concepts || []).slice();
    var horizon = PLAN[opts.horizon] ? opts.horizon : 7;
    var start = opts.start ? new Date(opts.start) : new Date();
    start.setHours(0, 0, 0, 0);

    /* Short runway is triage: only the losses worth the time get a slot. */
    var triage = false;
    if (horizon === 1 && concepts.length > 2) { concepts = concepts.slice(0, 2); triage = true; }
    if (horizon === 3 && concepts.length > 3) { concepts = concepts.slice(0, 3); triage = true; }

    var days = dayOffsets(horizon).map(function (offset) {
      var rung = RUNGS[offset];
      var d = addDays(start, offset);
      var tasks = concepts.map(function (c) {
        return {
          concept: c.name,
          lost: c.lost,
          action: rung.action,
          actionTitle: rung.title,
          minutes: minutesFor(c, rung),
          text: taskFor(c, rung)
        };
      });
      return {
        offset: offset,
        date: isoDate(d),
        weekday: d.toLocaleDateString(undefined, { weekday: 'short' }),
        label: labelFor(offset),
        minutes: tasks.reduce(function (a, t) { return a + t.minutes; }, 0),
        tasks: tasks
      };
    });

    return {
      horizon: horizon,
      days: days,
      totalMinutes: days.reduce(function (a, d) { return a + d.minutes; }, 0),
      covered: concepts.map(function (c) { return c.name; }),
      triage: triage
    };
  }

  root.PF = root.PF || {};
  root.PF.patch = { build: build, HORIZONS: HORIZONS, dayOffsets: dayOffsets };
})(typeof window !== 'undefined' ? window : globalThis);
