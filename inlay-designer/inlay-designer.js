/* Copyright 2026, Michael E. Repasky, Repasky Custom Cues. */
const STORAGE_KEY = "cuebuilder.inlay-designer.v3";
const CUE_STATE_KEY = "cuebuilder.v1";
const DOT_DIAMETERS = [0.05, 0.078, 0.125];
const STRIP_WIDTH = 0.05;
const EDGE_CLEAR = 0.05;
const GAP_CLEAR = 0.02;
const BAND = 0.11;
const HANDLE_IN = 13;
const VENEER_ALONG = 0.045;
const VENEER_AROUND = 0.035;
const MAX_STACKS = 8;
const catalog = window.CUE_CATALOG || { points: [], woods: [], inlays: [], veneerColors: [], buttProfiles: [] };
const SECTIONS = ["sleeve", "forearm", "handle"];
const SECTION_LABELS = {
  sleeve: "Butt sleeve",
  forearm: "Forearm",
  handle: "Handle",
};
const SECTION_NOTES = {
  sleeve: "Inlays sit in the butt sleeve wood.",
  forearm: "Inlays sit on the forearm wood between the points.",
  handle: "Inlays sit on the handle wood when there is no wrap.",
};
const design = loadDesign();
const history = [];
let lastSnapshot = "";
let restoring = false;
let alongSliding = false;
let alongPaintQueued = 0;
const SectionView = window.createCueView
  ? window.createCueView(document.getElementById("view-section"))
  : null;

const countInput = document.getElementById("inlay-count");
const angleInput = document.getElementById("inlay-angle");
const startAngleInput = document.getElementById("start-angle");
const stackList = document.getElementById("stack");

buildMaterials();
bindControls();
if (SectionView && SectionView.resetView) SectionView.resetView();
publish();

function blankPattern(id) {
  return {
    id: id || 1,
    shape: "round",
    count: 8,
    diameter: 0.078,
    length: 0.5,
    along: 0.5,
    material: "ebony",
  };
}

function defaultStartAngle(sectionId) {
  return Math.round(((placementRule(sectionId).angleOffset || 0) * 180) / Math.PI * 10) / 10;
}

function stackStartAngle(stack, sectionId) {
  if (Number.isFinite(Number(stack && stack.startAngle))) {
    return clampNum(stack.startAngle, 0, 360, 0);
  }
  return defaultStartAngle(sectionId);
}

function blankStack(firstId, sectionId) {
  const item = blankPattern(firstId || 1);
  return {
    selectedId: item.id,
    along: 0.5,
    gaps: [],
    items: [item],
    startAngle: defaultStartAngle(sectionId || "sleeve"),
  };
}

function blankFeature(firstId, sectionId) {
  return { selected: 0, stacks: [blankStack(firstId, sectionId)] };
}

function loadDesign() {
  const starter = {
    section: "sleeve",
    nextId: 2,
    stacks: Object.fromEntries(SECTIONS.map((id) => [id, blankFeature(1, id)])),
  };
  try {
    const saved = JSON.parse(
      localStorage.getItem(STORAGE_KEY)
      || localStorage.getItem("cuebuilder.inlay-designer.v2")
      || localStorage.getItem("cuebuilder.inlay-designer.v1")
      || "null"
    );
    if (!saved || typeof saved !== "object") return starter;
    let nextId = Number(saved.nextId) || 1;
    const stacks = {};
    for (const id of SECTIONS) {
      const migrated = migrateSectionFeature(saved, id, nextId);
      stacks[id] = migrated.feature;
      nextId = Math.max(nextId, migrated.nextId);
    }
    const section = SECTIONS.includes(saved.section) ? saved.section : "sleeve";
    return { section, nextId, stacks };
  } catch (error) {
    return starter;
  }
}

function migrateOneStack(raw, sectionId, nextId) {
  if (!raw || typeof raw !== "object") {
    const stack = blankStack(nextId++, sectionId);
    return { stack: fitStack(stack, sectionId), nextId };
  }
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((entry) => {
      const item = normalizePattern({ ...entry, id: entry.id || nextId++ }, sectionId);
      nextId = Math.max(nextId, item.id + 1);
      return item;
    })
    .sort((a, b) => a.along - b.along || a.id - b.id);
  if (!items.length) {
    const stack = blankStack(nextId++, sectionId);
    return { stack: fitStack(stack, sectionId), nextId };
  }
  const selectedId = items.some((item) => item.id === raw.selectedId) ? raw.selectedId : items[0].id;
  const gaps = normalizeGaps(raw.gaps, items.length, items, sectionId);
  const along = Number.isFinite(Number(raw.along)) ? Number(raw.along) : stackCenterFromItems(items, sectionId);
  const startAngle = Number.isFinite(Number(raw.startAngle))
    ? Number(raw.startAngle)
    : defaultStartAngle(sectionId);
  return {
    stack: fitStack({ selectedId, along, gaps, items, startAngle }, sectionId),
    nextId,
  };
}

function migrateSectionFeature(saved, sectionId, nextId) {
  const from = saved.stacks && saved.stacks[sectionId];
  if (from && Array.isArray(from.stacks)) {
    const stacks = [];
    for (const raw of from.stacks) {
      const migrated = migrateOneStack(raw, sectionId, nextId);
      stacks.push(migrated.stack);
      nextId = migrated.nextId;
    }
    if (!stacks.length) stacks.push(fitStack(blankStack(nextId++, sectionId), sectionId));
    const selected = clampInt(from.selected, 0, stacks.length - 1);
    return { feature: { selected, stacks }, nextId };
  }
  if (from && Array.isArray(from.items) && from.items.length) {
    const migrated = migrateOneStack(from, sectionId, nextId);
    return { feature: { selected: 0, stacks: [migrated.stack] }, nextId: migrated.nextId };
  }
  const legacy = saved.patterns && saved.patterns[sectionId];
  if (legacy && !Array.isArray(legacy) && typeof legacy === "object") {
    const migrated = migrateOneStack({ items: [legacy], along: legacy.along }, sectionId, nextId);
    return { feature: { selected: 0, stacks: [migrated.stack] }, nextId: migrated.nextId };
  }
  const migrated = migrateOneStack(null, sectionId, nextId);
  return { feature: { selected: 0, stacks: [migrated.stack] }, nextId: migrated.nextId };
}

function ensureFeature(sectionId) {
  let feature = design.stacks[sectionId];
  if (!feature || !Array.isArray(feature.stacks)) {
    if (feature && Array.isArray(feature.items)) {
      feature = { selected: 0, stacks: [fitStack(feature, sectionId)] };
    } else {
      feature = blankFeature(design.nextId++, sectionId);
      feature.stacks[0] = fitStack(feature.stacks[0], sectionId);
    }
    design.stacks[sectionId] = feature;
  }
  if (!feature.stacks.length) {
    feature.stacks.push(fitStack(blankStack(design.nextId++, sectionId), sectionId));
  }
  feature.selected = clampInt(feature.selected, 0, feature.stacks.length - 1);
  return feature;
}

function activeFeature() {
  return ensureFeature(design.section);
}

function featureStacks(sectionId) {
  return ensureFeature(sectionId).stacks;
}

function stackCenterFromItems(items, sectionId) {
  if (!items.length) return 0.5;
  const first = itemExtent(items[0], sectionId);
  const last = itemExtent(items[items.length - 1], sectionId);
  const span = Math.max(featureBounds(sectionId).length, 0.05);
  return clampNum(((first.x0 + last.x1) / 2) / span, 0, 1, 0.5);
}

function normalizeGaps(rawGaps, itemCount, items, sectionId) {
  const needed = Math.max(0, itemCount - 1);
  const gaps = [];
  for (let i = 0; i < needed; i += 1) {
    let value = Array.isArray(rawGaps) ? Number(rawGaps[i]) : NaN;
    if (!Number.isFinite(value) && items && items[i] && items[i + 1]) {
      value = outsideEdgeGap(itemExtent(items[i], sectionId), itemExtent(items[i + 1], sectionId));
    }
    gaps.push(clampNum(value, GAP_CLEAR, 12, Math.max(GAP_CLEAR, 0.05)));
  }
  return gaps.map((gap) => Math.round(gap * 1000) / 1000);
}

