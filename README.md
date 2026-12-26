# Paper Forge

**Mark the paper. Patch the gaps.**

You get a test back with 5 out of 10 and no idea where the five marks went. Paper Forge takes a photo of your answer sheet, marks it step by step the way an examiner would, draws the red pen on the photo, and turns the marks you lost into dated work: 1, 3, 7, 14 or 30 days.

No account. The app itself is a static site with no backend of its own: your paper stays in the browser until you press Mark, and then one page image goes to a model and comes back marked.

You do not need a key. Marking goes through a small shared service ([paper-forge-proxy](https://github.com/shivangandhi777-source/paper-forge-proxy)) that holds one key, so a student never has to make an account or paste anything. It has fixed caps, it is sized for people rather than scripts, and if it is ever busy the app says so, offers the one-click sample, and offers your own key as the way through. Nothing else about you is sent: no name, no roll number, no account.

---

## Try it

Live: **https://shivangandhi777-source.github.io/paper-forge/**

Fastest look, no key and no photo: put **`#sample`** on the end of that URL. The sample sheet is pre-marked, so the whole flow runs: scorecard, red pen on the photo, patch.

## Setup

It is a static site: HTML, CSS and JavaScript, no framework and no build step.

1. Open the live link above, or clone the repo.
2. To run it locally, from the repo folder:
   ```bash
   python3 -m http.server 8080
   ```
   then open `http://localhost:8080`. Opening `index.html` directly works too, except the model call, which needs a real origin.
3. Optional: your own free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey), pasted on the Paper tab. It stays in your browser and is used instead of the shared service, which is worth doing if you mark a lot in one sitting.
4. Press **Load the sample sheet**, then **Mark the paper**.

## The shared marking service, and its caps

Marking is a model call, and a model call costs money. The service does three fixed things: mark one page, read a question paper, write one practice question on a named sub-topic. There is no parameter for the model, the prompt or the URL, so it cannot be used as an open relay. The shared service holds one key so students do not need one, and it is capped so it stays free:

| Cap | Value |
| --- | --- |
| One page of answers | up to about 2 MB of image |
| One connection | 30 marks an hour, 100 a day |
| Everyone together | 600 marks a day |

Thirty an hour is far more than a person reaches by hand; it exists to stop a script. Six hundred a day is roughly five days of remote judging spread across many judges. The counters sit in the function's memory, so on a serverless host they are per instance: a strong speed bump, not a hard wall. The hard ceiling on spend is the Google Cloud project behind the key, which has no billing attached and so cannot spend anything.

The shared service runs on Vercel's free Hobby plan, which is meant for non-commercial projects: selling this would need a paid plan or a different host.

When the service is busy, the app does not say "rate limited". It says the free service is busy, offers the one-click sample sheet so the app can still be seen working, and offers your own key.

## What goes in

- **A photo** of the answer sheet, or several pages.
- **A PDF of the answers**, for a long paper: a 200-mark test is fifteen pages, and nobody uploads that fifteen times. The PDF is split into pages in the browser and marked page by page, with a progress count, a cap of twelve pages per paper, and a retry for any page that fails.
- **A PDF of the question paper**, with its marking scheme if it has one. One page, or the first three, fills in the questions, the marks and the scheme so nobody retypes them.

No links and no video: they add failure modes and buy nothing here.

## How it works

**1. Read the handwriting.** You photograph the answers. The model reads the handwriting itself, not a typed copy of it.

**2. Mark it step by step.** You type the question and how the marks are split. Paper Forge returns a scorecard: one row per step, a verdict, the marks kept and lost, the sub-topic that step tests, and one line on why.

**3. Patch the gaps.** The lost marks become a schedule: reteach today, practice tomorrow, a timed retest in three days, a mixed set in a week, a final check at the end of the runway you choose.

**4. Practice them.** A timed second attempt on the same sub-topics, with a fresh question each time. At the end you photograph the page you just wrote and the same marker reads it against the scheme for that question: the one you pasted when the question is your own, or the scheme written for the new question when the app generated one. The card then reports the marks actually awarded. Ticking the steps yourself is the other way to finish, and then the card says plainly that it is self-reported; the same happens when the photograph cannot be marked.

The footer's **How it works** link says all of this plainly in one panel, for anyone who wants the engineering rather than the pitch.

## What makes it more than a wrapper

- **Step marking against the scheme you give it**, not a single score out of ten. A lost mark becomes a named gap rather than "8 out of 12".
- **The red pen on the photo.** The model returns the rectangle around each answer and the app draws on the photograph: a ring around the answer, the mark lost at its edge, the sub-topic written under it in red.
- **The arithmetic is the app's, not the model's.** The paper is worth exactly the marks you typed. If the model's split of the scheme does not add up, the app rescales it here; if the model skips a question, that question still appears at zero out of its marks. The scorecard prints the working: `2 + 0.5 + 0 + 2.5 = 5 of 10`.
- **A validator between the model and the scorecard.** Before a reply reaches the page, the app checks it: a question number twice, a number the paper does not have, a question missing from a single sheet, or a step split that does not add up to the question's marks. Any of those and the page is marked once more, with the model told exactly what was wrong. If the second reply still disagrees, the result is shown with a plain note saying the page was marked twice and did not agree. The model proposes; the app checks the proposal before anyone sees it.
- **You can disagree with a mark.** Each step's mark is an input. Change it and the verdict, the totals, the red pen and the patch all follow your number. The wording is what an examiner would likely give, never a verdict on you.
- **The patch ladder**, built from the loss rather than a generic timetable, at 1, 3, 7, 14 or 30 days. A short runway is triage: only the biggest losses get a slot.
- **Practice**, on the same lost sub-topics: a timed second attempt, filtered by subject, chapter or sub-topic. The app asks the shared service for a **new** question on that sub-topic, so the re-attempt tests understanding rather than memory of the correction; the original question shows while the new one is written, and if the service cannot answer, the original stays and the set still runs. The clock is the exam's own, a minute and a half a mark.
- **Practice closes with evidence when you want it.** After the timed set you photograph the page you just wrote, and the same marker reads it against the scheme for that question, so the card reports marks actually awarded, not ticks. Ticking the steps yourself is the other way to finish a set you have not photographed, and then the card says plainly that it is self-reported. The same fallback covers the case where the photograph cannot be marked at all (no key, no service, unreadable page).
- **Pages stay pages.** On a PDF, each question carries the page it was found on and the red pen draws only on that page. A page with nothing on it is left out of a multi-page paper without failing it; a single page that reads as blank is a page to photograph again, not a paper worth zero.
- **Slips and gaps, told apart.** Every lost step is tagged as a slip (a sign dropped, a unit missing, a number misread, arithmetic with the right method) or a gap (the wrong formula, a missing theorem, a method that does not apply). The scorecard shows the split as one bar: "5 marks lost: 0.5 slips, 4.5 concept gaps". That is the difference between fixing a habit and relearning a chapter.
- **A partial marking is never dressed up as a final score.** When some pages of a PDF cannot be marked, the app says how many of how many pages were marked, names the failed pages, and marks the total with an asterisk until you either retry those pages or explicitly accept a partial result. The copy and the exports carry the same caveat.
- **The plan leaves the app.** Print it, or download it as Markdown: the score, what cost you marks, the dated plan as checkboxes, and an error log split under slips and gaps.
- **Sub-topic naming.** Every step is tagged with the idea it tests (`stretching a wire`, `parallel combination`, `sign convention`), which is what makes both the patch and the quiz possible.

## Architecture

```mermaid
flowchart TD
    A[Photo of the answer sheet] --> B[Browser: shrink to 1500px]
    B --> C[Gemini API: reads the handwriting,<br/>proposes a step split]
    C --> D[App: fits the split<br/>to the marks you typed]
    D --> E[Scorecard: kept, part, lost]
    E --> F[Red pen on the photo]
    E --> G[Patch: 1, 3, 7, 14 or 30 days]
    E --> H[Quiz from the lost sub-topics]
```

The photo, the marks and the key sit in `localStorage`; the diagram starts after them. What the model does: reads the handwriting, matches the answer to the scheme, proposes the split and the rectangle around each answer. What the app does: every number, every total, every date, the red pen geometry, the patch, and the decision about what counts as a gap.

## Built inside the window

Paper Forge was written between **20 and 24 December 2026**, inside the ForgeHacks December 2026 build window. The repository was created empty on 20 December 2026 and every file in it was added after that; the commit history starts on the 20th and has no earlier work in it.

What existed before the repository: the idea, and a plan for the seven days. No code, no design, no assets, nothing carried over from an earlier project.

Everything in the repo was written for this entry, including the sample answer sheet, which is generated by `tools/gen_sample.py` in this repo.

One third-party library is vendored, unmodified, with its licence: **pdf.js 3.11.174** (Apache 2.0) in `vendor/pdfjs/`, used only to turn PDF pages into images in the browser. Nothing else is vendored: no CSS framework, no fonts from a CDN, no copied snippets.

Outside dependencies that are not ours: the browser, Google's Gemini API, and the system fonts used to render the sample sheet.

## The sample sheet

`samples/sample-answer-sheet.png` is synthetic, generated by `tools/gen_sample.py`. It is a Class 12 Physics unit test with five questions worth 11 marks and four real mistakes in it: a stretched-wire question answered with `R ∝ L`, a parallel circuit answered with the series rule, a sign convention half-stated, and a correct sum with the unit dropped. The first question is clean, so the card is not all red. The header says it is a sample; there is no student in it.

The generator measures the rectangle around each answer, so the red pen on the sample lands exactly where it should.

## Privacy

What leaves the browser, and only when you press Mark or import a question paper:

| What | When |
| --- | --- |
| The page image (JPEG or PNG, one per page marked) | Mark |
| The question text you typed, with its marks and its marking scheme | Mark |
| Subject and chapter, if you filled them in | Mark |
| The page note ("page 2 of 3"), and on a retry a short note of what was wrong with the last reply | Mark, for a PDF |
| The image of the question paper | Question paper import |

Where it goes: Google's Gemini API. With no key the request goes through the shared service, which holds one key and keeps nothing; with your own key it goes straight from this browser to `generativelanguage.googleapis.com`. That is the whole outbound traffic. No analytics, no fonts from a CDN, no third-party scripts beyond the vendored PDF reader.

What stays here: the papers, the photos, the marks, the patch and the key, all in this browser's `localStorage`. **Clear everything** on the Paper tab wipes all of it. There is no account, so there is nothing about you on a server to delete.

What we cannot claim: what Google does with a request after it answers. The app keeps no copy, and the shared service keeps no copy, but the model provider's own handling is theirs and is not described here.

The upload screen says all of this before you pick a file, and asks for plain paper with no name or roll number in the shot.

## What is built, and what is next

Built: the paper, the marking, the scorecard, the red pen with its reasons, slips versus gaps, the patch ladder, timed practice on the gaps, print and Markdown export, and a way to overrule any mark.

Then **Practice**: a timed second attempt at the questions you lost marks on, filterable by subject, chapter or topic. It is the last step of the same workflow: photo, marks, what to fix, then practice it, and the attempt is photographed and marked by the same marker, so the loop closes with marks rather than with a tick, or with ticks if the student would rather finish it that way.

Dropped on purpose: a syllabus planner. One problem solved cleanly beats four features that half work.

Not planned either: accounts, logins, teacher dashboards.

## Files

```
index.html            the app
assets/app.css        styling
assets/store.js       localStorage
assets/mark.js        scorecard: the declared marks, the split, the sums, the sub-topics
assets/patch.js       the 1/3/7/14/30 day ladder
assets/extract.js     the model calls, and the prompts
assets/sample.js      the sample paper and its pre-marked scorecard
assets/ui.js          tabs, photo, red pen, rendering
samples/              the synthetic answer sheet
tools/gen_sample.py   makes the sample sheet and its rectangles
assets/pdf.js         PDF pages to images, and the page cap
vendor/pdfjs/         pdf.js 3.11.174, Apache 2.0, unmodified
```

## Built for

ForgeHacks December 2026, AI + Education track.
