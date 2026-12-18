/* PhotoSpec — client-side passport / visa / ID photo maker.
   Everything runs locally in the browser: face detection (MediaPipe
   BlazeFace), background replacement (MediaPipe selfie segmentation),
   cropping, compliance checks and exports. No photo ever leaves the device. */
(function () {
  "use strict";
  var G = window.PhotoSpecGeo;
  var SPECS = window.PHOTOSPEC_SPECS || [];
  var CONFIG = window.PHOTOSPEC_CONFIG || { checkoutUrl: "", price: "$4.95" };
  var spec = null;
  for (var i = 0; i < SPECS.length; i++) if (SPECS[i].id === window.PAGE_SPEC) spec = SPECS[i];
  if (!spec) spec = SPECS[0];

  var state = {
    img: null,          // HTMLCanvasElement holding the (EXIF-corrected) source
    whiteImg: null,     // same size canvas with background replaced by white
    bgMode: "original",
    face: null,         // {x,y,w,h,eyeY} in source px
    crop: null,         // {x,y,w,h} in source px
    unlocked: false
  };
  try {
    state.unlocked = localStorage.getItem("photospec_paid") === "1" ||
      /[?&](paid|demo)=1/.test(location.search);
    if (/[?&]paid=1/.test(location.search)) localStorage.setItem("photospec_paid", "1");
  } catch (e) { /* private mode */ }

  var $ = function (id) { return document.getElementById(id); };
  var editor = $("editor"), ectx = editor.getContext("2d");
  var fileInput = $("file"), dropZone = $("drop");

  // ---------- spec switcher ----------
  var sel = $("spec-select");
  if (sel) {
    SPECS.forEach(function (s) {
      var o = document.createElement("option");
      o.value = s.slug; o.textContent = s.name + " — " + s.short;
      if (s.id === spec.id) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener("change", function () {
      location.href = "/" + sel.value + "/";
    });
  }

  // ---------- image loading ----------
  function loadFile(file) {
    if (!file || !/^image\//.test(file.type)) { note("Please choose an image file."); return; }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var c = document.createElement("canvas");
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext("2d").drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      state.img = c; state.whiteImg = null; state.bgMode = "original"; state.face = null;
      document.body.classList.add("has-photo");
      note("Photo loaded (" + c.width + " × " + c.height + " px). Detecting face…");
      detectFace(c).then(function () { render(); });
    };
    img.onerror = function () { note("That file could not be read as an image."); };
    img.src = url;
  }
  fileInput.addEventListener("change", function () { loadFile(fileInput.files[0]); });
  dropZone.addEventListener("click", function (e) {
    if (e.target === fileInput) return; // the picker click bubbles up; don't reopen it
    fileInput.click();
  });
  dropZone.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
  });
  ["dragover", "dragleave", "drop"].forEach(function (ev) {
    dropZone.addEventListener(ev, function (e) {
      e.preventDefault();
      dropZone.classList.toggle("drag", ev === "dragover");
      if (ev === "drop" && e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0]);
    });
  });

  // ---------- MediaPipe (vendored, self-hosted) ----------
  var vision = null, faceDetector = null, segmenter = null;
  function loadVision() {
    if (vision) return Promise.resolve(vision);
    return import("/vendor/vision_bundle.mjs").then(function (m) {
      return m.FilesetResolver.forVisionTasks("/vendor").then(function (fileset) {
        vision = { m: m, fileset: fileset }; return vision;
      });
    });
  }
  // Create a vision task (createFromOptions takes the fileset as its first
  // argument). Try the GPU delegate first and fall back to CPU: the GPU/WebGL
  // path fails outright in some browsers (WKWebView, headless), where task
  // creation must not give up. If both delegates fail, the caller's catch
  // still reports the feature as unavailable.
  function createVisionTask(createFromOptions, fileset, baseOptions, extraOptions) {
    function withDelegate(delegate) {
      var options = { baseOptions: Object.assign({}, baseOptions, { delegate: delegate }) };
      Object.assign(options, extraOptions);
      return createFromOptions(fileset, options);
    }
    return withDelegate("GPU").catch(function () { return withDelegate("CPU"); });
  }
  function detectFace(canvas) {
    return loadVision().then(function (v) {
      if (!faceDetector) {
        return createVisionTask(v.m.FaceDetector.createFromOptions, v.fileset,
          { modelAssetPath: "/vendor/blaze_face_short_range.tflite" },
          { runningMode: "IMAGE", minDetectionConfidence: 0.5 }
        ).then(function (d) { faceDetector = d; return runDetect(canvas); });
      }
      return runDetect(canvas);
    }).catch(function () {
      note("Automatic face detection is unavailable in this browser — position the frame manually with drag and zoom.");
      state.face = null;
      state.crop = defaultCrop();
      return null;
    });
  }
  function runDetect(canvas) {
    var res = faceDetector.detect(canvas);
    if (res && res.detections && res.detections.length) {
      var d = res.detections[0], bb = d.boundingBox;
      var eyeY = null;
      if (d.keypoints && d.keypoints.length >= 2) {
        eyeY = (d.keypoints[0].y + d.keypoints[1].y) / 2 * canvas.height;
      }
      state.face = { x: bb.originX, y: bb.originY, w: bb.width, h: bb.height, eyeY: eyeY };
      state.crop = G.computeAutoCrop(canvas.width, canvas.height, state.face, spec);
      note("Face detected and framed to the " + spec.name + " rule. Drag to adjust, scroll or use the slider to zoom.");
    } else {
      state.face = null;
      state.crop = defaultCrop();
      note("No face detected — position the frame manually with drag and zoom, and align the head with the guide.");
    }
  }
  function defaultCrop() {
    var w = state.img.width, h = state.img.height;
    var aspect = spec.wMm / spec.hMm;
    var ch = h * 0.8, cw = ch * aspect;
    if (cw > w * 0.9) { cw = w * 0.9; ch = cw / aspect; }
    return { x: Math.round((w - cw) / 2), y: Math.round(h * 0.08), w: Math.round(cw), h: Math.round(ch) };
  }

  // ---------- background replacement ----------
  $("bg-btn").addEventListener("click", function () {
    if (!state.img) { note("Load a photo first."); return; }
    if (state.bgMode === "white") { state.bgMode = "original"; $("bg-btn").textContent = "Make background white (beta)"; render(); return; }
    if (state.whiteImg) { state.bgMode = "white"; $("bg-btn").textContent = "Use original background"; render(); return; }
    note("Replacing background… this runs on your device and can take a few seconds.");
    loadVision().then(function (v) {
      if (!segmenter) {
        return createVisionTask(v.m.ImageSegmenter.createFromOptions, v.fileset,
          { modelAssetPath: "/vendor/selfie_segmenter.tflite" },
          { runningMode: "IMAGE", outputCategoryMask: true, outputConfidenceMasks: false }
        ).then(function (s) { segmenter = s; return makeWhiteBg(v); });
      }
      return makeWhiteBg(v);
    }).catch(function () { note("Background replacement is unavailable in this browser — your original background will be used."); });
  });
  function makeWhiteBg() {
    var src = state.img;
    var res = segmenter.segment(src);
    var mask = res.categoryMask.getAsUint8Array();
    var mw = res.categoryMask.width, mh = res.categoryMask.height;
    var out = document.createElement("canvas"); out.width = src.width; out.height = src.height;
    var octx = out.getContext("2d");
    octx.fillStyle = "#ffffff"; octx.fillRect(0, 0, out.width, out.height);
    // person layer: draw source through mask
    var maskCanvas = document.createElement("canvas"); maskCanvas.width = mw; maskCanvas.height = mh;
    var mctx = maskCanvas.getContext("2d");
    var imgData = mctx.createImageData(mw, mh);
    for (var i = 0; i < mask.length; i++) {
      // selfie_segmenter category 0 = background, >0 = person
      var a = mask[i] > 0 ? 255 : 0;
      imgData.data[i * 4 + 0] = 255; imgData.data[i * 4 + 1] = 255;
      imgData.data[i * 4 + 2] = 255; imgData.data[i * 4 + 3] = a;
    }
    mctx.putImageData(imgData, 0, 0);
    var person = document.createElement("canvas"); person.width = src.width; person.height = src.height;
    var pctx = person.getContext("2d");
    pctx.drawImage(src, 0, 0);
    pctx.globalCompositeOperation = "destination-in";
    pctx.imageSmoothingEnabled = true;
    pctx.drawImage(maskCanvas, 0, 0, src.width, src.height);
    octx.drawImage(person, 0, 0);
    res.categoryMask.close();
    state.whiteImg = out; state.bgMode = "white";
    $("bg-btn").textContent = "Use original background";
    note("Background replaced with white. Check the edges around hair — if it looks rough, the original background may serve you better.");
    render();
  }

  // ---------- editor rendering ----------
  function activeSource() { return state.bgMode === "white" && state.whiteImg ? state.whiteImg : state.img; }
  function render() {
    if (!state.img || !state.crop) { drawChecks(); return; }
    var maxW = editor.parentElement.clientWidth || 520;
    var scale = Math.min(1, maxW / state.crop.w, 560 / state.crop.h);
    editor.width = Math.round(state.crop.w * scale);
    editor.height = Math.round(state.crop.h * scale);
    var src = activeSource();
    ectx.drawImage(src, state.crop.x, state.crop.y, state.crop.w, state.crop.h, 0, 0, editor.width, editor.height);
    drawGuides(scale);
    drawChecks();
  }
  function drawGuides(scale) {
    var w = editor.width, h = editor.height;
    ectx.save();
    ectx.strokeStyle = "rgba(255,255,255,0.85)"; ectx.lineWidth = 1;
    ectx.setLineDash([5, 4]);
    ectx.beginPath(); ectx.moveTo(w / 2, 0); ectx.lineTo(w / 2, h); ectx.stroke();
    if (spec.eyeMin != null && spec.eyeMax != null) {
      var yTop = h * (1 - spec.eyeMax), yBot = h * (1 - spec.eyeMin);
      ectx.fillStyle = "rgba(64,160,255,0.16)";
      ectx.fillRect(0, yTop, w, yBot - yTop);
      ectx.fillStyle = "rgba(255,255,255,0.9)";
      ectx.font = "11px system-ui"; ectx.fillText("eye level", 6, yTop - 4);
    }
    // head band: crown/chin guide lines for the middle of the allowed range
    var fMid = (spec.headMin + spec.headMax) / 2;
    var headPx = h * fMid;
    var crownY = (spec.eyeMin != null)
      ? h * (1 - (spec.eyeMin + spec.eyeMax) / 2) - headPx * 0.62
      : h * 0.10;
    ectx.strokeStyle = "rgba(255,196,0,0.9)";
    ectx.beginPath(); ectx.moveTo(w * 0.18, crownY); ectx.lineTo(w * 0.82, crownY); ectx.stroke();
    ectx.beginPath(); ectx.moveTo(w * 0.18, crownY + headPx); ectx.lineTo(w * 0.82, crownY + headPx); ectx.stroke();
    ectx.fillStyle = "rgba(255,196,0,0.95)";
    ectx.font = "11px system-ui";
    ectx.fillText("top of head", w * 0.18, Math.max(10, crownY - 4));
    ectx.fillText("chin", w * 0.18, Math.min(h - 4, crownY + headPx + 12));
    ectx.restore();
  }

  // drag + zoom
  var drag = null;
  editor.addEventListener("pointerdown", function (e) {
    if (!state.crop) return;
    drag = { x: e.clientX, y: e.clientY };
    editor.setPointerCapture(e.pointerId);
  });
  editor.addEventListener("pointermove", function (e) {
    if (!drag || !state.crop) return;
    var scale = state.crop.w / editor.width;
    var dx = (e.clientX - drag.x) * scale, dy = (e.clientY - drag.y) * scale;
    drag = { x: e.clientX, y: e.clientY };
    state.crop.x = clamp(state.crop.x - dx, 0, state.img.width - state.crop.w);
    state.crop.y = clamp(state.crop.y - dy, 0, state.img.height - state.crop.h);
    render();
  });
  editor.addEventListener("pointerup", function () { drag = null; });
  $("zoom").addEventListener("input", function () {
    if (!state.img || !state.crop) return;
    var z = parseFloat($("zoom").value); // 0.2 .. 1 = crop height as share of image height baseline
    var aspect = spec.wMm / spec.hMm;
    var ch = state.img.height * z, cw = ch * aspect;
    if (cw > state.img.width) { cw = state.img.width; ch = cw / aspect; }
    var cx = state.crop.x + state.crop.w / 2, cy = state.crop.y + state.crop.h / 2;
    state.crop = {
      w: Math.round(cw), h: Math.round(ch),
      x: Math.round(clamp(cx - cw / 2, 0, state.img.width - cw)),
      y: Math.round(clamp(cy - ch / 2, 0, state.img.height - ch))
    };
    render();
  });
  function clamp(v, a, b) { return Math.max(a, Math.min(v, b)); }

  // ---------- compliance ----------
  function bgStats() {
    if (!state.img || !state.crop) return null;
    var c = state.crop, src = state.img, ctx = src.getContext("2d");
    var pts = [[c.x + 4, c.y + 4], [c.x + c.w - 14, c.y + 4], [c.x + 4, c.y + c.h - 14], [c.x + c.w - 14, c.y + c.h - 14]];
    var means = [];
    for (var i = 0; i < pts.length; i++) {
      try {
        var d = ctx.getImageData(pts[i][0], pts[i][1], 10, 10).data, sum = 0, n = 0;
        for (var j = 0; j < d.length; j += 4) { sum += 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]; n++; }
        means.push(sum / n);
      } catch (e) { return null; }
    }
    var avg = means.reduce(function (a, b) { return a + b; }, 0) / means.length;
    var spread = Math.max.apply(null, means) - Math.min.apply(null, means);
    return { avg: avg, spread: spread };
  }
  function drawChecks() {
    var box = $("checks");
    if (!state.img || !state.crop) { box.innerHTML = ""; return; }
    var ev = G.evaluate(state.face, state.crop, spec, state.img.width, state.img.height);
    var rules = ev.rules.slice();
    var bg = bgStats();
    if (bg) {
      var ok = bg.avg > 195 && bg.spread < 38;
      rules.push({ id: "bg", label: "Background light & even (corner check)", value: ok ? "looks plain and light" : "corners look dark or uneven — move to a plain light wall or use the white-background button", status: ok ? "pass" : "warn" });
    }
    var html = "";
    rules.forEach(function (r) {
      var icon = r.status === "pass" ? "✓" : (r.status === "warn" ? "!" : "✗");
      html += '<li class="rule ' + r.status + '"><span class="ic">' + icon + '</span><span><strong>' + r.label + ":</strong> " + r.value + "</span></li>";
    });
    box.innerHTML = html;
    var v = $("verdict");
    if (ev.overall === "pass") { v.textContent = "All measurable rules pass. You can export."; v.className = "verdict pass"; }
    else if (ev.overall === "warn") { v.textContent = "Close — review the flagged items before paying. Checks are estimates from face detection; your eyes are the final judge."; v.className = "verdict warn"; }
    else { v.textContent = "Some rules fail — adjust the frame (drag / zoom) until the checks pass."; v.className = "verdict fail"; }
  }

  // ---------- exports ----------
  function outputCanvas() {
    var out = document.createElement("canvas");
    out.width = spec.outW; out.height = spec.outH;
    var src = activeSource();
    out.getContext("2d").drawImage(src, state.crop.x, state.crop.y, state.crop.w, state.crop.h, 0, 0, out.width, out.height);
    return out;
  }
  function save(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function toBlobQ(canvas, q) {
    return new Promise(function (res) { canvas.toBlob(res, "image/jpeg", q); });
  }
  $("free-btn").addEventListener("click", function () {
    if (!state.img) { note("Load a photo first."); return; }
    var out = outputCanvas();
    var prev = document.createElement("canvas");
    prev.width = Math.round(out.width / 2); prev.height = Math.round(out.height / 2);
    var pctx = prev.getContext("2d");
    pctx.drawImage(out, 0, 0, prev.width, prev.height);
    pctx.save();
    pctx.translate(prev.width / 2, prev.height / 2); pctx.rotate(-0.5);
    pctx.font = "bold " + Math.round(prev.width / 7) + "px system-ui";
    pctx.fillStyle = "rgba(255,255,255,0.55)"; pctx.textAlign = "center";
    pctx.fillText("PREVIEW", 0, 0); pctx.restore();
    toBlobQ(prev, 0.85).then(function (b) { save(b, "photospec-preview.jpg"); });
  });
  function requireUnlock() {
    if (state.unlocked) return true;
    $("paywall").scrollIntoView({ behavior: "smooth" });
    note("The full-resolution export unlocks after checkout — the free preview above shows exactly what you will get.");
    return false;
  }
  $("digital-btn").addEventListener("click", function () {
    if (!state.img || !requireUnlock()) return;
    var out = outputCanvas();
    if (spec.maxFileKB) {
      var ladder = G.qualityLadder(), limit = spec.maxFileKB * 1024;
      (function step(i) {
        toBlobQ(out, ladder[i]).then(function (b) {
          if (b.size <= limit || i === ladder.length - 1) { save(b, "photospec-" + spec.id + ".jpg"); note("Exported at " + Math.round(b.size / 1024) + " KB (limit " + spec.maxFileKB + " KB)."); }
          else step(i + 1);
        });
      })(0);
    } else {
      toBlobQ(out, 0.92).then(function (b) { save(b, "photospec-" + spec.id + ".jpg"); });
    }
  });
  function sheet(kind) {
    if (!state.img || !requireUnlock()) return;
    var dpi = 300, sheetW, sheetH, name;
    if (kind === "4x6") { sheetW = 6 * dpi; sheetH = 4 * dpi; name = "photospec-print-4x6.jpg"; }
    else { sheetW = Math.round(210 / 25.4 * dpi); sheetH = Math.round(297 / 25.4 * dpi); name = "photospec-print-a4.jpg"; }
    var pw = Math.round(spec.wMm / 25.4 * dpi), ph = Math.round(spec.hMm / 25.4 * dpi);
    // 4x6 sheet: photos are usually placed rotated if that fits more copies
    var layout = G.sheetLayout(sheetW, sheetH, pw, ph, 36, 24);
    var layoutR = G.sheetLayout(sheetW, sheetH, ph, pw, 36, 24);
    var rotated = layoutR.count > layout.count;
    if (rotated) layout = layoutR;
    var c = document.createElement("canvas"); c.width = sheetW; c.height = sheetH;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, sheetW, sheetH);
    var src = activeSource();
    layout.cells.forEach(function (cell) {
      ctx.save();
      if (rotated) {
        ctx.translate(cell.x + cell.w / 2, cell.y + cell.h / 2); ctx.rotate(Math.PI / 2);
        ctx.drawImage(src, state.crop.x, state.crop.y, state.crop.w, state.crop.h, -cell.h / 2, -cell.w / 2, cell.h, cell.w);
      } else {
        ctx.drawImage(src, state.crop.x, state.crop.y, state.crop.w, state.crop.h, cell.x, cell.y, cell.w, cell.h);
      }
      ctx.restore();
      ctx.strokeStyle = "#bbbbbb"; ctx.setLineDash([6, 5]); ctx.lineWidth = 1;
      ctx.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.w - 1, cell.h - 1);
    });
    toBlobQ(c, 0.92).then(function (b) { save(b, name); note("Print sheet exported with " + layout.count + " copies — print at 100% scale (no 'fit to page') on photo paper."); });
  }
  $("sheet4-btn").addEventListener("click", function () { sheet("4x6"); });
  $("sheetA4-btn").addEventListener("click", function () { sheet("a4"); });

  // ---------- paywall ----------
  var buy = $("buy-btn");
  if (CONFIG.checkoutUrl) { buy.href = CONFIG.checkoutUrl; }
  else { buy.classList.add("disabled"); buy.textContent = "Checkout opening shortly"; }

  function note(msg) { $("note").textContent = msg; }
  window.addEventListener("resize", function () { if (state.img) render(); });
})();