function stackLengthInches(items, gaps) {
  let total = 0;
  for (let i = 0; i < items.length; i += 1) {
    total += axialHalf(items[i]) * 2;
    if (i < gaps.length) total += Math.max(GAP_CLEAR, gaps[i]);
  }
  return total;
}

function inlayBodyRadius(sectionId, along) {
  const cue = cueContext();
  const layout = previewLayout(cue);
  const feature = featureBounds(sectionId);
  const x = feature.x0 + clampNum(along, 0, 1, 0.5) * Math.max(feature.length, 0.05);
  return Math.max(0.05, radiusAtLayout(x, layout));
}

function maxAroundCount(sectionId, item) {
  const radius = inlayBodyRadius(sectionId, item.along);
  const size = aroundSize(item);
  return Math.max(1, Math.floor((2 * Math.PI * radius) / (size + GAP_CLEAR)));
}

function fitAroundSize(sectionId, item, count) {
  const radius = inlayBodyRadius(sectionId, item.along);
  const maxSize = (2 * Math.PI * radius) / Math.max(1, count) - GAP_CLEAR;
  if (item.shape === "strip") {
    // Strip width is fixed; count must keep outside edges >= GAP_CLEAR apart.
    return item;
  }
  if (item.diameter <= maxSize + 1e-9) return item;
  const fit = DOT_DIAMETERS.filter((size) => size <= maxSize + 1e-9);
  item.diameter = fit.length ? fit[fit.length - 1] : DOT_DIAMETERS[0];
  return item;
}

function normalizePattern(raw, sectionId) {
  const shape = raw && raw.shape === "strip" ? "strip" : "round";
  const material = materialById(raw && raw.material) ? raw.material : "ebony";
  const rule = placementRule(sectionId);
  let diameter = nearest(Number(raw && raw.diameter), DOT_DIAMETERS, 0.078);
  const feature = featureBounds(sectionId);
  const maxLength = Math.max(STRIP_WIDTH, feature.length - EDGE_CLEAR * 2);
  const length = clampNum(raw && raw.length, STRIP_WIDTH, maxLength, Math.min(0.5, maxLength));
  const along = clampNum(raw && raw.along, 0, 1, 0.5);
  const id = Math.max(1, Math.round(Number(raw && raw.id) || 1));
  let count = rule.lockCount
    ? clampInt(rule.count, 1, 36)
    : clampInt(raw && raw.count, 1, 36);
  const draft = { shape, diameter, length, along };
  if (rule.lockCount) {
    fitAroundSize(sectionId, draft, count);
    diameter = draft.diameter;
  } else {
    count = Math.min(count, maxAroundCount(sectionId, draft));
    count = clampInt(count, 1, 36);
  }
  return {
    id,
    shape,
    count,
    diameter,
    length: Math.round(length * 100) / 100,
    along: Math.round(along * 10000) / 10000,
    material,
    angleOffset: rule.angleOffset || 0,
    placement: rule.mode || "free",
  };
}

function nearest(value, choices, fallback) {
  const target = Number.isFinite(Number(value)) ? Number(value) : fallback;
  return choices.reduce((best, size) => (Math.abs(size - target) < Math.abs(best - target) ? size : best));
}

function dotSizeLabel(size) {
  return `.${String(Number(size)).slice(2)}"`;
}

function activeStack() {
  const feature = activeFeature();
  return feature.stacks[feature.selected];
}

function activePattern() {
  const stack = activeStack();
  return stack.items.find((item) => item.id === stack.selectedId) || stack.items[0] || null;
}

function featureItemCount(sectionId) {
  return featureStacks(sectionId).reduce((sum, stack) => sum + (stack.items || []).length, 0);
}

function axialHalf(item) {
  if (!item) return STRIP_WIDTH / 2;
  if (item.shape === "strip") return Math.max(STRIP_WIDTH, item.length) / 2;
  return Math.max(0.025, item.diameter / 2);
}

function aroundSize(item) {
  if (!item) return STRIP_WIDTH;
  return item.shape === "strip" ? STRIP_WIDTH : Math.max(0.05, item.diameter);
}

function itemExtent(item, sectionId) {
  const feature = featureBounds(sectionId);
  const span = Math.max(feature.length, 0.05);
  const half = axialHalf(item);
  const center = clampNum(item.along, 0, 1, 0.5) * span;
  return {
    center,
    half,
    x0: center - half,
    x1: center + half,
    span,
  };
}

// Clear space between outside edges of two inlays along the feature.
function outsideEdgeGap(a, b) {
  if (a.x1 <= b.x0) return b.x0 - a.x1;
  if (b.x1 <= a.x0) return a.x0 - b.x1;
  return a.x1 < b.x1 ? a.x0 - b.x1 : b.x0 - a.x1;
}

function fitStack(stack, sectionId) {
  const items = (stack.items || []).map((item) => normalizePattern(item, sectionId));
  let gaps = normalizeGaps(stack.gaps, items.length, items, sectionId);
  const span = Math.max(featureBounds(sectionId).length, 0.05);
  const maxStack = Math.max(0.05, span - EDGE_CLEAR * 2);

  // If the stack is too long, compress gaps toward the minimum outside-edge clearance.
  // Inlay sizes stay put — when min gaps still overflow, the stack must be edited.
  let total = stackLengthInches(items, gaps);
  while (total > maxStack + 1e-6) {
    let shrunk = false;
    for (let i = 0; i < gaps.length; i += 1) {
      if (gaps[i] > GAP_CLEAR + 1e-6) {
        gaps[i] = Math.max(GAP_CLEAR, gaps[i] - 0.01);
        shrunk = true;
      }
    }
    if (!shrunk) break;
    gaps = gaps.map((gap) => Math.round(Math.max(GAP_CLEAR, gap) * 1000) / 1000);
    total = stackLengthInches(items, gaps);
  }

  total = stackLengthInches(items, gaps);
  const halfStack = total / 2;
  const minCenter = EDGE_CLEAR + halfStack;
  const maxCenter = span - EDGE_CLEAR - halfStack;
  const desired = clampNum(Number(stack.along), 0, 1, 0.5) * span;
  const center = maxCenter < minCenter
    ? span / 2
    : Math.min(maxCenter, Math.max(minCenter, desired));

  let cursor = center - halfStack;
  for (let i = 0; i < items.length; i += 1) {
    const half = axialHalf(items[i]);
    const itemCenter = cursor + half;
    items[i].along = Math.round((itemCenter / span) * 10000) / 10000;
    cursor = itemCenter + half + (i < gaps.length ? gaps[i] : 0);
  }

  const selectedId = items.some((item) => item.id === stack.selectedId)
    ? stack.selectedId
    : (items[0] ? items[0].id : null);
  const startAngle = stackStartAngle(stack, sectionId);
  const angleOffset = (startAngle * Math.PI) / 180;
  for (const item of items) item.angleOffset = angleOffset;
  return {
    selectedId,
    along: Math.round((center / span) * 10000) / 10000,
    gaps,
    items,
    startAngle,
  };
}

function stackAroundCount(stack) {
  const items = stack && Array.isArray(stack.items) ? stack.items : [];
  if (!items.length) return 8;
  return clampInt(items[0].count, 1, 36);
}

function applyStackAround(count) {
  const stack = activeStack();
  if (!stack.items.length) return;
  const sectionId = design.section;
  const rule = placementRule(sectionId);
  let next = rule.lockCount ? clampInt(rule.count, 1, 36) : clampInt(count, 1, 36);
  for (const item of stack.items) {
    item.count = next;
    fitAroundSize(sectionId, item, next);
  }
  if (!rule.lockCount) {
    next = stack.items.reduce((limit, item) => Math.min(limit, maxAroundCount(sectionId, item)), next);
    next = clampInt(next, 1, 36);
  }
  for (const item of stack.items) item.count = next;
  publish();
}

