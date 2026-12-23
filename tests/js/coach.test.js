const test = require("node:test");
const assert = require("node:assert");
const C = require("../../site/coach.js");

const SR = 48000;
function sing(freqAt, seconds) {
  const y = new Float32Array(Math.round(SR * seconds));
  let phase = 0;
  for (let i = 0; i < y.length; i++) {
    phase += (2 * Math.PI * freqAt(i / SR)) / SR;
    y[i] = 0.4 * Math.sin(phase) + 0.15 * Math.sin(2 * phase);
  }
  return y;
}
const SCALE = [261.63, 293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25];

test("steady A4 reads as A4 and in tune", async () => {
  const r = await C.analyze(sing(() => 440, 3), SR, "a");
  assert.equal(r.pitch.mean_note, "A4");
  assert.ok(r.pitch.stability_score > 0.95);
  assert.ok(r.pitch.off_pitch_cents < 5);
  assert.ok(C.score(r) > 90);
});

test("a clean scale is eight notes, not wobble", async () => {
  const r = await C.analyze(sing((t) => SCALE[Math.min(7, Math.floor(t / 0.6))], 4.8), SR, "s");
  assert.deepEqual(r.notes.map((n) => n.note), ["C4", "D4", "E4", "F4", "G4", "A4", "B4", "C5"]);
  assert.ok(r.pitch.stability_score > 0.9, String(r.pitch.stability_score));
});

test("normal vibrato stays one steady note", async () => {
  const r = await C.analyze(sing((t) => 440 * Math.pow(2, (0.6 * Math.sin(2 * Math.PI * 5.5 * t)) / 12), 3), SR, "v");
  assert.equal(r.notes.length, 1);
  assert.ok(r.pitch.stability_score > 0.85, String(r.pitch.stability_score));
});

test("a sliding note scores lower and gets a tip", async () => {
  const r = await C.analyze(sing((t) => 440 * Math.pow(2, (0.45 * Math.sin(2 * Math.PI * 0.8 * t)) / 12), 4), SR, "w");
  assert.ok(r.pitch.stability_score < 0.85, String(r.pitch.stability_score));
  assert.ok(C.tips(r)[0].includes("moved the most"));
});

test("a flat note is called flat", async () => {
  const r = await C.analyze(sing(() => 440 * Math.pow(2, -0.3 / 12), 2), SR, "f");
  assert.match(C.tips(r).join(" "), /30 cents flat|29 cents flat|31 cents flat/);
});

test("one flat note in a good line is flagged and costs points", async () => {
  const line = SCALE.map((hz, i) => (i === 4 ? hz * Math.pow(2, -0.35 / 12) : hz));
  const r = await C.analyze(sing((t) => line[Math.min(7, Math.floor(t / 0.8))], 6.4), SR, "l");
  assert.match(C.tips(r).join(" "), /G4 .*flat/);
  assert.ok(C.score(r) <= 95, String(C.score(r)));
});

test("silence has no score", async () => {
  const r = await C.analyze(new Float32Array(SR * 2), SR, "q");
  assert.equal(C.score(r), null);
  assert.equal(C.tips(r).length, 1);
});

test("range finder reads a slide from A2 to A4", async () => {
  const r = await C.analyze(sing((t) => 110 * Math.pow(2, Math.min(t, 6) / 3), 6), SR, "r");
  const found = C.range(r.midi);
  assert.ok(Math.abs(found.low - 45) <= 1 && Math.abs(found.high - 69) <= 1, JSON.stringify(found));
  assert.equal(found.voice, "baritone");
  assert.ok(found.root >= found.low && found.root + 12 <= found.high);
  assert.equal(C.range([null, 60, null]), null);
});

test("a strong second harmonic and room noise do not jump the octave", async () => {
  let seed = 1;
  const y = sing(() => 196, 3).map((v, i) => {
    seed = (seed * 16807) % 2147483647;
    return v + 0.35 * Math.sin((4 * Math.PI * 196 * i) / SR) + 0.03 * (seed / 2147483647 - 0.5);
  });
  const r = await C.analyze(y, SR, "h");
  assert.deepEqual(r.notes.map((n) => n.note), ["G3"]);
});

test("stars", () => {
  assert.deepEqual([40, 55, 75, 90].map(C.stars), [0, 1, 2, 3]);
});

test("sliding up into a note is called out", async () => {
  const r = await C.analyze(sing((t) => 440 * Math.pow(2, -Math.max(0, 1 - t / 0.25) * 2 / 12), 2), SR, "sc");
  assert.match(C.tips(r).join(" "), /slid up into A4/);
  assert.ok(C.topics(r).includes("slide"));
});

test("a note that sinks by the end is called out, a clean one is not", async () => {
  const sag = await C.analyze(sing((t) => 440 * Math.pow(2, (-0.45 * (t / 3)) / 12), 3), SR, "sg");
  assert.match(C.tips(sag).join(" "), /sagged/);
  const clean = await C.analyze(sing(() => 440, 3), SR, "c");
  assert.deepEqual(C.topics(clean), []);
});

test("lesson cues match what happened", () => {
  const notes = "# heading\n- Drop the jaw\n2. Do not slide up, hit it directly\nbreathe low";
  assert.deepEqual(C.cues(notes, ["slide", "breath"]), ["Do not slide up, hit it directly", "breathe low"]);
  assert.deepEqual(C.cues("", ["slide"]), []);
});
