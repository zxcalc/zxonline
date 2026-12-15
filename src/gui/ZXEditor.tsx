import { useState, useEffect, useMemo, useRef } from "preact/hooks";
import { setSpiderPhase } from "../lib/Playground";
import GraphEditor from "./GraphEditor";
import { GraphTool } from "./GraphEditor";
import Graph from "../lib/Graph";
import StylePanel, { PaletteHandler } from "./StylePanel";
import Toolbar from "./Toolbar";
import { initialGraphForLesson, isLessonSolved, isSpecSolved, lessonHint, LessonSpec } from "../lib/Lessons";
import { ALL_RULES, RULE_LABELS, RuleName } from "../lib/Rewrites";

// One editor for lessons and for free play, with flags flipped:
//   lesson     an exercise handed in as data: where it starts, the goal, and
//              the rules that may be used. The diagram can then only be changed
//              by those rules, so whatever the learner reaches was derived legally.
//   lessonId   one of the lessons written into Lessons.ts (used when no
//              `lesson` is given).
//   embedMode  no building tools or side panel.
type ZXEditorProps = {
  embedMode?: boolean;
  lessonId?: string;
  lesson?: LessonSpec;
};

const ZXEditor = ({ embedMode = false, lessonId, lesson }: ZXEditorProps) => {
  const startGraph = () => lesson?.start ?? initialGraphForLesson(lessonId) ?? new Graph();
  const [graph, setGraph] = useState<Graph>(startGraph);
  // Undo: the diagrams that were committed before this one, and those undone.
  const committed = useRef<Graph>(graph);
  const [undoStack, setUndoStack] = useState<Graph[]>([]);
  const [redoStack, setRedoStack] = useState<Graph[]>([]);
  const [animating, setAnimating] = useState(false);
  const [restores, setRestores] = useState(0);
  const freeEdit = lesson === undefined;
  const rules = new Set<RuleName>(lesson?.rules ?? ALL_RULES);
  const [enabled, setEnabled] = useState<boolean>(true);
  const [tool, setTool] = useState<GraphTool>("select");
  const drag = useRef<PaletteHandler>();
  const [selectedNodes, setSelectedNodes] = useState<Set<number>>(new Set());
  const [selectedEdges, setSelectedEdges] = useState<Set<number>>(new Set());
  const [solved, setSolved] = useState<boolean>(false);
  const [ruleCount, setRuleCount] = useState(0);
  const [helpUnlocked, setHelpUnlocked] = useState(false);
  const [appliedRule, setAppliedRule] = useState<RuleName | undefined>(undefined);
  const appliedTimer = useRef<number | undefined>(undefined);
  const showStylePanel = !embedMode && freeEdit;

  // A drag preview is provisional until the pointer is released.
  const saved = committed.current;
  const hint = useMemo(() => lesson?.hint ? lessonHint(lesson, saved, undoStack, helpUnlocked || ruleCount >= lesson.hint.after) : undefined,
    [lesson, saved, undoStack, helpUnlocked, ruleCount]);
  useEffect(() => {
    // After a detour, leave the optional help available through Undo and Restart.
    if (hint?.previous) setHelpUnlocked(true);
  }, [hint]);
  useEffect(() => {
    const solvedNow = lesson ? isSpecSolved(lesson, saved) : isLessonSolved(lessonId, saved);
    if (solvedNow === solved) {
      return;
    }

    setSolved(solvedNow);
    if (solvedNow) {
      window.parent?.postMessage(
        { type: "zx-online:lesson-solved", lessonId: lesson?.id ?? lessonId },
        window.location.origin
      );
    }
  }, [saved, lessonId, lesson, solved]);

  const updateFromGui = (tikz: string) => {
    // stub
  };

  const [selected] = selectedNodes;
  const spider = freeEdit && !animating && selectedNodes.size === 1 && graph.isSpider(selected)
    ? graph.node(selected) : undefined;
  const changePhase = (phase: [number, number]) => {
    if (!spider) return;
    const next = setSpiderPhase(graph, spider.id, phase);
    if (!next.equals(graph)) handleGraphChange(next, true);
  };

  // handle a graph change from the graph editor. "commit" says the document should be updated
  // and an undo step registered.
  const handleGraphChange = (g: Graph, commit: boolean, rule?: RuleName) => {
    setGraph(g);

    if (commit) {
      if (!g.equals(committed.current)) {
        // Count completed rewrites once, including any automatic clean-up.
        // Help stays unlocked if the learner undoes a step or starts again.
        if (rule && lesson?.hint) setRuleCount(n => n + 1);
        setUndoStack(stack => [...stack, committed.current]);
        setRedoStack([]);
        committed.current = g;
      }
      const value = g.tikz();
      updateFromGui(value);
    }
  };

  const restore = (g: Graph) => {
    setAnimating(false);
    setRestores(n => n + 1);
    window.clearTimeout(appliedTimer.current);
    setAppliedRule(undefined);
    committed.current = g;
    setGraph(g);
    setSelectedNodes(new Set());
    setSelectedEdges(new Set());
    document.getElementById("graph-editor")?.focus();
  };

  const undo = () => {
    // A rewrite in flight still has its own undo step to consume.
    if (animating) return restore(committed.current);
    if (undoStack.length === 0) return;
    setRedoStack(stack => [...stack, committed.current]);
    restore(undoStack[undoStack.length - 1]);
    setUndoStack(stack => stack.slice(0, -1));
  };

  const redo = () => {
    if (animating || redoStack.length === 0) return;
    setUndoStack(stack => [...stack, committed.current]);
    restore(redoStack[redoStack.length - 1]);
    setRedoStack(stack => stack.slice(0, -1));
  };

  // Restart and returning via a hint are both single, reversible steps.
  const returnTo = (g: Graph) => {
    if (g.equals(committed.current)) return restore(committed.current);
    setUndoStack(stack => [...stack, committed.current]);
    setRedoStack([]);
    restore(g);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.tagName === "INPUT") return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleSelectionChanged = (selectedNodes: Set<number>, selectedEdges: Set<number>) => {
    setSelectedNodes(selectedNodes);
    setSelectedEdges(selectedEdges);
  };

  return (
    <div class={showStylePanel ? "zx-playground" : undefined}
      style={{ height: "100%", width: "100%", overflow: "hidden", position: "relative" }}>
      <div class="zx-board">
        <Toolbar
          freeEdit={freeEdit && !embedMode}
          hint={!solved && hint ? {
            text: hint.text,
            back: hint.back,
            recover: hint.previous && !animating ? () => returnTo(hint.previous!) : undefined,
          } : undefined}
          canUndo={animating || undoStack.length > 0}
          canRedo={!animating && redoStack.length > 0}
          canRestart={!freeEdit || lessonId !== undefined}
          onUndo={undo}
          onRedo={redo}
          onRestart={() => returnTo(startGraph())}
          tool={tool}
          onToolChanged={t => {
            setTool(t);
            document.getElementById("graph-editor")?.focus();
          }}
        />
        <div style={{ flex: "1 1 auto", minHeight: 0 }}>
          <GraphEditor
            tool={tool}
            onToolChanged={setTool}
            enabled={enabled}
            graph={graph}
            saved={saved}
            onGraphChange={handleGraphChange}
            onAnimating={setAnimating}
            restores={restores}
            selectedNodes={selectedNodes}
            selectedEdges={selectedEdges}
            onSelectionChanged={handleSelectionChanged}
            palette={showStylePanel ? drag : undefined}
            rules={rules}
            freeEdit={freeEdit}
            fit={!freeEdit || embedMode}
            onRuleApplied={rule => {
              setAppliedRule(rule);
              window.clearTimeout(appliedTimer.current);
              appliedTimer.current = window.setTimeout(() => setAppliedRule(undefined), 1100);
            }}
          />
        </div>
        {lesson !== undefined && (
          // the rules this exercise allows; the one just used lights up
          <div class="zx-rules">
            {ALL_RULES.filter(r => rules.has(r)).map(r => (
              <span key={r} class={r === appliedRule ? "zx-rule is-applied" : "zx-rule"}>
                {RULE_LABELS[r]}
              </span>
            ))}
          </div>
        )}
      </div>
      {showStylePanel && <StylePanel spider={spider} onPhaseChanged={changePhase} onDrag={drag} disabled={animating} />}
    </div>
  );
};

export default ZXEditor;