function draftForAdd(sectionId, source) {
  const stack = activeStack();
  const span = Math.max(featureBounds(sectionId).length, 0.05);
  const room = span - EDGE_CLEAR * 2 - stackLengthInches(stack.items, stack.gaps || []);
  const stackCount = stackAroundCount(stack);
  const base = source
    ? normalizePattern({ ...source, id: design.nextId, count: stackCount }, sectionId)
    : normalizePattern({ ...blankPattern(design.nextId), count: stackCount }, sectionId);
  const sizes = source
    ? [base]
    : [
      base,
      normalizePattern({ ...base, diameter: 0.05, length: STRIP_WIDTH, shape: "round" }, sectionId),
      normalizePattern({ ...base, diameter: 0.05, length: STRIP_WIDTH, shape: "strip" }, sectionId),
    ];
  for (const draft of sizes) {
    const need = axialHalf(draft) * 2 + (stack.items.length ? GAP_CLEAR : 0);
    if (need <= room + 1e-6) return draft;
  }
  return null;
}

function canAddInlay(sectionId) {
  return draftForAdd(sectionId, null) != null;
}

function cueContext() {
  try {
    const saved = JSON.parse(localStorage.getItem(CUE_STATE_KEY) || "null");
    if (!saved || typeof saved !== "object") return defaultCueContext();
    return {
      wrap: saved.wrap || "linen",
      sleeveLength: Number(saved.sleeveLength) || 3.5,
      pointReach: Number(saved.pointReach) || 7,
      points: saved.points || "four",
      windowedPoints: Boolean(saved.windowedPoints),
      bridgedVeneers: Boolean(saved.bridgedVeneers),
      sleevePoints: saved.sleevePoints || "none",
      sleeveInlayWidth: Number(saved.sleeveInlayWidth) || 0.32,
      sleeveInlayLength: Number(saved.sleeveInlayLength) || 1.35,
      butt: saved.butt || "maple",
      handleWood: saved.handleWood || saved.butt || "maple",
      pointWood: saved.pointWood || "ebony",
      epoxyColor: saved.epoxyColor || "#3e8f86",
      veneers: String(saved.veneers || "0"),
      veneer1: saved.veneer1 || "black",
      veneer2: saved.veneer2 || "white",
      veneer3: saved.veneer3 || "black",
      buttProfile: saved.buttProfile || "standard",
      taper: saved.taper || "pro",
    };
  } catch (error) {
    return defaultCueContext();
  }
}

function defaultCueContext() {
  return {
    wrap: "linen",
    sleeveLength: 3.5,
    pointReach: 7,
    points: "four",
    windowedPoints: false,
    bridgedVeneers: false,
    sleevePoints: "none",
    sleeveInlayWidth: 0.32,
    sleeveInlayLength: 1.35,
    butt: "maple",
    handleWood: "maple",
    pointWood: "ebony",
    epoxyColor: "#3e8f86",
    veneers: "0",
    veneer1: "black",
    veneer2: "white",
    veneer3: "black",
    buttProfile: "standard",
    taper: "pro",
  };
}

function wrapBlocksHandle() {
  const wrap = cueContext().wrap;
  return wrap === "leather" || wrap === "linen";
}

function sleeveHasPointFeatures(cue) {
  return cue.sleevePoints !== "none" && cue.sleevePoints !== "rectangles";
}

function cueHasWindows(cue) {
  if (!cue.windowedPoints) return false;
  return cue.points !== "none" || sleeveHasPointFeatures(cue);
}

function cueHasForearmPoints(cue) {
  return cue.points !== "none";
}

function featureCountFor(sectionId, cue) {
  if (sectionId === "sleeve" && sleeveHasPointFeatures(cue)) {
    return pointCountFor(cue.sleevePoints);
  }
  if (sectionId === "forearm") {
    return pointCountFor(cue.points);
  }
  return 0;
}

function placementRule(sectionId) {
  const cue = cueContext();
  if (sectionId === "forearm" && cueHasForearmPoints(cue)) {
    const count = Math.max(1, featureCountFor("forearm", cue));
    return { count, angleOffset: Math.PI / count, lockCount: true, mode: "between" };
  }
  if (sectionId === "sleeve" && sleeveHasPointFeatures(cue)) {
    const count = Math.max(1, featureCountFor("sleeve", cue));
    return { count, angleOffset: Math.PI / count, lockCount: true, mode: "between" };
  }
  return { count: null, angleOffset: 0, lockCount: false, mode: "free" };
}

function sectionNoteFor(sectionId) {
  const cue = cueContext();
  if (sectionId === "sleeve") {
    if (cue.sleevePoints === "rectangles") return "Showing the current butt sleeve with its rectangular inlays. Add dots or strips on this sleeve.";
    if (sleeveHasPointFeatures(cue) && cue.windowedPoints) {
      return "Showing the current butt sleeve with its windows. Inlays sit centered between the windows.";
    }
    if (sleeveHasPointFeatures(cue)) {
      return "Showing the current butt sleeve with its points. Inlays sit centered between the points.";
    }
    return "Showing the current butt sleeve wood. Add dots or strips on this sleeve.";
  }
  if (sectionId === "forearm") {
    if (cueHasForearmPoints(cue)) return "Showing the current forearm with its points. Inlays sit centered between the points.";
    return "Showing the current plain forearm. Add dots or strips on this forearm.";
  }
  return SECTION_NOTES[sectionId] || "";
}

function catalogFind(list, id, fallback) {
  const items = list || [];
  return items.find((item) => item.id === id) || items.find((item) => item.id === fallback) || items[0] || { id: fallback || "none", count: 0, fill: "#c4a574", endIn: 1.25 };
}

function pointStyle(id) {
  return catalogFind(catalog.points, id, "four");
}

function pointCountFor(id) {
  return Math.max(0, pointStyle(id).count || 0);
}

function woodColor(id) {
  const fromMaterials = materialById(id);
  if (fromMaterials) return fromMaterials.fill;
  const wood = catalogFind(catalog.woods, id, "maple");
  if (wood && wood.fill) return wood.fill;
  const inlay = catalogFind(catalog.inlays, id, "ebony");
  return inlay && inlay.fill ? inlay.fill : "#c4a574";
}

function previewLayout(cue) {
  const profile = catalogFind(catalog.buttProfiles, cue.buttProfile, "standard");
  const sleeveLength = Math.max(0.75, Number(cue.sleeveLength) || 3.5);
  const pointReach = Math.min(10, Math.max(5, Math.round(Number(cue.pointReach) || 7)));
  const cap = 1;
  const buttRing1 = cap + BAND;
  const sleeve0 = buttRing1;
  const sleeve1 = sleeve0 + sleeveLength;
  const sleeveRing1 = sleeve1 + BAND;
  const wrap0 = sleeveRing1;
  const wrap1 = wrap0 + HANDLE_IN;
  const aJoint1 = wrap1 + BAND;
  const collar1 = 29;
  const ring0 = collar1 - 0.55;
  const point1 = Math.min(aJoint1 + pointReach, ring0 - 0.08);
  const sleevePoint = sleeve1 - (sleeve1 - sleeve0) * 0.75;
  return {
    cap,
    sleeve0,
    sleeve1,
    sleevePoint,
    wrap0,
    wrap1,
    aJoint1,
    point1,
    ring0,
    collar1,
    endDiameter: profile.endIn || 1.25,
    jointDiameter: 0.842,
    tipDiameter: 0.5,
    x1: 58,
  };
}

function radiusAtLayout(x, layout) {
  const jointR = layout.jointDiameter / 2;
  const buttR = layout.endDiameter / 2;
  if (x <= layout.collar1) {
    const t = x / layout.collar1;
    return buttR + (jointR - buttR) * t;
  }
  return jointR;
}

