/* Paper Forge — practice. A timed second attempt on the sub-topics that cost marks,
   filtered by subject, chapter or sub-topic. The question is written by the shared
   service (one fixed operation, no image) and the original question stands in until
   it arrives, or for good when the service cannot answer. At the end the page the student
   just wrote is photographed and the same marker reads it against the scheme for that
   question; ticking the steps yourself is the other way to finish, and the card says
   which of the two it is. */
(function (root) {
  'use strict';

  var MAX_ITEMS = 5;
  var SEC_PER_MARK = 90;   /* the exam's own pace: 1.5 minutes a mark */

  var run = null;          /* {items, index, left, timer} */
  var GEN_KEY = 'paperforge.practice.v1';

  /* Generated questions are kept so a repeated sub-topic does not cost another call, but
     they are not kept forever: a week is long enough, and forty is enough for one student. */
  var GEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var GEN_MAX = 40;
  function genCache() {
    var map;
    try { map = JSON.parse(localStorage.getItem(GEN_KEY) || '{}'); } catch (e) { return {}; }
    var now = Date.now(), kept = {}, n = 0;
    Object.keys(map).forEach(function (k) {
      var e = map[k];
      if (!e || !e.text) return;
      if (e.at && now - e.at > GEN_TTL_MS) return;
      kept[k] = e; n += 1;
    });
    if (n > GEN_MAX) {
      var newest = Object.keys(kept).sort(function (x, y) { return (kept[y].at || 0) - (kept[x].at || 0); }).slice(0, GEN_MAX);
      var trimmed = {};
      newest.forEach(function (k) { trimmed[k] = kept[k]; });
      kept = trimmed;
    }
    return kept;
  }
  function genSave(map) {
    try { localStorage.setItem(GEN_KEY, JSON.stringify(map)); } catch (e) { /* full */ }
  }
  function clearPracticeCache() {
    try { localStorage.removeItem(GEN_KEY); } catch (e) { /* ignore */ }
  }

  /* Split "1 mark: ... 1 mark: ..." into steps the check phase can tick. */
  function stepsFromScheme(scheme, marks, topic) {
    var out = [];
    String(scheme || '').split(/\n|(?=\b\d+\s*marks?\s*:)/i).forEach(function (line) {
      var t = String(line || '').trim();
      if (!t) return;
      var m = t.match(/^(\d+(?:\.\d+)?)\s*marks?\s*:\s*(.+)$/i);
      if (m) out.push({ label: 'Step ' + (out.length + 1), text: m[2].trim(), marksTotal: Number(m[1]), marksAwarded: 0, concept: topic || 'this sub-topic', kind: 'gap', note: '' });
    });
    if (!out.length) out.push({ label: 'Answer', text: 'The whole answer, worth ' + marks + ' marks.', marksTotal: marks, marksAwarded: 0, concept: topic || 'this sub-topic', kind: 'gap', note: '' });
    return out;
  }

  function $(id) { return document.getElementById(id); }
  function uniq(list) {
    var seen = {}, out = [];
    list.forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
    return out;
  }
  function round1(n) { return Math.round(n * 10) / 10; }
  function mmss(sec) {
    sec = Math.max(0, Math.round(sec));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }

  /* Every question that lost a mark, across every paper marked in this browser. */
  function itemsFrom(papers) {
    var out = [];
    (papers || []).forEach(function (p) {
      var card = p.card;
      if (!card || !Array.isArray(card.questions)) return;
      card.questions.forEach(function (q) {
        var steps = Array.isArray(q.steps) ? q.steps : [];
        var lostSteps = steps.filter(function (s) { return s.marksTotal > s.marksAwarded; });
        if (!lostSteps.length) return;
        out.push({
          paperId: p.id,
          subject: String(p.subject || '').trim(),
          chapter: String(p.chapter || '').trim(),
          number: q.number,
          text: q.text || '',
          /* The scheme the paper was marked against, so the re-mark uses the same one. */
          /* The card carries the scheme of the question it came from, set in normalize(). */
          scheme: q.scheme ? String(q.scheme) : '',
          marksTotal: q.marksTotal || 0,
          lost: round1(lostSteps.reduce(function (a, s) { return a + (s.marksTotal - s.marksAwarded); }, 0)),
          topics: uniq(lostSteps.map(function (s) { return s.concept; })),
          steps: steps
        });
      });
    });
    return out.sort(function (a, b) { return b.lost - a.lost; });
  }

  function fillSelect(sel, values, anyLabel) {
    var keep = sel.value;
    sel.innerHTML = '';
    var o = document.createElement('option');
    o.value = ''; o.textContent = anyLabel;
    sel.appendChild(o);
    values.forEach(function (v) {
      var op = document.createElement('option');
      op.value = v; op.textContent = v;
      sel.appendChild(op);
    });
    sel.value = values.indexOf(keep) >= 0 ? keep : '';
  }

  function filtered(items) {
    var s = $('pfSubject').value, c = $('pfChapter').value, t = $('pfTopic').value;
    return items.filter(function (it) {
      if (s && it.subject !== s) return false;
      if (c && it.chapter !== c) return false;
      if (t && it.topics.indexOf(t) < 0) return false;
      return true;
    });
  }

  function render(papers) {
    var items = itemsFrom(papers);
    $('practiceEmpty').hidden = items.length > 0;
    $('practiceBody').hidden = items.length === 0;
    if (!items.length) return;

    fillSelect($('pfSubject'), uniq(items.map(function (i) { return i.subject; })).sort(), 'Any subject');
    var s = $('pfSubject').value;
    var chapterPool = items.filter(function (i) { return !s || i.subject === s; });
    fillSelect($('pfChapter'), uniq(chapterPool.map(function (i) { return i.chapter; })).sort(), 'Any chapter');
    var c = $('pfChapter').value;
    var topicPool = chapterPool.filter(function (i) { return !c || i.chapter === c; });
    fillSelect($('pfTopic'), uniq([].concat.apply([], topicPool.map(function (i) { return i.topics; }))).sort(), 'Any sub-topic');

    var pool = filtered(items);
    var marks = pool.reduce(function (a, i) { return a + i.lost; }, 0);
    $('pfLine').textContent = pool.length
      ? pool.length + (pool.length === 1 ? ' question' : ' questions') + ' in this filter, ' + round1(marks) + ' marks lost across them. A set takes up to ' + MAX_ITEMS + '.'
      : 'Nothing matches that filter. Widen it.';
    $('pfStart').disabled = pool.length === 0;
    $('pfWarn').hidden = true;
  }

  function toJpeg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 1500;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That file could not be read as an image.')); };
      img.src = url;
    });
  }

  function stopTimer() {
    if (run && run.timer) { clearInterval(run.timer); run.timer = null; }
  }

  function showPhase(which) {
    $('practiceSetup').hidden = which !== 'setup';
    $('practiceRun').hidden = which !== 'run';
    $('practiceCheck').hidden = which !== 'check';
    $('practiceDone').hidden = which !== 'done';
  }

  /* The heading has to follow the card. A marked second attempt and a self-reported one
     are different claims, and the heading must not contradict the line under the score. */
  function setCheckHead(markedFromPhoto) {
    var head = $('pfDoneHead');
    if (head) head.textContent = markedFromPhoto ? 'Practice, marked from your second attempt' : 'Practice, self-reported';
  }

  function paintQuestion() {
    var it = run.items[run.index];
    var topic = it.topics[0] || it.chapter || 'this sub-topic';
    if (it.gen === undefined) {
      var cache = genCache();
      var hit = cache[topic];
      if (hit && hit.text) { it.gen = hit; }
      else {
        it.gen = null;
        $('pfMeta').textContent = 'Writing a new question on ' + topic + '…';
        PF.extract.practiceQuestion({
          topic: topic, subject: it.subject, chapter: it.chapter, marks: it.marksTotal, avoid: it.text
        }).then(function (data) {
          if (!data || !data.text) throw new Error('empty');
          var made = { text: String(data.text).slice(0, 500), marks: Number(data.marks) || it.marksTotal, scheme: String(data.scheme || '').slice(0, 900), at: Date.now() };
          var m = genCache(); m[topic] = made; genSave(m);
          it.gen = made;
          if (run && run.items[run.index] === it) paintQuestion();
        }).catch(function (err) {
          it.gen = false;
          it.genWhy = (err && err.message) ? String(err.message) : '';
          if (run && run.items[run.index] === it) paintQuestion();
        });
        $('pfQuestion').textContent = 'Q. ' + it.text;
        $('pfClock').textContent = mmss(run.left);
        $('pfNext').textContent = run.index + 1 === run.items.length ? 'Finish the set' : 'Next question';
        return;
      }
    }
    $('pfStep').textContent = 'Question ' + (run.index + 1) + ' of ' + run.items.length;
    $('pfQuestion').textContent = it.gen && it.gen.text
      ? it.gen.text
      : 'Q. ' + it.text;
    $('pfMeta').innerHTML = '';
    var bits = [];
    if (it.subject) bits.push(it.subject);
    if (it.chapter) bits.push(it.chapter);
    if (it.topics.length) bits.push(it.topics.join(' · '));
    bits.push(round1((it.gen && it.gen.marks) || it.marksTotal) + ' marks');
    bits.push(it.gen && it.gen.text ? 'a new question on ' + (it.topics[0] || 'this sub-topic') : 'the original question');
    $('pfMeta').textContent = bits.join('  ·  ');
    /* Falling back to the original question is fine; doing it silently is not. */
    if (it.gen === false) {
      var why = it.genWhy && /slow|timed out|took too long/i.test(it.genWhy)
        ? 'The service was slow, so this set uses the original question.'
        : 'The service could not write a new question, so this set uses the original question.';
      var note = document.createElement('p');
      note.className = 'hint small';
      note.id = 'pfFallbackNote';
      note.textContent = why + ' Start again in a moment for a new one.';
      var retry = document.createElement('button');
      retry.className = 'ghost';
      retry.id = 'pfRetryQuestion';
      retry.type = 'button';
      retry.textContent = 'Try again for a new question';
      retry.addEventListener('click', function () {
        it.gen = undefined;
        it.genWhy = '';
        paintQuestion();
      });
      var row = document.createElement('div');
      row.className = 'row wrap';
      row.appendChild(retry);
      $('pfMeta').appendChild(note);
      $('pfMeta').appendChild(row);
    }
    $('pfClock').textContent = mmss(run.left);
    $('pfClock').classList.toggle('low', run.left <= 30);
    $('pfNext').textContent = run.index + 1 === run.items.length ? 'Finish the set' : 'Next question';
  }

  function tick() {
    run.left -= 1;
    if (run.left <= 0) { advance(); return; }
    $('pfClock').textContent = mmss(run.left);
    $('pfClock').classList.toggle('low', run.left <= 30);
  }

  function advance() {
    stopTimer();
    if (run.index + 1 >= run.items.length) { toCheck(); return; }
    run.index += 1;
    run.left = Math.round(((run.items[run.index].gen && run.items[run.index].gen.marks) || run.items[run.index].marksTotal) * SEC_PER_MARK);
    paintQuestion();
    run.timer = setInterval(tick, 1000);
  }

  function start() {
    var pool = filtered(itemsFrom(root.PF.state ? root.PF.state.papers : []));
    if (!pool.length) { $('pfWarn').hidden = false; $('pfWarn').textContent = 'Nothing matches that filter.'; return; }
    run = { items: pool.slice(0, MAX_ITEMS), index: 0, left: 0, timer: null };
    run.left = Math.round(run.items[0].marksTotal * SEC_PER_MARK);
    showPhase('run');
    paintQuestion();
    stopTimer();
    run.timer = setInterval(tick, 1000);
  }

  function toCheck() {
    stopTimer();
    var box = $('pfCheckList');
    box.innerHTML = '';
    run.items.forEach(function (it, qi) {
      var wrap = document.createElement('div');
      wrap.className = 'pfq';
      var h = document.createElement('h3');
      var shown = (it.gen && it.gen.text) ? it.gen.text : it.text;
      h.textContent = shown.length > 120 ? shown.slice(0, 118) + '…' : shown;
      wrap.appendChild(h);
      var steps = (it.gen && it.gen.text && it.gen.scheme) ? stepsFromScheme(it.gen.scheme, it.gen.marks || it.marksTotal, it.topics[0]) : it.steps;
      it.checkSteps = steps;
      steps.forEach(function (s, si) {
        var row = document.createElement('label');
        row.className = 'pfstep';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.qi = qi; cb.dataset.si = si;
        cb.dataset.marks = s.marksTotal;
        cb.addEventListener('change', paintCheckTotal);
        var span = document.createElement('span');
        var name = document.createElement('b');
        name.textContent = s.label + ' ';
        span.appendChild(name);
        span.appendChild(document.createTextNode((s.text || s.note || '') + ' '));
        var m = document.createElement('i');
        m.textContent = '(' + round1(s.marksTotal) + ')';
        span.appendChild(m);
        row.appendChild(cb);
        row.appendChild(span);
        wrap.appendChild(row);
      });
      box.appendChild(wrap);
    });
    paintCheckTotal();
    showPhase('check');
  }

  function checkTotals() {
    var got = 0, all = 0;
    Array.prototype.forEach.call($('pfCheckList').querySelectorAll('input[type=checkbox]'), function (cb) {
      var m = Number(cb.dataset.marks) || 0;
      all += m;
      if (cb.checked) got += m;
    });
    return { got: round1(got), all: round1(all) };
  }

  function paintCheckTotal() {
    var t = checkTotals();
    $('pfCheckLine').textContent = 'Ticked so far: ' + t.got + ' of ' + t.all + ' marks in this set.';
  }

  /* Photograph the second attempt: the same marker, the same scheme, real marks. */
  function markAttempt(file) {
    if (!file || !run) return;
    var note = $('pfMarkNote');
    note.hidden = false;
    note.textContent = 'Reading your attempt…';
    $('pfMarkAttempt').disabled = true;
    /* A big page, or a retry behind the scenes, can take half a minute. Say so rather than
       leaving one line sitting there looking stuck. */
    var t1 = setTimeout(function () {
      if (note.textContent.indexOf('Reading') === 0) note.textContent = 'Still reading your page. A large photo can take half a minute.';
    }, 9000);
    var t2 = setTimeout(function () {
      note.textContent = 'Still working: the marker is retrying. Leave the page open, it will finish or tell you it could not.';
    }, 26000);
    function doneNote(text) {
      clearTimeout(t1); clearTimeout(t2);
      note.textContent = text;
      $('pfMarkAttempt').disabled = false;
    }
    var questions = run.items.map(function (it, i) {
      var g = it.gen && it.gen.text ? it.gen : null;
      return {
        number: 'Q' + (i + 1),
        text: g ? g.text : it.text,
        marks: g ? (g.marks || it.marksTotal) : it.marksTotal,
        /* The second attempt is marked against the scheme the paper was marked against.
           A generated question is a different question, so it carries the scheme written for it. */
        scheme: g ? (g.scheme || '') : (it.scheme || '')
      };
    });
    toJpeg(file).then(function (dataUrl) {
      return root.PF.extract.run({
        imageDataUrl: dataUrl,
        questions: questions,
        apiKey: (root.PF.state && root.PF.state.settings.apiKey) || '',
        model: (root.PF.state && root.PF.state.settings.model) || 'gemini-flash-lite-latest',
        subject: run.items[0].subject || '',
        chapter: run.items[0].chapter || '',
        partial: false
      });
    }).then(function (card) {
      var byNum = {};
      (card.questions || []).forEach(function (q) { byNum[String(q.number).replace(/[^0-9]/g, '')] = q; });
      var marked = 0;
      run.items.forEach(function (it, i) {
        var q = byNum[String(i + 1)];
        if (!q) return;
        var steps = it.checkSteps || it.steps;
        it.marked = { awarded: q.marksAwarded, total: q.marksTotal, steps: q.steps };
        /* Pre-tick the steps the marker gave full marks, so the list matches the mark. */
        (q.steps || []).forEach(function (ms, si) {
          if (!steps[si]) return;
          var full = Number(ms.marksAwarded) >= Number(ms.marksTotal);
          var boxes = $('pfCheckList').querySelectorAll('input[data-qi="' + i + '"]');
          if (boxes[si]) boxes[si].checked = full;
        });
        marked += 1;
      });
      paintCheckTotal();
      doneNote(marked
        ? 'Marked ' + marked + ' of ' + run.items.length + ' questions from your photograph. You can still change any tick.'
        : 'Nothing on that photograph could be marked. Your ticks below stand, and the card will say it is self-reported.');
      $('pfMarkAttempt').textContent = 'Photograph another page';
    }).catch(function (err) {
      doneNote((err && err.message ? err.message : 'That photograph could not be marked.') + ' Your ticks below stand, and the card will say it is self-reported.');
    });
  }

  function finish() {
    var t = checkTotals();
    var pct = t.all > 0 ? Math.round((t.got / t.all) * 100) : 0;

    /* Which sub-topics came back, and which did not. */
    var open = [], closed = [];
    run.items.forEach(function (it, qi) {
      it.topics.forEach(function (topic) { if (closed.indexOf(topic) < 0) closed.push(topic); });
    });
    Array.prototype.forEach.call($('pfCheckList').querySelectorAll('input[type=checkbox]'), function (cb) {
      if (cb.checked) return;
      var it = run.items[Number(cb.dataset.qi)];
      var s = (it.checkSteps || it.steps)[Number(cb.dataset.si)];
      if (open.indexOf(s.concept) < 0) open.push(s.concept);
    });
    closed = closed.filter(function (c) { return open.indexOf(c) < 0; });

    var markedItems = run.items.filter(function (it) { return it.marked; });
    var markedGot = 0, markedOf = 0;
    markedItems.forEach(function (it) { markedGot += Number(it.marked.awarded) || 0; markedOf += Number(it.marked.total) || 0; });
    var selfOnly = markedItems.length === 0;

    /* The sentence under the score has to describe where the score came from. */
    var shownPct = selfOnly ? pct : Math.round((markedGot / (markedOf || 1)) * 100);
    var byWhat = selfOnly ? 'By your own ticking' : "By the marker's reading";
    var verdict = shownPct >= 80 ? byWhat + ', that sub-topic is back.'
      : shownPct >= 50 ? byWhat + ', half back. Start the next sitting with the first step you did not tick.'
      : byWhat + ', worth another sitting before the next patch date.';

    setCheckHead(!selfOnly);
    var box = $('pfGap');
    box.innerHTML = '';
    var top = document.createElement('div');
    top.className = 'gapbig';
    top.innerHTML = selfOnly
      ? '<b>' + t.got + '</b><span>of ' + t.all + ' marks, ticked by you · ' + pct + '%</span>'
      : '<b>' + round1(markedGot) + '</b><span>of ' + round1(markedOf) + ' marks marked from your second attempt · ' + Math.round((markedGot / (markedOf || 1)) * 100) + '%</span>';
    box.appendChild(top);
    var v = document.createElement('p');
    v.className = 'gapsay';
    v.textContent = verdict;
    box.appendChild(v);
    var honest = document.createElement('p');
    honest.className = 'hint small';
    honest.textContent = selfOnly
      ? 'This is self-reported: you ticked the steps you got, and Paper Forge has not re-marked your answer. Marking it is one photograph away, with the button above.'
      : 'This is marked, not self-reported: the same marker read the photograph of your second attempt against the same scheme.' + (function () {
          var miss = run.items.length - markedItems.length;
          if (miss <= 0) return '';
          return miss === 1
            ? ' The 1 question you did not photograph is still your own tick.'
            : ' The ' + miss + ' questions you did not photograph are still your own ticks.';
        })();
    box.appendChild(honest);

    if (closed.length) {
      var h1 = document.createElement('p');
      h1.className = 'gaplabel';
      h1.textContent = 'Ticked as recovered';
      box.appendChild(h1);
      var ul = document.createElement('ul');
      ul.className = 'gaplist ok';
      closed.forEach(function (c) { var li = document.createElement('li'); li.textContent = c; ul.appendChild(li); });
      box.appendChild(ul);
    }
    if (open.length) {
      var h2 = document.createElement('p');
      h2.className = 'gaplabel';
      h2.textContent = 'Still open';
      box.appendChild(h2);
      var ul2 = document.createElement('ul');
      ul2.className = 'gaplist open';
      open.forEach(function (c) { var li = document.createElement('li'); li.textContent = c; ul2.appendChild(li); });
      box.appendChild(ul2);
      var note = document.createElement('p');
      note.className = 'hint small';
      note.textContent = 'They are already in the patch.';
      box.appendChild(note);
    }
    $('pfResult').textContent = '';
    showPhase('done');
  }

  function reset() {
    stopTimer();
    run = null;
    showPhase('setup');
  }

  function wire() {
    $('pfStart').addEventListener('click', start);
    $('pfNext').addEventListener('click', advance);
    $('pfStop').addEventListener('click', reset);
    $('pfCancel').addEventListener('click', reset);
    $('pfFinish').addEventListener('click', finish);
    $('pfMarkAttempt').addEventListener('click', function () { $('pfPhoto').click(); });
    $('pfPhoto').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      markAttempt(f);
    });
    $('pfAgain').addEventListener('click', reset);
    ['pfSubject', 'pfChapter', 'pfTopic'].forEach(function (id) {
      $(id).addEventListener('change', function () {
        render(root.PF.state ? root.PF.state.papers : []);
      });
    });
  }

  root.PF = root.PF || {};
  root.PF.quiz = { render: render, reset: reset, wire: wire, itemsFrom: itemsFrom, clearPracticeCache: clearPracticeCache, MAX_ITEMS: MAX_ITEMS };
})(typeof window !== 'undefined' ? window : globalThis);
