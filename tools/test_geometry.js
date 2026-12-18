/* Node tests for PhotoSpec geometry against every spec in specs.json. */
const G = require("../app/geometry.js");
const specs = require("../app/specs.json").specs;
let fails = 0;
function ok(cond, msg) { console.log((cond ? "PASS" : "FAIL") + "  " + msg); if (!cond) fails++; }

// Synthetic portrait: 3000x4000 photo, face box 900x1150 at (1050, 700), eyes at y=1180.
const imgW = 3000, imgH = 4000;
const face = { x: 1050, y: 700, w: 900, h: 1150, eyeY: 1180 };

for (const spec of specs) {
  const crop = G.computeAutoCrop(imgW, imgH, face, spec);
  const ev = G.evaluate(face, crop, spec, imgW, imgH);
  const head = ev.rules.find(r => r.id === "head");
  const eye = ev.rules.find(r => r.id === "eye");
  ok(Math.abs(crop.w / crop.h - spec.wMm / spec.hMm) < 0.01, `${spec.id}: crop aspect matches spec (${crop.w}x${crop.h})`);
  ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.w <= imgW && crop.y + crop.h <= imgH, `${spec.id}: crop inside image`);
  ok(head && head.status === "pass", `${spec.id}: auto-crop head rule passes (${head && head.value})`);
  if (eye) ok(eye.status === "pass", `${spec.id}: auto-crop eye rule passes (${eye.value})`);
  if (spec.headWMin != null) {
    const hw = ev.rules.find(r => r.id === "headw");
    ok(hw && (hw.status === "pass" || hw.status === "warn"), `${spec.id}: head-width rule not failing (${hw && hw.value})`);
  }
  ok(ev.overall !== "fail", `${spec.id}: overall not fail (${ev.overall})`);
}

// DV file-size ladder sanity
ok(G.qualityLadder()[0] > 0.9 && G.qualityLadder().slice(-1)[0] < 0.4, "quality ladder spans high->low");

// Print sheets: US photo (600x600 @300dpi = 2x2in) on 4x6 sheet -> expect >= 2 copies; A4 -> many.
const us = specs[0];
const pw = Math.round(us.wMm / 25.4 * 300), ph = Math.round(us.hMm / 25.4 * 300);
const l46 = G.sheetLayout(1800, 1200, pw, ph, 36, 24);
ok(l46.count >= 2, `4x6 sheet fits ${l46.count} US photos (>=2)`);
const lA4 = G.sheetLayout(2480, 3508, pw, ph, 36, 24);
ok(lA4.count >= 8, `A4 sheet fits ${lA4.count} US photos (>=8)`);
const sch = specs.find(s => s.id === "schengen-visa");
const spw = Math.round(sch.wMm / 25.4 * 300), sph = Math.round(sch.hMm / 25.4 * 300);
const lS = G.sheetLayout(1800, 1200, spw, sph, 36, 24);
ok(lS.count >= 4, `4x6 sheet fits ${lS.count} Schengen photos (>=4)`);

// Manual mode: no face -> warn, not crash
const evNull = G.evaluate(null, { x: 0, y: 0, w: 1000, h: 1000 }, us, imgW, imgH);
ok(evNull.overall === "warn", "null face evaluates to warn");

console.log(fails === 0 ? "\nALL TESTS PASSED" : `\n${fails} FAILURES`);
process.exit(fails ? 1 : 0);