function featureBounds(sectionId) {
  const cue = cueContext();
  const layout = previewLayout(cue);
  if (sectionId === "sleeve") {
    return {
      x0: layout.sleeve0,
      x1: layout.sleeve1,
      length: layout.sleeve1 - layout.sleeve0,
      kind: "sleeve",
      wood: cue.butt,
    };
  }
  if (sectionId === "handle") {
    return {
      x0: layout.wrap0,
      x1: layout.wrap1,
      length: layout.wrap1 - layout.wrap0,
      kind: "handle",
      wood: cue.handleWood,
    };
  }
  return {
    x0: layout.aJoint1,
    x1: layout.ring0,
    length: Math.max(0.5, layout.ring0 - layout.aJoint1),
    kind: "forearm",
    wood: cue.butt,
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
      const cue = cueContext();
      if (section === "handle" && wrapBlocksHandle()) return;
      const changed = design.section !== section;
      design.section = section;
      if (changed && SectionView && SectionView.resetView) SectionView.resetView();
      publish();
    });
  }
  countInput.addEventListener("input", () => {
    applyStackAround(clampInt(countInput.value, 1, 36));
  });
  angleInput.addEventListener("change", () => {
    const spacing = clampNum(angleInput.value, 10, 360, 45);
    applyStackAround(clampInt(Math.round(360 / spacing), 1, 36));
  });
  startAngleInput.addEventListener("change", () => {
    const stack = activeStack();
    stack.startAngle = clampNum(startAngleInput.value, 0, 360, 0);
    publish();
  });
  document.getElementById("add-stack").addEventListener("click", addStack);
  document.getElementById("copy-stack").addEventListener("click", copyStack);
  document.getElementById("add-inlay").addEventListener("click", addInlay);
  document.getElementById("duplicate-inlay").addEventListener("click", duplicateInlay);
  stackList.addEventListener("click", (event) => {
    const header = event.target.closest("[data-stack-index]");
    if (header && !event.target.closest("[data-remove-stack]") && !event.target.closest("[data-along-stack]")) {
      selectStack(Number(header.dataset.stackIndex));
      return;
    }
    const removeStackBtn = event.target.closest("[data-remove-stack]");
    if (removeStackBtn) {
      removeStackAt(Number(removeStackBtn.dataset.removeStack));
      return;
    }
    if (event.target.closest("[data-size-id]") || event.target.closest("[data-along-stack]")) return;
    const shapeBtn = event.target.closest("[data-shape-id]");
    if (shapeBtn) {
      const id = Number(shapeBtn.dataset.shapeId);
      const stack = activeStack();
      const item = stack.items.find((entry) => entry.id === id);
      if (!item) return;
      stack.selectedId = id;
      item.shape = shapeBtn.dataset.shape === "strip" ? "strip" : "round";
      publish();
      return;
    }
    const row = event.target.closest(".layer");
    if (!row) return;
    const id = Number(row.dataset.id);
    if (event.target.closest("[data-move]")) {
      const move = event.target.closest("[data-move]");
      shiftInlay(id, move.dataset.move === "down" ? 1 : -1);
      return;
    }
    const remove = event.target.closest("[data-remove]");
    if (remove) {
      removeInlay(id);
      return;
    }
    const stack = activeStack();
    stack.selectedId = id;
    publish();
  });
  const applyAlongInput = (input, live) => {
    const index = Number(input.dataset.alongStack);
    const feature = activeFeature();
    if (!Number.isInteger(index) || !feature.stacks[index]) return;
    feature.selected = index;
    feature.stacks[index].along = clampNum(input.value, 0, 100, 50) / 100;
    if (live) {
      paintAlongLive(index);
      return;
    }
    publish();
  };
  const endAlongSlide = () => {
    if (!alongSliding) return;
    alongSliding = false;
    publish();
  };
  const applyGapInput = (input) => {
    const index = Number(input.dataset.gapIndex);
    const stack = activeStack();
    if (!Number.isInteger(index) || index < 0) return;
    if (!Array.isArray(stack.gaps)) stack.gaps = [];
    stack.gaps[index] = clampNum(input.value, GAP_CLEAR, 12, GAP_CLEAR);
    publish();
  };
  const applySizeInput = (input) => {
    const id = Number(input.dataset.sizeId);
    const stack = activeStack();
    const item = stack.items.find((entry) => entry.id === id);
    if (!item) return;
    stack.selectedId = id;
    if (item.shape === "strip" || input.dataset.sizeKind === "length") {
      item.length = clampNum(input.value, STRIP_WIDTH, maxStripLength(design.section), item.length || 0.5);
    } else {
      item.diameter = nearest(Number(input.value), DOT_DIAMETERS, item.diameter || 0.078);
    }
    publish();
  };
  stackList.addEventListener("pointerdown", (event) => {
    if (event.target.closest("[data-along-stack]")) alongSliding = true;
  });
  window.addEventListener("pointerup", endAlongSlide);
  window.addEventListener("pointercancel", endAlongSlide);
  stackList.addEventListener("input", (event) => {
    const along = event.target.closest("[data-along-stack]");
    if (along) applyAlongInput(along, alongSliding || document.activeElement === along);
  });
  stackList.addEventListener("change", (event) => {
    const along = event.target.closest("[data-along-stack]");
    if (along) {
      alongSliding = false;
      applyAlongInput(along, false);
      return;
    }
    const gap = event.target.closest("[data-gap-index]");
    if (gap) {
      applyGapInput(gap);
      return;
    }
    const size = event.target.closest("[data-size-id]");
    if (size) applySizeInput(size);
  });
  stackList.addEventListener("keydown", (event) => {
    const gap = event.target.closest("[data-gap-index]");
    if (gap && event.key === "Enter") {
      event.preventDefault();
      applyGapInput(gap);
      gap.blur();
      return;
    }
    const size = event.target.closest("[data-size-id]");
    if (size && event.key === "Enter") {
      event.preventDefault();
      applySizeInput(size);
      size.blur();
    }
  });
  bindStackDrag();
  paintStackNote();
  window.matchMedia("(max-width: 860px)").addEventListener("change", () => {
    paintStackNote();
    drawStack();
  });
  document.getElementById("clear-stack").addEventListener("click", clearStack);
  document.getElementById("clear-inlays").addEventListener("click", clearAllInlays);
  document.getElementById("undo-inlay").addEventListener("click", undoDesign);
  document.getElementById("move-pattern").addEventListener("click", () => openTransferDialog("move"));
  document.getElementById("copy-pattern").addEventListener("click", () => openTransferDialog("copy"));
  document.getElementById("copy-form").addEventListener("submit", (event) => {
    const value = event.submitter ? event.submitter.value : "cancel";
    if (value === "confirm") applyTransferToFeature();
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
      const pattern = activePattern();
      if (!pattern) return;
      pattern.material = material.id;
      publish();
    });
  return button;
}

function fitPattern(sectionId) {
  const feature = ensureFeature(sectionId);
  feature.stacks = feature.stacks.map((stack) => fitStack(stack, sectionId));
  design.stacks[sectionId] = feature;
}

function selectStack(index) {
  const feature = activeFeature();
  if (!Number.isInteger(index) || index < 0 || index >= feature.stacks.length) return;
  if (feature.selected === index) return;
  feature.selected = index;
  publish();
}

function addStack() {
  const feature = activeFeature();
  if (feature.stacks.length >= MAX_STACKS) return;
  const stack = fitStack(blankStack(design.nextId++, design.section), design.section);
  feature.stacks.push(stack);
  feature.selected = feature.stacks.length - 1;
  publish();
}

function copyStack() {
  const feature = activeFeature();
  if (feature.stacks.length >= MAX_STACKS) return;
  const source = fitStack(activeStack(), design.section);
  const items = source.items.map((item) => normalizePattern({
    ...item,
    id: design.nextId++,
  }, design.section));
  const gaps = items.length > 1
    ? normalizeGaps(source.gaps, items.length, items, design.section)
    : [];
  const stack = fitStack({
    selectedId: items[0] ? items[0].id : null,
    along: source.along,
    gaps,
    items,
    startAngle: stackStartAngle(source, design.section),
  }, design.section);
  feature.stacks.push(stack);
  feature.selected = feature.stacks.length - 1;
  publish();
}

function removeStackAt(index) {
  const feature = activeFeature();
  if (feature.stacks.length <= 1) return;
  if (!Number.isInteger(index) || index < 0 || index >= feature.stacks.length) return;
  feature.stacks.splice(index, 1);
  if (feature.selected >= feature.stacks.length) feature.selected = feature.stacks.length - 1;
  else if (feature.selected > index) feature.selected -= 1;
  publish();
}

function addInlay() {
  const sectionId = design.section;
  const stack = activeStack();
  const draft = draftForAdd(sectionId, null);
  if (!draft) return;
  draft.id = design.nextId++;
  if (!Array.isArray(stack.gaps)) stack.gaps = [];
  if (stack.items.length) stack.gaps.push(Math.max(GAP_CLEAR, 0.05));
  stack.items.push(draft);
  stack.selectedId = draft.id;
  publish();
}

