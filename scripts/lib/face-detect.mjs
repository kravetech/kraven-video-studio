// Frontal-face detection in plain JavaScript over an OpenCV stump cascade.
//
// No native module, no Python, no network and no cloud model: the cascade is a
// pinned local XML file provisioned next to the other studio tools. The
// detector proposes where a face is; it never decides how a shot is framed.
// Misses and extra detections are reported as coverage and candidate evidence
// for a person to review, never silently trusted.

// Space-separated numbers, as OpenCV writes them inside an element.
const numbers = (text, where) => {
  const out = [];
  for (const token of String(text).trim().split(/\s+/)) {
    if (!token) continue;
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error(`Cascade ${where} holds a non-numeric value "${token}".`);
    out.push(value);
  }
  if (!out.length) throw new Error(`Cascade ${where} is empty.`);
  return out;
};

// Reads a stump-based HAAR cascade into flat typed arrays. Anything else
// (LBP features, cascades with real decision trees) is refused rather than
// silently mis-evaluated.
export function loadCascade(xml) {
  if (typeof xml !== "string" || !xml.includes("<opencv_storage>")) throw new Error("Not an OpenCV cascade file.");
  const tag = (name) => xml.match(new RegExp(`<${name}>([^<]+)</${name}>`))?.[1]?.trim();
  if (tag("stageType") !== "BOOST") throw new Error(`Unsupported cascade stageType "${tag("stageType")}"; this detector reads BOOST cascades.`);
  if (tag("featureType") !== "HAAR") throw new Error(`Unsupported cascade featureType "${tag("featureType")}"; this detector reads HAAR cascades.`);
  const windowWidth = Number(tag("width"));
  const windowHeight = Number(tag("height"));
  if (!(windowWidth > 0) || !(windowHeight > 0)) throw new Error("Cascade window size is missing.");

  // Features: each is one to three weighted rectangles in window coordinates.
  const start = xml.indexOf("<features>");
  const stop = xml.indexOf("</features>");
  if (start < 0 || stop < start) throw new Error("Cascade has no features.");
  const featuresBlock = xml.slice(start, stop);
  const rectOffset = [];
  const rectCount = [];
  const rx = [], ry = [], rw = [], rh = [], rweight = [];
  for (const [, body] of featuresBlock.matchAll(/<rects>([\s\S]*?)<\/rects>/g)) {
    const rects = [...body.matchAll(/<_>\s*([-0-9.e+ ]+?)\s*<\/_>/g)];
    if (!rects.length || rects.length > 3) throw new Error(`A cascade feature has ${rects.length} rectangles; 1 to 3 are supported.`);
    rectOffset.push(rx.length);
    rectCount.push(rects.length);
    for (const [, line] of rects) {
      const [x, y, w, h, weight] = numbers(line, "feature rectangle");
      if (![x, y, w, h, weight].every((n) => Number.isFinite(n)) || w <= 0 || h <= 0 || x < 0 || y < 0 ||
          x + w > windowWidth || y + h > windowHeight) {
        throw new Error(`A cascade feature rectangle (${line.trim()}) lies outside the ${windowWidth}x${windowHeight} window.`);
      }
      rx.push(x); ry.push(y); rw.push(w); rh.push(h); rweight.push(weight);
    }
  }

  // Stages: each holds stumps that refer to a feature by index.
  const stageThreshold = [], stageStart = [], stageCount = [];
  const wFeature = [], wThreshold = [], wLeft = [], wRight = [];
  const stagesFrom = xml.indexOf("<stages>");
  const stagesTo = xml.indexOf("</stages>");
  if (stagesFrom < 0 || stagesTo < stagesFrom) throw new Error("Cascade has no stages.");
  const stagesBlock = xml.slice(stagesFrom, stagesTo);
  const stagePattern = /<maxWeakCount>(\d+)<\/maxWeakCount>\s*<stageThreshold>([-0-9.e+]+)<\/stageThreshold>\s*<weakClassifiers>([\s\S]*?)<\/weakClassifiers>/g;
  for (const [, declared, threshold, weak] of stagesBlock.matchAll(stagePattern)) {
    stageStart.push(wFeature.length);
    stageThreshold.push(Number(threshold));
    let stumps = 0;
    for (const [, nodes, leaves] of weak.matchAll(/<internalNodes>([\s\S]*?)<\/internalNodes>\s*<leafValues>([\s\S]*?)<\/leafValues>/g)) {
      const node = numbers(nodes, "internalNodes");
      const leaf = numbers(leaves, "leafValues");
      // [left, right, featureIndex, threshold], both children terminal.
      if (node.length !== 4 || leaf.length !== 2) throw new Error("Only single-split stumps are supported in this cascade.");
      const feature = node[2];
      if (!Number.isInteger(feature) || feature < 0 || feature >= rectCount.length) throw new Error(`A stump refers to missing feature ${feature}.`);
      wFeature.push(feature); wThreshold.push(node[3]); wLeft.push(leaf[0]); wRight.push(leaf[1]);
      stumps++;
    }
    if (!stumps) throw new Error("A cascade stage has no weak classifiers.");
    if (stumps > Number(declared)) throw new Error(`A cascade stage declares ${declared} weak classifiers but holds ${stumps}.`);
    stageCount.push(stumps);
  }
  if (!stageThreshold.length) throw new Error("Cascade has no stages.");

  return {
    windowWidth, windowHeight,
    features: rectCount.length,
    stumps: wFeature.length,
    stages: stageThreshold.length,
    rectOffset: Int32Array.from(rectOffset), rectCount: Int32Array.from(rectCount),
    rx: Int32Array.from(rx), ry: Int32Array.from(ry), rw: Int32Array.from(rw), rh: Int32Array.from(rh),
    rweight: Float64Array.from(rweight),
    stageStart: Int32Array.from(stageStart), stageCount: Int32Array.from(stageCount),
    stageThreshold: Float64Array.from(stageThreshold),
    wFeature: Int32Array.from(wFeature), wThreshold: Float64Array.from(wThreshold),
    wLeft: Float64Array.from(wLeft), wRight: Float64Array.from(wRight),
  };
}

