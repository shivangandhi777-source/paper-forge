/* Paper Forge — the sample paper.
   Synthetic sheet, made for this repo (tools/gen_sample.py), so the whole flow
   runs with no key. The rectangles are measured off the page, not guessed. */
(function (root) {
  'use strict';

  var BOXES = {
    Q1: { x: 0.0871, y: 0.2356, w: 0.85, h: 0.1 },
    Q2: { x: 0.0871, y: 0.4151, w: 0.85, h: 0.1 },
    Q3: { x: 0.0871, y: 0.5945, w: 0.85, h: 0.0664 },
    Q4: { x: 0.0871, y: 0.7171, w: 0.85, h: 0.0966 },
    Q5: { x: 0.0871, y: 0.8932, w: 0.85, h: 0.0397 }
  };

  /* When a real photographed sheet is in the repo, point this at it and the sample
     becomes that photo. The generated sheet stays as the fallback, so #sample never breaks.
     photoCard is filled in from the model's own reply on that photo. */
  var PHOTO = null;          // e.g. 'samples/sample-photo.jpg'
  var PHOTO_CARD = null;     // the marked card the model returned for that photo

  var questions = [
    {
      number: 'Q1', marks: 2,
      text: "State Ohm's law and write its mathematical form.",
      scheme: '1 mark: statement, including constant temperature. 1 mark: V = IR.'
    },
    {
      number: 'Q2', marks: 3,
      text: 'A wire of resistance 12 ohm is stretched uniformly to three times its original length. Find its new resistance.',
      scheme: '1 mark: volume constant, so R is proportional to L squared. 1 mark: substitution, factor of 9. 1 mark: answer, 108 ohm.'
    },
    {
      number: 'Q3', marks: 2,
      text: 'Two resistors of 4 ohm and 6 ohm are connected in parallel. Find their equivalent resistance.',
      scheme: '1 mark: 1/R = 1/4 + 1/6. 1 mark: answer, 2.4 ohm.'
    },
    {
      number: 'Q4', marks: 3,
      text: "State Kirchhoff's junction rule and write it in mathematical form.",
      scheme: '1 mark: statement, charge conservation at a junction. 1 mark: sum of currents in equals sum out. 1 mark: sign convention stated as a sum equal to zero.'
    },
    {
      number: 'Q5', marks: 1,
      text: 'A resistor of 5 ohm carries a current of 2 A. Find the potential difference across it.',
      scheme: '1 mark: V = IR and the answer with its unit, 10 V.'
    }
  ];

  var card = {
    /* Hand-checked when the sheet was written, so the demo is the same every time. The model
       marking the same page can differ by a mark or two; this card is not its output. */
    handChecked: true,
    notes: 'Checked by hand when this demo sheet was written, not written by the model. Q1 is clean, Q5 is the one careless mark. In Q2 the right answer was written, crossed out, and replaced with the wrong one: 12 x 9 became 12 x 3. Q3 uses the series rule on a parallel circuit, and only the formula is worth a mark. Q4 loses the sign-convention mark: the line stops at "sign convention ...".',
    questions: [
      {
        number: 'Q1', box: BOXES.Q1,
        steps: [
          { label: 'Statement', text: 'At constant temperature the current through a conductor is directly proportional to the p.d. across it.', verdict: 'correct', marksAwarded: 1, marksTotal: 1, kind: 'gap', concept: "ohm's law", note: 'Complete, and the constant-temperature condition is there.' },
          { label: 'Form', text: 'V = I R', verdict: 'correct', marksAwarded: 1, marksTotal: 1, kind: 'gap', concept: "ohm's law", note: 'Correct form.' }
        ]
      },
      {
        number: 'Q2', box: BOXES.Q2,
        steps: [
          { label: 'Relation', text: 'Says volume stays the same, so R is proportional to L.', verdict: 'partial', marksAwarded: 0.5, marksTotal: 1, kind: 'gap', concept: 'stretching a wire', note: 'Knows the volume matters, but with volume fixed R goes as L squared, not L.' },
          { label: 'Substitution', text: 'New R = 12 x 3', verdict: 'wrong', marksAwarded: 0, marksTotal: 1, kind: 'gap', concept: 'stretching a wire', note: 'The factor is 9, not 3.' },
          { label: 'Answer', text: '36 ohm', verdict: 'wrong', marksAwarded: 0, marksTotal: 1, kind: 'gap', concept: 'stretching a wire', note: 'Follows from the wrong factor. 108 ohm was the mark.' }
        ]
      },
      {
        number: 'Q3', box: BOXES.Q3,
        steps: [
          { label: 'Method', text: 'Adds the two resistances: 4 + 6.', verdict: 'wrong', marksAwarded: 0, marksTotal: 1, kind: 'gap', concept: 'parallel combination', note: 'That is the series rule, used on a parallel circuit.' },
          { label: 'Answer', text: '10, with no unit', verdict: 'wrong', marksAwarded: 0, marksTotal: 1, kind: 'slip', concept: 'parallel combination', note: 'Two marks gone twice over: the wrong rule, and the answer left without its unit. A potential difference or a resistance is never a bare number.' }
        ]
      },
      {
        number: 'Q4', box: BOXES.Q4,
        steps: [
          { label: 'Statement', text: 'Total current entering a junction equals the total current leaving it.', verdict: 'correct', marksAwarded: 1, marksTotal: 1, kind: 'gap', concept: "kirchhoff's junction rule", note: 'Correct, and it names the conservation idea.' },
          { label: 'Form', text: 'Sum I(in) = Sum I(out)', verdict: 'correct', marksAwarded: 1, marksTotal: 1, kind: 'slip', concept: "kirchhoff's junction rule", note: 'Correct form.' },
          { label: 'Sign convention', text: 'Takes entering as positive.', verdict: 'partial', marksAwarded: 0.5, marksTotal: 1, kind: 'gap', concept: 'sign convention', note: 'The idea is right, but the convention belongs in an equation equal to zero: say which sign entering carries in that sum.' }
        ]
      },
      {
        number: 'Q5', box: BOXES.Q5,
        steps: [
          { label: 'Answer', text: 'V = 5 x 2 = 10', verdict: 'wrong', marksAwarded: 0, marksTotal: 1, kind: 'slip', concept: "ohm's law", note: 'Right arithmetic, no unit. A potential difference is 10 V, and the unit carries the mark.' }
        ]
      }
    ]
  };

  root.PF = root.PF || {};
  root.PF.sample = {
    subject: 'Physics',
    chapter: 'Current Electricity',
    image: PHOTO || 'samples/sample-answer-sheet.png',
    generated: 'samples/sample-answer-sheet.png',
    photo: PHOTO,
    photoCard: PHOTO_CARD,
    questions: questions,
    card: PHOTO_CARD || card
  };
})(typeof window !== 'undefined' ? window : globalThis);