function duplicateInlay() {
  const sectionId = design.section;
  const stack = activeStack();
  const source = activePattern();
  if (!source) return;
  const draft = draftForAdd(sectionId, source);
  if (!draft) return;
  draft.id = design.nextId++;
  if (!Array.isArray(stack.gaps)) stack.gaps = [];
  if (stack.items.length) stack.gaps.push(Math.max(GAP_CLEAR, 0.05));
  stack.items.push(draft);
  stack.selectedId = draft.id;
  publish();
}

function removeInlay(id) {
  const stack = activeStack();
  if (stack.items.length <= 1) return;
  const index = stack.items.findIndex((item) => item.id === id);
  if (index < 0) return;
  stack.items.splice(index, 1);
  const gaps = Array.isArray(stack.gaps) ? [...stack.gaps] : [];
  if (gaps.length) {
    if (index < gaps.length) gaps.splice(index, 1);
    else gaps.pop();
  }
  stack.gaps = normalizeGaps(gaps, stack.items.length, null, design.section);
  if (!stack.items.some((item) => item.id === stack.selectedId)) {
    stack.selectedId = stack.items[0].id;
  }
  publish();
}

function emptyStack(sectionId, source) {
  return fitStack({
    selectedId: null,
    along: source && Number.isFinite(Number(source.along)) ? Number(source.along) : 0.5,
    gaps: [],
    items: [],
    startAngle: stackStartAngle(source || {}, sectionId),
  }, sectionId);
}

function clearStack() {
  const feature = activeFeature();
  const current = feature.stacks[feature.selected];
  feature.stacks[feature.selected] = emptyStack(design.section, current);
  publish();
}

function hasAnyInlays() {
  return SECTIONS.some((id) => featureItemCount(id) > 0);
}

function clearAllInlays() {
  for (const id of SECTIONS) {
    design.stacks[id] = {
      selected: 0,
      stacks: [emptyStack(id, null)],
    };
  }
  publish();
}

function paintStackNote() {
  const note = document.getElementById("stack-note");
  if (!note) return;
  note.textContent = window.matchMedia("(max-width: 860px)").matches
    ? "Use Up and Down to change the order. Edit spacing between inlays. Butt end is above."
    : "Drag an inlay to change its order. Edit spacing between inlays in the list. Butt end is toward the top.";
}

function bindStackDrag() {
  let dragId = null;
  const clearMarks = () => {
    for (const item of stackList.children) item.classList.remove("is-dragging", "is-drop-before", "is-drop-after");
  };
  stackList.addEventListener("dragstart", (event) => {
    const row = event.target.closest("li[data-id]");
    if (
      !row
      || row.classList.contains("stack-gap")
      || row.classList.contains("stack-header")
      || event.target.closest("[data-remove]")
      || event.target.closest("[data-move]")
      || event.target.closest("[data-stack-index]")
      || event.target.closest("[data-size-id]")
      || event.target.closest("[data-shape-id]")
      || event.target.closest("[data-along-stack]")
      || event.target.closest(".stack-along")
      || event.target.closest(".layer-actions")
    ) {
      event.preventDefault();
      return;
    }
    if (activeStack().items.length < 2) {
      event.preventDefault();
      return;
    }
    dragId = Number(row.dataset.id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", row.dataset.id);
    row.classList.add("is-dragging");
  });
  stackList.addEventListener("dragover", (event) => {
    const row = event.target.closest("li[data-id]");
    if (!row || dragId == null) return;
    event.preventDefault();
    const after = event.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
    for (const item of stackList.children) {
      item.classList.toggle("is-drop-before", item === row && !after && dragId !== Number(row.dataset.id));
      item.classList.toggle("is-drop-after", item === row && after && dragId !== Number(row.dataset.id));
    }
  });
  stackList.addEventListener("drop", (event) => {
    const row = event.target.closest("li[data-id]");
    if (!row || dragId == null) return;
    event.preventDefault();
    const after = event.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
    const targetId = Number(row.dataset.id);
    clearMarks();
    moveInlay(dragId, targetId, after);
    dragId = null;
  });
  stackList.addEventListener("dragend", () => {
    dragId = null;
    clearMarks();
  });
}

function shiftInlay(id, direction) {
  const stack = activeStack();
  const index = stack.items.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= stack.items.length) return;
  moveInlay(id, stack.items[target].id, direction > 0);
}

function moveInlay(id, targetId, after) {
  const stack = activeStack();
  if (id === targetId) return;
  const from = stack.items.findIndex((item) => item.id === id);
  if (from < 0) return;
  const [item] = stack.items.splice(from, 1);
  let to = stack.items.findIndex((entry) => entry.id === targetId);
  if (to < 0) {
    stack.items.splice(from, 0, item);
    return;
  }
  if (after) to += 1;
  stack.items.splice(to, 0, item);
  // Gaps stay tied to list slots (between rows), not to specific inlays.
  stack.selectedId = id;
  publish();
}

function gapRow(index, value) {
  const row = document.createElement("li");
  row.className = "stack-gap";
  row.draggable = false;
  const label = document.createElement("label");
  const caption = document.createElement("span");
  caption.textContent = "Spacing (inches)";
  const input = document.createElement("input");
  input.type = "number";
  input.min = String(GAP_CLEAR);
  input.max = "12";
  input.step = "0.01";
  input.value = Number(value).toFixed(3);
  input.dataset.gapIndex = String(index);
  input.setAttribute("aria-label", `Spacing in inches between inlay ${index + 1} and ${index + 2}`);
  label.append(caption, input);
  row.append(label);
  return row;
}

function sizeField(item, index, sectionId) {
  const label = document.createElement("label");
  label.className = "layer-size";
  const caption = document.createElement("span");
  const input = document.createElement("input");
  input.type = "number";
  input.dataset.sizeId = String(item.id);
  if (item.shape === "strip") {
    caption.textContent = "Length (inches)";
    input.dataset.sizeKind = "length";
    input.min = String(STRIP_WIDTH);
    input.max = String(maxStripLength(sectionId).toFixed(2));
    input.step = "0.01";
    input.value = Number(item.length).toFixed(2);
    input.setAttribute("aria-label", `Strip length in inches for inlay ${index + 1}`);
  } else {
    caption.textContent = "Diameter (inches)";
    const select = document.createElement("select");
    select.dataset.sizeId = String(item.id);
    select.dataset.sizeKind = "diameter";
    select.setAttribute("aria-label", `Dot diameter in inches for inlay ${index + 1}`);
    for (const size of DOT_DIAMETERS) {
      const option = document.createElement("option");
      option.value = size.toFixed(3);
      option.textContent = dotSizeLabel(size);
      select.append(option);
    }
    select.value = nearest(Number(item.diameter), DOT_DIAMETERS, 0.078).toFixed(3);
    label.append(caption, select);
    return label;
  }
  label.append(caption, input);
  return label;
}

