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
const design = loadDesign();
const history = [];
let lastSnapshot = "";
let restoring = false;
const SectionView = window.createCueView
  ? window.createCueView(document.getElementById("view-section"))
  : null;

const countInput = document.getElementById("inlay-count");
const angleInput = document.getElementById("inlay-angle");
const diameterInput = document.getElementById("dot-diameter");
const lengthInput = document.getElementById("strip-length");
const alongInput = document.getElementById("along-place");
const alongOut = document.getElementById("along-out");

buildMaterials();
bindControls();
if (SectionView && SectionView.resetView) SectionView.resetView();
publish();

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
    return { length: sleeve, radius0: 0.64, radius1: 0.58, kind: "full", count: 1, wood: cue.butt };
  }
  if (sectionId === "handle") {
    return { length: 13, radius0: 0.56, radius1: 0.52, kind: "full", count: 1, wood: cue.handleWood };
  }
  if (sectionId === "forearm") {
    return { length: Math.max(2, reach * 0.85), radius0: 0.52, radius1: 0.42, kind: "full", count: 1, wood: cue.butt };
  }
  if (sectionId === "windows") {
    return {
      length: windowDepth,
      radius0: 0.52,
      radius1: 0.5,
      kind: "sectors",
      count: pointCount(),
      sectorHalf: 0.22,
      wood: cue.pointWood,
      bodyWood: cue.butt,
    };
  }
  return {
    length: Math.max(1.2, reach * 0.7),
    radius0: 0.52,
    radius1: 0.4,
    kind: "sectors",
    count: pointCount(),
    sectorHalf: 0.26,
    wood: cue.pointWood,
    bodyWood: cue.butt,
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
      const changed = design.section !== section;
      design.section = section;
      if (changed && SectionView && SectionView.resetView) SectionView.resetView();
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
  document.getElementById("view-caption").textContent = `${SECTION_LABELS[design.section]} · 3D`;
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

function hexToUnit(hex) {
  const value = String(hex || "#c4a574").replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16) / 255,
    parseInt(value.slice(2, 4), 16) / 255,
    parseInt(value.slice(4, 6), 16) / 255,
  ];
}

function woodFill(id) {
  const material = materialById(id);
  return material ? material.fill : "#f3e6c8";
}

function shadeRgb(rgb, angle) {
  const light = 0.78 + 0.22 * Math.max(0, Math.cos(angle - 0.35));
  return rgb.map((channel) => Math.min(1, channel * light));
}

function paintView() {
  if (!SectionView) return;
  const feature = featureBounds(design.section);
  const pattern = activePattern();
  const x0 = 0;
  const x1 = feature.length;
  const bodyFill = hexToUnit(woodFill(feature.bodyWood || feature.wood));
  const pointFill = hexToUnit(woodFill(feature.wood));
  const radiusAt = (x) => {
    const t = (x - x0) / Math.max(0.001, x1 - x0);
    return feature.radius0 + (feature.radius1 - feature.radius0) * Math.max(0, Math.min(1, t));
  };
  const points = [];
  if (feature.kind === "sectors") {
    if (design.section === "points") {
      points.push({
        count: feature.count,
        x0,
        x1: x1 * 0.98,
        woodStart: x0,
        baseHalf: feature.sectorHalf,
        fill: pointFill,
        veneers: [],
        layerPads: [],
      });
    } else if (design.section === "windows") {
      points.push({
        shape: "rect",
        count: feature.count,
        x0: x0 + EDGE_CLEAR * 0.5,
        x1: x1 - EDGE_CLEAR * 0.5,
        widthIn: feature.sectorHalf * 2 * feature.radius0,
        baseHalf: feature.sectorHalf,
        fill: pointFill,
        veneers: [],
        layerPads: [],
      });
    }
  }
  const inlaySpec = sectionInlaySpec(feature, pattern, radiusAt);
  if (inlaySpec) points.push(inlaySpec);
  const breaks = [x0];
  const steps = Math.max(4, Math.ceil((x1 - x0) / 0.2));
  for (let i = 1; i < steps; i += 1) breaks.push(x0 + (x1 - x0) * (i / steps));
  breaks.push(x1);
  SectionView.update({
    x0,
    x1,
    flatEnd: true,
    breaks,
    radiusAt,
    linenDetail: null,
    colorAt: (x, angle) => ({ rgb: shadeRgb(bodyFill, angle), uv: [-1, 0] }),
    points,
  });
  syncViewZoom();
}

function sectionInlaySpec(feature, pattern, radiusAt) {
  const material = materialById(pattern.material) || materialById("ebony");
  const span = feature.length;
  const center = pattern.along * span;
  let x0;
  let x1;
  let widthIn;
  if (pattern.shape === "strip") {
    const maxLen = Math.max(STRIP_WIDTH, span - EDGE_CLEAR * 2);
    const length = Math.min(pattern.length, maxLen);
    x0 = Math.max(EDGE_CLEAR, center - length / 2);
    x1 = Math.min(span - EDGE_CLEAR, center + length / 2);
    widthIn = STRIP_WIDTH;
  } else {
    const radius = Math.max(0.025, (pattern.diameter || 0.078) / 2);
    x0 = Math.max(EDGE_CLEAR * 0.5, center - radius);
    x1 = Math.min(span - EDGE_CLEAR * 0.5, center + radius);
    widthIn = pattern.diameter || 0.078;
  }
  if (x1 - x0 < 0.015) return null;
  const thinRadius = Math.max(0.05, radiusAt((x0 + x1) / 2));
  return {
    shape: "rect",
    decorative: true,
    count: pattern.count,
    x0,
    x1,
    widthIn,
    veneerAroundIn: 0,
    baseHalf: (widthIn / 2) / thinRadius,
    layerPads: [],
    fill: hexToUnit(material.fill),
    colorAt: null,
    veneers: [],
  };
}

function syncViewZoom() {
  document.getElementById("view-zoom-out").disabled = false;
  document.getElementById("view-zoom-fit").disabled = false;
  document.getElementById("view-zoom-in").disabled = false;
  document.getElementById("view-section").classList.add("is-zoomed");
}

function bindViewZoom() {
  document.getElementById("view-zoom-in").addEventListener("click", () => {
    if (SectionView) SectionView.nudgeZoom(-1);
  });
  document.getElementById("view-zoom-out").addEventListener("click", () => {
    if (SectionView) SectionView.nudgeZoom(1);
  });
  document.getElementById("view-zoom-fit").addEventListener("click", () => {
    if (SectionView && SectionView.resetView) SectionView.resetView();
    paintView();
  });
}

function clampNum(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function clampInt(value, min, max) {
  return Math.round(clampNum(value, min, max, min));
}
