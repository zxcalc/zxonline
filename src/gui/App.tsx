// Main entry point for ZX Online

import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import ZXEditor from "./ZXEditor";
import ConfigContext from "./ConfigContext";
import Config from "../lib/Config";
import { LessonJSON, LessonSpec, lessonFromJSON } from "../lib/Lessons";
import "./defaultvars.css";
import "./gui.css";

// How the editor is told what to show:
//
//   ?embed=1                    no building tools or side panel
//   ?lesson=<id>                one of the lessons written into Lessons.ts
//   ?lesson=<id>&bank=<url>     an exercise read from a JSON file of exercises
//                               (the course keeps them in website/course/graphs.json)
//   ?lesson=<id>&host=1         an exercise handed over by the page the editor
//                               is embedded in: the editor posts
//                               { type: "zx-online:ready", lessonId } to its
//                               parent, and the parent answers
//                               { type: "zx-online:load", lessonId, lesson }
//                               with the start, the goal and the allowed rules.
//
// In every case the editor posts { type: "zx-online:lesson-solved", lessonId }
// to its parent when the goal is reached.
const App = () => {
  const params = new URLSearchParams(window.location.search);
  const embedMode = params.get("embed") === "1";
  const lessonId = params.get("lesson") ?? undefined;
  const bank = params.get("bank");
  const fromHost = params.get("host") === "1";
  const waitsForData = lessonId !== undefined && (bank !== null || fromHost);

  const [lesson, setLesson] = useState<LessonSpec | undefined>(undefined);

  useEffect(() => {
    if (lessonId === undefined) return;
    if (bank !== null) {
      fetch(bank)
        .then(response => response.json())
        .then((all: { [id: string]: LessonJSON }) => {
          if (all[lessonId]) setLesson(lessonFromJSON(lessonId, all[lessonId]));
        })
        .catch(error => console.error("The exercise could not be loaded:", error));
      return;
    }
    if (!fromHost) return;
    const onMessage = (event: MessageEvent) => {
      const message = event.data;
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (!message || message.type !== "zx-online:load" || message.lessonId !== lessonId) return;
      setLesson(lessonFromJSON(lessonId, message.lesson as LessonJSON));
    };
    window.addEventListener("message", onMessage);
    window.parent?.postMessage({ type: "zx-online:ready", lessonId }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <ConfigContext value={new Config()}>
      {waitsForData && lesson === undefined ? <p role="status">Loading diagram…</p> : (
        <ZXEditor key={lesson?.id ?? "editor"} embedMode={embedMode} lessonId={lessonId} lesson={lesson} />
      )}
    </ConfigContext>
  );
};

export function renderApp(container: HTMLElement) {
  try {
    render(<App />, container);
  } catch (error) {
    console.error("Error rendering App:", error);
    container.innerHTML = `<div style="padding: 20px; color: red;">${error}</div>`;
  }
}

export default App;
