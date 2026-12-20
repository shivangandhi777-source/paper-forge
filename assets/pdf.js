/* Paper Forge — reading a PDF in the browser.
   pdf.js does the parsing; this wrapper only turns pages into images the rest of
   the app already understands. Nothing is uploaded here: the PDF is read locally. */
(function (root) {
  'use strict';

  var MAX_PAGES = 12;
  var MAX_WIDTH = 1500;
  var ready = false;

  function ensure() {
    if (!root.pdfjsLib) throw new Error('The PDF reader did not load. Check vendor/pdfjs.');
    if (!ready) {
      root.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
      ready = true;
    }
  }

  function open(file) {
    ensure();
    return file.arrayBuffer().then(function (buf) {
      return root.pdfjsLib.getDocument({ data: buf }).promise;
    });
  }

  function render(pdf, n) {
    return pdf.getPage(n).then(function (page) {
      var base = page.getViewport({ scale: 1 });
      var scale = Math.min(2, MAX_WIDTH / base.width);
      var view = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(view.width);
      canvas.height = Math.round(view.height);
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return page.render({ canvasContext: ctx, viewport: view }).promise.then(function () {
        return canvas.toDataURL('image/jpeg', 0.85);
      });
    });
  }

  /**
   * pages(file, onPage) -> Promise<{pages:[dataUrl], total:int, truncated:bool}>
   * onPage(i, total) is called as each page is ready, so the UI can show progress.
   */
  function pages(file, onPage) {
    return open(file).then(function (pdf) {
      var total = pdf.numPages;
      var take = Math.min(total, MAX_PAGES);
      var out = [];
      var chain = Promise.resolve();
      for (var i = 1; i <= take; i++) {
        (function (n) {
          chain = chain.then(function () {
            return render(pdf, n).then(function (url) {
              out.push(url);
              if (onPage) onPage(n, take);
            });
          });
        })(i);
      }
      return chain.then(function () {
        return { pages: out, total: total, truncated: total > MAX_PAGES };
      });
    });
  }

  root.PF = root.PF || {};
  root.PF.pdf = { pages: pages, MAX_PAGES: MAX_PAGES };
})(typeof window !== 'undefined' ? window : globalThis);
