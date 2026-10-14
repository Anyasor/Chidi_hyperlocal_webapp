/**
 * LocalPros · carousel.js
 * Testimonials carousel: scroll-snap track, prev/next controls, dots,
 * autoplay (pauses on hover/focus/hidden tab) and touch-friendly native scroll.
 */
(function () {
  "use strict";

  const LP = window.LP;
  if (!LP) return;

  const root = LP.$("[data-carousel]");
  if (!root) return;

  const track = LP.$(".carousel__track", root);
  const slides = LP.$$(".carousel__slide", root);
  const prevBtn = LP.$("[data-carousel-prev]", root);
  const nextBtn = LP.$("[data-carousel-next]", root);
  const dotsWrap = LP.$(".carousel__dots", root);
  if (!track || !slides.length) return;

  const AUTOPLAY_MS = 5200;
  const reduceMotion = LP.mediaQuery("(prefers-reduced-motion: reduce)");

  let index = 0;
  let timer = null;
  let hovering = false;

  /* ------------------------------------------------------------- dots */
  const dots = slides.map((_, i) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "carousel__dot";
    dot.setAttribute("role", "tab");
    dot.setAttribute("aria-label", `Go to testimonial ${i + 1}`);
    dot.setAttribute("aria-selected", String(i === 0));
    dot.addEventListener("click", () => goTo(i, { user: true }));
    dotsWrap && dotsWrap.appendChild(dot);
    return dot;
  });

  /* ------------------------------------------------------------ index */
  const nearestIndex = () => {
    const center = track.scrollLeft + track.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    slides.forEach((slide, i) => {
      const mid = slide.offsetLeft + slide.offsetWidth / 2;
      const dist = Math.abs(mid - center);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    return best;
  };

  const syncUI = () => {
    index = nearestIndex();
    dots.forEach((dot, i) => dot.setAttribute("aria-selected", String(i === index)));
    if (prevBtn) prevBtn.disabled = index === 0;
    if (nextBtn) nextBtn.disabled = index === slides.length - 1;
  };

  const goTo = (i, { user = false } = {}) => {
    const target = slides[Math.max(0, Math.min(slides.length - 1, i))];
    if (!target) return;
    track.scrollTo({
      left: target.offsetLeft - track.offsetLeft,
      behavior: reduceMotion.matches ? "auto" : "smooth",
    });
    if (user) restartAutoplay();
    // syncUI() runs from the scroll event.
  };

  /* --------------------------------------------------------- controls */
  prevBtn && prevBtn.addEventListener("click", () => goTo(index - 1, { user: true }));
  nextBtn && nextBtn.addEventListener("click", () => goTo(index + 1, { user: true }));

  let scrollRaf = null;
  track.addEventListener(
    "scroll",
    () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        syncUI();
        scrollRaf = null;
      });
    },
    { passive: true }
  );

  // Keyboard support when the track itself is focused.
  track.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goTo(index + 1, { user: true });
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goTo(index - 1, { user: true });
    }
  });

  /* --------------------------------------------------------- autoplay */
  const stopAutoplay = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const startAutoplay = () => {
    if (reduceMotion.matches || timer || document.hidden) return;
    timer = setInterval(() => {
      if (hovering) return;
      const next = index >= slides.length - 1 ? 0 : index + 1;
      goTo(next);
    }, AUTOPLAY_MS);
  };

  const restartAutoplay = () => {
    stopAutoplay();
    startAutoplay();
  };

  root.addEventListener("pointerenter", () => {
    hovering = true;
    stopAutoplay();
  });
  root.addEventListener("pointerleave", () => {
    hovering = false;
    startAutoplay();
  });
  root.addEventListener("focusin", () => {
    hovering = true;
    stopAutoplay();
  });
  root.addEventListener("focusout", (e) => {
    if (!root.contains(e.relatedTarget)) {
      hovering = false;
      startAutoplay();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopAutoplay();
    else startAutoplay();
  });

  reduceMotion.addEventListener && reduceMotion.addEventListener("change", restartAutoplay);

  window.addEventListener("resize", () => syncUI());

  /* --------------------------------------------------------- bootstrap */
  syncUI();
  startAutoplay();
})();
