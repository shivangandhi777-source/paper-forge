/* Paper Forge — the page. Tabs, the photo, the red pen, the patch. */
(function (root) {
  'use strict';

  var PF = root.PF;
  var state = PF.store.load();
  if (!state.draft) {
    state.draft = { image: null, imageKind: null, imageName: '', subject: '', chapter: '', questions: [blankQ('Q1')] };
  }

  function $(id) { return document.getElementById(id); }
  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function blankQ(number) { return { number: number, text: '', marks: 2, scheme: '' }; }
  function fmt(n) { return (Math.round(n * 10) / 10).toString(); }
  function save() {
    if (!PF.store.save(state)) status('Saved the marks, but this browser is full, so the photo was not kept.', 'err');
  }
  function status(msg, kind) {
    var el = $('status');
    el.className = 'status' + (kind ? ' ' + kind : '');
    el.innerHTML = '';
    if (kind === 'busy') el.appendChild(h('span', 'spin'));
    el.appendChild(document.createTextNode(msg));
  }

  /* ---------- tabs ---------- */
  function show(tab) {
    ['paper', 'marks', 'patch'].forEach(function (t) {
      var sec = $('tab-' + t);
      if (sec) sec.hidden = (t !== tab);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
      var on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (tab === 'patch') { state.patchSeen = true; save(); stages(); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-goto]');
    if (b) show(b.dataset.goto);
  });
  Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
    b.addEventListener('click', function () { if (!b.disabled) show(b.dataset.tab); });
  });

  /* ---------- stages ---------- */
  function stages() {
    var card = activeCard();
    $('stage1').classList.toggle('done', !!(state.draft && state.draft.image));
    $('stage2').classList.toggle('done', !!card);
    $('stage3').classList.toggle('done', !!card && !!state.patchSeen);
  }

  /* ---------- the sheet ---------- */
  function setImage(src, kind, name) {
    state.draft.image = src;
    state.draft.imageKind = kind;
    state.draft.imageName = name || '';
    $('thumb').hidden = false;
    $('drop').hidden = true;
    $('preview').src = src;
    $('imgBadge').textContent = name || (kind === 'path' ? 'Sample sheet' : 'Photo');
    save(); stages();
  }
  function clearImage() {
    state.draft.image = null;
    state.draft.imageKind = null;
    $('thumb').hidden = true;
    $('drop').hidden = false;
    save(); stages();
  }
  $('clearImg').addEventListener('click', clearImage);

  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 1500;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve({ dataUrl: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That file could not be read as an image.')); };
      img.src = url;
    });
  }

  function takeFile(file) {
    if (!file) return;
    status('Reading the photo…', 'busy');
    shrink(file).then(function (out) {
      setImage(out.dataUrl, 'data', file.name || 'Photo');
      status('Photo ready. ' + out.w + ' x ' + out.h + '. It stays in this browser.', 'ok');
    }).catch(function (err) { status(err.message, 'err'); });
  }

  $('file').addEventListener('change', function (e) { takeFile(e.target.files[0]); });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
  });
  drop.addEventListener('drop', function (e) {
    var f = e.dataTransfer.files && e.dataTransfer.files[0];
    takeFile(f);
  });

  function loadSample() {
    var s = PF.sample;
    state.draft.questions = JSON.parse(JSON.stringify(s.questions));
    state.draft.subject = s.subject;
    state.draft.chapter = s.chapter;
    state.draft.sample = true;
    $('subject').value = s.subject;
    $('chapter').value = s.chapter;
    setImage(s.image, 'path', 'Sample sheet');
    renderQuestions();
    $('sampleNote').hidden = false;
    status('Sample sheet loaded. Press mark: it is pre-marked, so it works with no key.', 'ok');
  }
  $('loadSample').addEventListener('click', loadSample);

  $('subject').addEventListener('input', function () { state.draft.subject = this.value; save(); });
  $('chapter').addEventListener('input', function () { state.draft.chapter = this.value; save(); });

  /* ---------- questions ---------- */
  function renderQuestions() {
    var list = $('qlist');
    list.innerHTML = '';
    state.draft.questions.forEach(function (q, i) {
      var row = h('div', 'qrow');
      var top = h('div', 'qtop');
      var num = h('input'); num.className = 'qnum'; num.value = q.number; num.setAttribute('aria-label', 'Question number');
      var marks = h('input'); marks.className = 'qmarks'; marks.type = 'number'; marks.min = '1'; marks.step = '1'; marks.value = q.marks; marks.setAttribute('aria-label', 'Marks for this question');
      var del = h('button', 'qdel', '×'); del.title = 'Remove this question'; del.type = 'button';
      top.appendChild(num); top.appendChild(marks);
      top.appendChild(h('span', 'qtag', 'marks'));
      top.appendChild(del);

      var qtext = h('textarea');
      qtext.placeholder = 'The question, as it is printed';
      qtext.value = q.text;
      var scheme = h('textarea', 'scheme');
      scheme.placeholder = 'Marking scheme: how the marks are split (optional, but it is what the marking is checked against)';
      scheme.value = q.scheme || '';

      num.addEventListener('input', function () { q.number = this.value; save(); });
      marks.addEventListener('input', function () { q.marks = Math.max(1, Number(this.value) || 1); save(); });
      qtext.addEventListener('input', function () { q.text = this.value; save(); });
      scheme.addEventListener('input', function () { q.scheme = this.value; save(); });
      del.addEventListener('click', function () {
        state.draft.questions.splice(i, 1);
        if (!state.draft.questions.length) state.draft.questions.push(blankQ('Q1'));
        renderQuestions(); save();
      });

      row.appendChild(top); row.appendChild(qtext); row.appendChild(scheme);
      list.appendChild(row);
    });
  }

  $('addQ').addEventListener('click', function () {
    var n = state.draft.questions.length + 1;
    state.draft.questions.push(blankQ('Q' + n));
    renderQuestions(); save();
  });

  /* ---------- key ---------- */
  $('apiKey').value = state.settings.apiKey || '';
  $('model').value = state.settings.model || 'gemini-flash-lite-latest';
  $('apiKey').addEventListener('input', function () { state.settings.apiKey = this.value.trim(); save(); });
  $('model').addEventListener('change', function () { state.settings.model = this.value; save(); });

  $('clearAll').addEventListener('click', function () {
    PF.store.clear();
    state = PF.store.load();
    state.draft = { image: null, imageKind: null, imageName: '', subject: '', chapter: '', questions: [blankQ('Q1')] };
    $('apiKey').value = ''; $('subject').value = ''; $('chapter').value = '';
    clearImage(); renderQuestions(); renderAll();
    status('Cleared. Nothing of yours is left in this browser.', 'ok');
  });

  /* ---------- mark ---------- */
  function activePaper() {
    if (!state.activeId) return null;
    for (var i = 0; i < state.papers.length; i++) if (state.papers[i].id === state.activeId) return state.papers[i];
    return null;
  }
  function activeCard() { var p = activePaper(); return p ? p.card : null; }

  function pathToDataUrl(path) {
    return fetch(path).then(function (r) {
      if (!r.ok) throw new Error('The sample image could not be loaded.');
      return r.blob();
    }).then(function (blob) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () { resolve(fr.result); };
        fr.onerror = function () { reject(new Error('The sample image could not be read.')); };
        fr.readAsDataURL(blob);
      });
    });
  }

  $('markBtn').addEventListener('click', function () {
    var qs = state.draft.questions.filter(function (q) { return (q.text || '').trim(); });
    if (!qs.length) { status('Write at least one question first. The marking has to be against something.', 'err'); return; }
    if (!state.draft.image) { status('Add a photo of the answers, or load the sample sheet.', 'err'); return; }

    var key = (state.settings.apiKey || '').trim();
    var btn = this;
    btn.disabled = true;

    function done(card, wasSample) {
      var paper = {
        id: PF.store.uid('p'),
        at: new Date().toISOString(),
        subject: state.draft.subject || '',
        chapter: state.draft.chapter || '',
        image: state.draft.image,
        imageKind: state.draft.imageKind,
        questions: JSON.parse(JSON.stringify(state.draft.questions)),
        card: card,
        sample: !!wasSample
      };
      state.papers.unshift(paper);
      state.activeId = paper.id;
      save();
      btn.disabled = false;
      renderAll();
      show('marks');
      status(wasSample ? 'Sample paper marked (pre-marked sheet, no key used).' : 'Marked.', 'ok');
    }

    if (!key) {
      if (state.draft.sample) {
        status('Marking the sample sheet…', 'busy');
        setTimeout(function () { done(PF.mark.normalize(PF.sample.card, PF.sample.questions), true); }, 350);
      } else {
        status('No key yet. Add a Gemini key above, or press "Load the sample sheet" to try the whole flow without one.', 'err');
        btn.disabled = false;
      }
      return;
    }

    var t0 = Date.now();
    status('Reading the handwriting and marking it step by step…', 'busy');
    var tick = setInterval(function () {
      status('Reading the handwriting and marking it step by step… ' + Math.round((Date.now() - t0) / 1000) + 's', 'busy');
    }, 1000);
    var prep = state.draft.imageKind === 'path' ? pathToDataUrl(state.draft.image) : Promise.resolve(state.draft.image);
    prep.then(function (dataUrl) {
      return PF.extract.run({
        imageDataUrl: dataUrl,
        questions: qs,
        apiKey: key,
        model: state.settings.model,
        subject: state.draft.subject,
        chapter: state.draft.chapter
      });
    }).then(function (card) { clearInterval(tick); done(card, false); })
      .catch(function (err) {
        clearInterval(tick);
        btn.disabled = false;
        status(err.message || 'Marking failed.', 'err');
      });
  });

  /* ---------- marks ---------- */
  function renderAll() {
    var card = activeCard();
    $('marksEmpty').hidden = !!card;
    $('marksBody').hidden = !card;
    $('patchEmpty').hidden = !!card;
    $('patchBody').hidden = !card;
    stages();
    if (!card) return;
    renderScore();
    renderQuestionsMarks();
    renderConcepts();
    renderPatch();
    drawSheet();
  }

  function renderScore() {
    var p = activePaper();
    var s = p.card.summary;
    $('scoreAwarded').textContent = fmt(s.awarded);
    $('scoreTotal').textContent = fmt(s.total);
    $('scoreBar').style.width = Math.max(2, s.percent) + '%';
    var bits = [s.percent + '%'];
    if (s.concepts.length) bits.push(s.concepts.length + (s.concepts.length === 1 ? ' concept' : ' concepts') + ' cost you marks');
    if (p.subject) bits.push(p.subject);
    if (p.chapter) bits.push(p.chapter);
    if (p.sample) bits.push('sample sheet');
    $('scoreLine').textContent = bits.join(' · ');
    $('scoreWork').textContent = p.card.questions.map(function (q) { return fmt(q.marksAwarded); }).join(' + ')
      + ' = ' + fmt(s.awarded) + ' of ' + fmt(s.total) + '. ';
  }

  var LABEL = { correct: 'kept', partial: 'part', wrong: 'lost', missing: 'not seen' };

  function renderQuestionsMarks() {
    var wrap = $('qmarks');
    wrap.innerHTML = '';
    var p = activePaper();
    p.card.questions.forEach(function (q) {
      var card = h('div', 'qcard');
      var head = h('h3');
      head.appendChild(document.createTextNode(q.number));
      head.appendChild(h('span', 'qscore', fmt(q.marksAwarded) + ' / ' + fmt(q.marksTotal)));
      card.appendChild(head);
      if (q.text) card.appendChild(h('p', 'hint small', q.text));
      var list = h('ul', 'steps');
      q.steps.forEach(function (s) {
        var li = h('li', 'step');
        li.appendChild(h('span', 'verdict v-' + s.verdict, LABEL[s.verdict] || s.verdict));
        var body = h('div', 'steptext');
        body.appendChild(document.createTextNode(s.text || s.label));
        body.appendChild(h('span', 'concept', s.concept + (s.note ? ' · ' + s.note : '')));
        li.appendChild(body);

        var marks = h('span', 'stepmarks');
        var input = h('input');
        input.type = 'number';
        input.min = '0';
        input.max = String(s.marksTotal);
        input.step = '0.5';
        input.value = fmt(s.marksAwarded);
        input.className = 'stepmark';
        input.setAttribute('aria-label', 'Marks for this step');
        input.addEventListener('change', function () {
          PF.mark.setStepMark(s, this.value);
          PF.mark.recompute(p.card);
          save();
          renderAll();
        });
        marks.appendChild(input);
        marks.appendChild(document.createTextNode(' / ' + fmt(s.marksTotal)));
        li.appendChild(marks);
        list.appendChild(li);
      });
      card.appendChild(list);
      wrap.appendChild(card);
    });
    if (p.card.notes) {
      var note = h('div', 'card');
      note.appendChild(h('h2', null, 'The one line'));
      note.appendChild(h('p', 'hint', p.card.notes));
      wrap.appendChild(note);
    }
  }

  function renderConcepts() {
    var box = $('concepts');
    box.innerHTML = '';
    var concepts = activeCard().summary.concepts;
    if (!concepts.length) {
      box.appendChild(h('p', 'hint', 'Nothing lost. There is no patch to build from this paper.'));
      return;
    }
    var max = concepts[0].lost || 1;
    concepts.forEach(function (c) {
      var row = h('div', 'concept');
      row.appendChild(h('span', 'cname', c.name));
      var bar = h('div', 'cbar');
      var fill = h('span');
      fill.style.width = Math.round((c.lost / max) * 100) + '%';
      bar.appendChild(fill);
      row.appendChild(bar);
      row.appendChild(h('span', 'clost', '−' + fmt(c.lost)));
      box.appendChild(row);
    });
  }

  /* ---------- the red pen ---------- */
  function drawSheet() {
    var p = activePaper();
    var canvas = $('sheet');
    var ctx = canvas.getContext('2d');
    if (!p || !p.image) { canvas.width = 10; canvas.height = 10; return; }
    var img = new Image();
    img.onload = function () {
      var maxW = 1400;
      var scale = Math.min(1, maxW / img.naturalWidth);
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      if ($('redpen').checked) redPen(ctx, canvas.width, canvas.height, p.card);
    };
    img.onerror = function () { ctx.clearRect(0, 0, canvas.width, canvas.height); };
    img.src = p.image;
  }

  function roundRect(ctx, x, y, w, hh, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + hh - r); ctx.quadraticCurveTo(x + w, y + hh, x + w - r, y + hh);
    ctx.lineTo(x + r, y + hh); ctx.quadraticCurveTo(x, y + hh, x, y + hh - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function redPen(ctx, W, H, card) {
    var unit = W / 900;
    ctx.save();
    ctx.strokeStyle = 'rgba(191,58,43,0.85)';
    ctx.fillStyle = 'rgba(191,58,43,0.95)';
    ctx.lineWidth = Math.max(1.6, 2 * unit);
    ctx.lineJoin = 'round';

    card.questions.forEach(function (q) {
      if (!q.box) return;
      var x = q.box.x * W, y = q.box.y * H, w = q.box.w * W, hh = q.box.h * H;
      var lost = Math.round((q.marksTotal - q.marksAwarded) * 10) / 10;

      ctx.save();
      ctx.translate(x + w / 2, y + hh / 2);
      ctx.rotate(-0.006);
      roundRect(ctx, -w / 2, -hh / 2, w, hh, 10 * unit);
      ctx.stroke();
      ctx.restore();

      /* the mark, at the right edge of the answer */
      var fs = Math.round(21 * unit);
      ctx.font = 'italic 600 ' + fs + 'px "Segoe Script","Bradley Hand","Comic Sans MS",cursive';
      ctx.textAlign = 'right';
      var label = lost > 0 ? '−' + fmt(lost) : '✓';
      ctx.fillText(label, x + w - 6 * unit, y + fs + 2 * unit);

      /* what it cost, under the answer, in red pen */
      if (lost > 0) {
        var why = '';
        for (var i = 0; i < q.steps.length; i++) {
          if (q.steps[i].verdict !== 'correct') { why = q.steps[i].concept; break; }
        }
        if (why) {
          var fs2 = Math.round(15 * unit);
          ctx.font = 'italic ' + fs2 + 'px "Segoe Script","Bradley Hand","Comic Sans MS",cursive';
          ctx.textAlign = 'left';
          ctx.globalAlpha = 0.9;
          ctx.fillText(why, x + 4 * unit, Math.min(H - 6 * unit, y + hh + fs2 + 4 * unit));
        }
      }
    });
    ctx.restore();
  }

  $('redpen').addEventListener('change', drawSheet);

  /* ---------- the patch ---------- */
  function renderPatch() {
    var card = activeCard();
    if (!card) return;
    var horizons = $('horizons');
    horizons.innerHTML = '';
    PF.patch.HORIZONS.forEach(function (d) {
      var b = h('button', null, d === 1 ? '1 day' : d + ' days');
      if (d === state.horizon) b.className = 'on';
      b.type = 'button';
      b.addEventListener('click', function () {
        state.horizon = d; save(); renderPatch(); stages();
      });
      horizons.appendChild(b);
    });

    var p = activePaper();
    var plan = PF.patch.build({
      concepts: card.summary.concepts,
      horizon: state.horizon,
      subject: p.subject,
      chapter: p.chapter
    });

    $('patchLine').textContent = plan.days.length
      ? plan.days.length + (plan.days.length === 1 ? ' sitting' : ' sittings') + ', ' + plan.totalMinutes + ' minutes in all, on ' + plan.covered.length + (plan.covered.length === 1 ? ' concept' : ' concepts') + (plan.triage ? '. Triage: the other losses wait for a longer runway.' : '.')
      : 'Nothing to schedule: no marks were lost.';

    var wrap = $('patchDays');
    wrap.innerHTML = '';
    plan.days.forEach(function (day) {
      var cardEl = h('div', 'day');
      var head = h('div', 'dayhead');
      head.appendChild(h('span', 'dnum', day.label));
      head.appendChild(h('span', 'ddate', day.weekday + ' ' + day.date));
      head.appendChild(h('span', 'dmins', day.minutes + ' min'));
      cardEl.appendChild(head);
      day.tasks.forEach(function (t) {
        var row = h('div', 'task a-' + t.action);
        row.appendChild(h('span', 'act', t.actionTitle));
        var body = h('div', 'tbody');
        body.appendChild(h('b', null, t.concept));
        body.appendChild(document.createTextNode(' — ' + t.text));
        row.appendChild(body);
        row.appendChild(h('span', 'mins', t.minutes + ' min'));
        cardEl.appendChild(row);
      });
      wrap.appendChild(cardEl);
    });
  }

  /* ---------- start ---------- */
  $('subject').value = state.draft.subject || '';
  $('chapter').value = state.draft.chapter || '';
  if (state.draft.image) {
    $('thumb').hidden = false;
    $('drop').hidden = true;
    $('preview').src = state.draft.image;
    $('imgBadge').textContent = state.draft.imageName || (state.draft.imageKind === 'path' ? 'Sample sheet' : 'Photo');
  }
  renderQuestions();
  renderAll();
  if (state.draft.sample) $('sampleNote').hidden = false;

  /* index.html#sample opens with the sample paper already marked, for a quick look. */
  if (location.hash === '#sample' && !activePaper()) {
    loadSample();
    setTimeout(function () { $('markBtn').click(); }, 200);
  }
})(typeof window !== 'undefined' ? window : globalThis);