function stackHeaderRow(index, selected, canRemove, along) {
  const row = document.createElement("li");
  row.className = `stack-header${selected ? " is-selected" : " is-collapsed"}`;
  const top = document.createElement("div");
  top.className = "stack-header-row";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "stack-header-btn";
  button.dataset.stackIndex = String(index);
  button.setAttribute("aria-pressed", String(selected));
  button.textContent = `Stack ${index + 1}`;
  top.append(button);
  if (canRemove) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "stack-remove";
    remove.dataset.removeStack = String(index);
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove stack ${index + 1}`);
    top.append(remove);
  }
  row.append(top);
  if (selected) {
    const alongWrap = document.createElement("label");
    alongWrap.className = "stack-along";
    const caption = document.createElement("span");
    caption.textContent = "Stack center along feature";
    const input = document.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = "100";
    input.step = "1";
    input.value = String(Math.round(clampNum(along, 0, 1, 0.5) * 100));
    input.dataset.alongStack = String(index);
    input.setAttribute("aria-label", `Stack ${index + 1} center along the feature`);
    const output = document.createElement("output");
    output.dataset.alongOut = String(index);
    output.textContent = alongLabel(along);
    alongWrap.append(caption, input, output);
    row.append(alongWrap);
  }
  return row;
}

function layerShapeControls(item) {
  const actions = document.createElement("span");
  actions.className = "layer-actions";
  const shapes = document.createElement("span");
  shapes.className = "layer-shapes";
  shapes.setAttribute("role", "group");
  shapes.setAttribute("aria-label", "Inlay shape");
  for (const shape of ["round", "strip"]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "layer-shape";
    button.dataset.shapeId = String(item.id);
    button.dataset.shape = shape;
    button.setAttribute("aria-pressed", String(item.shape === shape));
    button.textContent = shape === "round" ? "Round" : "Strip";
    shapes.append(button);
  }
  actions.append(shapes);
  return actions;
}

function drawStack() {
  const feature = activeFeature();
  const sectionId = design.section;
  const narrow = window.matchMedia("(max-width: 860px)").matches;
  const rows = [];
  const multi = feature.stacks.length > 1;
  feature.stacks.forEach((stack, stackIndex) => {
    const selected = stackIndex === feature.selected;
    rows.push(stackHeaderRow(stackIndex, selected, multi, stack.along));
    if (multi && !selected) return;
    const gaps = normalizeGaps(stack.gaps, stack.items.length, stack.items, sectionId);
    stack.items.forEach((item, index) => {
      const material = materialById(item.material) || materialById("ebony");
      const row = document.createElement("li");
      row.draggable = !narrow && stack.items.length > 1;
      row.dataset.id = String(item.id);
      const button = document.createElement("div");
      button.className = `layer${item.id === stack.selectedId ? " is-selected" : ""}`;
      button.dataset.id = String(item.id);
      button.tabIndex = 0;
      button.setAttribute("role", "button");
      const swatch = document.createElement("i");
      swatch.style.background = material.fill;
      const text = document.createElement("span");
      const title = document.createElement("b");
      title.textContent = `${index + 1}. ${material.name}`;
      const detail = document.createElement("small");
      detail.textContent = item.shape === "round"
        ? `Round · ${item.count} around`
        : `Strip ${STRIP_WIDTH.toFixed(2)} in wide · ${item.count} around`;
      text.append(title, detail, sizeField(item, index, sectionId));
      const actions = layerShapeControls(item);
      if (narrow && stack.items.length > 1) {
        const moves = document.createElement("span");
        moves.className = "layer-move";
        const up = document.createElement("button");
        up.type = "button";
        up.dataset.move = "up";
        up.textContent = "Up";
        up.disabled = index === 0;
        up.setAttribute("aria-label", "Move this inlay toward the butt end");
        const down = document.createElement("button");
        down.type = "button";
        down.dataset.move = "down";
        down.textContent = "Down";
        down.disabled = index === stack.items.length - 1;
        down.setAttribute("aria-label", "Move this inlay toward the joint end");
        moves.append(up, down);
        button.append(swatch, text, moves, actions);
      } else {
        button.append(swatch, text, actions);
      }
      if (stack.items.length > 1) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.dataset.remove = String(item.id);
        remove.textContent = "Remove";
        actions.append(remove);
      }
      row.append(button);
      rows.push(row);
      if (index < gaps.length) rows.push(gapRow(index, gaps[index]));
    });
  });
  const activeEl = document.activeElement;
  const activeGap = activeEl && activeEl.dataset ? activeEl.dataset.gapIndex : null;
  const activeGapValue = activeGap != null && activeEl ? activeEl.value : null;
  const activeSizeId = activeEl && activeEl.dataset ? activeEl.dataset.sizeId : null;
  const activeSizeValue = activeSizeId != null && activeEl ? activeEl.value : null;
  const activeAlong = activeEl && activeEl.dataset ? activeEl.dataset.alongStack : null;
  const activeAlongValue = activeAlong != null && activeEl ? activeEl.value : null;
  stackList.replaceChildren(...rows);
  if (activeAlong != null) {
    const next = stackList.querySelector(`[data-along-stack="${activeAlong}"]`);
    if (next) {
      if (activeAlongValue != null) next.value = activeAlongValue;
      next.focus();
    }
  } else if (activeGap != null) {
    const next = stackList.querySelector(`[data-gap-index="${activeGap}"]`);
    if (next) {
      if (activeGapValue != null) next.value = activeGapValue;
      next.focus();
      if (typeof next.selectionStart === "number") {
        const cursor = activeGapValue == null ? next.value.length : activeGapValue.length;
        next.setSelectionRange(cursor, cursor);
      }
    }
  } else if (activeSizeId != null) {
    const next = stackList.querySelector(`[data-size-id="${activeSizeId}"]`);
    if (next) {
      if (activeSizeValue != null && next.tagName !== "SELECT") next.value = activeSizeValue;
      next.focus();
      if (typeof next.selectionStart === "number") {
        const cursor = activeSizeValue == null ? next.value.length : activeSizeValue.length;
        next.setSelectionRange(cursor, cursor);
      }
    }
  }
  const room = canAddInlay(sectionId);
  const atStackLimit = feature.stacks.length >= MAX_STACKS;
  document.getElementById("add-stack").disabled = atStackLimit;
  document.getElementById("copy-stack").disabled = atStackLimit;
  document.getElementById("add-inlay").disabled = !room;
  document.getElementById("duplicate-inlay").disabled = !room || !activePattern();
}

function undoDesign() {
  const previous = history.pop();
  if (!previous) return;
  const saved = JSON.parse(previous);
  design.section = saved.section;
  design.nextId = saved.nextId;
  design.stacks = saved.stacks;
  restoring = true;
  publish();
  restoring = false;
}

function snapshot() {
  return JSON.stringify(design);
}

function queueAlongPaint() {
  if (alongPaintQueued) return;
  alongPaintQueued = requestAnimationFrame(() => {
    alongPaintQueued = 0;
    paintView();
  });
}

function paintAlongLive(index) {
  fitPattern(design.section);
  const stack = activeFeature().stacks[index] || activeStack();
  const output = stackList.querySelector(`[data-along-out="${index}"]`);
  if (output) output.textContent = alongLabel(stack.along || 0.5);
  localStorage.setItem(STORAGE_KEY, snapshot());
  queueAlongPaint();
}

function publish() {
  const cue = cueContext();
  if (design.section === "handle" && wrapBlocksHandle()) design.section = "sleeve";
  if (!SECTIONS.includes(design.section)) design.section = "sleeve";
  fitPattern(design.section);
  const current = snapshot();
  if (!restoring && !alongSliding && lastSnapshot && lastSnapshot !== current) {
    history.push(lastSnapshot);
    if (history.length > 40) history.shift();
  }
  lastSnapshot = current;
  document.getElementById("undo-inlay").disabled = history.length === 0;
  document.getElementById("clear-stack").disabled = activeStack().items.length === 0;
  document.getElementById("clear-inlays").disabled = !hasAnyInlays();

  const pattern = activePattern();
  const rule = placementRule(design.section);
  const blocked = wrapBlocksHandle();
  document.getElementById("handle-block").hidden = !blocked;
  for (const button of document.querySelectorAll("[data-section]")) {
    const section = button.dataset.section;
    button.setAttribute("aria-pressed", String(section === design.section));
    button.disabled = section === "handle" && blocked;
  }
  document.getElementById("section-note").textContent = sectionNoteFor(design.section);
  document.getElementById("view-caption").textContent = `${SECTION_LABELS[design.section]} · 3D`;
  if (!alongSliding) drawStack();

  const hasPattern = Boolean(pattern);
  const stack = activeStack();
  startAngleInput.disabled = false;
  if (document.activeElement !== startAngleInput) {
    startAngleInput.value = Number(stackStartAngle(stack, design.section)).toFixed(1);
  }
  if (!hasPattern) {
    countInput.disabled = true;
    angleInput.disabled = true;
    document.getElementById("pattern-note").textContent = "Add an inlay to start this stack.";
    localStorage.setItem(STORAGE_KEY, current);
    syncAddButton();
    paintView();
    return;
  }

  countInput.disabled = rule.lockCount;
  angleInput.disabled = rule.lockCount;
  const around = stackAroundCount(stack);
  if (document.activeElement !== countInput) countInput.value = String(around);
  if (document.activeElement !== angleInput) angleInput.value = (360 / around).toFixed(1);

  for (const button of document.querySelectorAll("#materials .material-tile")) {
    button.setAttribute("aria-pressed", String(button.dataset.material === pattern.material));
  }

  const material = materialById(pattern.material);
  const stackCount = activeStack().items.length;
  const stackTotal = activeFeature().stacks.length;
  const stackLabel = stackTotal > 1 ? ` · stack ${activeFeature().selected + 1} of ${stackTotal}` : "";
  document.getElementById("pattern-note").textContent = pattern.shape === "round"
    ? `Selected: round ${dotSizeLabel(pattern.diameter)} · ${pattern.count} around · ${material.name}${stackCount > 1 ? ` · ${stackCount} in stack` : ""}${stackLabel}`
    : `Selected: strip ${pattern.length.toFixed(2)} × ${STRIP_WIDTH.toFixed(2)} in · ${pattern.count} around · ${material.name}${stackCount > 1 ? ` · ${stackCount} in stack` : ""}${stackLabel}`;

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
  const canTransfer = activeStack().items.length > 0 && copyTargetSections().length > 0;
  document.getElementById("add-to-cue").disabled = false;
  document.getElementById("move-pattern").disabled = !canTransfer;
  document.getElementById("copy-pattern").disabled = !canTransfer;
}

function copyTargetSections() {
  const cue = cueContext();
  const blocked = wrapBlocksHandle();
  return SECTIONS.filter((id) => {
    if (id === design.section) return false;
    if (id === "handle" && blocked) return false;
    return true;
  });
}

let transferMode = "copy";

function openTransferDialog(mode) {
  transferMode = mode === "move" ? "move" : "copy";
  const root = document.getElementById("copy-positions");
  root.replaceChildren();
  const targets = copyTargetSections();
  if (!targets.length) return;
  targets.forEach((id, index) => {
    const label = document.createElement("label");
    label.className = "sheet-option";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "copy-target";
    input.value = id;
    if (index === 0) input.checked = true;
    label.append(input, document.createTextNode(` ${SECTION_LABELS[id]}`));
    root.append(label);
  });
  const moving = transferMode === "move";
  document.getElementById("transfer-title").textContent = moving ? "Move to" : "Copy to";
  document.getElementById("transfer-confirm").textContent = moving ? "Move" : "Copy";
  document.getElementById("copy-dialog").showModal();
}

function featureMaxStackLength(sectionId) {
  return Math.max(0.05, featureBounds(sectionId).length - EDGE_CLEAR * 2);
}

function compressStackForFeature(source, sectionId) {
  const items = source.items.map((item) => normalizePattern({ ...item, id: design.nextId++ }, sectionId));
  let gaps = items.length > 1
    ? normalizeGaps(source.gaps, items.length, items, sectionId)
    : [];
  const maxStack = featureMaxStackLength(sectionId);
  let total = stackLengthInches(items, gaps);
  while (total > maxStack + 1e-6) {
    let shrunk = false;
    for (let i = 0; i < gaps.length; i += 1) {
      if (gaps[i] > GAP_CLEAR + 1e-6) {
        gaps[i] = Math.max(GAP_CLEAR, gaps[i] - 0.01);
        shrunk = true;
      }
    }
    if (!shrunk) break;
    gaps = gaps.map((gap) => Math.round(Math.max(GAP_CLEAR, gap) * 1000) / 1000);
    total = stackLengthInches(items, gaps);
  }
  const fits = total <= maxStack + 1e-6;
  const stack = fitStack({
    selectedId: items[0] ? items[0].id : null,
    along: source.along,
    gaps,
    items,
    startAngle: stackStartAngle(source, sectionId),
  }, sectionId);
  return { stack, fits };
}

function applyTransferToFeature() {
  const selected = document.querySelector("#copy-positions input[name='copy-target']:checked");
  if (!selected) return;
  const targetId = selected.value;
  const sourceId = design.section;
  const sourceFeature = ensureFeature(sourceId);
  const sourceIndex = sourceFeature.selected;
  const source = fitStack(sourceFeature.stacks[sourceIndex], sourceId);
  if (!source.items.length) return;
  const { stack, fits } = compressStackForFeature(source, targetId);
  const targetFeature = ensureFeature(targetId);
  if (targetFeature.stacks.length >= MAX_STACKS) {
    window.alert("That feature already has the maximum number of stacks.");
    return;
  }
  targetFeature.stacks.push(stack);
  targetFeature.selected = targetFeature.stacks.length - 1;
  if (transferMode === "move") {
    if (sourceFeature.stacks.length <= 1) {
      sourceFeature.stacks[0] = fitStack(blankStack(design.nextId++, sourceId), sourceId);
      sourceFeature.selected = 0;
    } else {
      sourceFeature.stacks.splice(sourceIndex, 1);
      sourceFeature.selected = Math.min(sourceIndex, sourceFeature.stacks.length - 1);
    }
  }
  const changed = design.section !== targetId;
  design.section = targetId;
  if (changed && SectionView && SectionView.resetView) SectionView.resetView();
  publish();
  if (!fits) {
    window.alert("Stack must be modified to fit on this feature.");
  }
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
    angleOffset: Number.isFinite(Number(pattern.angleOffset)) ? Number(pattern.angleOffset) : (fitted.angleOffset || 0),
    placement: fitted.placement || "free",
    material: material.id,
    name: material.name,
    kind: material.kind,
    fill: material.fill,
  };
}

function exportStack(sectionId) {
  const feature = ensureFeature(sectionId);
  const items = [];
  for (const stack of feature.stacks) {
    const fitted = fitStack(stack, sectionId);
    for (const item of fitted.items) items.push(exportPattern(item, sectionId));
  }
  return { items };
}

function addToCue() {
  // Full replace of Cue Forge applied inlays, including empty sections and
  // obsolete designer positions (windows / points) left from older builds.
  const applied = {
    sleeve: null,
    windows: null,
    points: null,
    forearm: null,
    handle: null,
  };
  const positions = [];
  const patterns = {};
  for (const id of SECTIONS) {
    positions.push(id);
    if (id === "handle" && wrapBlocksHandle()) {
      applied[id] = null;
      patterns[id] = { items: [] };
      continue;
    }
    const exported = exportStack(id);
    applied[id] = exported.items.length ? exported : null;
    patterns[id] = exported;
  }
  // Also clear obsolete keys in the hash payload so absorb wipes them.
  for (const id of ["windows", "points"]) {
    positions.push(id);
    patterns[id] = { items: [] };
  }
  try {
    localStorage.setItem("cuebuilder.applied-inlay", JSON.stringify(applied));
  } catch (error) {
    /* Cue Forge still receives the hash payload below. */
  }
  const payload = { positions, patterns, replace: true };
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

function shadeRgb(rgb, angle) {
  const light = 0.78 + 0.22 * Math.max(0, Math.cos(angle - 0.35));
  return rgb.map((channel) => Math.min(1, channel * light));
}

function veneerIdsFor(cue) {
  return [1, 2, 3].slice(0, Number(cue.veneers) || 0).map((layer) => cue[`veneer${layer}`]);
}

function veneerFills(ids) {
  return ids.map((id) => {
    const color = catalogFind(catalog.veneerColors, id, "black");
    return hexToUnit(color.fill || "#332d33");
  });
}

function pointWoodTip(x0, xTip, baseHalf, veneerCount) {
  if (!veneerCount) return xTip;
  const scale = (baseHalf + veneerCount * 0.055) / baseHalf;
  return x0 + (xTip - x0) / scale;
}

function veneerTip(x0, x1, xLimit, baseHalf, extra) {
  const scale = (baseHalf + extra) / baseHalf;
  const xEnd = x0 + (x1 - x0) * scale;
  if (xLimit == null) return xEnd;
  return x1 >= x0 ? Math.min(xEnd, xLimit) : Math.max(xEnd, xLimit);
}

function makePointSpec(style, woodFillHex, veneerIds, xWide, xTip, xLimit, windowed, bridged, radiusAtWide) {
  if (!style || !style.count) return null;
  const baseHalf = style.count >= 6 ? 0.22 : 0.3;
  const veneers = veneerFills(veneerIds);
  const woodTip = pointWoodTip(xWide, xTip, baseHalf, veneers.length);
  const dir = woodTip >= xWide ? 1 : -1;
  const windowedOn = Boolean(windowed) && veneers.length > 0;
  const windowAlong = windowedOn ? 0.055 * Math.max(0.4, radiusAtWide) : VENEER_ALONG;
  return {
    count: style.count,
    x0: xWide,
    x1: woodTip,
    woodStart: windowedOn ? xWide + dir * veneers.length * windowAlong : xWide,
    xLimit,
    baseHalf,
    layerStarts: veneers.map((_, index) => (windowedOn ? xWide + dir * index * windowAlong : xWide)),
    layerEnds: veneers.map((_, index) => veneerTip(xWide, woodTip, xLimit, baseHalf, (veneers.length - index) * 0.055)),
    fill: hexToUnit(woodFillHex),
    veneers,
    windowed: windowedOn,
    veneerAlong: windowAlong,
    bridged: Boolean(bridged) && veneers.length > 0 && style.count > 1,
  };
}

function makeRectSpec(cue, count, woodFillHex, veneerIds, layout) {
  if (!count) return null;
  const veneers = veneerFills(veneerIds);
  const layers = veneers.length;
  const room = Math.max(0, (layout.sleeve1 - layout.sleeve0) - 0.3);
  const pads = layers ? Math.min(layers * VENEER_ALONG, Math.max(0, room - 0.12) / 2) : 0;
  const padEach = layers ? pads / layers : 0;
  const maxLength = Math.max(0.2, (layout.sleeve1 - layout.sleeve0) - 0.3 - pads * 2);
  const length = Math.min(cue.sleeveInlayLength || 1.35, maxLength);
  const mid = (layout.sleeve0 + layout.sleeve1) / 2;
  const x0 = mid - length / 2;
  const x1 = mid + length / 2;
  if (x1 - x0 < 0.02) return null;
  const thinRadius = radiusAtLayout(x1, layout);
  const widthIn = cue.sleeveInlayWidth || 0.32;
  return {
    shape: "rect",
    count,
    x0,
    x1,
    widthIn,
    veneerAroundIn: VENEER_AROUND,
    baseHalf: (widthIn / 2) / Math.max(thinRadius, 0.05),
    layerPads: veneers.map((_, index) => (veneers.length - index) * padEach),
    fill: hexToUnit(woodFillHex),
    veneers,
  };
}

function componentPointSpecs(sectionId, cue, layout, radiusAt) {
  const veneerIds = veneerIdsFor(cue);
  const inlayFill = woodColor(cue.pointWood);
  const forearmStyle = pointStyle(cue.points);
  const sleeveStyle = cue.sleevePoints === "rectangles"
    ? null
    : pointStyle(cue.sleevePoints === "none" ? "none" : (cue.sleevePoints || cue.points));
  const specs = [];
  if (sectionId === "sleeve") {
    if (cue.sleevePoints === "rectangles") {
      const rect = makeRectSpec(cue, pointCountFor(cue.points), inlayFill, veneerIds, layout);
      if (rect) specs.push(rect);
    } else if (sleeveStyle && sleeveStyle.count) {
      const spec = makePointSpec(
        sleeveStyle,
        inlayFill,
        veneerIds,
        layout.sleeve1,
        layout.sleevePoint,
        layout.sleeve0 + 0.03,
        cue.windowedPoints,
        cue.bridgedVeneers,
        radiusAt(layout.sleeve1)
      );
      if (spec) specs.push(spec);
    }
  } else if (sectionId === "forearm") {
    if (forearmStyle && forearmStyle.count) {
      const spec = makePointSpec(
        forearmStyle,
        inlayFill,
        veneerIds,
        layout.aJoint1,
        layout.point1,
        layout.ring0 - 0.05,
        cue.windowedPoints,
        cue.bridgedVeneers,
        radiusAt(layout.aJoint1)
      );
      if (spec) specs.push(spec);
    }
  }
  return specs;
}

function viewSpan(sectionId, cue, layout) {
  if (sectionId === "sleeve") return { x0: layout.sleeve0, x1: layout.sleeve1 };
  if (sectionId === "handle") return { x0: layout.wrap0, x1: layout.wrap1 };
  return { x0: layout.aJoint1, x1: layout.ring0 };
}

function paintView() {
  if (!SectionView) return;
  const cue = cueContext();
  const layout = previewLayout(cue);
  const span = viewSpan(design.section, cue, layout);
  const x0 = span.x0;
  const x1 = span.x1;
  const bodyFill = hexToUnit(woodColor(design.section === "handle" ? cue.handleWood : cue.butt));
  const radiusAt = (x) => radiusAtLayout(x, layout);
  const points = componentPointSpecs(design.section, cue, layout, radiusAt);
  for (const stack of featureStacks(design.section)) {
    for (const pattern of stack.items) {
      const inlaySpec = sectionInlaySpec(design.section, pattern, layout, radiusAt);
      if (inlaySpec) points.push(inlaySpec);
    }
  }
  const breaks = [x0];
  const steps = Math.max(6, Math.ceil((x1 - x0) / 0.18));
  for (let i = 1; i < steps; i += 1) breaks.push(x0 + (x1 - x0) * (i / steps));
  breaks.push(x1);
  SectionView.update({
    x0,
    x1,
    flatEnd: true,
    breaks,
    radiusAt,
    linenDetail: design.section === "handle" && cue.wrap === "linen"
      ? { x0, x1, step: 0.02 }
      : null,
    colorAt: (x, angle) => {
      if (design.section === "handle" && cue.wrap === "leather") {
        return { rgb: shadeRgb(hexToUnit("#6a3a22"), angle), uv: [-1, 0] };
      }
      return { rgb: shadeRgb(bodyFill, angle), uv: [-1, 0] };
    },
    points,
  });
  syncViewZoom();
}

function sectionInlaySpec(sectionId, pattern, layout, radiusAt) {
  const material = materialById(pattern.material) || materialById("ebony");
  const feature = featureBounds(sectionId);
  const span = feature.length;
  const center = feature.x0 + pattern.along * span;
  if (pattern.shape === "strip") {
    const maxLen = Math.max(STRIP_WIDTH, span - EDGE_CLEAR * 2);
    const length = Math.min(pattern.length, maxLen);
    const x0 = Math.max(feature.x0 + EDGE_CLEAR, center - length / 2);
    const x1 = Math.min(feature.x1 - EDGE_CLEAR, center + length / 2);
    if (x1 - x0 < 0.015) return null;
    const thinRadius = Math.max(0.05, radiusAt((x0 + x1) / 2));
    return {
      shape: "rect",
      decorative: true,
      count: pattern.count,
      angleOffset: pattern.angleOffset || 0,
      x0,
      x1,
      widthIn: STRIP_WIDTH,
      veneerAroundIn: 0,
      baseHalf: (STRIP_WIDTH / 2) / thinRadius,
      layerPads: [],
      fill: hexToUnit(material.fill),
      veneers: [],
    };
  }
  const diameter = pattern.diameter || 0.078;
  const radius = Math.max(0.025, diameter / 2);
  return {
    shape: "dot",
    decorative: true,
    count: pattern.count,
    angleOffset: pattern.angleOffset || 0,
    diameter,
    center,
    x0: center - radius,
    x1: center + radius,
    fill: hexToUnit(material.fill),
    veneers: [],
  };
}

function syncViewZoom() {
  const state = SectionView && SectionView.zoomState ? SectionView.zoomState() : null;
  document.getElementById("view-zoom-out").disabled = !(state && state.canZoomOut);
  document.getElementById("view-zoom-in").disabled = !(state && state.canZoomIn);
  document.getElementById("view-zoom-fit").disabled = false;
  document.getElementById("view-section").classList.add("is-zoomed");
}

function bindViewZoom() {
  document.getElementById("view-zoom-in").addEventListener("click", () => {
    if (SectionView) SectionView.nudgeZoom(-1);
    syncViewZoom();
  });
  document.getElementById("view-zoom-out").addEventListener("click", () => {
    if (SectionView) SectionView.nudgeZoom(1);
    syncViewZoom();
  });
  document.getElementById("view-zoom-fit").addEventListener("click", () => {
    if (SectionView && SectionView.resetView) SectionView.resetView();
    paintView();
    syncViewZoom();
  });
  if (SectionView && SectionView.watchView) {
    SectionView.watchView(() => syncViewZoom());
  }
}

function clampNum(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function clampInt(value, min, max) {
  return Math.round(clampNum(value, min, max, min));
}
