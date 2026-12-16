// src/lib/soundEngine.js
// Motor de áudio retro-terminal: tudo sintetizado com a Web Audio API
// (osciladores, ruído e filtros). Sem arquivos de áudio e sem dependências.
//
// - Começa DESLIGADO na primeira visita. O AudioContext só é criado depois de
//   um gesto do usuário (clique no botão de som, ou o primeiro toque/tecla
//   quando a preferência salva já era "ligado").
// - Nenhuma função daqui lança erro: se o navegador bloquear o áudio, o app
//   segue em silêncio.
// - O zumbido ambiente faz fade de ~300ms e é pausado com a aba em segundo plano.

const STORAGE_KEY = 'ace_sound_enabled';
const FADE_S = 0.3;

// Ajuste fino de volume: 1 = padrão atual, 0.5 = metade, 1.5 = mais alto.
const SFX_LEVEL = 1;
const AMBIENT_LEVEL = 1;

let ctx = null;
let sfxBus = null;
let noiseBuffer = null;
let ambient = null; // { gain, sources }
let enabled = readStored();
const lastPlayed = {};

// ---------- preferência ----------

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function store(value) {
  try {
    localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
  } catch {
    // sem localStorage: a preferência só vale nesta sessão
  }
}

export function isEnabled() {
  return enabled;
}

// ---------- contexto ----------

function ensureContext() {
  if (ctx) return ctx;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
    sfxBus = ctx.createGain();
    sfxBus.gain.value = SFX_LEVEL;
    sfxBus.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

function resumeContext() {
  try {
    if (ctx && ctx.state === 'suspended') {
      const p = ctx.resume();
      p?.catch?.(() => {});
    }
  } catch {
    // ignorado
  }
}

function getNoiseBuffer(c) {
  if (noiseBuffer) return noiseBuffer;
  const length = c.sampleRate * 2;
  const buffer = c.createBuffer(1, length, c.sampleRate);
  const data = buffer.getChannelData(0);
  // ruído rosa aproximado (mais grave que o branco, soa como ventoinha)
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.2;
  }
  noiseBuffer = buffer;
  return buffer;
}

// ---------- zumbido ambiente ----------
// Zumbido elétrico de lâmpada fluorescente / monitor CRT antigo: dente de serra
// em 120Hz (o "bzzz" da rede elétrica) + reforços em 60Hz e 240Hz, passando por
// um passa-baixa para ficar seco e quente, sem estridência. De 4 a 10 segundos
// em 4 a 10 segundos acontece uma micro-falha (queda rápida de volume + estalo).

const GLITCH_MIN_MS = 4000;
const GLITCH_MAX_MS = 10000;

function crackle(destination, when) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 2500;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.25, when);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.014);
  src.connect(highpass).connect(gain).connect(destination);
  src.start(when, Math.random() * 1.5, 0.02);
  src.onended = () => {
    try {
      src.disconnect();
      gain.disconnect();
    } catch {
      // ignorado
    }
  };
}

// Queda/oscilação de 50 a 120ms no volume do zumbido + micro estalo elétrico.
function playGlitch(current) {
  const now = ctx.currentTime;
  const param = current.hum.gain;
  const dur = 0.05 + Math.random() * 0.07;
  const depth = 0.15 + Math.random() * 0.3;
  param.cancelScheduledValues(now);
  param.setValueAtTime(1, now);
  param.linearRampToValueAtTime(depth, now + 0.012);
  param.linearRampToValueAtTime(0.7, now + dur * 0.5);
  param.linearRampToValueAtTime(depth * 0.8, now + dur * 0.75);
  param.linearRampToValueAtTime(1, now + dur + 0.02);
  crackle(current.master, now + 0.005);
  if (Math.random() < 0.3) crackle(current.master, now + dur);
}

function scheduleGlitch(current) {
  const delay = GLITCH_MIN_MS + Math.random() * (GLITCH_MAX_MS - GLITCH_MIN_MS);
  current.glitchTimer = setTimeout(() => {
    if (ambient !== current) return;
    try {
      if (ctx.state === 'running' && !document.hidden) playGlitch(current);
    } catch {
      // ignorado
    }
    scheduleGlitch(current);
  }, delay);
}

function startAmbient() {
  if (!enabled || ambient || !ctx || document.hidden) return;
  try {
    resumeContext();
    const now = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0, now);
    master.gain.linearRampToValueAtTime(AMBIENT_LEVEL, now + FADE_S);
    master.connect(ctx.destination);

    // "hum" é o ganho que as micro-falhas derrubam e devolvem a 1.
    const hum = ctx.createGain();
    hum.gain.value = 1;
    hum.connect(master);

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 800;
    tone.Q.value = 0.8;
    tone.connect(hum);

    const addOscillator = (type, freq, level) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = level;
      osc.connect(gain).connect(tone);
      osc.start();
      return osc;
    };

    const sources = [
      addOscillator('sawtooth', 120, 0.08), // o "bzzz" principal
      addOscillator('sine', 60, 0.06), // corpo grave
      addOscillator('sawtooth', 240, 0.02), // brilho leve
    ];

    ambient = { master, hum, sources, glitchTimer: null };
    scheduleGlitch(ambient);
  } catch {
    ambient = null;
  }
}

function stopAmbient() {
  if (!ambient) return;
  const current = ambient;
  ambient = null;
  clearTimeout(current.glitchTimer);
  try {
    const now = ctx.currentTime;
    const param = current.master.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(0, now + FADE_S);
  } catch {
    // ignorado
  }
  setTimeout(() => {
    current.sources.forEach((source) => {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // ignorado
      }
    });
    try {
      current.master.disconnect();
    } catch {
      // ignorado
    }
    // Sem zumbido tocando (desligado ou aba oculta): suspende o contexto.
    if (!ambient && ctx && ctx.state === 'running') {
      try {
        ctx.suspend()?.catch?.(() => {});
      } catch {
        // ignorado
      }
    }
  }, FADE_S * 1000 + 60);
}

