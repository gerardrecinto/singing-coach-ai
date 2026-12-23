(() => {
  "use strict";
  const C = window.Coach, $ = (id) => document.getElementById(id);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const KEY = "sc_history", STARS = "sc_stars", RANGE = "sc_range", NOTES = "sc_notes", MAX_SECONDS = 60;
  const DRILLS = { hold: [0], step: [0, 2, 0, 2, 0], down: [7, 5, 4, 2, 0], third: [0, 4, 0, 4, 0], five: [0, 2, 4, 5, 7, 5, 4, 2, 0], arp: [0, 4, 7, 12, 7, 4, 0], scale: [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0], leap: [0, 7, 0, 12, 0], free: [], range: [] };
  const LEVELS = [["hold", "Hold"], ["step", "Steps"], ["third", "Thirds"], ["down", "Walk down"], ["five", "Five notes"], ["arp", "Arpeggio"], ["scale", "Full scale"], ["leap", "Big leaps"]];
  const HINTS = { hold: 'Hold one steady "ah" for the whole bar.', five: 'Sing each block on "mee".', arp: 'Jump cleanly between blocks on "no".', free: "Sing anything, unaccompanied. 60 seconds max.", step: 'Step up and back on "noo".', third: 'Skip a note cleanly on "nay".', down: 'Come down on "nah" and keep the last note up to pitch.', scale: 'One octave up and down on "mah".', leap: 'Land each jump without sliding, on "hey".', range: 'Slide on "oo" from your lowest note to your highest, twice. 30 seconds max.' };
  let drill = "hold", ctx = null, live = null, last = null, busy = false, player = null;

  const beat = () => (drill === "hold" ? 6 : 0.8);
  const targets = () => DRILLS[drill].map((s, i) => ({ midi: +$("root").value + s, from: i * beat(), to: (i + 1) * beat() }));
  const msg = (t) => ($("msg").textContent = t);
  const audio = () => { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); return ctx; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };

  function fit(canvas) {
    const d = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
    const g = canvas.getContext("2d");
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    return { g, w, h };
  }

  // pitch lane: target blocks plus the sung trace. trace is [seconds, midi|null]
  function drawLane(trace, t, canvas = $("lane"), head = !!live) {
    const { g, w, h } = fit(canvas);
    const goals = targets(), root = +$("root").value;
    const sung = trace.map((p) => p[1]).filter((m) => m !== null);
    let lo = root - 5, hi = root + 14;
    if (!goals.length && sung.length) { const mid = sung[sung.length - 1]; lo = mid - 9; hi = mid + 9; }
    const span = Math.max(goals.length ? goals[goals.length - 1].to : live ? 8 : t, 4);
    const start = !goals.length && live ? Math.max(0, t - span * 0.8) : 0;
    const X = (s) => ((s - start) / span) * w, Y = (m) => h - ((m - lo) / (hi - lo)) * h;
    g.font = "11px system-ui";
    for (let m = Math.ceil(lo); m <= hi; m++) {
      const white = !C.noteName(m).includes("#");
      g.fillStyle = white ? "rgba(255,255,255,.1)" : "rgba(255,255,255,.04)";
      g.fillRect(0, Y(m), w, 1);
      if (white) { g.fillStyle = "rgba(255,255,255,.4)"; g.fillText(C.noteName(m), 6, Y(m) - 2); }
    }
    for (const n of goals) {
      g.fillStyle = t >= n.from && t < n.to ? "rgba(139,92,246,.6)" : "rgba(139,92,246,.28)";
      g.beginPath();
      const x = X(n.from) + 2, y = Y(n.midi + 0.5), bw = X(n.to) - X(n.from) - 4, bh = Y(n.midi - 0.5) - y;
      g.roundRect ? g.roundRect(x, y, bw, bh, 6) : g.rect(x, y, bw, bh);
      g.fill();
    }
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#f472b6"); grad.addColorStop(1, "#22d3ee");
    g.strokeStyle = grad; g.lineWidth = 3.5; g.lineJoin = g.lineCap = "round"; g.shadowColor = "#22d3ee"; g.shadowBlur = 10;
    g.beginPath();
    let pen = false;
    for (const [s, m] of trace) {
      if (m === null) { pen = false; continue; }
      pen ? g.lineTo(X(s), Y(m)) : g.moveTo(X(s), Y(m));
      pen = true;
    }
    g.stroke(); g.shadowBlur = 0;
    if (head) { g.fillStyle = "#fff"; g.fillRect(X(t), 0, 1.5, h); }
  }

  function readout(midi) {
    $("noteNow").textContent = midi === null ? "--" : C.noteName(midi);
    const cents = midi === null ? 0 : Math.round((midi - Math.round(midi)) * 100);
    $("centsNow").textContent = midi === null ? "listening" : Math.abs(cents) <= 10 ? "in tune" : Math.abs(cents) + " cents " + (cents > 0 ? "sharp" : "flat");
    $("needle").style.left = 50 + cents + "%";
  }

  function playGuide() {
    if (!DRILLS[drill].length) return msg("This one has no guide. Just sing.");
    const a = audio(), t0 = a.currentTime + 0.05;
    for (const n of targets()) {
      const o = a.createOscillator(), v = a.createGain(), from = t0 + n.from, to = t0 + Math.min(n.to, n.from + 2);
      o.type = "triangle"; o.frequency.value = C.midiToHz(n.midi);
      v.gain.setValueAtTime(0, from); v.gain.linearRampToValueAtTime(0.2, from + 0.03); v.gain.setValueAtTime(0.2, to - 0.08); v.gain.linearRampToValueAtTime(0, to);
      o.connect(v).connect(a.destination); o.start(from); o.stop(to);
    }
    msg(HINTS[drill]);
  }

  async function record() {
    if (live) return live.rec.state === "recording" && live.rec.stop();
    if (busy) return;
    if (!navigator.mediaDevices || !window.MediaRecorder) return msg("This browser cannot record. Try Safari or Chrome, or upload a voice memo.");
    busy = true;
    let stream;
    try {
      audio();
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      busy = false;
      return msg("No microphone access (" + e.name + "). Allow it in the address bar, or upload a voice memo instead.");
    }
    stop();
    $("results").hidden = true;
    for (let i = 3; i > 0; i--) { $("count").textContent = i; await sleep(700); }
    $("count").textContent = "";
    const source = ctx.createMediaStreamSource(stream), analyser = ctx.createAnalyser();
    analyser.fftSize = 4096; source.connect(analyser);
    const rec = new MediaRecorder(stream), parts = [], trace = [], buf = new Float32Array(analyser.fftSize), t0 = performance.now();
    const goals = targets(), limit = goals.length ? goals[goals.length - 1].to + 0.5 : drill === "range" ? 30 : MAX_SECONDS;
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop()); source.disconnect();
      live = null; busy = false;
      $("rec").classList.remove("on"); $("rec").setAttribute("aria-label", "Start recording");
      await handle(new Blob(parts, { type: rec.mimeType }), "my take", true, drill);
    };
    live = { rec };
    rec.start();
    $("rec").classList.add("on"); $("rec").setAttribute("aria-label", "Stop recording");
    msg(HINTS[drill] + " Tap again to stop.");
    remind();
    let shown = 0;
    (function frame() {
      if (!live || rec.state !== "recording") return;
      const t = (performance.now() - t0) / 1000;
      analyser.getFloatTimeDomainData(buf);
      const { y, sr } = C.resample(buf, ctx.sampleRate);
      const hz = C.yin(y, y.length - 1024, 1024, sr), midi = hz ? C.hzToMidi(hz) : null;
      trace.push([t, midi]);
      drawLane(trace, t);
      if (t - shown > 0.1) { readout(midi); shown = t; }
      if (t >= limit) return rec.stop();
      requestAnimationFrame(frame);
    })();
  }

  async function handle(blob, name, save, kind) {
    if (busy) return;
    busy = true;
    try {
      const decoded = await audio().decodeAudioData(await blob.arrayBuffer());
      if (decoded.duration > 180) throw new Error("Keep it under 3 minutes.");
      await run(decoded.getChannelData(0), decoded.sampleRate, name, save, kind);
      if (last) last.buffer = decoded;
    } catch (e) {
      msg(e.message === "Keep it under 3 minutes." ? e.message : "I could not read that file. Try a wav, mp3 or m4a.");
    }
    busy = false;
  }

  // share of sung frames within half a semitone of the block, any octave, with a little slack for late entries
  function onTarget(report, goals) {
    let hit = 0, sung = 0;
    report.midi.forEach((m, i) => {
      if (m === null) return;
      const t = (i * C.HOP) / C.RATE;
      sung++;
      if (goals.some((n) => t >= n.from && t < n.to + 0.3 && Math.abs(((((m - n.midi) % 12) + 18) % 12) - 6) < 0.5)) hit++;
    });
    return sung ? Math.round((hit / sung) * 100) : 0;
  }

  async function run(samples, rate, name, save, kind) {
    msg("Listening back...");
    const r = await C.analyze(samples, rate, name, (p) => msg("Listening back... " + Math.round(p * 100) + "%"));
    if (kind === "range") return showRange(C.range(r.midi));
    stop();
    const score = C.score(r);
    last = { r, score, demo: !save };
    drill = kind;
    pick(kind);
    const trace = r.midi.map((m, i) => [(i * C.HOP) / C.RATE, m]);
    drawLane(trace, r.duration_seconds);
    last.trace = trace;
    if (score === null) return msg(C.tips(r)[0]);
    const best = Math.max(-1, ...history().map((h) => h.score));
    show(r, score, kind);
    drawLane(trace, 0, $("replay"), false);
    if (save) store(score);
    if (save && DRILLS[kind].length) award(kind, onTarget(r, targets()), score);
    msg(!save ? "This is a synthesized demo take, not a person. Tap record to try your own." : best >= 0 && score > best ? "New personal best!" : "Saved to your progress.");
    if (save && best >= 0 && score > best) burst();
    $("results").scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  }

  function show(r, score, kind) {
    $("results").hidden = false;
    $("promptOut").hidden = true;
    const p = r.pitch;
    $("verdict").textContent = score >= 90 && !r.notes.some((n) => Math.abs(n.offCents) > 20 || n.wobbleCents > 18) ? "That was clean." : score >= 65 ? "Close. A few notes to tighten." : score >= 40 ? "Good start. Work the tip below." : "Slow down and take one note at a time.";
    const rows = [["Steadiness", Math.round(p.stability_score * 100) + " / 100"], ["Off pitch by", Math.round(p.off_pitch_cents) + " cents"], ["Volume evenness", Math.round(r.dynamics.consistency_score * 100) + " / 100"]];
    if (DRILLS[kind].length) rows.unshift(["On the target notes", onTarget(r, targets()) + "%"]);
    $("metrics").replaceChildren(...rows.map(([k, v]) => { const d = el("div", ""); d.append(el("span", k), el("b", v)); return d; }));
    $("tips").replaceChildren(...C.tips(r).map((t) => el("li", t)), ...C.cues(myNotes(), C.topics(r)).map((t) => el("li", "From your lesson notes: " + t, "mine")));
    $("notes").replaceChildren(...r.notes.slice(0, 60).map((n, i) => {
      const off = Math.round(n.offCents), s = el("span", (off > 0 ? "+" : "") + off + "c", Math.abs(off) <= 20 && n.wobbleCents <= 18 ? "good" : "fix");
      s.prepend(el("b", n.note)); s.style.animationDelay = i * 0.04 + "s";
      s.tabIndex = 0; s.setAttribute("role", "button"); s.title = "Hear this note";
      const hear = () => play(n.start, n.seconds);
      s.addEventListener("click", hear);
      s.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), hear()));
      return s;
    }));
    const arc = $("arc");
    arc.style.strokeDashoffset = 326.7;
    requestAnimationFrame(() => requestAnimationFrame(() => (arc.style.strokeDashoffset = 326.7 * (1 - score / 100))));
    const t0 = performance.now();
    (function tick(now) {
      const k = calm ? 1 : Math.max(0, Math.min(1, ((now || t0) - t0) / 1200));
      $("score").textContent = Math.round(score * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  }

  function burst() {
    if (window.confetti) window.confetti({ particleCount: 140, spread: 80, origin: { y: 0.6 }, colors: ["#f472b6", "#8b5cf6", "#22d3ee", "#fbbf24"], disableForReducedMotion: true });
  }

  // ---- replay: hear the take while the line follows it ----
  function stop() {
    if (!player) return;
    const p = player;
    player = null;
    try { p.stop(); } catch (e) {}
    $("play").textContent = "Play my take";
  }
  function play(from = 0, seconds) {
    stop();
    if (!last || !last.buffer) return;
    const a = audio(), src = a.createBufferSource(), t0 = a.currentTime;
    const length = seconds || last.buffer.duration - from;
    src.buffer = last.buffer; src.connect(a.destination); src.start(0, from, length);
    player = src;
    $("play").textContent = "Stop";
    (function frame() {
      if (player !== src) return;
      const t = from + (a.currentTime - t0);
      drawLane(last.trace, Math.min(t, from + length), $("replay"), true);
      if (t >= from + length) return stop();
      requestAnimationFrame(frame);
    })();
  }

  // ---- drills, stars and range ----
  const saved = (key) => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } };
  const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} };
  function levels() {
    const have = saved(STARS), next = LEVELS.find(([id]) => !have[id]);
    $("levels").replaceChildren(...LEVELS.map(([id, name], i) => {
      const b = el("button", ""), n = Math.min(3, have[id] | 0);
      b.type = "button"; b.dataset.drill = id;
      b.setAttribute("aria-pressed", id === drill);
      b.setAttribute("aria-label", name + ", " + n + " of 3 stars");
      if (next && next[0] === id) b.classList.add("next");
      b.append(el("small", "Level " + (i + 1)), el("b", name), el("span", "\u2605".repeat(n) + "\u2606".repeat(3 - n)));
      return b;
    }));
  }
  function pick(kind) {
    drill = kind;
    document.querySelectorAll("[data-drill]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.drill === kind));
  }
  // stars need both: on the target notes and sung well
  function award(kind, hit, score) {
    const have = saved(STARS), n = C.stars(Math.min(hit, score));
    if (n > (have[kind] | 0)) { have[kind] = n; keep(STARS, have); levels(); burst(); }
  }
  function setRoot(midi) {
    let o = $("root").querySelector("[data-mine]");
    if (!o) { o = el("option", ""); o.dataset.mine = "1"; $("root").prepend(o); }
    o.value = midi; o.textContent = "My range (" + C.noteName(midi) + ")";
    $("root").value = midi;
  }
  function showRange(found) {
    if (!found) return msg("I need at least two seconds of clear singing to find your range. Try again, closer to the mic.");
    keep(RANGE, found);
    setRoot(found.root);
    rangeLine(found);
    msg("Range saved. Drills now start on " + C.noteName(found.root) + ".");
    burst();
  }
  function rangeLine(r) {
    $("myRange").hidden = false;
    $("myRange").textContent = "Your range today: " + C.noteName(r.low) + " to " + C.noteName(r.high) + " (" + r.semitones + " semitones), closest to " + r.voice + ". A rough guide, not a voice classification.";
  }

  // ---- history, this browser only ----
  function history() {
    try { const h = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(h) ? h.filter((x) => Number.isFinite(x.score)) : []; } catch (e) { return []; }
  }
  const day = (d) => new Date(d).toDateString();
  function store(score) {
    try { localStorage.setItem(KEY, JSON.stringify([...history(), { at: Date.now(), score }].slice(-200))); } catch (e) {}
    progress();
  }
  function progress() {
    const h = history(), days = new Set(h.map((x) => day(x.at))), d = new Date();
    let streak = 0;
    if (!days.has(day(d))) d.setDate(d.getDate() - 1); // yesterday still counts until midnight
    while (days.has(day(d))) { streak++; d.setDate(d.getDate() - 1); }
    $("streak").textContent = streak;
    $("takes").textContent = h.length;
    $("best").textContent = h.length ? Math.max(...h.map((x) => x.score)) : "--";
    const recent = h.slice(-20), { g, w, h: ht } = fit($("trend"));
    $("trendNote").hidden = recent.length > 1;
    if (recent.length < 2) return;
    const X = (i) => 8 + (i / (recent.length - 1)) * (w - 16), Y = (s) => ht - 8 - (s / 100) * (ht - 16);
    g.strokeStyle = "#8b5cf6"; g.lineWidth = 3; g.beginPath();
    recent.forEach((x, i) => (i ? g.lineTo(X(i), Y(x.score)) : g.moveTo(X(i), Y(x.score))));
    g.stroke(); g.fillStyle = "#22d3ee";
    recent.forEach((x, i) => { g.beginPath(); g.arc(X(i), Y(x.score), 4, 0, 7); g.fill(); });
  }

  // ---- your lesson notes, this browser only ----
  const myNotes = () => { try { return localStorage.getItem(NOTES) || ""; } catch (e) { return ""; } };
  let turn = 0;
  function remind() {
    const all = C.lines(myNotes());
    $("cue").hidden = !all.length;
    if (all.length) $("cue").textContent = "From your lessons: " + all[turn++ % all.length];
  }
  function saveNotes(text) {
    text = text.slice(0, 20000).trim();
    try { text ? localStorage.setItem(NOTES, text) : localStorage.removeItem(NOTES); } catch (e) { return ($("noteStatus").textContent = "This browser will not let me save."); }
    $("lesson").value = text;
    $("noteStatus").textContent = text ? C.lines(text).length + " cues saved on this device." : "No notes saved.";
    remind();
  }

  // ---- share card, drawn here so there are no image assets ----
  async function share() {
    const c = document.createElement("canvas"); c.width = c.height = 1080;
    const g = c.getContext("2d"), bg = g.createLinearGradient(0, 0, 1080, 1080);
    bg.addColorStop(0, "#2a1055"); bg.addColorStop(1, "#08202b");
    g.fillStyle = bg; g.fillRect(0, 0, 1080, 1080);
    g.fillStyle = "#fff"; g.textAlign = "center";
    g.font = "600 40px system-ui"; g.fillText(last.demo ? "Demo take" : "My take today", 540, 150);
    g.font = "800 320px system-ui"; g.fillText(last.score, 540, 520);
    g.font = "40px system-ui"; g.fillText("out of 100", 540, 590);
    const pts = last.trace.filter((p) => p[1] !== null), lo = Math.min(...pts.map((p) => p[1])) - 1, hi = Math.max(...pts.map((p) => p[1])) + 1, end = last.r.duration_seconds;
    g.fillStyle = "#22d3ee";
    for (const [t, m] of pts) g.fillRect(90 + (t / end) * 900, 880 - ((m - lo) / (hi - lo)) * 200, 4, 8);
    g.fillStyle = "#fff"; g.font = "600 36px system-ui"; g.fillText("Singing Coach AI", 540, 970);
    g.font = "28px system-ui"; g.fillStyle = "#aaa3c4"; g.fillText("gerardrecinto.github.io/singing-coach-ai", 540, 1018);
    const blob = await new Promise((r) => c.toBlob(r, "image/png")), file = new File([blob], "my-singing-score.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia("(pointer: coarse)").matches) return navigator.share({ files: [file] }).catch(() => {});
    download(blob, file.name);
  }
  function download(blob, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const jsonReport = () => { const { notes, midi, ...r } = last.r; return r; };

  // ---- the repo's own feedback.py, loaded only if asked ----
  let pyodide = null;
  async function loadPrompt() {
    if (!pyodide) {
      pyodide = (async () => {
        await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js"; s.onload = ok; s.onerror = no; document.head.append(s); });
        const py = await window.loadPyodide();
        const res = await fetch("py/feedback.py");
        if (!res.ok) throw new Error("feedback.py missing");
        py.FS.writeFile("/lib/feedback.py", await res.text());
        py.runPython("import sys, json; sys.path.insert(0, '/lib'); import feedback");
        return py;
      })();
      pyodide.catch(() => (pyodide = null));
    }
    const py = await pyodide;
    py.globals.set("_report", JSON.stringify(jsonReport()));
    py.globals.set("_notes", myNotes());
    return py.runPython("feedback.build_prompt(json.loads(_report), _notes)");
  }
  async function copyPrompt() {
    const b = $("prompt");
    b.disabled = true; b.textContent = "Building...";
    try {
      const text = await loadPrompt();
      $("promptOut").textContent = text; $("promptOut").hidden = false;
      await navigator.clipboard.writeText(text).then(() => (b.textContent = "Copied"), () => (b.textContent = "Select the text below"));
    } catch (e) { b.textContent = "Could not load. Tap to retry"; }
    b.disabled = false;
  }

  // ---- demo: a synthesized five note line with one flat note and one sliding note ----
  async function demo() {
    if (busy || live) return;
    busy = true;
    const rate = 16000, y = new Float32Array(rate * 7.2), root = 60;
    let phase = 0;
    for (let i = 0; i < y.length; i++) {
      const t = i / rate, n = Math.floor(t / 0.8), at = t - n * 0.8;
      let m = root + DRILLS.five[n];
      if (n === 4) m -= 0.35;
      if (n === 2) m += 0.45 * Math.sin(2 * Math.PI * 1.1 * at);
      phase += (2 * Math.PI * C.midiToHz(m)) / rate;
      y[i] = (0.3 * Math.sin(phase) + 0.1 * Math.sin(2 * phase)) * Math.min(1, at / 0.05, (0.8 - at) / 0.05);
    }
    $("root").value = root;
    document.querySelectorAll("[data-drill]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.drill === "five"));
    drill = "five";
    $("studio").scrollIntoView({ behavior: calm ? "auto" : "smooth" });
    await run(y, rate, "demo take", false, "five");
    busy = false;
  }

  // ---- hero ribbon ----
  function ribbon(now) {
    const { g, w, h } = fit($("ribbon"));
    ["#f472b6", "#8b5cf6", "#22d3ee"].forEach((color, k) => {
      g.strokeStyle = color; g.globalAlpha = 0.55; g.lineWidth = 2; g.beginPath();
      for (let x = 0; x <= w; x += 6) {
        const y = h / 2 + Math.sin(x / (70 + k * 25) + now / (900 + k * 300) + k) * 34 * Math.sin((x / w) * Math.PI);
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    });
    if (!calm) requestAnimationFrame(ribbon);
  }

  $("studio").addEventListener("click", (e) => {
    const b = e.target.closest("[data-drill]");
    if (!b || live || busy) return;
    pick(b.dataset.drill);
    stop(); $("results").hidden = true;
    drawLane([], 0); msg(HINTS[drill]);
  });
  $("play").addEventListener("click", () => (player ? stop() : play()));
  addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.repeat || e.target.closest("input,select,button,a,summary,[role=button],textarea")) return;
    const box = $("lane").getBoundingClientRect();
    if (box.top < innerHeight && box.bottom > 0) { e.preventDefault(); record(); }
  });
  addEventListener("pointermove", (e) => {
    const c = e.target.closest && e.target.closest(".card");
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty("--x", e.clientX - r.left + "px"); c.style.setProperty("--y", e.clientY - r.top + "px");
  }, { passive: true });
  $("root").addEventListener("change", () => drawLane([], 0));
  $("rec").addEventListener("click", record);
  $("guide").addEventListener("click", playGuide);
  $("demo").addEventListener("click", demo);
  $("file").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f || live || busy) return;
    drill = "free";
    await handle(f, f.name, true, "free");
  });
  $("share").addEventListener("click", share);
  $("saveNotes").addEventListener("click", () => saveNotes($("lesson").value));
  $("forgetNotes").addEventListener("click", () => saveNotes(""));
  $("noteFile").addEventListener("change", async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) saveNotes(await f.text()); });
  $("keyUp").addEventListener("click", () => {
    if (live || busy) return;
    const next = +$("root").value + 1;
    if (next > 76) return msg("That is high enough for today.");
    let o = [...$("root").options].find((x) => +x.value === next);
    if (!o) { o = el("option", C.noteName(next)); o.value = next; $("root").append(o); }
    $("root").value = next; drawLane([], 0); msg("Up a half step, starting on " + C.noteName(next) + ".");
  });
  $("again").addEventListener("click", () => { stop(); $("results").hidden = true; drawLane([], 0); $("studio").scrollIntoView(); msg(HINTS[drill]); });
  $("json").addEventListener("click", () => download(new Blob([JSON.stringify(jsonReport(), null, 2)], { type: "application/json" }), "take.json"));
  $("prompt").addEventListener("click", copyPrompt);
  $("clear").addEventListener("click", () => { try { [KEY, STARS, RANGE].forEach((k) => localStorage.removeItem(k)); } catch (e) {}
    $("myRange").hidden = true; const o = $("root").querySelector("[data-mine]"); if (o) { o.remove(); $("root").value = 60; }
    levels(); progress(); drawLane([], 0); });
  addEventListener("resize", () => { drawLane(last ? last.trace : [], last ? last.r.duration_seconds : 0); progress(); if (calm) ribbon(0); });

  document.documentElement.classList.add("js");
  const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (e.target.classList.add("in"), io.unobserve(e.target))), { threshold: 0.08 });
  document.querySelectorAll(".rv").forEach((e) => io.observe(e));
  levels();
  saveNotes(myNotes());
  const mine = saved(RANGE);
  if (Number.isFinite(mine.root)) { setRoot(mine.root); rangeLine(mine); }
  drawLane([], 0); progress(); ribbon(0);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
