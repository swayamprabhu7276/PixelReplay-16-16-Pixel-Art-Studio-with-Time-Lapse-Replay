"use strict";

/* ==========================================================================
   Constants & Configuration
   ========================================================================== */
const GRID_SIZE = 16;
const TOTAL_PIXELS = GRID_SIZE * GRID_SIZE;
const STORAGE_KEY = "pixelReplayState";
const BASE_REPLAY_INTERVAL_MS = 150;

const PALETTE_COLORS = [
  { name: "Black", hex: "#000000" },
  { name: "White", hex: "#FFFFFF" },
  { name: "Red", hex: "#EF4444" },
  { name: "Orange", hex: "#F97316" },
  { name: "Yellow", hex: "#EAB308" },
  { name: "Green", hex: "#22C55E" },
  { name: "Cyan", hex: "#22D3EE" },
  { name: "Electric Blue", hex: "#2563EB" },
  { name: "Purple", hex: "#8B5CF6" },
  { name: "Pink", hex: "#EC4899" },
  { name: "Brown", hex: "#92400E" },
  { name: "Grey", hex: "#64748B" }
];

/* ==========================================================================
   Application State
   ========================================================================== */
let gridState = Array(TOTAL_PIXELS).fill(null);
const undoStack = [];
const redoStack = [];
const actionLog = [];

let activeTool = "brush"; // "brush" | "eraser" | "bucket"
let selectedColor = "#8B5CF6";

// Pointer & stroke tracking state
let isDrawing = false;
let activePointerId = null;
let currentStroke = null;
const visitedCells = new Set();

// Replay engine state
let isReplaying = false;
let replaySpeed = 1;
let replayTimerId = null;
let replayIndex = 0;
let replaySessionId = 0;

/* ==========================================================================
   DOM References
   ========================================================================== */
const pixelGridEl = document.getElementById("pixel-grid");
const paletteEl = document.getElementById("color-palette");
const customColorPickerEl = document.getElementById("custom-color-picker");
const activeColorPreviewEl = document.getElementById("active-color-preview");
const currentColorHexEl = document.getElementById("current-color-hex");
const activeToolBadgeEl = document.getElementById("active-tool-badge");

const toolButtons = document.querySelectorAll(".tool-btn");
const undoBtn = document.getElementById("undo-btn");
const redoBtn = document.getElementById("redo-btn");
const replayBtn = document.getElementById("replay-btn");
const replayBtnLabelEl = document.getElementById("replay-btn-label");
const speedButtons = document.querySelectorAll(".speed-btn");

const replayStatusBadgeEl = document.getElementById("replay-status-badge");
const replayStatusTextEl = document.getElementById("replay-status-text");
const replayProgressBarEl = document.getElementById("replay-progress-bar");

const opsCountEl = document.getElementById("ops-count");
const metaSpeedEl = document.getElementById("meta-speed");
const saveStatusEl = document.getElementById("save-status");
const saveStatusTextEl = document.getElementById("save-status-text");

const clearBoardBtn = document.getElementById("clear-board-btn");
const clearModalEl = document.getElementById("clear-modal");
const cancelClearBtn = document.getElementById("cancel-clear-btn");
const confirmClearBtn = document.getElementById("confirm-clear-btn");
const exportSvgBtn = document.getElementById("export-svg-btn");

const pixelElements = [];

/* ==========================================================================
   Grid & Palette Initialization
   ========================================================================== */
function createGrid() {
  const fragment = document.createDocumentFragment();
  pixelElements.length = 0;

  for (let i = 0; i < TOTAL_PIXELS; i += 1) {
    const cell = document.createElement("div");
    cell.className = "pixel";
    cell.dataset.index = String(i);
    cell.setAttribute("role", "gridcell");
    const row = Math.floor(i / GRID_SIZE) + 1;
    const col = (i % GRID_SIZE) + 1;
    cell.setAttribute("aria-label", `Pixel row ${row} column ${col}`);
    fragment.appendChild(cell);
    pixelElements.push(cell);
  }

  pixelGridEl.innerHTML = "";
  pixelGridEl.appendChild(fragment);
}

function renderPalette() {
  const fragment = document.createDocumentFragment();

  PALETTE_COLORS.forEach(({ name, hex }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch-btn";
    btn.style.backgroundColor = hex;
    btn.dataset.color = hex;
    btn.title = `${name} (${hex})`;
    btn.setAttribute("aria-label", `Select ${name} (${hex})`);
    fragment.appendChild(btn);
  });

  paletteEl.innerHTML = "";
  paletteEl.appendChild(fragment);
  updateColorUI();
}

