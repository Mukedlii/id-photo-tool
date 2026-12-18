/* PhotoSpec geometry + compliance math. Pure functions: runs in the browser
   (window.PhotoSpecGeo) and in Node for tests (module.exports). */
(function (global) {
  "use strict";

  // BlazeFace-style face box spans roughly hairline->chin. The anatomical head
  // (chin -> crown of skull) is taller; 1.15x is the working estimate. All
  // compliance output is labelled an estimate in the UI for this reason.
  var CROWN_FACTOR = 1.15;
  var HEAD_W_FACTOR = 1.05; // skull width vs detected face-box width

  function headFromFace(face) {
    var chinY = face.y + face.h;
    var crownY = face.y - (CROWN_FACTOR - 1) * face.h;
    return {
      headH: chinY - crownY,
      headW: face.w * HEAD_W_FACTOR,
      crownY: crownY,
      chinY: chinY,
      cx: face.x + face.w / 2,
      eyeY: (typeof face.eyeY === "number") ? face.eyeY : face.y + 0.42 * face.h
    };
  }

  function mid(a, b) { return (a + b) / 2; }

  /* Compute an initial crop (image px) that puts the head at the middle of the
     spec's allowed head-height band and the eyes at the middle of the eye band
     (when the spec defines one). Shrinks to fit the image if needed. */
  function computeAutoCrop(imgW, imgH, face, spec) {
    var hd = headFromFace(face);
    var f = mid(spec.headMin, spec.headMax);
    var cropH = hd.headH / f;
    var cropW = cropH * (spec.wMm / spec.hMm);
    var scale = Math.min(1, imgW / cropW, imgH / cropH);
    cropW *= scale; cropH *= scale;
    var x, y;
    if (spec.eyeMin != null && spec.eyeMax != null) {
      var e = mid(spec.eyeMin, spec.eyeMax); // eye height as fraction from bottom
      y = hd.eyeY - cropH * (1 - e);
    } else {
      // No eye rule: place the crown at the fraction implied by the head band.
      var crownFromTop = (1 - f) / 2 + 0.02;
      y = hd.crownY - cropH * crownFromTop;
    }
    x = hd.cx - cropW / 2;
    x = Math.max(0, Math.min(x, imgW - cropW));
    y = Math.max(0, Math.min(y, imgH - cropH));
    return { x: Math.round(x), y: Math.round(y), w: Math.round(cropW), h: Math.round(cropH) };
  }

  function ruleStatus(value, min, max) {
    if (value >= min && value <= max) return "pass";
    var slack = 0.04;
    if (value >= min - slack && value <= max + slack) return "warn";
    return "fail";
  }

  /* Evaluate a crop against a spec. face may be null (manual mode). */
  function evaluate(face, crop, spec, imgW, imgH) {
    var out = { rules: [], overall: "unknown" };
    if (!crop || crop.w <= 0 || crop.h <= 0) { out.overall = "fail"; return out; }
    var aspectErr = Math.abs((crop.w / crop.h) - (spec.wMm / spec.hMm)) / (spec.wMm / spec.hMm);
    out.rules.push({ id: "aspect", label: "Frame proportions " + spec.short, value: aspectErr <= 0.02 ? "exact" : "off", status: aspectErr <= 0.02 ? "pass" : "fail" });
    out.rules.push({ id: "resolution", label: "Output resolution " + spec.outW + " × " + spec.outH + " px", value: spec.outW + "×" + spec.outH, status: "pass" });
    if (!face) {
      out.rules.push({ id: "head", label: "Head size", value: "no face detected — align with the guide", status: "warn" });
      out.overall = "warn";
      return out;
    }
    var hd = headFromFace(face);
    var headPct = hd.headH / crop.h;
    var hs = ruleStatus(headPct, spec.headMin, spec.headMax);
    out.rules.push({ id: "head", label: "Head height", value: Math.round(headPct * 100) + "% of frame (needs " + Math.round(spec.headMin * 100) + "–" + Math.round(spec.headMax * 100) + "%)", status: hs, raw: headPct });
    if (spec.eyeMin != null && spec.eyeMax != null) {
      var eyePct = (crop.y + crop.h - hd.eyeY) / crop.h;
      var es = ruleStatus(eyePct, spec.eyeMin, spec.eyeMax);
      out.rules.push({ id: "eye", label: "Eye level from bottom", value: Math.round(eyePct * 100) + "% (needs " + Math.round(spec.eyeMin * 100) + "–" + Math.round(spec.eyeMax * 100) + "%)", status: es, raw: eyePct });
    }
    if (spec.headWMin != null && spec.headWMax != null) {
      var wPct = hd.headW / crop.w;
      var ws = ruleStatus(wPct, spec.headWMin, spec.headWMax);
      out.rules.push({ id: "headw", label: "Head width", value: Math.round(wPct * 100) + "% of frame width (needs " + Math.round(spec.headWMin * 100) + "–" + Math.round(spec.headWMax * 100) + "%)", status: ws, raw: wPct });
    }
    var centered = Math.abs(hd.cx - (crop.x + crop.w / 2)) / crop.w <= 0.08;
    out.rules.push({ id: "center", label: "Face centred", value: centered ? "yes" : "off-centre", status: centered ? "pass" : "warn" });
    var statuses = out.rules.map(function (r) { return r.status; });
    out.overall = statuses.indexOf("fail") >= 0 ? "fail" : (statuses.indexOf("warn") >= 0 ? "warn" : "pass");
    return out;
  }

  /* JPEG quality ladder for a target file size (e.g. DV lottery 240 KB). */
  function qualityLadder() { return [0.95, 0.9, 0.85, 0.8, 0.72, 0.64, 0.56, 0.48, 0.4, 0.32]; }

  /* Grid layout for a print sheet. All units px at 300 DPI. */
  function sheetLayout(sheetW, sheetH, photoW, photoH, margin, gap) {
    var usableW = sheetW - 2 * margin, usableH = sheetH - 2 * margin;
    var cols = Math.max(0, Math.floor((usableW + gap) / (photoW + gap)));
    var rows = Math.max(0, Math.floor((usableH + gap) / (photoH + gap)));
    var totalW = cols * photoW + (cols - 1) * gap;
    var totalH = rows * photoH + (rows - 1) * gap;
    var startX = Math.round((sheetW - totalW) / 2), startY = Math.round((sheetH - totalH) / 2);
    var cells = [];
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      cells.push({ x: startX + c * (photoW + gap), y: startY + r * (photoH + gap), w: photoW, h: photoH });
    }
    return { cols: cols, rows: rows, count: cells.length, cells: cells };
  }

  var api = { CROWN_FACTOR: CROWN_FACTOR, headFromFace: headFromFace, computeAutoCrop: computeAutoCrop, evaluate: evaluate, qualityLadder: qualityLadder, sheetLayout: sheetLayout };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.PhotoSpecGeo = api;
})(typeof window !== "undefined" ? window : globalThis);