// Summed-area tables for the picture and its squares, so a window's sum and
// variance cost four lookups each whatever the window size.
function integrals(gray, width, height) {
  const stride = width + 1;
  const sum = new Float64Array(stride * (height + 1));
  const square = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0, rowSquare = 0;
    const above = y * stride, here = (y + 1) * stride;
    for (let x = 0; x < width; x++) {
      const value = gray[y * width + x];
      rowSum += value; rowSquare += value * value;
      sum[here + x + 1] = sum[above + x + 1] + rowSum;
      square[here + x + 1] = square[above + x + 1] + rowSquare;
    }
  }
  return { sum, square, stride };
}

// OpenCV's rectangle grouping: detections that agree within a fraction of
// their size describe one face, and how many agree is the only confidence
// this detector reports.
function group(found, minNeighbors, eps = 0.2) {
  const parent = found.map((_, i) => i);
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < found.length; i++) {
    for (let k = i + 1; k < found.length; k++) {
      const a = found[i], b = found[k];
      const delta = eps * (Math.min(a.w, b.w) + Math.min(a.h, b.h)) * 0.5;
      if (Math.abs(a.x - b.x) <= delta && Math.abs(a.y - b.y) <= delta &&
          Math.abs(a.x + a.w - b.x - b.w) <= delta && Math.abs(a.y + a.h - b.y - b.h) <= delta) {
        const ra = root(i), rb = root(k);
        if (ra !== rb) parent[ra] = rb;
      }
    }
  }
  const groups = new Map();
  found.forEach((box, i) => {
    const key = root(i);
    const g = groups.get(key) ?? { x: 0, y: 0, w: 0, h: 0, neighbors: 0 };
    g.x += box.x; g.y += box.y; g.w += box.w; g.h += box.h; g.neighbors++;
    groups.set(key, g);
  });
  return [...groups.values()]
    .filter((g) => g.neighbors >= minNeighbors)
    .map((g) => ({
      x: Math.round(g.x / g.neighbors), y: Math.round(g.y / g.neighbors),
      w: Math.round(g.w / g.neighbors), h: Math.round(g.h / g.neighbors),
      neighbors: g.neighbors,
    }))
    .sort((a, b) => b.w * b.h - a.w * a.h);
}