function updatePixelElement(index, color) {
  const cell = pixelElements[index];
  if (!cell) return;
  cell.style.backgroundColor = color ? color : "";
}

function renderGrid(sourceGrid = gridState) {
  for (let i = 0; i < TOTAL_PIXELS; i += 1) {
    updatePixelElement(i, sourceGrid[i]);
  }
}

/* ==========================================================================
   Tool & Colour Selection
   ========================================================================== */
function normalizeHex(hex) {
  return typeof hex === "string" ? hex.toUpperCase() : "#8B5CF6";
}

function setSelectedColor(hex) {
  selectedColor = normalizeHex(hex);
  if (activeTool === "eraser") {
    setActiveTool("brush");
  }
  updateColorUI();
}

function updateColorUI() {
  activeColorPreviewEl.style.backgroundColor = selectedColor;
  currentColorHexEl.textContent = selectedColor;
  customColorPickerEl.value = selectedColor.toLowerCase();

  const swatches = paletteEl.querySelectorAll(".swatch-btn");
  swatches.forEach((btn) => {
    const isMatch = normalizeHex(btn.dataset.color) === selectedColor;
    btn.classList.toggle("is-active", isMatch);
    btn.setAttribute("aria-pressed", String(isMatch));
  });
}

function setActiveTool(tool) {
  if (isReplaying) return;
  activeTool = tool;
  const labelMap = {
    brush: "Brush",
    eraser: "Eraser",
    bucket: "Fill"
  };
  activeToolBadgeEl.textContent = labelMap[tool] || "Brush";

  toolButtons.forEach((btn) => {
    const isMatch = btn.dataset.tool === tool;
    btn.classList.toggle("is-active", isMatch);
    btn.setAttribute("aria-pressed", String(isMatch));
  });
}

/* ==========================================================================
   Drawing & Pointer Interaction (Event Delegation + Set Deduplication)
   ========================================================================== */
function getTargetColorForActiveTool() {
  return activeTool === "eraser" ? null : selectedColor;
}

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

