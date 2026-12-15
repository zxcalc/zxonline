import { useState } from "preact/hooks";
import { GraphTool } from "./GraphEditor";
import penIcon from "../../images/fountain-pen.svg";

interface ToolbarProps {
  tool: GraphTool;
  onToolChanged: (tool: GraphTool) => void;
  // show the building tools (off in a lesson and when embedded)
  freeEdit?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  canRestart?: boolean;
  hint?: { text: string; back?: string; recover?: () => void };
  onUndo?: () => void;
  onRedo?: () => void;
  onRestart?: () => void;
}

const Hint = ({ text, back, recover }: NonNullable<ToolbarProps["hint"]>) => {
  const [open, setOpen] = useState(false);
  return (
    <div class="zx-hint" onFocusOut={e => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
    }} onKeyDown={e => { if (e.key === "Escape") {
      setOpen(false);
      e.currentTarget.querySelector("button")?.focus();
    } }}>
      <button type="button" class="zx-text-button" aria-expanded={open} aria-controls="zx-hint-text"
        onClick={e => { e.currentTarget.focus(); setOpen(v => !v); }}>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none"
          stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M7.4 13 C7.4 10 4.5 10 4.5 6.7 A5.5 5.5 0 1 1 15.5 6.7 C15.5 10 12.6 10 12.6 13 Z" fill="#f0cc4b" />
          <path d="M8 15.5 H12 M9 18 H11" />
        </svg>
        {back ? "Another hint" : "Hint"}
      </button>
      <p id="zx-hint-text" role="status" hidden={!open} onPointerDown={e => e.preventDefault()}>
        {open && back && <button class="zx-hint-back" type="button" disabled={!recover}
          onClick={() => { setOpen(false); recover?.(); }}>{back}</button>}
        {open && text}
      </p>
    </div>
  );
};

const Toolbar = ({
  tool,
  onToolChanged,
  freeEdit = true,
  canUndo = false,
  canRedo = false,
  canRestart = false,
  hint,
  onUndo,
  onRedo,
  onRestart,
}: ToolbarProps) => {
  return (
    <div class="zx-toolbar">
      {hint && <Hint {...hint} />}
      {freeEdit && (
        <button type="button" class={tool === "pen" ? "zx-tool is-selected" : "zx-tool"}
          title="Draw wires (P)" aria-label="Draw wires" aria-pressed={tool === "pen"} aria-keyshortcuts="P"
          onClick={() => onToolChanged(tool === "pen" ? "select" : "pen")}>
          <img src={penIcon} width="25" height="25" draggable={false} alt="" />
        </button>
      )}
      <div class="zx-toolbar-group zx-toolbar-end">
        <button class="zx-text-button" onClick={onUndo} disabled={!canUndo} title="Undo">
          Undo
        </button>
        {freeEdit && (
          <button class="zx-text-button" onClick={onRedo} disabled={!canRedo} title="Redo">
            Redo
          </button>
        )}
        {canRestart && (
          <button class="zx-text-button" onClick={onRestart} disabled={!canUndo} title="Start again">
            Start again
          </button>
        )}
      </div>
    </div>
  );
};

export default Toolbar;
