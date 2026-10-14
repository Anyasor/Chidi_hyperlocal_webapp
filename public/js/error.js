/**
 * LocalPros · error.js
 * CSP-safe replacement for the old `<a href="javascript:history.back()">`:
 * any [data-back] element navigates back one step.
 */
(function () {
  "use strict";
  document.addEventListener("click", function (event) {
    var trigger = event.target.closest && event.target.closest("[data-back]");
    if (!trigger) return;
    event.preventDefault();
    window.history.back();
  });
})();
