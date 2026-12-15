const slides = Array.from(document.querySelectorAll(".slide"));
// The celebration has its own address. Keep existing bonus links and saved
// progress numbered by lesson, even though Next and Back visit it in between.
const finishSlide = document.querySelector(".finish-slide");
const finishIndex = slides.indexOf(finishSlide);
const numberedSlides = slides.filter(slide => slide !== finishSlide);
const moreButton = document.querySelector("#more-exercises-button");
const deck = document.querySelector(".deck");
const header = document.querySelector(".deck-header");
const controls = document.querySelector(".deck-controls");
const backButton = document.querySelector("#back-button");
const nextButton = document.querySelector("#next-button");
const confettiColors = [
  "#0f886e",
  "#17a183",
  "#ef4444",
  "#facc15",
  "#38bdf8",
  "#8b5cf6",
  "#f97316",
  "#ec4899",
];
const slideProgressKey = "zx-online:max-unlocked-slide";
const allUnlockedKey = "zx-online:all-slides-unlocked";
const celebratedExercises = new Set();

function allSlidesUnlocked() {
  return window.localStorage.getItem(allUnlockedKey) === "true";
}

let activeIndex = initialActiveIndex();

function readMaxUnlockedSlide() {
  const value = Number(window.localStorage.getItem(slideProgressKey));
  return Number.isInteger(value) && value >= 0 ? Math.min(value, numberedSlides.length - 1) : 0;
}

function writeMaxUnlockedSlide(index) {
  if (index === finishIndex) return;
  const maxUnlocked = Math.max(readMaxUnlockedSlide(), numberedSlides.indexOf(slides[index]));
  window.localStorage.setItem(slideProgressKey, String(maxUnlocked));
}

function lastAccessibleIndex() {
  if (allSlidesUnlocked()) return slides.length - 1;
  const index = slides.indexOf(numberedSlides[readMaxUnlockedSlide()]);
  if (index === finishIndex - 1 && document.querySelector(".course-finish").classList.contains("is-earned")) return finishIndex;
  return index;
}

