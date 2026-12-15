import { diagram, introDiagram, mountRule, mountExercise, originalExerciseIds } from './lesson-diagrams.js';
import { originalExercises } from './original-exercises.js';
import { mountCelebration } from './celebration.js';

// The five book previews and their editors share one request. An unavailable
// book must not prevent a student from working through the original lessons.
let bookRequest;
function bookExercises() {
  return bookRequest ??= fetch(new URL('./course/graphs.json', import.meta.url))
    .then(response => {
      if (!response.ok) throw new Error('Could not load the book diagrams.');
      return response.json();
    }).catch(error => {
      bookRequest = undefined;
      throw error;
    });
}

function retry(container, load) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'zx-load-retry';
  button.textContent = 'Diagram unavailable. Try again';
  button.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    button.remove();
    load();
  });
  container.append(button);
}

const previews = document.querySelectorAll('[data-book-diagram]');
async function drawBook() {
  try {
    const book = await bookExercises();
    for (const container of previews) {
      container.innerHTML = diagram(book[container.dataset.bookDiagram], {
        which: container.dataset.which || 'start',
        label: container.dataset.which === 'goal' ? 'Target diagram' : 'Exercise diagram',
      });
    }
  } catch {
    for (const container of previews) {
      if (container.dataset.which !== 'start' || container.querySelector('button')) continue;
      retry(container, drawBook);
    }
  }
  window.dispatchEvent(new Event('resize'));
}
if (previews.length) drawBook();

// Start with the system preference. Overview loops while in view, so give
// the reader one switch for the whole page without changing lesson progress.
const toggle=document.querySelector('.motion-toggle');
const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
const preference=new EventTarget();
function setStills(still) {
  preference.matches=still;
  if(toggle) {
    toggle.dataset.still=String(still);
    toggle.textContent=still ? 'Play animations' : 'Show stills';
    toggle.hidden=false;
  }
  preference.dispatchEvent(new Event('change'));
}
setStills(motion.matches);
motion.addEventListener('change',()=>setStills(motion.matches));
toggle?.addEventListener('click',()=>setStills(!preference.matches));
const finish=document.querySelector('.course-finish');
if(finish) mountCelebration(finish, preference);

// Overview figures keep their existing click-through links. Replay lives
// on the artwork inside the lesson deck.
for (const container of document.querySelectorAll('[data-intro-circuit]')) container.innerHTML = introDiagram();
for (const container of document.querySelectorAll('[data-lesson-art]')) {
  const name=container.dataset.lessonArt;
  const interactive=Boolean(container.closest('.deck'));
  if(originalExerciseIds.includes(name)) {
    const variant='pair';
    container.dataset.artKind='exercise';
    mountExercise(container,name,{variant,interactive,label:container.dataset.artLabel});
  } else {
    container.dataset.artKind='rule';
    mountRule(container,name,{interactive,preference});
  }
}

requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));

export async function loadEditor(root, frame) {
  const lessonId = root.dataset.lessonId;
  try {
    const source = originalExercises[lessonId] ?? (await bookExercises())[lessonId];
    if (!source) throw new Error('Missing exercise');
    if (root.querySelector('.zx-load-retry')) drawBook();
    const lesson = { ...source };
    if (root.dataset.rules) lesson.rules = root.dataset.rules.split(/\s+/).filter(Boolean);
    frame.contentWindow.postMessage({ type: 'zx-online:load', lessonId, lesson }, window.location.origin);
  } catch {
    retry(frame.parentElement, () => loadEditor(root, frame));
  }
}
