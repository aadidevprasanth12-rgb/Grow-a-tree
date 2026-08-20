/* =========================================================
   Grow a Tree — procedural audio (no external assets)
   ========================================================= */
window.AudioFX = (function () {
  "use strict";

  const A = {
    ctx: null, master: null, sfx: null, musicBus: null,
    musicVol: 0.5, sfxVol: 0.8,
    started: false,
    musicTimer: null, musicStep: 0,
    rainNode: null, rainGain: null,
    windNode: null, windGain: null,
  };

  function ensure() {
    if (!A.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      A.ctx = new AC();
      A.master = A.ctx.createGain();
      A.master.connect(A.ctx.destination);
      A.master.gain.value = 0.9;

      A.sfx = A.ctx.createGain();
      A.sfx.gain.value = A.sfxVol;
      A.sfx.connect(A.master);

      A.musicBus = A.ctx.createGain();
      A.musicBus.gain.value = A.musicVol * 0.5;
      A.musicBus.connect(A.master);
    }
    if (A.ctx.state === "suspended") A.ctx.resume();
    return A.ctx;
  }

  function setMusicVolume(v) { A.musicVol = v; if (A.musicBus) A.musicBus.gain.value = v * 0.5; }
  function setSfxVolume(v) { A.sfxVol = v; if (A.sfx) A.sfx.gain.value = v; }

  /* -------- tone helpers -------- */
  function env(gain, t0, a, peak, d) {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + a);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }

  function tone(freq, dur, type, vol, slideTo, when) {
    const ctx = ensure(); if (!ctx) return;
    const t0 = (when || ctx.currentTime);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    env(g, t0, 0.01, vol || 0.2, dur);
    osc.connect(g); g.connect(A.sfx);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  function noiseBurst(dur, vol, filterFreq, type) {
    const ctx = ensure(); if (!ctx) return;
    const t0 = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type || "lowpass";
    f.frequency.value = filterFreq || 800;
    const g = ctx.createGain();
    env(g, t0, 0.005, vol || 0.2, dur);
    src.connect(f); f.connect(g); g.connect(A.sfx);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  /* -------- named effects -------- */
  function play(name) {
    if (A.sfxVol <= 0.001) return;
    const ctx = ensure(); if (!ctx) return;
    switch (name) {
      case "click": tone(620, 0.07, "triangle", 0.12, 880); break;
      case "open": tone(400, 0.1, "sine", 0.1, 700); break;
      case "water":
        tone(900, 0.12, "sine", 0.1, 320);
        noiseBurst(0.15, 0.08, 2400, "bandpass");
        setTimeout(() => tone(760, 0.1, "sine", 0.08, 300), 90);
        break;
      case "grow":
        tone(520, 0.18, "sine", 0.08, 660);
        setTimeout(() => tone(660, 0.2, "sine", 0.07, 880), 110);
        break;
      case "coin":
        tone(988, 0.07, "square", 0.07);
        setTimeout(() => tone(1319, 0.16, "square", 0.07), 60);
        break;
      case "buy":
        tone(523, 0.08, "triangle", 0.1);
        setTimeout(() => tone(659, 0.08, "triangle", 0.1), 70);
        setTimeout(() => tone(784, 0.14, "triangle", 0.12), 140);
        break;
      case "error":
        tone(220, 0.18, "sawtooth", 0.06, 160);
        break;
      case "achieve":
        [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.22, "triangle", 0.1), i * 90));
        break;
      case "levelup":
        [392, 523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => tone(f, 0.25, "triangle", 0.09), i * 80));
        break;
      case "chirp":
        tone(2600, 0.08, "sine", 0.05, 3400);
        setTimeout(() => tone(2400, 0.08, "sine", 0.05, 3200), 120);
        break;
      case "thunder":
        noiseBurst(1.2, 0.25, 200, "lowpass");
        setTimeout(() => noiseBurst(0.7, 0.15, 400, "lowpass"), 200);
        break;
      case "golden":
        [880, 1175, 1480, 1760].forEach((f, i) => setTimeout(() => tone(f, 0.3, "sine", 0.08), i * 60));
        break;
      case "plant":
        noiseBurst(0.4, 0.12, 1200, "bandpass");
        tone(300, 0.3, "sine", 0.08, 420);
        break;
      case "warn":
        tone(392, 0.55, "sawtooth", 0.055, 294);
        setTimeout(() => tone(392, 0.55, "sawtooth", 0.055, 294), 650);
        break;
      case "chop":
        noiseBurst(0.25, 0.22, 500, "lowpass");
        tone(160, 0.22, "square", 0.09, 90);
        setTimeout(() => noiseBurst(0.2, 0.16, 700, "lowpass"), 230);
        break;
      case "thud":
        tone(90, 0.4, "sine", 0.22, 48);
        noiseBurst(0.3, 0.16, 300, "lowpass");
        break;
      case "frost":
        tone(1200, 0.4, "sine", 0.06, 700);
        noiseBurst(0.6, 0.09, 5000, "highpass");
        break;
      case "snow":
        noiseBurst(0.9, 0.1, 6000, "highpass");
        setTimeout(() => noiseBurst(0.9, 0.08, 6000, "highpass"), 300);
        break;
      default: tone(500, 0.08, "sine", 0.08);
    }
  }

  /* -------- ambient weather loops -------- */
  function _makeLoop(filterType, freq, vol) {
    const ctx = ensure(); if (!ctx) return;
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(A.sfx);
    src.start();
    return { src, g };
  }

  function setRain(on) {
    if (on && !A.rainNode) { A.rainNode = _makeLoop("lowpass", 900, 0.05); }
    if (A.rainNode) A.rainNode.g.gain.linearRampToValueAtTime(on ? 0.05 : 0, ensure().currentTime + 0.6);
  }
  function setWind(on) {
    if (on && !A.windNode) { A.windNode = _makeLoop("bandpass", 400, 0.04); }
    if (A.windNode) A.windNode.g.gain.linearRampToValueAtTime(on ? 0.045 : 0, ensure().currentTime + 0.6);
  }
  function setStorm(on) {
    setRain(on); setWind(on);
    if (on) play("thunder");
  }

  /* -------- generative music -------- */
  const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
  function musicTick() {
    const ctx = ensure(); if (!ctx || !A.started) return;
    const t0 = ctx.currentTime;
    if (Math.random() < 0.6) {
      const f = SCALE[Math.floor(Math.random() * SCALE.length)];
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = Math.random() < 0.3 ? "triangle" : "sine";
      osc.frequency.value = f;
      env(g, t0, 0.02, 0.16, 1.4);
      osc.connect(g); g.connect(A.musicBus);
      osc.start(t0); osc.stop(t0 + 1.5);
    }
    if (Math.random() < 0.25) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = SCALE[Math.floor(Math.random() * 3)] / 2;
      env(g, t0, 0.1, 0.08, 2.2);
      osc.connect(g); g.connect(A.musicBus);
      osc.start(t0); osc.stop(t0 + 2.3);
    }
  }

  function startMusic() {
    ensure(); if (!A.ctx) return;
    A.started = true;
    if (A.musicTimer) return;
    A.musicTimer = setInterval(musicTick, 520);
    musicTick();
  }
  function stopMusic() {
    A.started = false;
    if (A.musicTimer) { clearInterval(A.musicTimer); A.musicTimer = null; }
  }

  function unlock() {
    ensure();
    if (!A.started && A.musicVol > 0) startMusic();
  }

  return {
    unlock, play, startMusic, stopMusic, setRain, setWind, setStorm,
    setMusicVolume, setSfxVolume,
    get ctx() { return A.ctx; },
  };
})();
