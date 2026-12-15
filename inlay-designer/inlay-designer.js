/* Copyright 2026, Michael E. Repasky, Repasky Custom Cues. */
const STORAGE_KEY = "cuebuilder.inlay-designer.v1";
const CUE_STATE_KEY = "cuebuilder.v1";
const DOT_DIAMETERS = [0.05, 0.078, 0.125];
const STRIP_WIDTH = 0.05;
const EDGE_CLEAR = 0.05;
const SECTIONS = ["sleeve", "windows", "points", "forearm", "handle"];
const SECTION_LABELS = {
  sleeve: "Butt sleeve",
  windows: "Windows",
  points: "Points",
  forearm: "Forearm",
  handle: "Handle",
};
const SECTION_NOTES = {
  sleeve: "Inlays sit in the butt sleeve wood.",
  windows: "Inlays sit inside the window openings at the wide end of the points.",
  points: "Inlays sit inside each point wedge.",
  forearm: "Inlays sit on the forearm wood between the points.",
  handle: "Inlays sit on the handle wood when there is no wrap.",
};
const VIEW_ZOOM_MAX = 6;

const design = loadDesign();
const history = [];
let lastSnapshot = "";
let restoring = false;
let viewZoom = 1;
let viewPanX = 0;
let viewPanY = 0;

const countInput = document.getElementById("inlay-count");
const angleInput = document.getElementById("inlay-angle");
const diameterInput = document.getElementById("dot-diameter");
const lengthInput = document.getElementById("strip-length");
const alongInput = document.getElementById("along-place");
const alongOut = document.getElementById("along-out");

buildMaterials();
bindControls();
publish();
window.addEventListener("resize", paintView);

function blankPattern() {
  return {
    shape: "round",
    count: 8,
    diameter: 0.078,
    length: 0.5,
    along: 0.5,
    material: "ebony",
  };
}

function loadDesign() {
  const starter = {
    section: "sleeve",
    patterns: Object.fromEntries(SECTIONS.map((id) => [id, blankPattern()])),
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || typeof saved !== "object") return starter;
    const patterns = {};
    for (const id of SECTIONS) {
      patterns[id] = normalizePattern(saved.patterns && saved.patterns[id] ? saved.patterns[id] : blankPattern(), id);
    }
    return {
      section: SECTIONS.includes(saved.section) ? saved.section : "sleeve",
      patterns,
    };
  } catch (error) {
    return starter;
  }
}

function normalizePattern(raw, sectionId) {
  const shape = raw && raw.shape === "strip" ? "strip" : "round";
  const material = materialById(raw && raw.material) ? raw.material : "ebony";
  const count = clampInt(raw && raw.count, 1, 36);
  const diameter = nearest(Number(raw && raw.diameter), DOT_DIAMETERS, 0.078);
  const feature = featureBounds(sectionId);
  const maxLength = Math.max(STRIP_WIDTH, feature.length - EDGE_CLEAR * 2);
  const length = clampNum(raw && raw.length, STRIP_WIDTH, maxLength, Math.min(0.5, maxLength));
  const along = clampNum(raw && raw.along, 0, 1, 0.5);
  return {
    shape,
    count,
    diameter,
    length: Math.round(length * 100) / 100,
    along: Math.round(along * 100) / 100,
    material,
  };
}

function nearest(value, choices, fallback) {
  const target = Number.isFinite(Number(value)) ? Number(value) : fallback;
  return choices.reduce((best, size) => (Math.abs(size - target) < Math.abs(best - target) ? size : best));
}

function activePattern() {
  return design.patterns[design.section];
}

function cueContext() {
  try {
    const saved = JSON.parse(localStorage.getItem(CUE_STATE_KEY) || "null");
    if (!saved || typeof saved !== "object") return defaultCueContext();
    return {
      wrap: saved.wrap || "linen",
      sleeveLength: Number(saved.sleeveLength) || 3.5,
      pointReach: Number(saved.pointReach) || 8,
      points: saved.points || "four",
      windowedPoints: Boolean(saved.windowedPoints),
      sleevePoints: saved.sleevePoints || "none",
      butt: saved.butt || "maple",
      handleWood: saved.handleWood || saved.butt || "maple",
      pointWood: saved.pointWood || "ebony",
    };
  } catch (error) {
    return defaultCueContext();
  }
}

