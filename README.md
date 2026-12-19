# PixelReplay – 16×16 Pixel Art Studio with Time-Lapse Replay

**Script Wars – Open Code | Task 02**

PixelReplay is a browser-based 16×16 pixel art studio built strictly with **HTML5**, **CSS3**, and **Vanilla JavaScript (ES6+)**—with zero external frameworks, zero Canvas, and zero third-party libraries. Every stroke, erase, flood-fill, undo, and redo operation is recorded into a chronological timeline so users can watch their artwork reconstruct itself from a blank grid via **Time-Lapse Replay**.

---

## Features

### Mandatory Features
- **Interactive 16×16 Pixel Grid**: Dynamically generated 256 DOM `<div class="pixel" data-index="0..255">` cells using CSS Grid (`repeat(16, 1fr)`).
- **Single-Click & Continuous Drag Painting**: Smooth painting via Pointer Events (`pointerdown`, `pointermove`, `pointerup`, `pointercancel`) and event delegation on `#pixel-grid`, stopping cleanly even if the pointer is released outside the grid.
- **Colour Palette & Custom Picker**: 12 curated swatches plus a native `<input type="color">` picker and live hex readout.
- **Eraser Tool**: Restores painted cells to their unpainted default state and records erasures in both Undo/Redo history and the Replay timeline.
- **Branching Undo / Redo**: Array-based `undoStack` and `redoStack` with `Ctrl+Z`, `Ctrl+Y`, and `Ctrl+Shift+Z` shortcuts. Painting after an Undo automatically clears the Redo branch.
- **Time-Lapse Replay Engine**: Reconstructs the artwork from a blank grid using a separate chronological `actionLog`, supporting `1×` (150 ms), `2×` (75 ms), and `4×` (37.5 ms) speeds, live speed switching during playback, editing locks during replay, and safe cancellation.
- **Automatic `localStorage` Persistence**: Saves and restores grid state, `undoStack`, `redoStack`, `actionLog`, selected colour, and replay speed under `pixelReplayState`, with safe fallback on corrupted JSON.
- **Clear Board**: Cancels active replay, clears the grid and all history/logs, and persists the blank state.

### Optional Enhancements Implemented
- **Paint Bucket (Flood Fill)**: BFS flood-fill tool (`floodFill`) that fills connected matching pixels as a single atomic Undo/Redo & Replay transaction.
- **Export Artwork as SVG**: Generates a crisp, Canvas-free `512×512` SVG (`shape-rendering="crispEdges"`) download.
- **Clear Confirmation Modal**: Accessible confirmation dialog (`role="dialog"`, `aria-modal="true"`, `Escape` key support) before clearing the board.
- **Keyboard & Screen-Reader Accessibility**: High-contrast `:focus-visible` rings, `aria-label`s, `aria-pressed` states, and `aria-live="polite"` status indicators.

---

## Technologies Used

- **HTML5**: Semantic layout, `<input type="color">`, ARIA attributes, and accessible modal dialog.
- **CSS3**: CSS Grid (`16 × 16`), custom properties (`:root` design tokens), responsive media queries, and GPU-composited progress bar transitions (`transform: scaleX(...)`).
- **Vanilla JavaScript (ES6+)**:
  - **Event Delegation**: Single set of pointer listeners on `#pixel-grid` and click delegation on `#color-palette`.
  - **Pointer Events & Capture**: `setPointerCapture` + `document.elementFromPoint` for accurate drag tracking.
  - **JavaScript Arrays & `Set`**: `undoStack`, `redoStack`, `actionLog`, and `visitedCells` (`Set`).
  - **`setTimeout` + Cancellation Token**: Deterministic replay scheduling with `replaySessionId`.
  - **`localStorage`**: Client-side persistence without a backend.

---

## Project Structure

```text
pixel-replay/
│
├── index.html          # Application markup, panels, 16×16 grid container, modal
├── css/
│   └── style.css       # Dark studio theme, CSS Grid, responsive breakpoints
├── js/
│   └── script.js       # Grid generation, pointer tracking, history, replay, persistence
├── screenshots/
│   ├── README.md       # Screenshot gallery notes
│   ├── 01-studio-interface.png
│   ├── 02-pixel-art-drawing.png
│   ├── 03-undo-redo-state.png
│   ├── 04-timelapse-replay.png
│   ├── 05-mobile-responsive.png
│   └── pixelreplay-persisted.png
├── vercel.json         # Static deployment config for Vercel
├── README.md           # Project documentation & required technical answers
└── .gitignore          # Ignored OS/editor/temp files
```