function initialActiveIndex() {
  const match = window.location.hash.match(/^#slide-(\d+)$/);
  const number = Math.min(Number(match?.[1] ?? 0), numberedSlides.length - 1);
  const requested = window.location.hash === "#congrats" ? finishIndex : slides.indexOf(numberedSlides[number]);
  return Math.min(requested, lastAccessibleIndex());
}

function updateSlideHash() {
  const nextHash = activeIndex === finishIndex ? "#congrats" : `#slide-${numberedSlides.indexOf(slides[activeIndex])}`;

  if (window.location.hash === nextHash) {
    return;
  }

  window.history.replaceState(null, "", nextHash);
}

function launchNextConfetti() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }

  const rect = nextButton.getBoundingClientRect();
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  const ratio = window.devicePixelRatio || 1;
  const duration = 1450;
  const startedAt = performance.now();
  const origin = {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };

  canvas.className = "zx-confetti-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);

  function resizeCanvas() {
    canvas.width = Math.floor(window.innerWidth * ratio);
    canvas.height = Math.floor(window.innerHeight * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  resizeCanvas();

  const particles = Array.from({ length: 84 }, () => {
    const angle = -Math.PI * 0.95 + Math.random() * Math.PI * 0.75;
    const speed = 5 + Math.random() * 8;

    return {
      x: origin.x,
      y: origin.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - Math.random() * 2,
      rotation: Math.random() * Math.PI,
      rotationSpeed: (Math.random() - 0.5) * 0.32,
      size: 5 + Math.random() * 8,
      color: confettiColors[Math.floor(Math.random() * confettiColors.length)],
      drag: 0.985 + Math.random() * 0.01,
      gravity: 0.16 + Math.random() * 0.08,
    };
  });

  function draw(now) {
    const elapsed = now - startedAt;
    const fade = Math.max(0, 1 - elapsed / duration);

    context.clearRect(0, 0, window.innerWidth, window.innerHeight);

    particles.forEach((particle) => {
      particle.vx *= particle.drag;
      particle.vy = particle.vy * particle.drag + particle.gravity;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.rotation += particle.rotationSpeed;

      context.save();
      context.globalAlpha = fade;
      context.translate(particle.x, particle.y);
      context.rotate(particle.rotation);
      context.fillStyle = particle.color;
      context.fillRect(-particle.size / 2, -particle.size / 3, particle.size, particle.size * 0.62);
      context.restore();
    });

    if (elapsed < duration) {
      window.requestAnimationFrame(draw);
    } else {
      canvas.remove();
    }
  }

  window.requestAnimationFrame(draw);
}

function activeSlideBlocksNext() {
  return !allSlidesUnlocked() && Boolean(activeExercise()?.matches(":not(.is-resolved)"));
}

function activeExercise() {
  const activeSlide = slides[activeIndex];
  return activeSlide.querySelector("[data-zx-exercise]");
}

function activeExerciseNeedsOpening() {
  if (allSlidesUnlocked()) return false;
  const exercise = activeExercise();
  return Boolean(exercise?.matches(":not(.is-canvas-open):not(.is-resolved)"));
}

function activeSlideIsFinal() {
  return activeIndex === slides.length - 1;
}

function sizeImagesToSlide() {
  const activeSlide = slides[activeIndex];
  const artwork = Array.from(activeSlide.querySelectorAll("img, .lesson-art, .book-pair"));
  // Clear preview sizes even while the goal is hidden. The editor and
  // its goal overlay will both fill the same remaining grid row.
  artwork.forEach((image) => {
    image.style.removeProperty("max-height");
    image.style.removeProperty("--lesson-asset-max-height");
  });
  const canvasShell = activeExercise()?.querySelector(".zx-canvas-embed-shell");
  if (canvasShell && !canvasShell.hidden) return;
  const images = artwork.filter(image => !image.closest("[hidden]"));
  if (!images.length) return;
  const rows = [...new Set(images.map(image => image.closest(".fusion-art-row") || image))];

  const deckStyle = getComputedStyle(deck);
  const slideStyle = getComputedStyle(activeSlide);
  const usableHeight =
    window.innerHeight -
    header.offsetHeight -
    controls.offsetHeight -
    parseFloat(deckStyle.paddingTop) -
    parseFloat(deckStyle.paddingBottom) -
    parseFloat(slideStyle.paddingTop) -
    parseFloat(slideStyle.paddingBottom);

  let nonImageHeight = 0;

  Array.from(activeSlide.children).forEach((child) => {
    const childStyle = getComputedStyle(child);
    const verticalMargins = parseFloat(childStyle.marginTop) + parseFloat(childStyle.marginBottom);

    if (child.tagName === "FIGURE") {
      const caption = child.querySelector("figcaption");
      const figureExtras =
        verticalMargins +
        parseFloat(childStyle.paddingTop) +
        parseFloat(childStyle.paddingBottom) +
        parseFloat(childStyle.borderTopWidth) +
        parseFloat(childStyle.borderBottomWidth);

      nonImageHeight += figureExtras + (caption ? caption.offsetHeight : 0);
    } else {
      const nestedArtHeight = rows.filter(row => child === row || child.contains(row)).reduce((sum, row) => sum + row.offsetHeight, 0);
      nonImageHeight += child.offsetHeight + verticalMargins - nestedArtHeight;
    }
  });

  const remainingHeight = usableHeight - nonImageHeight - rows.length * 10;
  const maxImageHeight = Math.max(90, Math.floor(remainingHeight / rows.length));

  images.forEach((image) => {
    image.style.maxHeight = `${maxImageHeight}px`;
    image.style.setProperty("--lesson-asset-max-height", `${maxImageHeight}px`);
  });
}

function renderSlide(options = {}) {
  slides.forEach((slide, index) => {
    slide.classList.toggle("is-active", index === activeIndex);
  });

  if (!options.syncProgress) writeMaxUnlockedSlide(activeIndex);
  updateSlideHash();

  const wasNextDisabled = nextButton.disabled;
  const nextOpensExercise = activeExerciseNeedsOpening();
  const nextFinishesDeck = activeSlideIsFinal() && !nextOpensExercise && !activeSlideBlocksNext();
  const nextDisabled = !nextOpensExercise && !nextFinishesDeck && activeSlideBlocksNext();

  backButton.hidden = activeIndex === 0;
  backButton.disabled = activeIndex === 0;
  nextButton.hidden = activeIndex === finishIndex;
  nextButton.disabled = nextDisabled;
  nextButton.textContent = nextOpensExercise ? "OK" : nextFinishesDeck ? "Done!" : "Next";
  nextButton.classList.toggle("is-exercise-open-action", nextOpensExercise);
  nextButton.classList.toggle("is-deck-done-action", nextFinishesDeck);
  nextButton.setAttribute(
    "aria-label",
    nextOpensExercise ? "Open exercise canvas" : nextFinishesDeck ? "Return to overview" : "Next slide"
  );

  if (options.celebrateUnlock && wasNextDisabled && !nextDisabled && !nextOpensExercise) {
    launchNextConfetti();
  }

  sizeImagesToSlide();
}

backButton.addEventListener("click", () => {
  activeIndex = Math.max(0, activeIndex - 1);
  renderSlide();
});

function advance() {
  if (nextButton.classList.contains("is-deck-done-action")) {
    window.location.href = document.querySelector(".deck-controls a").href;
    return;
  }

  if (nextButton.classList.contains("is-exercise-open-action")) {
    const exercise = activeExercise();
    exercise?.dispatchEvent(new CustomEvent("zx-exercise-open-request"));
    renderSlide();
    return;
  }

  activeIndex = Math.min(slides.length - 1, activeIndex + 1);
  renderSlide();
  if (activeIndex === finishIndex) moreButton.focus({ preventScroll: true });
  if (activeIndex === finishIndex + 1) nextButton.focus({ preventScroll: true });
}

nextButton.addEventListener("click", advance);
moreButton.addEventListener("click", advance);

window.addEventListener("resize", sizeImagesToSlide);
window.addEventListener("load", sizeImagesToSlide);
window.addEventListener("zx-exercise-opened", () => {
  slides[activeIndex].scrollTop = 0;
  sizeImagesToSlide();
  window.requestAnimationFrame(() => { slides[activeIndex].scrollTop = 0; sizeImagesToSlide(); });
});
window.addEventListener("zx-exercise-resolved", (event) => {
  const id = event.detail?.lessonId;
  const justCompleted = id && id === activeExercise()?.dataset.lessonId && !celebratedExercises.has(id);
  if (justCompleted) celebratedExercises.add(id);
  renderSlide({ celebrateUnlock: justCompleted });
  if (justCompleted && allSlidesUnlocked()) launchNextConfetti();
});
window.addEventListener("zx-progress-changed", () => {
  if (!allSlidesUnlocked() && readMaxUnlockedSlide() === 0) celebratedExercises.clear();
  activeIndex = Math.min(activeIndex, lastAccessibleIndex());
  renderSlide({ syncProgress: true });
});

renderSlide();