function defaultCueContext() {
  return {
    wrap: "linen",
    sleeveLength: 3.5,
    pointReach: 8,
    points: "four",
    windowedPoints: false,
    sleevePoints: "none",
    butt: "maple",
    handleWood: "maple",
    pointWood: "ebony",
  };
}

function wrapBlocksHandle() {
  const wrap = cueContext().wrap;
  return wrap === "leather" || wrap === "linen";
}

function pointCount() {
  const id = cueContext().points;
  if (id === "six") return 6;
  if (id === "five") return 5;
  if (id === "three") return 3;
  if (id === "none") return 4;
  return 4;
}

function featureBounds(sectionId) {
  const cue = cueContext();
  const sleeve = Math.max(0.75, Number(cue.sleeveLength) || 3.5);
  const reach = Math.max(1, Number(cue.pointReach) || 8);
  const windowDepth = cue.windowedPoints ? 0.55 : 0.45;
  if (sectionId === "sleeve") {
    return { length: sleeve, radius: 0.62, kind: "full", count: 1, wood: cue.butt };
  }
  if (sectionId === "handle") {
    return { length: 13, radius: 0.55, kind: "full", count: 1, wood: cue.handleWood };
  }
  if (sectionId === "forearm") {
    return { length: Math.max(2, reach * 0.85), radius: 0.48, kind: "full", count: 1, wood: cue.butt };
  }
  if (sectionId === "windows") {
    return {
      length: windowDepth,
      radius: 0.5,
      kind: "sectors",
      count: pointCount(),
      sectorHalf: 0.22,
      wood: cue.pointWood,
    };
  }
  return {
    length: Math.max(1.2, reach * 0.7),
    radius: 0.48,
    kind: "sectors",
    count: pointCount(),
    sectorHalf: 0.26,
    wood: cue.pointWood,
  };
}

function maxStripLength(sectionId) {
  return Math.max(STRIP_WIDTH, featureBounds(sectionId).length - EDGE_CLEAR * 2);
}

function materialById(id) {
  return RING_MATERIALS.find((material) => material.id === id);
}

function bindControls() {
  for (const button of document.querySelectorAll("[data-section]")) {
    button.addEventListener("click", () => {
      const section = button.dataset.section;
      if (section === "handle" && wrapBlocksHandle()) return;
      design.section = section;
      publish();
    });
  }
  document.getElementById("shape-round").addEventListener("click", () => {
    activePattern().shape = "round";
    publish();
  });
  document.getElementById("shape-strip").addEventListener("click", () => {
    activePattern().shape = "strip";
    fitPattern(design.section);
    publish();
  });
  countInput.addEventListener("input", () => {
    activePattern().count = clampInt(countInput.value, 1, 36);
    publish();
  });
  angleInput.addEventListener("change", () => {
    const spacing = clampNum(angleInput.value, 10, 360, 45);
    activePattern().count = clampInt(Math.round(360 / spacing), 1, 36);
    publish();
  });
  diameterInput.addEventListener("change", () => {
    activePattern().diameter = Number(diameterInput.value);
    publish();
  });
  lengthInput.addEventListener("change", () => {
    activePattern().length = Number(lengthInput.value);
    fitPattern(design.section);
    publish();
  });
  alongInput.addEventListener("input", () => {
    activePattern().along = clampNum(alongInput.value, 0, 100, 50) / 100;
    publish();
  });
  document.getElementById("stack-positions").addEventListener("change", syncAddButton);
  document.getElementById("undo-inlay").addEventListener("click", undoDesign);
  document.getElementById("copy-pattern").addEventListener("click", openCopyDialog);
  document.getElementById("copy-form").addEventListener("submit", (event) => {
    const value = event.submitter ? event.submitter.value : "cancel";
    if (value === "copy") applyCopyPattern();
  });
  document.getElementById("add-to-cue").addEventListener("click", addToCue);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      const dialog = document.getElementById("copy-dialog");
      if (dialog.open) {
        dialog.close();
        return;
      }
      window.location.href = document.getElementById("esc-cue").href;
      return;
    }
    const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !event.shiftKey && !typing) {
      event.preventDefault();
      undoDesign();
    }
  });
  bindViewZoom();
}

