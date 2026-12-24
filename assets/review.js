/* Paper Forge — the second way in: a page the teacher has already marked.
 *
 * There is no scheme to type here. The teacher's marks on the page are the scheme: the app
 * reads them, explains every deduction the teacher made, and says how to do that step
 * correctly. It never marks the page again and never invents a fault the teacher did not
 * mark, and it never writes the answer out for the student.
 *
 * Kept in its own file so the mark-with-a-scheme path in extract.js and mark.js is untouched:
 * this module only calls PF.mark.keyOf / normalizeBox / summarize, which it does not change.
 */
(function (root) {
  'use strict';

  var ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
  var PROXY = 'https://paper-forge-proxy.vercel.app';

  function num(v, fallback) { var n = Number(v); return isFinite(n) ? n : fallback; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function round1(n) { return Math.round(n * 10) / 10; }

  /* Same text as reviewPrompt() in the proxy's lib/core.js. If you change one, change both. */
  function buildReviewPrompt(opts) {
    var head = [
      'You are an experienced CBSE examiner looking at one page of a student\'s answer sheet that their teacher has already marked by hand.',
      'The pen marks on the page are the teacher\'s: ticks, crosses, minus marks such as -1 or -1/2, totals such as 5/10 in the margin, and short remarks. Read those marks.',
      'Your job is not to mark the paper. Your job is to explain the marks the teacher has already taken off.',
      opts.subject ? 'Subject: ' + opts.subject + '.' : '',
      opts.chapter ? 'Chapter: ' + opts.chapter + '.' : '',
      opts.pageNote ? opts.pageNote : '',
      'Return JSON only, in exactly this shape:',
      '{"questions":[{"number":"Q1","text":"the question this answer belongs to, short","marksAwarded":3,"marksTotal":5,"box":{"x":0.08,"y":0.22,"w":0.84,"h":0.12},"steps":[{"label":"Step 1","text":"the student\'s own line that the teacher marked wrong","verdict":"wrong|partial","marksAwarded":0,"marksTotal":1,"concept":"the sub-topic this step tests","kind":"slip|gap","note":"why it is wrong, one or two sentences","fix":"how to do it correctly, one or two sentences"}]}],"notes":"one line on this page overall"}',
      'Rules:',
      '- Return every question on the page, including the ones the teacher gave full marks: those carry their marks and an empty steps list, so the score adds up to the whole page. Explain only the marks the teacher took off; never add a fault the teacher did not mark, and never re-mark the page.',
    '- If the teacher wrote or circled a total for the page (for example 7/11), the questions you return must add up to it.',
      '- marksAwarded and marksTotal are the teacher\'s own numbers read off the page: 5 and 10 from "5/10", or 3 and 4 from a "-1" beside a question printed as 4 marks. If a question\'s total is not written anywhere on the page, set marksTotal to 0 rather than guessing it.',
      '- One step per deduction the teacher marked, not one per line of working. A single "-1" is one step worth 1 mark.',
      '- In each step, marksTotal is the size of that deduction and marksAwarded is 0. The steps of a question must add up to exactly marksTotal minus marksAwarded for that question.',
      '- "text" is what the student actually wrote at that step, copied as closely as the handwriting allows. If the teacher crossed out or underlined one line, that line is the step.',
      '- "note" says why the teacher\'s mark is right: what is wrong with that step, in plain words a Class 9 student can use. Never write "the teacher marked it wrong"; say what is wrong.',
      '- "fix" says how to do that step correctly: the rule, the formula or the order of operations, in one or two sentences. Show the correct method rather than the final answer, and do not write out the whole solution for the student.',
      '- "kind": "slip" is a habit (a sign dropped, a unit missing, a number miscopied, arithmetic with the right method); "gap" is knowledge (the wrong formula, a missing definition, a method that does not apply).',
      '- "concept" is the idea the step tests, at most 4 words, lowercase, and the same label for the same idea: "sign convention", "parallel combination".',
      '- "box" is the rectangle around that question\'s whole answer on this page, in fractions of the image width and height (0 to 1, from the top left). Tight around that answer, not the whole page.',
      '- If a number or a mark is genuinely unreadable, do not guess it: say in that step\'s note what could not be read.',
      '- If the page carries no teacher\'s marks at all, return {"questions":[],"notes":"no teacher\'s marks are visible on this page"}.',
      '- If the page is too dark, blurred or angled to read the marks, return {"questions":[],"notes":"the marks could not be read: say what is wrong with the photo"}.'
    ];
    return head.filter(function (l) { return l !== ''; }).join('\n');
  }

  function asDataUrl(src) {
    if (!src) return Promise.resolve('');
    if (/^data:/i.test(src)) return Promise.resolve(src);
    return fetch(src).then(function (r) {
      if (!r.ok) throw new Error('That image could not be read.');
      return r.blob();
    }).then(function (blob) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () { resolve(String(fr.result)); };
        fr.onerror = function () { reject(new Error('That image could not be read.')); };
        fr.readAsDataURL(blob);
      });
    });
  }

  function dataUrlToParts(dataUrl) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl || '');
    if (!m) return null;
    return { mime_type: m[1], data: m[2] };
  }

  function parseJson(text) {
    return root.PF.extract.parseJson(text);
  }

  /* The shared service holds the key, so a student never needs one. Same retry rule as the
     marking path: a server-side failure gets one more attempt, a client error does not. */
  function callProxy(payload) {
    function attempt(n) {
      return fetch(PROXY + '/api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(payload)
      }).then(function (res) {
        return res.text().then(function (raw) {
          var j = null;
          try { j = JSON.parse(raw); } catch (e) { j = null; }
          if (!j) {
            var cut = new Error(res.status === 413
              ? 'That photo is too large for the free service. A smaller photo usually fixes it.'
              : res.status === 429
                ? 'The free service is busy right now.'
                : res.status >= 400 && res.status < 500
                  ? 'The service refused that request (' + res.status + ').'
                  : 'The free service was cut off before it answered.');
            cut.status = res.status >= 400 ? res.status : 502;
            throw cut;
          }
          if (!res.ok || j.ok === false) {
            var e = new Error((j && j.error) || 'service');
            e.status = res.status;
            throw e;
          }
          return j.data;
        });
      }, function () {
        var e = new Error('offline');
        e.status = 0;
        throw e;
      }).catch(function (err) {
        var again = n === 0 && (err.status === 502 || err.status === 503 || err.status === 0);
        if (!again) throw err;
        return new Promise(function (r) { setTimeout(r, 1500); }).then(function () { return attempt(1); });
      });
    }
    return attempt(0);
  }

  function proxyError(err) {
    if (err && err.status === 429) {
      return (err.message && err.message.length > 40)
        ? err.message
        : 'The free reading service is busy right now. Press "Load the sample sheet" to see the whole flow in one click, or add your own free key in settings.';
    }
    if (err && err.status === 413) return 'That image is too big for the free service. Try a smaller photo.';
    if (err && err.status === 415) return 'The service takes JPEG or PNG photos only.';
    if (err && err.status === 404) return 'This mode needs the newest version of the reading service, and the app could not find it. Press "Mark the paper" in the other mode for now, and tell Paper Forge.';
    if (err && err.status === 0) return 'Could not reach the reading service. Check the connection, or add your own free key in settings.';
    if (err && (err.status === 502 || err.status === 504) && err.message && err.message.length > 30) return err.message;
    return 'The reading service could not answer. Try again in a moment, or add your own free key in settings.';
  }

  function friendlyError(status, body) {
    var msg = '';
    try {
      var j = JSON.parse(body);
      msg = (j.error && (j.error.message || j.error.status)) || '';
    } catch (e) { msg = String(body || '').slice(0, 200); }
    if (status === 400 && /API key/i.test(msg)) return 'That key was not accepted. Check it is a Gemini API key from Google AI Studio.';
    if (status === 403) return 'Google refused the request: ' + (msg || 'the key may not have the Gemini API enabled.');
    if (status === 429) return 'Your own key has hit Google\'s free limit for now. Wait a minute and press again, or use the shared service.';
    if (status === 404) return 'That model name was not found on this key. Try gemini-2.0-flash.';
    return 'The model call failed (' + status + '). ' + (msg || '');
  }

  /* A deterministic check before any of this reaches the screen: the teacher's numbers and
     the deductions the model reports have to agree. */
  function validateReply(raw) {
    var problems = [];
    var qs = (raw && Array.isArray(raw.questions)) ? raw.questions : [];
    var seen = {};
    qs.forEach(function (q) {
      var k = root.PF.mark.keyOf(q.number);
      if (seen[k]) problems.push('question ' + q.number + ' appears twice');
      seen[k] = true;
      var total = Number(q.marksTotal) || 0;
      var got = Number(q.marksAwarded) || 0;
      if (total > 0 && got > total + 0.001) problems.push('question ' + q.number + ' gives ' + got + ' marks out of ' + total);
      var steps = Array.isArray(q.steps) ? q.steps : [];
      var deductions = steps.reduce(function (a, s) { return a + (Number(s.marksTotal) || 0); }, 0);
      if (total > 0 && Math.abs(deductions - Math.max(0, total - got)) > 0.001) {
        problems.push('question ' + q.number + ' has ' + deductions + ' marks of deductions but the teacher took off ' + round1(total - got));
      }
    });
    return problems;
  }

  function normalizeStep(s, i) {
    var total = Math.max(0, num(s.marksTotal, 0));
    var awarded = clamp(num(s.marksAwarded, 0), 0, total);
    var claimed = String(s.verdict || '').toLowerCase();
    var verdict;
    if (claimed === 'partial' && awarded > 0) verdict = 'partial';
    else if (total > 0 && awarded >= total) verdict = 'correct';
    else verdict = 'wrong';
    return {
      id: 's' + (i + 1),
      label: String(s.label || ('Deduction ' + (i + 1))).slice(0, 40),
      text: String(s.text || '').slice(0, 600),
      verdict: verdict,
      marksAwarded: round1(awarded),
      marksTotal: round1(total),
      concept: String(s.concept || '').trim().slice(0, 60) || 'Unlabelled',
      kind: String(s.kind || '').toLowerCase() === 'slip' ? 'slip' : 'gap',
      note: String(s.note || '').slice(0, 400),
      fix: String(s.fix || '').slice(0, 400)
    };
  }

  /* The teacher took marks off and wrote nothing to explain it: that is said plainly rather
     than filled in with a guess, and it is said once, in the same list as the explained ones. */
  function unexplainedStep(marks) {
    return {
      id: 'sx',
      label: 'Marked down',
      text: '',
      verdict: 'wrong',
      marksAwarded: 0,
      marksTotal: round1(marks),
      concept: 'not explained on the page',
      kind: 'gap',
      note: 'The teacher took ' + round1(marks) + ' off here and did not write why. Ask which step cost it.',
      fix: 'Take this answer to your teacher and ask which step cost the ' + round1(marks) + '.'
    };
  }

  function normalizeQuestion(q, i) {
    var total = round1(Math.max(0, num(q.marksTotal, 0)));
    var got = Math.max(0, num(q.marksAwarded, 0));
    var awarded = total > 0 ? round1(clamp(got, 0, total)) : round1(got);
    var steps = (Array.isArray(q.steps) ? q.steps : []).map(normalizeStep);

    if (total > 0 && awarded < total) {
      var gap = round1(total - awarded);
      var explained = round1(steps.reduce(function (a, s) { return a + s.marksTotal; }, 0));
      if (!steps.length) {
        steps.push(unexplainedStep(gap));
      } else if (explained + 0.001 < gap) {
        var rest = round1(gap - explained);
        if (rest > 0) steps.push(unexplainedStep(rest));
      }
    }

    return {
      id: 'q' + (i + 1),
      number: String(q.number || ('Q' + (i + 1))).slice(0, 12),
      text: String(q.text || '').slice(0, 800),
      marksAwarded: awarded,
      marksTotal: total,
      box: root.PF.mark.normalizeBox(q.box),
      page: Math.max(0, Math.round(num(q.page, 0))),
      steps: steps,
      /* The teacher's own marks, not the model's: the app never re-adds these from the steps. */
      teacher: true
    };
  }

  function normalize(raw) {
    var qs = ((raw && Array.isArray(raw.questions)) ? raw.questions : []).map(normalizeQuestion);

    /* Two entries for the same question are one question: keep the one with more explained. */
    var seen = {}, deduped = [];
    qs.forEach(function (q) {
      var k = root.PF.mark.keyOf(q.number);
      if (!seen[k]) { seen[k] = q; deduped.push(q); return; }
      if ((q.steps || []).length > (seen[k].steps || []).length) {
        deduped[deduped.indexOf(seen[k])] = q;
        seen[k] = q;
      }
    });
    qs = deduped;

    var all = root.PF.mark.summarize(qs);
    var known = qs.filter(function (q) { return q.marksTotal > 0; });
    var card = {
      questions: qs,
      notes: String((raw && raw.notes) || '').slice(0, 600),
      mode: 'review',
      handChecked: false,
      unknownTotals: qs.length - known.length
    };

    /* The score comes only from the questions whose total the teacher wrote on the page. A
       question with no total is still explained; it is just not counted in the score. */
    if (known.length && known.length < qs.length) {
      var scored = root.PF.mark.summarize(known);
      all.awarded = scored.awarded;
      all.total = scored.total;
      all.percent = scored.percent;
      all.lost = scored.lost;
      all.slips = scored.slips;
      all.gaps = scored.gaps;
    }
    card.summary = all;
    return card;
  }

  function reviewWith(opts, key, imageUrl) {
    var model = opts.model || 'gemini-flash-lite-latest';

    function askGemini(note) {
      var parts = [{ text: buildReviewPrompt(opts) + (note ? '\n\n' + note : '') }];
      var img = dataUrlToParts(imageUrl);
      if (img) parts.push({ inline_data: img });
      var gc = { temperature: 0, responseMimeType: 'application/json' };
      if (/^gemini-2\./.test(model)) gc.thinkingConfig = { thinkingBudget: 0 };
      var body = { contents: [{ role: 'user', parts: parts }], generationConfig: gc };
      var url = ENDPOINT + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 120000) : null;
      function call(b) {
        return fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(b),
          signal: ctrl ? ctrl.signal : undefined
        }).then(function (res) {
          if (res.ok) return res.json();
          return res.text().then(function (t) { var e = new Error('http'); e.status = res.status; e.body = t; throw e; });
        });
      }
      return call(body).catch(function (err) {
        if (err && err.status === 400 && body.generationConfig.thinkingConfig) {
          var b2 = JSON.parse(JSON.stringify(body));
          delete b2.generationConfig.thinkingConfig;
          return call(b2);
        }
        throw err;
      }).then(function (json) {
        if (timer) clearTimeout(timer);
        var cand = (json.candidates || [])[0] || {};
        var text = ((cand.content || {}).parts || []).filter(function (p) { return p.text; }).map(function (p) { return p.text; }).join('');
        if (!text) {
          var why = (json.promptFeedback && json.promptFeedback.blockReason) || cand.finishReason || 'empty response';
          throw new Error('The model returned nothing usable (' + why + '). Try a clearer photo.');
        }
        var raw = parseJson(text);
        if (!raw) throw new Error('The model did not return JSON. Press again.');
        return raw;
      }, function (err) {
        if (timer) clearTimeout(timer);
        if (err && err.name === 'AbortError') throw new Error('The model took longer than two minutes. Try a smaller photo, or the faster model.');
        if (err && err.status) throw new Error(friendlyError(err.status, err.body));
        throw new Error('Could not reach Google. Check the connection and try again.');
      });
    }

    function ask(note) {
      if (key) return askGemini(note);
      return callProxy({
        image: imageUrl,
        subject: opts.subject || '',
        chapter: opts.chapter || '',
        pageNote: opts.pageNote || '',
        fixNote: note || ''
      }).catch(function (err) { throw new Error(proxyError(err)); });
    }

    return ask('').then(function (first) {
      var problems = validateReply(first);
      if (!problems.length) return { raw: first, problems: [] };
      return ask('Your previous reply had these problems: ' + problems.join('; ') + '. Correct them and return the whole JSON again.')
        .then(function (second) {
          return { raw: second, problems: validateReply(second) };
        }, function () {
          return { raw: first, problems: problems };
        });
    }).then(function (out) {
      var card = normalize(out.raw);
      card.warnings = out.problems;
      return card;
    });
  }

  /** review({imageDataUrl, apiKey, model, subject, chapter, pageNote}) -> card */
  function review(opts) {
    var key = (opts.apiKey || '').trim();
    return asDataUrl(opts.imageDataUrl).then(function (url) { return reviewWith(opts, key, url); });
  }

  root.PF = root.PF || {};
  root.PF.review = {
    run: review,
    normalize: normalize,
    validateReply: validateReply,
    buildReviewPrompt: buildReviewPrompt
  };
})(typeof window !== 'undefined' ? window : globalThis);