export function setEnabled(value) {
  try {
    enabled = Boolean(value);
    store(enabled);
    if (enabled) {
      if (ensureContext()) {
        resumeContext();
        startAmbient();
      }
    } else {
      stopAmbient();
    }
  } catch {
    // nunca quebrar a UI
  }
}

// Preferência salva como "ligado": o navegador exige um gesto antes de tocar.
function installUnlock() {
  if (typeof document === 'undefined') return;
  const events = ['pointerdown', 'keydown'];
  function unlock() {
    events.forEach((name) => document.removeEventListener(name, unlock, true));
    try {
      if (enabled && ensureContext()) {
        resumeContext();
        startAmbient();
      }
    } catch {
      // ignorado
    }
  }
  events.forEach((name) => document.addEventListener(name, unlock, true));
}

// Aba em segundo plano: silencia com fade; ao voltar, retoma.
function handleVisibility() {
  try {
    if (document.hidden) {
      stopAmbient();
    } else if (enabled && ctx) {
      resumeContext();
      startAmbient();
    }
  } catch {
    // ignorado
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', handleVisibility);
  if (enabled) installUnlock();
}

// ---------- efeitos ----------

function ready() {
  if (!enabled || !ctx || document.hidden) return null;
  resumeContext();
  return ctx;
}

function throttle(key, minMs) {
  const now = performance.now();
  if (now - (lastPlayed[key] ?? 0) < minMs) return false;
  lastPlayed[key] = now;
  return true;
}

function tone(c, { freq, type = 'square', start = 0, dur = 0.05, vol = 0.15, slideTo = null }) {
  const t0 = c.currentTime + start;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(sfxBus);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
  osc.onended = () => {
    try {
      osc.disconnect();
      gain.disconnect();
    } catch {
      // ignorado
    }
  };
}

function noiseBurst(c, { start = 0, dur = 0.025, vol = 0.2, freq = 2500, q = 1.2 }) {
  const t0 = c.currentTime + start;
  const src = c.createBufferSource();
  src.buffer = getNoiseBuffer(c);
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = q;
  const gain = c.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(band).connect(gain).connect(sfxBus);
  src.start(t0, Math.random() * 1.5, dur + 0.01);
  src.onended = () => {
    try {
      src.disconnect();
      gain.disconnect();
    } catch {
      // ignorado
    }
  };
}

function safe(fn) {
  return (...args) => {
    try {
      fn(...args);
    } catch {
      // efeitos sonoros nunca podem quebrar o app
    }
  };
}

/** Estalo de relé curtíssimo (botões, checkboxes, selects). */
export const playClick = safe(() => {
  const c = ready();
  if (!c || !throttle('click', 25)) return;
  noiseBurst(c, { dur: 0.03, vol: 0.5, freq: 2600 });
  tone(c, { freq: 170, type: 'sine', dur: 0.035, vol: 0.3 });
});

/** Clique + bip curtíssimo (troca de setor na sidebar). */
export const playNav = safe(() => {
  const c = ready();
  if (!c || !throttle('nav', 40)) return;
  noiseBurst(c, { dur: 0.025, vol: 0.4, freq: 2200 });
  tone(c, { freq: 1250, type: 'square', start: 0.015, dur: 0.04, vol: 0.16 });
});

/** Bip grave duplo ao abrir modal. */
export const playModalOpen = safe(() => {
  const c = ready();
  if (!c || !throttle('modal', 150)) return;
  tone(c, { freq: 220, type: 'square', dur: 0.06, vol: 0.2 });
  tone(c, { freq: 165, type: 'square', start: 0.08, dur: 0.07, vol: 0.2 });
});

/** Tick mínimo (sorteios e progresso). Espaçado para não virar metralhadora. */
export const playTick = safe(() => {
  const c = ready();
  if (!c || !throttle('tick', 60)) return;
  tone(c, { freq: 1800, type: 'square', dur: 0.016, vol: 0.16 });
});

/** Dois bipes ascendentes (sucesso). */
export const playConfirm = safe(() => {
  const c = ready();
  if (!c) return;
  tone(c, { freq: 660, type: 'square', dur: 0.07, vol: 0.18 });
  tone(c, { freq: 990, type: 'square', start: 0.09, dur: 0.09, vol: 0.18 });
});

/** Bip grave curto (erro de login/validação). */
export const playError = safe(() => {
  const c = ready();
  if (!c) return;
  tone(c, { freq: 130, type: 'square', dur: 0.2, vol: 0.22, slideTo: 95 });
});

// ---------- cliques globais ----------

const CLICK_SELECTOR = '.step-nav-item, button:not(:disabled), select, input[type="checkbox"]';

/**
 * Um único listener de clique no document: .step-nav-item toca playNav(),
 * botão/select/checkbox tocam playClick(). Evita onClick manual por botão.
 * Marque com data-no-sound qualquer elemento que não deva fazer barulho.
 * Retorna a função de limpeza.
 */
export function installGlobalClickSounds() {
  if (typeof document === 'undefined') return () => {};
  function handleClick(event) {
    try {
      const el = event.target?.closest?.(CLICK_SELECTOR);
      if (!el || el.disabled || el.closest('[data-sound-toggle], [data-no-sound]')) return;
      if (el.matches('.step-nav-item')) playNav();
      else playClick();
    } catch {
      // ignorado
    }
  }
  document.addEventListener('click', handleClick);
  return () => document.removeEventListener('click', handleClick);
}