function buildMaterials() {
  const root = document.getElementById("materials");
  let group = "";
  let wrap = null;
  for (const material of RING_MATERIALS) {
    if (material.kind === "fiber") continue;
    if (material.group !== group) {
      group = material.group;
      const block = document.createElement("div");
      block.className = "material-group";
      const heading = document.createElement("h3");
      heading.textContent = group;
      wrap = document.createElement("div");
      wrap.className = "material-tiles";
      block.append(heading, wrap);
      root.append(block);
    }
    wrap.append(materialTile(material));
  }
}

function materialTile(material) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "material-tile";
  button.dataset.material = material.id;
  button.setAttribute("aria-pressed", "false");
  if (material.kind === "wood") {
    const photo = document.createElement("span");
    photo.className = "tile-photo";
    photo.style.backgroundImage = `url("../woods/${material.id}.png")`;
    button.append(photo);
  } else {
    button.style.background = material.fill;
  }
  const name = document.createElement("span");
  name.className = "tile-name";
  name.textContent = material.name;
  button.append(name);
  button.addEventListener("click", () => {
    activePattern().material = material.id;
    publish();
  });
  return button;
}

function fitPattern(sectionId) {
  const pattern = design.patterns[sectionId];
  const fitted = normalizePattern(pattern, sectionId);
  design.patterns[sectionId] = fitted;
}

function undoDesign() {
  const previous = history.pop();
  if (!previous) return;
  const saved = JSON.parse(previous);
  design.section = saved.section;
  design.patterns = saved.patterns;
  restoring = true;
  publish();
  restoring = false;
}

function snapshot() {
  return JSON.stringify(design);
}

function publish() {
  if (design.section === "handle" && wrapBlocksHandle()) design.section = "sleeve";
  fitPattern(design.section);
  const current = snapshot();
  if (!restoring && lastSnapshot && lastSnapshot !== current) {
    history.push(lastSnapshot);
    if (history.length > 40) history.shift();
  }
  lastSnapshot = current;
  document.getElementById("undo-inlay").disabled = history.length === 0;

  const pattern = activePattern();
  const blocked = wrapBlocksHandle();
  document.getElementById("handle-block").hidden = !blocked;
  for (const button of document.querySelectorAll("[data-section]")) {
    const section = button.dataset.section;
    button.setAttribute("aria-pressed", String(section === design.section));
    const disable = section === "handle" && blocked;
    button.disabled = disable;
  }
  for (const input of document.querySelectorAll("#stack-positions input")) {
    if (input.value === "handle") {
      input.disabled = blocked;
      if (blocked) input.checked = false;
    }
  }

  document.getElementById("section-note").textContent = SECTION_NOTES[design.section];
  document.getElementById("view-caption").textContent = `${SECTION_LABELS[design.section]} · unrolled`;
  document.getElementById("shape-round").setAttribute("aria-pressed", String(pattern.shape === "round"));
  document.getElementById("shape-strip").setAttribute("aria-pressed", String(pattern.shape === "strip"));
  document.getElementById("round-only").hidden = pattern.shape !== "round";
  document.getElementById("strip-only").hidden = pattern.shape !== "strip";

  if (document.activeElement !== countInput) countInput.value = String(pattern.count);
  if (document.activeElement !== angleInput) angleInput.value = (360 / pattern.count).toFixed(1);
  diameterInput.value = pattern.diameter.toFixed(3);
  lengthInput.max = String(maxStripLength(design.section).toFixed(2));
  if (document.activeElement !== lengthInput) lengthInput.value = pattern.length.toFixed(2);
  alongInput.value = String(Math.round(pattern.along * 100));
  alongOut.textContent = alongLabel(pattern.along);

  for (const button of document.querySelectorAll("#materials .material-tile")) {
    button.setAttribute("aria-pressed", String(button.dataset.material === pattern.material));
  }

  const material = materialById(pattern.material);
  document.getElementById("pattern-note").textContent = pattern.shape === "round"
    ? `Round ${pattern.diameter.toFixed(3)} in · ${pattern.count} around · ${material.name}`
    : `Strip ${pattern.length.toFixed(2)} × ${STRIP_WIDTH.toFixed(2)} in · ${pattern.count} around · ${material.name}`;

  localStorage.setItem(STORAGE_KEY, current);
  syncAddButton();
  paintView();
}

function alongLabel(along) {
  if (along <= 0.02) return "Butt end";
  if (along >= 0.98) return "Joint end";
  if (Math.abs(along - 0.5) < 0.03) return "Center";
  return `${Math.round(along * 100)}% along`;
}