---

## How to Run Locally

1. Clone or download the `pixel-replay/` folder.
2. Open `pixel-replay/index.html` directly in any modern browser (Chrome, Edge, Firefox, Safari), **or** serve it locally:
   ```bash
   cd pixel-replay
   python -m http.server 8000
   ```
   Then visit `http://localhost:8000`.

---

## Implementation Details

- **Grid Generation (`createGrid`)**: Loops `0..255` using a `DocumentFragment` to insert 256 `<div class="pixel" data-index="...">` elements into `#pixel-grid`.
- **Pointer Tracking (`handlePointerDown`, `handlePointerMove`, `handlePointerUp`)**: Uses `setPointerCapture` on `#pixel-grid` and `document.elementFromPoint(e.clientX, e.clientY)` during `pointermove` so dragging works smoothly across cells and stops cleanly if released outside the grid.
- **Persistence (`saveState`, `loadState`)**: Serializes `{ gridState, undoStack, redoStack, actionLog, selectedColor, replaySpeed }` to `localStorage` under `pixelReplayState` after committed strokes, undo/redo, and clear board. `loadState()` wraps `JSON.parse` in `try/catch` and validates array lengths so corrupted storage never crashes the app.

---

## Required Question 1

> **"When I drag across 5 cells in one go, what exact data are you pushing to undoStack? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?"**

### What gets pushed to `undoStack`

When you press the pointer, drag across 5 cells (for example, indices `17, 18, 19, 20, 21` painted with `#8B5CF6` over blank `null` cells), and release the pointer, `startDrawing()` initializes a single `currentStroke` object and `commitStroke()` pushes **one** transaction object onto `undoStack`:

```javascript
{
  type: "stroke",
  changes: [
    { index: 17, oldColor: null, newColor: "#8B5CF6" },
    { index: 18, oldColor: null, newColor: "#8B5CF6" },
    { index: 19, oldColor: null, newColor: "#8B5CF6" },
    { index: 20, oldColor: null, newColor: "#8B5CF6" },
    { index: 21, oldColor: null, newColor: "#8B5CF6" }
  ]
}
```

- **Why 5 cells become 1 transaction**: `startDrawing()` creates `currentStroke` on `pointerdown`, `paintPixel()` appends each newly modified cell to `currentStroke.changes` during `pointermove`, and `commitStroke()` pushes `currentStroke` to `undoStack` only once on `pointerup` / `pointercancel`.
- **What is stored per cell**: Each entry stores the cell `index` (`0..255`), its `oldColor` before the stroke (`null` if blank, or hex string if previously painted), and its `newColor` (`#8B5CF6` for Brush, or `null` for Eraser).

### How duplicate cell visits are prevented

`script.js` maintains a `Set` named `visitedCells` for the active gesture:

```javascript
function paintPixel(index) {
  if (index < 0 || index >= TOTAL_PIXELS) return;

  // Prevent duplicate recording of the same cell during one continuous stroke
  if (visitedCells.has(index)) return;
  visitedCells.add(index);

  const oldColor = gridState[index];
  const newColor = getTargetColorForActiveTool();

  if (oldColor === newColor) return;

  gridState[index] = newColor;
  updatePixelElement(index, newColor);

  currentStroke.changes.push({
    index,
    oldColor,
    newColor
  });
}
```

- `visitedCells.clear()` runs in `startDrawing()` and `commitStroke()`.
- The **first** time the pointer enters cell `19`, `visitedCells.has(19)` is `false`, so `19` is added to `visitedCells`, `oldColor` is captured once, and `{ index: 19, oldColor, newColor }` is pushed to `currentStroke.changes`.
- If the pointer moves back over cell `19` during the same drag, `visitedCells.has(19)` is `true` and `paintPixel(19)` returns immediately—so `oldColor` is never overwritten and no duplicate entry is added.

---

## Required Question 2

> **"For the replay feature, are you reading from undoStack or a separate log? Show me what happens in your code if I change the speed or hit Clear Board while a replay is running."**