// Detects frontal faces in an 8-bit grayscale frame. Returns boxes in frame
// pixels, largest first, each with the neighbour count that produced it.
export function detectFaces(gray, width, height, cascade, options = {}) {
  const { scaleFactor = 1.2, minNeighbors = 3, minSize = 48, maxSize = 0 } = options;
  if (!(gray?.length === width * height)) throw new Error(`Grayscale frame is ${gray?.length ?? 0} bytes, expected ${width * height}.`);
  if (!(scaleFactor > 1.01)) throw new Error("scaleFactor must be greater than 1.01.");
  if (!(minNeighbors >= 1)) throw new Error("minNeighbors must be at least 1.");
  const { sum, square, stride } = integrals(gray, width, height);
  const biggest = Math.min(maxSize > 0 ? maxSize : Math.min(width, height), width, height);
  const smallest = Math.max(minSize, cascade.windowWidth);
  const found = [];
  const rects = cascade.rx.length;
  const o0 = new Int32Array(rects), o1 = new Int32Array(rects), o2 = new Int32Array(rects), o3 = new Int32Array(rects);
  const weight = new Float64Array(rects);

  for (let size = smallest; size <= biggest; size = Math.ceil(size * scaleFactor)) {
    const scale = size / cascade.windowWidth;
    const winW = Math.round(cascade.windowWidth * scale);
    const winH = Math.round(cascade.windowHeight * scale);
    if (winW >= width || winH >= height) break;
    // Mean and variance are measured over the window's inner rectangle, one
    // scaled pixel in from every edge, the way the cascade was trained.
    const normX = Math.round(scale), normY = Math.round(scale);
    const normW = Math.round((cascade.windowWidth - 2) * scale);
    const normH = Math.round((cascade.windowHeight - 2) * scale);
    if (normW <= 0 || normH <= 0) continue;
    const inverseArea = 1 / (normW * normH);
    const n0 = normY * stride + normX, n1 = n0 + normW;
    const n2 = (normY + normH) * stride + normX, n3 = n2 + normW;

    // Per-scale precomputation: every feature rectangle becomes four integral
    // offsets relative to the window origin, so the inner loop is arithmetic.
    for (let f = 0; f < cascade.rectCount.length; f++) {
      const at = cascade.rectOffset[f], count = cascade.rectCount[f];
      let area0 = 0, balance = 0;
      for (let r = at; r < at + count; r++) {
        const dx = Math.round(cascade.rx[r] * scale), dy = Math.round(cascade.ry[r] * scale);
        const dw = Math.max(1, Math.round(cascade.rw[r] * scale)), dh = Math.max(1, Math.round(cascade.rh[r] * scale));
        o0[r] = dy * stride + dx;
        o1[r] = dy * stride + dx + dw;
        o2[r] = (dy + dh) * stride + dx;
        o3[r] = (dy + dh) * stride + dx + dw;
        // Folding the normalization area in here keeps a multiply out of the
        // hot loop.
        weight[r] = cascade.rweight[r] * inverseArea;
        if (r === at) area0 = dw * dh;
        else balance += weight[r] * dw * dh;
      }
      // Rounding the rectangles to whole pixels breaks the area ratio the
      // trained weights assume, which at scales above 1 shifts every feature
      // by a constant and makes the cascade reject everything. The enclosing
      // rectangle's weight is recomputed so the feature still reads zero on a
      // flat patch, exactly as OpenCV does when it scales a cascade.
      if (!(area0 > 0)) throw new Error("A cascade feature scaled to an empty rectangle.");
      weight[at] = -balance / area0;
    }

    const step = Math.max(1, Math.round(scale * 2));
    for (let y = 0; y + winH < height; y += step) {
      for (let x = 0; x + winW < width; x += step) {
        const base = y * stride + x;
        const total = sum[base + n0] - sum[base + n1] - sum[base + n2] + sum[base + n3];
        const squares = square[base + n0] - square[base + n1] - square[base + n2] + square[base + n3];
        const mean = total * inverseArea;
        const variance = squares * inverseArea - mean * mean;
        // A flat window has no contrast to normalize against; 1 keeps the
        // comparison defined, and such windows fail the early stages anyway.
        const deviation = variance > 0 ? Math.sqrt(variance) : 1;

        let passed = true;
        for (let s = 0; s < cascade.stageThreshold.length; s++) {
          const from = cascade.stageStart[s], to = from + cascade.stageCount[s];
          let stage = 0;
          for (let k = from; k < to; k++) {
            const f = cascade.wFeature[k];
            const at = cascade.rectOffset[f], count = cascade.rectCount[f];
            let value = 0;
            for (let r = at; r < at + count; r++) {
              value += (sum[base + o0[r]] - sum[base + o1[r]] - sum[base + o2[r]] + sum[base + o3[r]]) * weight[r];
            }
            stage += value < cascade.wThreshold[k] * deviation ? cascade.wLeft[k] : cascade.wRight[k];
          }
          if (stage < cascade.stageThreshold[s]) { passed = false; break; }
        }
        if (passed) found.push({ x, y, w: winW, h: winH });
      }
    }
  }
  return group(found, minNeighbors);
}
