/* Paper Forge — stage 1 and 2: read the handwriting, mark it against the scheme.
   One call to a free-tier Gemini key. No key, no server, no account. */
(function (root) {
  'use strict';

  var ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
  /* The shared service. It holds one key, so a student never needs one. */
  var PROXY = 'https://paper-forge-proxy.vercel.app';

  function schemeText(q) {
    var lines = [];
    lines.push('Question ' + q.number + ' (' + q.marks + ' marks): ' + q.text);
    if (q.scheme && q.scheme.trim()) {
      lines.push('Marking scheme, as the teacher splits it:');
      lines.push(q.scheme.trim());
    } else {
      lines.push('No scheme given. Split the marks the way a CBSE examiner would: each distinct step, formula or result worth its own marks.');
    }
    return lines.join('\n');
  }

  function buildPrompt(opts) {
    var head = [
      'You are an experienced CBSE examiner marking a student\'s handwritten answer sheet.',
      'Mark strictly against the scheme given. Award step marks, method marks and the final-answer mark the way a CBSE examiner would, including marks for a correct method that ends in an arithmetic slip.',
      opts.subject ? 'Subject: ' + opts.subject + '.' : '',
      opts.chapter ? 'Chapter: ' + opts.chapter + '.' : '',
      '',
      opts.pageNote ? opts.pageNote : '',
      'The paper:',
      opts.questions.map(schemeText).join('\n\n'),
      '',
      'Return JSON only, in exactly this shape:',
      '{"questions":[{"number":"Q1","text":"the question, short","box":{"x":0.08,"y":0.22,"w":0.84,"h":0.12},',
      '"steps":[{"label":"Step 1","text":"what the student actually wrote for this step, briefly","verdict":"correct|partial|wrong|missing",',
      '"marksAwarded":1,"marksTotal":1,"concept":"the sub-topic this step tests","kind":"slip|gap","note":"one short sentence on why the mark was kept or lost"}]}],"notes":"one line on the paper overall"}',
      '',
      'Rules:',
      '- Read the handwriting. If a word is genuinely illegible, say so in that step\'s note rather than guessing a different number.',
      '- The box is the answer and nothing else. Start it below the question line and end it before the next question begins: never let a box cover the question text or another answer. If the student crossed out working, leave the crossed-out part outside the box unless the answer they kept runs through it.',
      '- Mark only what is visible in this image. If a question\'s answer is not in this image at all, leave that question out of your reply entirely: do not guess a box for it and do not score it. If part of an answer is visible but cut off, mark what is there and say so in the note.',
      '- Never invent steps that are not in the scheme. Every step you return must be one of the scheme\'s steps.',
      '- Judge only what the scheme asks for. If a step asks for a statement or a definition, a correct statement earns the mark; do not withhold it because the student also left out a further idea the scheme did not ask for.',
      '- A step earns its marks only when the answer visibly contains what the scheme requires: the same result, the same statement, the same rule. A crossed-out answer is not an answer. If the writing is unclear, award only what is visibly there and say what was unclear in the note. Never award a mark on a guess: giving the student the benefit of the doubt is exactly how a wrong answer ends up scoring full marks.',
      '- "kind" separates two different failures, and the student is told which one it is. "slip" is a habit: a sign dropped, a unit missing, a number misread or miscopied, an arithmetic slip with the right method. "gap" is knowledge: the wrong formula, a missing theorem or definition, a proof that cannot be completed, a method that does not apply to this question. If the step was correct, use the kind it would have been had it gone wrong.',
      '- Judge the physics, not the phrasing. A correct idea written in other words earns its marks, a valid alternative method earns full marks even when it is not the one in the scheme, and an equation that states the relation the scheme asks for satisfies a statement mark. Never withhold a mark because the student wrote it differently, more briefly, or in a different order.',
      '- When a scheme asks for a statement and the student writes the equation that states it together with its condition, that is the statement: award the statement mark. Do not ask for the same idea twice in words and in symbols.',
      '- 0 <= marksAwarded <= marksTotal for every step.',
      '- "concept" is the idea the step tests, in at most 4 words, lowercase: "stretching a wire", "parallel combination", "sign convention". Reuse the exact same label for every step that tests the same idea, and never name a step instead of an idea: no "substitution factor", "final answer", "equivalent resistance" or "formula". A whole question should usually produce one concept, two at most.',
      '- "box" is the rectangle around the student\'s whole answer to that question in the image, in fractions of the image width and height (0 to 1, x and y from the top-left). Be as tight as you can; it is used to draw on the photo.',
      '- "text" on each step is the student\'s own working, not your explanation.'
    ];
    return head.filter(function (l) { return l !== ''; }).join('\n');
  }


  /* The sample sheet is a file in the repo, not a data URL. Read it into one before the
     call, or the model would be asked to mark a paper it was never shown. */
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

  function friendlyError(status, body) {
    var msg = '';
    try {
      var j = JSON.parse(body);
      msg = (j.error && (j.error.message || j.error.status)) || '';
    } catch (e) { msg = String(body || '').slice(0, 200); }
    if (status === 400 && /API key/i.test(msg)) return 'That key was not accepted. Check it is a Gemini API key from Google AI Studio.';
    if (status === 403) return 'Google refused the request: ' + (msg || 'the key may not have the Gemini API enabled.');
    if (status === 429) return 'Your own key has hit Google\'s free limit for now. Wait a minute and press mark again, or press "Load the sample sheet" to keep looking around.';
    if (status === 404) return 'That model name was not found on this key. Try gemini-2.0-flash.';
    return 'The model call failed (' + status + '). ' + (msg || '');
  }

  function parseJson(text) {
    var t = String(text || '').trim();
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    try { return JSON.parse(t); } catch (e) { /* fall through */ }
    var a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try { return JSON.parse(t.slice(a, b + 1)); } catch (e2) { /* fall through */ }
    }
    return null;
  }

  function dataUrlToParts(dataUrl) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl || '');
    if (!m) return null;
    return { mime_type: m[1], data: m[2] };
  }

  /**
   * run({imageDataUrl, questions, apiKey, model, subject, chapter})
   * Resolves to the normalised scorecard. Rejects with an Error whose message is safe to show.
   */
  /* A deterministic check on the model's reply, before any of it reaches the scorecard.
     Returns a list of problems; an empty list means the reply is usable. */
  function validateReply(raw, opts) {
    var problems = [];
    var qs = (raw && Array.isArray(raw.questions)) ? raw.questions : [];
    var declared = opts.questions || [];
    if (!qs.length) {
      return opts.partial ? [] : ['no questions were returned'];
    }
    var declaredByKey = {};
    declared.forEach(function (d) { declaredByKey[root.PF.mark.keyOf(d.number)] = d; });

    var seen = {};
    qs.forEach(function (q) {
      var k = root.PF.mark.keyOf(q.number);
      if (seen[k]) problems.push('question ' + q.number + ' appears twice');
      seen[k] = true;
      if (declared.length && !declaredByKey[k]) problems.push('question ' + q.number + ' is not one of the paper\'s questions');
    });

    /* A question whose answer is not on the page is left out on purpose (the prompt says so),
       and normalize() puts it back at zero. Asking again for it costs a call and produces a
       disagreement that is not one. */

    /* A split that does not add up is not a reason to spend another call: fitTotals() in
       mark.js rescales it to the marks the student typed, deterministically, and says so on
       the card. Retrying here only doubled the wait and the quota for every page. */
    return problems;
  }

  function callProxy(op, payload) {
    /* text/plain keeps this a CORS "simple request": no preflight, which some
       hosts answer with their own 404 before the function ever sees it. */
    /* One call from here. The service already retries upstream inside its own deadline,
       up to three attempts with a fallback model, so a second layer here would turn one
       mark into six upstream calls exactly when the quota is under strain. If this call
       fails, the student gets the plain reason and the retry button, and the sample works. */
    function attempt() {
      return fetch(PROXY + op, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(payload)
      }).then(function (res) {
        return res.text().then(function (raw) {
          var j = null;
          try { j = JSON.parse(raw); } catch (e) { j = null; }
          /* The status decides what happened, not the body. A 429 is a rate limit even when
             it arrives as the host's own page with no JSON at all, and it must never be
             reported as the student's photo being unreadable. */
          if (res.status === 429) {
            var lim = new Error((j && j.error) || 'rate limited');
            lim.status = 429;
            lim.scope = j && j.scope;
            throw lim;
          }
          if (!j) {
            /* The host answered with its own page instead of ours, which means the function
               was cut off before it could answer. That is a service failure, not a bug in
               the app, and it must not surface as a JSON parse error to a student. */
            var cut = new Error(res.status === 413
              ? 'That photo is too large for the free service. A smaller photo usually fixes it.'
              : res.status === 429
                ? 'The free service is busy right now.'
                : res.status >= 400 && res.status < 500
                  ? 'The service refused that request (' + res.status + ').'
                  : 'The free service was cut off before it answered.');
            /* Keep a client error as itself: a 413 or a 429 must not be replayed as a 502. */
            cut.status = res.status >= 400 ? res.status : 502;
            throw cut;
          }
          if (!res.ok || j.ok === false) {
            var e = new Error((j && j.error) || 'service');
            e.status = res.status;
            e.scope = j && j.scope;
            throw e;
          }
          return j.data;
        });
      }, function () {
        var e = new Error('offline');
        e.status = 0;
        throw e;
      });
    }
    return attempt();
  }

  function proxyError(err) {
    if (err && err.status === 429) {
      /* Say which limit it was and how long it lasts. "Busy right now" leaves a student
         guessing whether to press again in a minute or come back tomorrow. */
      var s = err.scope;
      if (s === 'hour') return 'This browser has marked all the pages one person can mark in an hour on the free service. It frees up as the hour rolls on, so wait a few minutes and press mark again. The sample sheet marks itself in the meantime.';
      if (s === 'day') return 'This browser has marked all the pages one person can mark in a day on the free service. It resets after midnight, so press mark again tomorrow, or add your own free key in settings. The sample sheet works in the meantime.';
      if (s === 'global') return 'The free service has marked all the pages it can for everyone today. It resets after midnight, so press mark again tomorrow, or add your own free key in settings. The sample sheet works in the meantime.';
      /* No scope in the reply: say the most common one plainly rather than "busy". */
      return 'This browser has marked all the pages one person can mark in an hour on the free service. It frees up as the hour rolls on, so wait a few minutes and press mark again. The sample sheet marks itself in the meantime.';
    }
    if (err && err.status === 413) return 'That image is too big for the free service. Try a smaller photo.';
    if (err && err.status === 415) return 'The service takes JPEG or PNG photos only.';
    /* A failed fetch hides the real status from us, so do not claim the connection is at
       fault and never suggest the photo is. Say both plausible causes and what to do. */
    if (err && err.status === 0) return 'The marking service did not answer, which is usually a busy minute or a dropped connection. Press mark again in a moment, or load the sample sheet to see the app working, or add your own free key in settings.';
    /* The service writes its own advice for a timeout or a refusal, and it is better than
       anything written here: pass it through when it is a real sentence. */
    if (err && (err.status === 502 || err.status === 503 || err.status === 504) && err.message && err.message.length > 30) return err.message;
    /* Say what it usually is and what to do, rather than only that it failed. */
    return 'The marking service could not answer this time, which is usually a busy minute on the free service. Press mark again in a moment, or load the sample sheet to see the whole flow, or add your own free key in settings.';
  }

  function callApi(url, body, ctrl) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (res.ok) return res.json();
      return res.text().then(function (t) {
        var e = new Error('http');
        e.status = res.status;
        e.body = t;
        throw e;
      });
    });
  }

  function withoutThinking(body) {
    var b = JSON.parse(JSON.stringify(body));
    if (b.generationConfig) delete b.generationConfig.thinkingConfig;
    return b;
  }

  /**
   * run({imageDataUrl, questions, apiKey, model, subject, chapter})
   * Resolves to the normalised scorecard. Rejects with an Error whose message is safe to show.
   */
  function run(opts) {
    var key = (opts.apiKey || '').trim();
    if (!opts.questions || !opts.questions.length) return Promise.reject(new Error('Add at least one question first.'));
    return asDataUrl(opts.imageDataUrl).then(function (url) { return runWith(opts, key, url); });
  }

  function runWith(opts, key, imageUrl) {
    var parts = [{ text: buildPrompt(opts) }];
    var img = imageUrl ? dataUrlToParts(imageUrl) : null;
    if (img) parts.push({ inline_data: img });
    else parts.push({ text: 'No photo was supplied. Mark from the written answers in the scheme text only, and set every box to null.' });

    var model = opts.model || 'gemini-flash-lite-latest';

    var gc = { temperature: 0, responseMimeType: 'application/json' };
    /* The 2.x models think by default and take a budget of zero; the later ones reject that field. */
    if (/^gemini-2\./.test(model)) gc.thinkingConfig = { thinkingBudget: 0 };

    var body = {
      contents: [{ role: 'user', parts: parts }],
      generationConfig: gc
    };
    var url = ENDPOINT + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);

    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 120000) : null;
    function clear() { if (timer) clearTimeout(timer); }

    /* Some models reject thinkingConfig. If the only complaint is the request shape, ask again without it. */
    function attempt(b) {
      return callApi(url, b, ctrl).catch(function (err) {
        if (err && err.status === 400 && b.generationConfig && b.generationConfig.thinkingConfig) {
          return callApi(url, withoutThinking(b), ctrl);
        }
        throw err;
      });
    }

    function ask(note) {
      if (!key) {
        return callProxy('/api/mark', {
          image: opts.imageDataUrl,
          questions: opts.questions,
          subject: opts.subject,
          chapter: opts.chapter,
          pageNote: opts.pageNote || '',
          fixNote: note || ''
        }).catch(function (err) { throw new Error(proxyError(err)); });
      }
      var b = body;
      if (note) {
        b = JSON.parse(JSON.stringify(body));
        b.contents[0].parts[0].text += '\n\n' + note;
      }
      return attempt(b).then(function (json) {
        var cand = (json.candidates || [])[0] || {};
        var textParts = ((cand.content || {}).parts || []).filter(function (p) { return p.text; });
        var text = textParts.map(function (p) { return p.text; }).join('');
        if (!text) {
          var why = (json.promptFeedback && json.promptFeedback.blockReason) || cand.finishReason || 'empty response';
          throw new Error('The model returned nothing usable (' + why + '). Try a clearer photo.');
        }
        var raw = parseJson(text);
        if (!raw) throw new Error('The model did not return JSON. Press mark again.');
        return raw;
      });
    }

    return ask('').then(function (first) {
      var problems = validateReply(first, opts);
      if (!problems.length) return { raw: first, problems: [] };
      /* One retry, told exactly what was wrong. After that the reply stands, flagged. */
      return ask('Your previous reply had these problems: ' + problems.join('; ')
        + '. Correct them and return the whole JSON again.').then(function (second) {
        return { raw: second, problems: validateReply(second, opts) };
      }, function () {
        return { raw: first, problems: problems };
      });
    }).then(function (out) {
      clear();
      var card = root.PF.mark.normalize(out.raw, opts.partial ? null : opts.questions);
      if (opts.partial) {
        card.questions = card.questions.filter(function (q) {
          return q.steps.some(function (st) { return st.verdict !== 'missing'; });
        });
        card.summary = root.PF.mark.summarize(card.questions);
        card.warnings = out.problems;
        /* One page of a longer paper with nothing on it is not a failure. */
        if (!card.questions.length) return card;
      }
      if (!card.questions.length) throw new Error('The model returned no questions. Check the question list and try again.');
      card.warnings = out.problems;
      return card;
    }, function (err) {
      clear();
      if (err && err.name === 'AbortError') throw new Error('The model took longer than two minutes. Try a smaller photo, or the faster model.');
      if (err && err.status) {
        var e2 = new Error(proxyError(err));
        e2.status = err.status;
        e2.scope = err.scope;
        throw e2;
      }
      throw new Error(err && err.message ? err.message : 'Could not reach Google. Check the connection and try again.');
    });
  }

  function buildSchemePrompt() {
    return [
      'You are reading an exam question paper, and its marking scheme if the page has one.',
      'Return JSON only, in exactly this shape:',
      '{"questions":[{"number":"Q1","text":"the question as printed","marks":2,"scheme":"how the marks split, one line per step, e.g. 1 mark: statement. 1 mark: formula."}]}',
      '',
      'Rules:',
      '- Copy the question text as printed. Keep it to one or two sentences; drop the sub-parts into the scheme lines.',
      '- marks is the number printed for that question. If no number is printed, count the marks the scheme adds up to.',
      '- scheme is the marking scheme for that question if the paper shows one, one line per step, each line starting with the marks it carries.',
      '- If the page shows questions but no scheme, leave scheme as an empty string.',
      '- If a question number is printed, keep it exactly.',
      '- Do not invent questions that are not on the page.'
    ].join('\n');
  }


  /* One new question on a sub-topic, for the practice tab. Falls back to the
     student's own question if the service cannot answer. */
  function practiceQuestion(opts) {
    var payload = {
      topic: String(opts.topic || '').slice(0, 120),
      subject: String(opts.subject || '').slice(0, 60),
      chapter: String(opts.chapter || '').slice(0, 80),
      marks: Math.max(1, Math.min(6, Math.round(Number(opts.marks) || 2))),
      avoid: String(opts.avoid || '').slice(0, 400)
    };
    var key = (opts.apiKey || '').trim();
    if (!key) {
      return fetch(PROXY + '/api/practice', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(payload)
      }).then(function (res) {
        return res.json().then(function (j) {
          if (!res.ok || !j || j.ok === false) { var e = new Error((j && j.error) || 'service'); e.status = res.status; throw e; }
          return j.data;
        });
      }, function () { var e = new Error('offline'); e.status = 0; throw e; });
    }
    /* Own key: the same prompt, straight to the model. */
    var prompt = [
      'You are a CBSE examiner writing one practice question.',
      'Sub-topic: ' + payload.topic + '.',
      payload.subject ? 'Subject: ' + payload.subject + '.' : '',
      payload.chapter ? 'Chapter: ' + payload.chapter + '.' : '',
      'It is worth ' + payload.marks + ' marks.',
      payload.avoid ? 'The student has already seen this question, so do not repeat it: ' + payload.avoid : '',
      'Return JSON only: {"text":"the question","marks":' + payload.marks + ',"scheme":"one line per step, each starting with the marks it carries"}',
      'Test the same sub-topic, keep it answerable in ' + Math.round(payload.marks * 1.5) + ' minutes, and make the scheme add up to exactly ' + payload.marks + ' marks.'
    ].filter(Boolean).join('\n');
    var model = opts.model || 'gemini-flash-lite-latest';
    var gc = { temperature: 0.4, responseMimeType: 'application/json' };
    if (/^gemini-2\./.test(model)) gc.thinkingConfig = { thinkingBudget: 0 };
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 45000) : null;
    return callApi(ENDPOINT + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: gc
    }, ctrl).then(function (json) {
      if (timer) clearTimeout(timer);
      var cand = (json.candidates || [])[0] || {};
      var out = ((cand.content || {}).parts || []).filter(function (p) { return p.text; }).map(function (p) { return p.text; }).join('');
      var parsed = parseJson(out);
      if (!parsed) throw new Error('The practice question could not be read.');
      return parsed;
    });
  }

  /** extractScheme({imageDataUrl, apiKey, model}) -> [{number, text, marks, scheme}] */
  function extractScheme(opts) {
    var key = (opts.apiKey || '').trim();
    if (!key) {
      return callProxy('/api/scheme', { image: opts.imageDataUrl }).then(function (data) {
        var qs = (data && Array.isArray(data.questions)) ? data.questions : [];
        return qs.map(function (q, i) {
          return {
            number: String(q.number || ('Q' + (i + 1))).slice(0, 12),
            text: String(q.text || '').slice(0, 800),
            marks: Math.max(1, Math.round(Number(q.marks) || 1)),
            scheme: String(q.scheme || '').slice(0, 1500)
          };
        }).filter(function (q) { return q.text; });
      }).catch(function (err) { throw new Error(proxyError(err)); });
    }
    return asDataUrl(opts.imageDataUrl).then(function (url) { return schemeWith(opts, key, url); });
  }

  function schemeWith(opts, key, imageUrl) {
    var img = dataUrlToParts(imageUrl);
    if (!img) return Promise.reject(new Error('That page could not be read as an image.'));

    var model = opts.model || 'gemini-flash-lite-latest';
    var gc = { temperature: 0, responseMimeType: 'application/json' };
    if (/^gemini-2\./.test(model)) gc.thinkingConfig = { thinkingBudget: 0 };
    var body = {
      contents: [{ role: 'user', parts: [{ text: buildSchemePrompt() }, { inline_data: img }] }],
      generationConfig: gc
    };
    var url = ENDPOINT + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 120000) : null;

    function attempt(b) {
      return callApi(url, b, ctrl).catch(function (err) {
        if (err && err.status === 400 && b.generationConfig && b.generationConfig.thinkingConfig) {
          return callApi(url, withoutThinking(b), ctrl);
        }
        throw err;
      });
    }

    return attempt(body).then(function (json) {
      if (timer) clearTimeout(timer);
      var cand = (json.candidates || [])[0] || {};
      var text = ((cand.content || {}).parts || []).filter(function (p) { return p.text; }).map(function (p) { return p.text; }).join('');
      var raw = parseJson(text);
      if (!raw || !Array.isArray(raw.questions)) throw new Error('The page could not be read as a question paper.');
      return raw.questions.map(function (q, i) {
        return {
          number: String(q.number || ('Q' + (i + 1))).slice(0, 12),
          text: String(q.text || '').slice(0, 800),
          marks: Math.max(1, Math.round(Number(q.marks) || 1)),
          scheme: String(q.scheme || '').slice(0, 1500)
        };
      }).filter(function (q) { return q.text; });
    }, function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('That page took too long. Try again.');
      if (err && err.status) throw new Error(friendlyError(err.status, err.body));
      throw new Error('Could not reach Google. Check the connection and try again.');
    });
  }

  root.PF = root.PF || {};
  root.PF.extract = {
    run: run, buildPrompt: buildPrompt, parseJson: parseJson, validateReply: validateReply,
    extractScheme: extractScheme, practiceQuestion: practiceQuestion, buildSchemePrompt: buildSchemePrompt
  };
})(typeof window !== 'undefined' ? window : globalThis);