### Separate chronological `actionLog` (not `undoStack`)

Replay reads from a **separate chronological array `actionLog`**, never from `undoStack`.

If a user paints a stroke, undoes it, and redoes it, `undoStack` only reflects the current state of the history stack—not the timeline of what happened. `actionLog` records every committed event in order (`"stroke"`, `"undo"`, and `"redo"`):

- `"stroke"` / `"redo"` → `replayNextAction()` applies `change.newColor`.
- `"undo"` → `replayNextAction()` applies `change.oldColor`.

When `startReplay()` runs, it locks editing via `setEditingLocked(true)`, resets the visible DOM grid to blank (`renderGrid(Array(TOTAL_PIXELS).fill(null))`), increments `replaySessionId`, and steps through `actionLog[0 .. actionLog.length - 1]` using `setTimeout`.

### What happens if you change speed while a replay is running

```javascript
function changeReplaySpeed(newSpeed) {
  if (![1, 2, 4].includes(newSpeed)) return;
  replaySpeed = newSpeed;
  // ...updates active speed button & metaSpeedEl...
  if (isReplaying) {
    replayStatusTextEl.textContent = `Replaying ${replayIndex} of ${actionLog.length} operations at ${replaySpeed}× speed.`;
  } else {
    saveState();
  }
}
```

Speed buttons remain enabled during replay. Changing `replaySpeed` (`1`, `2`, or `4`) updates the variable immediately without resetting `replayIndex`, without restarting `startReplay()`, and without spawning a second timer. The very next `setTimeout` scheduled at the end of `replayNextAction()` computes `const delay = BASE_REPLAY_INTERVAL_MS / replaySpeed;` (`150 ms`, `75 ms`, or `37.5 ms`), so playback seamlessly speeds up or slows down from the current step.

### What happens if you hit Clear Board while a replay is running

```javascript
function stopReplay() {
  replaySessionId += 1;
  if (replayTimerId !== null) {
    clearTimeout(replayTimerId);
    replayTimerId = null;
  }
  isReplaying = false;
  replayBtnLabelEl.textContent = "Replay Artwork";
  setEditingLocked(false);
}

function clearBoard() {
  stopReplay();
  resetGrid();
  renderGrid(gridState);
  // ...reset badges, progress bar, updateHistoryButtons(), saveState()...
}
```

1. `stopReplay()` increments the cancellation token `replaySessionId` and calls `clearTimeout(replayTimerId)`.
2. Even if a previously queued callback were to fire, `replayNextAction(sessionId)` checks `if (!isReplaying || sessionId !== replaySessionId) return;` at its very first line and exits without touching the DOM.
3. `resetGrid()` clears `gridState`, `undoStack`, `redoStack`, and `actionLog`, `renderGrid(gridState)` blanks all 256 pixels, and `saveState()` persists the cleared state.

---

## Screenshots / Demonstration

### 1. Studio Interface
![Studio Interface](screenshots/01-studio-interface.png)

### 2. Pixel Art Drawing (Click & Drag)
![Pixel Art Drawing](screenshots/02-pixel-art-drawing.png)

### 3. Undo & Redo Controls
![Undo and Redo State](screenshots/03-undo-redo-state.png)

### 4. Time-Lapse Replay Mode
![Time-Lapse Replay](screenshots/04-timelapse-replay.png)

### 5. Responsive Mobile Layout & Persistence
![Mobile Responsive Layout](screenshots/05-mobile-responsive.png)

![Persisted Artwork After Reload](screenshots/pixelreplay-persisted.png)

See [screenshots/README.md](screenshots/README.md) for details on each capture.

---

## Deployment (Vercel)

This project is pre-configured for static deployment on **Vercel** via `vercel.json` (no build step or dependencies required).

### Option A: Vercel Dashboard (GitHub Import)
1. Push the `pixel-replay/` folder to a GitHub repository.
2. Go to [vercel.com/new](https://vercel.com/new) and import your repository.
3. Set **Root Directory** to `pixel-replay` (or `.` if `index.html` is at repo root).
4. Keep **Framework Preset** as `Other`, leave **Build Command** empty, and set **Output Directory** to `.` (or leave default).
5. Click **Deploy**.

### Option B: Vercel CLI (Manual)
```bash
cd pixel-replay
npx vercel --prod
```
