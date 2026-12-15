(function () {
  const SHOW_GOAL_TEXT = "See Goal";
  const HIDE_GOAL_TEXT = "Hide Goal";
  const SLIDE_PROGRESS_KEY = "zx-online:max-unlocked-slide";
  const ALL_UNLOCKED_KEY = "zx-online:all-slides-unlocked";
  // Unlock all is a navigation shortcut. Only a verified completion from
  // the actual exercise frame earns credit. Separate keys work across tabs.
  const SOLVED_KEY = "zx-online:solved:";
  const finalExercise = "image-022";
  const mainExercises = [
    "image-003", "image-006", "image-008", "image-011", "image-013",
    "image-015", "image-017", "image-019", "image-021", finalExercise,
  ];

  function syncFinish() {
    const earned = window.localStorage.getItem(SOLVED_KEY + finalExercise) === "true";
    const finish = document.querySelector(".course-finish");
    if (finish) {
      finish.classList.toggle("is-earned", earned);
      finish.setAttribute("aria-label", earned ? "Congrats!! You finished the final exercise." : "Complete the final exercise to celebrate.");
    }
    const overview = document.querySelector(".deck-controls a");
    if (overview) overview.href = earned ? "index.html#congrats" : "index.html";
  }

  function allSlidesUnlocked() {
    return window.localStorage.getItem(ALL_UNLOCKED_KEY) === "true";
  }

  function notifyProgressChanged() {
    window.dispatchEvent(new CustomEvent("zx-progress-changed"));
  }

  function readMaxUnlockedSlide() {
    const value = Number(window.localStorage.getItem(SLIDE_PROGRESS_KEY));
    return Number.isFinite(value) && value >= 0 ? value : 0;
  }

  function writeMaxUnlockedSlide(index) {
    window.localStorage.setItem(SLIDE_PROGRESS_KEY, String(Math.max(0, index)));
  }

  function setGoalVisible(root, visible) {
    const goalLabel = root.querySelector(".zx-goal-label");
    const goalCanvas = root.querySelector(".zx-goal-canvas");
    const shell = root.querySelector(".zx-canvas-embed-shell");
    const openButton = root.querySelector(".zx-open-canvas");

    if (goalLabel instanceof HTMLElement) {
      goalLabel.hidden = !visible;
    }

    if (goalCanvas instanceof HTMLElement) {
      goalCanvas.hidden = !visible;
    }
    if (shell) shell.inert = visible && root.classList.contains("is-canvas-open");

    if (openButton instanceof HTMLButtonElement) {
      openButton.textContent = visible ? HIDE_GOAL_TEXT : SHOW_GOAL_TEXT;
      openButton.setAttribute("aria-expanded", String(visible));
    }

    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  }

  function openExercise(root) {
    const canvasShell = root.querySelector(".zx-canvas-embed-shell");
    const iframe = root.querySelector(".zx-canvas-frame");
    const openButton = root.querySelector(".zx-open-canvas");

    if (!(canvasShell instanceof HTMLElement) || !(iframe instanceof HTMLIFrameElement)) {
      return;
    }

    if (!iframe.getAttribute("src")) {
      iframe.setAttribute("src", iframe.dataset.src || "");
    }

    root.classList.add("is-canvas-open");

    if (openButton instanceof HTMLButtonElement) {
      openButton.textContent = SHOW_GOAL_TEXT;
      openButton.setAttribute("aria-expanded", "false");
    }

    canvasShell.hidden = false;
    setGoalVisible(root, false);
    window.dispatchEvent(new CustomEvent("zx-exercise-opened", { detail: { lessonId: root.dataset.lessonId } }));
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  }

  document.querySelectorAll("[data-zx-exercise]").forEach((root) => {
    const openButton = root.querySelector(".zx-open-canvas");
    const goal = root.querySelector(".zx-goal-canvas");
    goal.id = "goal-" + root.dataset.lessonId;
    openButton.setAttribute("aria-controls", goal.id);

    root.addEventListener("zx-exercise-open-request", () => {
      if (!root.classList.contains("is-canvas-open")) {
        openExercise(root);
      }
    });

    openButton?.addEventListener("click", () => {
      if (root.classList.contains("is-canvas-open")) {
        const goalCanvas = root.querySelector(".zx-goal-canvas");
        setGoalVisible(root, goalCanvas instanceof HTMLElement && goalCanvas.hidden);
        return;
      }

      openExercise(root);
    });
  });

  window.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const root = document.querySelector(".is-active [data-zx-exercise].is-canvas-open");
    if (!root || root.querySelector(".zx-goal-canvas").hidden) return;
    setGoalVisible(root, false);
    root.querySelector(".zx-open-canvas").focus({ preventScroll: true });
  });

  const gameSlideTargets = Array.from(document.querySelectorAll("[data-game-slide]"));

  function maxGameSlide() {
    return gameSlideTargets.reduce((maxSlide, target) => {
      const gameSlide = Number(target.dataset.gameSlide);
      return Number.isInteger(gameSlide) ? Math.max(maxSlide, gameSlide) : maxSlide;
    }, 0);
  }

  function syncGameSlideLinks() {
    const maxUnlockedSlide = readMaxUnlockedSlide();

    gameSlideTargets.forEach((target) => {
      const gameSlide = Number(target.dataset.gameSlide);
      const isUnlocked = Number.isInteger(gameSlide) && (allSlidesUnlocked() || gameSlide <= maxUnlockedSlide);

      target.classList.toggle("is-game-link", isUnlocked);

      if (isUnlocked) {
        target.setAttribute("role", "link");
        target.setAttribute("tabindex", "0");
        target.setAttribute("aria-label", "Open this exercise in the game");
      } else {
        target.removeAttribute("role");
        target.removeAttribute("tabindex");
        target.removeAttribute("aria-label");
      }
    });

    // In free navigation the footer can move on immediately. Keep the existing
    // goal-panel OK button available for learners who still want to try it.
    document.querySelectorAll("[data-zx-exercise]").forEach((root) => {
      const openButton = root.querySelector(".zx-open-canvas");
      if (!(openButton instanceof HTMLButtonElement)) return;
      if (allSlidesUnlocked() && !root.classList.contains("is-canvas-open")) openButton.style.display = "inline-block";
      else openButton.style.removeProperty("display");
    });
  }

  gameSlideTargets.forEach((target) => {
    const gameSlide = Number(target.dataset.gameSlide);

    function openGameSlide() {
      if (!Number.isInteger(gameSlide) || (!allSlidesUnlocked() && gameSlide > readMaxUnlockedSlide())) {
        return;
      }

      window.location.href = `slides.html#slide-${gameSlide}`;
    }

    target.addEventListener("click", (event) => {
      if (event.target.closest("a, button, input, select, textarea")) return;
      openGameSlide();
    });
    target.addEventListener("keydown", (event) => {
      if (event.target !== target) return;
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }

      event.preventDefault();
      openGameSlide();
    });
  });

  syncGameSlideLinks();
  syncFinish();
  window.addEventListener("pageshow", syncFinish);

  document.querySelectorAll("[data-progress-action]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.progressAction === "unlock-all") {
        window.localStorage.setItem(ALL_UNLOCKED_KEY, "true");
        writeMaxUnlockedSlide(maxGameSlide());
      } else if (button.dataset.progressAction === "start-over") {
        window.localStorage.removeItem(ALL_UNLOCKED_KEY);
        for (const id of mainExercises) window.localStorage.removeItem(SOLVED_KEY + id);
        syncFinish();
        writeMaxUnlockedSlide(0);
      }

      syncGameSlideLinks();
      notifyProgressChanged();
    });
  });

  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key.startsWith(SOLVED_KEY)) syncFinish();
    if (event.key === null || event.key === SLIDE_PROGRESS_KEY || event.key === ALL_UNLOCKED_KEY) {
      // Start over in Overview also resets attempts in already open Learn tabs.
      if (!allSlidesUnlocked() && readMaxUnlockedSlide() === 0) {
        document.querySelectorAll("[data-zx-exercise]").forEach(root => {
          if (!root.classList.contains("is-canvas-open")) return;
          root.classList.toggle("is-resolved", false);
          root.classList.toggle("is-canvas-open", false);
          root.querySelector("iframe").removeAttribute("src");
          root.querySelector(".zx-canvas-embed-shell").hidden = true;
          root.querySelector(".zx-canvas-embed-shell .zx-load-retry")?.remove();
          setGoalVisible(root, true);
          root.querySelector(".zx-open-canvas").textContent = "OK";
        });
      }
      syncGameSlideLinks();
      notifyProgressChanged();
    }
  });
  window.addEventListener("zx-progress-changed", syncGameSlideLinks);

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (event.origin !== window.location.origin || !message ||
        !["zx-online:ready", "zx-online:lesson-solved"].includes(message.type)) {
      return;
    }

    const root = Array.from(document.querySelectorAll("[data-zx-exercise]")).find(stage =>
      stage.classList.contains("is-canvas-open") && stage.dataset.lessonId === message.lessonId &&
      stage.querySelector("iframe")?.contentWindow === event.source
    );
    if (!root) return;
    // OK can be pressed before the artwork module has loaded. Listen from
    // the start and wait for that module here, so a ready message isn't lost.
    if (message.type === "zx-online:ready") {
      import("./lesson-additions.js").then(({ loadEditor }) => loadEditor(root, root.querySelector("iframe")));
      return;
    }
    root.classList.add("is-resolved");
    if (mainExercises.includes(message.lessonId)) {
      window.localStorage.setItem(SOLVED_KEY + message.lessonId, "true");
      syncFinish();
    }

    window.dispatchEvent(
      new CustomEvent("zx-exercise-resolved", {
        detail: { lessonId: message.lessonId },
      })
    );
  });
})();
