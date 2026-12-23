// Pitch and dynamics analysis for the browser. Same scoring rules as analyze.py.
(function (root) {
  "use strict";
  const RATE = 16000, WIN = 1024, HOP = 256, FMIN = 65, FMAX = 1100;
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
  const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const noteName = (midi) => { const n = Math.round(midi); return NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1); };
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
  const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

  // average each block so high frequencies don't fold back down
  function resample(x, from) {
    if (from <= RATE) return { y: x, sr: from };
    const step = from / RATE, y = new Float32Array(Math.floor(x.length / step));
    for (let i = 0; i < y.length; i++) {
      const a = Math.floor(i * step), b = Math.floor((i + 1) * step);
      let s = 0;
      for (let j = a; j < b; j++) s += x[j];
      y[i] = s / (b - a);
    }
    return { y, sr: RATE };
  }

  // YIN pitch detector (de Cheveigne and Kawahara, 2002). Returns Hz or null.
  function yin(buf, start, len, sr) {
    const maxLag = Math.min(Math.floor(sr / FMIN), len >> 1), minLag = Math.max(2, Math.floor(sr / FMAX));
    const w = len - maxLag, d = new Float32Array(maxLag + 1);
    let energy = 0;
    for (let i = 0; i < w; i++) energy += buf[start + i] ** 2;
    if (Math.sqrt(energy / w) < 0.008) return null;
    let running = 0;
    d[0] = 1;
    for (let lag = 1; lag <= maxLag; lag++) {
      let s = 0;
      for (let i = 0; i < w; i++) { const diff = buf[start + i] - buf[start + i + lag]; s += diff * diff; }
      running += s;
      d[lag] = running ? (s * lag) / running : 1;
    }
    for (let lag = minLag; lag < maxLag; lag++) {
      if (d[lag] < 0.15) {
        while (lag + 1 < maxLag && d[lag + 1] < d[lag]) lag++;
        const a = d[lag - 1], b = d[lag], c = d[lag + 1], den = a - 2 * b + c;
        return sr / (lag + (den ? (a - c) / (2 * den) : 0));
      }
    }
    return null;
  }

  // average over ~180 ms so normal vibrato is not counted as wobble (gaps stay gaps)
  function smooth(midi, width) {
    const half = width >> 1;
    return midi.map((m, i) => {
      if (m === null) return null;
      let s = m, n = 1;
      for (let j = i - 1; j >= Math.max(0, i - half) && midi[j] !== null; j--, n++) s += midi[j];
      for (let j = i + 1; j <= i + half && j < midi.length && midi[j] !== null; j++, n++) s += midi[j];
      return s / n;
    });
  }

  // split the pitch track into held notes: a gap or a move of 0.6 semitone starts a new one
  function segment(midi, frameSec) {
    const notes = [], min = Math.round(0.25 / frameSec);
    let cur = [], from = 0;
    const close = () => { if (cur.length >= min) notes.push({ from, values: cur }); cur = []; };
    midi.forEach((m, i) => {
      if (m === null) return close();
      if (cur.length && Math.abs(m - median(cur)) > 0.6) close();
      if (!cur.length) from = i;
      cur.push(m);
    });
    close();
    return notes;
  }

  function scoreNotes(midi, frameSec) {
    const trim = Math.round(0.07 / frameSec);
    const notes = segment(smooth(midi, Math.round(0.18 / frameSec)), frameSec).map((n) => {
      const body = n.values.slice(trim, n.values.length - trim);
      const center = median(body);
      // attack: where the phrase began compared with where the note settled
      let k = n.from;
      while (k > 0 && midi[k - 1] !== null && n.from - k < 0.4 / frameSec) k--;
      const fromSilence = k === 0 || midi[k - 1] === null;
      const onset = midi.slice(k, k + 4).filter((m) => m !== null);
      const scoopCents = fromSilence && onset.length ? (center - median(onset)) * 100 : 0;
      // drift: last third of the note against the first third
      const third = Math.max(1, Math.floor(body.length / 3));
      const driftCents = (median(body.slice(-third)) - median(body.slice(0, third))) * 100;
      return { note: noteName(center), midi: center, scoopCents, driftCents, start: n.from * frameSec, seconds: n.values.length * frameSec,
        wobbleCents: std(body) * 100, offCents: (center - Math.round(center)) * 100 };
    });
    if (!notes.length) return { notes, stability: null, offCents: null };
    const total = notes.reduce((s, n) => s + n.seconds, 0);
    const wobble = notes.reduce((s, n) => s + n.wobbleCents * n.seconds, 0) / total;
    const off = notes.reduce((s, n) => s + Math.abs(n.offCents) * n.seconds, 0) / total;
    return { notes, stability: Math.max(0, 1 - wobble / 100), offCents: off };
  }

  function dynamics(y, sr) {
    const db = [];
    for (let i = 0; i + WIN <= y.length; i += HOP) {
      let s = 0;
      for (let j = i; j < i + WIN; j++) s += y[j] * y[j];
      db.push(20 * Math.log10(Math.max(1e-5, Math.sqrt(s / WIN))));
    }
    if (!db.length) return { mean_db: null, peak_db: null, dynamic_range_db: null, consistency_score: null };
    const peak = db.reduce((a, b) => Math.max(a, b), -100);
    const loud = db.filter((v) => v > peak - 35); // ignore silence between phrases
    return { mean_db: round(mean(loud), 1), peak_db: round(peak, 1), dynamic_range_db: round(peak - Math.min(...loud), 1),
      consistency_score: round(Math.max(0, 1 - std(loud) / 20), 3) };
  }

  function report(f0, y, sr, name, seconds) {
    const midi = f0.map((h) => (h ? hzToMidi(h) : null));
    const voiced = f0.filter(Boolean);
    const scored = scoreNotes(midi, HOP / sr);
    const has = scored.notes.length > 0;
    return {
      file: name, duration_seconds: round(seconds, 2), sample_rate: sr,
      pitch: {
        voiced_frames_pct: f0.length ? round((voiced.length / f0.length) * 100, 1) : 0,
        mean_hz: has ? round(mean(voiced), 2) : null,
        mean_note: has ? noteName(hzToMidi(mean(voiced))) : null,
        std_hz: has ? round(mean(voiced) * (Math.pow(2, (1 - scored.stability) / 12) - 1), 2) : null,
        pitch_range_semitones: has ? round(Math.max(...scored.notes.map((n) => n.midi)) - Math.min(...scored.notes.map((n) => n.midi)), 1) : null,
        stability_score: has ? round(scored.stability, 3) : null,
        off_pitch_cents: has ? round(scored.offCents, 1) : null,
      },
      rhythm: { tempo_bpm: null, beat_count: null, rhythm_regularity: null },
      dynamics: dynamics(y, sr),
      notes: scored.notes,
      midi,
    };
  }

  async function analyze(samples, rate, name, onProgress) {
    const { y, sr } = resample(samples, rate);
    const f0 = [];
    for (let i = 0, n = 0; i + WIN <= y.length; i += HOP, n++) {
      f0.push(yin(y, i, WIN, sr));
      if (n % 200 === 199) { if (onProgress) onProgress(i / y.length); await new Promise((r) => setTimeout(r)); }
    }
    return report(f0, y, sr, name, samples.length / rate);
  }

  const clamp = (x) => Math.max(0, Math.min(1, x));

  // 0 to 100: each note is graded on its own (so one bad note is not averaged away), plus breath
  function score(r) {
    if (r.pitch.stability_score === null) return null;
    const total = r.notes.reduce((s, n) => s + n.seconds, 0);
    const per = (f) => r.notes.reduce((s, n) => s + clamp(f(n)) * n.seconds, 0) / total;
    const steady = per((n) => 1 - (n.wobbleCents - 8) / 30);
    const tune = per((n) => 1 - (Math.abs(n.offCents) - 8) / 30);
    const breath = clamp((r.dynamics.consistency_score - 0.4) / 0.5);
    return Math.round(100 * (0.4 * steady + 0.4 * tune + 0.2 * breath));
  }

  function tips(r) {
    const out = [];
    if (r.pitch.stability_score === null) return ["I could not find a held note. Sing closer to the mic and hold each note for a full second."];
    const worst = [...r.notes].sort((a, b) => b.wobbleCents - a.wobbleCents)[0];
    const off = [...r.notes].sort((a, b) => Math.abs(b.offCents) - Math.abs(a.offCents))[0];
    if (worst.wobbleCents > 18) out.push(`Your ${worst.note} at ${worst.start.toFixed(1)}s moved the most. Hold it alone for 8 seconds on "oo", three times.`);
    if (Math.abs(off.offCents) > 20) out.push(`${off.note} at ${off.start.toFixed(1)}s sat ${Math.abs(Math.round(off.offCents))} cents ${off.offCents > 0 ? "sharp" : "flat"}. Play the note first, hum it, then open to a vowel.`);
    if (r.dynamics.consistency_score < 0.7) out.push("Your volume jumped around. Hiss on one breath for 15 seconds at one level, then sing the phrase the same way.");
    const scoop = r.notes.find((n) => n.scoopCents > 60);
    if (scoop) out.push(`You slid up into ${scoop.note} at ${scoop.start.toFixed(1)}s. Hear the note in your head, breathe, then start right on it.`);
    const sag = r.notes.find((n) => n.seconds > 1 && n.driftCents < -20);
    if (sag) out.push(`${sag.note} at ${sag.start.toFixed(1)}s sagged ${Math.abs(Math.round(sag.driftCents))} cents by the end. Keep your breath support going until the note stops.`);
    if (!out.length) out.push("Steady and in tune. Move to a harder drill or take this one up a few notes.");
    return out;
  }

  // rough comfortable spans used to name the closest choir range
  const VOICES = [["bass", 52], ["baritone", 57], ["tenor", 60], ["alto", 65], ["mezzo-soprano", 69], ["soprano", 72]];

  // low and high from the pitch track, trimming 3% at each end so one squeak or octave slip does not count
  function range(midi) {
    const v = midi.filter((m) => m !== null).sort((a, b) => a - b);
    if (v.length * (HOP / RATE) < 1.5) return null;
    const low = Math.round(v[Math.floor(v.length * 0.03)]), high = Math.round(v[Math.floor(v.length * 0.97)]);
    const mid = (low + high) / 2;
    const voice = VOICES.reduce((a, b) => (Math.abs(b[1] - mid) < Math.abs(a[1] - mid) ? b : a))[0];
    // start drills a few notes above the bottom, keeping an octave of room under the top when there is one
    const root = Math.max(low, Math.min(low + 4, high - 12));
    return { low, high, semitones: high - low, voice, root };
  }

  const stars = (percent) => (percent >= 90 ? 3 : percent >= 75 ? 2 : percent >= 55 ? 1 : 0);

  // ---- your own lesson notes: pick the lines that match what just happened ----
  const TOPICS = {
    slide: /slid|slur|scoop|attack|directly/i, pitch: /flat|sharp|pitch|in tune/i, steady: /waver|wobbl|steady|hold|sustain|drop/i,
    breath: /breath|support|air\b|diaphragm|stomach|rib/i, volume: /soft|loud|dynamic|crescendo|push|belt/i,
    open: /jaw|mouth|vowel|palate|palette|throat|nasal|open/i, rhythm: /rhythm|tempo|metronome|bpm|legato|staccato/i,
  };
  const lines = (text) => String(text || "").split(/\n+/).map((l) => l.replace(/^[\s\-*\u2022\d.)]+/, "").trim()).filter((l) => l.length > 3 && l[0] !== "#");

  function topics(r) {
    const out = [];
    if (r.notes.some((n) => n.scoopCents > 60)) out.push("slide");
    if (r.notes.some((n) => Math.abs(n.offCents) > 20)) out.push("pitch");
    if (r.notes.some((n) => n.wobbleCents > 18 || (n.seconds > 1 && n.driftCents < -20))) out.push("steady", "breath");
    if (r.dynamics.consistency_score < 0.7) out.push("volume", "breath");
    return [...new Set(out)];
  }

  function cues(text, wanted, max = 2) {
    const out = [];
    for (const t of wanted) {
      const hit = lines(text).find((l) => TOPICS[t] && TOPICS[t].test(l) && !out.includes(l));
      if (hit && out.length < max) out.push(hit);
    }
    return out;
  }

  const api = { lines, topics, cues, range, stars, RATE, HOP, hzToMidi, midiToHz, noteName, yin, resample, scoreNotes, analyze, score, tips };
  if (typeof module !== "undefined") module.exports = api;
  else root.Coach = api;
})(this);
