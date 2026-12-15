# ZX Online

[Overview](https://zxsketch.com/ZXOnline/) · [Learn](https://zxsketch.com/ZXOnline/slides.html) · [Playground](https://zxsketch.com/ZXOnline/playground.html)

Learn has 26 numbered slides and a celebration between the final proof and the bonus exercises. Ten exercises introduce the rules, followed by five bonus exercises at slide indices 21–25. The editor and Overview use the same diagrams.

## Run locally

Use Node 24 from the repository root.

```sh
npm ci
npm run build:website
node website/scripts/serve-website.mjs --port 8770
```

Open [ZX Online](http://127.0.0.1:8770/). The server binds to localhost and serves the fonts and runtime assets locally. Rebuild after changing the editor in `src/`. The build refreshes `website/zx-canvas/` for local use and assembles the static site in `out/site/`. Publish the contents of that directory at the site root or a subdirectory. All asset paths are relative.

## Artwork and exercises

The introduction shows the same circuit in two static SVG drawings. The circuit, lesson diagrams, exercise previews and editor use the same white phase wedges. Rule illustrations loop while in view on Overview and on the active Learn slide. Both respect the reduced-motion preference. Overview also has **Show stills** and **Play animations**. All exercise previews, including yanking, show static start/target pairs. Multistep exercise solutions never animate.

All 15 exercises open the editor. The first ten restrict the available rules as the course introduces them. The five book challenges allow the full set. **See Goal** covers the board with the start and target. **Hide Goal** or Escape uncovers the same attempt.

The playable board fits the visible drawing, including the outer arcs. Each authored cubic in `original-exercises.js` supplies the same control points to the preview and the editor. Dragging a spider carries its nearby handles along and gradually lets the wire find its new shape. Diagonal wires ease into spiders, aligned rows and columns stay straight, and a Hadamard follows the tangent of the wire through it.

The five added challenges come from *Picturing Quantum Software*: the larger bialgebra diagram in Eq. (3.70), Exercise 3.11, and the phase-gadget problems in Exercise 3.12(a), (d) and (b). Their starts and targets are stored in `course/graphs.json`. The independent tensor check in `scripts/check-endpoints.mjs` compares the starts and targets with ordered boundaries, up to a nonzero scalar.

## Editor and progress

The editor checks the colours, phases, connectivity, wire multiplicities and ordered boundary of the result against the accepted targets. The positions of the spiders can differ. Yanking also requires every bend to be released. Each exercise keeps its own diagram and undo history while the deck is open. **Undo** and **Start again** can interrupt a rewrite in progress.

The section 2 Spider Fusion exercise uses the same starting diagram for the preview and editor. One wire connects the green and red groups. Four fusions reach the one-wire goal in any order. The illustrative pair adds 15/32 and 1/8 of a turn. The exercise uses six different initial fractions that add up to two full turns on green and one on red, leaving both spiders blank. Leg Chop first becomes available in section 5.

Navigation progress persists in local browser storage for that origin. **Unlock all** synchronizes Overview and already-open Learn tabs and permits skipping exercises without marking them solved or firing confetti. Solving the Final Exercise lights up **Congrats!!** on Overview and on the next Learn slide. **Do more exercises?** continues to the bonus exercises. **Start over** resets navigation, credit and attempts in those tabs. Reloading discards in-memory attempts.

## Verification

`npm run test:zx` checks the graph rewrites, pen gestures, phase arithmetic, artwork, progress, confetti, cross-tab resets and all 16 accepted targets. These tests run separately from the legacy parser and wire suite, which still has TypeScript and import errors.

With the server running, Playwright available and Chrome installed, run the optional browser checks in separate browser contexts. Use `ZX_URL` for another site, including the trailing slash. The WebKit commands use Playwright’s WebKit browser.

```sh
node scripts/solve-course.cjs --detours --pins
W=360 H=640 node scripts/solve-course.cjs --touch --alt --pairs --reduce --pins --detours
node scripts/check-playground.cjs
node scripts/check-playground.cjs --touch --reduce
node scripts/check-playground.cjs --webkit
node scripts/check-goals.cjs
node scripts/check-goals.cjs --webkit
node scripts/check-loading.cjs
node scripts/check-framing.cjs
node scripts/check-framing.cjs --webkit
```

Both course runs start with empty storage and use pointer gestures and the visible controls to finish. `--detours` tries wrong turns in the two hardest main exercises, follows a hint back and checks Undo. `--pins` verifies that a spider can take the place of a pin.

## Live exercises

Every exercise slide in `slides.html` is a `[data-zx-exercise]` stage holding the
static goal artwork and an editor iframe (`zx-canvas/index.html?embed=1&lesson=<id>&host=1`).
When the editor posts `{ type: "zx-online:ready", lessonId }`, `zx-exercise.js`
checks the frame and origin before asking `lesson-additions.js` to send
`{ type: "zx-online:load", lessonId, lesson }`. The original lessons load
from `original-exercises.js` independently of the shared book request for
`course/graphs.json`. Failed book requests can be retried in the page.
The rules an exercise allows are listed in `data-rules` on its stage
(`yank fusion identity hadamard colour hopf copy bialgebra pi`). Omit the attribute to allow them all. Each name covers both directions of the rule.
When the diagram matches the goal the editor posts `zx-online:lesson-solved`,
exactly as before.

## Turns

Read the white wedge anticlockwise from the right. A quarter turn fills the upper-right quadrant and a half turn fills the top half. A full turn leaves a blank spider. Fusion adds the turns. Splitting lets you transfer a quarter turn at a time while keeping the total fixed.

Drag a wedge onto a spider in Playground to add its turn. Dragging two quarter turns gives a half turn. A full turn wraps back to zero. For other turns, enter a fraction or decimal and drag the custom wedge as many times as you like. To set a turn directly, select a spider and tap a wedge or press Enter in the field. Tap the blank wedge to clear the turn. Escape discards an edit. Learn only permits changes through the rules of the exercise.

## Playground

Drag a green spider, red spider or Hadamard from the palette. Drop it onto a wire to insert it. A box dropped on blank paper brings two short wire ends.

Select the pen nib or press **P** to draw. A stroke can start or finish at a spider, a loose end or anywhere on the page. Drawing on blank paper creates a wire with two boundary points. The editor fits the natural curve of a stroke, keeping deliberate bends as a few editable pins. Tap the nib again or press Escape to go back to the exercise gestures, including cuts and loops. Shift-drag selects a group.

## Gestures

When a gesture fits more than one allowed rule, the editor offers the rules by name.
The allowed rules are named under the diagram, and the one just used lights up.
**Hint** appears after six rule applications in the push-through exercise and ten in the final proof. If a student has reached a useful intermediate diagram and taken a detour, **Another hint** can offer a return to that diagram sooner. The return is optional and Undo restores the detour.

| Gesture | Rules |
|---|---|
| Drag a spider onto a directly connected spider of the same colour | Spider fusion. Overlap them to preview the combined turn. |
| Drag two connected spiders of opposite colours into each other | Copy, Half-turn push or Bialgebra. Either spider can be dragged. The colours pass through each other before splitting onto the wires. |
| Drag green onto green or red onto red in a square | The four spiders collapse to two. If the wires crossed in the middle before you started dragging, the spiders pass back through. On an open square the lower corners each disappear in a puff. This works across a diagonal and in the five-wire challenge. If the same pair identifies several squares, draw a loop around the intended square. |
| Drag a spider onto a box | Colour change. |
| Drag a box into a spider | The spider changes colour and a box shoots along each other wire. A pair cancels where the boxes meet. |
| Drag a box onto another box | The two boxes cancel. |
| Double-tap a spider | Colour change, Identity (removing it) |
| Double-tap a wire | Add a green or red identity or two boxes. Near a pin, a new spider replaces the dot and keeps the arc. |
| Draw a line across doubled wires | Leg chop, for every doubled pair the line crosses |
| Shake a spider back and forth around its starting point, or select it and press **S** | Tap a wire to switch spiders, or drag it onto a spider. Tap either spider to give it a quarter turn from the other. **Split** applies the preview in one move. Tap anywhere else, press Escape or choose **Cancel** to leave the diagram alone. Movable wires have a grey outline and sway towards the other spider. Reduced motion keeps the outline steady. |
| Draw a line through a Z and an X spider | Leg chop backwards |
| Draw a loop around spiders | Square popping, reverse Bialgebra or reverse Copy. The same crossing check applies. |
| Drag a wire and hold it still | Let go when the pushpin appears. It fades, leaving the bend in place. Hover over the wire to see its pins as dots. |
| Drag a dot and let go quickly | Releases just that bend. The wire springs back between the two neighbouring pins or endpoints. Pulling between pins leaves both in place. |
| Wiggle a wire back and forth while holding it | Yanking releases every pin on that wire. |

A line across a single wire does nothing. Two boxes that a rewrite brings next
to each other cancel by themselves. Two put on a wire on purpose stay.