function syncAddButton() {
  document.getElementById("add-to-cue").disabled = !document.querySelector("#stack-positions input:checked");
}

function openCopyDialog() {
  const root = document.getElementById("copy-positions");
  root.replaceChildren();
  const blocked = wrapBlocksHandle();
  for (const id of SECTIONS) {
    if (id === design.section) continue;
    if (id === "handle" && blocked) continue;
    const label = document.createElement("label");
    label.className = "sheet-option";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = id;
    label.append(input, document.createTextNode(` ${SECTION_LABELS[id]}`));
    root.append(label);
  }
  document.getElementById("copy-dialog").showModal();
}

function applyCopyPattern() {
  const source = normalizePattern(activePattern(), design.section);
  const targets = [...document.querySelectorAll("#copy-positions input:checked")].map((input) => input.value);
  if (!targets.length) return;
  for (const id of targets) {
    design.patterns[id] = normalizePattern({ ...source }, id);
  }
  publish();
}

function exportPattern(pattern, sectionId) {
  const material = materialById(pattern.material) || materialById("ebony");
  const fitted = normalizePattern(pattern, sectionId);
  return {
    section: sectionId,
    shape: fitted.shape,
    count: fitted.count,
    diameter: fitted.diameter,
    length: fitted.length,
    width: STRIP_WIDTH,
    along: fitted.along,
    material: material.id,
    name: material.name,
    kind: material.kind,
    fill: material.fill,
  };
}

function addToCue() {
  const positions = [...document.querySelectorAll("#stack-positions input:checked")].map((input) => input.value);
  if (!positions.length) return;
  const patterns = {};
  for (const id of positions) {
    if (id === "handle" && wrapBlocksHandle()) continue;
    patterns[id] = exportPattern(activePattern(), id);
  }
  if (!Object.keys(patterns).length) return;
  const payload = { positions: Object.keys(patterns), patterns };
  window.location.href = `../index.html#inlaydesign=${encodeURIComponent(JSON.stringify(payload))}`;
}

