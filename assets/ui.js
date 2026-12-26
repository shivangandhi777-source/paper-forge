/* Paper Forge — the page. Tabs, the photo or PDF, the red pen, the patch. */
(function (root) {
  'use strict';

  var PF = root.PF;
  var state = PF.store.load();
  PF.state = state;
  if (!state.draft) state.draft = blankDraft();
  if (!state.draft.pages) state.draft.pages = [];
  if (!state.draft.questions || !state.draft.questions.length) state.draft.questions = [blankQ('Q1')];
  /* Two ways in: a scheme you type ('scheme'), or a page a teacher already marked ('marked'). */
  if (state.draft.mode !== 'marked') state.draft.mode = 'scheme';

  var activePage = 0;

  function $(id) { return document.getElementById(id); }
  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function blankQ(number) { return { number: number, text: '', marks: 2, scheme: '' }; }
  function blankDraft() {
    return { pages: [], pageName: '', subject: '', chapter: '', questions: [blankQ('Q1')] };
  }
  function fmt(n) { return (Math.round(n * 10) / 10).toString(); }
  /* Two tabs share one key. Whichever saves last wins, silently, so the other tab is told
     and stopped before it can overwrite work it never saw. */
  var otherTabWrote = false;
  var knownRev = typeof state.rev === 'number' ? state.rev : 0;
  var TAB = PF.store.uid();

  /* A warning about saved data must outlive the next status line, so it lives in its own
     bar above the page until a save actually succeeds. */
  function saveWarn(text) {
    var el = $('saveWarn');
    if (!el) {
      el = h('div', 'status err');
      el.id = 'saveWarn';
      el.style.cssText = 'position:sticky;top:0;z-index:60;margin:0;padding:10px 16px;border-radius:0;box-shadow:0 1px 6px rgba(0,0,0,.12)';
      document.body.insertBefore(el, document.body.firstChild);
    }
    el.textContent = text;
    el.hidden = false;
  }
  function clearSaveWarn() {
    var el = $('saveWarn');
    if (el) el.hidden = true;
  }

  function storedRev() {
    try {
      var raw = JSON.parse(localStorage.getItem(PF.store.KEY) || 'null');
      return raw && typeof raw.rev === 'number' ? raw.rev : 0;
    } catch (e) { return 0; }
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', function (e) {
      if (e.key !== PF.store.KEY) return;
      otherTabWrote = true;
      saveWarn('Another tab saved a newer version of this paper. Reload to work on that one; saving here would overwrite it.');
    });
  }

  function save() {
    var blocked = 'Another tab saved a newer version of this paper. Reload to work on that one; saving here would overwrite it.';
    if (otherTabWrote) { saveWarn(blocked); return false; }
    /* The storage event arrives after the other tab has written, so check the stored
       revision before writing: two tabs saving at the same moment must not both win. */
    if (storedRev() !== knownRev) { otherTabWrote = true; saveWarn(blocked); return false; }

    state.rev = knownRev + 1;
    state.writer = TAB;
    var r = PF.store.save(state);
    if (r && r.ok) {
      knownRev = state.rev;
      /* Two tabs can read the same revision in the same instant and both write. The stored
         writer says whether the value that survived is ours. */
      var back = null;
      try { back = JSON.parse(localStorage.getItem(PF.store.KEY) || 'null'); } catch (e) { back = null; }
      if (back && back.writer && back.writer !== TAB) {
        saveWarn('Another tab wrote at the same moment. Your last change may not have been saved: reload to see the newest version.');
        return false;
      }
      clearSaveWarn();
      return true;
    }
    /* The browser is full. Keep what can be kept, and say exactly what was and was not. */
    var lite = PF.store.saveWithoutPages(state);
    if (lite && lite.ok) {
      knownRev = state.rev;
      saveWarn('This browser is full, so the photo could not be kept. The marks and the plan are saved; load the page again to keep working.');
      return false;
    }
    saveWarn('This browser is full, so nothing was saved. Remove a page, or clear an old paper from the settings, then try again.');
    return false;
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
    ['paper', 'marks', 'patch', 'practice'].forEach(function (t) {
      var sec = $('tab-' + t);
      if (sec) sec.hidden = (t !== tab);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
      var on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (tab === 'patch') { state.patchSeen = true; save(); stages(); }
    if (tab === 'practice') { PF.quiz.render(state.papers); PF.quiz.reset(); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-goto]');
    if (b) show(b.dataset.goto);
  });
  Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
    b.addEventListener('click', function () {
      if (!b.disabled) show(b.dataset.tab);
      if (b.dataset.tab === 'paper' && reviewReady !== true) probeMarkedMode();
    });
  });

  /* ---------- the two ways in ---------- */
  /* The teacher-marked mode needs a route on the reading service (assets/review.js,
     PROXY + '/api/review'). That route is not deployed yet, and a button that fails
     when it is tapped is worse than an honest gap: so the option checks the service
     itself and stays plainly switched off until it answers. When the route is live
     this opens on its own, with no change to review.js. */
  var REVIEW_PROBE = 'https://paper-forge-proxy.vercel.app/api/review';
  var reviewReady = null;   /* null = not asked yet, true = answers, false = not switched on */
  var probing = null;       /* the check in flight, so a tap storm shares one call */
  var lastProbeAt = 0;      /* a slow answer must not lock the mode out for the whole page */

  function markedButton() { return document.querySelector('#modes .mode[data-mode="marked"]'); }

  function gateMarkedMode() {
    var btn = markedButton();
    if (!btn) return;
    var on = reviewReady === true;
    var tag = btn.querySelector('.soon');
    if (tag) tag.hidden = on;
    btn.classList.toggle('soon-off', !on);
    btn.setAttribute('aria-disabled', on ? 'false' : 'true');
    btn.title = on ? '' : 'This mode is not switched on yet: the reading service it needs is not live.';
    if (!on && state.draft.mode === 'marked') {
      state.draft.mode = 'scheme';
      save();
      applyMode();
    }
  }

  /* One POST with no image. A live route answers with its own 400 (the route exists,
     nothing was sent); a route that is not deployed answers 404, which carries no CORS
     header and so arrives here as a failed fetch. */
  /* What counts as the service being there: an answer only a live route could give. Our own
     400 (nothing sent) and 429 (the route is rate limited) both prove it exists, and so does
     any 2xx. A 404 means no route, and a 5xx means the route is there but not answering, and
     enabling the mode on that is the failure this check exists to prevent. */
  function reviewReadyStatus(code) {
    if (code >= 200 && code < 300) return true;
    return code === 400 || code === 429;
  }

  function askReviewService(timeoutMs) {
    var ctrl = root.AbortController ? new root.AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs);
    return fetch(REVIEW_PROBE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { clearTimeout(timer); return reviewReadyStatus(r.status); })
      .catch(function () { clearTimeout(timer); return false; });
  }

  /* Resolves true when the service answers. A timeout gets a second, longer try, because
     one slow answer on a phone is not the same as a service that is not there. Concurrent
     calls share the one check, and a repeat within four seconds reuses the answer, so a
     tap storm cannot fire a burst. */
  function probeMarkedMode() {
    if (reviewReady === true) return Promise.resolve(true);
    if (probing) return probing;
    if (lastProbeAt && Date.now() - lastProbeAt < 4000) return Promise.resolve(reviewReady === true);
    lastProbeAt = Date.now();
    probing = askReviewService(5000).then(function (ok) {
      if (ok) return true;
      return new Promise(function (r) { setTimeout(r, 1200); }).then(function () { return askReviewService(10000); });
    }).then(function (ok) {
      reviewReady = ok;
      probing = null;
      gateMarkedMode();
      return ok;
    }, function () {
      reviewReady = false;
      probing = null;
      gateMarkedMode();
      return false;
    });
    return probing;
  }

  function applyMode() {
    var mode = state.draft.mode === 'marked' ? 'marked' : 'scheme';
    Array.prototype.forEach.call(document.querySelectorAll('#modes .mode'), function (b) {
      var on = b.dataset.mode === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('schemeCard').hidden = mode === 'marked';
    $('markedNote').hidden = mode !== 'marked';
    $('hintScheme').hidden = mode === 'marked';
    $('hintMarked').hidden = mode !== 'marked';
    $('markBtn').textContent = mode === 'marked' ? 'Read the teacher\u2019s marks' : 'Mark the paper';
  }
  Array.prototype.forEach.call(document.querySelectorAll('#modes .mode'), function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.mode === 'marked' && reviewReady !== true) {
        /* Ask again on the tap instead of refusing for the life of the page: a first check
           that timed out on a slow connection must not lock the mode out. */
        status('Checking whether the reading service is live\u2026', 'busy');
        probeMarkedMode().then(function (ok) {
          if (!ok) {
            status('Reading a page your teacher already marked is not switched on yet: the service behind it did not answer. Marking with a scheme works now, and the sample is on the Marks tab.', 'err');
            return;
          }
          state.draft.mode = 'marked';
          save(); applyMode();
          status(state.draft.sample
            ? 'The sample sheet has no teacher\u2019s marks on it, so it only works in the other mode. Add a photo of a marked page for this one.'
            : 'Photograph the page your teacher marked, then press "Read the teacher\u2019s marks".', state.draft.sample ? 'err' : 'ok');
        });
        return;
      }
      state.draft.mode = b.dataset.mode === 'marked' ? 'marked' : 'scheme';
      save(); applyMode();
      if (state.draft.mode === 'marked') {
        status(state.draft.sample
          ? 'The sample sheet has no teacher\u2019s marks on it, so it only works in the other mode. Add a photo of a marked page for this one.'
          : 'Photograph the page your teacher marked, then press "Read the teacher\u2019s marks".', state.draft.sample ? 'err' : 'ok');
      } else {
        status('Type the question and how the marks split, then press "Mark the paper".', 'ok');
      }
    });
  });

  function stages() {
    var card = activeCard();
    $('stage1').classList.toggle('done', !!(state.draft && state.draft.pages && state.draft.pages.length));
    $('stage2').classList.toggle('done', !!card);
    $('stage3').classList.toggle('done', !!card && !!state.patchSeen);
  }

  /* ---------- the sheet ---------- */
  function setPages(list, name) {
    state.draft.pages = list;
    /* A hint from the photo that is no longer here would be a lie about this one. */
    state.draft.photoHint = '';
    state.draft.pageName = name || '';
    $('thumb').hidden = false;
    $('drop').hidden = true;
    $('preview').src = list[0];
    if ($('addPage')) $('addPage').hidden = list.length >= PF.pdf.MAX_PAGES;
    var badge;
    var isPdf = state.draft.pagePdf || /\.pdf$/i.test(name || '');
    if (list.length > 1) badge = isPdf ? ('PDF · ' + list.length + ' pages') : (list.length + ' photos');
    else badge = name || 'Photo';
    $('imgBadge').textContent = badge;
    save(); stages();
  }
  function clearPages() {
    state.draft.pages = [];
    $('thumb').hidden = true;
    $('drop').hidden = false;
    save(); stages();
  }
  $('clearImg').addEventListener('click', clearPages);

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
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That file could not be read as an image.')); };
      img.src = url;
    });
  }

  /* Several photos at once, or one after another, become pages of the same paper: a student
     photographing three notebook pages should not have to find a PDF converter first. */
  /* A dim or soft photo still marks, but it can cost marks that were earned. Look at the
     pixels here, cheaply, and say so instead of letting the card state a wrong number. */
  function photoHint(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var w = 160, h = Math.max(1, Math.round(img.height * (160 / img.width)));
          var c = document.createElement('canvas');
          c.width = w; c.height = h;
          var ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          var d = ctx.getImageData(0, 0, w, h).data;
          var sum = 0, sharp = 0, n = 0;
          for (var y = 0; y < h - 1; y++) {
            for (var x = 0; x < w - 1; x++) {
              var i = (y * w + x) * 4;
              var l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
              var i2 = (y * w + x + 1) * 4;
              var l2 = 0.299 * d[i2] + 0.587 * d[i2 + 1] + 0.114 * d[i2 + 2];
              sum += l;
              sharp += Math.abs(l - l2);
              n++;
            }
          }
          var mean = n ? sum / n : 0;
          var edge = n ? sharp / n : 0;
          /* Conservative on purpose: a photo that is merely dull still marks well, and a
             warning nobody needs is noise. These fire only when it is clearly bad. */
          if (mean < 100) resolve('This photo is very dark, and a dark photo can lose marks that were earned. A brighter one marks more reliably.');
          else if (edge < 1.5) resolve('This photo is very soft or out of focus, and a soft photo can lose marks that were earned. Hold the phone still and take it again if you can.');
          else resolve('');
        } catch (e) { resolve(''); }
      };
      img.onerror = function () { resolve(''); };
      img.src = dataUrl;
    });
  }

  /* One upload at a time. Two selections that overlap would otherwise both start from
     the same list of pages, and whichever finished last would drop the other's photos. */
  var uploads = Promise.resolve();

  function takeFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    var pdfs = list.filter(function (f) { return /\.pdf$/i.test(f.name) || f.type === 'application/pdf'; });
    if (pdfs.length) {
      if (list.length > 1) status('Reading the first PDF. Photos picked with it were ignored.', 'busy');
      uploads = uploads.then(function () { return takeFile(pdfs[0]); });
      return uploads;
    }
    uploads = uploads.then(function () {
      /* Read the pages that are here now, not the ones that were here when the picker opened. */
      var startFresh = !!state.draft.sample || !(state.draft.pages || []).length;
      var base = startFresh ? [] : (state.draft.pages || []).slice();
      var room = Math.max(0, PF.pdf.MAX_PAGES - base.length);
      var use = list.slice(0, room);
      if (!use.length) {
        status('This paper already has ' + base.length + ' pages, which is the most one paper can hold. Remove a page first.', 'err');
        return;
      }
      state.draft.sample = false;
      $('sampleNote').hidden = true;
      status('Reading ' + use.length + (use.length === 1 ? ' photo' : ' photos') + '…', 'busy');
      return Promise.all(use.map(function (f) { return shrink(f); })).then(function (urls) {
        state.draft.pagePdf = false;
        setPages(base.concat(urls), use.length === 1 && !base.length ? (use[0].name || 'Photo') : '');
        var total = base.length + urls.length;
        var note = total + (total === 1 ? ' page' : ' pages') + ' ready. It stays in this browser.';
        if (list.length > room) note += ' Only ' + room + ' more would fit in one paper.';
        /* Every page gets looked at: a soft page 3 costs marks as surely as a soft page 1. */
        return Promise.all(urls.map(function (u) { return photoHint(u); })).then(function (hints) {
          var hint = hints.filter(function (x) { return !!x; })[0] || '';
          state.draft.photoHint = hint;
          save();
          status(note + (hint ? ' ' + hint : ''), hint ? 'err' : 'ok');
        });
      });
    }).catch(function (err) { status((err && err.message) || 'That photo could not be read.', 'err'); });
    return uploads;
  }

  function takeFile(file) {
    if (!file) return;
    /* A real upload replaces the sample, so the pre-marked shortcut must let go of it. */
    state.draft.sample = false;
    $('sampleNote').hidden = true;
    var isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    if (isPdf) {
      status('Reading the PDF in this browser…', 'busy');
      PF.pdf.pages(file, function (n, total) {
        status('Reading the PDF: page ' + n + ' of ' + total + '…', 'busy');
      }).then(function (out) {
        state.draft.pagePdf = true;
        setPages(out.pages, file.name);
        var note = out.pages.length + (out.pages.length === 1 ? ' page' : ' pages') + ' ready. It stays in this browser.';
        if (out.truncated) note += ' The first ' + PF.pdf.MAX_PAGES + ' of ' + out.total + ' pages were kept, so one paper cannot run away with the free tier.';
        status(note, 'ok');
      }).catch(function (err) {
        status(err.message || 'That PDF could not be read.', 'err');
      });
      return;
    }
    status('Reading the photo…', 'busy');
    shrink(file).then(function (dataUrl) {
      state.draft.pagePdf = false;
      setPages([dataUrl], file.name || 'Photo');
      status('Photo ready. It stays in this browser.', 'ok');
    }).catch(function (err) { status(err.message, 'err'); });
  }

  $('file').addEventListener('change', function (e) { takeFiles(e.target.files); });
  if ($('addPage')) $('addPage').addEventListener('click', function () { $('file').click(); });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
  });
  drop.addEventListener('drop', function (e) {
    if (e.dataTransfer.files && e.dataTransfer.files.length) takeFiles(e.dataTransfer.files);
  });

  function loadSample() {
    var s = PF.sample;
    state.draft.questions = JSON.parse(JSON.stringify(s.questions));
    state.draft.subject = s.subject;
    state.draft.chapter = s.chapter;
    state.draft.sample = true;
    $('subject').value = s.subject;
    $('chapter').value = s.chapter;
    setPages([s.image], s.photo ? 'Sample photo' : 'Sample sheet');
    renderQuestions();
    $('sampleNote').hidden = false;
    status(s.photo && !s.photoCard
      ? 'Sample sheet loaded. Press mark: it goes through the shared service, so no key is needed.'
      : 'Sample sheet loaded. Press mark: it is pre-marked, so it works with no key.', 'ok');
  }
  $('loadSample').addEventListener('click', loadSample);

  /* The marked sample: a made-up sheet with a teacher's red pen on it, so the second way in
     can be tried without a photographed page of your own. It is labelled as made up on screen,
     the same way the other sample is. */
  function loadMarkedSample() {
    /* This button opens the same mode the switcher opens, so it goes through the same gate:
       if the reading service is not answering, it says so and stays out of the mode rather
       than loading a page the app could not read. */
    if (reviewReady !== true) {
      status('Checking whether the reading service is live\u2026', 'busy');
      probeMarkedMode();
      var wait = setInterval(function () {
        if (reviewReady === null) return;
        clearInterval(wait);
        if (reviewReady === true) { loadMarkedSample(); return; }
        status('Reading a page your teacher already marked is not switched on yet: the service behind it is not live. Marking with a scheme works now, and the sample is on the Marks tab.', 'err');
      }, 200);
      return;
    }
    state.draft.mode = 'marked';
    state.draft.sample = false;
    state.draft.markedSample = true;
    setPages(['sample-marked-sheet.png'], 'Marked sample page');
    applyMode();
    status('Marked sample page loaded: a made-up sheet with a teacher\u2019s red pen on it. Press "Read the teacher\u2019s marks".', 'ok');
  }
  $('loadMarkedSample').addEventListener('click', loadMarkedSample);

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
      marks.addEventListener('input', function () {
        var v = Math.round(Number(this.value));
        if (!isFinite(v) || v < 1) v = 1;
        if (v > 100) { v = 100; this.value = '100'; status('One question is worth at most 100 marks here, so the box says 100. If the paper really is worth more, split the question.', 'err'); }
        q.marks = v; save();
      });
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

  /* ---------- the paper's own questions, read from a PDF ---------- */
  $('schemeFile').addEventListener('change', function (e) {
    var file = e.target.files[0];
    if (!file) return;
    var key = (state.settings.apiKey || '').trim();
    status('Reading the question paper…', 'busy');
    PF.pdf.pages(file, function (n, total) { status('Rendering page ' + n + ' of ' + total + '…', 'busy'); })
      .then(function (out) {
        var take = out.pages.slice(0, 3);
        var found = [];
        var chain = Promise.resolve();
        take.forEach(function (page, i) {
          chain = chain.then(function () {
            status('Reading the questions on page ' + (i + 1) + ' of ' + take.length + '…', 'busy');
            return PF.extract.extractScheme({
              imageDataUrl: page, apiKey: key, model: state.settings.model
            }).then(function (qs) { found = found.concat(qs); });
          });
        });
        return chain.then(function () { return found; });
      })
      .then(function (found) {
        if (!found.length) { status('No questions were found on that PDF.', 'err'); return; }
        var have = {};
        state.draft.questions.forEach(function (q) { have[PF.mark.keyOf(q.number)] = true; });
        var added = 0;
        var onlyBlank = state.draft.questions.length === 1 && !state.draft.questions[0].text.trim();
        if (onlyBlank) { state.draft.questions = []; have = {}; }
        found.forEach(function (q) {
          var k = PF.mark.keyOf(q.number);
          if (have[k]) return;
          have[k] = true;
          var m = Math.round(Number(q.marks));
          q.marks = isFinite(m) && m >= 1 ? Math.min(100, m) : 1;
          state.draft.questions.push(q);
          added++;
        });
        renderQuestions(); save();
        status('Read ' + found.length + ' questions from the paper, ' + added + ' added. Check the marks and the scheme before marking.', 'ok');
      })
      .catch(function (err) { status(err.message || 'That PDF could not be read.', 'err'); });
    this.value = '';
  });

  /* ---------- key ---------- */
  $('apiKey').value = state.settings.apiKey || '';
  $('model').value = state.settings.model || 'gemini-flash-lite-latest';
  $('apiKey').addEventListener('input', function () { state.settings.apiKey = this.value.trim(); save(); });
  $('model').addEventListener('change', function () { state.settings.model = this.value; save(); });

  $('clearAll').addEventListener('click', function () {
    /* The chosen mode lives on the draft, so clearing it without carrying the mode over
       leaves the screen showing one mode while the app marks with the other: the button
       says "Read the teacher's marks" and then asks for a question. Keep the mode, and
       re-apply it to the screen. */
    var keptMode = state.draft && state.draft.mode === 'marked' ? 'marked' : 'scheme';
    PF.store.clear();
    if (PF.quiz && PF.quiz.clearPracticeCache) PF.quiz.clearPracticeCache();
    state = PF.store.load();
    state.draft = blankDraft();
    state.draft.mode = keptMode;
    $('apiKey').value = ''; $('subject').value = ''; $('chapter').value = '';
    clearPages(); renderQuestions(); renderAll(); applyMode();
    /* Rendering writes the blank state back, so clear once more after it. */
    PF.store.clear();
    knownRev = 0;
    status('Cleared. Nothing of yours is left in this browser.', 'ok');
  });

  /* ---------- marking ---------- */
  function activePaper() {
    if (!state.activeId) return null;
    for (var i = 0; i < state.papers.length; i++) if (state.papers[i].id === state.activeId) return state.papers[i];
    return null;
  }
  function activeCard() { var p = activePaper(); return p ? p.card : null; }
  function pagesOf(p) { return (p && (p.pages || (p.image ? [p.image] : []))) || []; }

  function mergeInto(raw, questions, pageIndex) {
    var byKey = {};
    raw.forEach(function (q) { byKey[PF.mark.keyOf(q.number)] = q; });
    questions.forEach(function (q) {
      var k = PF.mark.keyOf(q.number);
      var seen = byKey[k];
      if (!seen) {
        q.page = pageIndex;
        raw.push(q);
        byKey[k] = q;
        return;
      }
      if ((!seen.steps || !seen.steps.length) && q.steps && q.steps.length) {
        q.page = pageIndex;
        raw[raw.indexOf(seen)] = q;
        byKey[k] = q;
      }
    });
    return raw;
  }

  /* A page can be a data URL (a photo the student chose) or a plain path (the sample
     sheet that ships with the app). The marker takes data URLs, so anything else is read
     in the browser first. */
  function asDataUrl(url) {
    if (/^data:/i.test(url)) return Promise.resolve(url);
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('That page could not be read.');
      return r.blob();
    }).then(function (blob) {
      return new Promise(function (res, rej) {
        var fr = new FileReader();
        fr.onload = function () { res(String(fr.result)); };
        fr.onerror = function () { rej(new Error('That page could not be read.')); };
        fr.readAsDataURL(blob);
      });
    });
  }

  function markPages(list, declared, onProgress) {
    var raw = [];
    var failed = [];
    var warnings = [];
    var pageNotes = [];   /* pages left out, which is not the same as a reply that disagreed */
    var chain = Promise.resolve();
    list.forEach(function (item, i) {
      chain = chain.then(function () {
        onProgress(i + 1, list.length);
        /* A short gap between pages keeps a burst of calls under the free tier's rate limit. */
        return new Promise(function (res) { setTimeout(res, i === 0 ? 0 : 400); }).then(function () {
        return asDataUrl(item.url).then(function (dataUrl) { return PF.extract.run({
          imageDataUrl: dataUrl,
          questions: declared,
          apiKey: state.settings.apiKey,
          model: state.settings.model,
          subject: state.draft.subject,
          chapter: state.draft.chapter,
          partial: list.length > 1,
          pageNote: list.length > 1
            ? 'This image is page ' + (item.page + 1) + ' of ' + list.length + ' of the same answer sheet. Return only the questions whose answers are on this page.'
            : ''
        }).then(function (card) {
          if (card.warnings && card.warnings.length) {
            warnings.push((list.length > 1 ? 'Page ' + (item.page + 1) + ': ' : '') + card.warnings.join('; '));
          }
          /* Questions with no steps means the page was read as blank: nothing was found on
             it. That is a page to photograph again, not a paper worth zero. */
          var read = (card.questions || []).filter(function (q) { return (q.steps || []).length; });
          if (!read.length) {
            /* In a multi-page paper a blank page is usually a cover sheet or a page with no
               answers on it. Nagging about it would asterisk a score that is complete, so it
               is noted and left out. A single page that reads as blank is still a failure. */
            if (list.length > 1) {
              pageNotes.push('Page ' + (item.page + 1) + ' had nothing on it, so it was left out of the marks.');
              return;
            }
            failed.push({
              page: item.page,
              message: 'nothing could be read on this page. Photograph it again, flat and in good light.'
            });
            return;
          }
          mergeInto(raw, read, item.page);
        }); }).catch(function (err) {
          failed.push({ page: item.page, message: err.message });
        });
        });
      });
    });
    return chain.then(function () { return { raw: raw, failed: failed, warnings: warnings, pageNotes: pageNotes }; });
  }

  /* ---------- the second way in: a page a teacher already marked ---------- */
  /* No scheme is typed in this mode, so a page is read on its own: the teacher's ticks,
     minus marks and total are what the explanation is built from. */
  function reviewPages(list, onProgress) {
    var raw = [], failed = [], warnings = [], notes = [];
    var chain = Promise.resolve();
    list.forEach(function (item, i) {
      chain = chain.then(function () {
        onProgress(i + 1, list.length);
        return new Promise(function (res) { setTimeout(res, i === 0 ? 0 : 400); }).then(function () {
          return asDataUrl(item.url).then(function (dataUrl) {
            return PF.review.run({
              imageDataUrl: dataUrl,
              apiKey: state.settings.apiKey,
              model: state.settings.model,
              subject: state.draft.subject,
              chapter: state.draft.chapter,
              pageNote: list.length > 1
                ? 'This image is page ' + (item.page + 1) + ' of ' + list.length + ' of the same marked answer sheet. Return only the questions whose answers are on this page.'
                : ''
            }).then(function (card) {
              if (card.notes) notes.push(card.notes);
              if (card.warnings && card.warnings.length) {
                warnings.push((list.length > 1 ? 'Page ' + (item.page + 1) + ': ' : '') + card.warnings.join('; '));
              }
              var read = (card.questions || []).filter(function (q) { return (q.steps || []).length || q.marksAwarded > 0; });
              if (!read.length) {
                if (list.length > 1) {
                  warnings.push('Page ' + (item.page + 1) + ' has no teacher\u2019s marks on it, so it was left out.');
                  return;
                }
                failed.push({
                  page: item.page,
                  message: card.notes
                    ? card.notes
                    : 'no teacher\u2019s marks were found on this page. Photograph the marked page again, flat and in good light.'
                });
                return;
              }
              mergeInto(raw, read, item.page);
            });
          });
        }).catch(function (err) { failed.push({ page: item.page, message: err.message }); });
      });
    });
    return chain.then(function () { return { raw: raw, failed: failed, warnings: warnings, notes: notes }; });
  }

  function reviewPaper(btn) {
    if (!state.draft.pages || !state.draft.pages.length) {
      status('Add a photo of the page your teacher marked first.', 'err');
      return;
    }
    var key = (state.settings.apiKey || '').trim();
    var t0 = Date.now();
    btn.disabled = true;
    var tick = setInterval(function () {
      if (btn.disabled) status('Reading the teacher\u2019s marks\u2026 ' + Math.round((Date.now() - t0) / 1000) + 's', 'busy');
    }, 1000);
    status((key ? 'Reading the teacher\u2019s marks' : 'Reading the teacher\u2019s marks on the shared free service') + '\u2026', 'busy');

    var list = state.draft.pages.map(function (url, i) { return { url: url, page: i }; });
    reviewPages(list, function (n, total) {
      status('Reading page ' + n + ' of ' + total + '\u2026 ' + Math.round((Date.now() - t0) / 1000) + 's', 'busy');
    }).then(function (out) {
      clearInterval(tick);
      btn.disabled = false;
      if (!out.raw.length) {
        var first = out.failed[0];
        status(first ? first.message : 'No teacher\u2019s marks were read on that page. If the page has marks on it, try a brighter, flatter photo.', 'err');
        return;
      }
      var card = PF.review.normalize({ questions: out.raw, notes: out.notes.filter(Boolean).join(' ') });
      var paper = {
        id: PF.store.uid('p'),
        at: new Date().toISOString(),
        subject: state.draft.subject || '',
        chapter: state.draft.chapter || '',
        pages: state.draft.pages.slice(),
        questions: [],
        raw: out.raw,
        card: card,
        mode: 'review',
        sample: false,
        warnings: [],
        failedPages: out.failed.map(function (f) { return f.page; })
      };
      state.papers.unshift(paper);
      state.activeId = paper.id;
      activePage = 0;
      save();
      renderAll();
      show('marks');
      /* Marking lands on the Marks tab, so the photo warning has to be there too, not
         only in the status line on the Paper tab. */
      if ($('markHint')) {
        $('markHint').hidden = !state.draft.photoHint;
        $('markHint').textContent = state.draft.photoHint || '';
      }

      var mistakes = 0;
      card.questions.forEach(function (q) { mistakes += q.steps.length; });
      var lost = card.summary.lost || 0;
      if (out.failed.length) {
        status('Page ' + out.failed.map(function (f) { return f.page + 1; }).join(', ') + ' could not be read (' + out.failed[0].message + ').', 'err');
      } else {
        status('Read the teacher\u2019s marks: ' + fmt(lost) + (lost === 1 ? ' mark' : ' marks') + ' lost, explained in ' + mistakes + (mistakes === 1 ? ' mistake' : ' mistakes') + '.', 'ok');
      }
    }).catch(function (err) {
      clearInterval(tick);
      btn.disabled = false;
      status(err.message || 'Reading the marks failed.', 'err');
    });
  }

  $('markBtn').addEventListener('click', function () {
    if (state.draft.mode === 'marked') { reviewPaper(this); return; }
    var qs = state.draft.questions.filter(function (q) { return (q.text || '').trim(); });
    if (!qs.length) { status('Write at least one question first. The marking has to be against something.', 'err'); return; }
    if (!state.draft.pages || !state.draft.pages.length) { status('Add a photo or a PDF of the answers, or load the sample sheet.', 'err'); return; }
    /* Two questions with one number are one question on the card, so the other is lost. */
    /* The key the marker itself uses, so "Q1" and "1" count as the same question: two
       labels that normalize to one card would still lose the second one. */
    var seenNum = Object.create(null), dupNum = null;
    qs.forEach(function (q) {
      var k = PF.mark && PF.mark.keyOf ? PF.mark.keyOf(q.number) : String(q.number || '').trim().toLowerCase();
      if (!k) return;
      if (seenNum[k]) dupNum = String(q.number).trim();
      seenNum[k] = 1;
    });
    if (dupNum) {
      status('Two questions are numbered ' + dupNum + '. Give each one its own number first, or the second will be dropped when the paper is marked.', 'err');
      return;
    }

    var key = (state.settings.apiKey || '').trim();
    var btn = this;
    btn.disabled = true;
    var declared = JSON.parse(JSON.stringify(qs));

    function done(card, wasSample, raw, failed, warnings, pageNotes) {
      var paper = {
        id: PF.store.uid('p'),
        at: new Date().toISOString(),
        subject: state.draft.subject || '',
        chapter: state.draft.chapter || '',
        pages: state.draft.pages.slice(),
        questions: declared,
        raw: raw || null,
        card: card,
        sample: !!wasSample,
        warnings: warnings || [],
        pageNotes: pageNotes || [],
        failedPages: (failed || []).map(function (f) { return f.page; })
      };
      state.papers.unshift(paper);
      state.activeId = paper.id;
      activePage = 0;
      save();
      btn.disabled = false;
      renderAll();
      show('marks');
      if (failed && failed.length) {
        status(failed.length + ' of ' + state.draft.pages.length + ' pages could not be marked (' + failed[0].message + '). The rest is marked below; press the retry button to try them again.', 'err');
      } else {
        var steps = 0;
        (card.questions || []).forEach(function (q) { steps += (q.steps || []).length; });
        if (!steps) {
          status('Nothing was found on that page. If the photo is blank, too dark or too blurry, take it again with the whole sheet in frame.', 'err');
        } else {
          status((wasSample ? 'Sample paper marked (pre-marked sheet, no key used).' : 'Marked.') +
        (state.draft.photoHint ? ' ' + state.draft.photoHint : ''), state.draft.photoHint ? 'err' : 'ok');
        }
      }
    }

    /* The sample is pre-marked, so it answers instantly with no call at all. */
    if (state.draft.sample && !PF.sample.photo && state.draft.pages.length === 1 && !key) {
      status('Marking the sample sheet…', 'busy');
      setTimeout(function () { done(PF.mark.normalize(PF.sample.card, PF.sample.questions), true, null, null); }, 350);
      return;
    }

    var t0 = Date.now();
    var tick = setInterval(function () {
      var s = Math.round((Date.now() - t0) / 1000);
      /* Past eight seconds, say once why it can be slow: a busy minute at Google can take
         half a minute, and a wait the student understands is not a wait that looks hung. */
      var slow = s >= 8 ? ' A busy minute on the free service can take half a minute, so let it finish.' : '';
      if (btn.disabled) status((state.draft.pages.length > 1 ? 'Marking page by page' : 'Reading the handwriting and marking it step by step') + '… ' + s + 's.' + slow, 'busy');
    }, 1000);
    status((key ? 'Reading the handwriting' : 'Reading the handwriting on the shared free service') + ' and marking it step by step…', 'busy');

    var list = state.draft.pages.map(function (url, i) { return { url: url, page: i }; });
    markPages(list, declared, function (n, total) {
      var secs = Math.round((Date.now() - t0) / 1000);
      status('Marking page ' + n + ' of ' + total + '… ' + secs + 's.' + (secs >= 8 ? ' A busy minute on the free service can take half a minute, so let it finish.' : ''), 'busy');
    }).then(function (out) {
      clearInterval(tick);
      if (!out.raw.length) {
        btn.disabled = false;
        var first = out.failed[0];
        status(first ? first.message : 'Nothing could be read from that sheet. Try a clearer photo.', 'err');
        return;
      }
      done(PF.mark.normalize({ questions: out.raw }, declared), false, out.raw, out.failed, out.warnings, out.pageNotes);
    }).catch(function (err) {
      clearInterval(tick);
      btn.disabled = false;
      status(err.message || 'Marking failed.', 'err');
    });
  });

  /* The same retry, for a page that was read for the teacher's marks rather than marked. */
  function retryFailedReview(p) {
    var list = p.failedPages.map(function (i) { return { url: pagesOf(p)[i], page: i }; });
    status('Reading ' + list.length + (list.length === 1 ? ' page' : ' pages') + ' again\u2026', 'busy');
    var chain = Promise.resolve(), merged = [], failedNow = [];
    list.forEach(function (item, i) {
      chain = chain.then(function () {
        status('Reading page ' + (i + 1) + ' of ' + list.length + ' again\u2026', 'busy');
        return reviewPages([item], function () {}).then(function (out) {
          mergeInto(merged, out.raw, item.page);
          failedNow = failedNow.concat(out.failed);
        });
      });
    });
    chain.then(function () {
      if (merged.length) {
        p.raw = mergeInto(p.raw || [], merged, 0);
        p.card = PF.review.normalize({ questions: p.raw, notes: p.card.notes || '' });
      }
      p.failedPages = failedNow.map(function (f) { return f.page; });
      save(); renderAll();
      status(p.failedPages.length ? 'Still could not read page ' + p.failedPages.join(', ') + '.' : 'Those pages are read now.', p.failedPages.length ? 'err' : 'ok');
    });
  }

  /* retry the pages that failed, and merge them into the same paper */
  function retryFailed() {
    var p = activePaper();
    if (!p || !p.failedPages || !p.failedPages.length) return;
    if (p.card && p.card.mode === 'review') { retryFailedReview(p); return; }
    /* Retry through the same path the marking used: the shared service when there is no key. */
    var list = p.failedPages.map(function (i) { return { url: pagesOf(p)[i], page: i }; });
    status('Retrying ' + list.length + (list.length === 1 ? ' page' : ' pages') + '…', 'busy');
    /* One page at a time, so each retried question is filed under the page it came from
       instead of every one of them landing on page 1. */
    var chain = Promise.resolve(), merged = [], failedNow = [];
    list.forEach(function (item, i) {
      chain = chain.then(function () {
        status('Retrying page ' + (i + 1) + ' of ' + list.length + '…', 'busy');
        return markPages([item], p.questions, function () {}).then(function (out) {
          mergeInto(merged, out.raw, item.page);
          failedNow = failedNow.concat(out.failed);
        });
      });
    });
    chain.then(function (out) {
      var all = { raw: merged, failed: failedNow, warnings: [] };
      if (all.raw.length) {
        p.raw = mergeInto(p.raw || [], all.raw, 0);
        p.card = PF.mark.normalize({ questions: p.raw }, p.questions);
      }
      p.warnings = (p.warnings || []).concat(all.warnings || []);
      p.pageNotes = (p.pageNotes || []).concat(all.pageNotes || []);
      p.failedPages = all.failed.map(function (f) { return f.page; });
      save(); renderAll();
      status(p.failedPages.length ? 'Still could not mark page ' + p.failedPages.join(', ') + '.' : 'Those pages are marked now.', p.failedPages.length ? 'err' : 'ok');
    });
  }

  /* ---------- marks ---------- */
  function renderAll() {
    var card = activeCard();
    $('marksEmpty').hidden = !!card;
    $('marksBody').hidden = !card;
    $('patchEmpty').hidden = !!card;
    $('patchBody').hidden = !card;
    stages();
    PF.quiz.render(state.papers);
    if (!card) return;
    renderScore();
    renderPageNav();
    renderQuestionsMarks();
    renderConcepts();
    renderReview();
    renderPatch();
    drawSheet();
  }

  function renderScore() {
    var p = activePaper();
    var s = p.card.summary;
    if (p.card.mode === 'review') { renderReviewScore(p, s); return; }
    $('scoreWorkNote').textContent = 'added up here, in the app: the model never returns these numbers';
    $('scoreAwarded').textContent = fmt(s.awarded);
    $('scoreTotal').textContent = fmt(s.total);
    $('scoreBar').style.width = Math.max(2, s.percent) + '%';
    var bits = [s.percent + '%'];
    if (s.concepts.length) bits.push(s.concepts.length + (s.concepts.length === 1 ? ' concept' : ' concepts') + ' cost you marks');
    if (p.subject) bits.push(p.subject);
    if (p.chapter) bits.push(p.chapter);
    if (p.sample) bits.push('sample sheet');
    if (pagesOf(p).length > 1) bits.push(pagesOf(p).length + ' pages');
    if (p.failedPages && p.failedPages.length && !p.partialAccepted) bits.push('partial: ' + (pagesOf(p).length - p.failedPages.length) + ' of ' + pagesOf(p).length + ' pages marked, not a final score');
    var reread = (p.card.questions || []).filter(function (q) { return q.needsReread; }).length;
    if (reread) bits.push('not final: ' + reread + (reread === 1 ? ' question was' : ' questions were') + ' not marked from the reply');
    if (p.card && p.card.handChecked) bits.push('marked by hand for the demo');
    $('scoreLine').textContent = bits.join(' · ');
    $('scoreWork').textContent = p.card.questions.map(function (q) { return fmt(q.marksAwarded); }).join(' + ')
      + ' = ' + fmt(s.awarded) + ' of ' + fmt(s.total) + '. ';
    renderSlipBar(s);

    /* The sample is a hand-checked card, and a judge should know that before comparing it
       with what the model says about the same page. */
    var handNote = $('sampleHandNote');
    if (p.card && p.card.handChecked) {
      if (!handNote) {
        handNote = h('p', 'hint small');
        handNote.id = 'sampleHandNote';
        $('scoreWork').parentNode.appendChild(handNote);
      }
      handNote.hidden = false;
      handNote.textContent = 'This is the demo sheet. Its marks were checked by hand when the sheet was written, so it is the same every time; the model marking the same page can differ by a mark or two. Mark your own page to see it mark.';
    } else if (handNote) {
      handNote.hidden = true;
    }

    renderPartial(p);

    var retry = $('retryBtn');
    if (p.failedPages && p.failedPages.length) {
      retry.hidden = false;
      retry.textContent = 'Retry ' + p.failedPages.length + (p.failedPages.length === 1 ? ' page' : ' pages') + ' that could not be marked';
    } else {
      retry.hidden = true;
    }
  }

  /* A paper a teacher marked is scored from the teacher's own numbers, which are not the
     app's to add up or to improve. */
  function renderReviewScore(p, s) {
    var known = p.card.questions.filter(function (q) { return q.marksTotal > 0; });
    $('scoreAwarded').textContent = fmt(s.awarded);
    $('scoreTotal').textContent = fmt(s.total);
    $('scoreBar').style.width = (s.total > 0 ? Math.max(2, s.percent) : 0) + '%';
    var bits = [];
    bits.push(s.total > 0 ? s.percent + '%' : 'the marks were not written on the page');
    bits.push('read from the teacher\u2019s marks');
    if (p.subject) bits.push(p.subject);
    if (p.chapter) bits.push(p.chapter);
    if (p.card.unknownTotals) bits.push(p.card.unknownTotals + (p.card.unknownTotals === 1 ? ' question' : ' questions') + ' with no total written, not counted');
    if (pagesOf(p).length > 1) bits.push(pagesOf(p).length + ' pages');
    if (p.failedPages && p.failedPages.length && !p.partialAccepted) bits.push('partial: ' + (pagesOf(p).length - p.failedPages.length) + ' of ' + pagesOf(p).length + ' pages read');
    $('scoreLine').textContent = bits.join(' \u00b7 ');
    $('scoreWork').textContent = known.length
      ? known.map(function (q) { return fmt(q.marksAwarded) + '/' + fmt(q.marksTotal); }).join(' + ') + ' = ' + fmt(s.awarded) + ' of ' + fmt(s.total) + '. '
      : '';
    $('scoreWorkNote').textContent = 'the teacher\u2019s own numbers, read off the page: nothing here is added up or invented by the app';
    renderSlipBar(s);
    var handNote = $('sampleHandNote');
    if (handNote) handNote.hidden = true;
    renderPartial(p);
    var retry = $('retryBtn');
    if (p.failedPages && p.failedPages.length) {
      retry.hidden = false;
      retry.textContent = 'Retry ' + p.failedPages.length + (p.failedPages.length === 1 ? ' page' : ' pages') + ' that could not be read';
    } else {
      retry.hidden = true;
    }
  }

  function renderPageNav() {
    var p = activePaper();
    var nav = $('pagenav');
    var pages = pagesOf(p);
    if (pages.length < 2) { nav.hidden = true; return; }
    nav.hidden = false;
    nav.innerHTML = '';
    var prev = h('button', 'ghost small', '←');
    prev.disabled = activePage === 0;
    prev.addEventListener('click', function () { activePage = Math.max(0, activePage - 1); renderAll(); });
    var next = h('button', 'ghost small', '→');
    next.disabled = activePage === pages.length - 1;
    next.addEventListener('click', function () { activePage = Math.min(pages.length - 1, activePage + 1); renderAll(); });
    nav.appendChild(prev);
    nav.appendChild(h('span', 'pagelabel', 'Page ' + (activePage + 1) + ' of ' + pages.length));
    nav.appendChild(next);
  }

  var LABEL = { correct: 'kept', partial: 'part', wrong: 'lost', missing: 'not seen' };

  function setActive(num) {
    if (activeQ === num) return;
    activeQ = num;
    Array.prototype.forEach.call(document.querySelectorAll('#qmarks .qcard'), function (c) {
      c.classList.toggle('hl', !!num && c.dataset.q === num);
    });
    if (!activeCard()) return;
    drawSheet();
  }

  function renderQuestionsMarks() {
    var wrap = $('qmarks');
    wrap.innerHTML = '';
    var p = activePaper();
    if (p.warnings && p.warnings.length) {
      var warn = h('div', 'card warncard');
      warn.appendChild(h('h2', null, 'Marked twice, and the two disagreed'));
      warn.appendChild(h('p', 'hint', 'The sheet was marked a second time because the first reply did not add up: ' + p.warnings.join(' · ') + '. What is below is the second reply, so read these marks a little more carefully, or press Mark again.'));
      wrap.appendChild(warn);
    }
    if (p.pageNotes && p.pageNotes.length) {
      var left = h('div', 'card warncard');
      left.appendChild(h('h2', null, 'A page was left out'));
      left.appendChild(h('p', 'hint', p.pageNotes.join(' ') + ' A page with nothing on it is usually the cover or a page you did not answer, so it does not change the marks. If that page does have answers on it, photograph it again and press Mark.'));
      wrap.appendChild(left);
    }
    p.card.questions.forEach(function (q) {
      var card = h('div', 'qcard');
      card.dataset.q = String(q.number);
      card.classList.toggle('hl', activeQ && String(q.number) === String(activeQ));
      card.addEventListener('mouseenter', function () { setActive(String(q.number)); });
      card.addEventListener('mouseleave', function () { setActive(null); });
      card.addEventListener('click', function () { setActive(String(q.number)); });
      var head = h('h3');
      head.appendChild(document.createTextNode(q.number));
      if (pagesOf(p).length > 1) head.appendChild(h('span', 'qpage', 'page ' + ((q.page || 0) + 1)));
      head.appendChild(h('span', 'qscore', fmt(q.marksAwarded) + ' / ' + fmt(q.marksTotal)));
      card.appendChild(head);
      if (q.text) card.appendChild(h('p', 'hint small', q.text));
      var list = h('ul', 'steps');
      if (q.needsReread) {
        list.appendChild(h('li', 'step', 'The reply gave this question more marks than it is worth, so its marks were refused. Press Mark again to mark it.'));
      }
      if (!q.steps.length) {
        /* Three different things, and only one of them is a failure to read the page. A
           question the teacher gave full marks is the answer being right, not missing. */
        var reviewMode = !!(p.card && p.card.mode === 'review');
        var full = q.marksTotal > 0 && fmt(q.marksAwarded) === fmt(q.marksTotal);
        var line;
        if (full) line = 'Full marks: nothing was deducted for this question.';
        else if (reviewMode) line = 'The teacher took ' + fmt(q.marksTotal - q.marksAwarded) + ' off this question, and what they took it off for could not be read from the page.';
        else line = 'No answer for this question was found on the sheet.';
        list.appendChild(h('li', 'step', line));
      }
      q.steps.forEach(function (s) {
        var li = h('li', 'step');
        li.appendChild(h('span', 'verdict v-' + s.verdict, LABEL[s.verdict] || s.verdict));
        var body = h('div', 'steptext');
        body.appendChild(document.createTextNode(s.text || s.label));
        body.appendChild(h('span', 'concept', s.concept + (s.note ? ' · ' + s.note : '')));
        if (s.fix) body.appendChild(h('span', 'fixline', 'How to do it: ' + s.fix));
        li.appendChild(body);

        if (p.card.mode === 'review') {
          /* The teacher's marks are the teacher's: there is no number here for a student to edit. */
          li.appendChild(h('span', 'stepmarks', s.marksTotal > 0 ? ('\u2212' + fmt(s.marksTotal)) : ''));
          list.appendChild(li);
          return;
        }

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

  function summaryText() {
    var p = activePaper(), s = p && p.card && p.card.summary;
    if (!s) return '';
    var lines = [];
    lines.push('Paper Forge — ' + [p.subject, p.chapter].filter(Boolean).join(', '));
    lines.push('Score: ' + fmt(s.awarded) + '/' + fmt(s.total) + ' (' + s.percent + '%)');
    var lost = (s.slips || 0) + (s.gaps || 0);
    if (lost) {
      lines.push('Marks lost: ' + fmt(lost) + ' — ' + fmt(s.slips || 0) + (s.slips === 1 ? ' slip' : ' slips') + ', ' + fmt(s.gaps || 0) + (s.gaps === 1 ? ' concept gap' : ' concept gaps'));
      var top = s.concepts[0];
      if (top) lines.push('Fix first: ' + top.name + ' (' + fmt(top.lost) + ' marks)');
      var next = s.concepts[1];
      if (next) lines.push('Then: ' + next.name + ' (' + fmt(next.lost) + ' marks)');
    } else {
      lines.push('No marks lost.');
    }
    if (p.failedPages && p.failedPages.length) {
      lines.push('Note: ' + (pagesOf(p).length - p.failedPages.length) + ' of ' + pagesOf(p).length + ' pages marked; page ' + p.failedPages.map(function (i) { return i + 1; }).join(', ') + ' was not marked.');
    }
    lines.push('Plan: ' + (lastPlan ? lastPlan.days.length + ' sittings over ' + lastPlan.horizon + ' days, ' + lastPlan.totalMinutes + ' minutes' : 'not built yet'));
    return lines.join('\n');
  }

  function copySummary() {
    var text = summaryText();
    var note = $('copyNote');
    function ok() { note.hidden = false; setTimeout(function () { note.hidden = true; }, 2600); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); ok(); } catch (e) { /* nothing else to do */ }
      ta.remove();
    }
  }

  /* A total that is missing pages must never look like a final score. */
  function renderPartial(p) {
    var card = $('partialCard');
    var failed = p.failedPages || [];
    var total = pagesOf(p).length || 1;
    if (!failed.length) { card.hidden = true; return; }
    card.hidden = false;
    var marked = total - failed.length;
    var pages = failed.map(function (i) { return i + 1; }).join(', ');
    $('partialHead').textContent = p.partialAccepted ? 'Partial result, accepted by you' : 'Not every page was marked';
    $('partialLine').textContent = p.partialAccepted
      ? 'You accepted a partial result: ' + marked + ' of ' + total + ' pages marked, page ' + pages + ' missing. The totals below are for the pages that were marked only.'
      : marked + ' of ' + total + ' pages were marked. Page ' + pages + ' could not be marked, so this is not a final score yet. Retry those pages, or accept a partial result knowing the total covers only ' + marked + ' of ' + total + ' pages.';
    $('partialRetry').hidden = false;
    $('partialAccept').hidden = !!p.partialAccepted;
    $('scoreAwarded').textContent = fmt(s0(p)) + (p.partialAccepted ? '' : '*');
  }

  function s0(p) { return p.card.summary.awarded; }

  function renderSlipBar(sum) {
    var wrap = $('slipWrap');
    var lost = (sum.slips || 0) + (sum.gaps || 0);
    if (!lost) { wrap.hidden = true; return; }
    wrap.hidden = false;
    var pctSlip = Math.round(((sum.slips || 0) / lost) * 100);
    $('slipPart').style.width = pctSlip + '%';
    $('gapPart').style.width = (100 - pctSlip) + '%';
    var bits = [];
    bits.push(fmt(lost) + (lost === 1 ? ' mark lost' : ' marks lost') + ': ');
    bits.push(fmt(sum.slips || 0) + (sum.slips === 1 ? ' slip' : ' slips'));
    bits.push(', ' + fmt(sum.gaps || 0) + (sum.gaps === 1 ? ' concept gap' : ' concept gaps'));
    var line = $('slipLine');
    line.innerHTML = '';
    line.appendChild(document.createTextNode(bits.join('')));
    line.appendChild(document.createTextNode(' · '));
    var k1 = document.createElement('span'); k1.className = 'slipkey sl'; line.appendChild(k1);
    line.appendChild(document.createTextNode('a slip is a habit, fix it'));
    line.appendChild(document.createTextNode(' · '));
    var k2 = document.createElement('span'); k2.className = 'slipkey gp'; line.appendChild(k2);
    line.appendChild(document.createTextNode('a gap means relearn it'));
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

  /* ---------- what the teacher marked, explained ---------- */
  /* The list a student actually reads: per mistake, what it is, why it is wrong and how to do
     that step. Only the deductions the teacher marked appear here. */
  function renderReview() {
    var box = $('reviewCard');
    var p = activePaper();
    var card = p && p.card;
    if (!card || card.mode !== 'review') { box.hidden = true; return; }
    box.hidden = false;
    var list = $('reviewList');
    list.innerHTML = '';
    var shown = 0, lost = 0;

    card.questions.forEach(function (q) {
      var rows = q.steps.filter(function (s) { return s.verdict !== 'correct' && s.marksTotal > 0; });
      if (!rows.length) return;
      var block = h('div', 'mistakeq');
      var head = h('h3');
      head.appendChild(document.createTextNode(q.number));
      var qlost = 0;
      rows.forEach(function (s) { qlost += (s.marksTotal - s.marksAwarded); });
      head.appendChild(h('span', 'qlost', '\u2212' + fmt(qlost) + (q.marksTotal > 0 ? ' of ' + fmt(q.marksTotal) : '')));
      block.appendChild(head);
      if (q.text) block.appendChild(h('p', 'hint small', q.text));

      rows.forEach(function (s) {
        shown++;
        lost += (s.marksTotal - s.marksAwarded);
        var row = h('div', 'mistake');
        var what = h('p', 'what');
        what.appendChild(h('b', null, 'What went wrong'));
        what.appendChild(h('span', null, s.text || s.label || 'This step'));
        row.appendChild(what);
        var why = h('p', 'why');
        why.appendChild(h('b', null, 'Why it is wrong'));
        why.appendChild(h('span', null, s.note || 'The teacher did not write why. Ask which step cost the mark.'));
        row.appendChild(why);
        var fix = h('p', 'fix');
        fix.appendChild(h('b', null, 'How to do it'));
        fix.appendChild(h('span', null, s.fix || 'Ask your teacher for the correct step here.'));
        row.appendChild(fix);
        row.appendChild(h('p', 'hint small', s.concept + ' \u00b7 ' + (s.kind === 'slip' ? 'a slip, a habit to fix' : 'a gap, relearn it') + ' \u00b7 \u2212' + fmt(s.marksTotal)));
        block.appendChild(row);
      });
      list.appendChild(block);
    });

    if (!shown) {
      list.appendChild(h('p', 'hint', 'The teacher took nothing off the answers that could be read, so there is nothing to explain.'));
      $('reviewLine').textContent = '';
      return;
    }
    var bits = [shown + (shown === 1 ? ' mistake' : ' mistakes') + ' explained', fmt(lost) + (lost === 1 ? ' mark' : ' marks') + ' lost'];
    if (card.unknownTotals) bits.push(card.unknownTotals + (card.unknownTotals === 1 ? ' question' : ' questions') + ' with no total written on the page');
    $('reviewLine').textContent = bits.join(' \u00b7 ') + '. Nothing the teacher did not mark is in this list.';
  }

  /* ---------- the red pen ---------- */
  function drawSheet() {
    var p = activePaper();
    var canvas = $('sheet');
    var ctx = canvas.getContext('2d');
    var pages = pagesOf(p);
    if (!pages.length) { canvas.width = 10; canvas.height = 10; return; }
    if (activePage >= pages.length) activePage = 0;
    var img = new Image();
    img.onload = function () {
      var maxW = 1400;
      var scale = Math.min(1, maxW / img.naturalWidth);
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      if ($('redpen').checked) redPen(ctx, canvas.width, canvas.height, p.card, activePage, canvas.clientWidth);
    };
    img.onerror = function () { ctx.clearRect(0, 0, canvas.width, canvas.height); };
    img.src = pages[activePage];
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

  var hitBoxes = [];
  var activeQ = null;

  function redPen(ctx, W, H, card, page, shownWidth) {
    hitBoxes = [];
    var unit = W / 900;
    /* The canvas is drawn at image resolution and then scaled down to fit the screen, so a
       font sized only in image pixels is tiny on a phone. Ask for a legible size in screen
       pixels and convert, keeping the image-relative size as the floor. */
    var shown = shownWidth || W;
    var cssScale = shown / W;
    ctx.save();
    ctx.strokeStyle = 'rgba(191,58,43,0.85)';
    ctx.fillStyle = 'rgba(191,58,43,0.95)';
    ctx.lineWidth = Math.max(1.6, 2 * unit);
    ctx.lineJoin = 'round';

    card.questions.forEach(function (q) {
      if (!q.box) return;
      if ((q.page || 0) !== page) return;
      var x = q.box.x * W, y = q.box.y * H, w = q.box.w * W, hh = q.box.h * H;
      var lost = Math.round((q.marksTotal - q.marksAwarded) * 10) / 10;
      hitBoxes.push({ x: x, y: y, w: w, h: hh, q: q, lost: lost });

      var on = activeQ && String(q.number) === String(activeQ);
      ctx.save();
      ctx.translate(x + w / 2, y + hh / 2);
      ctx.rotate(-0.006);
      roundRect(ctx, -w / 2, -hh / 2, w, hh, 10 * unit);
      if (on) {
        ctx.fillStyle = 'rgba(191,58,43,0.10)';
        ctx.fill();
        ctx.lineWidth = Math.max(3, 4.4 * unit);
      }
      ctx.stroke();
      ctx.restore();
      ctx.lineWidth = Math.max(1.6, 2 * unit);

      var fs = Math.max(Math.round(21 * unit), Math.min(Math.round(13 / (cssScale || 1)), Math.round(H * 0.05)));
      ctx.font = 'italic 600 ' + fs + 'px "Segoe Script","Bradley Hand","Comic Sans MS",cursive';
      ctx.textAlign = 'right';
      var label = lost > 0 ? '−' + fmt(lost) : '✓';
      ctx.fillText(label, x + w - 6 * unit, y + fs + 2 * unit);

      /* On a narrow screen the sheet is drawn at a quarter of its size, so a written reason
         would either be unreadable or collide with the next question. There the mark stays on
         the page and the reason is one tap away, in the box's own tooltip and the list below. */
      if (lost > 0 && cssScale >= 0.5) {
        var why = '';
        for (var i = 0; i < q.steps.length; i++) {
          if (q.steps[i].verdict !== 'correct') { why = q.steps[i].concept; break; }
        }
        if (why) {
          var fs2 = Math.max(Math.round(15 * unit), Math.min(Math.round(10.5 / (cssScale || 1)), Math.round(H * 0.04)));
          ctx.font = 'italic ' + fs2 + 'px "Segoe Script","Bradley Hand","Comic Sans MS",cursive';
          ctx.textAlign = 'left';
          ctx.globalAlpha = 0.9;
          ctx.fillText(why, x + 4 * unit, Math.min(H - 6 * unit, y + hh + fs2 + 4 * unit));
        }
      }
    });
    ctx.restore();
  }

  /* ---------- the plan, on paper or as a file ---------- */
  function planMarkdown() {
    var p = activePaper(), card = activeCard();
    if (!p || !card || !lastPlan) return '';
    var lines = [];
    lines.push('# Paper Forge patch — ' + [p.subject, p.chapter].filter(Boolean).join(', '));
    lines.push('');
    lines.push('Score: **' + card.summary.awarded + ' / ' + card.summary.total + '** (' + card.summary.percent + '%)');
    lines.push('Made on ' + new Date().toISOString().slice(0, 10) + ', runway ' + lastPlan.horizon + ' days, ' + lastPlan.totalMinutes + ' minutes in all.');
    if (p.failedPages && p.failedPages.length) {
      lines.push('');
      lines.push('> ' + (pagesOf(p).length - p.failedPages.length) + ' of ' + pagesOf(p).length + ' pages were marked. Page ' + p.failedPages.map(function (i) { return i + 1; }).join(', ') + ' could not be marked, so these marks cover the marked pages only.');
    }
    lines.push('');
    lines.push('## What cost you marks');
    if (!card.summary.concepts.length) lines.push('Nothing: no marks were lost.');
    card.summary.concepts.forEach(function (c) {
      lines.push('- **' + c.name + '** — ' + c.lost + ' of ' + c.total + ' marks, in ' + c.questions.join(', '));
    });
    lines.push('');
    lines.push('## The plan');
    lastPlan.days.forEach(function (d) {
      lines.push('');
      lines.push('### ' + d.label + ' — ' + d.weekday + ' ' + d.date + ' (' + d.minutes + ' min)');
      d.tasks.forEach(function (t) {
        lines.push('- [ ] **' + t.concept + '** · ' + t.actionTitle + ' (' + t.minutes + ' min) — ' + t.text);
      });
    });
    lines.push('');
    lines.push('## Error log');
    var all = [];
    card.questions.forEach(function (q) {
      q.steps.forEach(function (s) { if (s.verdict !== 'correct') all.push({ q: q, s: s }); });
    });
    function group(title, kind) {
      var rows = all.filter(function (r) { return (kind === 'slip') === (r.s.kind === 'slip'); });
      if (!rows.length) return;
      lines.push('');
      lines.push('### ' + title);
      rows.forEach(function (r) {
        lines.push('- **' + r.q.number + ' ' + r.s.label + '** (' + r.s.marksAwarded + '/' + r.s.marksTotal + ', ' + r.s.concept + '): ' + (r.s.note || r.s.text || '') + (r.s.fix ? ' How to do it: ' + r.s.fix : ''));
      });
    }
    group('Slips — habits to fix', 'slip');
    group('Gaps — relearn these', 'gap');
    lines.push('');
    lines.push('— Paper Forge, made in the browser. Nothing here left it except the page images you chose to mark or import.');
    return lines.join('\n');
  }

  $('copySummary').addEventListener('click', copySummary);
  $('printPlan').addEventListener('click', function () { window.print(); });
  $('savePlan').addEventListener('click', function () {
    var md = planMarkdown();
    if (!md) return;
    var p = activePaper();
    var name = 'paper-forge-patch' + (p && p.subject ? '-' + String(p.subject).toLowerCase().replace(/[^a-z0-9]+/g, '-') : '') + '.md';
    var blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  $('redpen').addEventListener('change', drawSheet);

  /* Hover or tap a red box: the reason, tied to the scheme step that lost the mark. */
  function reasonFor(q, lost) {
    var s = null;
    for (var i = 0; i < q.steps.length; i++) {
      if (q.steps[i].verdict !== 'correct') { s = q.steps[i]; break; }
    }
    if (!s) s = q.steps[0] || null;
    var head = 'Q' + String(q.number).replace(/^Q/i, '') + ' · ' +
      (lost > 0 ? '−' + fmt(lost) + ' of ' + fmt(q.marksTotal) : 'full marks');
    var body = s ? ((s.label ? s.label + ': ' : '') + (s.note || s.text || s.concept)) : 'No steps on this one.';
    return { head: head, body: body };
  }

  function showTip(clientX, clientY) {
    var canvas = $('sheet');
    var rect = canvas.getBoundingClientRect();
    var scaleX = canvas.width / rect.width;
    var scaleY = canvas.height / rect.height;
    var px = (clientX - rect.left) * scaleX;
    var py = (clientY - rect.top) * scaleY;
    var hit = null;
    for (var i = 0; i < hitBoxes.length; i++) {
      var b = hitBoxes[i];
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) { hit = b; break; }
    }
    var tip = $('boxTip');
    if (!hit) { tip.hidden = true; setActive(null); return; }
    setActive(String(hit.q.number));
    var r = reasonFor(hit.q, hit.lost);
    tip.innerHTML = '';
    var h = document.createElement('b');
    h.textContent = r.head;
    tip.appendChild(h);
    tip.appendChild(document.createTextNode(r.body));
    tip.hidden = false;
    var wrap = $('canvaswrap');
    var room = (wrap ? wrap.clientWidth : rect.width) - 16;
    tip.style.maxWidth = Math.max(160, room) + 'px';
    var tipW = tip.offsetWidth || Math.min(300, room);
    var left = Math.min(Math.max(8, hit.x / scaleX + 12), Math.max(8, (wrap ? wrap.clientWidth : rect.width) - tipW - 8));
    var below = (hit.y + hit.h) / scaleY + 8;
    var top = (below + 90 < rect.height) ? below : Math.max(8, hit.y / scaleY - 86);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  $('sheet').addEventListener('mousemove', function (e) { showTip(e.clientX, e.clientY); });
  $('sheet').addEventListener('mouseleave', function () { $('boxTip').hidden = true; });
  $('sheet').addEventListener('click', function (e) { showTip(e.clientX, e.clientY); });
  $('sheet').addEventListener('touchstart', function (e) {
    var t = e.touches && e.touches[0];
    if (t) showTip(t.clientX, t.clientY);
  }, { passive: true });

  /* ---------- the patch ---------- */
  var lastPlan = null;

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

    lastPlan = plan;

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

  $('retryBtn').addEventListener('click', retryFailed);
  $('partialRetry').addEventListener('click', retryFailed);
  $('partialAccept').addEventListener('click', function () {
    var p = activePaper();
    if (!p) return;
    p.partialAccepted = true;
    save(); renderAll();
    status('Partial result accepted. The total covers the pages that were marked.', 'ok');
  });

  /* Marking can vary a little between runs. This runs it again on the same pages. */
  $('remarkBtn').addEventListener('click', function () {
    var p = activePaper();
    if (!p) return;
    if (p.card && p.card.mode === 'review') {
      var btn2 = this;
      var pages2 = pagesOf(p);
      var list2 = pages2.map(function (url, i) { return { url: url, page: i }; });
      btn2.disabled = true;
      status('Reading the page again\u2026', 'busy');
      reviewPages(list2, function (n, total) { status('Reading page ' + n + ' of ' + total + ' again\u2026', 'busy'); }).then(function (out) {
        btn2.disabled = false;
        if (!out.raw.length) {
          status(out.failed.length && out.failed[0].message ? out.failed[0].message : 'Nothing could be read this time. The marks are unchanged.', 'err');
          return;
        }
        p.raw = out.raw;
        p.card = PF.review.normalize({ questions: out.raw, notes: out.notes.filter(Boolean).join(' ') });
        p.failedPages = out.failed.map(function (f) { return f.page; });
        save(); renderAll();
        status('Read again. Same page, a second look at the teacher\u2019s marks.', 'ok');
      }).catch(function (err) {
        btn2.disabled = false;
        status(err.message || 'Reading the page again failed.', 'err');
      });
      return;
    }
    var pages = pagesOf(p);
    var list = pages.map(function (url, i) { return { url: url, page: i }; });
    var btn = this;
    btn.disabled = true;
    status('Marking again…', 'busy');
    markPages(list, p.questions, function (n, total) {
      status('Marking again: page ' + n + ' of ' + total + '…', 'busy');
    }).then(function (out) {
      btn.disabled = false;
      if (!out.raw.length) {
        /* Say what actually happened: a service that failed is not a page that could not
           be read, and the student should not photograph the same page again for nothing. */
        var why = out.failed.length && out.failed[0].message ? out.failed[0].message : 'Nothing could be read this time. The marks are unchanged.';
        status(why, 'err');
        return;
      }
      p.raw = out.raw;
      p.card = PF.mark.normalize({ questions: out.raw }, p.questions);
      p.warnings = out.warnings || [];
      p.pageNotes = out.pageNotes || [];
      p.failedPages = out.failed.map(function (f) { return f.page; });
      save(); renderAll();
      status('Marked again. Same paper, a second opinion.', 'ok');
    }).catch(function (err) {
      btn.disabled = false;
      status(err.message || 'Marking again failed.', 'err');
    });
  });

  /* ---------- start ---------- */
  PF.quiz.wire();
  $('howBtn').addEventListener('click', function () { var d = $('how'); if (d && d.showModal) d.showModal(); });
  $('howClose').addEventListener('click', function () { var d = $('how'); if (d) d.close(); });
  $('how').addEventListener('click', function (e) { if (e.target === this) this.close(); });
  $('subject').value = state.draft.subject || '';
  $('chapter').value = state.draft.chapter || '';
  if (state.draft.pages && state.draft.pages.length) {
    $('thumb').hidden = false;
    $('drop').hidden = true;
    $('preview').src = state.draft.pages[0];
    $('imgBadge').textContent = state.draft.pages.length > 1
      ? ('PDF · ' + state.draft.pages.length + ' pages')
      : (state.draft.pageName || 'Photo');
  }
  applyMode();
  probeMarkedMode();
  renderQuestions();
  renderAll();
  if (state.draft.sample) $('sampleNote').hidden = false;

  /* index.html#sample opens with the sample paper already marked, for a quick look. */
  if (location.hash === '#sample') {
    if (!activePaper()) {
      loadSample();
      /* Load the sample and press mark in the same turn: the sheet is pre-marked, so this
         needs no network and cannot lose a race with a timer and leave the demo on an empty
         Paper tab. */
      $('markBtn').click();
    } else {
      /* A returning visitor already has a paper: #sample should still land on the marks,
         which is what the link promises. */
      show('marks');
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
