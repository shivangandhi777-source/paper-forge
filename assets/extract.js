/* Paper Forge — stage 1 and 2: read the handwriting, mark it against the scheme.
   One call to a free-tier Gemini key. No key, no server, no account. */
(function (root) {
  'use strict';

  var ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';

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
      '"marksAwarded":1,"marksTotal":1,"concept":"the sub-topic this step tests","note":"one short sentence on why the mark was kept or lost"}]}],"notes":"one line on the paper overall"}',
      '',
      'Rules:',
      '- Read the handwriting. If a word is genuinely illegible, say so in that step\'s note rather than guessing a different number.',
      '- Mark only what is visible in this image. If a question\'s answer is not in this image at all, leave that question out of your reply entirely: do not guess a box for it and do not score it. If part of an answer is visible but cut off, mark what is there and say so in the note.',
      '- Never invent steps that are not in the scheme. Every step you return must be one of the scheme\'s steps.',
      '- Judge only what the scheme asks for. If a step asks for a statement or a definition, a correct statement earns the mark; do not withhold it because the student also left out a further idea the scheme did not ask for.',
      '- Be fair before you are strict. A step the student got right earns its marks.',
      '- 0 <= marksAwarded <= marksTotal for every step.',
      '- "concept" is the idea the step tests, in at most 4 words, lowercase: "stretching a wire", "parallel combination", "sign convention". Reuse the exact same label for every step that tests the same idea, and never name a step instead of an idea: no "substitution factor", "final answer", "equivalent resistance" or "formula". A whole question should usually produce one concept, two at most.',
      '- "box" is the rectangle around the student\'s whole answer to that question in the image, in fractions of the image width and height (0 to 1, x and y from the top-left). Be as tight as you can; it is used to draw on the photo.',
      '- "text" on each step is the student\'s own working, not your explanation.'
    ];
    return head.filter(function (l) { return l !== ''; }).join('\n');
  }

  function friendlyError(status, body) {
    var msg = '';
    try {
      var j = JSON.parse(body);
      msg = (j.error && (j.error.message || j.error.status)) || '';
    } catch (e) { msg = String(body || '').slice(0, 200); }
    if (status === 400 && /API key/i.test(msg)) return 'That key was not accepted. Check it is a Gemini API key from Google AI Studio.';
    if (status === 403) return 'Google refused the request: ' + (msg || 'the key may not have the Gemini API enabled.');
    if (status === 429) return 'Free-tier limit hit for now. Wait a minute and press mark again.';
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
    if (!key) return Promise.reject(new Error('No API key. Add one, or load the sample sheet to try the flow.'));
    if (!opts.questions || !opts.questions.length) return Promise.reject(new Error('Add at least one question first.'));

    var parts = [{ text: buildPrompt(opts) }];
    var img = opts.imageDataUrl ? dataUrlToParts(opts.imageDataUrl) : null;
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

    return attempt(body).then(function (json) {
      clear();
      var cand = (json.candidates || [])[0] || {};
      var textParts = ((cand.content || {}).parts || []).filter(function (p) { return p.text; });
      var text = textParts.map(function (p) { return p.text; }).join('');
      if (!text) {
        var why = (json.promptFeedback && json.promptFeedback.blockReason) || cand.finishReason || 'empty response';
        throw new Error('The model returned nothing usable (' + why + '). Try a clearer photo.');
      }
      var raw = parseJson(text);
      if (!raw) throw new Error('The model did not return JSON. Press mark again.');
      var card = root.PF.mark.normalize(raw, opts.partial ? null : opts.questions);
      if (opts.partial) {
        card.questions = card.questions.filter(function (q) {
          return q.steps.some(function (st) { return st.verdict !== 'missing'; });
        });
        card.summary = root.PF.mark.summarize(card.questions);
      }
      if (!card.questions.length) {
        /* One page of a longer paper with nothing on it is not a failure. */
        if (opts.partial) return card;
        throw new Error('The model returned no questions. Check the question list and try again.');
      }
      return card;
    }, function (err) {
      clear();
      if (err && err.name === 'AbortError') throw new Error('The model took longer than two minutes. Try a smaller photo, or the faster model.');
      if (err && err.status) throw new Error(friendlyError(err.status, err.body));
      throw new Error('Could not reach Google. Check the connection and try again.');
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

  /** extractScheme({imageDataUrl, apiKey, model}) -> [{number, text, marks, scheme}] */
  function extractScheme(opts) {
    var key = (opts.apiKey || '').trim();
    if (!key) return Promise.reject(new Error('Add your key first: reading a question paper is a model call too.'));
    var img = dataUrlToParts(opts.imageDataUrl);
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
    run: run, buildPrompt: buildPrompt, parseJson: parseJson,
    extractScheme: extractScheme, buildSchemePrompt: buildSchemePrompt
  };
})(typeof window !== 'undefined' ? window : globalThis);