function floodFill(startIndex) {
  if (startIndex < 0 || startIndex >= TOTAL_PIXELS) return;

  const targetColor = selectedColor;
  const originalColor = gridState[startIndex];
  if (originalColor === targetColor) return;

  const queue = [startIndex];
  const visited = new Set([startIndex]);
  const changes = [];

  while (queue.length > 0) {
    const idx = queue.shift();
    gridState[idx] = targetColor;
    updatePixelElement(idx, targetColor);
    changes.push({
      index: idx,
      oldColor: originalColor,
      newColor: targetColor
    });

    const row = Math.floor(idx / GRID_SIZE);
    const col = idx % GRID_SIZE;
    const neighbors = [];

    if (row > 0) neighbors.push(idx - GRID_SIZE);
    if (row < GRID_SIZE - 1) neighbors.push(idx + GRID_SIZE);
    if (col > 0) neighbors.push(idx - 1);
    if (col < GRID_SIZE - 1) neighbors.push(idx + 1);

    for (const neighbor of neighbors) {
      if (!visited.has(neighbor) && gridState[neighbor] === originalColor) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }

  if (changes.length > 0) {
    const transaction = { type: "stroke", changes };
    undoStack.push(transaction);
    redoStack.length = 0; // Branching history: clear redo branch
    recordAction(transaction);
    updateHistoryButtons();
    saveState();
  }
}

function getPixelIndexFromPoint(clientX, clientY) {
  const target = document.elementFromPoint(clientX, clientY);
  if (!target || !target.classList || !target.classList.contains("pixel")) {
    return null;
  }
  const index = Number(target.dataset.index);
  return Number.isInteger(index) ? index : null;
}

function startDrawing(index) {
  isDrawing = true;
  visitedCells.clear();
  currentStroke = {
    type: "stroke",
    changes: []
  };
  paintPixel(index);
}

function handlePointerDown(e) {
  if (isReplaying) return;
  if (e.pointerType === "mouse" && e.button !== 0) return;

  const pixelEl = e.target.closest(".pixel");
  if (!pixelEl || !pixelGridEl.contains(pixelEl)) return;

  const index = Number(pixelEl.dataset.index);
  if (!Number.isInteger(index)) return;

  e.preventDefault();

  if (activeTool === "bucket") {
    floodFill(index);
    return;
  }

  activePointerId = e.pointerId;
  if (pixelGridEl.setPointerCapture) {
    try {
      pixelGridEl.setPointerCapture(e.pointerId);
    } catch (_) {
      // Ignore if pointer capture is unavailable in synthetic test events
    }
  }

  startDrawing(index);
}

function handlePointerMove(e) {
  if (!isDrawing || isReplaying) return;
  if (activePointerId !== null && e.pointerId !== activePointerId) return;

  const index = getPixelIndexFromPoint(e.clientX, e.clientY);
  if (index !== null) {
    paintPixel(index);
  }
}

function handlePointerUp(e) {
  if (!isDrawing) return;
  if (activePointerId !== null && e.pointerId !== activePointerId) return;

  if (pixelGridEl.releasePointerCapture && pixelGridEl.hasPointerCapture) {
    try {
      if (pixelGridEl.hasPointerCapture(e.pointerId)) {
        pixelGridEl.releasePointerCapture(e.pointerId);
      }
    } catch (_) {
      // Safe fallback
    }
  }

  commitStroke();
}

function commitStroke() {
  isDrawing = false;
  activePointerId = null;
  visitedCells.clear();

  if (currentStroke && currentStroke.changes.length > 0) {
    undoStack.push(currentStroke);
    // Branching history: any new stroke after Undo invalidates the Redo branch
    redoStack.length = 0;
    recordAction(currentStroke);
    updateHistoryButtons();
    saveState();
  }

  currentStroke = null;
}

/* ==========================================================================
   Undo / Redo History System
   ========================================================================== */
function recordAction(action) {
  actionLog.push({
    type: action.type,
    changes: action.changes.map((c) => ({ ...c }))
  });
}

function undo() {
  if (isReplaying || undoStack.length === 0) return;

  const transaction = undoStack.pop();
  for (const change of transaction.changes) {
    gridState[change.index] = change.oldColor;
    updatePixelElement(change.index, change.oldColor);
  }

  redoStack.push(transaction);
  recordAction({ type: "undo", changes: transaction.changes });
  updateHistoryButtons();
  saveState();
}

function redo() {
  if (isReplaying || redoStack.length === 0) return;

  const transaction = redoStack.pop();
  for (const change of transaction.changes) {
    gridState[change.index] = change.newColor;
    updatePixelElement(change.index, change.newColor);
  }

  undoStack.push(transaction);
  recordAction({ type: "redo", changes: transaction.changes });
  updateHistoryButtons();
  saveState();
}

function updateHistoryButtons() {
  undoBtn.disabled = isReplaying || undoStack.length === 0;
  redoBtn.disabled = isReplaying || redoStack.length === 0;
  replayBtn.disabled = isReplaying || actionLog.length === 0;
  opsCountEl.textContent = String(actionLog.length);

  if (!isReplaying) {
    if (actionLog.length === 0) {
      replayStatusBadgeEl.textContent = "Ready";
      replayStatusBadgeEl.className = "replay-badge";
      replayStatusTextEl.textContent = "Draw on the grid to record strokes for replay.";
      replayProgressBarEl.style.transform = "scaleX(0)";
    } else if (replayStatusBadgeEl.textContent !== "Complete") {
      replayStatusBadgeEl.textContent = "Ready";
      replayStatusBadgeEl.className = "replay-badge";
      replayStatusTextEl.textContent = `${actionLog.length} recorded operation${actionLog.length === 1 ? "" : "s"} ready to replay.`;
    }
  }
}

/* ==========================================================================
   Time-Lapse Replay Engine
   ========================================================================== */
function setEditingLocked(locked) {
  pixelGridEl.classList.toggle("is-locked", locked);
  toolButtons.forEach((btn) => {
    btn.disabled = locked;
  });
  customColorPickerEl.disabled = locked;
  paletteEl.querySelectorAll(".swatch-btn").forEach((btn) => {
    btn.disabled = locked;
  });
  undoBtn.disabled = locked || undoStack.length === 0;
  redoBtn.disabled = locked || redoStack.length === 0;
  replayBtn.disabled = locked || actionLog.length === 0;
}

function startReplay() {
  if (actionLog.length === 0) return;

  if (isReplaying) {
    stopReplay();
  }

  // Cancel any in-progress gesture cleanly
  if (isDrawing) {
    commitStroke();
  }

  isReplaying = true;
  replayIndex = 0;
  replaySessionId += 1;
  const sessionId = replaySessionId;

  setEditingLocked(true);

  // Start replay from a clean blank grid
  renderGrid(Array(TOTAL_PIXELS).fill(null));

  replayBtnLabelEl.textContent = "Replaying...";
  replayStatusBadgeEl.textContent = "Playing";
  replayStatusBadgeEl.className = "replay-badge is-playing";
  replayStatusTextEl.textContent = `Replaying 0 of ${actionLog.length} operations at ${replaySpeed}× speed.`;
  replayProgressBarEl.style.transform = "scaleX(0)";

  const initialDelay = BASE_REPLAY_INTERVAL_MS / replaySpeed;
  replayTimerId = setTimeout(() => replayNextAction(sessionId), initialDelay);
}

function replayNextAction(sessionId) {
  // Cancellation token check prevents stale timers from mutating the grid
  if (!isReplaying || sessionId !== replaySessionId) return;

  if (replayIndex >= actionLog.length) {
    finishReplay(sessionId);
    return;
  }

  const action = actionLog[replayIndex];
  const applyNew = action.type === "stroke" || action.type === "redo";

  for (const change of action.changes) {
    const colorToApply = applyNew ? change.newColor : change.oldColor;
    updatePixelElement(change.index, colorToApply);
  }

  replayIndex += 1;
  const progress = replayIndex / actionLog.length;
  replayProgressBarEl.style.transform = `scaleX(${progress})`;
  replayStatusTextEl.textContent = `Replaying ${replayIndex} of ${actionLog.length} operations at ${replaySpeed}× speed.`;

  const delay = BASE_REPLAY_INTERVAL_MS / replaySpeed;
  replayTimerId = setTimeout(() => replayNextAction(sessionId), delay);
}

function finishReplay(sessionId) {
  if (sessionId !== replaySessionId) return;

  replayTimerId = null;
  isReplaying = false;

  // Ensure visible grid matches authoritative gridState
  renderGrid(gridState);
  setEditingLocked(false);
  updateHistoryButtons();

  replayBtnLabelEl.textContent = "Replay Artwork";
  replayStatusBadgeEl.textContent = "Complete";
  replayStatusBadgeEl.className = "replay-badge is-complete";
  replayStatusTextEl.textContent = `Replay complete (${actionLog.length} operation${actionLog.length === 1 ? "" : "s"}).`;
  replayProgressBarEl.style.transform = "scaleX(1)";
}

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

function changeReplaySpeed(newSpeed) {
  if (![1, 2, 4].includes(newSpeed)) return;
  replaySpeed = newSpeed;

  speedButtons.forEach((btn) => {
    const isMatch = Number(btn.dataset.speed) === newSpeed;
    btn.classList.toggle("is-active", isMatch);
    btn.setAttribute("aria-pressed", String(isMatch));
  });

  metaSpeedEl.textContent = `${newSpeed}×`;

  if (isReplaying) {
    replayStatusTextEl.textContent = `Replaying ${replayIndex} of ${actionLog.length} operations at ${replaySpeed}× speed.`;
  } else {
    saveState();
  }
}

/* ==========================================================================
   Persistence (localStorage) & Board Reset
   ========================================================================== */
function setSaveIndicator(text, isSaving = false) {
  saveStatusTextEl.textContent = text;
  saveStatusEl.classList.toggle("is-saving", isSaving);
}

function saveState() {
  setSaveIndicator("Saving...", true);
  try {
    const payload = {
      gridState,
      undoStack,
      redoStack,
      actionLog,
      selectedColor,
      replaySpeed
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    setSaveIndicator("Saved", false);
  } catch (err) {
    console.error("Failed to save state to localStorage:", err);
    setSaveIndicator("Save error", false);
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return;

    if (Array.isArray(parsed.gridState) && parsed.gridState.length === TOTAL_PIXELS) {
      gridState = parsed.gridState.map((c) => (typeof c === "string" ? c : null));
    }

    if (Array.isArray(parsed.undoStack)) {
      undoStack.push(...parsed.undoStack);
    }
    if (Array.isArray(parsed.redoStack)) {
      redoStack.push(...parsed.redoStack);
    }
    if (Array.isArray(parsed.actionLog)) {
      actionLog.push(...parsed.actionLog);
    }
    if (typeof parsed.selectedColor === "string") {
      selectedColor = normalizeHex(parsed.selectedColor);
    }
    if ([1, 2, 4].includes(parsed.replaySpeed)) {
      replaySpeed = parsed.replaySpeed;
    }
  } catch (err) {
    console.warn("Corrupted localStorage state ignored; starting fresh:", err);
    resetGrid();
  }
}

function resetGrid() {
  gridState = Array(TOTAL_PIXELS).fill(null);
  undoStack.length = 0;
  redoStack.length = 0;
  actionLog.length = 0;
  isDrawing = false;
  activePointerId = null;
  currentStroke = null;
  visitedCells.clear();
}

function clearBoard() {
  stopReplay();
  resetGrid();
  renderGrid(gridState);
  replayStatusBadgeEl.textContent = "Ready";
  replayStatusBadgeEl.className = "replay-badge";
  replayProgressBarEl.style.transform = "scaleX(0)";
  updateHistoryButtons();
  saveState();
}

/* ==========================================================================
   Optional SVG Export (Canvas-Free)
   ========================================================================== */
function exportSvg() {
  const rects = [];
  for (let i = 0; i < TOTAL_PIXELS; i += 1) {
    const color = gridState[i];
    if (!color) continue;
    const x = i % GRID_SIZE;
    const y = Math.floor(i / GRID_SIZE);
    rects.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${color}" />`);
  }

  const svgContent = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID_SIZE} ${GRID_SIZE}" width="512" height="512" shape-rendering="crispEdges">`,
    `<rect width="${GRID_SIZE}" height="${GRID_SIZE}" fill="#161A24" />`,
    ...rects,
    `</svg>`
  ].join("");

  const blob = new Blob([svgContent], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "pixel-replay-art.svg";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/* ==========================================================================
   Modal & Event Wiring
   ========================================================================== */
function openClearModal() {
  clearModalEl.hidden = false;
  confirmClearBtn.focus();
}

function closeClearModal() {
  clearModalEl.hidden = true;
  clearBoardBtn.focus();
}

function attachEventListeners() {
  // Grid pointer events (delegated to parent container)
  pixelGridEl.addEventListener("pointerdown", handlePointerDown);
  pixelGridEl.addEventListener("pointermove", handlePointerMove);
  pixelGridEl.addEventListener("pointerup", handlePointerUp);
  pixelGridEl.addEventListener("pointercancel", handlePointerUp);

  // Palette delegation
  paletteEl.addEventListener("click", (e) => {
    if (isReplaying) return;
    const swatch = e.target.closest(".swatch-btn");
    if (!swatch) return;
    setSelectedColor(swatch.dataset.color);
    saveState();
  });

  // Custom colour picker
  customColorPickerEl.addEventListener("input", (e) => {
    if (isReplaying) return;
    setSelectedColor(e.target.value);
  });
  customColorPickerEl.addEventListener("change", () => {
    if (!isReplaying) saveState();
  });

  // Tools
  toolButtons.forEach((btn) => {
    btn.addEventListener("click", () => setActiveTool(btn.dataset.tool));
  });

  // History buttons
  undoBtn.addEventListener("click", undo);
  redoBtn.addEventListener("click", redo);

  // Replay & speed controls
  replayBtn.addEventListener("click", startReplay);
  speedButtons.forEach((btn) => {
    btn.addEventListener("click", () => changeReplaySpeed(Number(btn.dataset.speed)));
  });

  // Export & Clear Board modal
  exportSvgBtn.addEventListener("click", exportSvg);
  clearBoardBtn.addEventListener("click", openClearModal);
  cancelClearBtn.addEventListener("click", closeClearModal);
  confirmClearBtn.addEventListener("click", () => {
    clearBoard();
    closeClearModal();
  });
  clearModalEl.addEventListener("click", (e) => {
    if (e.target === clearModalEl) closeClearModal();
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (!clearModalEl.hidden && e.key === "Escape") {
      closeClearModal();
      return;
    }

    const target = e.target;
    const tag = target ? target.tagName : "";
    const isEditable =
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      (tag === "INPUT" && target.type !== "color") ||
      (target && target.isContentEditable);

    if (isEditable || isReplaying) return;

    const isModifier = e.ctrlKey || e.metaKey;
    if (!isModifier) return;

    const key = e.key.toLowerCase();
    if (key === "z" && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (key === "y" || (key === "z" && e.shiftKey)) {
      e.preventDefault();
      redo();
    }
  });
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */
function init() {
  createGrid();
  loadState();
  renderPalette();
  renderGrid(gridState);
  changeReplaySpeed(replaySpeed);
  updateHistoryButtons();
  attachEventListeners();
}

init();
