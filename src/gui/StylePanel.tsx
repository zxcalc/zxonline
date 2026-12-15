import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { NodeData, ZXNodeType } from "../lib/Data";
import type { Stamp } from "../lib/Playground";
import { parseTurns, turnsLabel } from "../lib/Turns";
import { ZXNodeStyles } from "../lib/ZXStyles";
import { blobPath, phaseInk, phaseName, phasePath } from "../../website/spider-ink.js";

export type PaletteHandler = (item: Stamp, action: "preview" | "drop" | "cancel" | "keyboard",
  x: number, y: number, touch: boolean) => boolean;

interface StylePanelProps {
  spider?: NodeData;
  disabled: boolean;
  onPhaseChanged: (phase: [number, number]) => void;
  onDrag: { current?: PaletteHandler };
}

const pieces = [
  { type: ZXNodeType.Z, label: "Green spider" },
  { type: ZXNodeType.X, label: "Red spider" },
  { type: ZXNodeType.Hadamard, label: "Hadamard" },
] as const;

function token(item: Stamp) {
  const type = "type" in item ? item.type : undefined;
  const phase = "phase" in item ? item.phase[0] / (2*item.phase[1]) : 0;
  const fill = type ? ZXNodeStyles[type].fill : "#44544e";
  return <svg width="36" height="36" viewBox="-18 -18 36 36" aria-hidden="true">
    {type === ZXNodeType.Hadamard ? <rect x="-10" y="-10" width="20" height="20" rx="2" fill={fill}/> :
      <path d={blobPath(type ? 15 : 13.5)} fill={fill} />}
    {phase !== 0 && <path d={phasePath(13.5,phase)} fill={phaseInk}/>}
  </svg>;
}

const StylePanel = ({ spider, disabled, onPhaseChanged, onDrag }: StylePanelProps) => {
  const phase = spider ? turnsLabel(spider.phase) : "";
  const [draft, setDraft] = useState(phase || "1/7");
  const input = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  const keepCustom = useRef(false);
  const [ghost, setGhost] = useState<{ item: Stamp; x: number; y: number }>();
  const pressed = useRef<{ item: Stamp; x: number; y: number; id: number; moved: boolean }>();
  const value = parseTurns(draft);
  // Keep the custom amount available for another drop. A fresh selection
  // or an edit of the selected spider shows its exact total again.
  useLayoutEffect(() => {
    if (spider && !keepCustom.current) setDraft(phase);
  }, [phase, spider?.id]);
  useLayoutEffect(() => { keepCustom.current = false; });

  const cancel = () => {
    if (pressed.current) onDrag.current?.(pressed.current.item,"cancel",0,0,false);
    pressed.current = undefined;
    setGhost(undefined);
  };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") cancel(); };
    window.addEventListener("keydown",escape);
    window.addEventListener("blur",cancel);
    return () => { window.removeEventListener("keydown",escape); window.removeEventListener("blur",cancel); };
  }, []);
  const swatch = (item: Stamp, label: string, custom = false) => {
    const active = "phase" in item && spider && !custom && spider.turns === item.phase[0]/(2*item.phase[1]);
    return (
      <button type="button" key={label} class={custom ? "zx-custom-turn" : undefined}
        title={"phase" in item ? label + " · Drag to add, tap to set" : label}
        aria-label={label} aria-pressed={active} disabled={disabled || (custom && !value)}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          pressed.current = {item,id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
          // Finish typing before the drag. A later drop may focus the board
          // and select a different spider. Only the drop should change it.
          input.current?.blur();
        }}
        onPointerMove={event => {
          const p = pressed.current;
          if (!p || p.id !== event.pointerId) return;
          const {clientX:x,clientY:y} = event;
          if (!p.moved && Math.hypot(x-p.x,y-p.y) < 4) return;
          p.moved = true;
          const onPaper = onDrag.current?.(p.item,"preview",x,y,event.pointerType === "touch");
          setGhost(onPaper ? undefined : {item:p.item,x,y});
        }}
        onPointerUp={event => {
          const p = pressed.current;
          if (!p || p.id !== event.pointerId) return;
          pressed.current = undefined;
          setGhost(undefined);
          if (p.moved) {
            const placed = onDrag.current?.(p.item,"drop",event.clientX,event.clientY,event.pointerType === "touch");
            keepCustom.current = custom && !!placed;
          } else if ("phase" in p.item && spider) onPhaseChanged(p.item.phase);
        }}
        onPointerCancel={cancel} onLostPointerCapture={cancel}
        onClick={event => {
          // Keyboard activation offers the same pieces without a pointer drag.
          if (event.detail !== 0) return;
          if ("phase" in item) onPhaseChanged(item.phase);
          else onDrag.current?.(item,"keyboard",0,0,false);
        }}>
        {token(item)}
      </button>
    );
  };

  return (
    <aside class="zx-palette" aria-label="Drag pieces onto the board and add turns to spiders">
      <div class="zx-pieces" role="group" aria-label="Drag onto the board">
        {pieces.map(({type,label})=>swatch({type},label))}
      </div>
      <div class="zx-turns" role="group" aria-label="Drag to add a turn, or tap to set the selected spider’s turn">
        {Array.from({length:8},(_,i)=>swatch({phase:[i,4]},phaseName(i/8)))}
      </div>
      <div class="zx-custom">
        <label for="phase-field">Turns</label>
        {swatch({phase:value ?? [0,1]},"Custom turn",true)}
        <input ref={input} id="phase-field" type="text" value={draft} disabled={disabled} placeholder="0"
          title="Drag to add this turn, or press Enter to set the selected spider’s turn" aria-invalid={!value}
          onFocus={e => e.currentTarget.select()}
          onInput={e => { edited.current = true; setDraft(e.currentTarget.value); }}
          onKeyDown={e => {
            if (e.key === "Escape") {
              e.currentTarget.value = phase;
              setDraft(phase);
              edited.current = false;
            } else if (e.key === "Enter" && value) {
              edited.current = true;
            } else return;
            e.preventDefault();
            if (spider) document.getElementById("graph-editor")?.focus();
            else e.currentTarget.blur();
          }}
          onBlur={e => {
            const next = parseTurns(e.currentTarget.value);
            if (edited.current && next && spider && !pressed.current) onPhaseChanged(next);
            edited.current = false;
            if (!next) setDraft(phase);
          }} />
        {!value && <span role="alert">Use a fraction or decimal.</span>}
      </div>
      {ghost && <div class="zx-stamp" aria-hidden="true" style={{left:ghost.x,top:ghost.y}}>{token(ghost.item)}</div>}
    </aside>
  );
};

export default StylePanel;