function paintView() {
  const canvas = document.getElementById("view-section");
  const { ctx, w, h } = prep(canvas);
  clear(ctx, w, h);
  const feature = featureBounds(design.section);
  const pattern = activePattern();
  const margin = 36;
  /* Around the cue runs left-right so angular spacing reads clearly. */
  const worldAround = Math.PI * 2 * feature.radius;
  const worldAlong = feature.length;
  const fit = Math.min((w - margin * 2) / worldAround, (h - margin * 2) / worldAlong);
  const scale = fit * viewZoom;
  const mapW = worldAround * scale;
  const mapH = worldAlong * scale;
  const ox = (w - mapW) / 2 + viewPanX;
  const oy = (h - mapH) / 2 + viewPanY;

  ctx.fillStyle = "#f7f1e4";
  ctx.fillRect(ox, oy, mapW, mapH);
  drawWoodGrain(ctx, ox, oy, mapW, mapH, design.section);

  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, mapW, mapH);
  ctx.clip();

  if (feature.kind === "sectors") drawSectors(ctx, ox, oy, mapW, mapH, feature);
  drawEdgeGuides(ctx, ox, oy, mapW, mapH, feature);

  const material = materialById(pattern.material);
  const angles = inlayAngles(pattern.count);
  const minDot = 7;
  for (const angle of angles) {
    const around = ((Math.PI / 2 - angle + Math.PI / pattern.count + Math.PI * 4) % (Math.PI * 2)) / (Math.PI * 2);
    const cx = ox + around * mapW;
    if (feature.kind === "sectors" && !angleInSector(angle, feature)) continue;
    if (pattern.shape === "round") {
      const cy = oy + pattern.along * mapH;
      const r = Math.max(minDot, (pattern.diameter / 2) * scale);
      ctx.beginPath();
      ctx.arc(wrapX(cx, ox, mapW), cy, r, 0, Math.PI * 2);
      fillInlay(ctx, material);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#111";
      ctx.stroke();
    } else {
      const half = (pattern.length / 2) * scale;
      const cy = oy + pattern.along * mapH;
      const stripW = Math.max(4, STRIP_WIDTH * scale);
      const y0 = Math.max(oy + EDGE_CLEAR * scale, cy - half);
      const y1 = Math.min(oy + mapH - EDGE_CLEAR * scale, cy + half);
      roundedStrip(ctx, wrapX(cx, ox, mapW) - stripW / 2, y0, stripW, Math.max(2, y1 - y0));
      fillInlay(ctx, material);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#111";
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.strokeStyle = "#111";
  ctx.lineWidth = 2;
  ctx.strokeRect(ox + 0.5, oy + 0.5, mapW - 1, mapH - 1);
  drawAxisLabels(ctx, ox, oy, mapW, mapH, feature);
  syncViewZoom();
}

function wrapX(x, ox, mapW) {
  let next = x;
  while (next < ox) next += mapW;
  while (next > ox + mapW) next -= mapW;
  return next;
}

function inlayAngles(count) {
  const start = Math.PI / 2;
  const step = (Math.PI * 2) / count;
  return Array.from({ length: count }, (_, index) => start + index * step);
}

function angleInSector(angle, feature) {
  const start = Math.PI / 2;
  const step = (Math.PI * 2) / feature.count;
  for (let i = 0; i < feature.count; i += 1) {
    const center = start + i * step;
    let delta = Math.abs(angle - center) % (Math.PI * 2);
    if (delta > Math.PI) delta = Math.PI * 2 - delta;
    if (delta <= feature.sectorHalf) return true;
  }
  return false;
}

function drawSectors(ctx, ox, oy, mapW, mapH, feature) {
  const start = Math.PI / 2;
  const step = (Math.PI * 2) / feature.count;
  for (let i = 0; i < feature.count; i += 1) {
    const center = start + i * step;
    const x = ox + ((Math.PI / 2 - center + Math.PI * 4) % (Math.PI * 2)) / (Math.PI * 2) * mapW;
    const half = feature.sectorHalf / (Math.PI * 2) * mapW;
    ctx.fillStyle = "rgba(34, 28, 25, 0.1)";
    if (design.section === "points") {
      ctx.beginPath();
      ctx.moveTo(wrapX(x - half, ox, mapW), oy);
      ctx.lineTo(wrapX(x, ox, mapW), oy + mapH);
      ctx.lineTo(wrapX(x + half, ox, mapW), oy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(17,17,17,0.4)";
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      const left = wrapX(x - half, ox, mapW);
      ctx.fillRect(left, oy, half * 2, mapH);
      ctx.strokeStyle = "rgba(17,17,17,0.4)";
      ctx.strokeRect(left + 0.5, oy + 0.5, half * 2 - 1, mapH - 1);
    }
  }
}

function drawEdgeGuides(ctx, ox, oy, mapW, mapH, feature) {
  const clear = EDGE_CLEAR * (mapH / feature.length);
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "rgba(17,17,17,0.4)";
  ctx.beginPath();
  ctx.moveTo(ox, oy + clear);
  ctx.lineTo(ox + mapW, oy + clear);
  ctx.moveTo(ox, oy + mapH - clear);
  ctx.lineTo(ox + mapW, oy + mapH - clear);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawWoodGrain(ctx, ox, oy, mapW, mapH, sectionId) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, mapW, mapH);
  ctx.clip();
  for (let i = 0; i < 22; i += 1) {
    const y = oy + ((i + 0.35) / 22) * mapH;
    ctx.strokeStyle = i % 3 === 0 ? "rgba(120, 90, 50, 0.14)" : "rgba(90, 70, 40, 0.08)";
    ctx.lineWidth = i % 4 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(ox, y);
    ctx.bezierCurveTo(ox + mapW * 0.35, y + 5, ox + mapW * 0.65, y - 6, ox + mapW, y + 2);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillRect(ox, oy, mapW * 0.08, mapH);
  ctx.restore();
  void sectionId;
}

function drawAxisLabels(ctx, ox, oy, mapW, mapH, feature) {
  ctx.fillStyle = "#241c15";
  ctx.font = "12px Georgia, serif";
  ctx.fillText("Around the cue →", ox, Math.max(14, oy - 10));
  ctx.save();
  ctx.translate(Math.max(14, ox - 12), oy + mapH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("Along the cue", 0, 0);
  ctx.restore();
  ctx.font = "11px Georgia, serif";
  ctx.fillText(`${feature.length.toFixed(2)} in long`, ox, Math.min(oy + mapH + 18, ctx.canvas.clientHeight - 6));
}

function roundedStrip(ctx, x, y, w, h) {
  const r = Math.min(h / 2, 3);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fillInlay(ctx, material) {
  if (!material) {
    ctx.fillStyle = "#221c19";
    ctx.fill();
    return;
  }
  if (material.kind === "wood") {
    const pattern = ctx.createPattern(woodSwatch(material), "repeat");
    ctx.fillStyle = pattern || material.fill;
  } else {
    const grad = ctx.createLinearGradient(0, 0, 40, 20);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.35, material.fill);
    grad.addColorStop(1, "#555555");
    ctx.fillStyle = grad;
  }
  ctx.fill();
}

const woodCache = new Map();
function woodSwatch(material) {
  if (woodCache.has(material.id)) return woodCache.get(material.id);
  const tile = document.createElement("canvas");
  tile.width = 32;
  tile.height = 32;
  const g = tile.getContext("2d");
  g.fillStyle = material.fill;
  g.fillRect(0, 0, 32, 32);
  for (let i = 0; i < 8; i += 1) {
    g.strokeStyle = "rgba(0,0,0,0.12)";
    g.beginPath();
    g.moveTo(i * 4, 0);
    g.lineTo(i * 4 + 8, 32);
    g.stroke();
  }
  woodCache.set(material.id, tile);
  return tile;
}

function syncViewZoom() {
  const fitted = viewZoom <= 1.001;
  document.getElementById("view-zoom-out").disabled = fitted;
  document.getElementById("view-zoom-fit").disabled = fitted;
  document.getElementById("view-zoom-in").disabled = viewZoom >= VIEW_ZOOM_MAX - 0.001;
  document.getElementById("view-section").classList.toggle("is-zoomed", !fitted);
}

function zoomViewAt(factor, cssX, cssY) {
  const canvas = document.getElementById("view-section");
  const next = Math.min(VIEW_ZOOM_MAX, Math.max(1, viewZoom * factor));
  if (Math.abs(next - viewZoom) < 0.001) return;
  const ratio = next / viewZoom;
  viewZoom = next;
  if (viewZoom <= 1.001) {
    viewZoom = 1;
    viewPanX = 0;
    viewPanY = 0;
  } else {
    viewPanX = cssX - (cssX - (canvas.clientWidth / 2 + viewPanX)) * ratio - canvas.clientWidth / 2;
    viewPanY = cssY - (cssY - (canvas.clientHeight / 2 + viewPanY)) * ratio - canvas.clientHeight / 2;
  }
  paintView();
}

function bindViewZoom() {
  const canvas = document.getElementById("view-section");
  document.getElementById("view-zoom-in").addEventListener("click", () => {
    zoomViewAt(1.25, canvas.clientWidth / 2, canvas.clientHeight / 2);
  });
  document.getElementById("view-zoom-out").addEventListener("click", () => {
    zoomViewAt(0.8, canvas.clientWidth / 2, canvas.clientHeight / 2);
  });
  document.getElementById("view-zoom-fit").addEventListener("click", () => {
    viewZoom = 1;
    viewPanX = 0;
    viewPanY = 0;
    paintView();
  });
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomViewAt(event.deltaY < 0 ? 1.12 : 1 / 1.12, event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
  let pan = null;
  canvas.addEventListener("pointerdown", (event) => {
    if (viewZoom <= 1 || event.button !== 0) return;
    pan = { x: event.clientX, y: event.clientY };
    canvas.classList.add("is-panning");
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!pan) return;
    viewPanX += event.clientX - pan.x;
    viewPanY += event.clientY - pan.y;
    pan = { x: event.clientX, y: event.clientY };
    paintView();
  });
  const endPan = () => {
    pan = null;
    canvas.classList.remove("is-panning");
  };
  canvas.addEventListener("pointerup", endPan);
  canvas.addEventListener("pointercancel", endPan);
}

function prep(canvas) {
  const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const w = Math.max(1, canvas.clientWidth);
  const h = Math.max(1, canvas.clientHeight);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.lineJoin = "miter";
  ctx.lineCap = "square";
  return { ctx, w, h };
}

function clear(ctx, w, h) {
  ctx.fillStyle = "#ebe4d6";
  ctx.fillRect(0, 0, w, h);
}

function clampNum(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function clampInt(value, min, max) {
  return Math.round(clampNum(value, min, max, min));
}
