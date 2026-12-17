/* ============================================================
   糖果消消樂 Candy Pop — 手機優先・限時消消樂
   單檔遊戲核心：棋盤 / 配對 / 級聯 / 特殊糖 / 組合 / 關卡 / 視覺 / 音效
   架構：邏輯層(board) 與 視覺層(candy 物件帶像素座標) 解耦，
         以 async/await + 時間驅動 tween 串接所有動畫。
   ============================================================ */
(() => {
"use strict";

// ---------- 畫布與尺寸 ----------
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
let DPR = 1, W = 0, H = 0, SAFE = { top: 0, right: 0, bottom: 0, left: 0 };

function readSafeInsets() {
  const d = document.createElement("div");
  d.style.cssText =
    "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;" +
    "padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);";
  document.body.appendChild(d);
  const cs = getComputedStyle(d);
  const r = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
  d.remove();
  return r;
}

// ---------- 工具 ----------
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const choice = (arr) => arr[Math.floor(Math.random() * arr.length)];

const Ease = {
  linear: (t) => t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inCubic: (t) => t * t * t,
  inQuad: (t) => t * t,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t, s = 1.70158) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  outBack2: (t) => { const s = 2.2; return 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2); },
  outElastic: (t) => t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1,
  outBounce: (t) => { const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) { t -= 1.5 / d; return n * t * t + 0.75; }
    if (t < 2.5 / d) { t -= 2.25 / d; return n * t * t + 0.9375; }
    t -= 2.625 / d; return n * t * t + 0.984375; },
};

// ============================================================
//  常數
// ============================================================
const COLS = 8, ROWS = 8, N = COLS * ROWS;
const NUM_COLORS_MAX = 6;

const SP = { NONE: 0, STRIPED_H: 1, STRIPED_V: 2, WRAPPED: 3, COLORBOMB: 4, FISH: 5, CROSS: 6, SUPERNOVA: 7 };
const COLORLESS = -1;

// 6 色糖果：色相＋形狀雙編碼（色盲友善）
const SHAPE = ["square", "circle", "drop", "triangle", "diamond", "oval"];
const CANDY = [
  { base: "#FF4D5E", light: "#FF95A0", dark: "#C32436", stroke: "#9E1A2B" }, // 0 草莓 紅
  { base: "#FF9A2E", light: "#FFC36B", dark: "#D26A00", stroke: "#A85200" }, // 1 橘子 橘
  { base: "#FFD23E", light: "#FFE98A", dark: "#D9A300", stroke: "#A87C00" }, // 2 檸檬 黃
  { base: "#5FD35A", light: "#A6EE9E", dark: "#2E9E34", stroke: "#1F7A2A" }, // 3 蘋果 綠
  { base: "#3FA9F5", light: "#8FD0FF", dark: "#1668B8", stroke: "#0E4E8F" }, // 4 藍莓 藍
  { base: "#A95EE8", light: "#D2A6F5", dark: "#7A33B8", stroke: "#5C2391" }, // 5 葡萄 紫
];

// 目標類型
const OBJ = { SCORE: "score", JELLY: "jelly", INGREDIENT: "ingredient", ICE: "ice", STONE: "stone", CHOCO: "choco", LOCK: "lock", BOMB: "bomb", COLLECT: "collect" };
const OBJ_LABEL = { score: "衝分數", jelly: "清果凍", ingredient: "運水果", ice: "破冰封", stone: "敲石塊", choco: "清巧克力", lock: "解糖鎖", bomb: "拆炸彈", collect: "收糖果" };
const OBJ_ICON = { score: "⭐", jelly: "🟪", ingredient: "🍒", ice: "🧊", stone: "🪨", choco: "🍫", lock: "🔒", bomb: "💣", collect: "🍬" };

// 1,000 關藍圖模組橋接（來自 levels.js）
const LV_MOD = (typeof window !== "undefined" && window.CandyPopLevels) ? window.CandyPopLevels
  : (typeof require === "function" ? require("./levels.js") : null);
const CHAPTERS = LV_MOD ? LV_MOD.CHAPTERS : [{ id: 1, name: "草莓糖果鎮", range: [1, 18], icon: "🍓", mapColors: ["#ffd9ef", "#d8b0f0", "#a87adf", "#7b54bf"] }];
const BOARD_SHAPES = LV_MOD ? LV_MOD.BOARD_SHAPES : { full: [] };
const CAMPAIGN_LEVELS = LV_MOD ? LV_MOD.CAMPAIGN_LEVELS : 18;
function getLevelConfig(lv) {
  if (LV_MOD) return LV_MOD.getLevelConfig(lv);
  return { level: lv, chapter: 1, chapterName: "草莓糖果鎮", time: 70, colors: 5, obj: OBJ.SCORE, target: 1500, objs: [{ type: OBJ.SCORE, goal: 1500 }], shape: "full", conveyors: [], portals: [] };
}
function getChapter(lv) { return LV_MOD ? LV_MOD.getChapter(lv) : CHAPTERS[0]; }
function getUnlockHint(lv) { return LV_MOD ? LV_MOD.getUnlockHint(lv) : null; }
function getStageTheme(lv) {
  if (LV_MOD && LV_MOD.getStageTheme) return LV_MOD.getStageTheme(lv);
  return { stageIdx: 0, range: [1, 10], icon: "🍓", name: "草莓棉花糖丘", hue: 318, bgTop: "#3a1556", bgMid: "#2a1140", bgBot: "#160826", accent1: "#ff8ec6", accent2: "#ffd34d", dripColor: "#ff5ca8", motif: "lollipop_garden", topTrim: "drip", ambient: "sparkles" };
}

const CASCADE_MULT = [1, 1.5, 2, 3, 4, 5, 6, 7, 8];
const BASE_CANDY = 60;
const CREATE_BONUS = { [SP.STRIPED_H]: 120, [SP.STRIPED_V]: 120, [SP.WRAPPED]: 200, [SP.COLORBOMB]: 400, [SP.FISH]: 160, [SP.CROSS]: 320, [SP.SUPERNOVA]: 600 };
const ACTIVATE_BONUS = { [SP.STRIPED_H]: 180, [SP.STRIPED_V]: 180, [SP.WRAPPED]: 260, [SP.COLORBOMB]: 500, [SP.FISH]: 220, [SP.CROSS]: 420, [SP.SUPERNOVA]: 800 };
const BANNER_WORDS = { 2: "甜!", 3: "美味!", 4: "銷魂!", 5: "狂甜!", 6: "爆擊!", 7: "無敵!" };
const SAVE_KEY = "candyPopSave_v2";
const HINT_DELAY = 5000;
const DEFAULT_BOOSTERS = { shuffle: 3, time: 3, hammer: 2, color: 1 };

const cascadeMult = (c) => CASCADE_MULT[Math.min(c, CASCADE_MULT.length) - 1];

// ============================================================
//  糖果肉鴿 Candy Run（roguelike 構築模式）資料表
// ============================================================
// 計分：甜度(chips) × 倍率(mult)。基底只給甜度；倍率全靠護身符構築。
const CHIP_BASE = 10;                                   // 每消一顆糖的基礎甜度
const SPECIAL_CHIP = { [SP.STRIPED_H]: 20, [SP.STRIPED_V]: 20, [SP.WRAPPED]: 40, [SP.COLORBOMB]: 80 };
const CHARM_CAP = 5, TONIC_CAP = 3;

// 9 關底注階梯（3 章 × 3 關；每章第 3 關為 Boss·限時+變體）
const RUN_ROUNDS = [
  { target: 300,   moves: 18, colors: 5 },
  { target: 450,   moves: 18, colors: 5 },
  { target: 700,   moves: 16, colors: 6, boss: true, time: 60, variant: "yellow_mute" },
  { target: 1100,  moves: 18, colors: 6 },
  { target: 1700,  moves: 18, colors: 6 },
  { target: 2600,  moves: 16, colors: 6, boss: true, time: 55, variant: "shrink" },
  { target: 4200,  moves: 20, colors: 6 },
  { target: 6500,  moves: 20, colors: 6 },
  { target: 10000, moves: 18, colors: 6, boss: true, time: 55, variant: "yellow_mute" },
];

// 護身符（被動 Joker）：宣告掛在哪個事件、怎麼改寫 {chips, mult}。
// 事件：candyCleared{color,count} / specialActivated{special} / cascade{depth} / moveResolved{} / moveStart{}
const CHARMS = {
  strawberry_fan: { name: "草莓控", rarity: "common", price: 4, desc: "每消 1 顆紅糖 +4 甜度",
    on: { candyCleared(ctx, ev) { if (ev.color === 0) ctx.addChips(4 * ev.count); } } },
  chain_frenzy: { name: "連鎖狂熱", rarity: "uncommon", price: 6, desc: "連鎖每多 1 段 +0.3 倍率",
    on: { cascade(ctx, ev) { if (ev.depth >= 2) ctx.addMult(0.3); } } },
  stripe_zealot: { name: "條紋偏執", rarity: "common", price: 4, desc: "條紋糖觸發 +15 甜度",
    on: { specialActivated(ctx, ev) { if (ev.special === SP.STRIPED_H || ev.special === SP.STRIPED_V) ctx.addChips(15); } } },
  sweet_tooth: { name: "甜牙", rarity: "common", price: 3, desc: "每手結算 +5 甜度",
    on: { moveResolved(ctx) { ctx.addChips(5); } } },
  tidy: { name: "整齊強迫症", rarity: "uncommon", price: 6, desc: "一手剛好消 3 顆 +0.5 倍率",
    on: { moveResolved(ctx) { if (moveCleared === 3) ctx.addMult(0.5); } } },
  glutton: { name: "貪吃", rarity: "uncommon", price: 7, desc: "一手消 ≥5 顆 → 本關累積 +1 倍率",
    on: { moveResolved() { if (moveCleared >= 5) run.bonusMult += 1; } } },
  big_clear: { name: "大掃除", rarity: "common", price: 5, desc: "一手消 ≥10 顆 +40 甜度",
    on: { moveResolved(ctx) { if (moveCleared >= 10) ctx.addChips(40); } } },
  rainbow_burst: { name: "雙倍彩虹", rarity: "rare", price: 9, desc: "彩虹球觸發 +150 甜度",
    on: { specialActivated(ctx, ev) { if (ev.special === SP.COLORBOMB) ctx.addChips(150); } } },
  interest: { name: "利滾利", rarity: "uncommon", price: 6, desc: "每關利息上限 +5、利率加倍", passive: "economy" },
  frost_shield: { name: "糖霜護盾", rarity: "rare", price: 9, desc: "本關第一次失敗時免死、續 3 步", passive: "shield" },
};
function hasCharm(id) { return run.charms.some((c) => c.id === id); }

// 戰術糖（一次性消耗品）
const TONICS = {
  recolor:  { name: "變色軟糖", price: 3, desc: "把全部某色變另一色" },
  rainbow:  { name: "彩虹煉成", price: 5, desc: "生成一顆彩虹球" },
  addmoves: { name: "加步糖",   price: 4, desc: "本關 +3 步" },
  crit:     { name: "暴擊糖",   price: 5, desc: "下一手倍率 ×3" },
};
const CHARM_ICON = { strawberry_fan: "🍓", chain_frenzy: "🔗", stripe_zealot: "🍬", sweet_tooth: "🦷", tidy: "📏", glutton: "😋", big_clear: "🧹", rainbow_burst: "🌈", interest: "🪙", frost_shield: "🛡️" };
const TONIC_ICON = { recolor: "🎨", rainbow: "🌈", addmoves: "➕", crit: "💥" };

// ============================================================
//  索引算術（全檔唯一真實來源，row-major）
// ============================================================
const idx = (r, c) => r * COLS + c;
const rowOf = (i) => (i / COLS) | 0;
const colOf = (i) => i % COLS;
const inBounds = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

// ============================================================
//  存檔
// ============================================================
function freshSave() {
  return { v: 2, unlocked: 1, starsPerLevel: new Array(CAMPAIGN_LEVELS).fill(0),
           bestScore: 0, endlessBest: 0, totalStars: 0,
           boosters: Object.assign({}, DEFAULT_BOOSTERS), runsPlayed: 0, runBestRound: 0 };
}
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!s || s.v !== 2) {
      const fresh = freshSave();
      // 從 v1 帶過最高分（若有）
      try { const old = JSON.parse(localStorage.getItem("candyPopSave_v1")); if (old && old.bestScore) fresh.bestScore = old.bestScore; } catch (e) {}
      return fresh;
    }
    s.starsPerLevel = s.starsPerLevel || new Array(CAMPAIGN_LEVELS).fill(0);
    while (s.starsPerLevel.length < CAMPAIGN_LEVELS) s.starsPerLevel.push(0);
    if (s.starsPerLevel.length > CAMPAIGN_LEVELS) s.starsPerLevel.length = CAMPAIGN_LEVELS;
    s.boosters = Object.assign({}, DEFAULT_BOOSTERS, s.boosters || {});
    s.unlocked = clamp(parseInt(s.unlocked, 10) || 1, 1, CAMPAIGN_LEVELS);
    return s;
  } catch (e) { return freshSave(); }
}
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }
let save = loadSave();

let soundOn = (() => { try { return localStorage.getItem("candyPopSound") !== "0"; } catch (e) { return true; } })();
function setSound(on) { soundOn = on; try { localStorage.setItem("candyPopSound", on ? "1" : "0"); } catch (e) {} }

// ============================================================
//  音效（WebAudio 程序合成，無音檔）
// ============================================================
let AC = null, master = null;
function audioInit() {
  if (AC) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = 0.7;
    const comp = AC.createDynamicsCompressor();
    master.connect(comp); comp.connect(AC.destination);
  } catch (e) { AC = null; }
}
function audioResume() { if (AC && AC.state === "suspended") AC.resume(); }

function tone(o) {
  if (!AC || !soundOn) return;
  const t0 = AC.currentTime + (o.delay || 0) / 1000;
  const osc = AC.createOscillator();
  const g = AC.createGain();
  osc.type = o.type || "sine";
  osc.frequency.setValueAtTime(o.freq, t0);
  if (o.glideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.glideTo), t0 + (o.dur || 200) / 1000);
  let node = osc;
  if (o.filter) {
    const f = AC.createBiquadFilter();
    f.type = o.filter.type; f.frequency.setValueAtTime(o.filter.freq, t0);
    if (o.filter.Q) f.Q.value = o.filter.Q;
    if (o.filter.freqGlideTo) f.frequency.exponentialRampToValueAtTime(Math.max(1, o.filter.freqGlideTo), t0 + (o.dur || 200) / 1000);
    osc.connect(f); node = f;
  }
  const gain = o.gain != null ? o.gain : 0.3;
  const a = (o.attack || 4) / 1000, d = (o.decay || 80) / 1000, rel = (o.release || 40) / 1000;
  const sus = o.sustain != null ? o.sustain : 0;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + a);
  if (sus > 0) {
    g.gain.linearRampToValueAtTime(gain * sus, t0 + a + d);
    g.gain.setValueAtTime(gain * sus, t0 + (o.dur || 200) / 1000);
    g.gain.linearRampToValueAtTime(0, t0 + (o.dur || 200) / 1000 + rel);
  } else {
    g.gain.linearRampToValueAtTime(0.0001, t0 + a + d);
  }
  node.connect(g); g.connect(master);
  osc.start(t0);
  osc.stop(t0 + (o.dur || 200) / 1000 + rel + 0.02);
}
function noiseBurst(o) {
  if (!AC || !soundOn) return;
  const t0 = AC.currentTime + (o.delay || 0) / 1000, dur = (o.dur || 120) / 1000;
  const len = Math.max(1, Math.floor(AC.sampleRate * dur));
  const buf = AC.createBuffer(1, len, AC.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = AC.createBufferSource(); src.buffer = buf;
  const f = AC.createBiquadFilter(); f.type = o.filterType || "bandpass";
  f.frequency.value = o.filterFreq || 1500; if (o.Q) f.Q.value = o.Q;
  const g = AC.createGain(); g.gain.value = o.gain || 0.15;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t0); src.stop(t0 + dur);
}
function chord(freqs, o) { freqs.forEach((f) => tone(Object.assign({}, o, { freq: f, glideTo: o.glideRatio ? f * o.glideRatio : o.glideTo }))); }

const POP_SCALE = [523.25, 587.33, 659.25, 783.99, 880, 987.77, 1046.5, 1174.66, 1318.51, 1479.98, 1567.98, 1760];
const GRAIN_RATIOS = [1, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0];
function sfxPop(depth, count) {
  const f = POP_SCALE[clamp((depth || 1) - 1, 0, POP_SCALE.length - 1)];
  const grains = clamp(count || 3, 3, 10);
  const stepMs = clamp(34 - grains * 1.6, 16, 30);
  // 層 1：逐顆錯開的糖珠爆裂＋硬糖清脆玻璃敲擊＋糖晶碎裂
  for (let k = 0; k < grains; k++) {
    const d = k * stepMs;
    const jitter = 1 + (Math.random() - 0.5) * 0.04;
    const gf = f * GRAIN_RATIOS[k % GRAIN_RATIOS.length] * jitter;
    tone({ type: "sine", freq: gf * 0.85, glideTo: gf * 1.75, attack: 2, decay: 52, dur: 65, gain: 0.19, delay: d });
    tone({ type: "triangle", freq: gf * 2.75, glideTo: gf * 3.1, attack: 1, decay: 22, dur: 28, gain: 0.11, delay: d, filter: { type: "highpass", freq: 1200 } });
    noiseBurst({ dur: 18, filterType: "bandpass", filterFreq: 3800 + Math.random() * 3200, Q: 2.8, gain: 0.085, delay: d + 4 });
  }
  // 層 2：糖粉噴灑嘶嘶閃亮粒感
  if ((count || 3) >= 4 || (depth || 1) >= 2) {
    noiseBurst({ dur: 68, filterType: "highpass", filterFreq: 4600, gain: clamp(0.08 + (depth || 1) * 0.015, 0.09, 0.17), delay: 14 });
  }
  // 層 3：主體甜美音調錨點（隨連鎖升調）
  tone({ type: "sine", freq: f, glideTo: f * 1.42, attack: 4, decay: 90, sustain: 0, release: 40, gain: 0.24, dur: 130, filter: { type: "lowpass", freq: f * 4.5 } });
  tone({ type: "triangle", freq: f * 2, attack: 2, decay: 55, sustain: 0, release: 20, gain: 0.08, dur: 80 });
}
function sfxStriped() {
  tone({ type: "sawtooth", freq: 900, glideTo: 300, dur: 260, attack: 3, sustain: 1, release: 60, gain: 0.26, filter: { type: "bandpass", freq: 1200, Q: 6, freqGlideTo: 400 } });
  noiseBurst({ dur: 120, filterFreq: 2000, gain: 0.12 });
  for (let k = 0; k < 4; k++) {
    noiseBurst({ dur: 20, filterType: "highpass", filterFreq: 4200 + k * 500, gain: 0.09, delay: k * 24 });
  }
}
function sfxWrapped() {
  tone({ type: "sine", freq: 160, glideTo: 60, dur: 300, attack: 2, sustain: 1, release: 120, gain: 0.4 });
  noiseBurst({ dur: 90, filterType: "lowpass", filterFreq: 800, gain: 0.2 });
  for (let k = 0; k < 5; k++) {
    tone({ type: "triangle", freq: 1400 + k * 220, glideTo: 1800 + k * 260, attack: 1, decay: 26, dur: 32, gain: 0.09, delay: 18 + k * 22 });
    noiseBurst({ dur: 22, filterType: "bandpass", filterFreq: 3600 + k * 600, Q: 2.2, gain: 0.1, delay: 14 + k * 22 });
  }
}
function sfxBomb() {
  chord([220, 277, 330], { type: "square", glideRatio: 0.5, dur: 90, attack: 1, sustain: 1, release: 30, gain: 0.14 });
  noiseBurst({ dur: 260, filterType: "highpass", filterFreq: 3000, gain: 0.16 });
  setTimeout(() => tone({ type: "sine", freq: 1568, dur: 60, attack: 2, decay: 50, gain: 0.18 }), 80);
}
// 彩虹球清色：強烈「滋滋」電流（連續高頻噪音爆裂 + 嗡嗡鋸齒掃頻 + 高頻刺）
function sfxZap() {
  noiseBurst({ dur: 380, filterType: "bandpass", filterFreq: 3800, Q: 0.7, gain: 0.26 });
  for (let k = 0; k < 6; k++) setTimeout(() => noiseBurst({ dur: 48, filterType: "highpass", filterFreq: 3200 + Math.random() * 3200, gain: 0.2 }), k * 42);
  tone({ type: "sawtooth", freq: 1500, glideTo: 260, dur: 360, attack: 2, sustain: 1, release: 90, gain: 0.2, filter: { type: "bandpass", freq: 2600, Q: 7, freqGlideTo: 600 } });
  setTimeout(() => tone({ type: "square", freq: 1300, glideTo: 1900, dur: 110, attack: 1, sustain: 1, release: 40, gain: 0.11 }), 60);
}
function sfxJingle() {
  const seq = [[0, 523.25], [120, 659.25], [240, 783.99], [360, 1046.5]];
  seq.forEach(([t, f]) => setTimeout(() => tone({ type: "triangle", freq: f, attack: 6, decay: 140, sustain: 0.2, release: 220, gain: 0.28, dur: 200 }), t));
  setTimeout(() => chord([523.25, 659.25, 783.99, 1046.5], { type: "triangle", attack: 6, decay: 140, sustain: 0.25, release: 260, gain: 0.18, dur: 600 }), 520);
}
function sfxTick(low) { tone({ type: "square", freq: low ? 880 : 660, dur: 70, attack: 1, sustain: 1, release: 40, gain: 0.16, filter: { type: "lowpass", freq: 2000 } }); }
function sfxTap() { tone({ type: "sine", freq: 440, glideTo: 660, dur: 60, attack: 1, sustain: 1, release: 40, gain: 0.2 }); }
function sfxInvalid() { tone({ type: "square", freq: 200, glideTo: 150, dur: 140, attack: 2, sustain: 1, release: 60, gain: 0.18, filter: { type: "lowpass", freq: 900 } }); }
function sfxGameOver() { tone({ type: "sawtooth", freq: 330, glideTo: 110, dur: 700, attack: 6, sustain: 1, release: 200, gain: 0.25, filter: { type: "lowpass", freq: 1400 } }); }
// Candy Crush 材質與事件細節音效
let lastLandSfxAt = -9999;
function sfxJelly() {
  if (!AC || !soundOn) return;
  tone({ type: "sine", freq: 240, glideTo: 520, attack: 3, decay: 65, dur: 85, gain: 0.15 });
  tone({ type: "triangle", freq: 380, glideTo: 620, attack: 2, decay: 45, dur: 60, gain: 0.08, delay: 18 });
}
function sfxIceCrack() {
  if (!AC || !soundOn) return;
  tone({ type: "triangle", freq: 1950, glideTo: 2700, attack: 1, decay: 42, dur: 55, gain: 0.14, filter: { type: "highpass", freq: 1400 } });
  tone({ type: "sine", freq: 2950, glideTo: 2300, attack: 1, decay: 38, dur: 48, gain: 0.10, delay: 16 });
  noiseBurst({ dur: 38, filterType: "highpass", filterFreq: 4200, gain: 0.13 });
}
function sfxBlockerHit() {
  if (!AC || !soundOn) return;
  tone({ type: "triangle", freq: 150, glideTo: 72, attack: 2, decay: 75, dur: 95, gain: 0.20, filter: { type: "lowpass", freq: 520 } });
  noiseBurst({ dur: 55, filterType: "bandpass", filterFreq: 1400, Q: 1.8, gain: 0.15, delay: 4 });
}
function sfxSpecialCreate() {
  if (!AC || !soundOn) return;
  [659.25, 880, 1318.51].forEach((f, idx) => {
    tone({ type: "triangle", freq: f, attack: 2, decay: 75, dur: 95, gain: 0.13, delay: idx * 34 });
  });
}
function sfxFirework() {
  if (!AC || !soundOn) return;
  tone({ type: "sine", freq: 520, glideTo: 1620, attack: 8, decay: 120, dur: 150, gain: 0.16 });
  noiseBurst({ dur: 150, filterType: "highpass", filterFreq: 2800, gain: 0.14, delay: 110 });
  chord([1046.5, 1318.51, 1567.98], { type: "triangle", attack: 4, decay: 120, dur: 180, gain: 0.11, delay: 115 });
}
function sfxCandyLand() {
  if (!AC || !soundOn) return;
  if (clock - lastLandSfxAt < 55) return;
  lastLandSfxAt = clock;
  tone({ type: "sine", freq: 190, glideTo: 135, attack: 1, decay: 24, dur: 32, gain: 0.045, filter: { type: "lowpass", freq: 600 } });
}
function sfxStarEarn(starIdx) {
  if (!AC || !soundOn) return;
  const f = [783.99, 987.77, 1174.66][clamp((starIdx || 1) - 1, 0, 2)];
  tone({ type: "triangle", freq: f, attack: 3, decay: 130, sustain: 0.18, release: 140, gain: 0.22, dur: 220 });
  tone({ type: "sine", freq: f * 2, attack: 2, decay: 90, dur: 120, gain: 0.10, delay: 28 });
}
function sfxFishSwim() {
  if (!AC || !soundOn) return;
  tone({ type: "sine", freq: 340, glideTo: 840, attack: 4, decay: 95, dur: 120, gain: 0.16 });
  tone({ type: "triangle", freq: 680, glideTo: 520, attack: 2, decay: 65, dur: 85, gain: 0.09, delay: 65 });
}
function haptic(p) { if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} } }

// ============================================================
//  背景音樂 BGM（Suno 生成的循環曲）
//  走 WebAudio 接到 master，讓 iOS Safari 也能控制音量/淡入淡出
//  （HTMLAudio 的 .volume 在 iOS 無效，故不採用 <audio>）。
//  兩軌：lobby＝選單/世界地圖大廳、game＝進入關卡遊玩中。
//  以每幀交叉淡入淡出在兩軌間切換；隨 soundOn/暫停/切後台自動靜音。
//  音檔缺失時靜默降級，完全不影響遊戲。
// ============================================================
const BGM_FILES = { lobby: "audio/bgm_lobby.mp3", game: "audio/bgm_game.mp3" };
const BGM_VOL = 0.34;            // 背景音樂目標音量（壓在音效之下，不蓋過 sfx）
const BGM_FADE = 0.0016;         // 每毫秒音量變化（≈0.6 秒淡入淡出）
const bgm = {
  on: false,                     // 已由使用者手勢啟用（繞過自動播放限制）
  buffers: { lobby: null, game: null },
  fetching: { lobby: false, game: false },
  tracks: { lobby: { gain: null, src: null, vol: 0 }, game: { gain: null, src: null, vol: 0 } },
};
function bgmEnsure() {            // 必須在使用者手勢中呼叫（onDown/handleButton）
  audioInit(); audioResume();
  if (!AC) return;
  bgm.on = true;
  for (const k in bgm.tracks) {
    const tr = bgm.tracks[k];
    if (!tr.gain) { tr.gain = AC.createGain(); tr.gain.gain.value = 0; tr.gain.connect(master); }
  }
  bgmLoad();
  voLoad();
}
// ============================================================
//  連消口白 Voiceover（6 階遞增嗨度 + BGM 自動壓低 + 音階點綴）
// ============================================================
const VO_FILES = { 1: "audio/vo_1.mp3", 2: "audio/vo_2.mp3", 3: "audio/vo_3.mp3", 4: "audio/vo_4.mp3", 5: "audio/vo_5.mp3", 6: "audio/vo_6.mp3", sugar_crush: "audio/vo_sugar_crush.mp3" };
const vo = { buffers: {}, fetching: {}, activeSrc: null, lastTier: 0, lastPlayAt: -9999, duckMs: 0 };
function voLoad() {
  if (!AC || typeof fetch !== "function") return;
  for (const k in VO_FILES) {
    if (vo.buffers[k] || vo.fetching[k]) continue;
    vo.fetching[k] = true;
    fetch(VO_FILES[k])
      .then((r) => { if (!r.ok) throw new Error("vo 404"); return r.arrayBuffer(); })
      .then((ab) => new Promise((res, rej) => AC.decodeAudioData(ab, res, rej)))
      .then((buf) => { vo.buffers[k] = buf; })
      .catch(() => {})
      .then(() => { vo.fetching[k] = false; });
  }
}
function sfxHypeStinger(tier) {
  if (!AC || !soundOn) return;
  const seqs = {
    1: [659.25, 783.99],
    2: [659.25, 783.99, 1046.5],
    3: [783.99, 987.77, 1174.66],
    4: [783.99, 987.77, 1174.66, 1567.98],
    5: [880, 1108.73, 1318.51, 1760],
    6: [1046.5, 1318.51, 1567.98, 2093.0],
  };
  const notes = seqs[clamp(tier, 1, 6)];
  notes.forEach((f, idx) => {
    tone({ type: tier >= 5 ? "sawtooth" : "triangle", freq: f, attack: 3, decay: 95, sustain: 0.15, release: 70, gain: tier >= 4 ? 0.14 : 0.11, dur: 115, delay: idx * 42, filter: { type: "lowpass", freq: 3800 } });
  });
}
function playVoiceCallout(tier) {
  const isSpecialKey = typeof tier === "string";
  const numTier = isSpecialKey ? 6 : clamp(tier, 1, 6);
  const key = isSpecialKey ? tier : numTier;
  if (!soundOn) return;
  if (!isSpecialKey && numTier <= vo.lastTier && (clock - vo.lastPlayAt) < 750) return;
  if (!isSpecialKey) vo.lastTier = numTier;
  vo.lastPlayAt = clock;
  vo.duckMs = isSpecialKey ? 1100 : 950;
  sfxHypeStinger(numTier);
  if (!AC) return;
  const buf = vo.buffers[key];
  if (!buf) return;
  if (vo.activeSrc) {
    try { vo.activeSrc.stop(); } catch (e) {}
    try { vo.activeSrc.disconnect(); } catch (e) {}
    vo.activeSrc = null;
  }
  const src = AC.createBufferSource();
  src.buffer = buf;
  const g = AC.createGain();
  g.gain.value = clamp(0.85 + numTier * 0.05, 0.9, 1.15);
  src.connect(g); g.connect(master);
  src.onended = () => { if (vo.activeSrc === src) vo.activeSrc = null; };
  vo.activeSrc = src;
  try { src.start(); } catch (e) {}
}
function bgmLoad() {
  if (!AC || typeof fetch !== "function") return;
  for (const k in bgm.buffers) {
    if (bgm.buffers[k] || bgm.fetching[k]) continue;
    bgm.fetching[k] = true;
    fetch(BGM_FILES[k])
      .then((r) => { if (!r.ok) throw new Error("bgm 404"); return r.arrayBuffer(); })
      .then((ab) => new Promise((res, rej) => AC.decodeAudioData(ab, res, rej)))
      .then((buf) => { bgm.buffers[k] = buf; })
      .catch(() => {})                                 // 音檔缺失/解碼失敗 → 靜默
      .then(() => { bgm.fetching[k] = false; });
  }
}
function bgmStart(k) {
  const tr = bgm.tracks[k], buf = bgm.buffers[k];
  if (!AC || !buf || tr.src) return;
  const src = AC.createBufferSource();
  src.buffer = buf; src.loop = true; src.connect(tr.gain);
  try { src.start(); } catch (e) { return; }
  tr.src = src;
}
function bgmStop(k) {
  const tr = bgm.tracks[k];
  if (tr.src) { try { tr.src.stop(); } catch (e) {} try { tr.src.disconnect(); } catch (e) {} tr.src = null; }
}
function bgmActiveTrack() { return scene === "game" ? "game" : "lobby"; } // 遊玩中 vs 大廳/選單/過關
function bgmTick(dt) {
  if (!AC || !bgm.on) return;
  if (vo.duckMs > 0) vo.duckMs = Math.max(0, vo.duckMs - dt);
  const active = bgmActiveTrack();
  const audible = soundOn && !paused && !document.hidden;
  const duck = vo.duckMs > 0 ? 0.42 : 1;
  for (const k in bgm.tracks) {
    const tr = bgm.tracks[k]; if (!tr.gain) continue;
    const isActive = (k === active);
    if (isActive && bgm.buffers[k] && !tr.src) bgmStart(k);     // 進入此情境就開始播（暫停時仍保留播放位置）
    const playing = !!tr.src;                                   // 沒來源(音檔未就緒)就別動音量 → 之後載入才會正常淡入
    const target = (isActive && audible && playing) ? BGM_VOL * duck : 0;
    const step = BGM_FADE * dt;
    if (tr.vol < target) tr.vol = Math.min(target, tr.vol + step);
    else if (tr.vol > target) tr.vol = Math.max(target, tr.vol - step);
    tr.gain.gain.value = tr.vol;
    if (!isActive && tr.vol <= 0.0001 && tr.src) bgmStop(k);    // 真的切走且已淡出 → 停掉舊軌省資源
  }
}

// ============================================================
//  遊戲狀態
// ============================================================
let scene = "menu";         // menu | game | help | levelclear | gameover
let busy = false;           // 動畫/解算中 → 不收輸入
let epoch = 0;              // 世代代幣：開新關/重開/回選單時遞增，讓殘留的 async 級聯自我中止
function bumpEpoch() { epoch++; }
let paused = false;
let cells = new Array(N).fill(null);  // 糖果物件或 null
let level = 1, levelScore = 0, runScore = 0, target = 0, levelColors = 5;
let levelTimeTotal = 0, timeLeft = 0;
let lastTickSec = -1;
let runStars = 0, lastWin = false, newBest = false, lastStars = 0;
let swapCells = null;       // 本回合玩家移動的兩格（供特殊糖生成定位）
let hintMove = null, idleTime = 0, hintShown = false;
let timerFreeze = 0;        // 重洗等短暫凍結計時（ms）

// v2：模式 / 目標 / 障礙物 / 道具
let mode = "campaign";      // campaign | endless | run
// 糖果肉鴿 Candy Run 狀態
let run = { active: false, roundIndex: 0, gold: 0, charms: [], consumables: [], bonusMult: 0, shieldUsed: false, rng: 0 };
let roundScore = 0, roundTarget = 0;
let movesLeft = 0, movesTotal = 0;
let bossVariant = null;
let runResult = null;        // null | "cleared" | "failed"
let critNext = false;        // 暴擊糖：下一手 ×3
let moveChips = 0, moveMult = 1, moveCleared = 0;
let lastMoveDelta = 0, lastMoveChips = 0, lastMoveMult = 1;
let shop = null, lastCashOut = null, runPop = null;
let jelly = new Array(N).fill(0);     // 每格果凍層數 0/1/2
let objType = OBJ.SCORE, objGoal = 0; // 主目標類型與其數值目標
let levelCfg = null, levelObjs = [];  // 1,000 關配置與單／雙目標清單
let ingredientGoal = 0, ingredientsCollected = 0, iceBroken = 0, iceInitTotal = 0;
let stoneBroken = 0, stoneInitTotal = 0, chocoBroken = 0, chocoTotal = 0, chocoClearedThisTurn = false;
let lockBroken = 0, lockInitTotal = 0;
let bombsDefused = 0, bombGoal = 0, bombConfig = null;
let colorCollected = new Array(NUM_COLORS_MAX).fill(0);
let conveyors = [], portals = [], portalInMap = {};
let bossRewardText = "";
let mechanicBanner = null;
let levelIntroBanner = null;
let popoCharge = 0;         // 吉祥物「波波糖果雨」充能（0..100）
let sugarCrushActive = false;
let hudBarPulse = 0;
let liveStarsEarned = 0;
let starAnimTimers = [0, 0, 0];
let clearStarsSfxCount = 0;
let mapScroll = 0;          // 世界地圖捲動位移
let boosters = {};          // 本局道具庫存（從 save 複製）
let boosterMode = null;     // 進行中的瞄準型道具：'hammer' | 'color'
let endlessDrain = 1, endlessLevelUps = 0; // 無盡模式：時間流失速率 / 已加速次數
const INGREDIENT = -3;      // 水果糖的 color 標記（不可消除）

// 漸進式特殊糖解鎖開關（僅闖關模式依關數啟用，確保肉鴿與前期體驗不變）
const fishEnabled = () => mode === "campaign" && level >= 31;
const crossEnabled = () => mode === "campaign" && level >= 151;
const supernovaEnabled = () => mode === "campaign" && level >= 351;

// 視覺尺寸
let tile = 48, boardPx = 0, boardX = 0, boardY = 0, lastSpriteTile = -1;
const homeX = (c) => c * tile + tile / 2;
const homeY = (r) => r * tile + tile / 2;

// 糖果物件
function mk(color, special) {
  return { color, special: special || SP.NONE, frozen: 0, ingredient: false, block: null, // block: null|'stone'|'choco'|'wall'
           hp: 1, locked: false, bomb: 0, mystery: false, chameleon: false,
           px: 0, py: 0, scale: 1, sx: 1, sy: 1, rot: 0, alpha: 1, pulse: Math.random() * TAU };
}
function placeHome(i) { const cand = cells[i]; if (cand) { cand.px = homeX(colOf(i)); cand.py = homeY(rowOf(i)); } }

const colorOf = (r, c) => { const cand = cells[idx(r, c)]; return cand ? cand.color : -9; };
function randColor() { return randInt(0, levelColors - 1); }

// ============================================================
//  時間驅動動畫系統
// ============================================================
let clock = 0;              // 動畫時鐘（暫停時不前進）
const tweens = [];
const waiters = [];

function tween(obj, props, dur, ease) {
  ease = ease || Ease.outCubic;
  return new Promise((resolve) => {
    const keys = Object.keys(props).map((p) => ({ p, from: obj[p], to: props[p] }));
    tweens.push({ obj, keys, start: clock, dur: Math.max(1, dur), ease, resolve });
  });
}
function wait(ms) { return new Promise((resolve) => waiters.push({ at: clock + ms, resolve })); }

function updateTweens() {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    const t = clamp01((clock - tw.start) / tw.dur);
    const e = tw.ease(t);
    for (const k of tw.keys) tw.obj[k.p] = k.from + (k.to - k.from) * e;
    if (t >= 1) { tweens.splice(i, 1); tw.resolve(); }
  }
  for (let i = waiters.length - 1; i >= 0; i--) {
    if (clock >= waiters[i].at) { const w = waiters[i]; waiters.splice(i, 1); w.resolve(); }
  }
}

// ============================================================
//  配對偵測
// ============================================================
// 可配對色：存在、非空、非顏色炸彈（無色）、非固定方塊（鎖住的糖果可參與配對解鎖）
function matchable(i) { const cand = cells[i]; return cand && cand.special !== SP.COLORBOMB && !cand.ingredient && !cand.block ? cand.color : null; }
function isBlocker(cand) { return cand && cand.block; }
function isFixed(cand) { return cand && (cand.block || cand.locked); }
// 一般可被「依顏色」處理（彩虹球/消色道具）的普通糖：非方塊、非水果、有真實顏色
function plainColor(cand) { return cand && !cand.block && !cand.ingredient && cand.color >= 0; }

function findMatches() {
  const hRuns = [], vRuns = [];
  for (let r = 0; r < ROWS; r++) {
    let start = 0;
    for (let c = 1; c <= COLS; c++) {
      const prev = matchable(idx(r, start));
      const cur = c < COLS ? matchable(idx(r, c)) : null;
      const same = c < COLS && cur !== null && prev !== null && cur === prev;
      if (!same) {
        const len = c - start;
        if (len >= 3 && prev !== null) { const cs = []; for (let k = start; k < c; k++) cs.push(idx(r, k)); hRuns.push({ orient: "H", color: prev, cells: cs, len }); }
        start = c;
      }
    }
  }
  for (let c = 0; c < COLS; c++) {
    let start = 0;
    for (let r = 1; r <= ROWS; r++) {
      const prev = matchable(idx(start, c));
      const cur = r < ROWS ? matchable(idx(r, c)) : null;
      const same = r < ROWS && cur !== null && prev !== null && cur === prev;
      if (!same) {
        const len = r - start;
        if (len >= 3 && prev !== null) { const cs = []; for (let k = start; k < r; k++) cs.push(idx(k, c)); vRuns.push({ orient: "V", color: prev, cells: cs, len }); }
        start = r;
      }
    }
  }
  // 合併共享格（同色）的 H/V runs → groups
  const groups = [];
  function findShare(run) {
    const found = [];
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi]; if (g.color !== run.color || g._dead) continue;
      for (const ci of run.cells) if (g.cellSet.has(ci)) { found.push(gi); break; }
    }
    return found;
  }
  function addRun(run) {
    const found = findShare(run);
    if (found.length === 0) {
      groups.push({ color: run.color, cellSet: new Set(run.cells),
        hLen: run.orient === "H" ? run.len : 0, vLen: run.orient === "V" ? run.len : 0,
        hRuns: run.orient === "H" ? [run] : [], vRuns: run.orient === "V" ? [run] : [], hasSquare: false });
    } else {
      const g = groups[found[0]];
      for (const ci of run.cells) g.cellSet.add(ci);
      if (run.orient === "H") { g.hLen = Math.max(g.hLen, run.len); g.hRuns.push(run); }
      else { g.vLen = Math.max(g.vLen, run.len); g.vRuns.push(run); }
      for (let k = 1; k < found.length; k++) {
        const g2 = groups[found[k]]; if (g2._dead) continue;
        for (const ci of g2.cellSet) g.cellSet.add(ci);
        g.hLen = Math.max(g.hLen, g2.hLen); g.vLen = Math.max(g.vLen, g2.vLen);
        g.hRuns.push(...g2.hRuns); g.vRuns.push(...g2.vRuns); g.hasSquare = g.hasSquare || g2.hasSquare; g2._dead = true;
      }
    }
  }
  hRuns.forEach(addRun); vRuns.forEach(addRun);

  // Lv 31+：偵測 2×2 同色方塊（糖果小魚）
  if (fishEnabled()) {
    for (let r = 0; r < ROWS - 1; r++) {
      for (let c = 0; c < COLS - 1; c++) {
        const i0 = idx(r, c), i1 = idx(r, c + 1), i2 = idx(r + 1, c), i3 = idx(r + 1, c + 1);
        const col = matchable(i0);
        if (col !== null && matchable(i1) === col && matchable(i2) === col && matchable(i3) === col) {
          const sq = [i0, i1, i2, i3];
          const found = findShare({ color: col, cells: sq });
          if (found.length === 0) {
            groups.push({ color: col, cellSet: new Set(sq), hLen: 2, vLen: 2, hRuns: [], vRuns: [], hasSquare: true });
          } else {
            const g = groups[found[0]];
            for (const ci of sq) g.cellSet.add(ci);
            g.hasSquare = true;
            for (let k = 1; k < found.length; k++) {
              const g2 = groups[found[k]]; if (g2._dead) continue;
              for (const ci of g2.cellSet) g.cellSet.add(ci);
              g.hLen = Math.max(g.hLen, g2.hLen); g.vLen = Math.max(g.vLen, g2.vLen);
              g.hRuns.push(...g2.hRuns); g.vRuns.push(...g2.vRuns); g.hasSquare = g.hasSquare || g2.hasSquare; g2._dead = true;
            }
          }
        }
      }
    }
  }

  const out = [];
  for (const g of groups) {
    if (g._dead) continue;
    let pivot = null;
    if (g.hRuns.length && g.vRuns.length) {
      outer: for (const h of g.hRuns) for (const v of g.vRuns) for (const ci of h.cells) if (v.cells.indexOf(ci) >= 0) { pivot = ci; break outer; }
    }
    out.push({ color: g.color, cells: [...g.cellSet], hLen: g.hLen, vLen: g.vLen, pivot, maxLen: Math.max(g.hLen, g.vLen), hasSquare: !!g.hasSquare });
  }
  return out;
}

// 形狀 → 特殊糖
function mapShapeToSpecial(g) {
  if (supernovaEnabled() && (g.maxLen >= 6 || g.cells.length >= 7)) return SP.SUPERNOVA;
  if (g.maxLen >= 5) return SP.COLORBOMB;
  if (crossEnabled() && ((g.hLen >= 4 && g.vLen >= 3) || (g.vLen >= 4 && g.hLen >= 3))) return SP.CROSS;
  if (g.hLen >= 3 && g.vLen >= 3) return SP.WRAPPED;     // T/L 交叉
  if (g.hLen === 4) return SP.STRIPED_V;                  // 水平4連 → 垂直條紋（清整行）
  if (g.vLen === 4) return SP.STRIPED_H;                  // 垂直4連 → 水平條紋（清整列）
  if (fishEnabled() && g.hasSquare) return SP.FISH;       // 2×2 方塊 → 糖果小魚
  return SP.NONE;
}
// 特殊糖生成位置
function decideSpawn(g, useSwap) {
  if (useSwap && swapCells) {
    for (const sc of swapCells) if (g.cells.indexOf(sc) >= 0) return sc;
  }
  if (g.pivot != null) return g.pivot;
  // 取最長 run 的中段
  const run = (g.hLen >= g.vLen) ? bestRun(g, "H") : bestRun(g, "V");
  if (run) return run[Math.floor(run.length / 2)];
  return g.cells[Math.floor(g.cells.length / 2)];
}
function bestRun(g, orient) {
  // 從 cells 重建最長同列/行連續段
  const byLine = {};
  for (const i of g.cells) {
    const key = orient === "H" ? rowOf(i) : colOf(i);
    (byLine[key] = byLine[key] || []).push(i);
  }
  let best = null;
  for (const k in byLine) {
    const arr = byLine[k].sort((a, b) => a - b);
    if (!best || arr.length > best.length) best = arr;
  }
  return best;
}

// ============================================================
//  特殊糖：爆破幾何 + 連鎖傳播 BFS
// ============================================================
function dominantColor() {
  const cnt = new Array(NUM_COLORS_MAX).fill(0);
  for (let i = 0; i < N; i++) { if (plainColor(cells[i])) cnt[cells[i].color]++; }
  let best = 0; for (let k = 1; k < NUM_COLORS_MAX; k++) if (cnt[k] > cnt[best]) best = k;
  return best;
}
function hasObjType(t) { return levelObjs.some((o) => o.type === t) || objType === t; }
function collectGoalColors() {
  const s = new Set();
  for (const o of levelObjs) if (o.type === OBJ.COLLECT && o.color != null) s.add(o.color);
  return s;
}
function pickFishTargets(count, excludeSet) {
  const scored = [];
  const collectCols = collectGoalColors();
  for (let i = 0; i < N; i++) {
    if (excludeSet && excludeSet.has(i)) continue;
    const cand = cells[i];
    if (!cand || cand.block === "wall") continue;
    let w = 1;
    if (cand.bomb > 0) w += 120 - cand.bomb * 6;
    if (cand.block === "choco") w += 70 + (cand.hp > 1 ? 10 : 0);
    if (cand.locked) w += 60;
    if (jelly[i] > 0) w += 45 + jelly[i] * 8;
    if (cand.frozen > 0) w += 42 + cand.frozen * 8;
    if (cand.block === "stone") w += 36;
    if (rowOf(i) > 0 && cells[idx(rowOf(i) - 1, colOf(i))] && cells[idx(rowOf(i) - 1, colOf(i))].ingredient) w += 55;
    if (!cand.ingredient && !cand.block && collectCols.has(cand.color)) w += 22;
    if (cand.ingredient) w = 0; // 水果本身不能消，改打下方
    if (w > 0) scored.push({ i, w: w + Math.random() * 4 });
  }
  scored.sort((a, b) => b.w - a.w);
  return scored.slice(0, count).map((s) => s.i);
}
function grantSpecialTimeBonus(sec) {
  if (mode !== "campaign" || sec <= 0) return;
  timeLeft = Math.min(levelTimeTotal + 15, timeLeft + sec);
  toast = { txt: "⏱ +" + sec + " 秒！", t: 0 };
}
function computeBlast(i) {
  const cand = cells[i]; const sp = cand.special, r = rowOf(i), c = colOf(i), color = cand.color;
  const out = [];
  if (sp === SP.STRIPED_H) { for (let cc = 0; cc < COLS; cc++) out.push(idx(r, cc)); return { cells: out, power: 1, fx: [{ kind: "beam", orient: "h", r, c, color }] }; }
  if (sp === SP.STRIPED_V) { for (let rr = 0; rr < ROWS; rr++) out.push(idx(rr, c)); return { cells: out, power: 1, fx: [{ kind: "beam", orient: "v", r, c, color }] }; }
  if (sp === SP.WRAPPED) { for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if (inBounds(rr, cc)) out.push(idx(rr, cc)); } return { cells: out, power: 1, fx: [{ kind: "ring", r, c, color }] }; }
  if (sp === SP.COLORBOMB) { const tc = dominantColor(); for (let k = 0; k < N; k++) if (plainColor(cells[k]) && cells[k].color === tc) out.push(k); return { cells: out, power: 1, fx: [{ kind: "bolts", r, c, targets: out.slice(), color: tc }] }; }
  if (sp === SP.FISH) {
    const targets = pickFishTargets(1, new Set([i]));
    const ti = targets.length ? targets[0] : i;
    out.push(ti);
    return { cells: out, power: 1, fx: [{ kind: "fish", r, c, tr: rowOf(ti), tc: colOf(ti), color }] };
  }
  if (sp === SP.CROSS) {
    for (let cc = 0; cc < COLS; cc++) out.push(idx(r, cc));
    for (let rr = 0; rr < ROWS; rr++) if (rr !== r) out.push(idx(rr, c));
    grantSpecialTimeBonus(3);
    return { cells: out, power: 1, fx: [{ kind: "beam", orient: "h", r, c, color }, { kind: "beam", orient: "v", r, c, color }] };
  }
  if (sp === SP.SUPERNOVA) {
    const seen = new Set();
    for (let cc = 0; cc < COLS; cc++) { const k = idx(r, cc); seen.add(k); out.push(k); }
    for (let rr = 0; rr < ROWS; rr++) { const k = idx(rr, c); if (!seen.has(k)) { seen.add(k); out.push(k); } }
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      if (Math.abs(dr) + Math.abs(dc) <= 3 && inBounds(r + dr, c + dc)) {
        const k = idx(r + dr, c + dc); if (!seen.has(k)) { seen.add(k); out.push(k); }
      }
    }
    grantSpecialTimeBonus(5);
    return { cells: out, power: 2, fx: [{ kind: "nova", r, c, color }] };
  }
  return { cells: [i], power: 1, fx: [] };
}
// 回傳 {cleared:Set, activated:Set, fx:[], power:number}
function resolveActivations(seedIdxs, preActivated) {
  const cleared = new Set();
  const activated = new Set(preActivated || []);
  const fx = [];
  const queue = [];
  let maxPower = 1;
  for (const i of seedIdxs) {
    cleared.add(i);
    const cand = cells[i];
    if (cand && cand.special !== SP.NONE && !activated.has(i)) queue.push(i);
  }
  while (queue.length) {
    const i = queue.shift();
    if (activated.has(i)) continue;
    activated.add(i);
    const blast = computeBlast(i);
    if (blast.power && blast.power > maxPower) maxPower = blast.power;
    if (blast.fx && blast.fx.length) fx.push(...blast.fx);
    for (const j of blast.cells) {
      cleared.add(j);
      const cj = cells[j];
      if (cj && cj.special !== SP.NONE && !activated.has(j) && j !== i) queue.push(j);
    }
  }
  return { cleared, activated, fx, power: maxPower };
}

// ============================================================
//  重力 + 補糖（含落下動畫）
// ============================================================
// 純邏輯：重力下沉 + 補新糖，回傳需要落下動畫的 {cand, r} 清單
// 重力＋補糖：固定方塊（block）視為「地板」，不掉落、擋住上方糖果。
// 每欄被固定方塊切成數段；糖果只在「同一段內」下沉，且只有「開口朝棋盤頂」的段會補新糖；
// 被封在方塊下方的段清空後會留洞（null），等方塊破掉重新接通才補。
// 重力＋補糖：固定方塊與鎖定糖果（isFixed）視為「地板」，不掉落、擋住上方糖果。
// 傳送門（portals）在壓實後將入口糖果/水果傳送至出口，再壓實直到穩定。
function compactColumns(moves) {
  for (let c = 0; c < COLS; c++) {
    let segBottom = ROWS - 1;
    while (segBottom >= 0) {
      if (isFixed(cells[idx(segBottom, c)])) { segBottom--; continue; }
      let segTop = segBottom;
      while (segTop - 1 >= 0 && !isFixed(cells[idx(segTop - 1, c)])) segTop--;
      let write = segBottom;
      for (let rr = segBottom; rr >= segTop; rr--) {
        const cell = cells[idx(rr, c)];
        if (cell != null) {
          if (write !== rr) { cells[idx(write, c)] = cell; cells[idx(rr, c)] = null; cell.px = homeX(c); moves.push({ cand: cell, r: write }); }
          write--;
        }
      }
      segBottom = segTop - 1;
    }
  }
}
function applyGravityRefill() {
  const moves = [];
  compactColumns(moves);
  // 傳送門轉移（最多 ROWS 次避免任何迴圈）
  if (portals.length) {
    for (let pass = 0; pass < ROWS; pass++) {
      let warped = false;
      for (const pt of portals) {
        const src = cells[pt.in];
        if (src && !isFixed(src) && cells[pt.out] == null) {
          cells[pt.out] = src;
          cells[pt.in] = null;
          src.px = homeX(colOf(pt.out));
          src.py = homeY(rowOf(pt.out)) - tile * 0.65;
          moves.push({ cand: src, r: rowOf(pt.out) });
          warped = true;
        }
      }
      if (!warped) break;
      compactColumns(moves);
    }
  }
  // 補新糖（僅開口朝棋盤頂且非固定格的空位）
  for (let c = 0; c < COLS; c++) {
    let topOpenEnd = -1;
    for (let r = 0; r < ROWS; r++) {
      if (isFixed(cells[idx(r, c)])) break;
      if (cells[idx(r, c)] == null) topOpenEnd = r;
    }
    if (topOpenEnd >= 0) {
      let above = 1;
      for (let rr = topOpenEnd; rr >= 0; rr--) {
        if (cells[idx(rr, c)] != null) continue;
        const cand = mk(randColor(), SP.NONE);
        cand.px = homeX(c); cand.py = homeY(0) - above * tile;
        cells[idx(rr, c)] = cand; moves.push({ cand, r: rr }); above++;
      }
    }
  }
  return moves;
}
async function collapseAndRefill() {
  const moves = applyGravityRefill();
  const proms = moves.map((m) => fallTo(m.cand, m.r));
  if (proms.length) await Promise.all(proms);
}
function fallTo(cand, r) {
  const ty = homeY(r);
  const dist = Math.abs(ty - cand.py);
  const dur = clamp(120 + dist * 1.1, 130, 420);
  // 落地擠壓
  const depth = clamp(0.10 + (dist / tile) * 0.03, 0.10, 0.26);
  return tween(cand, { py: ty }, dur, Ease.inQuad).then(() => {
    cand.sy = 1 - depth; cand.sx = 1 + depth * 0.6;
    if (scene === "game") sfxCandyLand();
    tween(cand, { sy: 1, sx: 1 }, 170, Ease.outBack2);
  });
}

// 套用清除：果凍減層、冰封吸收/破鄰冰、鎖解鎖、雙層石塊/暗黑巧克力、水果不被消除
function breakIceNeighbors(i) {
  const r = rowOf(i), c = colOf(i);
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let hit = false;
  for (const [dr, dc] of nb) {
    const rr = r + dr, cc = c + dc; if (!inBounds(rr, cc)) continue;
    const k = idx(rr, cc), cand = cells[k];
    if (cand && cand.frozen > 0) {
      cand.frozen = Math.max(0, cand.frozen - 1); iceBroken++; hit = true;
      spawnIce(homeX(cc), homeY(rr));
      if (cand.frozen === 0) spawnObjFlyer(cc, rr, "#8fe7ff");
    }
  }
  return hit;
}
// 真正會被「消掉」的格數（排除水果/冰/固定方塊/未解鎖格）— 給計分/續命用，避免灌水
function countRemovable(set) {
  let n = 0;
  for (const i of set) { const c = cells[i]; if (!c || c.ingredient || c.frozen > 0 || c.block || c.locked) continue; n++; }
  return n;
}
function removeBlocker(i, power) {
  const cand = cells[i]; if (!cand || !cand.block) return false;
  if (cand.block === "wall") return false;       // 牆壁：堅不可摧
  const dmg = power || 1;
  cand.hp = (cand.hp || 1) - dmg;
  if (cand.hp > 0) {
    blockerSpark(homeX(colOf(i)), homeY(rowOf(i)), cand.block);
    cand.scale = 0.85; tween(cand, { scale: 1 }, 180, Ease.outBack2);
    return true;
  }
  const kind = cand.block;
  if (kind === "choco") { chocoBroken++; chocoClearedThisTurn = true; } else stoneBroken++;
  blockerSpark(homeX(colOf(i)), homeY(rowOf(i)), kind);
  spawnObjFlyer(colOf(i), rowOf(i), kind === "choco" ? "#c98548" : "#cfd4df");
  cells[i] = null;
  return true;
}
function damageBlockerNeighbors(i) {
  const r = rowOf(i), c = colOf(i);
  let hit = false;
  for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const rr = r + dr, cc = c + dc; if (!inBounds(rr, cc)) continue;
    if (isBlocker(cells[idx(rr, cc)]) && removeBlocker(idx(rr, cc), 1)) hit = true;
  }
  return hit;
}
function applyCleared(set, power, protectSpawns) {
  const dmg = power || 1;
  const toClear = [];
  const mysteryReveals = [];
  let hitIce = false, hitBlocker = false, hitJelly = false;
  for (const i of set) {
    const cand = cells[i];
    if (!cand) continue;
    if (cand.ingredient) continue;                 // 水果不被消除（要靠掉到底部）
    if (cand.block) { if (removeBlocker(i, dmg)) hitBlocker = true; continue; } // 爆破直接命中固定方塊 → 扣血/破壞
    if (cand.locked) {
      cand.locked = false; lockBroken++; hitBlocker = true;
      blockerSpark(homeX(colOf(i)), homeY(rowOf(i)), "stone");
      spawnObjFlyer(colOf(i), rowOf(i), "#dcb4ff");
      if (dmg < 2) continue;
    }
    if (cand.frozen > 0) {
      const lost = Math.min(cand.frozen, dmg);
      cand.frozen -= lost;
      iceBroken += lost; hitIce = true;
      spawnIce(homeX(colOf(i)), homeY(rowOf(i)));
      if (cand.frozen === 0) spawnObjFlyer(colOf(i), rowOf(i), "#8fe7ff");
      continue;                                    // 冰吸收這次消除，糖留著
    }
    // 包裝糖果二段連爆：第 1 次 3×3 炸裂後先留場蓄勢（wrappedArmed），重力落定後再第 2 次 3×3 引爆
    if (cand.special === SP.WRAPPED && !cand.wrappedArmed && !cand.wrappedSpent && dmg < 2 && !sugarCrushActive && (!protectSpawns || !protectSpawns.has(i))) {
      if (jelly[i] > 0) {
        jelly[i] = Math.max(0, jelly[i] - dmg); hitJelly = true;
        spawnObjFlyer(colOf(i), rowOf(i), "#d49bff");
      }
      cand.wrappedArmed = true; cand.scale = 1.22; cand.alpha = 1; cand.sx = 1; cand.sy = 1; cand.rot = 0;
      spawnBurst(homeX(colOf(i)), homeY(rowOf(i)), cand.color);
      continue;
    }
    toClear.push(i);
  }
  for (const i of toClear) {
    if (breakIceNeighbors(i)) hitIce = true;
    if (damageBlockerNeighbors(i)) hitBlocker = true;
  }
  const collectTargetColors = new Set(levelObjs.filter((o) => o.type === OBJ.COLLECT).map((o) => o.color));
  for (const i of toClear) {
    const cand = cells[i];
    if (jelly[i] > 0) {
      jelly[i] = Math.max(0, jelly[i] - dmg); hitJelly = true;
      spawnObjFlyer(colOf(i), rowOf(i), "#d49bff");
    }
    if (cand) {
      if (cand.color >= 0 && cand.color < NUM_COLORS_MAX) {
        colorCollected[cand.color]++;
        if (collectTargetColors.has(cand.color) && CANDY[cand.color]) spawnObjFlyer(colOf(i), rowOf(i), CANDY[cand.color].light);
      }
      if (cand.bomb > 0) { bombsDefused++; hitBlocker = true; spawnObjFlyer(colOf(i), rowOf(i), "#ffd34d"); }
      if (cand.mystery && (!protectSpawns || !protectSpawns.has(i))) mysteryReveals.push({ i, color: cand.color >= 0 ? cand.color : randColor() });
    }
    cells[i] = null;
  }
  if (hitJelly) sfxJelly();
  if (hitIce) sfxIceCrack();
  if (hitBlocker) sfxBlockerHit();
  updateLiveStars();
  // 驚喜禮盒：65% 開出隨機特殊糖、35% 變成小障礙（或加時/普通糖）
  for (const mr of mysteryReveals) {
    const roll = Math.random();
    if (roll < 0.65) {
      const spPool = [SP.STRIPED_H, SP.STRIPED_V, SP.WRAPPED];
      if (fishEnabled()) spPool.push(SP.FISH);
      const nc = mk(mr.color, choice(spPool));
      cells[mr.i] = nc; placeHome(mr.i); nc.scale = 0.2; tween(nc, { scale: 1 }, 260, Ease.outBack2);
    } else if (roll < 0.85) {
      const nc = mk(mr.color, SP.NONE); nc.frozen = 1;
      cells[mr.i] = nc; placeHome(mr.i); nc.scale = 0.3; tween(nc, { scale: 1 }, 240, Ease.outBack2);
    } else {
      const nc = mk(0, SP.NONE); nc.block = "stone"; nc.hp = 1;
      cells[mr.i] = nc; placeHome(mr.i); nc.scale = 0.3; tween(nc, { scale: 1 }, 240, Ease.outBack2);
    }
  }
}
// 巧克力擴散：每個未被清的回合，挑一顆相鄰普通糖變成巧克力
function spreadChocolate() {
  const cand = [];
  for (let i = 0; i < N; i++) {
    if (!cells[i] || cells[i].block !== "choco") continue;
    const r = rowOf(i), c = colOf(i);
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc; if (!inBounds(rr, cc)) continue;
      const k = idx(rr, cc), nb = cells[k];
      if (nb && !nb.block && !nb.ingredient && !nb.locked && nb.bomb <= 0 && nb.special === SP.NONE) cand.push(k);
    }
  }
  if (!cand.length) return;
  const k = choice(cand);
  cells[k] = mk(0, SP.NONE); cells[k].block = "choco"; placeHome(k);
  cells[k].scale = 0.3; tween(cells[k], { scale: 1 }, 260, Ease.outBack2);
  blockerSpark(homeX(colOf(k)), homeY(rowOf(k)), "choco");
  chocoTotal++;
  toast = { txt: "巧克力擴散！", t: 0 };
}
function stoneRemaining() { let n = 0; for (let i = 0; i < N; i++) if (cells[i] && cells[i].block === "stone") n++; return n; }
function chocoRemaining() { let n = 0; for (let i = 0; i < N; i++) if (cells[i] && cells[i].block === "choco") n++; return n; }
function lockRemaining() { let n = 0; for (let i = 0; i < N; i++) if (cells[i] && cells[i].locked) n++; return n; }
function bombRemaining() { let n = 0; for (let i = 0; i < N; i++) if (cells[i] && cells[i].bomb > 0) n++; return n; }
// 收集掉到底部的水果
function collectBottomIngredients() {
  let n = 0;
  for (let c = 0; c < COLS; c++) {
    const i = idx(ROWS - 1, c), cand = cells[i];
    if (cand && cand.ingredient) {
      spawnBurst(homeX(c), homeY(ROWS - 1), 0); spawnBurst(homeX(c), homeY(ROWS - 1), 3);
      spawnObjFlyer(c, ROWS - 1, "#ff7d96");
      floaters.push({ x: homeX(c), y: homeY(ROWS - 1), vy: -0.9 * tile, txt: "🍒", t: 0, dur: 700, color: "#fff", size: 26 });
      cells[i] = null; ingredientsCollected++; n++;
      sfxPop(2);
    }
  }
  return n;
}
async function collapseRefillCollect(ep) {
  await collapseAndRefill();
  if (ep != null && ep !== epoch) return;
  while (collectBottomIngredients() > 0) {
    await collapseAndRefill();
    if (ep != null && ep !== epoch) return;
  }
}

// ============================================================
//  計分 / 浮動文字 / 橫幅
// ============================================================
function updateLiveStars() {
  if (mode !== "campaign") return;
  let prog = 0;
  if (levelObjs && levelObjs.length > 1) {
    let sum = 0;
    for (const o of levelObjs) { const [c, g] = singleObjProgress(o); sum += clamp01(c / (g || 1)); }
    prog = sum / levelObjs.length;
  } else {
    const [c, g] = objProgress();
    prog = clamp01(c / (g || 1));
  }
  const next = prog >= 1.0 ? 3 : prog >= 0.78 ? 2 : prog >= 0.45 ? 1 : 0;
  if (next > liveStarsEarned) {
    for (let s = liveStarsEarned; s < next; s++) {
      starAnimTimers[s] = 520;
      sfxStarEarn(s + 1);
      if (boardPx > 0) {
        const th = [0.45, 0.78, 1.0][s];
        const sx = boardX + boardPx * th - boardX, sy = SAFE.top + 40 - boardY;
        spawnBurst(sx, sy, 2);
      }
    }
    liveStarsEarned = next;
  }
}
function addScore(amount, cx, cy, depth) {
  if (mode === "run") return;   // 肉鴿走甜度×倍率，不用 levelScore/舊式飛分
  levelScore += amount;
  updateLiveStars();
  floaters.push({ x: cx, y: cy, vy: -0.9 * tile, txt: "+" + amount, t: 0, dur: 700,
    color: depth >= 5 ? "#FF6A3D" : depth >= 3 ? "#FFD23E" : "#ffffff",
    size: 18 + Math.min(depth, 6) * 3 });
}
function showBanner(depth, streak) {
  const word = BANNER_WORDS[Math.min(depth, 7)] || BANNER_WORDS[7];
  banner = { word, t: 0, depth, streak: streak || 0 };
}
let comboStreak = 0, lastClearAt = -9999;
function triggerHypeCallout(c, clearedCount) {
  if (c === 1) {
    if (clock - lastClearAt <= 4500) comboStreak++;
    else comboStreak = 1;
    lastClearAt = clock;
  }
  const cTier = c >= 2 ? clamp(c - 1, 1, 6) : 0;
  const sTier = comboStreak >= 18 ? 6 : comboStreak >= 14 ? 5 : comboStreak >= 10 ? 4 : comboStreak >= 7 ? 3 : comboStreak >= 5 ? 2 : comboStreak >= 3 ? 1 : 0;
  const cnt = clearedCount || 0;
  const bTier = cnt >= 30 ? 6 : cnt >= 22 ? 5 : cnt >= 16 ? 4 : cnt >= 12 ? 3 : cnt >= 8 ? 2 : cnt >= 6 ? 1 : 0;
  const hitStreakMilestone = c === 1 && (comboStreak === 3 || comboStreak === 5 || comboStreak === 7 || comboStreak === 10 || comboStreak === 14 || comboStreak >= 18);
  let tier = Math.max(cTier, bTier, hitStreakMilestone ? sTier : 0);
  if (c >= 2 && sTier >= 3 && tier > 0) tier = Math.min(6, tier + 1);
  if (tier >= 1) {
    showBanner(tier + 1, comboStreak);
    playVoiceCallout(tier);
  }
}

// ============================================================
//  糖果肉鴿：甜度 × 倍率 計分層 + 護身符事件匯流排
// ============================================================
function addChips(n) { if (typeof n === "number" && isFinite(n)) moveChips += n; }
function addMult(n) { if (typeof n === "number" && isFinite(n)) moveMult += n; }
function mulMult(n) { if (typeof n === "number" && isFinite(n) && n >= 0) moveMult *= n; }
const charmCtx = { addChips, addMult, mulMult, get chips() { return moveChips; }, get mult() { return moveMult; } };
function charmEmit(event, ev) {
  for (const c of run.charms) {
    const def = CHARMS[c.id]; const h = def && def.on && def.on[event];
    if (h) h(charmCtx, ev || {});
  }
}
function runMoveBegin() {
  moveChips = 0; moveMult = 1; moveCleared = 0;
  if (run.bonusMult) moveMult += run.bonusMult;          // 貪吃等本關累積倍率
  if (critNext) { moveMult *= 3; critNext = false; }     // 暴擊糖
  charmEmit("moveStart", {});
}
// 一次級聯層結算：累進甜度 + 廣播護身符事件
function runScoreEvent(clearedSet, activated, depth) {
  const counts = {};
  let removable = 0, chipCount = 0;
  for (const i of clearedSet) {
    const cand = cells[i]; if (!cand) continue;
    if (cand.ingredient || cand.block || cand.frozen) continue;   // 水果/方塊/冰不算被消
    removable++;
    const col = cand.color;
    if (col != null && col !== COLORLESS && !(bossVariant === "yellow_mute" && col === 2)) counts[col] = (counts[col] || 0) + 1;
    if (!(bossVariant === "yellow_mute" && col === 2)) chipCount++;   // 黃糖封印：清掉但完全不計分
  }
  moveCleared += removable;
  addChips(chipCount * CHIP_BASE);
  for (const i of (activated || [])) {
    const sp = cells[i] ? cells[i].special : SP.NONE;
    if (sp && SPECIAL_CHIP[sp]) { addChips(SPECIAL_CHIP[sp]); charmEmit("specialActivated", { special: sp, idx: i }); }
  }
  for (const col in counts) charmEmit("candyCleared", { color: +col, count: counts[col] });
  charmEmit("cascade", { depth: depth });
}
// 一手（一次 swap 觸發的整段級聯）收尾：提交該手得分
function runFinishTurn() {
  charmEmit("moveResolved", {});
  const delta = Math.round(moveChips * moveMult);
  roundScore += delta;
  lastMoveDelta = delta; lastMoveChips = moveChips; lastMoveMult = moveMult;
  runPop = { chips: moveChips, mult: moveMult, delta: delta, born: clock };
  moveChips = 0; moveMult = 1;
  movesLeft = Math.max(0, movesLeft - 1);
  if (roundScore >= roundTarget) { runRoundCleared(); return; }
  if (movesLeft <= 0) {
    if (hasCharm("frost_shield") && !run.shieldUsed) { run.shieldUsed = true; movesLeft = 3; toast = { txt: "糖霜護盾！續 3 步", t: 0 }; }
    else { runRoundFailed(); return; }
  }
  if (!hasAnyValidMove()) reshuffle();
  hintMove = firstValidMove();
}
// ============================================================
//  糖果肉鴿：回合結算 / 金幣經濟 / 糖果鋪
// ============================================================
function runCashOut() {
  const chapter = Math.floor(run.roundIndex / 3) + 1;
  const cfg = RUN_ROUNDS[run.roundIndex];
  const base = 3 + chapter + (cfg.boss ? 3 : 0);
  const leftover = cfg.boss ? Math.min(Math.floor(timeLeft / 10), 5) : Math.min(movesLeft, 5);
  const intRate = hasCharm("interest") ? 2 : 1;
  const intCap = hasCharm("interest") ? 10 : 5;
  const interest = Math.min(Math.floor(run.gold / 5) * intRate, intCap);
  const total = base + leftover + interest;
  run.gold += total;
  lastCashOut = { base, leftover, interest, total, chapter };
}
function persistRunBest() {
  save.runBestRound = Math.max(save.runBestRound || 0, run.roundIndex + 1);
  if (runResult === "cleared" && run.roundIndex >= RUN_ROUNDS.length - 1) save.runsWon = (save.runsWon || 0) + 1;
  persist();
}
function runRoundCleared() {
  bumpEpoch();                 // 中止任何殘留級聯/補糖 async
  runResult = "cleared";
  runCashOut();
  if (run.roundIndex >= RUN_ROUNDS.length - 1) { run.active = false; persistRunBest(); scene = "run_clear"; }
  else { openShop(); persistRunBest(); scene = "shop"; }
}
function runRoundFailed() {
  bumpEpoch();                 // 中止任何殘留級聯/補糖 async
  runResult = "failed";
  run.active = false;
  persistRunBest();
  scene = "run_over";
}
function runAdvance() {
  const next = run.roundIndex + 1;
  if (next >= RUN_ROUNDS.length) { run.active = false; scene = "run_clear"; return; }
  startRunRound(next);
}
// Boss 變體（資料驅動）：shrink 縮成 6 欄、yellow_mute 在計分處處理
function applyBossVariant() {
  if (bossVariant === "shrink") {
    for (let r = 0; r < ROWS; r++) for (const c of [0, COLS - 1]) {
      const i = idx(r, c); let cand = cells[i];
      if (!cand) { cand = mk(0, SP.NONE); cells[i] = cand; placeHome(i); }
      cand.special = SP.NONE; cand.frozen = false; cand.ingredient = false; cand.block = "wall";
    }
  }
}
// ---- 糖果鋪 ----
function runRand() { run.rng = (run.rng * 1103515245 + 12345) & 0x7fffffff; return run.rng / 0x80000000; }
function pickWeighted(pool) {
  const w = { common: 60, uncommon: 30, rare: 10 };
  let total = 0; for (const it of pool) total += (w[it.rarity] || 30);
  let r = runRand() * total;
  for (const it of pool) { r -= (w[it.rarity] || 30); if (r <= 0) return it; }
  return pool[pool.length - 1];
}
function rollShopOffers() {
  const ownedIds = new Set(run.charms.map((c) => c.id));
  const charmPool = Object.keys(CHARMS).filter((id) => !ownedIds.has(id)).map((id) => ({ id, rarity: CHARMS[id].rarity }));
  const offers = []; const taken = new Set();
  for (let k = 0; k < 2; k++) {
    const avail = charmPool.filter((c) => !taken.has(c.id));
    if (!avail.length) break;
    const pick = pickWeighted(avail); taken.add(pick.id);
    offers.push({ kind: "charm", id: pick.id, price: CHARMS[pick.id].price, sold: false });
  }
  const tonicIds = Object.keys(TONICS);
  const tid = tonicIds[Math.floor(runRand() * tonicIds.length)];
  offers.push({ kind: "tonic", id: tid, price: TONICS[tid].price, sold: false });
  return offers;
}
function openShop() { shop = { offers: rollShopOffers(), rerollCost: 2, rerolls: 0 }; }
function buyShopItem(i) {
  if (scene !== "shop" || !shop) return false;
  const o = shop.offers[i]; if (!o || o.sold) return false;
  if (run.gold < o.price) return false;
  if (o.kind === "charm") { if (run.charms.length >= CHARM_CAP) return false; run.charms.push({ id: o.id }); }
  else { if (run.consumables.length >= TONIC_CAP) return false; run.consumables.push({ id: o.id }); }
  run.gold -= o.price; o.sold = true; return true;
}
function rerollShop() {
  if (scene !== "shop" || !shop) return false;
  if (run.gold < shop.rerollCost) return false;
  run.gold -= shop.rerollCost; shop.offers = rollShopOffers(); shop.rerollCost += 2; shop.rerolls++;
  return true;
}
function shopContinue() { if (scene === "shop") runAdvance(); }

// ============================================================
//  戰術糖（一次性消耗品）
// ============================================================
function hasTonic(id) { return run.consumables.some((c) => c.id === id); }
function addTonic(id) { if (run.consumables.length < TONIC_CAP && TONICS[id]) { run.consumables.push({ id }); return true; } return false; }
function useTonic(i) {
  if (mode !== "run") return false;
  if (i < 0 || i >= run.consumables.length) return false;
  const id = run.consumables[i].id; if (!TONICS[id]) return false;
  let consumed = true;
  if (id === "addmoves") movesLeft += 3;
  else if (id === "crit") critNext = true;
  else if (id === "rainbow") consumed = spawnRainbow();
  else if (id === "recolor") consumed = recolorBoard();
  else consumed = false;
  if (consumed) run.consumables.splice(i, 1);
  return consumed;
}
function spawnRainbow() {
  const plain = (cand) => cand && cand.special === SP.NONE && !cand.block && !cand.ingredient && !cand.frozen;
  const order = [idx(3, 3), idx(3, 4), idx(4, 3), idx(4, 4), idx(2, 3), idx(5, 4)];
  for (const i of order) { if (plain(cells[i])) { cells[i].special = SP.COLORBOMB; cells[i].color = COLORLESS; return true; } }
  for (let i = 0; i < N; i++) { if (plain(cells[i])) { cells[i].special = SP.COLORBOMB; cells[i].color = COLORLESS; return true; } }
  return false;
}
function recolorBoard() {
  const src = dominantColor();
  if (src == null || src < 0) return false;
  let dst = (src + 1) % Math.max(1, levelColors); if (dst === src) dst = (src + 2) % Math.max(1, levelColors);
  let changed = 0;
  for (let i = 0; i < N; i++) { const cand = cells[i]; if (cand && cand.special === SP.NONE && !cand.block && !cand.ingredient && !cand.frozen && cand.color === src) { cand.color = dst; changed++; } }
  if (!changed) return false;
  runFreeResolve();
  return true;
}
// 戰術糖造成的盤面變動：跑一次級聯計分，但不消耗步數
async function runFreeResolve() {
  if (busy) return;
  busy = true; const ep = epoch;
  runMoveBegin();
  await runCascadeLoop(1, ep);
  if (ep !== epoch) return;
  charmEmit("moveResolved", {});
  const delta = Math.round(moveChips * moveMult);
  roundScore += delta; lastMoveDelta = delta; lastMoveChips = moveChips; lastMoveMult = moveMult;
  runPop = { chips: moveChips, mult: moveMult, delta: delta, born: clock };
  moveChips = 0; moveMult = 1;
  if (roundScore >= roundTarget) { runRoundCleared(); return; }   // 進商店：保持 busy，runRoundCleared 已 bumpEpoch
  busy = false; idleTime = 0;
  if (!hasAnyValidMove()) reshuffle();
  hintMove = firstValidMove();
}

// ============================================================
//  主要回合流程
// ============================================================
async function attemptSwap(ia, ib) {
  if (busy || scene !== "game" || paused) return;
  if (!isAdjacent(ia, ib)) return;
  if (!cells[ia] || !cells[ib]) return;
  if (isFixed(cells[ia]) || isFixed(cells[ib])) { sfxInvalid(); selIdx = -1; return; } // 固定方塊/鎖定糖果不能移動
  const ep = epoch;                 // 捕捉世代；任何 await 後若世代改變即放棄（盤面已被重置）
  chocoClearedThisTurn = false; vo.lastTier = 0;
  busy = true; selIdx = -1; hintMove = null; hintShown = false; idleTime = 0;
  const A = cells[ia], B = cells[ib];
  const ax = homeX(colOf(ia)), ay = homeY(rowOf(ia));
  const bx = homeX(colOf(ib)), by = homeY(rowOf(ib));
  sfxTap();
  await Promise.all([
    tween(A, { px: bx, py: by }, 160, Ease.outCubic),
    tween(B, { px: ax, py: ay }, 160, Ease.outCubic),
  ]);
  if (ep !== epoch) return;
  cells[ia] = B; cells[ib] = A;
  swapCells = [ia, ib];

  const combo = detectSpecialCombo(ia, ib);
  if (combo) {
    if (mode === "run") runMoveBegin();
    await resolveCombo(ia, ib, ep);
    if (ep !== epoch) return;
    await collapseRefillCollect(ep);
    if (ep !== epoch) return;
    await runCascadeLoop(2, ep);
    if (ep !== epoch) return;
    finishTurn(ep);
    return;
  }
  const groups = findMatches();
  const involves = groups.some((g) => g.cells.indexOf(ia) >= 0 || g.cells.indexOf(ib) >= 0);
  if (groups.length > 0 && involves) {
    if (mode === "run") runMoveBegin();
    await runCascadeLoop(1, ep);
    if (ep !== epoch) return;
    finishTurn(ep);
  } else {
    // 還原
    sfxInvalid();
    cells[ia] = A; cells[ib] = B; swapCells = null;
    await Promise.all([
      tween(A, { px: ax, py: ay }, 220, Ease.outBack2),
      tween(B, { px: bx, py: by }, 220, Ease.outBack2),
    ]);
    if (ep !== epoch) return;
    busy = false; idleTime = 0;
  }
}

async function detonateArmedWrapped(armedIdxs, c, ep) {
  const bigCenters = [];
  for (const k of armedIdxs) {
    if (cells[k]) {
      cells[k].wrappedArmed = false; cells[k].wrappedSpent = true;
      if (cells[k].wrappedBig) { cells[k].wrappedBig = false; bigCenters.push(k); }
    }
  }
  await wait(90);
  if (ep != null && ep !== epoch) return;
  const seed = [...armedIdxs];
  const extraRingFx = [];
  for (const k of bigCenters) {
    const r = rowOf(k), col = colOf(k), colIdx = cells[k] ? cells[k].color : 0;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      if (inBounds(r + dr, col + dc)) seed.push(idx(r + dr, col + dc));
    }
    extraRingFx.push({ kind: "ring", r, c: col, color: colIdx, big: true });
  }
  const res = resolveActivations(seed, bigCenters.length ? new Set(bigCenters) : undefined);
  if (extraRingFx.length) res.fx.push(...extraRingFx);
  const removed = countRemovable(res.cleared);
  let gained = Math.round(removed * BASE_CANDY * cascadeMult(c)) + bigCenters.length * 900;
  for (const i of res.activated) { const sp = cells[i] ? cells[i].special : SP.NONE; gained += ACTIVATE_BONUS[sp] || 0; }
  let sx = 0, sy = 0; for (const i of res.cleared) { sx += homeX(colOf(i)); sy += homeY(rowOf(i)); }
  addScore(gained, sx / (res.cleared.size || 1), sy / (res.cleared.size || 1), c);
  addEndlessTime(removed);
  addPopoCharge(removed, res.activated.size);
  if (mode === "run") runScoreEvent(res.cleared, res.activated, c);
  playFX(res.fx);
  sfxWrapped();
  sfxPop(c, removed);
  haptic([0, 35, 30, 35]);
  triggerHypeCallout(c, removed);
  addShake(bigCenters.length ? 12 : 8, 260);
  await animatePops(res.cleared);
  if (ep != null && ep !== epoch) return;
  applyCleared(res.cleared, res.power);
  await collapseRefillCollect(ep);
}

async function runCascadeLoop(startC, ep) {
  let c = startC;
  while (true) {
    const groups = findMatches();
    if (groups.length > 0) {
      await processMatchGroups(groups, c, ep);
      if (ep !== epoch) return;
      await collapseRefillCollect(ep);
      if (ep !== epoch) return;
      if (c === 1) swapCells = null; // 僅首層使用交換定位
      c++;
      continue;
    }
    const armedIdxs = [];
    for (let k = 0; k < N; k++) if (cells[k] && cells[k].wrappedArmed) armedIdxs.push(k);
    if (armedIdxs.length > 0) {
      await detonateArmedWrapped(armedIdxs, c, ep);
      if (ep !== epoch) return;
      c++;
      continue;
    }
    break;
  }
  swapCells = null;
}

async function processMatchGroups(groups, c, ep) {
  // 生成特殊糖
  const spawns = [];
  for (const g of groups) {
    const sp = mapShapeToSpecial(g);
    if (sp !== SP.NONE) spawns.push({ idx: decideSpawn(g, c === 1), special: sp, color: g.color });
  }
  const trigger = new Set();
  for (const g of groups) for (const i of g.cells) trigger.add(i);
  const res = resolveActivations([...trigger]);
  const cleared = res.cleared;
  for (const s of spawns) cleared.delete(s.idx);

  // 計分（只算真正消掉的格，排除吸收的冰/水果）
  const removed = countRemovable(cleared);
  let gained = Math.round(removed * BASE_CANDY * cascadeMult(c));
  for (const s of spawns) gained += CREATE_BONUS[s.special] || 0;
  for (const i of res.activated) { const sp = cells[i] ? cells[i].special : SP.NONE; gained += ACTIVATE_BONUS[sp] || 0; }
  // 質心
  let sx = 0, sy = 0; for (const i of cleared) { sx += homeX(colOf(i)); sy += homeY(rowOf(i)); }
  const n = cleared.size || 1;
  addScore(gained, sx / n, sy / n, c);
  addEndlessTime(removed);   // 無盡模式：消除續命
  addPopoCharge(removed, res.activated.size);
  if (mode === "run") runScoreEvent(cleared, res.activated, c);   // 肉鴿：甜度×倍率計分

  // FX + 音效 + 觸覺
  playFX(res.fx);
  sfxPop(c, removed);
  if (spawns.length > 0) sfxSpecialCreate();
  if (res.fx.some((f) => f.kind === "beam")) sfxStriped();
  if (res.fx.some((f) => f.kind === "ring")) sfxWrapped();
  if (res.fx.some((f) => f.kind === "fish")) sfxFishSwim();
  if (res.fx.some((f) => f.kind === "bolts" || f.kind === "nova")) { sfxBomb(); sfxZap(); }
  const big = cleared.size;
  if (res.fx.length) haptic(res.fx.some((f) => f.kind === "bolts" || f.kind === "nova") ? [0, 40, 30, 60] : res.fx.some((f) => f.kind === "ring") ? [0, 30, 40, 30] : 25);
  else if (big >= 4) haptic(15);
  triggerHypeCallout(c, removed);
  addShake(2 + (c - 1) * 1.4 + (res.fx.some((f) => f.kind === "bolts" || f.kind === "nova") ? 10 : res.fx.some((f) => f.kind === "ring") ? 6 : res.fx.some((f) => f.kind === "beam") ? 3 : 0), 180 + c * 40);

  await animatePops(cleared);
  if (ep != null && ep !== epoch) return;   // 世代已換（重開/回選單），勿動新盤面

  // 套用：清除（含果凍/冰/水果/鎖/炸彈/禮盒處理）+ 放置特殊糖
  const spawnSet = new Set(spawns.map((s) => s.idx));
  applyCleared(cleared, res.power, spawnSet);
  for (const s of spawns) {
    let cand = cells[s.idx];
    if (!cand) { cand = mk(s.color, SP.NONE); cells[s.idx] = cand; placeHome(s.idx); }
    cand.special = s.special;
    cand.wrappedArmed = false; cand.wrappedSpent = false;
    cand.color = s.special === SP.COLORBOMB ? COLORLESS : s.color;
    cand.scale = 0.2; cand.alpha = 1;
    tween(cand, { scale: 1 }, 260, Ease.outBack2);
  }
}

async function animatePops(clearedSet) {
  const arr = [...clearedSet];
  for (const i of arr) {
    const cand = cells[i]; if (!cand) continue;
    if (cand.ingredient) continue;                          // 水果不被消除
    if (cand.block) { if (cand.block !== "wall" && (cand.hp || 1) <= 1) tween(cand, { scale: 0, alpha: 0 }, 150, Ease.inCubic); continue; } // 方塊縮小消失
    if (cand.frozen > 0 || cand.locked) {                    // 冰/鎖被打到：閃一下不消失
      tween(cand, { scale: 1.12 }, 80, Ease.outCubic).then(() => { if (cells[i] === cand) tween(cand, { scale: 1 }, 120, Ease.outBack2); });
      continue;
    }
    if (cand.special === SP.WRAPPED && !cand.wrappedArmed && !cand.wrappedSpent && !sugarCrushActive) {
      tween(cand, { scale: 1.24, sx: 1.12, sy: 0.9 }, 85, Ease.outCubic).then(() => {
        if (cells[i] === cand) tween(cand, { scale: 1.06, sx: 1, sy: 1 }, 100, Ease.outBack2);
      });
      continue;
    }
    spawnBurst(homeX(colOf(i)), homeY(rowOf(i)), cand.color);
    if (effects.length < 48) effects.push({ kind: "pop", r: rowOf(i), c: colOf(i), color: cand.color, t: 0, dur: 300 });   // 上限避免大連鎖時每幀過多漸層
    cand.sx = 1; cand.sy = 1;
    tween(cand, { scale: 1.16, sx: 1.18, sy: 0.84 }, 70, Ease.outCubic).then(() => {        // 先壓扁(果凍擠壓)
      if (cells[i] === cand) tween(cand, { scale: 0, alpha: 0, sx: 1.35, sy: 1.35, rot: rand(-0.4, 0.4) }, 130, Ease.inCubic);  // 再噴散
    });
  }
  await wait(200);
}

// ---------- 特殊糖組合 ----------
function isBomb(s) { return s === SP.COLORBOMB; }
function isStriped(s) { return s === SP.STRIPED_H || s === SP.STRIPED_V; }
function isWrapped(s) { return s === SP.WRAPPED; }
function isFish(s) { return s === SP.FISH; }
function isCross(s) { return s === SP.CROSS; }
function isNova(s) { return s === SP.SUPERNOVA; }
function detectSpecialCombo(ia, ib) {
  const A = cells[ia], B = cells[ib]; if (!A || !B) return false;
  if (isBomb(A.special) || isBomb(B.special) || isNova(A.special) || isNova(B.special)) return true;
  if (A.special !== SP.NONE && B.special !== SP.NONE) return true; // 兩特殊
  return false;
}

async function resolveCombo(ia, ib, ep) {
  const A = cells[ia], B = cells[ib];
  const pr = rowOf(ib), pc = colOf(ib); // 以手指放開處 ib 為中心
  const cleared = new Set();
  const pre = new Set([ia, ib]);
  let comboBonus = 0;
  let comboPower = 1;
  let skipActivateBonus = false;
  const extraFx = [];
  const addRow = (r) => { for (let c = 0; c < COLS; c++) cleared.add(idx(r, c)); };
  const addCol = (c) => { for (let r = 0; r < ROWS; r++) cleared.add(idx(r, c)); };
  const add3 = (r, c) => { for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (inBounds(r + dr, c + dc)) cleared.add(idx(r + dr, c + dc)); };
  const addDiag = (r, c) => {
    for (let d = -7; d <= 7; d++) {
      if (inBounds(r + d, c + d)) cleared.add(idx(r + d, c + d));
      if (inBounds(r + d, c - d)) cleared.add(idx(r + d, c - d));
    }
  };
  const transform = [];

  const sa = A.special, sb = B.special;
  A.wrappedSpent = true; B.wrappedSpent = true;
  // 特殊糖合體前搖：聚合放大蓄能
  sfxSpecialCreate();
  const isGiantSW = (isStriped(sa) && isWrapped(sb)) || (isWrapped(sa) && isStriped(sb));
  const windScale = isGiantSW ? 1.85 : 1.45;
  await Promise.all([
    tween(A, { px: homeX(pc), py: homeY(pr), scale: windScale }, 110, Ease.outBack2),
    tween(B, { px: homeX(pc), py: homeY(pr), scale: windScale }, 110, Ease.outBack2),
  ]);
  if (ep != null && ep !== epoch) return;
  const bombIdx = isBomb(sa) ? ia : ib;   // 顏色炸彈所在格（轉化型組合要壓制它、放行夥伴）
  if ((isBomb(sa) && isBomb(sb)) || (isNova(sa) && isNova(sb)) || (isNova(sa) && isBomb(sb)) || (isBomb(sa) && isNova(sb))) {
    for (let i = 0; i < N; i++) cleared.add(i);
    comboBonus = (isNova(sa) || isNova(sb)) ? 7500 : 5000;
    comboPower = 2;
    skipActivateBonus = true;
    extraFx.push({ kind: "nova", r: pr, c: pc, color: 2 });
  } else if (isNova(sa) || isNova(sb)) {
    const partner = isNova(sa) ? B : A;
    for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) {
      if (Math.abs(dr) + Math.abs(dc) <= 4 && inBounds(pr + dr, pc + dc)) cleared.add(idx(pr + dr, pc + dc));
    }
    addRow(pr); addCol(pc);
    if (partner.color >= 0) {
      for (let i = 0; i < N; i++) if (plainColor(cells[i]) && cells[i].color === partner.color) cleared.add(i);
    }
    comboPower = 2;
    comboBonus = 3600;
    grantSpecialTimeBonus(6);
    extraFx.push({ kind: "nova", r: pr, c: pc, color: partner.color >= 0 ? partner.color : 0 });
  } else if (isBomb(sa) || isBomb(sb)) {
    const partner = isBomb(sa) ? B : A;
    const tc = partner.color;
    if (isStriped(partner.special)) {
      for (let i = 0; i < N; i++) if (plainColor(cells[i]) && cells[i].color === tc) { cells[i].special = Math.random() < 0.5 ? SP.STRIPED_H : SP.STRIPED_V; transform.push(i); }
      comboBonus = 2500;
    } else if (isWrapped(partner.special)) {
      for (let i = 0; i < N; i++) if (plainColor(cells[i]) && cells[i].color === tc) { cells[i].special = SP.WRAPPED; transform.push(i); }
      comboBonus = 3000;
    } else if (isFish(partner.special)) {
      for (let i = 0; i < N; i++) if (plainColor(cells[i]) && cells[i].color === tc && transform.length < 4) { cells[i].special = SP.FISH; transform.push(i); }
      comboBonus = 2200;
    } else if (isCross(partner.special)) {
      for (let i = 0; i < N; i++) if (plainColor(cells[i]) && cells[i].color === tc && transform.length < 4) { cells[i].special = SP.CROSS; transform.push(i); }
      comboBonus = 3400;
    } else {
      for (let i = 0; i < N; i++) if (plainColor(cells[i]) && cells[i].color === tc) cleared.add(i);
      comboBonus = 500;
    }
    cleared.add(ia); cleared.add(ib);
  } else if (isFish(sa) && isFish(sb)) {
    const tgs = pickFishTargets(3, pre);
    for (const ti of tgs) { cleared.add(ti); extraFx.push({ kind: "fish", r: pr, c: pc, tr: rowOf(ti), tc: colOf(ti), color: A.color }); }
    cleared.add(ia); cleared.add(ib);
    comboBonus = 900;
  } else if (isFish(sa) || isFish(sb)) {
    const other = isFish(sa) ? B : A;
    const tgs = pickFishTargets(1, pre);
    const ti = tgs.length ? tgs[0] : ib;
    const tr = rowOf(ti), tc = colOf(ti);
    extraFx.push({ kind: "fish", r: pr, c: pc, tr, tc, color: A.color >= 0 ? A.color : 0 });
    if (isStriped(other.special)) {
      if (Math.random() < 0.5) { addRow(tr); extraFx.push({ kind: "beam", orient: "h", r: tr, c: tc, color: other.color }); }
      else { addCol(tc); extraFx.push({ kind: "beam", orient: "v", r: tr, c: tc, color: other.color }); }
      comboBonus = 1100;
    } else if (isWrapped(other.special)) {
      add3(tr, tc); extraFx.push({ kind: "ring", r: tr, c: tc, color: other.color });
      comboBonus = 1400;
    } else if (isCross(other.special)) {
      addRow(tr); addCol(tc); grantSpecialTimeBonus(3);
      extraFx.push({ kind: "beam", orient: "h", r: tr, c: tc, color: other.color }, { kind: "beam", orient: "v", r: tr, c: tc, color: other.color });
      comboBonus = 1800;
    } else {
      cleared.add(ti); comboBonus = 500;
    }
    cleared.add(ia); cleared.add(ib);
  } else if (isCross(sa) && isCross(sb)) {
    addRow(pr); addCol(pc); addDiag(pr, pc);
    grantSpecialTimeBonus(6);
    extraFx.push({ kind: "beam", orient: "h", r: pr, c: pc, color: A.color }, { kind: "beam", orient: "v", r: pr, c: pc, color: A.color }, { kind: "nova", r: pr, c: pc, color: A.color });
    comboBonus = 2400;
  } else if (isCross(sa) || isCross(sb)) {
    const other = isCross(sa) ? B : A;
    for (const r of [pr - 1, pr, pr + 1]) if (r >= 0 && r < ROWS) addRow(r);
    for (const c of [pc - 1, pc, pc + 1]) if (c >= 0 && c < COLS) addCol(c);
    if (isWrapped(other.special)) {
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) if (inBounds(pr + dr, pc + dc)) cleared.add(idx(pr + dr, pc + dc));
      comboBonus = 2200;
    } else {
      comboBonus = 1600;
    }
    grantSpecialTimeBonus(4);
    extraFx.push({ kind: "beam", orient: "h", r: pr, c: pc, color: A.color }, { kind: "beam", orient: "v", r: pr, c: pc, color: A.color });
  } else if (isStriped(sa) && isStriped(sb)) {
    addRow(pr); addCol(pc); comboBonus = 600;
  } else if (isWrapped(sa) && isWrapped(sb)) {
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) if (inBounds(pr + dr, pc + dc)) cleared.add(idx(pr + dr, pc + dc));
    // 雙包裝 5×5 二段巨爆：第一波爆破後原地保留中心糖果（wrappedBig）準備第 2 次 5×5 連爆
    if (cells[ib]) { cells[ib].wrappedSpent = false; cells[ib].wrappedBig = true; }
    extraFx.push({ kind: "ring", r: pr, c: pc, color: A.color >= 0 ? A.color : 0, big: true });
    comboBonus = 1500;
  } else { // 條紋 + 包裝 → 巨型十字
    for (const r of [pr - 1, pr, pr + 1]) if (r >= 0 && r < ROWS) addRow(r);
    for (const c of [pc - 1, pc, pc + 1]) if (c >= 0 && c < COLS) addCol(c);
    comboBonus = 1200;
  }

  // 彩球＋特殊糖轉化階段：先射出彩虹/電光束至每顆目標糖果並閃現電環（180ms），再齊射引爆
  if (transform.length) {
    const partner = isBomb(sa) ? B : A;
    const tc = partner.color >= 0 ? partner.color : 0;
    playFX([{ kind: "bolts", r: pr, c: pc, targets: transform.slice(), color: tc }]);
    sfxZap();
    for (const ti of transform) {
      if (cells[ti]) {
        cells[ti].scale = 1.28;
        tween(cells[ti], { scale: 1 }, 160, Ease.outBack2);
        spawnBurst(homeX(colOf(ti)), homeY(rowOf(ti)), tc);
      }
    }
    await wait(180);
    if (ep != null && ep !== epoch) return;
  }

  // 連鎖：把 transform / cleared 內的特殊糖一併引爆
  let res;
  if (transform.length) {
    // 只壓制顏色炸彈本身；夥伴已被轉化成條紋/包裝並在 transform 中，需正常引爆
    res = resolveActivations(transform, new Set([bombIdx]));
    res.cleared.add(ia); res.cleared.add(ib);
  } else {
    res = resolveActivations([...cleared], pre);
  }
  const finalCleared = res.cleared;
  const finalPower = Math.max(comboPower, res.power || 1);
  if (extraFx.length) res.fx.push(...extraFx);

  // 計分（只算真正消掉的格）
  const comboRemoved = countRemovable(finalCleared);
  let gained = Math.round(comboRemoved * BASE_CANDY * cascadeMult(1)) + comboBonus;
  if (!skipActivateBonus) for (const i of res.activated) { const sp = cells[i] ? cells[i].special : SP.NONE; gained += ACTIVATE_BONUS[sp] || 0; }
  let sx = 0, sy = 0; for (const i of finalCleared) { sx += homeX(colOf(i)); sy += homeY(rowOf(i)); }
  const n2 = finalCleared.size || 1;
  addScore(gained, sx / n2, sy / n2, 4);
  addEndlessTime(comboRemoved);
  addPopoCharge(comboRemoved, res.activated.size + 1);
  if (mode === "run") runScoreEvent(finalCleared, res.activated, 1);   // 肉鴿：特殊糖組合計分

  playFX(res.fx);
  effects.push({ kind: "flash", t: 0, dur: 360 });
  sfxPop(Math.min(7, 2 + Math.floor(comboRemoved / 6)), comboRemoved);
  sfxBomb();
  if (res.fx.some((f) => f.kind === "fish")) sfxFishSwim();
  if (res.fx.some((f) => f.kind === "bolts" || f.kind === "nova")) sfxZap();
  triggerHypeCallout(1, comboRemoved);
  haptic([0, 40, 30, 60]);
  addShake(12, 320);
  await animatePops(finalCleared);
  if (ep != null && ep !== epoch) return;   // 世代已換，勿動新盤面
  applyCleared(finalCleared, finalPower);
  swapCells = null;
}

// ============================================================
//  回合收尾 / 死局 / 提示 / 洗牌 / 機關步進
// ============================================================
function jellyRemaining() { let s = 0; for (let i = 0; i < N; i++) s += jelly[i]; return s; }
function frozenRemaining() { let n = 0; for (let i = 0; i < N; i++) if (cells[i] && cells[i].frozen > 0) n += cells[i].frozen; return n; }
function singleObjMet(o) {
  switch (o.type) {
    case OBJ.SCORE: return levelScore >= o.goal;
    case OBJ.JELLY: return jellyRemaining() === 0;
    case OBJ.INGREDIENT: return ingredientsCollected >= ingredientGoal;
    case OBJ.ICE: return frozenRemaining() === 0;
    case OBJ.STONE: return stoneRemaining() === 0;
    case OBJ.CHOCO: return chocoRemaining() === 0;
    case OBJ.LOCK: return lockRemaining() === 0;
    case OBJ.BOMB: return bombsDefused >= o.goal;
    case OBJ.COLLECT: return (colorCollected[o.color] || 0) >= o.goal;
  }
  return false;
}
function singleObjProgress(o) {
  switch (o.type) {
    case OBJ.SCORE: return [levelScore, o.goal];
    case OBJ.JELLY: return [Math.max(0, o.initTotal - jellyRemaining()), o.initTotal || o.goal || 1];
    case OBJ.INGREDIENT: return [ingredientsCollected, ingredientGoal];
    case OBJ.ICE: return [Math.max(0, o.initTotal - frozenRemaining()), o.initTotal || o.goal || 1];
    case OBJ.STONE: return [stoneBroken, o.initTotal || o.goal || 1];
    case OBJ.CHOCO: return [chocoBroken, chocoTotal || 1];
    case OBJ.LOCK: return [lockBroken, o.initTotal || o.goal || 1];
    case OBJ.BOMB: return [bombsDefused, o.goal || 1];
    case OBJ.COLLECT: return [Math.min(o.goal, colorCollected[o.color] || 0), o.goal || 1];
  }
  return [0, 1];
}
function objectiveMet() {
  if (mode === "endless") return false;
  if (levelObjs && levelObjs.length > 0) return levelObjs.every(singleObjMet);
  return singleObjMet({ type: objType, goal: objGoal });
}
// 目前進度 / 目標（給 HUD 與星等用）
function objProgress() {
  if (levelObjs && levelObjs.length > 0) return singleObjProgress(levelObjs[0]);
  return singleObjProgress({ type: objType, goal: objGoal, initTotal: objGoal });
}
async function stepConveyors(ep) {
  if (!conveyors.length) return false;
  const anims = [];
  let moved = false;
  for (const belt of conveyors) {
    const slots = belt.filter((i) => !isFixed(cells[i]));
    if (slots.length < 2) continue;
    const saved = slots.map((i) => cells[i]);
    for (let k = 0; k < slots.length; k++) {
      const dst = slots[(k + 1) % slots.length];
      const cand = saved[k];
      cells[dst] = cand;
      if (cand) {
        moved = true;
        anims.push(tween(cand, { px: homeX(colOf(dst)), py: homeY(rowOf(dst)) }, 150, Ease.outCubic));
      }
    }
  }
  if (!moved) return false;
  await Promise.all(anims);
  if (ep != null && ep !== epoch) return true;
  if (collectBottomIngredients() > 0) {
    await collapseRefillCollect(ep);
    if (ep != null && ep !== epoch) return true;
  }
  if (findMatches().length > 0) {
    await runCascadeLoop(2, ep);
  }
  return true;
}
function tickBombs() {
  let exploded = 0;
  for (let i = 0; i < N; i++) {
    const cand = cells[i];
    if (cand && cand.bomb > 0) {
      cand.bomb--;
      if (cand.bomb <= 0) {
        exploded++;
        cand.bomb = 0;
        blockerSpark(homeX(colOf(i)), homeY(rowOf(i)), "choco");
      }
    }
  }
  if (exploded > 0) {
    timeLeft = Math.max(0, timeLeft - 10 * exploded);
    sfxBomb(); addShake(14, 340); haptic(150);
    toast = { txt: "💣 炸彈爆炸！-" + (10 * exploded) + " 秒", t: 0 };
  }
  if (bombConfig && bombConfig.respawn && mode === "campaign") {
    const needMore = !hasObjType(OBJ.BOMB) || (bombsDefused + bombRemaining() < bombGoal);
    if (needMore && bombRemaining() < (bombConfig.maxActive || 2)) {
      const pool = [];
      for (let i = 0; i < N; i++) {
        const c = cells[i];
        if (c && !c.block && !c.ingredient && !c.locked && c.bomb <= 0 && c.special === SP.NONE) pool.push(i);
      }
      if (pool.length) {
        const pick = choice(pool);
        cells[pick].bomb = bombConfig.timer || 10;
      }
    }
  }
}
function stepChameleons() {
  for (let i = 0; i < N; i++) {
    const cand = cells[i];
    if (cand && cand.chameleon && !cand.block && !cand.ingredient && cand.special !== SP.COLORBOMB) {
      cand.color = (cand.color + 1) % Math.max(2, levelColors);
      cand.scale = 0.72; tween(cand, { scale: 1 }, 200, Ease.outBack2);
    }
  }
}
async function finishTurn(ep) {
  const myEp = ep != null ? ep : epoch;
  if (mode === "run") { busy = false; idleTime = 0; hintShown = false; runFinishTurn(); return; }
  if (objectiveMet()) { await runSugarCrush(myEp); return; }
  if (mode === "endless") maybeEndlessRamp();

  if (mode === "campaign") {
    if (conveyors.length) {
      await stepConveyors(myEp);
      if (myEp !== epoch) return;
      if (objectiveMet()) { await runSugarCrush(myEp); return; }
    }
    tickBombs();
    if (timeLeft <= 0) { busy = false; onTimeUp(); return; }
    stepChameleons();
    if (findMatches().length > 0) {
      await runCascadeLoop(2, myEp);
      if (myEp !== epoch) return;
      if (objectiveMet()) { await runSugarCrush(myEp); return; }
    }
  }

  if (chocoRemaining() > 0 && !chocoClearedThisTurn) spreadChocolate(); // 沒清到巧克力就擴散一格
  if (!hasAnyValidMove()) { reshuffle(); }
  hintMove = firstValidMove();
  busy = false; idleTime = 0; hintShown = false;
}

function isAdjacent(i, j) {
  const r1 = rowOf(i), c1 = colOf(i), r2 = rowOf(j), c2 = colOf(j);
  return (r1 === r2 && Math.abs(c1 - c2) === 1) || (c1 === c2 && Math.abs(r1 - r2) === 1);
}
function hasSquareAt(r, c, col) {
  for (const [dr, dc] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
    const r0 = r + dr, c0 = c + dc;
    if (r0 < 0 || c0 < 0 || r0 + 1 >= ROWS || c0 + 1 >= COLS) continue;
    if (matchable(idx(r0, c0)) === col && matchable(idx(r0, c0 + 1)) === col &&
        matchable(idx(r0 + 1, c0)) === col && matchable(idx(r0 + 1, c0 + 1)) === col) return true;
  }
  return false;
}
function lineAt(i) {
  const r = rowOf(i), c = colOf(i), col = matchable(i); if (col === null) return false;
  let cnt = 1, k;
  for (k = c - 1; k >= 0 && matchable(idx(r, k)) === col; k--) cnt++;
  for (k = c + 1; k < COLS && matchable(idx(r, k)) === col; k++) cnt++;
  if (cnt >= 3) return true;
  cnt = 1;
  for (k = r - 1; k >= 0 && matchable(idx(k, c)) === col; k--) cnt++;
  for (k = r + 1; k < ROWS && matchable(idx(k, c)) === col; k++) cnt++;
  if (cnt >= 3) return true;
  if (fishEnabled() && hasSquareAt(r, c, col)) return true;
  return false;
}
function swapMakesMove(i, j) {
  const A = cells[i], B = cells[j]; if (!A || !B) return false;
  if (isFixed(A) || isFixed(B)) return false;      // 固定方塊與鎖定糖不可交換
  if (isBomb(A.special) || isBomb(B.special) || isNova(A.special) || isNova(B.special)) return true;
  if (A.special !== SP.NONE && B.special !== SP.NONE) return true;
  cells[i] = B; cells[j] = A;
  const ok = lineAt(i) || lineAt(j);
  cells[i] = A; cells[j] = B;
  return ok;
}
function hasAnyValidMove() {
  // 彩虹球由 swapMakesMove 依「相鄰是否可交換」判定（被方塊包圍的彩虹球不算可行解），
  // 與 firstValidMove 一致 → 避免出現「無步可走卻不洗牌、也沒提示」的死角。
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const i = idx(r, c);
    if (c + 1 < COLS && swapMakesMove(i, idx(r, c + 1))) return true;
    if (r + 1 < ROWS && swapMakesMove(i, idx(r + 1, c))) return true;
  }
  return false;
}
function maxLineRunAt(i) {
  const r = rowOf(i), c = colOf(i), col = matchable(i);
  if (col === null) return 0;
  let h = 1, v = 1, k;
  for (k = c - 1; k >= 0 && matchable(idx(r, k)) === col; k--) h++;
  for (k = c + 1; k < COLS && matchable(idx(r, k)) === col; k++) h++;
  for (k = r - 1; k >= 0 && matchable(idx(k, c)) === col; k--) v++;
  for (k = r + 1; k < ROWS && matchable(idx(k, c)) === col; k++) v++;
  const sq = (fishEnabled() && hasSquareAt(r, c, col)) ? 4 : 0;
  return Math.max(h, v, sq);
}
function isObjectiveHotCell(k, targetColors) {
  const cand = cells[k];
  if (jelly[k] > 0) return true;
  if (cand && (cand.frozen > 0 || cand.locked || cand.bomb > 0)) return true;
  if (cand && targetColors.has(cand.color)) return true;
  const r = rowOf(k), c = colOf(k);
  for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const rr = r + dr, cc = c + dc;
    if (!inBounds(rr, cc)) continue;
    const nb = cells[idx(rr, cc)];
    if (nb && (nb.block === "stone" || nb.block === "choco")) return true;
  }
  return false;
}
function scoreValidSwap(i, j, targetColors) {
  const A = cells[i], B = cells[j];
  if (!A || !B || isFixed(A) || isFixed(B)) return -1;
  if (isBomb(A.special) || isBomb(B.special) || isNova(A.special) || isNova(B.special)) return 120 + rowOf(i) * 2;
  if (A.special !== SP.NONE && B.special !== SP.NONE) return 100 + rowOf(i) * 2;
  cells[i] = B; cells[j] = A;
  const rA = maxLineRunAt(i), rB = maxLineRunAt(j);
  const maxRun = Math.max(rA, rB);
  let score = -1;
  if (maxRun >= 3) {
    score = 10 + rowOf(j) * 2;
    if (maxRun >= 4) score += 50 + (maxRun - 4) * 20;
    if (isObjectiveHotCell(i, targetColors) || isObjectiveHotCell(j, targetColors)) score += 35;
  }
  cells[i] = A; cells[j] = B;
  return score;
}
function firstValidMove() {
  const targetColors = new Set(levelObjs.filter((o) => o.type === OBJ.COLLECT).map((o) => o.color));
  let best = null, bestScore = -1;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const i = idx(r, c);
    if (c + 1 < COLS) {
      const s = scoreValidSwap(i, idx(r, c + 1), targetColors);
      if (s > bestScore) { bestScore = s; best = [i, idx(r, c + 1)]; }
    }
    if (r + 1 < ROWS) {
      const s = scoreValidSwap(i, idx(r + 1, c), targetColors);
      if (s > bestScore) { bestScore = s; best = [i, idx(r + 1, c)]; }
    }
  }
  return best;
}
function reshuffle() {
  // 只重排「普通且未鎖定無炸彈糖果」的顏色，保留果凍/冰封/水果/特殊糖/牆壁的位置與狀態
  const movable = [], cols = [];
  for (let i = 0; i < N; i++) { const c = cells[i]; if (c && c.special === SP.NONE && !c.ingredient && !c.block && !c.locked && c.bomb <= 0) { movable.push(i); cols.push(c.color); } }
  if (movable.length >= 3) {
    let ok = false, tries = 0;
    while (!ok && tries < 300) {
      tries++;
      for (let k = cols.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); const t = cols[k]; cols[k] = cols[j]; cols[j] = t; }
      for (let k = 0; k < movable.length; k++) cells[movable[k]].color = cols[k];
      ok = findMatches().length === 0 && hasAnyValidMove();
    }
  }
  for (const i of movable) { const c = cells[i]; c.scale = 0.4; c.alpha = 1; tween(c, { scale: 1 }, 300, Ease.outBack2); }
  toast = { txt: "重新洗牌！", t: 0 };
  timerFreeze = Math.max(timerFreeze, 500);
}
function setCellsFromColors(arr) {
  for (let i = 0; i < N; i++) { cells[i] = mk(arr[i], SP.NONE); placeHome(i); }
}

// ============================================================
//  棋盤生成
// ============================================================
function generateBoard() {
  let attempts = 0;
  do {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const forbidden = new Set();
      if (c >= 2 && colorOf(r, c - 1) === colorOf(r, c - 2)) forbidden.add(colorOf(r, c - 1));
      if (r >= 2 && colorOf(r - 1, c) === colorOf(r - 2, c)) forbidden.add(colorOf(r - 1, c));
      if (fishEnabled() && r >= 1 && c >= 1 &&
          colorOf(r - 1, c - 1) === colorOf(r - 1, c) &&
          colorOf(r - 1, c) === colorOf(r, c - 1)) forbidden.add(colorOf(r - 1, c - 1));
      let col; do { col = randColor(); } while (forbidden.has(col));
      cells[idx(r, c)] = mk(col, SP.NONE); placeHome(idx(r, c));
    }
    attempts++;
  } while (!hasAnyValidMove() && attempts < 30);
}

// ============================================================
//  關卡 / 計時流程
// ============================================================
function startRun() { startCampaignLevel(1); }   // 相容舊呼叫/自動開局
function startCampaignLevel(lv) {
  mode = "campaign"; level = clamp(lv, 1, CAMPAIGN_LEVELS);
  boosters = Object.assign({}, DEFAULT_BOOSTERS, save.boosters || {}); boosterMode = null;
  startLevel();
}
function startEndless() {
  mode = "endless";
  boosters = Object.assign({}, DEFAULT_BOOSTERS); boosterMode = null;
  endlessDrain = 1; endlessLevelUps = 0;
  startLevel();
}
// 糖果肉鴿：開新局 / 開某一關
function startNewRun() {
  run = { active: true, roundIndex: 0, gold: 0, charms: [], consumables: [], bonusMult: 0, shieldUsed: false, rng: (Math.floor(Math.random() * 0x7ffffffe) + 1) };
  startRunRound(0);
}
function startRunRound(roundIndex) {
  mode = "run";
  run.active = true;
  run.roundIndex = clamp(roundIndex, 0, RUN_ROUNDS.length - 1);
  const cfg = RUN_ROUNDS[run.roundIndex];
  roundTarget = cfg.target; roundScore = 0;
  movesTotal = cfg.moves || 0; movesLeft = cfg.moves || 0;
  bossVariant = cfg.boss ? (cfg.variant || "boss") : null;
  runResult = null; critNext = false;
  run.bonusMult = 0; run.shieldUsed = false;
  moveChips = 0; moveMult = 1; moveCleared = 0;
  boosters = Object.assign({}, DEFAULT_BOOSTERS); boosterMode = null;
  startLevel();
}
async function startLevel() {
  bumpEpoch();                 // 中止任何仍懸在 await 的舊級聯
  const ep = epoch;
  levelScore = 0; lastTickSec = -1; boosterMode = null; bossRewardText = ""; mechanicBanner = null; levelIntroBanner = null;
  popoCharge = 0; sugarCrushActive = false; flyers.length = 0; hudBarPulse = 0;
  liveStarsEarned = 0; starAnimTimers = [0, 0, 0]; clearStarsSfxCount = 0;
  comboStreak = 0; lastClearAt = -9999; vo.lastTier = 0; vo.lastPlayAt = -9999; vo.duckMs = 0;
  jelly = new Array(N).fill(0); ingredientsCollected = 0; iceBroken = 0; iceInitTotal = 0; ingredientGoal = 0;
  stoneBroken = 0; stoneInitTotal = 0; chocoBroken = 0; chocoTotal = 0; chocoClearedThisTurn = false;
  lockBroken = 0; lockInitTotal = 0; bombsDefused = 0; bombGoal = 0; bombConfig = null;
  colorCollected = new Array(NUM_COLORS_MAX).fill(0);
  conveyors = []; portals = []; portalInMap = {}; levelCfg = null; levelObjs = [];
  if (mode === "campaign") {
    const cfg = getLevelConfig(level);
    levelCfg = cfg;
    levelColors = cfg.colors; objType = cfg.obj;
    levelObjs = (cfg.objs && cfg.objs.length) ? cfg.objs.map((o) => Object.assign({}, o)) : [{ type: cfg.obj, goal: cfg.target || cfg.jelly || cfg.ice || cfg.ingredient || cfg.stone || cfg.choco || 1 }];
    levelTimeTotal = cfg.time; timeLeft = cfg.time;
    generateBoard();
    setupObstacles(cfg);
    const hintTxt = getUnlockHint(level);
    if (hintTxt) mechanicBanner = { txt: hintTxt, t: 0, dur: 4200 };
    else if (level > 1 && (level - 1) % 10 === 0) {
      const th = getStageTheme(level);
      mechanicBanner = { txt: th.icon + " 新糖果主題：" + th.name + "（第 " + th.range[0] + "–" + th.range[1] + " 關）", t: 0, dur: 3600 };
    }
    const objSummary = levelObjs.slice(0, 2).map((o) => {
      const ic = o.type === OBJ.COLLECT && CANDY[o.color] ? "●" : OBJ_ICON[o.type];
      return ic + " " + OBJ_LABEL[o.type] + " " + o.goal;
    }).join("  ＋  ");
    levelIntroBanner = { txt: "第 " + level + " 關 · " + objSummary, t: 0, dur: 2000 };
  } else if (mode === "run") {
    const cfg = RUN_ROUNDS[run.roundIndex];
    levelColors = cfg.colors || 6; objType = OBJ.SCORE; objGoal = Infinity;
    levelObjs = [{ type: OBJ.SCORE, goal: Infinity }];
    levelTimeTotal = cfg.boss ? (cfg.time || 60) : 0;
    timeLeft = levelTimeTotal;
    generateBoard();
    applyBossVariant();
  } else {
    levelColors = 5; objType = OBJ.SCORE; objGoal = Infinity;
    levelObjs = [{ type: OBJ.SCORE, goal: Infinity }];
    levelTimeTotal = 30; timeLeft = 30; endlessDrain = 1; endlessLevelUps = 0;
    generateBoard();
  }
  if (!hasAnyValidMove()) reshuffle();
  scene = "game"; paused = false; busy = true; selIdx = -1; hintMove = null;
  await boardIntro();
  if (ep !== epoch) return;    // 期間又重開了 → 交給較新的 startLevel 收尾
  busy = false; idleTime = 0;
  hintMove = firstValidMove();
}
// ---- 障礙物佈置 ----
function shuffledCells() {
  const a = []; for (let i = 0; i < N; i++) a.push(i);
  for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); const t = a[k]; a[k] = a[j]; a[j] = t; }
  return a;
}
function applyBoardShape(shapeName) {
  const mask = BOARD_SHAPES[shapeName] || [];
  for (const [r, c] of mask) {
    if (!inBounds(r, c)) continue;
    const i = idx(r, c);
    const w = mk(0, SP.NONE); w.block = "wall"; w.hp = 999;
    cells[i] = w; placeHome(i);
  }
}
function setupObstacles(cfg) {
  if (cfg.shape && cfg.shape !== "full") applyBoardShape(cfg.shape);
  conveyors = (cfg.conveyors || []).map((b) => b.slice());
  portals = (cfg.portals || []).map((p) => Object.assign({}, p));
  portalInMap = {};
  for (const pt of portals) portalInMap[pt.in] = pt;

  const objs = levelObjs.length ? levelObjs : [{ type: cfg.obj, goal: cfg.target }];
  for (const o of objs) {
    if (o.type === OBJ.SCORE) { objGoal = o.goal; }
    else if (o.type === OBJ.JELLY) { placeJelly(o.goal, o.double, o.doubleRatio); o.initTotal = jellyRemaining(); }
    else if (o.type === OBJ.ICE) { placeIce(o.goal, o.doubleIceRatio); o.initTotal = frozenRemaining(); }
    else if (o.type === OBJ.INGREDIENT) { placeIngredients(o.goal); }
    else if (o.type === OBJ.STONE) { placeStone(o.goal, o.hardRatio); o.initTotal = stoneRemaining(); }
    else if (o.type === OBJ.CHOCO) { placeChocolate(o.goal, o.darkRatio); }
    else if (o.type === OBJ.LOCK) { placeLocks(o.goal); o.initTotal = lockRemaining(); }
    else if (o.type === OBJ.BOMB) { bombGoal = o.goal; }
  }
  if (!levelObjs.length) {
    if (cfg.obj === OBJ.SCORE) objGoal = cfg.target;
    else if (cfg.obj === OBJ.JELLY) placeJelly(cfg.jelly, cfg.double, cfg.doubleRatio);
    else if (cfg.obj === OBJ.ICE) placeIce(cfg.ice, cfg.doubleIceRatio);
    else if (cfg.obj === OBJ.INGREDIENT) placeIngredients(cfg.ingredient);
    else if (cfg.obj === OBJ.STONE) placeStone(cfg.stone, cfg.hardRatio);
    else if (cfg.obj === OBJ.CHOCO) placeChocolate(cfg.choco, cfg.darkRatio);
  }
  if (cfg.locks && !hasObjType(OBJ.LOCK)) placeLocks(cfg.locks);
  if (cfg.mystery) placeMystery(cfg.mystery);
  if (cfg.chameleons) placeChameleons(cfg.chameleons);
  if (cfg.bombs) { bombConfig = Object.assign({}, cfg.bombs); placeBombs(cfg.bombs.initCount || 2, cfg.bombs.timer || 10); }
}
// 石塊：散佈在中下段（避開頂列以保持開口補糖）
function placeStone(count, hardRatio) {
  const a = shuffledCells(); let n = 0;
  for (const i of a) { if (n >= count) break; const c = cells[i];
    if (c && c.special === SP.NONE && !c.ingredient && !c.block && !c.locked && rowOf(i) >= 2) {
      c.block = "stone"; c.hp = (hardRatio && Math.random() < hardRatio) ? 2 : 1; n++;
    }
  }
  stoneInitTotal = n; objGoal = n; stoneBroken = 0;
}
// 巧克力：中央群聚，會擴散（401+ 出現雙層暗黑巧克力）
function placeChocolate(count, darkRatio) {
  const a = shuffledCells().filter((i) => { const r = rowOf(i); return r >= 2 && r <= ROWS - 2 && cells[i] && cells[i].special === SP.NONE && !cells[i].ingredient && !cells[i].block && !cells[i].locked; });
  let n = 0;
  for (const i of a) {
    if (n >= count) break;
    cells[i].block = "choco";
    cells[i].hp = (darkRatio && Math.random() < darkRatio) ? 2 : 1;
    n++;
  }
  objGoal = n; chocoBroken = 0; chocoTotal = n;
}
function placeJelly(count, dbl, dblRatio) {
  const r = dblRatio || 0.45;
  const a = shuffledCells().filter((i) => !cells[i] || cells[i].block !== "wall");
  for (let k = 0; k < count && k < a.length; k++) jelly[a[k]] = (dbl && Math.random() < r) ? 2 : 1;
  objGoal = jellyRemaining();
}
function placeIce(count, dblIceRatio) {
  const a = shuffledCells(); let n = 0;
  for (const i of a) {
    if (n >= count) break;
    const c = cells[i];
    if (c && c.special === SP.NONE && !c.ingredient && !c.block && !c.locked) {
      c.frozen = (dblIceRatio && Math.random() < dblIceRatio) ? 2 : 1; n++;
    }
  }
  iceInitTotal = frozenRemaining(); objGoal = iceInitTotal;
}
function placeLocks(count) {
  const a = shuffledCells(); let n = 0;
  for (const i of a) {
    if (n >= count) break;
    const c = cells[i];
    if (c && c.special === SP.NONE && !c.ingredient && !c.block && !c.locked && c.frozen === 0) {
      c.locked = true; n++;
    }
  }
  lockInitTotal = n; lockBroken = 0;
  if (objType === OBJ.LOCK) objGoal = n;
}
function placeMystery(count) {
  const a = shuffledCells(); let n = 0;
  for (const i of a) {
    if (n >= count) break;
    const c = cells[i];
    if (c && c.special === SP.NONE && !c.ingredient && !c.block && !c.locked && !c.mystery && c.bomb <= 0) {
      c.mystery = true; n++;
    }
  }
}
function placeChameleons(count) {
  const a = shuffledCells(); let n = 0;
  for (const i of a) {
    if (n >= count) break;
    const c = cells[i];
    if (c && c.special === SP.NONE && !c.ingredient && !c.block && !c.locked && !c.chameleon) {
      c.chameleon = true; n++;
    }
  }
}
function placeBombs(count, timer) {
  const a = shuffledCells(); let n = 0;
  for (const i of a) {
    if (n >= count) break;
    const c = cells[i];
    if (c && c.special === SP.NONE && !c.ingredient && !c.block && !c.locked && c.bomb <= 0) {
      c.bomb = timer || 10; n++;
    }
  }
}
function placeIngredients(count) {
  const top = [];
  for (let c = 0; c < COLS; c++) {
    const cell = cells[idx(0, c)];
    if (!cell || cell.block !== "wall") top.push(c);
  }
  for (let k = top.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); const t = top[k]; top[k] = top[j]; top[j] = t; }
  let n = 0;
  for (const c of top) { if (n >= count) break; const i = idx(0, c); const cand = mk(INGREDIENT, SP.NONE); cand.ingredient = true; cells[i] = cand; placeHome(i); n++; }
  ingredientGoal = n; objGoal = n;
}
// ---- 無盡模式：消除續命 + 隨分數加速 ----
function addEndlessTime(clearedCount) {
  if (mode !== "endless") return;
  timeLeft = Math.min(levelTimeTotal, timeLeft + clearedCount * 0.25);
}
function maybeEndlessRamp() {
  const wantColors = Math.min(6, 5 + Math.floor(levelScore / 8000));
  if (wantColors > levelColors) levelColors = wantColors;
  const stage = Math.floor(levelScore / 6000);
  if (stage > endlessLevelUps) { endlessLevelUps = stage; endlessDrain = 1 + stage * 0.16; toast = { txt: "加速！", t: 0 }; sfxStriped(); }
}
async function boardIntro() {
  const proms = [];
  for (let i = 0; i < N; i++) {
    const cand = cells[i]; if (!cand) continue; const r = rowOf(i), c = colOf(i);
    cand.py = homeY(r) - (3 + r) * tile;
    const delay = (r * 0.5 + c * 0.18) * 90;
    proms.push(wait(delay).then(() => fallToBounce(cand, r)));
  }
  await Promise.all(proms);
  await wait(120);
}
function fallToBounce(cand, r) {
  return tween(cand, { py: homeY(r) }, 420, Ease.outBounce);
}
function sumStars() { let s = 0; for (const v of save.starsPerLevel) s += v; return s; }
// Candy Crush 經典結尾：Sugar Crush 糖果大狂歡煙火秀
async function runSugarCrush(ep) {
  const myEp = ep != null ? ep : epoch;
  if (mode !== "campaign" || sugarCrushActive || timeLeft < 3) {
    busy = false;
    onLevelClear();
    return;
  }
  busy = true;
  sugarCrushActive = true;
  banner = { word: "🎉 糖果大狂歡！", sub: "剩餘時間化為煙火加分", color: "#FFD23E", depth: 7, streak: 0, t: 0, dur: 1500 };
  playVoiceCallout("sugar_crush");
  sfxFirework();
  const pool = [];
  for (let i = 0; i < N; i++) {
    const c = cells[i];
    if (c && c.special === SP.NONE && !c.block && !c.ingredient && !c.locked && c.frozen <= 0) pool.push(i);
  }
  for (let k = pool.length - 1; k > 0; k--) {
    const j = Math.floor(Math.random() * (k + 1));
    const tmp = pool[k]; pool[k] = pool[j]; pool[j] = tmp;
  }
  const bonusCount = clamp(Math.floor(timeLeft / 10), 2, 6);
  const picked = pool.slice(0, bonusCount);
  const spOpts = [SP.STRIPED_H, SP.STRIPED_V, SP.WRAPPED];
  if (fishEnabled()) spOpts.push(SP.FISH);
  for (const idxCell of picked) {
    if (myEp !== epoch) { sugarCrushActive = false; return; }
    const cand = cells[idxCell];
    if (!cand) continue;
    cand.special = choice(spOpts);
    cand.wrappedArmed = false; cand.wrappedSpent = false;
    cand.scale = 0.25;
    tween(cand, { scale: 1.08 }, 150, Ease.outBack2);
    spawnBurst(homeX(colOf(idxCell)), homeY(rowOf(idxCell)), cand.color);
    sfxSpecialCreate();
    await wait(95);
  }
  if (myEp !== epoch) { sugarCrushActive = false; return; }
  if (picked.length > 0) {
    const res = resolveActivations(picked);
    const removed = countRemovable(res.cleared);
    const gained = Math.round(removed * BASE_CANDY * 2) + picked.length * 250;
    let sx = 0, sy = 0;
    for (const i of res.cleared) { sx += homeX(colOf(i)); sy += homeY(rowOf(i)); }
    addScore(gained, sx / (res.cleared.size || 1), sy / (res.cleared.size || 1), 6);
    playFX(res.fx);
    sfxFirework();
    sfxPop(5, Math.min(10, Math.max(4, removed)));
    haptic([0, 35, 35, 55]);
    addShake(11, 300);
    await animatePops(res.cleared);
    if (myEp !== epoch) { sugarCrushActive = false; return; }
    applyCleared(res.cleared, res.power);
    await collapseRefillCollect(myEp);
    if (myEp !== epoch) { sugarCrushActive = false; return; }
  }
  sugarCrushActive = false;
  busy = false;
  onLevelClear();
}
function onLevelClear() {       // 僅闖關模式達標
  const tleft = clamp01(timeLeft / levelTimeTotal);
  let stars;
  if (objType === OBJ.SCORE) { const ratio = levelScore / objGoal; stars = (ratio >= 1.6 || tleft >= 0.40) ? 3 : (ratio >= 1.2 || tleft >= 0.22) ? 2 : 1; }
  else { stars = tleft >= 0.40 ? 3 : tleft >= 0.20 ? 2 : 1; }
  lastStars = stars;
  save.starsPerLevel[level - 1] = Math.max(save.starsPerLevel[level - 1], stars);
  if (level >= save.unlocked && level < CAMPAIGN_LEVELS) save.unlocked = level + 1;
  // Boss 關首通／重玩獎勵道具（小魔王 +1 道具，章節大魔王全道具 +1）
  bossRewardText = "";
  if (levelCfg && levelCfg.chapterBoss) {
    save.boosters.shuffle = Math.min(9, (save.boosters.shuffle || 3) + 1);
    save.boosters.time = Math.min(9, (save.boosters.time || 3) + 1);
    save.boosters.hammer = Math.min(9, (save.boosters.hammer || 2) + 1);
    save.boosters.color = Math.min(9, (save.boosters.color || 1) + 1);
    bossRewardText = "👑 章節魔王獎勵：全道具 +1！";
  } else if (levelCfg && levelCfg.boss) {
    const key = (level % 20 === 0) ? "hammer" : "time";
    save.boosters[key] = Math.min(9, (save.boosters[key] || 2) + 1);
    bossRewardText = key === "hammer" ? "👑 魔王關獎勵：🔨 鎚子 +1" : "👑 魔王關獎勵：⏱ 加時 +1";
  }
  lastTimeBonus = Math.round(timeLeft * 50);
  levelScore += lastTimeBonus;
  const prevBest = save.bestScore;
  save.bestScore = Math.max(save.bestScore, levelScore);
  save.totalStars = sumStars();
  persist();
  sfxJingle(); haptic([0, 60, 80, 60, 80, 120]);
  if (level >= CAMPAIGN_LEVELS) { lastWin = true; newBest = levelScore > prevBest; scene = "gameover"; confetti = makeConfetti(); }
  else { scene = "levelclear"; clearStarAnim = 0; clearStarsSfxCount = 0; confetti = makeConfetti(); }
}
function nextLevel() { startCampaignLevel(level + 1); }
function retryLevel() { if (mode === "run") startNewRun(); else if (mode === "endless") startEndless(); else startCampaignLevel(level); }
function onTimeUp() {
  if (busy) return;
  if (mode === "run") { if (roundScore >= roundTarget) runRoundCleared(); else runRoundFailed(); return; }
  lastWin = false;
  if (mode === "endless") { newBest = levelScore > save.endlessBest; save.endlessBest = Math.max(save.endlessBest, levelScore); }
  else { newBest = levelScore > save.bestScore; save.bestScore = Math.max(save.bestScore, levelScore); }
  persist();
  bumpEpoch();
  scene = "gameover"; confetti = null;
  sfxGameOver(); haptic(200);
}
function endRun() { onTimeUp(); }  // 相容
let lastTimeBonus = 0, clearStarAnim = 0;

// ============================================================
//  道具 Booster
// ============================================================
function useBooster(type) {
  if (scene !== "game" || paused) return;
  if ((boosters[type] || 0) <= 0) { sfxInvalid(); toast = { txt: "道具已用完", t: 0 }; return; }
  if (type === "shuffle") {
    if (busy) return;
    boosters.shuffle--; reshuffle(); hintMove = firstValidMove(); sfxTap();
  } else if (type === "time") {
    const before = timeLeft;
    timeLeft = (mode === "endless") ? Math.min(levelTimeTotal, timeLeft + 15) : timeLeft + 15;
    const delta = timeLeft - before;
    if (delta < 1) { timeLeft = before; sfxInvalid(); toast = { txt: "時間已滿", t: 0 }; return; } // 沒效果就不扣道具
    boosters.time--;
    toast = { txt: "+" + Math.round(delta) + " 秒", t: 0 }; sfxTap();
  } else if (type === "hammer" || type === "color") {
    if (busy) return;
    boosterMode = (boosterMode === type) ? null : type; sfxTap();
  }
}
async function boosterHammer(i) {
  const cand = cells[i];
  if (!cand || cand.ingredient || cand.block === "wall") { sfxInvalid(); boosterMode = null; return; }  // 水果與牆壁不能敲
  if ((boosters.hammer || 0) <= 0) { sfxInvalid(); boosterMode = null; return; }
  boosters.hammer--; boosterMode = null; busy = true; chocoClearedThisTurn = false; vo.lastTier = 0; const ep = epoch;
  const res = resolveActivations([i]);
  playFX(res.fx); sfxBomb(); if (res.fx.some((f) => f.kind === "bolts" || f.kind === "nova")) sfxZap(); addShake(5, 180); haptic(25);
  const removed = countRemovable(res.cleared);
  if (removed > 0) addScore(Math.round(removed * BASE_CANDY), homeX(colOf(i)), homeY(rowOf(i)), 2);
  await animatePops(res.cleared); if (ep !== epoch) return;
  applyCleared(res.cleared, res.power);
  await collapseRefillCollect(ep); if (ep !== epoch) return;
  await runCascadeLoop(1, ep); if (ep !== epoch) return;
  finishTurn(ep);
}
function addPopoCharge(removed, activatedCount) {
  if (mode === "run" || sugarCrushActive) return;
  popoCharge = Math.min(100, popoCharge + (removed || 0) * 2.2 + (activatedCount || 0) * 6);
}
// 吉祥物充能技「波波糖果雨」：蓄滿 100% 點擊轉化 3 顆特殊糖並自動引爆
async function usePopoSkill() {
  if (scene !== "game" || paused || busy || mode === "run" || popoCharge < 100) return false;
  popoCharge = 0; boosterMode = null; busy = true; chocoClearedThisTurn = false; vo.lastTier = 0;
  const ep = epoch;
  const targetColors = new Set(levelObjs.filter((o) => o.type === OBJ.COLLECT).map((o) => o.color));
  const pool = [];
  for (let i = 0; i < N; i++) {
    const c = cells[i];
    if (c && c.special === SP.NONE && !c.block && !c.ingredient && !c.locked && c.frozen <= 0) {
      pool.push({ i, prio: (isObjectiveHotCell(i, targetColors) ? 20 : 0) + Math.random() * 10 });
    }
  }
  pool.sort((a, b) => b.prio - a.prio);
  const picked = pool.slice(0, 3).map((x) => x.i);
  if (!picked.length) { busy = false; return false; }
  const spCycle = [SP.WRAPPED, SP.STRIPED_H, SP.STRIPED_V];
  banner = { word: "🛸 波波糖果雨！", sub: "吉祥物天降應援", color: "#8fe7ff", depth: 6, streak: 0, t: 0, dur: 1100 };
  sfxSpecialCreate(); sfxFirework();
  playFX([{ kind: "bolts", r: ROWS - 1, c: 0, targets: picked.slice(), color: 4 }]);
  picked.forEach((cellIdx, k) => {
    const c = cells[cellIdx];
    c.special = spCycle[k % spCycle.length];
    c.wrappedArmed = false; c.wrappedSpent = false;
    c.scale = 0.2; tween(c, { scale: 1.15 }, 180, Ease.outBack2);
    spawnBurst(homeX(colOf(cellIdx)), homeY(rowOf(cellIdx)), c.color);
  });
  await wait(220);
  if (ep !== epoch) return false;
  const res = resolveActivations(picked);
  const removed = countRemovable(res.cleared);
  let sx = 0, sy = 0; for (const k of res.cleared) { sx += homeX(colOf(k)); sy += homeY(rowOf(k)); }
  addScore(Math.round(removed * BASE_CANDY * 1.5) + 450, sx / (res.cleared.size || 1), sy / (res.cleared.size || 1), 5);
  playFX(res.fx); sfxBomb(); sfxPop(4, removed); addShake(10, 280); haptic([0, 35, 30, 50]);
  await animatePops(res.cleared);
  if (ep !== epoch) return false;
  applyCleared(res.cleared, res.power);
  await collapseRefillCollect(ep);
  if (ep !== epoch) return false;
  await runCascadeLoop(1, ep);
  if (ep !== epoch) return false;
  finishTurn(ep);
  return true;
}
async function boosterColor(i) {
  const cand = cells[i];
  if (!plainColor(cand) || cand.special === SP.COLORBOMB) { sfxInvalid(); boosterMode = null; return; } // 方塊/水果/彩虹球不能當「消色」目標
  if ((boosters.color || 0) <= 0) { sfxInvalid(); boosterMode = null; return; }
  boosters.color--; boosterMode = null; busy = true; chocoClearedThisTurn = false; vo.lastTier = 0; const ep = epoch;
  const tc = cand.color, seed = [];
  for (let k = 0; k < N; k++) { const c2 = cells[k]; if (plainColor(c2) && c2.color === tc) seed.push(k); }
  const res = resolveActivations(seed);
  playFX(res.fx); sfxBomb(); addShake(9, 260); haptic([0, 40, 30, 60]);
  addScore(Math.round(countRemovable(res.cleared) * BASE_CANDY) + 300, homeX(colOf(i)), homeY(rowOf(i)), 4);
  await animatePops(res.cleared); if (ep !== epoch) return;
  applyCleared(res.cleared, res.power);
  await collapseRefillCollect(ep); if (ep !== epoch) return;
  await runCascadeLoop(1, ep); if (ep !== epoch) return;
  finishTurn(ep);
}
function addPopoCharge(removed, activatedCount) {
  if (mode === "run" || sugarCrushActive) return;
  popoCharge = Math.min(100, popoCharge + (removed || 0) * 2.2 + (activatedCount || 0) * 6);
}
// 吉祥物充能技「波波糖果雨」：蓄滿 100% 點擊轉化 3 顆特殊糖並自動引爆
async function usePopoSkill() {
  if (scene !== "game" || paused || busy || mode === "run" || popoCharge < 100) return false;
  popoCharge = 0; boosterMode = null; busy = true; chocoClearedThisTurn = false; vo.lastTier = 0;
  const ep = epoch;
  const targetColors = new Set(levelObjs.filter((o) => o.type === OBJ.COLLECT).map((o) => o.color));
  const pool = [];
  for (let i = 0; i < N; i++) {
    const c = cells[i];
    if (c && c.special === SP.NONE && !c.block && !c.ingredient && !c.locked && c.frozen <= 0) {
      pool.push({ i, prio: (isObjectiveHotCell(i, targetColors) ? 20 : 0) + Math.random() * 10 });
    }
  }
  pool.sort((a, b) => b.prio - a.prio);
  const picked = pool.slice(0, 3).map((x) => x.i);
  if (!picked.length) { busy = false; return false; }
  const spCycle = [SP.WRAPPED, SP.STRIPED_H, SP.STRIPED_V];
  banner = { word: "🛸 波波糖果雨！", sub: "吉祥物天降應援", color: "#8fe7ff", depth: 6, streak: 0, t: 0, dur: 1100 };
  sfxSpecialCreate(); sfxFirework();
  playFX([{ kind: "bolts", r: ROWS - 1, c: 0, targets: picked.slice(), color: 4 }]);
  picked.forEach((cellIdx, k) => {
    const c = cells[cellIdx];
    c.special = spCycle[k % spCycle.length];
    c.wrappedArmed = false; c.wrappedSpent = false;
    c.scale = 0.2; tween(c, { scale: 1.15 }, 180, Ease.outBack2);
    spawnBurst(homeX(colOf(cellIdx)), homeY(rowOf(cellIdx)), c.color);
  });
  await wait(220);
  if (ep !== epoch) return false;
  const res = resolveActivations(picked);
  const removed = countRemovable(res.cleared);
  let sx = 0, sy = 0; for (const k of res.cleared) { sx += homeX(colOf(k)); sy += homeY(rowOf(k)); }
  addScore(Math.round(removed * BASE_CANDY * 1.5) + 450, sx / (res.cleared.size || 1), sy / (res.cleared.size || 1), 5);
  playFX(res.fx); sfxBomb(); sfxPop(4, removed); addShake(10, 280); haptic([0, 35, 30, 50]);
  await animatePops(res.cleared);
  if (ep !== epoch) return false;
  applyCleared(res.cleared, res.power);
  await collapseRefillCollect(ep);
  if (ep !== epoch) return false;
  await runCascadeLoop(1, ep);
  if (ep !== epoch) return false;
  finishTurn(ep);
  return true;
}

// ============================================================
//  粒子 / 特效 / 浮動文字 / 橫幅 / 震動 / 彩帶
// ============================================================
const particles = [];
const effects = [];
const floaters = [];
const flyers = [];
let banner = null, toast = null;
let shake = { amp: 0, dur: 0, t: 0 };
let confetti = null;

// ---- 吉祥物「糖寶波波 Popo」與糖果樂園首頁素材 ----
const ART = { menuBg: null, mascot: null };
if (typeof Image !== "undefined") {
  const loadArt = (src, key) => {
    const img = new Image();
    img.onload = () => { ART[key] = img; };
    img.src = src;
  };
  loadArt("art/menu-bg.webp", "menuBg");
  loadArt("art/mascot.webp", "mascot");
}
const MASCOT_LINES = ["好甜喔！🍬", "一起來消糖！✨", "衝向 1000 關！👑", "啵啵超好玩！💖", "糖果樂園歡迎你！🍭"];
let mascotPoke = { t: -1, dur: 520, msg: "" };
function menuLayout() {
  const usableTop = SAFE.top + 38;
  const usableBottom = H - SAFE.bottom - 26;
  const span = Math.max(460, usableBottom - usableTop);
  const titleY = usableTop + span * 0.11;
  const mascotSize = clamp(Math.min(W * 0.44, span * 0.30), 130, 210);
  const mascotX = W / 2;
  const mascotY = titleY + 56 + mascotSize * 0.54;
  const btnTop = Math.max(mascotY + mascotSize * 0.50 + 18, H * 0.51);
  const statsY = btnTop + 216;
  return { titleY, mascotX, mascotY, mascotSize, mascotR: mascotSize * 0.48, btnTop, statsY };
}

function addShake(amp, dur) { if (amp > shake.amp) { shake.amp = clamp(amp, 0, 22); shake.dur = dur; shake.t = 0; } }
function spawnBurst(x, y, color) {
  const col = CANDY[clamp(color, 0, 5)] || CANDY[0];
  const n = 6 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    if (particles.length > 300) particles.shift();
    const a = Math.random() * TAU, sp = rand(120, 260);
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 900, life: rand(400, 650), t: 0,
      size: rand(tile * 0.06, tile * 0.13), rot: Math.random() * TAU, vr: rand(-6, 6),
      color: Math.random() < 0.5 ? col.base : col.light, shape: Math.floor(Math.random() * 3) });
  }
}
// 碎冰粒子
function spawnIce(x, y) {
  for (let i = 0; i < 7; i++) {
    if (particles.length > 300) particles.shift();
    const a = Math.random() * TAU, sp = rand(80, 200);
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 700, life: rand(350, 550), t: 0,
      size: rand(tile * 0.05, tile * 0.11), rot: Math.random() * TAU, vr: rand(-5, 5),
      color: Math.random() < 0.5 ? "#cdeeff" : "#ffffff", shape: Math.floor(Math.random() * 3) });
  }
}
// 方塊碎屑（石塊灰、巧克力棕）
function blockerSpark(x, y, kind) {
  const cols = kind === "choco" ? ["#6b3f1d", "#9c5a2c", "#3f2410"] : ["#9a9aa0", "#c8c8cf", "#6f6f78"];
  for (let i = 0; i < 9; i++) {
    if (particles.length > 300) particles.shift();
    const a = Math.random() * TAU, sp = rand(90, 220);
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 900, life: rand(380, 600), t: 0,
      size: rand(tile * 0.06, tile * 0.13), rot: Math.random() * TAU, vr: rand(-6, 6),
      color: choice(cols), shape: Math.floor(Math.random() * 3) });
  }
}
function playFX(fxList) {
  for (const f of fxList) {
    if (f.kind === "beam") effects.push({ kind: "beam", orient: f.orient, r: f.r, c: f.c, color: f.color, t: 0, dur: 280 });
    else if (f.kind === "ring") { effects.push({ kind: "ring", r: f.r, c: f.c, color: f.color, big: !!f.big, t: 0, dur: f.big ? 420 : 340 }); addShake(f.big ? 22 : 20, 440); }   // 包裝糖爆炸：全屏劇烈晃動
    else if (f.kind === "bolts") effects.push({ kind: "bolts", r: f.r, c: f.c, targets: f.targets, color: f.color, t: 0, dur: 300, jag: f.targets.map(() => [[rand(-0.18, 0.18), rand(-0.18, 0.18)], [rand(-0.18, 0.18), rand(-0.18, 0.18)], [rand(-0.18, 0.18), rand(-0.18, 0.18)]]) });   // 閃電抖點建立時固定一次(不每幀亂跳)
    else if (f.kind === "fish") effects.push({ kind: "fish", r: f.r, c: f.c, tr: f.tr, tc: f.tc, color: f.color, t: 0, dur: 360 });
    else if (f.kind === "nova") { effects.push({ kind: "nova", r: f.r, c: f.c, color: f.color, t: 0, dur: 460 }); addShake(22, 460); }
  }
}
function makeConfetti() {
  const arr = [];
  for (let i = 0; i < 46; i++) arr.push({ x: rand(0, W), y: rand(-H * 0.3, 0), vx: rand(-40, 40), vy: rand(60, 200),
    w: rand(6, 12), h: rand(10, 18), rot: Math.random() * TAU, vr: rand(-5, 5), color: CANDY[i % 6].base, sway: Math.random() * TAU });
  return arr;
}
function spawnObjFlyer(col, row, colorHex) {
  if (mode !== "campaign" || flyers.length >= 24) return;
  const sx = boardX + homeX(col), sy = boardY + homeY(row);
  const ex = boardX + boardPx * 0.5, ey = SAFE.top + 46;
  const cx = lerp(sx, ex, 0.5) + (sx < ex ? -28 : 28);
  const cy = Math.min(sy, ey) - 36;
  flyers.push({ sx, sy, ex, ey, cx, cy, t: 0, dur: 420, color: colorHex || "#ffd34d" });
}
function updateParticles(dt) {
  const s = dt / 1000;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.t += dt;
    p.vy += p.g * s; p.vx *= 0.92; p.x += p.vx * s; p.y += p.vy * s; p.rot += p.vr * s;
    if (p.t >= p.life) particles.splice(i, 1);
  }
  for (let i = effects.length - 1; i >= 0; i--) { effects[i].t += dt; if (effects[i].t >= effects[i].dur) effects.splice(i, 1); }
  for (let i = floaters.length - 1; i >= 0; i--) { const f = floaters[i]; f.t += dt; if (f.t >= f.dur) floaters.splice(i, 1); }
  for (let i = flyers.length - 1; i >= 0; i--) {
    flyers[i].t += dt;
    if (flyers[i].t >= flyers[i].dur) { flyers.splice(i, 1); hudBarPulse = 1; }
  }
  if (hudBarPulse > 0) hudBarPulse = Math.max(0, hudBarPulse - dt / 260);
  for (let i = 0; i < 3; i++) if (starAnimTimers[i] > 0) starAnimTimers[i] = Math.max(0, starAnimTimers[i] - dt);
  if (scene === "levelclear") {
    clearStarAnim += dt;
    const hitCount = Math.min(lastStars, Math.floor(clearStarAnim / 280) + 1);
    while (clearStarsSfxCount < hitCount) {
      clearStarsSfxCount++;
      sfxStarEarn(clearStarsSfxCount);
    }
  }
  if (banner) { banner.t += dt; if (banner.t >= (banner.dur || 950)) banner = null; }
  if (toast) { toast.t += dt; if (toast.t >= 1200) toast = null; }
  if (mechanicBanner) { mechanicBanner.t += dt; if (mechanicBanner.t >= mechanicBanner.dur) mechanicBanner = null; }
  if (levelIntroBanner) { levelIntroBanner.t += dt; if (levelIntroBanner.t >= levelIntroBanner.dur) levelIntroBanner = null; }
  if (mascotPoke.t >= 0) { mascotPoke.t += dt; if (mascotPoke.t >= mascotPoke.dur) mascotPoke.t = -1; }
  if (shake.amp > 0) { shake.t += dt; if (shake.t >= shake.dur) shake.amp = 0; }
  if (confetti) for (const c of confetti) { c.vy += 500 * s; c.sway += dt * 0.004; c.x += (c.vx + Math.sin(c.sway) * 30) * s; c.y += c.vy * s; c.rot += c.vr * s; }
}

// ============================================================
//  輸入
// ============================================================
let selIdx = -1, downIdx = -1, downX = 0, downY = 0, dragDone = false, pointerActive = false;
let mapDownY = 0, mapDownScroll = 0, mapDragged = false;
let mapVel = 0, mapSamples = [], mapWasCoasting = false;
function nowMs() { return (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now(); }
function pushMapSample(y) {
  const t = nowMs();
  mapSamples.push({ y, t });
  while (mapSamples.length > 2 && t - mapSamples[0].t > 120) mapSamples.shift();
}
function updateMapScroll(dt) {
  if (scene !== "map" || downIdx === -2 || Math.abs(mapVel) <= 0.015) {
    if (scene !== "map") mapVel = 0;
    return;
  }
  const minS = mapMinScroll();
  const next = mapScroll + mapVel * dt;
  if (next <= minS) { mapScroll = minS; mapVel = 0; return; }
  if (next >= 0) { mapScroll = 0; mapVel = 0; return; }
  mapScroll = next;
  mapVel *= Math.pow(0.9982, dt);
  if (Math.abs(mapVel) <= 0.015) mapVel = 0;
}
function evtPos(e) {
  const t = e.touches ? e.touches[0] : e;
  const rect = canvas.getBoundingClientRect();
  return { x: t.clientX - rect.left, y: t.clientY - rect.top };
}
function cellAt(x, y) {
  const cx = x - boardX, cy = y - boardY;
  if (cx < 0 || cy < 0 || cx >= boardPx || cy >= boardPx) return -1;
  const c = Math.floor(cx / tile), r = Math.floor(cy / tile);
  return inBounds(r, c) ? idx(r, c) : -1;
}
function onDown(e) {
  audioInit(); audioResume(); bgmEnsure();
  const p = evtPos(e); pointerActive = true;
  const btn = hitButton(p.x, p.y);
  if (btn) { pressBegin(btn.id); handleButton(btn); return; }
  if (scene === "menu") {
    const ml = menuLayout();
    const dx = p.x - ml.mascotX, dy = p.y - ml.mascotY;
    if (dx * dx + dy * dy <= ml.mascotR * ml.mascotR) {
      mascotPoke.t = 0;
      mascotPoke.msg = choice(MASCOT_LINES);
      sfxPop(4, 5); haptic(18);
      spawnBurst(ml.mascotX, ml.mascotY - ml.mascotSize * 0.1, randInt(0, 5));
      floaters.push({ x: ml.mascotX, y: ml.mascotY - ml.mascotSize * 0.52, vy: -42, txt: mascotPoke.msg, t: 0, dur: 1050, color: "#fff0b8", size: 18 });
      return;
    }
  }
  if (scene === "map") {
    mapWasCoasting = Math.abs(mapVel) > 0.12;
    mapVel = 0;
    mapDownY = p.y; mapDownX = p.x; mapDownScroll = mapScroll; mapDragged = false; downIdx = -2;
    mapSamples = []; pushMapSample(p.y);
    if (!mapWasCoasting) {
      const lv = hitMapNode(p.x, p.y); if (lv > 0) pressBegin("node" + lv);   // 節點按壓回饋（急停慣性時不誤按）
    }
    return;
  }
  if (scene !== "game" || busy || paused) return;
  const i = cellAt(p.x, p.y);
  if (i >= 0 && boosterMode) {                 // 道具瞄準
    if (boosterMode === "hammer") boosterHammer(i);
    else if (boosterMode === "color") boosterColor(i);
    return;
  }
  downIdx = i; downX = p.x; downY = p.y; dragDone = false;
  if (i >= 0) { if (selIdx >= 0 && selIdx !== i && isAdjacent(selIdx, i)) { const s = selIdx; selIdx = -1; attemptSwap(s, i); dragDone = true; } else { selIdx = i; } }
  idleTime = 0; hintShown = false;
}
let mapDownX = 0;
function onMove(e) {
  if (!pointerActive) return;
  const p = evtPos(e);
  if (scene === "map" && downIdx === -2) {
    if (Math.abs(p.y - mapDownY) > 6 && !mapDragged) { mapDragged = true; pressEnd(); }   // 開始滑動就放開節點(回彈)
    mapScroll = clamp(mapDownScroll + (p.y - mapDownY), mapMinScroll(), 0);
    pushMapSample(p.y);
    return;
  }
  if (dragDone || scene !== "game" || busy || paused || downIdx < 0) return;
  const dx = p.x - downX, dy = p.y - downY;
  if (Math.abs(dx) < tile * 0.4 && Math.abs(dy) < tile * 0.4) return;
  const r = rowOf(downIdx), c = colOf(downIdx);
  let tr = r, tc = c;
  if (Math.abs(dx) > Math.abs(dy)) tc += dx > 0 ? 1 : -1; else tr += dy > 0 ? 1 : -1;
  if (inBounds(tr, tc)) { dragDone = true; const a = downIdx; selIdx = -1; downIdx = -1; attemptSwap(a, idx(tr, tc)); }
}
function onUp(e) {
  if (scene === "map" && downIdx === -2) {
    if (!mapDragged && !mapWasCoasting) {
      const lv = hitMapNode(mapDownX, mapDownY);
      if (lv > 0) { sfxTap(); startCampaignLevel(lv); }
    } else if (mapDragged && mapSamples.length >= 2) {
      const last = mapSamples[mapSamples.length - 1];
      const first = mapSamples[0];
      if (nowMs() - last.t <= 90) {
        const v = (last.y - first.y) / Math.max(8, last.t - first.t);
        const absV = Math.abs(v);
        if (absV > 0.08) {
          const boost = 1 + Math.pow(Math.max(0, absV - 0.45), 1.35) * 1.45;
          mapVel = Math.sign(v) * Math.min(16, absV * boost);
        }
      }
    }
    mapSamples = []; mapWasCoasting = false;
  }
  pressEnd();                       // 放開→回彈
  pointerActive = false; downIdx = -1;
}

canvas.addEventListener("touchstart", (e) => { e.preventDefault(); onDown(e); }, { passive: false });
canvas.addEventListener("touchmove", (e) => { e.preventDefault(); onMove(e); }, { passive: false });
canvas.addEventListener("touchend", (e) => { e.preventDefault(); onUp(e); }, { passive: false });
canvas.addEventListener("touchcancel", (e) => { onUp(e); }, { passive: false });
canvas.addEventListener("mousedown", onDown);
canvas.addEventListener("mousemove", onMove);
window.addEventListener("mouseup", onUp);
canvas.addEventListener("wheel", (e) => {
  if (scene !== "map") return;
  e.preventDefault();
  mapScroll = clamp(mapScroll - e.deltaY, mapMinScroll(), 0);
  mapVel = clamp(mapVel - e.deltaY * 0.006, -12, 12);
}, { passive: false });

// 鍵盤（桌機）：P 暫停, M 靜音
window.addEventListener("keydown", (e) => {
  if (e.key === "p" || e.key === "P") { if (scene === "game") togglePause(); }
  if (e.key === "m" || e.key === "M") { setSound(!soundOn); }
});

function togglePause() { if (scene !== "game") return; paused = !paused; }

// ============================================================
//  UI 按鈕（畫布上的矩形，render 與輸入共用）
// ============================================================
const BOOSTER_META = [
  { id: "shuffle", icon: "🔀", name: "洗牌" },
  { id: "time", icon: "⏱", name: "加時" },
  { id: "hammer", icon: "🔨", name: "鎚子" },
  { id: "color", icon: "🌈", name: "消色" },
];

// ============================================================
//  果凍按壓動畫（純視覺；點擊判定範圍維持原狀，不受縮放影響）
//  按住→壓扁(squash)；放開→回彈帶過衝(stretch)，像一顆 Q 彈軟糖。
// ============================================================
const press = {};            // id -> { down:0..1, held:bool, pop:>=0 釋放後毫秒/-1 }
let heldBtnId = null;        // 目前按住的按鈕／節點 id
function pressBegin(id) { if (heldBtnId && heldBtnId !== id) pressEnd(); const p = press[id] || (press[id] = { down: 0, held: false, pop: -1, from: 1 }); p.held = true; p.pop = -1; heldBtnId = id; }
function pressEnd() { const id = heldBtnId; heldBtnId = null; const p = id && press[id]; if (p) { p.held = false; p.from = pressScale(id); p.pop = 0; } }
function pressPoke(id) { const p = press[id] || (press[id] = { down: 0.7, held: false, pop: -1, from: 1 }); p.held = false; p.from = 0.9; p.pop = 0; } // 立刻換場景的按鈕：按下即彈一下
function updatePress(dt) {
  for (const id in press) {
    const p = press[id];
    if (p.held) p.down = Math.min(1, p.down + dt / 80);
    else if (p.pop >= 0) { p.pop += dt; if (p.pop >= 340) delete press[id]; }
    else { p.down = Math.max(0, p.down - dt / 80); if (p.down <= 0) delete press[id]; }
  }
}
function pressScale(id) {
  const p = press[id]; if (!p) return 1;
  if (p.held || p.pop < 0) return lerp(1, 0.9, Ease.outCubic(p.down));
  return lerp(p.from, 1, Ease.outBack(clamp01(p.pop / 340), 3));   // 回彈過衝
}
// 把「壓扁/拉伸」變形套在某中心點上（壓下變寬扁、過衝變高瘦）
function applyPress(id, cx, cy) {
  const s = pressScale(id); if (s === 1) return;
  const sq = s - 1, sx = s - sq * 0.45, sy = s + sq * 0.45;
  ctx.translate(cx, cy); ctx.scale(sx, sy); ctx.translate(-cx, -cy);
}

// ---- 共用果凍繪製：光澤膠囊面板 / 進度條 ----
function jellyGloss(x, y, w, h, r) {            // 上半部柔白高光（需先 clip 到形狀內）
  ctx.save(); roundRectPath(x, y, w, h, r); ctx.clip();
  const gl = ctx.createLinearGradient(0, y, 0, y + h * 0.62);
  gl.addColorStop(0, "rgba(255,255,255,0.55)"); gl.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gl; roundRectPath(x + w * 0.08, y + h * 0.12, w * 0.84, h * 0.44, (h * 0.44) / 2); ctx.fill();
  ctx.restore();
}
function jellyBar(x, y, w, h, prog, fillStyle) {
  const r = h / 2;
  roundRectPath(x, y, w, h, r); ctx.fillStyle = "rgba(0,0,0,0.26)"; ctx.fill();           // 內凹軌道
  roundRectPath(x, y, w, h, r); ctx.fillStyle = "rgba(255,255,255,0.10)"; ctx.fill();
  const fw = Math.max(h, w * clamp01(prog));
  roundRectPath(x, y, fw, h, r); ctx.fillStyle = fillStyle; ctx.fill();
  ctx.save(); roundRectPath(x, y, fw, h, r); ctx.clip();                                    // 填充頂部高光
  ctx.fillStyle = "rgba(255,255,255,0.4)"; roundRectPath(x + r * 0.5, y + h * 0.14, Math.max(0, fw - r), h * 0.34, h * 0.17); ctx.fill();
  ctx.restore();
}
function jellyPanel(x, y, w, h, r) {            // 霜面果凍卡片（對話框背板）
  r = r || 26;
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.4)"; ctx.shadowBlur = 26; ctx.shadowOffsetY = 10;
  roundRectPath(x, y, w, h, r);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "rgba(70,34,100,0.94)"); g.addColorStop(1, "rgba(42,20,64,0.94)");
  ctx.fillStyle = g; ctx.fill(); ctx.restore();
  ctx.save(); roundRectPath(x, y, w, h, r); ctx.clip();
  const gl = ctx.createLinearGradient(0, y, 0, y + h * 0.42);
  gl.addColorStop(0, "rgba(255,255,255,0.16)"); gl.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gl; ctx.fillRect(x, y, w, h * 0.42); ctx.restore();
  ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(255,255,255,0.22)"; roundRectPath(x + 0.75, y + 0.75, w - 1.5, h - 1.5, r - 0.75); ctx.stroke();
}
// ---- 世界地圖節點（虛擬化：僅建立視口可見區間，支援 1,000 關 60fps） ----
const MAP_SPACING = 92;
function mapTopY() { return SAFE.top + 130; }
function mapContentH() { return mapTopY() + (CAMPAIGN_LEVELS - 1) * MAP_SPACING + 140 + SAFE.bottom; }
function mapMinScroll() { return Math.min(0, H - mapContentH()); }
function nodeBaseY(lv) { return mapTopY() + (lv - 1) * MAP_SPACING; }
function nodeX(lv) { return W / 2 + Math.sin(lv * 0.95) * Math.min(86, W * 0.2); }
function visibleMapRange() {
  const minLv = clamp(Math.floor(((-mapScroll - tile * 2 - mapTopY()) / MAP_SPACING)) + 1, 1, CAMPAIGN_LEVELS);
  const maxLv = clamp(Math.ceil(((H - mapScroll + tile * 2 - mapTopY()) / MAP_SPACING)) + 1, 1, CAMPAIGN_LEVELS);
  return [minLv, maxLv];
}
function currentMapChapter() {
  const centerY = H * 0.45 - mapScroll - mapTopY();
  const centerLv = clamp(Math.round(centerY / MAP_SPACING) + 1, 1, CAMPAIGN_LEVELS);
  return getChapter(centerLv);
}
function jumpMapToLevel(lv) {
  lv = clamp(lv, 1, CAMPAIGN_LEVELS);
  mapVel = 0;
  mapScroll = clamp((lv - 1) * -MAP_SPACING + H * 0.3, mapMinScroll(), 0);
}
function mapNodes() {
  const [minLv, maxLv] = visibleMapRange();
  const a = [];
  for (let lv = minLv; lv <= maxLv; lv++)
    a.push({ lv, x: nodeX(lv), y: nodeBaseY(lv) + mapScroll, r: Math.max(24, tile * 0.5), unlocked: lv <= save.unlocked, stars: save.starsPerLevel[lv - 1] || 0 });
  return a;
}
function hitMapNode(x, y) {
  for (const n of mapNodes()) { const dx = x - n.x, dy = y - n.y; if (n.unlocked && dx * dx + dy * dy <= (n.r * 1.35) ** 2) return n.lv; }
  return 0;
}

function uiButtons() {
  const list = [];
  const cx = W / 2;
  const soundBtn = { id: "sound", x: W - 52 - SAFE.right, y: SAFE.top + 12, w: 40, h: 40, label: soundOn ? "🔊" : "🔇", icon: true };
  if (scene === "menu") {
    const ml = menuLayout();
    list.push({ id: "run", x: cx - 130, y: ml.btnTop, w: 260, h: 66, label: "🍬 糖果肉鴿", primary: true });
    list.push({ id: "campaign", x: cx - 130, y: ml.btnTop + 80, w: 126, h: 50, label: "闖關", small: true });
    list.push({ id: "endless", x: cx + 4, y: ml.btnTop + 80, w: 126, h: 50, label: "無盡 ♾", small: true });
    list.push({ id: "help", x: cx - 130, y: ml.btnTop + 142, w: 260, h: 44, label: "玩法說明" });
    list.push(soundBtn);
  } else if (scene === "map") {
    list.push({ id: "menu", x: SAFE.left + 12, y: SAFE.top + 12, w: 78, h: 38, label: "‹ 返回", small: true });
    list.push(soundBtn);
    list.push({ id: "ch_prev", x: SAFE.left + 12, y: SAFE.top + 56, w: 76, h: 32, label: "◀ 上章", small: true });
    list.push({ id: "ch_next", x: W - 88 - SAFE.right, y: SAFE.top + 56, w: 76, h: 32, label: "下章 ▶", small: true });
    list.push({ id: "map_latest", x: cx - 84, y: H - SAFE.bottom - 52, w: 168, h: 38, label: "📍 最新第 " + save.unlocked + " 關", small: true, accent: true });
  } else if (scene === "help") {
    list.push({ id: "back", x: cx - 90, y: H - 90 - SAFE.bottom, w: 180, h: 54, label: "返回", primary: true });
  } else if (scene === "game") {
    list.push({ id: "pause", x: W - 48 - SAFE.right, y: SAFE.top + 10, w: 38, h: 38, label: "❚❚", icon: true });
    if (!paused) {
      if (mode === "run") {
        const ts = run.consumables;
        if (ts.length) {
          const bw = Math.min(108, (Math.min(W, 440) - 24) / 3), gap = 10;
          const totalW = ts.length * bw + (ts.length - 1) * gap; let bx0 = (W - totalW) / 2; const by = H - SAFE.bottom - 60;
          ts.forEach((t, k) => list.push({ id: "tonic_" + k, x: bx0 + k * (bw + gap), y: by, w: bw, h: 54, booster: { icon: TONIC_ICON[t.id] || "🍬", name: TONICS[t.id].name }, count: 1 }));
        }
      } else {
        const bw = (Math.min(W, 440) - 20) / 5, bx0 = (W - bw * 5) / 2, by = H - SAFE.bottom - 60;
        list.push({ id: "b_popo", x: bx0 + 2, y: by, w: bw - 4, h: 54, popoSkill: true, charge: popoCharge, ready: popoCharge >= 100 });
        BOOSTER_META.forEach((bm, k) => list.push({ id: "b_" + bm.id, x: bx0 + (k + 1) * bw + 2, y: by, w: bw - 4, h: 54, booster: bm, count: boosters[bm.id] || 0, active: boosterMode === bm.id }));
      }
    }
    if (paused) {
      list.push({ id: "resume", x: cx - 110, y: H * 0.40, w: 220, h: 56, label: "繼續遊戲", primary: true });
      list.push({ id: "restart", x: cx - 110, y: H * 0.40 + 70, w: 220, h: 50, label: "重新開始" });
      list.push({ id: (mode === "endless" || mode === "run") ? "menu" : "tomap", x: cx - 110, y: H * 0.40 + 130, w: 220, h: 50, label: (mode === "endless" || mode === "run") ? "回主選單" : "回地圖" });
    }
  } else if (scene === "levelclear") {
    const last = level >= CAMPAIGN_LEVELS;
    if (!last) list.push({ id: "next", x: cx - 110, y: H * 0.64, w: 220, h: 58, label: "下一關 ▶", primary: true });
    list.push({ id: "tomap", x: cx - 110, y: H * 0.64 + (last ? 0 : 70), w: 220, h: 52, label: "回地圖", primary: last });
  } else if (scene === "gameover") {
    list.push({ id: "again", x: cx - 110, y: H * 0.66, w: 220, h: 58, label: mode === "endless" ? "再挑戰" : "再玩一次", primary: true });
    list.push({ id: mode === "endless" ? "menu" : "tomap", x: cx - 110, y: H * 0.66 + 70, w: 220, h: 50, label: mode === "endless" ? "回主選單" : "回地圖" });
  } else if (scene === "shop") {
    const L = shopLayout();
    L.cards.forEach((cd, k) => list.push({ id: "buy_" + k, x: cd.buy.x, y: cd.buy.y, w: cd.buy.w, h: cd.buy.h, label: cd.offer.sold ? "已購" : ("🪙" + cd.offer.price), small: true, primary: !cd.offer.sold && run.gold >= cd.offer.price }));
    list.push({ id: "reroll", x: L.reroll.x, y: L.reroll.y, w: L.reroll.w, h: L.reroll.h, label: "🔄 🪙" + (shop ? shop.rerollCost : 2), small: true });
    list.push({ id: "shop_next", x: L.next.x, y: L.next.y, w: L.next.w, h: L.next.h, label: "下一關 ▶", primary: true });
    list.push(soundBtn);
  } else if (scene === "run_clear" || scene === "run_over") {
    list.push({ id: "run_again", x: cx - 110, y: H * 0.62, w: 220, h: 58, label: "再來一局", primary: true });
    list.push({ id: "menu", x: cx - 110, y: H * 0.62 + 70, w: 220, h: 50, label: "回主選單" });
  }
  return list;
}
function hitButton(x, y) {
  const list = uiButtons();
  for (let i = list.length - 1; i >= 0; i--) { const b = list[i]; if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b; }
  return null;
}
function handleButton(b) {
  audioInit(); audioResume(); bgmEnsure();
  if (b.id === "b_popo") {
    if (popoCharge < 100) { sfxInvalid(); toast = { txt: "消除糖果充能波波 (" + Math.floor(popoCharge) + "%)", t: 0 }; }
    else usePopoSkill();
    return;
  }
  if (b.id.indexOf("b_") === 0) { useBooster(b.id.slice(2)); return; }
  if (b.id.indexOf("tonic_") === 0) { sfxTap(); useTonic(+b.id.slice(6)); return; }
  if (b.id.indexOf("buy_") === 0) { if (buyShopItem(+b.id.slice(4))) sfxStriped(); else sfxInvalid(); return; }
  sfxTap();
  switch (b.id) {
    case "reroll": if (!rerollShop()) sfxInvalid(); break;
    case "shop_next": shopContinue(); break;
    case "run_again": startNewRun(); break;
    case "campaign": scene = "map"; jumpMapToLevel(save.unlocked); break;
    case "ch_prev": { const cur = currentMapChapter(); jumpMapToLevel(Math.max(1, (cur.id - 2) * 100 + 1)); break; }
    case "ch_next": { const cur = currentMapChapter(); jumpMapToLevel(Math.min(CAMPAIGN_LEVELS, cur.id * 100 + 1)); break; }
    case "map_latest": jumpMapToLevel(save.unlocked); break;
    case "endless": startEndless(); break;
    case "run": startNewRun(); break;
    case "help": scene = "help"; break;
    case "back": scene = "menu"; break;
    case "sound": setSound(!soundOn); break;
    case "pause": togglePause(); break;
    case "resume": paused = false; break;
    case "restart": paused = false; retryLevel(); break;
    case "tomap": paused = false; bumpEpoch(); busy = false; scene = "map"; break;
    case "menu": paused = false; mapVel = 0; bumpEpoch(); busy = false; scene = "menu"; break;
    case "next": nextLevel(); break;
    case "again": retryLevel(); break;
  }
}

// ============================================================
//  繪製：糖果精靈快取
// ============================================================
const sprites = {};
function spriteKey(color, special) {
  if (special === SP.COLORBOMB) return "bomb";
  if (special === SP.SUPERNOVA) return "nova";
  return color + "_" + special;
}
function rebuildSprites() {
  for (const k in sprites) delete sprites[k];
  const S = Math.ceil(tile * 1.34);
  for (let color = 0; color < 6; color++) {
    sprites[spriteKey(color, SP.NONE)] = makeSprite(color, SP.NONE, S);
    sprites[spriteKey(color, SP.STRIPED_H)] = makeSprite(color, SP.STRIPED_H, S);
    sprites[spriteKey(color, SP.STRIPED_V)] = makeSprite(color, SP.STRIPED_V, S);
    sprites[spriteKey(color, SP.WRAPPED)] = makeSprite(color, SP.WRAPPED, S);
    sprites[spriteKey(color, SP.FISH)] = makeSprite(color, SP.FISH, S);
    sprites[spriteKey(color, SP.CROSS)] = makeSprite(color, SP.CROSS, S);
  }
  sprites["bomb"] = makeSprite(0, SP.COLORBOMB, S);
  sprites["nova"] = makeSprite(0, SP.SUPERNOVA, S);
}
function makeSprite(color, special, S) {
  const cv = document.createElement("canvas"); cv.width = S; cv.height = S;
  const g = cv.getContext("2d");
  drawCandyShape(g, S / 2, S / 2, tile * 0.41, color, special);
  return cv;
}
function shapePath(g, cx, cy, r, color) {
  g.beginPath();
  switch (SHAPE[color]) {
    case "square": { const s = r * 0.92, rd = r * 0.34; roundRect(g, cx - s, cy - s, 2 * s, 2 * s, rd); break; }
    case "circle": g.arc(cx, cy, r, 0, TAU); break;
    case "drop": {
      g.moveTo(cx, cy - r * 1.05);
      g.bezierCurveTo(cx + r * 0.95, cy - r * 0.4, cx + r * 0.85, cy + r * 0.9, cx, cy + r * 0.95);
      g.bezierCurveTo(cx - r * 0.85, cy + r * 0.9, cx - r * 0.95, cy - r * 0.4, cx, cy - r * 1.05);
      break;
    }
    case "triangle": {
      const R = r * 1.08, k = r * 0.3;
      const p0 = [cx, cy - R], p1 = [cx + R * 0.92, cy + R * 0.62], p2 = [cx - R * 0.92, cy + R * 0.62];
      g.moveTo((p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2);
      g.arcTo(p0[0], p0[1], p1[0], p1[1], k);
      g.arcTo(p1[0], p1[1], p2[0], p2[1], k);
      g.arcTo(p2[0], p2[1], p0[0], p0[1], k);
      g.closePath();
      break;
    }
    case "diamond":
      g.moveTo(cx, cy - r * 1.12); g.lineTo(cx + r * 0.92, cy); g.lineTo(cx, cy + r * 1.12); g.lineTo(cx - r * 0.92, cy); g.closePath();
      break;
    case "oval": g.ellipse(cx, cy, r * 0.82, r * 1.08, 0, 0, TAU); break;
  }
}
function roundRect(g, x, y, w, h, r) {
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function drawCandyShape(g, cx, cy, r, color, special) {
  if (special === SP.COLORBOMB) { drawBomb(g, cx, cy, r); return; }
  if (special === SP.SUPERNOVA) { drawSupernova(g, cx, cy, r); return; }
  if (special === SP.FISH) { drawFish(g, cx, cy, r, color); return; }
  const C = CANDY[color];
  // 投影
  g.save();
  g.shadowColor = "rgba(0,0,0,0.28)"; g.shadowBlur = r * 0.18; g.shadowOffsetY = r * 0.12;
  shapePath(g, cx, cy, r, color);
  g.fillStyle = C.base; g.fill();
  g.restore();
  // 本體徑向漸層
  shapePath(g, cx, cy, r, color);
  g.save(); g.clip();
  const rg = g.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.25);
  rg.addColorStop(0, C.light); rg.addColorStop(0.5, C.base); rg.addColorStop(1, C.dark);
  g.fillStyle = rg; g.fillRect(cx - r * 1.5, cy - r * 1.5, r * 3, r * 3);
  // 底部內陰影
  const lg = g.createLinearGradient(0, cy, 0, cy + r * 1.2);
  lg.addColorStop(0, "rgba(0,0,0,0)"); lg.addColorStop(1, "rgba(0,0,0,0.16)");
  g.fillStyle = lg; g.fillRect(cx - r * 1.5, cy - r * 0.2, r * 3, r * 1.8);
  // 頂部高光斑
  const hg = g.createRadialGradient(cx - r * 0.32, cy - r * 0.4, r * 0.05, cx - r * 0.32, cy - r * 0.4, r * 0.6);
  hg.addColorStop(0, "rgba(255,255,255,0.9)"); hg.addColorStop(0.5, "rgba(255,255,255,0.22)"); hg.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = hg; g.fillRect(cx - r * 1.5, cy - r * 1.5, r * 3, r * 2);
  if (special === SP.STRIPED_H || special === SP.STRIPED_V) drawStripes(g, cx, cy, r, special);
  g.restore();
  // 描邊
  shapePath(g, cx, cy, r, color);
  g.lineWidth = r * 0.07; g.strokeStyle = C.stroke; g.stroke();
  if (special === SP.WRAPPED) drawWrapped(g, cx, cy, r, color);
  if (special === SP.CROSS) drawCrossOverlay(g, cx, cy, r);
}
function drawFish(g, cx, cy, r, color) {
  const C = CANDY[color];
  g.save();
  g.shadowColor = "rgba(0,0,0,0.28)"; g.shadowBlur = r * 0.18; g.shadowOffsetY = r * 0.1;
  g.beginPath();
  g.ellipse(cx + r * 0.08, cy, r * 0.78, r * 0.62, 0, 0, TAU);
  g.moveTo(cx - r * 0.55, cy);
  g.lineTo(cx - r * 1.08, cy - r * 0.52);
  g.lineTo(cx - r * 0.92, cy);
  g.lineTo(cx - r * 1.08, cy + r * 0.52);
  g.closePath();
  const rg = g.createRadialGradient(cx, cy - r * 0.2, r * 0.1, cx, cy, r);
  rg.addColorStop(0, C.light); rg.addColorStop(0.6, C.base); rg.addColorStop(1, C.dark);
  g.fillStyle = rg; g.fill();
  g.lineWidth = r * 0.08; g.strokeStyle = C.stroke; g.stroke();
  g.fillStyle = "rgba(255,255,255,0.6)";
  g.beginPath(); g.ellipse(cx + r * 0.08, cy - r * 0.25, r * 0.36, r * 0.14, -0.2, 0, TAU); g.fill();
  // 可愛小魚眼睛
  g.fillStyle = "#fff"; g.beginPath(); g.arc(cx + r * 0.42, cy - r * 0.12, r * 0.16, 0, TAU); g.fill();
  g.fillStyle = "#2b1640"; g.beginPath(); g.arc(cx + r * 0.46, cy - r * 0.12, r * 0.08, 0, TAU); g.fill();
  g.restore();
}
function drawCrossOverlay(g, cx, cy, r) {
  g.save();
  g.fillStyle = "rgba(255,255,255,0.85)";
  g.fillRect(cx - r * 0.96, cy - r * 0.14, r * 1.92, r * 0.28);
  g.fillRect(cx - r * 0.14, cy - r * 0.96, r * 0.28, r * 1.92);
  g.fillStyle = "#ffe97a";
  star(g, cx, cy, r * 0.55, r * 0.22, 4);
  g.fill();
  g.strokeStyle = "#fff"; g.lineWidth = r * 0.06; g.stroke();
  g.restore();
}
function drawSupernova(g, cx, cy, r) {
  g.save();
  g.shadowColor = "rgba(255,220,100,0.75)"; g.shadowBlur = r * 0.35;
  const rg = g.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.05);
  rg.addColorStop(0, "#ffffff"); rg.addColorStop(0.35, "#ffe46b"); rg.addColorStop(0.75, "#ff5ca8"); rg.addColorStop(1, "#7b3fe4");
  star(g, cx, cy, r * 1.08, r * 0.52, 8);
  g.fillStyle = rg; g.fill();
  g.lineWidth = r * 0.08; g.strokeStyle = "rgba(255,255,255,0.9)"; g.stroke();
  g.fillStyle = "#fff";
  g.beginPath(); g.arc(cx, cy, r * 0.28, 0, TAU); g.fill();
  g.restore();
}
function drawStripes(g, cx, cy, r, special) {
  g.fillStyle = "rgba(255,255,255,0.78)";
  const bw = r * 0.26, gap = r * 0.6;
  for (let i = -1; i <= 1; i++) {
    if (special === SP.STRIPED_V) { g.fillRect(cx + i * gap - bw / 2, cy - r * 1.3, bw, r * 2.6); }
    else { g.fillRect(cx - r * 1.3, cy + i * gap - bw / 2, r * 2.6, bw); }
  }
}
function drawWrapped(g, cx, cy, r, color) {
  const C = CANDY[color];
  g.lineWidth = r * 0.16; g.strokeStyle = "rgba(255,255,255,0.55)";
  g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx + r, cy); g.moveTo(cx, cy - r); g.lineTo(cx, cy + r); g.stroke();
  g.fillStyle = "rgba(255,255,255,0.9)";
  star(g, cx, cy, r * 0.22, r * 0.1, 4);
  g.fill();
}
function drawBomb(g, cx, cy, r) {
  g.save();
  g.shadowColor = "rgba(0,0,0,0.3)"; g.shadowBlur = r * 0.2; g.shadowOffsetY = r * 0.12;
  g.beginPath(); g.arc(cx, cy, r, 0, TAU);
  const rg = g.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.2);
  rg.addColorStop(0, "#4a4566"); rg.addColorStop(0.6, "#2a2640"); rg.addColorStop(1, "#15121f");
  g.fillStyle = rg; g.fill();
  g.restore();
  g.save();
  g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.clip();
  // 彩色 sprinkles（種子固定）
  let seed = 1337;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let i = 0; i < 16; i++) {
    const a = rng() * TAU, rad = Math.sqrt(rng()) * r * 0.82;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad, rot = rng() * TAU;
    g.save(); g.translate(x, y); g.rotate(rot);
    g.fillStyle = CANDY[i % 6].base;
    roundRectFill(g, -r * 0.11, -r * 0.045, r * 0.22, r * 0.09, r * 0.045);
    g.restore();
  }
  // 高光
  const hg = g.createRadialGradient(cx - r * 0.3, cy - r * 0.38, r * 0.05, cx - r * 0.3, cy - r * 0.38, r * 0.5);
  hg.addColorStop(0, "rgba(255,255,255,0.8)"); hg.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = hg; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  g.restore();
  g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.lineWidth = r * 0.08;
  g.strokeStyle = "rgba(180,150,230,0.6)"; g.stroke();
}
function roundRectFill(g, x, y, w, h, r) { g.beginPath(); roundRect(g, x, y, w, h, r); g.fill(); }
function star(g, cx, cy, R, r, pts) {
  g.beginPath();
  for (let i = 0; i < pts * 2; i++) { const rad = i % 2 === 0 ? R : r; const a = (i / (pts * 2)) * TAU - Math.PI / 2; g[i === 0 ? "moveTo" : "lineTo"](cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); }
  g.closePath();
}

// ============================================================
//  繪製：主畫面
// ============================================================
function hex(h) { return h; }
const bgCache = { key: "", canvas: null };
function drawStageScenery(g, th, w, h) {
  const s = th.stageIdx;
  const r = Math.min(w, h) * 0.085;
  g.save();
  switch (th.motif) {
    case "lollipop_garden": {
      // 柔和糖霜雙山丘
      g.globalAlpha = 0.24; g.fillStyle = th.accent2;
      g.beginPath(); g.moveTo(0, h); g.quadraticCurveTo(w * 0.3, h * 0.72, w * 0.65, h * 0.85); g.quadraticCurveTo(w * 0.88, h * 0.92, w, h * 0.82); g.lineTo(w, h); g.closePath(); g.fill();
      g.fillStyle = th.accent1;
      g.beginPath(); g.moveTo(0, h * 0.86); g.quadraticCurveTo(w * 0.45, h * 0.78, w, h * 0.9); g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill();
      // 5 支大棒棒糖剪影
      g.globalAlpha = 0.26;
      const pts = [[0.12, 0.22, 0.9, -0.25], [0.88, 0.24, 0.85, 0.25], [0.10, 0.82, 1.15, -0.15], [0.90, 0.80, 1.1, 0.2], [0.50, 0.90, 0.95, 0.1]];
      pts.forEach(([xf, yf, sc, rot], idx) => {
        const lx = xf * w, ly = yf * h, lr = r * sc;
        g.save(); g.translate(lx, ly); g.rotate(rot);
        g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = lr * 0.16; g.beginPath(); g.moveTo(0, lr * 0.7); g.lineTo(0, lr * 2.5); g.stroke();
        g.fillStyle = idx % 2 === 0 ? th.accent1 : th.accent2; g.beginPath(); g.arc(0, 0, lr, 0, TAU); g.fill();
        g.strokeStyle = "rgba(255,255,255,0.65)"; g.lineWidth = lr * 0.14; g.beginPath();
        for (let a = 0; a < TAU * 2; a += 0.3) { const rr = lr * 0.8 * (1 - a / (TAU * 2.2)); a === 0 ? g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr) : g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
        g.stroke(); g.restore();
      });
      break;
    }
    case "donut_meadow": {
      g.globalAlpha = 0.24;
      const pts = [[0.14, 0.20, 1.0], [0.86, 0.28, 0.9], [0.12, 0.76, 1.1], [0.88, 0.72, 1.15], [0.30, 0.90, 0.95], [0.74, 0.91, 0.85]];
      pts.forEach(([xf, yf, sc], k) => {
        const dx = xf * w, dy = yf * h, dr = r * sc;
        g.save(); g.translate(dx, dy);
        g.lineWidth = dr * 0.56; g.strokeStyle = "#d99b66"; g.beginPath(); g.arc(0, 0, dr * 0.72, 0, TAU); g.stroke();
        g.lineWidth = dr * 0.38; g.strokeStyle = k % 2 === 0 ? th.accent1 : th.accent2; g.beginPath(); g.arc(0, 0, dr * 0.72, 0, TAU); g.stroke();
        g.restore();
      });
      break;
    }
    case "macaron_towers": {
      g.globalAlpha = 0.25;
      for (const side of [0, 1]) {
        const mx = side === 0 ? w * 0.1 : w * 0.9;
        for (let k = 0; k < 4; k++) {
          const my = h * (0.24 + k * 0.19), mw = r * 1.45, mh = r * 0.45;
          g.fillStyle = (k + side) % 2 === 0 ? th.accent1 : th.accent2;
          roundRectFill(g, mx - mw / 2, my - mh, mw, mh * 0.65, mh * 0.32);
          g.fillStyle = "rgba(255,255,255,0.6)";
          roundRectFill(g, mx - mw * 0.46, my - mh * 0.35, mw * 0.92, mh * 0.24, mh * 0.12);
          g.fillStyle = (k + side) % 2 === 0 ? th.accent1 : th.accent2;
          roundRectFill(g, mx - mw / 2, my - mh * 0.1, mw, mh * 0.6, mh * 0.3);
        }
      }
      break;
    }
    case "gummy_bubbles": {
      for (let k = 0; k < 14; k++) {
        const bx = hashLv(s * 31 + k * 7) * w, by = hashLv(s * 53 + k * 11) * h;
        const br = r * (0.45 + hashLv(s * 17 + k * 3) * 1.25);
        g.globalAlpha = 0.16; g.fillStyle = k % 2 === 0 ? th.accent1 : th.accent2;
        g.beginPath(); g.arc(bx, by, br, 0, TAU); g.fill();
        g.globalAlpha = 0.22; g.fillStyle = "#fff";
        g.beginPath(); g.ellipse(bx - br * 0.32, by - br * 0.35, br * 0.24, br * 0.14, -0.5, 0, TAU); g.fill();
      }
      break;
    }
    case "wafer_grid": {
      g.globalAlpha = 0.14; g.strokeStyle = th.accent2; g.lineWidth = Math.max(2, r * 0.14);
      const step = r * 1.6;
      for (let d = -h; d < w + h; d += step) {
        g.beginPath(); g.moveTo(d, 0); g.lineTo(d + h * 0.75, h); g.stroke();
        g.beginPath(); g.moveTo(d + h * 0.75, 0); g.lineTo(d, h); g.stroke();
      }
      break;
    }
    case "candy_cane_stripes": {
      g.globalAlpha = 0.11;
      const bw = r * 1.4;
      for (let k = -4; k < 14; k++) {
        g.fillStyle = k % 2 === 0 ? th.accent1 : "#ffffff";
        g.beginPath();
        const x0 = k * bw * 2.1;
        g.moveTo(x0, 0); g.lineTo(x0 + bw, 0); g.lineTo(x0 + bw - h * 0.45, h); g.lineTo(x0 - h * 0.45, h); g.closePath(); g.fill();
      }
      break;
    }
    case "chocolate_falls": {
      for (let band = 0; band < 4; band++) {
        const y0 = h * (0.18 + band * 0.22);
        g.globalAlpha = 0.16 + band * 0.03;
        g.fillStyle = band % 2 === 0 ? th.accent1 : th.accent2;
        g.beginPath(); g.moveTo(0, y0);
        for (let x = 0; x <= w; x += w / 6) {
          g.quadraticCurveTo(x + w / 12, y0 + (band % 2 === 0 ? 22 : -22), x + w / 6, y0);
        }
        g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill();
      }
      break;
    }
    case "cotton_candy_sky": {
      // 柔和斜射陽光束
      g.globalAlpha = 0.11; g.fillStyle = "#fff8dc";
      for (let k = 0; k < 4; k++) {
        g.beginPath(); g.moveTo(w * 0.1, 0); g.lineTo(w * (0.28 + k * 0.22), h); g.lineTo(w * (0.4 + k * 0.22), h); g.closePath(); g.fill();
      }
      g.globalAlpha = 0.24;
      for (const [cx, cy, cs] of [[0.18, 0.22, 0.85], [0.82, 0.26, 0.95], [0.22, 0.86, 1.05], [0.78, 0.88, 1.0]]) {
        drawCloud(cx * w, cy * h, r * cs, 0.28);
      }
      break;
    }
    case "crystal_rock_candy": {
      g.globalAlpha = 0.22;
      const spires = [[0.08, 0.86, 1.4, -0.18], [0.2, 0.92, 1.0, 0.12], [0.88, 0.88, 1.5, 0.16], [0.75, 0.93, 1.05, -0.1], [0.1, 0.26, 0.9, 0.25], [0.9, 0.24, 0.95, -0.22]];
      spires.forEach(([xf, yf, sc, rot], k) => {
        const cx = xf * w, cy = yf * h, cw = r * 0.8 * sc, ch = r * 2.1 * sc;
        g.save(); g.translate(cx, cy); g.rotate(rot);
        g.fillStyle = k % 2 === 0 ? th.accent1 : th.accent2;
        g.beginPath(); g.moveTo(0, -ch); g.lineTo(cw, -ch * 0.25); g.lineTo(cw * 0.7, ch * 0.5); g.lineTo(-cw * 0.7, ch * 0.5); g.lineTo(-cw, -ch * 0.25); g.closePath(); g.fill();
        g.fillStyle = "rgba(255,255,255,0.35)";
        g.beginPath(); g.moveTo(0, -ch); g.lineTo(cw * 0.18, -ch * 0.2); g.lineTo(-cw * 0.1, ch * 0.4); g.lineTo(-cw, -ch * 0.25); g.closePath(); g.fill();
        g.restore();
      });
      break;
    }
    case "jelly_waves": {
      for (let k = 0; k < 5; k++) {
        g.globalAlpha = 0.14; g.fillStyle = k % 2 === 0 ? th.accent1 : th.accent2;
        const base = h * (0.14 + k * 0.19);
        g.beginPath(); g.moveTo(0, base);
        g.bezierCurveTo(w * 0.3, base - 34, w * 0.7, base + 34, w, base - 10);
        g.lineTo(w, base + 46); g.bezierCurveTo(w * 0.7, base + 80, w * 0.3, base + 12, 0, base + 46); g.closePath(); g.fill();
      }
      break;
    }
    case "cupcake_carnival": {
      g.globalAlpha = 0.24;
      for (const [xf, yf, sc] of [[0.14, 0.84, 1.05], [0.86, 0.84, 1.05], [0.16, 0.24, 0.78], [0.84, 0.24, 0.78]]) {
        const cx = xf * w, cy = yf * h, cr = r * sc;
        g.fillStyle = th.accent2;
        g.beginPath(); g.moveTo(cx - cr * 0.8, cy); g.lineTo(cx + cr * 0.8, cy); g.lineTo(cx + cr * 0.58, cy + cr * 0.95); g.lineTo(cx - cr * 0.58, cy + cr * 0.95); g.closePath(); g.fill();
        g.fillStyle = th.accent1;
        g.beginPath(); g.ellipse(cx, cy - cr * 0.12, cr * 0.9, cr * 0.55, 0, 0, TAU); g.fill();
        g.beginPath(); g.ellipse(cx, cy - cr * 0.55, cr * 0.55, cr * 0.35, 0, 0, TAU); g.fill();
        g.fillStyle = "#ff4d6d"; g.beginPath(); g.arc(cx, cy - cr * 0.92, cr * 0.2, 0, TAU); g.fill();
      }
      break;
    }
    case "starlight_nebula": {
      for (const [xf, yf, sc, hasRing] of [[0.18, 0.24, 0.9, true], [0.84, 0.78, 1.25, true], [0.82, 0.22, 0.65, false], [0.16, 0.82, 0.8, false]]) {
        const px = xf * w, py = yf * h, pr = r * sc;
        g.globalAlpha = 0.24; g.fillStyle = hasRing ? th.accent1 : th.accent2;
        g.beginPath(); g.arc(px, py, pr, 0, TAU); g.fill();
        if (hasRing) {
          g.strokeStyle = "#fff0b8"; g.lineWidth = pr * 0.16;
          g.beginPath(); g.ellipse(px, py, pr * 1.65, pr * 0.38, -0.32, 0, TAU); g.stroke();
        }
      }
      break;
    }
  }
  // 頂部糖霜／裝飾條
  g.globalAlpha = 0.42;
  if (th.topTrim === "drip") {
    g.fillStyle = th.dripColor;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w, 26);
    for (let x = w; x >= 0; x -= w / 9) {
      const dip = 22 + hashLv(s * 19 + Math.round(x)) * 34;
      g.quadraticCurveTo(x - w / 18, dip, Math.max(0, x - w / 9), 20);
    }
    g.closePath(); g.fill();
  } else if (th.topTrim === "cream") {
    g.fillStyle = "rgba(255, 245, 250, 0.65)";
    for (let x = 0; x <= w + 30; x += 34) { g.beginPath(); g.arc(x, 8, 22, 0, TAU); g.fill(); }
  } else if (th.topTrim === "bunting") {
    for (let k = 0; k < 10; k++) {
      const x0 = (k / 10) * w, x1 = ((k + 1) / 10) * w;
      g.fillStyle = k % 2 === 0 ? th.accent1 : th.accent2;
      g.beginPath(); g.moveTo(x0, 0); g.lineTo(x1, 0); g.lineTo((x0 + x1) / 2, 26); g.closePath(); g.fill();
    }
  } else if (th.topTrim === "icicles") {
    g.fillStyle = "rgba(210, 245, 255, 0.6)";
    for (let x = 0; x < w; x += 26) {
      const ih = 18 + hashLv(s * 23 + x) * 30;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 26, 0); g.lineTo(x + 13, ih); g.closePath(); g.fill();
    }
  } else if (th.topTrim === "aurora") {
    const ag = g.createLinearGradient(0, 0, w, 65);
    ag.addColorStop(0, th.accent1); ag.addColorStop(0.5, th.accent2); ag.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = ag; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(w, 42); g.quadraticCurveTo(w * 0.5, 86, 0, 34); g.closePath(); g.fill();
  } else {
    for (let k = 0; k < 18; k++) {
      g.fillStyle = CANDY[k % 6].base;
      const cx = (k / 18) * w + 10, cy = 10 + (k % 3) * 10;
      g.fillRect(cx, cy, 10, 5);
    }
  }
  g.restore();
}
function renderStageStatic(g, th, w, h) {
  const lg = g.createLinearGradient(0, 0, 0, h);
  lg.addColorStop(0, th.bgTop); lg.addColorStop(0.52, th.bgMid); lg.addColorStop(1, th.bgBot);
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  const rg = g.createRadialGradient(w * 0.5, h * 0.25, 10, w * 0.5, h * 0.35, Math.max(w, h) * 0.72);
  rg.addColorStop(0, "rgba(255,255,255,0.10)"); rg.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = rg; g.fillRect(0, 0, w, h);
  drawStageScenery(g, th, w, h);
}
function drawStageAmbient(th) {
  ctx.save();
  for (let k = 0; k < 14; k++) {
    const seedX = hashLv(th.stageIdx * 41 + k * 7), seedY = hashLv(th.stageIdx * 67 + k * 13);
    if (th.ambient === "bubbles") {
      const y = ((seedY * H - clock * (0.025 + (k % 3) * 0.008)) % H + H) % H;
      const x = seedX * W + Math.sin(clock * 0.002 + k) * 12;
      const rad = 4 + (k % 4) * 2.8;
      ctx.globalAlpha = 0.20; ctx.strokeStyle = k % 2 === 0 ? th.accent1 : "#ffffff"; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.stroke();
    } else if (th.ambient === "sparkles") {
      const tw = Math.abs(Math.sin(clock * 0.003 + k * 1.3));
      drawSparkle(seedX * W, seedY * H, 2.5 + 3.5 * tw, 0.14 + 0.45 * tw, k % 2 === 0 ? th.accent2 : "#ffffff");
    } else if (th.ambient === "sprinkles") {
      const y = (seedY * H + clock * (0.018 + (k % 3) * 0.006)) % H;
      const x = seedX * W + Math.sin(clock * 0.0015 + k) * 10;
      ctx.save(); ctx.globalAlpha = 0.26; ctx.translate(x, y); ctx.rotate(clock * 0.001 + k);
      ctx.fillStyle = CANDY[k % 6].light; roundRectFill(ctx, -4, -1.6, 8, 3.2, 1.5); ctx.restore();
    } else {
      const y = (seedY * H + clock * (0.02 + (k % 3) * 0.007)) % H;
      const x = seedX * W + Math.sin(clock * 0.002 + k) * 14;
      ctx.globalAlpha = 0.24; ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(x, y, 2 + (k % 3) * 1.1, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}
function drawBackground() {
  if (mode === "campaign" && (scene === "game" || scene === "levelclear" || scene === "gameover")) {
    const th = getStageTheme(level);
    const key = th.stageIdx + "_" + W + "_" + H;
    if (bgCache.key !== key) {
      let cv = bgCache.canvas;
      if (!cv && typeof document !== "undefined") cv = document.createElement("canvas");
      if (cv && cv.getContext) {
        cv.width = Math.max(1, Math.round(W)); cv.height = Math.max(1, Math.round(H));
        const g = cv.getContext("2d");
        if (g) { renderStageStatic(g, th, W, H); bgCache.canvas = cv; bgCache.key = key; }
      }
    }
    if (bgCache.canvas && bgCache.key === key) ctx.drawImage(bgCache.canvas, 0, 0, W, H);
    else renderStageStatic(ctx, th, W, H);
    drawStageAmbient(th);
    return;
  }
  const lg = ctx.createLinearGradient(0, 0, 0, H);
  lg.addColorStop(0, "#3a1556"); lg.addColorStop(0.5, "#2a1140"); lg.addColorStop(1, "#160826");
  ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
  // 柔和糖點背景
  ctx.globalAlpha = 0.06;
  for (let i = 0; i < 8; i++) {
    const x = ((i * 97) % 100) / 100 * W, y = ((i * 53) % 100) / 100 * H;
    ctx.fillStyle = CANDY[i % 6].base; ctx.beginPath(); ctx.arc(x, y, 30 + (i % 3) * 14, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function roundRectPath(x, y, w, h, r) { ctx.beginPath(); roundRect(ctx, x, y, w, h, r); }

function drawButton(b) {
  if (b.booster || b.popoSkill) { drawBoosterButton(b); return; }
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const r = b.icon ? b.h * 0.34 : Math.min(b.h / 2, 30);   // 一般鈕做成糖果膠囊（全圓角）
  let c0, c1, glow, txt;
  if (b.primary)     { c0 = "#ff9ec8"; c1 = "#ff4d8d"; glow = "rgba(255,77,141,0.55)"; txt = "#fff"; }
  else if (b.accent) { c0 = "#74dcff"; c1 = "#3a8fe0"; glow = "rgba(80,180,255,0.5)";  txt = "#fff"; }
  else               { c0 = "rgba(255,255,255,0.32)"; c1 = "rgba(255,255,255,0.13)"; glow = null; txt = "#f6dcff"; }
  const glowy = !!glow;
  ctx.save();
  // 主 CTA 的輕微果凍呼吸（靜止時）
  if (b.primary && !press[b.id]) { const br = 1 + Math.sin(clock * 0.004) * 0.012; ctx.translate(cx, cy); ctx.scale(br, br); ctx.translate(-cx, -cy); }
  applyPress(b.id, cx, cy);
  // 軟糖本體 + 外發光
  ctx.save();
  if (glowy) { ctx.shadowColor = glow; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5; }
  const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
  g.addColorStop(0, c0); g.addColorStop(1, c1);
  ctx.fillStyle = g; roundRectPath(b.x, b.y, b.w, b.h, r); ctx.fill();
  ctx.restore();
  jellyGloss(b.x, b.y, b.w, b.h, r);                                  // 上半光澤
  ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(255,255,255,0.5)"; roundRectPath(b.x + 0.75, b.y + 0.75, b.w - 1.5, b.h - 1.5, r - 0.75); ctx.stroke();
  // 文字
  ctx.fillStyle = txt;
  ctx.font = "bold " + Math.round(b.icon ? 18 : (b.small ? b.h * 0.42 : Math.min(b.h * 0.4, 24))) + "px -apple-system, system-ui, 'PingFang TC', sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if (!glowy) { ctx.shadowColor = "rgba(40,10,50,0.4)"; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1; }
  ctx.fillText(b.label, cx, cy + 1);
  ctx.restore();
}
function drawBoosterButton(b) {
  if (b.popoSkill) {
    const cx = b.x + b.w / 2, r = b.h * 0.34, pct = clamp01((b.charge || 0) / 100);
    ctx.save();
    applyPress(b.id, cx, b.y + b.h / 2);
    ctx.save();
    if (b.ready) { ctx.shadowColor = "#74dcff"; ctx.shadowBlur = 16 + 4 * Math.sin(clock * 0.01); }
    const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
    if (b.ready) { g.addColorStop(0, "rgba(138,236,255,0.96)"); g.addColorStop(1, "rgba(63,169,245,0.94)"); }
    else { g.addColorStop(0, "rgba(255,255,255,0.24)"); g.addColorStop(1, "rgba(255,255,255,0.10)"); }
    ctx.fillStyle = g; roundRectPath(b.x, b.y, b.w, b.h, r); ctx.fill();
    ctx.restore();
    if (!b.ready && pct > 0) {
      ctx.save(); roundRectPath(b.x, b.y, b.w, b.h, r); ctx.clip();
      ctx.fillStyle = "rgba(116,220,255,0.34)";
      ctx.fillRect(b.x, b.y + b.h * (1 - pct), b.w, b.h * pct);
      ctx.restore();
    }
    jellyGloss(b.x, b.y, b.w, b.h, r);
    ctx.lineWidth = 1.4; ctx.strokeStyle = b.ready ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.42)";
    roundRectPath(b.x + 0.7, b.y + 0.7, b.w - 1.4, b.h - 1.4, r - 0.7); ctx.stroke();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if (ART.mascot && ART.mascot.width > 0) {
      const sz = 24;
      ctx.drawImage(ART.mascot, cx - sz / 2, b.y + b.h * 0.36 - sz / 2, sz, sz);
    } else {
      ctx.font = "20px -apple-system, system-ui, sans-serif";
      ctx.fillText("🛸", cx, b.y + b.h * 0.36);
    }
    ctx.font = "bold 11px -apple-system, system-ui, 'PingFang TC', sans-serif";
    ctx.fillStyle = b.ready ? "#0f3860" : "#efdcf8";
    ctx.fillText("波波雨", cx, b.y + b.h * 0.74);
    const bx = b.x + b.w - 11, by = b.y + 11;
    ctx.save(); ctx.fillStyle = b.ready ? "#ff4d8d" : "rgba(50,25,75,0.85)";
    ctx.beginPath(); ctx.arc(bx, by, 11, 0, TAU); ctx.fill(); ctx.restore();
    ctx.fillStyle = "#fff"; ctx.font = "bold 9px -apple-system, system-ui, sans-serif";
    ctx.fillText(b.ready ? "滿!" : Math.floor(b.charge || 0) + "%", bx, by + 0.5);
    ctx.restore();
    return;
  }
  const out = (b.count <= 0);
  const cx = b.x + b.w / 2, r = b.h * 0.34;
  ctx.save();
  applyPress(b.id, cx, b.y + b.h / 2);
  // 軟糖方塊本體
  ctx.save();
  if (b.active) { ctx.shadowColor = "#ffd34d"; ctx.shadowBlur = 16; }
  const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
  if (b.active) { g.addColorStop(0, "rgba(255,232,150,0.96)"); g.addColorStop(1, "rgba(255,196,70,0.94)"); }
  else { g.addColorStop(0, "rgba(255,255,255,0.28)"); g.addColorStop(1, "rgba(255,255,255,0.11)"); }
  ctx.fillStyle = g; roundRectPath(b.x, b.y, b.w, b.h, r); ctx.fill();
  ctx.restore();
  jellyGloss(b.x, b.y, b.w, b.h, r);
  ctx.lineWidth = 1.4; ctx.strokeStyle = b.active ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.42)";
  roundRectPath(b.x + 0.7, b.y + 0.7, b.w - 1.4, b.h - 1.4, r - 0.7); ctx.stroke();
  // icon + 名稱
  ctx.globalAlpha = out ? 0.4 : 1;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "20px -apple-system, system-ui, sans-serif";
  ctx.fillText(b.booster.icon, cx, b.y + b.h * 0.36);
  ctx.font = "bold 11px -apple-system, system-ui, 'PingFang TC', sans-serif"; ctx.fillStyle = b.active ? "#7a4a00" : "#efdcf8";
  ctx.fillText(b.booster.name, cx, b.y + b.h * 0.74);
  ctx.globalAlpha = 1;
  // 數量徽章（果凍圓珠）
  const bx = b.x + b.w - 11, by = b.y + 11;
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.3)"; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
  const bg = ctx.createRadialGradient(bx - 3, by - 3, 1, bx, by, 11);
  if (out) { bg.addColorStop(0, "#b6b0bf"); bg.addColorStop(1, "#7c7686"); } else { bg.addColorStop(0, "#ffb0d0"); bg.addColorStop(1, "#ff4d8d"); }
  ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(bx, by, 11, 0, TAU); ctx.fill(); ctx.restore();
  ctx.fillStyle = "#fff"; ctx.font = "bold 12px -apple-system, system-ui, sans-serif";
  ctx.fillText(b.count, bx, by + 1);
  ctx.restore();
}
function drawButtons() { for (const b of uiButtons()) drawButton(b); }

function drawCherry(g, cx, cy, r) {
  // 兩顆紅櫻桃 + 梗
  g.strokeStyle = "#6a8f3a"; g.lineWidth = r * 0.12; g.lineCap = "round";
  g.beginPath(); g.moveTo(cx, cy - r * 0.9); g.quadraticCurveTo(cx + r * 0.5, cy - r * 0.5, cx - r * 0.4, cy + r * 0.1); g.stroke();
  g.beginPath(); g.moveTo(cx, cy - r * 0.9); g.quadraticCurveTo(cx - r * 0.2, cy - r * 0.3, cx + r * 0.5, cy + r * 0.2); g.stroke();
  for (const [bx, by] of [[-r * 0.42, r * 0.45], [r * 0.5, r * 0.55]]) {
    const rr = r * 0.5;
    const rg = g.createRadialGradient(cx + bx - rr * 0.3, cy + by - rr * 0.3, rr * 0.1, cx + bx, cy + by, rr * 1.2);
    rg.addColorStop(0, "#ff8aa0"); rg.addColorStop(0.5, "#e8324f"); rg.addColorStop(1, "#a01530");
    g.fillStyle = rg; g.beginPath(); g.arc(cx + bx, cy + by, rr, 0, TAU); g.fill();
    g.fillStyle = "rgba(255,255,255,0.7)"; g.beginPath(); g.arc(cx + bx - rr * 0.3, cy + by - rr * 0.35, rr * 0.22, 0, TAU); g.fill();
  }
}
function drawStone(g, cx, cy, r) {
  const s = r * 0.96;
  g.beginPath(); roundRect(g, cx - s, cy - s, 2 * s, 2 * s, r * 0.22);
  const rg = g.createLinearGradient(cx - s, cy - s, cx + s, cy + s);
  rg.addColorStop(0, "#b7b7c0"); rg.addColorStop(0.5, "#8a8a93"); rg.addColorStop(1, "#5f5f68");
  g.fillStyle = rg; g.fill();
  g.strokeStyle = "#4a4a52"; g.lineWidth = r * 0.08; g.stroke();
  g.strokeStyle = "rgba(60,60,68,0.7)"; g.lineWidth = r * 0.05;
  g.beginPath(); g.moveTo(cx - s * 0.5, cy - s * 0.4); g.lineTo(cx + s * 0.1, cy + s * 0.05); g.lineTo(cx - s * 0.2, cy + s * 0.55); g.stroke();
  g.beginPath(); g.moveTo(cx + s * 0.55, cy - s * 0.5); g.lineTo(cx + s * 0.2, cy + s * 0.2); g.stroke();
  g.fillStyle = "rgba(255,255,255,0.28)"; g.beginPath(); g.moveTo(cx - s, cy - s); g.lineTo(cx + s * 0.2, cy - s); g.lineTo(cx - s, cy + s * 0.2); g.closePath(); g.fill();
}
function drawChocolate(g, cx, cy, r) {
  const s = r * 0.96;
  g.beginPath(); roundRect(g, cx - s, cy - s, 2 * s, 2 * s, r * 0.2);
  const rg = g.createLinearGradient(cx - s, cy - s, cx + s, cy + s);
  rg.addColorStop(0, "#a9682f"); rg.addColorStop(0.5, "#7a451c"); rg.addColorStop(1, "#4f2c10");
  g.fillStyle = rg; g.fill();
  g.save(); g.beginPath(); roundRect(g, cx - s, cy - s, 2 * s, 2 * s, r * 0.2); g.clip();
  g.strokeStyle = "rgba(40,22,8,0.85)"; g.lineWidth = r * 0.09;
  g.beginPath(); g.moveTo(cx, cy - s); g.lineTo(cx, cy + s); g.moveTo(cx - s, cy); g.lineTo(cx + s, cy); g.stroke();
  // 每一格的小高光
  for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) {
    g.fillStyle = "rgba(255,225,180,0.25)";
    roundRectFill(g, cx + sx * s - s * 0.32, cy + sy * s - s * 0.32, s * 0.4, s * 0.28, r * 0.06);
  }
  g.restore();
  g.strokeStyle = "#3a200d"; g.lineWidth = r * 0.07;
  g.beginPath(); roundRect(g, cx - s, cy - s, 2 * s, 2 * s, r * 0.2); g.stroke();
}
function drawWallTile(g, cx, cy, r) {
  const s = r * 0.96;
  g.beginPath(); roundRect(g, cx - s, cy - s, 2 * s, 2 * s, r * 0.22);
  g.fillStyle = "rgba(18, 6, 30, 0.72)"; g.fill();
  g.strokeStyle = "rgba(140, 90, 190, 0.28)"; g.lineWidth = r * 0.08; g.stroke();
}
function drawCandyAt(cand, ox, oy) {
  const armed = !!cand.wrappedArmed;
  const x = ox + cand.px + (armed ? Math.sin(clock * 0.08 + cand.pulse) * 1.4 : 0);
  const y = oy + cand.py + (armed ? Math.cos(clock * 0.09 + cand.pulse) * 1.4 : 0);
  const pulse = armed ? 1.08 + 0.08 * Math.sin(clock * 0.025) : ((cand.special !== SP.NONE && !cand.block) ? 1 + 0.03 * Math.sin(clock * 0.004 + cand.pulse) : 1);
  const sc = cand.scale * pulse;
  if (armed) {
    ctx.save();
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(clock * 0.03);
    ctx.strokeStyle = "#ffd34d";
    ctx.lineWidth = 3;
    ctx.shadowColor = "#ff9a2e";
    ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(x, y, tile * 0.48, 0, TAU); ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha = cand.alpha;
  ctx.translate(x, y);
  ctx.rotate(cand.rot);
  ctx.scale((cand.sx || 1) * sc, (cand.sy || 1) * sc);
  if (cand.block === "wall") { drawWallTile(ctx, 0, 0, tile * 0.46); }
  else if (cand.block === "stone") {
    drawStone(ctx, 0, 0, tile * 0.44);
    if ((cand.hp || 1) >= 2) {
      ctx.strokeStyle = "#ffd34d"; ctx.lineWidth = 2;
      roundRectPath(-tile * 0.38, -tile * 0.38, tile * 0.76, tile * 0.76, tile * 0.16); ctx.stroke();
    }
  }
  else if (cand.block === "choco") {
    drawChocolate(ctx, 0, 0, tile * 0.44);
    if ((cand.hp || 1) >= 2) {
      ctx.strokeStyle = "#f2be5c"; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-tile * 0.28, -tile * 0.28); ctx.lineTo(tile * 0.28, tile * 0.28);
      ctx.moveTo(tile * 0.28, -tile * 0.28); ctx.lineTo(-tile * 0.28, tile * 0.28); ctx.stroke();
    }
  }
  else if (cand.ingredient) { drawCherry(ctx, 0, 0, tile * 0.41); }
  else {
    const sp = sprites[spriteKey(cand.color, cand.special)];
    if (sp) ctx.drawImage(sp, -sp.width / 2, -sp.height / 2);
    // 特殊糖常駐週期性斜向掃光（對標 Candy Crush 特殊糖高光動態）
    if (cand.special !== SP.NONE) {
      const cyc = ((clock * 0.001 + cand.pulse) % 2.4) / 0.55;
      if (cyc < 1) {
        const sr = tile * 0.41;
        const pos = lerp(-sr * 1.4, sr * 1.4, cyc);
        ctx.save();
        ctx.beginPath(); ctx.arc(0, 0, sr, 0, TAU); ctx.clip();
        ctx.rotate(-0.65);
        const sg = ctx.createLinearGradient(pos - sr * 0.35, 0, pos + sr * 0.35, 0);
        sg.addColorStop(0, "rgba(255,255,255,0)");
        sg.addColorStop(0.5, "rgba(255,255,255,0.62)");
        sg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = sg;
        ctx.fillRect(pos - sr * 0.35, -sr * 1.5, sr * 0.7, sr * 3);
        ctx.restore();
      }
    }
  }
  ctx.restore();

  // 雙層方塊徽章
  if ((cand.block === "stone" || cand.block === "choco") && (cand.hp || 1) >= 2) {
    ctx.save(); ctx.fillStyle = "#ffd34d"; ctx.font = "bold " + Math.round(tile * 0.28) + "px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 4;
    ctx.fillText("2", x, y);
    ctx.restore();
  }
  // 變色龍彩虹光環
  if (cand.chameleon && !cand.block) {
    const r = tile * 0.44;
    ctx.save();
    ctx.strokeStyle = "hsl(" + Math.round((clock * 0.18) % 360) + ", 90%, 68%)";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([tile * 0.14, tile * 0.1]);
    ctx.beginPath(); ctx.arc(x, y, r, clock * 0.002, clock * 0.002 + TAU); ctx.stroke();
    ctx.setLineDash([]); ctx.restore();
  }
  // 驚喜禮盒緞帶
  if (cand.mystery && !cand.block) {
    const r = tile * 0.41;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = "rgba(255,215,90,0.85)";
    ctx.fillRect(-r, -tile * 0.05, r * 2, tile * 0.1);
    ctx.fillRect(-tile * 0.05, -r, tile * 0.1, r * 2);
    ctx.fillStyle = "#fff"; ctx.font = "bold " + Math.round(tile * 0.36) + "px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0,0,0,0.7)"; ctx.shadowBlur = 4;
    ctx.fillText("?", 0, 1);
    ctx.restore();
  }
  // 甘草糖鎖柵欄
  if (cand.locked) {
    const r = tile * 0.44;
    ctx.save(); ctx.translate(x, y);
    ctx.strokeStyle = "#3b234a"; ctx.lineWidth = 4;
    roundRectPath(-r, -r, r * 2, r * 2, r * 0.25); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, -r * 0.85); ctx.lineTo(r * 0.85, r * 0.85);
    ctx.moveTo(r * 0.85, -r * 0.85); ctx.lineTo(-r * 0.85, r * 0.85);
    ctx.stroke();
    ctx.strokeStyle = "rgba(220,180,255,0.65)"; ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
  // 倒數炸彈徽章
  if (cand.bomb > 0) {
    const bx = x + tile * 0.22, by = y - tile * 0.22, br = tile * 0.22;
    const danger = cand.bomb <= 3;
    ctx.save();
    ctx.fillStyle = danger ? (Math.sin(clock * 0.02) > 0 ? "#ff2e4c" : "#801020") : "#231a30";
    ctx.beginPath(); ctx.arc(bx, by, br, 0, TAU); ctx.fill();
    ctx.strokeStyle = danger ? "#ffd34d" : "#fff"; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = "bold " + Math.round(tile * 0.25) + "px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(cand.bomb, bx, by + 0.5);
    ctx.restore();
  }
  // 冰封外殼（不隨候選縮放，畫在上層；支援 1～2 層）
  if (cand.frozen > 0) {
    const r = tile * 0.46;
    ctx.save(); ctx.globalAlpha = cand.alpha * (cand.frozen >= 2 ? 0.94 : 0.82);
    ctx.translate(x, y);
    roundRectPath(-r, -r, 2 * r, 2 * r, r * 0.3);
    const ig = ctx.createLinearGradient(-r, -r, r, r);
    ig.addColorStop(0, cand.frozen >= 2 ? "rgba(180,230,255,0.75)" : "rgba(200,235,255,0.55)");
    ig.addColorStop(0.5, "rgba(150,210,255,0.35)");
    ig.addColorStop(1, "rgba(220,245,255,0.65)");
    ctx.fillStyle = ig; ctx.fill();
    ctx.strokeStyle = cand.frozen >= 2 ? "#7fe2ff" : "rgba(255,255,255,0.8)"; ctx.lineWidth = cand.frozen >= 2 ? 3 : 2; ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.7); ctx.lineTo(-r * 0.1, -r * 0.2); ctx.moveTo(r * 0.2, -r * 0.5); ctx.lineTo(r * 0.6, 0); ctx.stroke();
    if (cand.frozen >= 2) {
      ctx.fillStyle = "#fff"; ctx.font = "bold " + Math.round(tile * 0.28) + "px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("2", 0, 0);
    }
    ctx.restore();
  }
}

function drawBoard() {
  // 棋盤底盤（果凍糖盤：漸層 + 柔陰影 + 內緣高光）
  ctx.save();
  roundRectPath(boardX - 8, boardY - 8, boardPx + 16, boardPx + 16, 20);
  const tg = ctx.createLinearGradient(0, boardY - 8, 0, boardY + boardPx + 8);
  tg.addColorStop(0, "rgba(74,34,104,0.5)"); tg.addColorStop(1, "rgba(26,12,44,0.55)");
  ctx.fillStyle = tg; ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6; ctx.fill();
  ctx.restore();
  ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(255,255,255,0.13)"; roundRectPath(boardX - 7, boardY - 7, boardPx + 14, boardPx + 14, 19); ctx.stroke();
  // 高連擊氛圍光環（comboStreak >= 3）
  if (scene === "game" && comboStreak >= 3) {
    const auraAlpha = clamp01(0.28 + Math.min(comboStreak, 12) * 0.04) * (0.75 + 0.25 * Math.sin(clock * 0.01));
    ctx.save();
    ctx.globalAlpha = auraAlpha;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = comboStreak >= 7 ? "#ff7ad9" : "#ffd34d";
    ctx.shadowColor = comboStreak >= 7 ? "#ff4d8d" : "#ffd34d";
    ctx.shadowBlur = 18;
    roundRectPath(boardX - 9, boardY - 9, boardPx + 18, boardPx + 18, 21);
    ctx.stroke();
    ctx.restore();
  }
  // 格底 + 果凍凹槽
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const i = idx(r, c), x = boardX + c * tile, y = boardY + r * tile;
    if (cells[i] && cells[i].block === "wall") continue;
    ctx.fillStyle = (r + c) % 2 === 0 ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.03)";
    roundRectPath(x + 1, y + 1, tile - 2, tile - 2, 9); ctx.fill();
    if (jelly[i] > 0) {
      roundRectPath(x + 1, y + 1, tile - 2, tile - 2, 9);
      const jg = ctx.createLinearGradient(0, y + 1, 0, y + tile - 1);
      if (jelly[i] >= 2) { jg.addColorStop(0, "rgba(196,146,255,0.72)"); jg.addColorStop(1, "rgba(140,80,228,0.6)"); }
      else { jg.addColorStop(0, "rgba(184,134,252,0.46)"); jg.addColorStop(1, "rgba(140,80,228,0.32)"); }
      ctx.fillStyle = jg; ctx.fill();
      ctx.save(); roundRectPath(x + 1, y + 1, tile - 2, tile - 2, 9); ctx.clip();
      ctx.fillStyle = "rgba(255,255,255,0.3)"; roundRectFill(ctx, x + 3, y + 3, tile - 6, (tile - 6) * 0.4, 5); ctx.restore();
      ctx.strokeStyle = "rgba(232,202,255,0.6)"; ctx.lineWidth = 1.5; roundRectPath(x + 3, y + 3, tile - 6, tile - 6, 7); ctx.stroke();
      if (jelly[i] >= 2) { ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.font = "bold " + Math.round(tile * 0.3) + "px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("2", x + tile / 2, y + tile / 2); }
    }
  }
  // 輸送帶底軌與箭頭
  for (const belt of conveyors) {
    for (let k = 0; k < belt.length; k++) {
      const i = belt[k], nextI = belt[(k + 1) % belt.length];
      const cx = boardX + homeX(colOf(i)), cy = boardY + homeY(rowOf(i));
      const dx = colOf(nextI) - colOf(i), dy = rowOf(nextI) - rowOf(i);
      const dir = (k === belt.length - 1 && Math.abs(dx) > 1) ? (dx < 0 ? 1 : -1) : (dx >= 0 ? 1 : -1);
      ctx.save();
      ctx.fillStyle = "rgba(116, 220, 255, 0.14)";
      roundRectFill(ctx, boardX + colOf(i) * tile + 2, boardY + rowOf(i) * tile + 2, tile - 4, tile - 4, 8);
      ctx.strokeStyle = "rgba(140, 235, 255, 0.48)"; ctx.lineWidth = 2;
      const shift = ((clock * 0.025) % 1 - 0.5) * tile * 0.25 * dir;
      ctx.beginPath();
      ctx.moveTo(cx + shift - dir * tile * 0.1, cy - tile * 0.14);
      ctx.lineTo(cx + shift + dir * tile * 0.1, cy);
      ctx.lineTo(cx + shift - dir * tile * 0.1, cy + tile * 0.14);
      ctx.stroke();
      ctx.restore();
    }
  }
  // 傳送門渦流環
  const portalCols = ["#5df2ff", "#ff8ef0"];
  for (const pt of portals) {
    const pcol = portalCols[(pt.colIdx || 0) % portalCols.length];
    for (const [cellIdx, isIn] of [[pt.in, true], [pt.out, false]]) {
      const px = boardX + homeX(colOf(cellIdx));
      const py = boardY + homeY(rowOf(cellIdx)) + (isIn ? tile * 0.38 : -tile * 0.38);
      ctx.save();
      ctx.strokeStyle = pcol; ctx.lineWidth = 2.6;
      ctx.shadowColor = pcol; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.ellipse(px, py, tile * 0.38, tile * 0.11, 0, 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }
  const ox = boardX, oy = boardY;
  // 道具瞄準提示
  if (boosterMode) {
    const a = 0.4 + 0.25 * Math.sin(clock * 0.008);
    ctx.fillStyle = "rgba(255,210,80," + (a * 0.18).toFixed(3) + ")"; ctx.fillRect(boardX, boardY, boardPx, boardPx);
  }
  // 選取高亮
  if (selIdx >= 0) {
    const x = boardX + colOf(selIdx) * tile, y = boardY + rowOf(selIdx) * tile;
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 3;
    roundRectPath(x + 2, y + 2, tile - 4, tile - 4, 8); ctx.stroke();
  }
  // 提示呼吸環
  if (hintShown && hintMove) {
    const a = 0.3 + 0.3 * Math.sin(clock * 0.006);
    for (const hi of hintMove) {
      const x = boardX + colOf(hi) * tile, y = boardY + rowOf(hi) * tile;
      ctx.strokeStyle = "rgba(255,240,150," + a.toFixed(2) + ")"; ctx.lineWidth = 3;
      roundRectPath(x + 3, y + 3, tile - 6, tile - 6, 8); ctx.stroke();
    }
  }
  // 糖果
  for (let i = 0; i < N; i++) { const cand = cells[i]; if (cand) drawCandyAt(cand, ox, oy); }
  // 水果掉落關卡：底部有效出口欄顯示動態發光向下箭頭（對標 Candy Crush 出口引導）
  if (scene === "game" && mode === "campaign" && hasObjType(OBJ.INGREDIENT)) {
    const bounceY = Math.sin(clock * 0.007) * 3;
    ctx.save();
    ctx.strokeStyle = "rgba(130, 255, 165, 0.85)";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (let c = 0; c < COLS; c++) {
      const bot = cells[idx(ROWS - 1, c)];
      if (bot && bot.block === "wall") continue;
      const ax = boardX + homeX(c), ay = boardY + boardPx + 4 + bounceY;
      ctx.beginPath();
      ctx.moveTo(ax - tile * 0.16, ay - 3);
      ctx.lineTo(ax, ay + 4);
      ctx.lineTo(ax + tile * 0.16, ay - 3);
      ctx.stroke();
    }
    ctx.restore();
  }
  // 殘局／低時間目標高亮提示環
  if (scene === "game" && mode === "campaign" && !paused) {
    const targetCells = [];
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (jelly[i] > 0 || (c && (c.frozen > 0 || c.locked || c.bomb > 0 || c.block === "stone" || c.block === "choco"))) targetCells.push(i);
    }
    if (targetCells.length > 0 && (targetCells.length <= 4 || timeLeft <= 10)) {
      const a = 0.35 + 0.4 * Math.abs(Math.sin(clock * 0.009));
      ctx.save();
      ctx.strokeStyle = "rgba(255,222,89," + a.toFixed(2) + ")";
      ctx.lineWidth = 2.4;
      for (const ti of targetCells) {
        const tx = boardX + colOf(ti) * tile, ty = boardY + rowOf(ti) * tile;
        roundRectPath(tx + 3, ty + 3, tile - 6, tile - 6, 8); ctx.stroke();
      }
      ctx.restore();
    }
  }
  // 特效
  drawEffects(ox, oy);
  // 粒子
  drawParticles(ox, oy);
  // 浮動分數
  drawFloaters(ox, oy);
}
function drawEffects(ox, oy) {
  for (const e of effects) {
    const p = e.t / e.dur, alpha = 1 - p;
    if (e.kind === "beam") {                                   // 條紋糖：多層糖果雷射光束(外暈 + 白熾核心 + 行進亮掃 + 端點星芒)
      const col = CANDY[clamp(e.color, 0, 5)] || CANDY[0];
      const th = tile * (0.56 - p * 0.14);
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.shadowColor = col.base; ctx.shadowBlur = tile * 0.6;
      if (e.orient === "h") {
        const y = oy + homeY(e.r);
        const lg = ctx.createLinearGradient(0, y - th, 0, y + th);
        lg.addColorStop(0, "rgba(255,255,255,0)"); lg.addColorStop(0.24, col.light); lg.addColorStop(0.5, "#ffffff"); lg.addColorStop(0.76, col.light); lg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = lg; ctx.fillRect(ox, y - th, boardPx, th * 2);
        // 中心高熱白芯線
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.fillRect(ox, y - th * 0.18, boardPx, th * 0.36);
        ctx.shadowBlur = 0;
        const sx = ox + (p * 1.3) * boardPx;
        const sg = ctx.createLinearGradient(sx - tile, 0, sx + tile, 0);
        sg.addColorStop(0, "rgba(255,255,255,0)"); sg.addColorStop(0.5, "rgba(255,255,255,0.98)"); sg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.globalAlpha = alpha * 0.9; ctx.fillStyle = sg; ctx.fillRect(ox, y - th, boardPx, th * 2);
        for (let k = 0; k < 5; k++) drawSparkle(ox + ((p * 1.4 + k * 0.22) % 1) * boardPx, y + Math.sin(k * 2 + p * 6) * th * 0.45, tile * 0.16 * (0.6 + 0.4 * Math.sin(p * 8 + k)), alpha * 0.95, "#ffffff");
        drawSparkle(ox + 4, y, tile * 0.26, alpha * 0.85, col.light);
        drawSparkle(ox + boardPx - 4, y, tile * 0.26, alpha * 0.85, col.light);
      } else {
        const x = ox + homeX(e.c);
        const lg = ctx.createLinearGradient(x - th, 0, x + th, 0);
        lg.addColorStop(0, "rgba(255,255,255,0)"); lg.addColorStop(0.24, col.light); lg.addColorStop(0.5, "#ffffff"); lg.addColorStop(0.76, col.light); lg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = lg; ctx.fillRect(x - th, oy, th * 2, boardPx);
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.fillRect(x - th * 0.18, oy, th * 0.36, boardPx);
        ctx.shadowBlur = 0;
        const sy = oy + (p * 1.3) * boardPx;
        const sg = ctx.createLinearGradient(0, sy - tile, 0, sy + tile);
        sg.addColorStop(0, "rgba(255,255,255,0)"); sg.addColorStop(0.5, "rgba(255,255,255,0.98)"); sg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.globalAlpha = alpha * 0.9; ctx.fillStyle = sg; ctx.fillRect(x - th, oy, th * 2, boardPx);
        for (let k = 0; k < 5; k++) drawSparkle(x + Math.sin(k * 2 + p * 6) * th * 0.45, oy + ((p * 1.4 + k * 0.22) % 1) * boardPx, tile * 0.16 * (0.6 + 0.4 * Math.sin(p * 8 + k)), alpha * 0.95, "#ffffff");
        drawSparkle(x, oy + 4, tile * 0.26, alpha * 0.85, col.light);
        drawSparkle(x, oy + boardPx - 4, tile * 0.26, alpha * 0.85, col.light);
      }
      ctx.restore();
    } else if (e.kind === "ring") {                            // 包裝糖：雙層果凍衝擊波(支援 5×5 big + 雙同心環 + 星芒)
      const x = ox + homeX(e.c), y = oy + homeY(e.r), col = CANDY[clamp(e.color, 0, 5)] || CANDY[0];
      const ep = Ease.outCubic(p), maxR = e.big ? tile * 3.5 : tile * 2.5, rad = ep * maxR;
      ctx.save(); ctx.globalAlpha = alpha;
      if (p < 0.5) {
        const ba = 1 - p / 0.5;
        const flashR = e.big ? tile * 1.9 : tile * 1.35;
        const bg = ctx.createRadialGradient(x, y, 0, x, y, flashR);
        bg.addColorStop(0, "rgba(255,255,255," + (0.94 * ba).toFixed(2) + ")"); bg.addColorStop(0.5, col.light); bg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, y, flashR, 0, TAU); ctx.fill();
      }
      ctx.shadowColor = col.base; ctx.shadowBlur = tile * 0.45;
      ctx.lineWidth = tile * 0.44 * (1 - p * 0.55); ctx.strokeStyle = col.light;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.lineWidth = tile * 0.14 * (1 - p * 0.5); ctx.strokeStyle = "rgba(255,255,255,0.96)";
      ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.stroke();
      // 內層延遲白金衝擊波
      if (p > 0.15) {
        const rad2 = Ease.outCubic((p - 0.15) / 0.85) * maxR * 0.78;
        ctx.globalAlpha = alpha * 0.75;
        ctx.strokeStyle = "#ffe98a"; ctx.lineWidth = tile * 0.11 * (1 - p * 0.6);
        ctx.beginPath(); ctx.arc(x, y, rad2, 0, TAU); ctx.stroke();
      }
      ctx.restore();
    } else if (e.kind === "bolts") {                           // 彩虹球／UFO 光束：青彩電弧外暈 + 白芯閃電 + 著彈衝擊環
      const x = ox + homeX(e.c), y = oy + homeY(e.r), col = CANDY[clamp(e.color, 0, 5)] || CANDY[0];
      ctx.save(); ctx.globalAlpha = alpha; ctx.lineJoin = "round"; ctx.lineCap = "round";
      for (let n = 0; n < e.targets.length; n++) {
        const ti = e.targets[n], off = (e.jag && e.jag[n]) || [[0, 0], [0, 0], [0, 0]];
        const tx = ox + homeX(colOf(ti)), ty = oy + homeY(rowOf(ti));
        const js = [];
        for (let k = 1; k <= 3; k++) { const t = k / 3; js.push([lerp(x, tx, t) + off[k - 1][0] * tile, lerp(y, ty, t) + off[k - 1][1] * tile]); }
        ctx.shadowColor = "#74dcff"; ctx.shadowBlur = tile * 0.48;
        ctx.strokeStyle = col.light; ctx.lineWidth = tile * 0.18;
        ctx.beginPath(); ctx.moveTo(x, y); for (const [jx, jy] of js) ctx.lineTo(jx, jy); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.shadowBlur = 0; ctx.strokeStyle = "rgba(255,255,255,0.98)"; ctx.lineWidth = tile * 0.065;
        ctx.beginPath(); ctx.moveTo(x, y); for (const [jx, jy] of js) ctx.lineTo(jx, jy); ctx.lineTo(tx, ty); ctx.stroke();
        // 目標點擴散衝擊圈 + 星芒
        ctx.strokeStyle = "rgba(143, 231, 255, " + (alpha * 0.75).toFixed(2) + ")"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(tx, ty, tile * (0.24 + p * 0.34), 0, TAU); ctx.stroke();
        drawSparkle(tx, ty, tile * 0.28 * (0.7 + 0.3 * Math.sin(p * 10)), alpha, col.light);
      }
      drawSparkle(x, y, tile * 0.38, alpha, "#ffffff");
      ctx.restore();
    } else if (e.kind === "pop") {                              // 消除果凍擴散環 + 中心光斑
      const x = ox + homeX(e.c), y = oy + homeY(e.r);
      const col = CANDY[clamp(e.color, 0, 5)] || CANDY[0];
      const ep = Ease.outCubic(p);
      ctx.save();
      const cr = tile * (0.36 + ep * 0.62);
      ctx.globalAlpha = alpha * 0.75; ctx.lineWidth = tile * 0.15 * (1 - p);
      ctx.strokeStyle = col.light; ctx.beginPath(); ctx.arc(x, y, cr, 0, TAU); ctx.stroke();
      const br = tile * (0.5 + ep * 0.4);
      const rg = ctx.createRadialGradient(x, y, 0, x, y, br);
      rg.addColorStop(0, "rgba(255,255,255," + (0.85 * alpha).toFixed(2) + ")"); rg.addColorStop(0.55, col.light); rg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalAlpha = alpha * 0.5; ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, br, 0, TAU); ctx.fill();
      ctx.restore();
    } else if (e.kind === "flash") {                            // 特殊糖引爆：整盤糖果光暈
      const cx = ox + boardPx / 2, cy = oy + boardPx / 2;
      ctx.save();
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, boardPx * 0.75);
      rg.addColorStop(0, "rgba(255,255,255," + (0.55 * alpha).toFixed(2) + ")");
      rg.addColorStop(0.45, "rgba(255,236,250," + (0.26 * alpha).toFixed(2) + ")");
      rg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = rg; ctx.fillRect(ox, oy, boardPx, boardPx);
      ctx.restore();
    } else if (e.kind === "fish") {                             // 糖果小魚飛行軌跡（帶閃粉氣泡尾跡）
      const sx = ox + homeX(e.c), sy = oy + homeY(e.r);
      const tx = ox + homeX(e.tc), ty = oy + homeY(e.tr);
      const ep = Ease.inOutCubic(p);
      const fx = lerp(sx, tx, ep), fy = lerp(sy, ty, ep) - Math.sin(p * Math.PI) * tile * 1.1;
      const col = CANDY[clamp(e.color, 0, 5)] || CANDY[0];
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.strokeStyle = col.light; ctx.lineWidth = tile * 0.12;
      ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo((sx + tx) / 2, Math.min(sy, ty) - tile * 1.2, fx, fy); ctx.stroke();
      ctx.setLineDash([]);
      for (let d = 1; d <= 3; d++) {
        const dp = clamp01(ep - d * 0.09);
        const dx = lerp(sx, tx, dp), dy = lerp(sy, ty, dp) - Math.sin(dp * Math.PI) * tile * 1.1;
        drawSparkle(dx, dy, tile * 0.13, alpha * (1 - d * 0.22), "#ffffff");
      }
      drawFish(ctx, fx, fy, tile * 0.36, clamp(e.color, 0, 5));
      if (p > 0.72) drawSparkle(tx, ty, tile * 0.48 * (1 - (p - 0.72) * 3.5), alpha, "#fff");
      ctx.restore();
    } else if (e.kind === "nova") {                             // 超新星糖：菱形虹彩衝擊波
      const x = ox + homeX(e.c), y = oy + homeY(e.r);
      const ep = Ease.outCubic(p), rad = ep * tile * 3.8;
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.shadowColor = "#ffd34d"; ctx.shadowBlur = tile * 0.5;
      ctx.strokeStyle = "#ffe97a"; ctx.lineWidth = tile * 0.36 * (1 - p * 0.6);
      ctx.beginPath();
      ctx.moveTo(x, y - rad); ctx.lineTo(x + rad, y); ctx.lineTo(x, y + rad); ctx.lineTo(x - rad, y); ctx.closePath();
      ctx.stroke();
      drawSparkle(x, y, tile * 0.9 * (1 - p * 0.5), alpha, "#ffffff");
      ctx.restore();
    }
  }
}
function drawParticles(ox, oy) {
  for (const p of particles) {
    const lifeP = p.t / p.life, a = lifeP > 0.6 ? 1 - (lifeP - 0.6) / 0.4 : 1;
    const aa = clamp01(a);
    ctx.save(); ctx.globalAlpha = aa; ctx.translate(ox + p.x, oy + p.y); ctx.rotate(p.rot);
    const s = p.size * (1 - lifeP * 0.6);
    ctx.fillStyle = p.color;
    if (p.shape === 1) { roundRectFill(ctx, -s, -s, s * 2, s * 2, s * 0.5); }                 // 圓角軟糖塊
    else if (p.shape === 2) { ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s, s); ctx.lineTo(-s, s); ctx.closePath(); ctx.fill(); }
    else {                                                                                     // 圓珠果凍 + 高光
      ctx.beginPath(); ctx.arc(0, 0, s, 0, TAU); ctx.fill();
      ctx.globalAlpha = aa * 0.85; ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath(); ctx.arc(-s * 0.32, -s * 0.32, s * 0.36, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}
function drawFloaters(ox, oy) {
  for (const f of floaters) {
    const p = f.t / f.dur, e = Ease.outCubic(p);
    const y = oy + f.y + f.vy * e;
    const a = p > 0.5 ? 1 - (p - 0.5) / 0.5 : 1;
    const sc = p < 0.3 ? Ease.outBack2(p / 0.3) * 1.15 : 1.15 - 0.15 * ((p - 0.3) / 0.7);
    ctx.save(); ctx.globalAlpha = clamp01(a); ctx.translate(ox + f.x, y); ctx.scale(sc, sc);
    ctx.font = "bold " + f.size + "px -apple-system, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.strokeText(f.txt, 0, 0);
    ctx.fillStyle = f.color; ctx.fillText(f.txt, 0, 0);
    ctx.restore();
  }
}
function drawBanner() {
  if (!banner) return;
  const t = banner.t, dur = banner.dur || 950;
  const holdEnd = dur * 0.65;
  let sc, a;
  if (t < 260) { sc = Ease.outBack(t / 260, 2.6) * 1.25; a = t / 260; }
  else if (t < holdEnd) { sc = 1.25 - 0.25 * ((t - 260) / Math.max(1, holdEnd - 260)); a = 1; }
  else { const k = (t - holdEnd) / Math.max(1, dur - holdEnd); sc = 1 + k * 0.3; a = 1 - k; }
  const word = banner.word || banner.txt || "";
  const boostSc = banner.depth >= 5 ? 1.12 : 1;
  ctx.save(); ctx.globalAlpha = clamp01(a);
  ctx.translate(W / 2, H * 0.32);
  ctx.rotate(-0.06);
  ctx.scale(sc * boostSc, sc * boostSc);
  ctx.font = "bold " + (word.length >= 6 ? 34 : 46) + "px -apple-system, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(40,10,55,0.65)"; ctx.shadowBlur = 14; ctx.shadowOffsetY = 3;
  const col = banner.color || (banner.depth >= 7 ? "hsl(" + (clock * 0.2 % 360) + ",90%,65%)" : (BANNER_WORDS[banner.depth] ? ({ "甜!": "#FFD23E", "美味!": "#FF9A2E", "銷魂!": "#FF4D5E", "狂甜!": "#A95EE8", "爆擊!": "#3FA9F5" })[word] || "#FFD23E" : "#FFD23E"));
  ctx.lineWidth = 6; ctx.strokeStyle = "rgba(72,16,58,0.92)"; ctx.strokeText(word, 0, 0);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255,0.65)"; ctx.strokeText(word, 0, 0);
  ctx.fillStyle = col; ctx.fillText(word, 0, 0);
  if (banner.depth >= 4) {
    for (let s = 0; s < 4; s++) {
      const ang = clock * 0.004 + (s * TAU) / 4;
      drawSparkle(Math.cos(ang) * 95, Math.sin(ang) * 30, 5 + 2 * Math.sin(clock * 0.01 + s), clamp01(a) * 0.9, "#fff6b0");
    }
  }
  if (banner.sub) {
    ctx.font = "bold 15px -apple-system, system-ui, 'PingFang TC', sans-serif";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(60,12,50,0.85)"; ctx.strokeText(banner.sub, 0, 32);
    ctx.fillStyle = "#fff5d6"; ctx.fillText(banner.sub, 0, 32);
  } else if (banner.streak >= 3) {
    ctx.font = "bold 17px -apple-system, system-ui, 'PingFang TC', sans-serif";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(60,12,50,0.85)"; ctx.strokeText("🔥 " + banner.streak + " 連擊", 0, 34);
    ctx.fillStyle = "#ffe98a"; ctx.fillText("🔥 " + banner.streak + " 連擊", 0, 34);
  }
  ctx.restore();
}
function drawFlyers() {
  if (!flyers.length) return;
  for (const f of flyers) {
    const p = clamp01(f.t / f.dur), e = Ease.inOutCubic(p), u = 1 - e;
    const x = u * u * f.sx + 2 * u * e * f.cx + e * e * f.ex;
    const y = u * u * f.sy + 2 * u * e * f.cy + e * e * f.ey;
    const rad = 5 + 3 * Math.sin(p * Math.PI);
    ctx.save();
    ctx.globalAlpha = 1 - p * 0.2;
    ctx.fillStyle = f.color;
    ctx.shadowColor = f.color; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(x - 1.5, y - 1.5, rad * 0.35, 0, TAU); ctx.fill();
    ctx.restore();
  }
}
function drawToast() {
  if (!toast) return;
  const a = toast.t < 200 ? toast.t / 200 : toast.t > 1000 ? 1 - (toast.t - 1000) / 200 : 1;
  ctx.save(); ctx.globalAlpha = clamp01(a);
  ctx.font = "bold 22px -apple-system, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff"; ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 8;
  ctx.fillText(toast.txt, W / 2, boardY + boardPx / 2);
  ctx.restore();
}
function drawConfetti() {
  if (!confetti) return;
  for (const c of confetti) { ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot); ctx.fillStyle = c.color; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); ctx.restore(); }
}

// ---------- HUD ----------
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); const m = (s / 60) | 0, ss = s % 60; return m + ":" + (ss < 10 ? "0" : "") + ss; }
function drawHUD() {
  if (mode === "run") { drawRunHUD(); return; }
  const top = SAFE.top + 8, barW = boardPx, barH = 13;
  ctx.textBaseline = "middle";
  // 第一行：目標標籤（左）+ 分數（右）
  ctx.font = "bold 16px -apple-system, system-ui, 'PingFang TC', sans-serif"; ctx.textAlign = "left"; ctx.fillStyle = "#fff";
  let head;
  if (mode === "endless") head = "♾ 無盡模式" + (endlessLevelUps > 0 ? "  ×" + (1 + endlessLevelUps * 0.16).toFixed(2) : "");
  else {
    const bossTag = levelCfg && levelCfg.boss ? "👑 " : "";
    const objTag = levelObjs.length > 1 ? "雙目標" : (OBJ_ICON[objType] + " " + OBJ_LABEL[objType]);
    head = bossTag + "第 " + level + " 關　" + objTag;
  }
  ctx.fillText(head, boardX, top + 12);
  ctx.textAlign = "right"; ctx.font = "bold 22px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#fff";
  ctx.fillText(levelScore.toLocaleString(), boardX + boardPx, top + 13);
  // 第二行：單／雙目標進度條（無盡模式不畫）
  const barY = top + 34;
  if (mode !== "endless") {
    if (hudBarPulse > 0) {
      ctx.save();
      ctx.globalAlpha = hudBarPulse * 0.65;
      ctx.shadowColor = "#ffd34d"; ctx.shadowBlur = 14;
      ctx.strokeStyle = "#ffe98a"; ctx.lineWidth = 2;
      roundRectPath(boardX - 2, barY - 2, barW + 4, barH + 4, barH / 2 + 2); ctx.stroke();
      ctx.restore();
    }
    if (levelObjs.length > 1) {
      const halfW = (barW - 8) / 2;
      levelObjs.slice(0, 2).forEach((o, k) => {
        const bx = boardX + k * (halfW + 8);
        const [cur, goal] = singleObjProgress(o);
        const prog = clamp01(cur / (goal || 1));
        const g = ctx.createLinearGradient(bx, 0, bx + halfW, 0);
        g.addColorStop(0, singleObjMet(o) ? "#ffd34d" : "#7be0a4");
        g.addColorStop(1, singleObjMet(o) ? "#ff9a2e" : "#48e6c0");
        jellyBar(bx, barY, halfW, barH, prog, g);
        ctx.font = "bold 10px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const met = singleObjMet(o);
        const ic = o.type === OBJ.COLLECT && CANDY[o.color] ? "●" : OBJ_ICON[o.type];
        const lbl = met ? "✓ 完成" : (o.type === OBJ.SCORE ? (cur / 1000).toFixed(1) + "k/" + (goal / 1000).toFixed(1) + "k" : (cur + "/" + goal));
        if (met) {
          ctx.fillStyle = "#fff";
          ctx.fillText(ic + " " + lbl, bx + halfW / 2, barY + barH / 2);
        } else if (o.type === OBJ.COLLECT && CANDY[o.color]) {
          ctx.fillStyle = CANDY[o.color].light;
          ctx.fillText("● " + lbl, bx + halfW / 2, barY + barH / 2);
        } else {
          ctx.fillText(ic + " " + lbl, bx + halfW / 2, barY + barH / 2);
        }
      });
    } else {
      const o = levelObjs[0] || { type: objType, goal: objGoal };
      const [cur, goal] = objProgress();
      const prog = clamp01(cur / (goal || 1));
      const g = ctx.createLinearGradient(boardX, 0, boardX + barW, 0); g.addColorStop(0, "#7be0a4"); g.addColorStop(1, "#48e6c0");
      jellyBar(boardX, barY, barW, barH, prog, g);
      ctx.font = "bold 11px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const met = singleObjMet(o);
      let label = met ? "✓ 目標達成" : (objType === OBJ.SCORE ? cur.toLocaleString() + " / " + goal.toLocaleString() : cur + " / " + goal);
      if (!met && o.type === OBJ.COLLECT && CANDY[o.color]) {
        ctx.fillStyle = CANDY[o.color].light;
        label = "● 收糖 " + cur + " / " + goal;
      }
      ctx.fillText(label, boardX + barW / 2, barY + barH / 2);
    }
    // 進度條 3 星門檻釘標（1★ / 2★ / 3★，滿三星亮冰藍 Sugar Star 光輝）
    const sugarGlow = liveStarsEarned >= 3;
    [0.45, 0.78, 1.0].forEach((th, sIdx) => {
      const sx = boardX + barW * th - (sIdx === 2 ? 7 : 0), sy = barY + barH / 2;
      const earned = liveStarsEarned > sIdx;
      const pop = starAnimTimers[sIdx] > 0 ? 1 + 0.45 * Math.sin((starAnimTimers[sIdx] / 520) * Math.PI) : 1;
      ctx.save(); ctx.translate(sx, sy); ctx.scale(pop, pop);
      star(ctx, 0, 0, earned ? 7 : 5.5, earned ? 3.2 : 2.5, 5);
      ctx.fillStyle = earned ? (sugarGlow ? "#7fe2ff" : "#FFD23E") : "rgba(255,255,255,0.34)";
      if (earned) { ctx.shadowColor = sugarGlow ? "#74dcff" : "#FFD23E"; ctx.shadowBlur = 8; }
      ctx.fill();
      ctx.restore();
    });
  }
  // 第三行：時間條
  const tY = top + 54, low = timeLeft <= 10;
  const tp = clamp01(timeLeft / levelTimeTotal);
  let tcol;
  if (low) { const blink = 0.5 + 0.5 * Math.sin(clock * 0.02); tcol = "rgba(255," + Math.round(80 * blink) + "," + Math.round(80 * blink) + ",1)"; }
  else { const g2 = ctx.createLinearGradient(boardX, 0, boardX + barW, 0); g2.addColorStop(0, "#ffd34d"); g2.addColorStop(1, "#ff9a2e"); tcol = g2; }
  jellyBar(boardX, tY, barW, barH, tp, tcol);
  ctx.font = "bold 12px -apple-system, system-ui, sans-serif"; ctx.fillStyle = low ? "#fff" : "#5c2a6e"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("⏱ " + fmtTime(timeLeft), boardX + barW / 2, tY + barH / 2 + 0.5);
  // 里程碑新機制橫幅
  if (mechanicBanner) {
    const p = mechanicBanner.t / mechanicBanner.dur;
    const a = p < 0.12 ? p / 0.12 : p > 0.85 ? (1 - p) / 0.15 : 1;
    ctx.save(); ctx.globalAlpha = clamp01(a);
    const bw = Math.min(W - 24, 380), bx = (W - bw) / 2, by = Math.max(top + 72, boardY - 34);
    roundRectPath(bx, by, bw, 28, 14);
    ctx.fillStyle = "rgba(32, 12, 56, 0.88)"; ctx.fill();
    ctx.strokeStyle = "rgba(255, 211, 77, 0.75)"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = "#ffe98a"; ctx.font = "bold 12px -apple-system, system-ui, 'PingFang TC', sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(mechanicBanner.txt, W / 2, by + 14);
    ctx.restore();
  } else if (levelIntroBanner) {
    const p = levelIntroBanner.t / levelIntroBanner.dur;
    const a = p < 0.15 ? p / 0.15 : p > 0.8 ? (1 - p) / 0.2 : 1;
    ctx.save(); ctx.globalAlpha = clamp01(a);
    const bw = Math.min(W - 28, 340), bx = (W - bw) / 2, by = Math.max(top + 72, boardY - 34);
    roundRectPath(bx, by, bw, 28, 14);
    ctx.fillStyle = "rgba(44, 18, 74, 0.88)"; ctx.fill();
    ctx.strokeStyle = "rgba(143, 231, 255, 0.75)"; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = "#e8f8ff"; ctx.font = "bold 12px -apple-system, system-ui, 'PingFang TC', sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(levelIntroBanner.txt, W / 2, by + 14);
    ctx.restore();
  }
}

function drawStars(cx, cy, n, size, animMs) {
  for (let i = 0; i < 3; i++) {
    const x = cx + (i - 1) * size * 1.65;
    // 先畫半透明空星槽
    ctx.save(); ctx.translate(x, cy);
    star(ctx, 0, 0, size, size * 0.45, 5);
    ctx.fillStyle = "rgba(255,255,255,0.16)"; ctx.fill();
    ctx.restore();
    if (i < n) {
      const startAt = i * 280;
      const p = animMs == null ? 1 : clamp01((animMs - startAt) / 260);
      if (p <= 0) continue;
      const sc = animMs == null ? 1 : Ease.outBack2(p);
      ctx.save(); ctx.translate(x, cy); ctx.scale(sc, sc);
      if (p < 0.85) {
        ctx.save(); ctx.globalAlpha = (1 - p) * 0.7;
        ctx.fillStyle = "#ff9ec8"; ctx.beginPath(); ctx.arc(0, 0, size * (1.2 + p * 0.5), 0, TAU); ctx.fill();
        ctx.restore();
      }
      star(ctx, 0, 0, size, size * 0.45, 5);
      ctx.fillStyle = "#FFD23E"; ctx.shadowColor = "#FFD23E"; ctx.shadowBlur = 14; ctx.fill();
      if (p > 0.5) drawSparkle(-size * 0.45, -size * 0.45, size * 0.28 * (1 - Math.abs(p - 0.75)), 0.9, "#ffffff");
      ctx.restore();
    }
  }
}

// ---------- 各場景覆蓋 ----------
function drawMenuBackground() {
  if (ART.menuBg && ART.menuBg.width > 0 && ART.menuBg.height > 0) {
    const iw = ART.menuBg.width, ih = ART.menuBg.height;
    const scale = Math.max(W / iw, H / ih);
    const dw = iw * scale, dh = ih * scale;
    ctx.drawImage(ART.menuBg, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else {
    const lg = ctx.createLinearGradient(0, 0, 0, H);
    lg.addColorStop(0, "#ffb8de"); lg.addColorStop(0.45, "#ffd7b8"); lg.addColorStop(0.75, "#c59bf0"); lg.addColorStop(1, "#62349e");
    ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
  }
  // 輕柔飄浮棉花糖雲
  for (let k = 0; k < 4; k++) {
    const span = W + 220;
    const x = ((k * 0.28 * W + clock * (0.008 + k * 0.002)) % span) - 110;
    const y = SAFE.top + 54 + (k % 2) * 38;
    drawCloud(x, y, 22 + (k % 3) * 6, 0.32);
  }
  // 糖粉星塵閃爍
  for (let k = 0; k < 16; k++) {
    const xf = hashLv(k + 501), yf = 0.08 + hashLv(k + 601) * 0.72;
    const tw = Math.abs(Math.sin(clock * 0.0028 + k * 1.1));
    drawSparkle(xf * W, yf * H, 2.5 + 3.5 * tw, 0.2 + 0.65 * tw, k % 2 === 0 ? "#ffffff" : "#fff0b0");
  }
  // 下半柔暗糖漿底幕（讓按鈕與文字在亮麗樂園上依然極度清晰）
  const scrim = ctx.createLinearGradient(0, H * 0.42, 0, H);
  scrim.addColorStop(0, "rgba(38, 12, 66, 0)");
  scrim.addColorStop(0.32, "rgba(38, 12, 66, 0.56)");
  scrim.addColorStop(1, "rgba(22, 8, 38, 0.86)");
  ctx.fillStyle = scrim; ctx.fillRect(0, H * 0.42, W, H * 0.58);
}
function drawMascot(cx, cy, size, pokeT) {
  const bob = Math.sin(clock * 0.0032) * (size * 0.028);
  const breathe = 1 + Math.sin(clock * 0.0032 + 0.6) * 0.025;
  let jx = 0, jy = 0, jRot = Math.sin(clock * 0.0018) * 0.03, sx = 2 - breathe, sy = breathe;
  if (pokeT >= 0) {
    const p = clamp01(pokeT / mascotPoke.dur);
    const jump = Math.sin(p * Math.PI);
    jy = -jump * size * 0.14;
    jRot = Math.sin(p * Math.PI * 3) * 0.14 * (1 - p);
    const sq = 1 + Math.sin(p * Math.PI * 2.5) * 0.14 * (1 - p);
    sx *= sq; sy *= (2 - sq);
  }
  ctx.save();
  // 腳下柔光底座
  const glow = ctx.createRadialGradient(cx, cy + size * 0.42, size * 0.04, cx, cy + size * 0.42, size * 0.42);
  glow.addColorStop(0, "rgba(255, 220, 245, 0.65)");
  glow.addColorStop(0.55, "rgba(255, 140, 200, 0.25)");
  glow.addColorStop(1, "rgba(255, 140, 200, 0)");
  ctx.fillStyle = glow; ctx.beginPath(); ctx.ellipse(cx, cy + size * 0.42, size * 0.42, size * 0.13, 0, 0, TAU); ctx.fill();

  ctx.translate(cx + jx, cy + bob + jy);
  ctx.rotate(jRot);
  ctx.scale(sx, sy);
  if (ART.mascot && ART.mascot.width > 0 && ART.mascot.height > 0) {
    const ratio = ART.mascot.width / ART.mascot.height;
    const dh = size, dw = size * ratio;
    ctx.shadowColor = "rgba(70, 15, 65, 0.35)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
    ctx.drawImage(ART.mascot, -dw / 2, -dh / 2, dw, dh);
  } else {
    // 圖片載入中退回可愛矢量糖果球
    ctx.fillStyle = "#ff7eb3"; ctx.beginPath(); ctx.arc(0, 0, size * 0.34, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(-size * 0.1, -size * 0.04, size * 0.05, 0, TAU); ctx.arc(size * 0.1, -size * 0.04, size * 0.05, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function drawMenu() {
  drawMenuBackground();
  const ml = menuLayout();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  // 標題
  ctx.save(); ctx.translate(W / 2, ml.titleY);
  const bob = Math.sin(clock * 0.002) * 3.5; ctx.translate(0, bob);
  const tsize = Math.min(54, W * 0.13);
  ctx.font = "bold " + tsize + "px -apple-system, system-ui, 'PingFang TC', 'Microsoft JhengHei', sans-serif";
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(130,20,85,0.65)"; ctx.shadowBlur = 16;
  const w1 = ctx.measureText("糖果").width, w2 = ctx.measureText("消消樂").width;
  const totalW = w1 + w2, sx = -totalW / 2, baseY = 0;
  ctx.lineWidth = 7; ctx.strokeStyle = "#5c164e";
  ctx.strokeText("糖果", sx, baseY); ctx.strokeText("消消樂", sx + w1, baseY);
  ctx.fillStyle = "#fff"; ctx.fillText("糖果", sx, baseY);
  const g = ctx.createLinearGradient(sx + w1, 0, sx + totalW, 0); g.addColorStop(0, "#ff7eb3"); g.addColorStop(1, "#ffd34d");
  ctx.fillStyle = g; ctx.fillText("消消樂", sx + w1, baseY);
  ctx.shadowBlur = 0; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  // 副標膠囊
  const sub = "🍬 Candy Pop · 1000 關糖果樂園";
  ctx.font = "bold 13px -apple-system, system-ui, 'PingFang TC', sans-serif";
  const sw = ctx.measureText(sub).width + 26;
  roundRectPath(-sw / 2, 18, sw, 26, 13);
  ctx.fillStyle = "rgba(64, 22, 92, 0.72)"; ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.45)"; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = "#fff0fa"; ctx.fillText(sub, 0, 31);
  ctx.restore();

  // 可愛吉祥物「糖寶波波 Popo」（可點擊互動）
  drawMascot(ml.mascotX, ml.mascotY, ml.mascotSize, mascotPoke.t);

  drawButtons();
  // 最佳成績膠囊
  const statsTxt = "闖關 " + Math.min(save.unlocked, CAMPAIGN_LEVELS) + "/" + CAMPAIGN_LEVELS + "　·　★ " + save.totalStars + "/" + (CAMPAIGN_LEVELS * 3) + "　·　無盡最高 " + save.endlessBest.toLocaleString();
  ctx.font = "bold 12px -apple-system, system-ui, 'PingFang TC', sans-serif";
  const stW = Math.min(W - 24, ctx.measureText(statsTxt).width + 26);
  roundRectPath(W / 2 - stW / 2, ml.statsY - 14, stW, 28, 14);
  ctx.fillStyle = "rgba(28, 10, 48, 0.68)"; ctx.fill();
  ctx.fillStyle = "#f2dfff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(statsTxt, W / 2, ml.statsY);
  // 首頁互動粒子與氣泡文字
  drawParticles(0, 0);
  drawFloaters(0, 0);
}
function drawHelp() {
  drawBackground();
  ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.textBaseline = "middle";
  ctx.font = "bold 30px -apple-system, system-ui, sans-serif"; ctx.fillText("玩法說明", W / 2, SAFE.top + 52);
  const lines = [
    ["🔄", "交換相鄰糖果，3 顆同色連線即消除，限時衝達目標"],
    ["🐟", "2×2 方塊 → 糖果小魚（31 關解鎖）：自動飛擊關鍵目標"],
    ["🍬", "4 連 → 條紋糖；T／L 形 → 包裝糖（3×3 爆炸）"],
    ["⚡", "4+3 十字／大 L → 十字星糖（151 關）：全盤十字＋加時"],
    ["🌈", "5 連 → 彩虹球；6 連以上 → 超新星糖（351 關）：雙層破防"],
    ["🔒", "糖鎖／硬石塊／輸送帶／炸彈／傳送門隨 1,000 關逐步登場"],
    ["👑", "每 10 關為魔王關，過關額外贈送強化道具！"],
  ];
  ctx.textAlign = "left";
  let y = SAFE.top + 108;
  const lx = Math.max(20, W / 2 - 168);
  for (const [ic, tx] of lines) {
    ctx.font = "20px -apple-system, system-ui, sans-serif"; ctx.fillText(ic, lx, y);
    ctx.font = "14px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#e9d8f5"; ctx.fillText(tx, lx + 30, y);
    ctx.fillStyle = "#fff";
    y += 40;
  }
  drawButtons();
}
function drawPauseOverlay() {
  ctx.fillStyle = "rgba(10,4,18,0.72)"; ctx.fillRect(0, 0, W, H);
  const pw = Math.min(W - 36, 300), px = (W - pw) / 2, py = H * 0.30 - 52, ph = (H * 0.40 + 196) - py;
  jellyPanel(px, py, pw, ph, 30);
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
  ctx.shadowColor = "rgba(255,126,179,0.5)"; ctx.shadowBlur = 14;
  ctx.font = "bold 34px -apple-system, system-ui, sans-serif"; ctx.fillText("暫停中", W / 2, H * 0.30);
  ctx.shadowBlur = 0;
}
function drawLevelClear() {
  drawConfetti();
  ctx.fillStyle = "rgba(10,4,18,0.5)"; ctx.fillRect(0, 0, W, H);
  const last = level >= CAMPAIGN_LEVELS;
  const pw = Math.min(W - 36, 320), px = (W - pw) / 2, py = H * 0.24, ph = (H * 0.64 + (last ? 70 : 140)) - py;
  jellyPanel(px, py, pw, ph, 30);
  drawMascot(W / 2, py - 10, 74, -1);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "bold 40px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#fff";
  ctx.shadowColor = "rgba(255,210,80,0.7)"; ctx.shadowBlur = 18;
  ctx.fillText("第 " + level + " 關 完成！", W / 2, H * 0.30);
  ctx.shadowBlur = 0;
  drawStars(W / 2, H * 0.42, lastStars, 26, clearStarAnim);
  ctx.font = "18px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#e9d8f5";
  ctx.fillText("本關得分 " + (levelScore - lastTimeBonus).toLocaleString(), W / 2, H * 0.50);
  ctx.fillStyle = "#7be0a4";
  ctx.fillText("時間獎勵 +" + lastTimeBonus.toLocaleString(), W / 2, H * 0.50 + 28);
  ctx.font = "bold 22px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#fff";
  ctx.fillText("合計 " + levelScore.toLocaleString(), W / 2, H * 0.50 + 60);
  if (bossRewardText) {
    ctx.font = "bold 14px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#ffd34d";
    ctx.fillText(bossRewardText, W / 2, H * 0.50 + 88);
  }
  drawButtons();
}
function drawGameOver() {
  drawBackground();
  if (lastWin || confetti) drawConfetti();
  ctx.fillStyle = "rgba(10,4,18,0.45)"; ctx.fillRect(0, 0, W, H);
  const pw = Math.min(W - 36, 320), px = (W - pw) / 2, py = H * 0.24, ph = (H * 0.66 + 130) - py;
  jellyPanel(px, py, pw, ph, 30);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "bold 40px -apple-system, system-ui, sans-serif";
  ctx.shadowColor = lastWin ? "rgba(255,210,80,0.7)" : "rgba(255,77,141,0.5)"; ctx.shadowBlur = 18;
  ctx.fillStyle = "#fff";
  const title = lastWin ? "🎉 全部通關！" : (mode === "endless" ? "時間到！" : "挑戰失敗");
  ctx.fillText(title, W / 2, H * 0.30);
  ctx.shadowBlur = 0;
  ctx.font = "18px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#e9d8f5";
  ctx.fillText(mode === "endless" ? "無盡模式" : "第 " + level + " 關 · " + OBJ_LABEL[objType], W / 2, H * 0.42);
  ctx.font = "bold 36px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#fff";
  ctx.fillText(levelScore.toLocaleString() + " 分", W / 2, H * 0.49);
  if (newBest) { ctx.font = "bold 20px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#FFD23E"; ctx.fillText("✨ 新紀錄！", W / 2, H * 0.55); }
  else { ctx.font = "15px -apple-system, system-ui, sans-serif"; ctx.fillStyle = "#cdbce0"; ctx.fillText("最高 " + (mode === "endless" ? save.endlessBest : save.bestScore).toLocaleString(), W / 2, H * 0.55); }
  drawButtons();
}
// ---------- 世界地圖 ----------
// ---------- 世界地圖：虛擬化 1,000 關糖果樂園 ----------
let mapDecor = null;
const GUM_COLORS = [
  { base: "#ff6f9c", light: "#ffd0e0" }, { base: "#5dc8ff", light: "#d6f0ff" },
  { base: "#8fe070", light: "#e3ffd0" }, { base: "#ffd24d", light: "#fff0c0" },
  { base: "#c79bff", light: "#efe0ff" }, { base: "#ff9a5a", light: "#ffe0c8" },
];
function hashLv(n) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b) >>> 0;
  return (x >>> 0) / 4294967296;
}
function buildMapDecor() {
  // 僅建少數視口固定裝飾（雲朵與星塵）；每關沿路糖果即時依 hashLv(lv) 繪製，支援 1,000 關零記憶體負擔
  const d = { clouds: [], sparkles: [] };
  for (let k = 0; k < 7; k++) d.clouds.push({ xf: hashLv(k + 11), yf: (k + 0.5) / 7, s: tile * (0.42 + hashLv(k + 31) * 0.45), alpha: 0.38 + hashLv(k + 51) * 0.35, drift: (0.25 + hashLv(k + 71) * 0.5) * (k % 2 === 0 ? 1 : -1) });
  for (let k = 0; k < 24; k++) d.sparkles.push({ xf: hashLv(k + 101), yf: hashLv(k + 201), r: 2 + hashLv(k + 301) * 3.5, phase: hashLv(k + 401) * TAU, col: k % 2 === 0 ? "#ffffff" : "#fff0b0" });
  mapDecor = d;
}
function drawMapBackground(ch) {
  const cols = (ch && ch.mapColors) || ["#ffd9ef", "#d8b0f0", "#a87adf", "#7b54bf"];
  const lg = ctx.createLinearGradient(0, 0, 0, H);
  lg.addColorStop(0, cols[0]); lg.addColorStop(0.4, cols[1]); lg.addColorStop(0.75, cols[2]); lg.addColorStop(1, cols[3]);
  ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(W * 0.5, H * 0.02, 10, W * 0.5, H * 0.02, H * 0.55);
  rg.addColorStop(0, "rgba(255,255,255,0.45)"); rg.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
}
function drawCloud(x, y, s, a) {
  ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = "#ffffff";
  for (const [dx, dy, r] of [[-1, 0.1, 0.95], [-0.35, -0.4, 1.25], [0.5, -0.25, 1.05], [1.1, 0.15, 0.85], [0.2, 0.35, 0.9]]) {
    ctx.beginPath(); ctx.arc(x + dx * s, y + dy * s, r * s, 0, TAU); ctx.fill();
  }
  ctx.restore();
}
function drawSparkle(x, y, r, a, col) {
  ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = col; ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0); ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
  ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0); ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
  ctx.fill(); ctx.restore();
}
function drawLollipop(x, y, r, rot, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.strokeStyle = "rgba(255,255,255,0.92)"; ctx.lineWidth = r * 0.15; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(0, r * 0.7); ctx.lineTo(0, r * 2.3); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  g.addColorStop(0, "#fff"); g.addColorStop(1, col.light); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = col.base; ctx.lineWidth = r * 0.17; ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.beginPath();
  for (let a = 0; a < TAU * 2.3; a += 0.25) { const rr = r * 0.85 * (1 - a / (TAU * 2.5)); const px = Math.cos(a) * rr, py = Math.sin(a) * rr; a === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py); }
  ctx.stroke();
  ctx.restore();
}
function drawGumdrop(x, y, r, col) {
  ctx.save(); ctx.translate(x, y);
  ctx.beginPath(); ctx.moveTo(-r, r * 0.55); ctx.quadraticCurveTo(-r * 1.05, -r * 0.6, 0, -r * 0.95); ctx.quadraticCurveTo(r * 1.05, -r * 0.6, r, r * 0.55); ctx.closePath();
  const g = ctx.createLinearGradient(0, -r, 0, r * 0.55); g.addColorStop(0, col.light); g.addColorStop(1, col.base); ctx.fillStyle = g; ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.55)"; for (let k = 0; k < 9; k++) { const px = (((k * 53) % 100) / 100 - 0.5) * r * 1.4, py = (((k * 37) % 100) / 100) * r * 1.3 - r * 0.85; ctx.beginPath(); ctx.arc(px, py, r * 0.06, 0, TAU); ctx.fill(); }
  ctx.fillStyle = "rgba(255,255,255,0.5)"; ctx.beginPath(); ctx.ellipse(-r * 0.3, -r * 0.4, r * 0.16, r * 0.26, -0.4, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawDonut(x, y, r, col) {
  ctx.save(); ctx.translate(x, y); ctx.lineCap = "butt";
  ctx.lineWidth = r * 0.6; ctx.strokeStyle = "#e3a76a"; ctx.beginPath(); ctx.arc(0, 0, r * 0.7, 0, TAU); ctx.stroke();
  ctx.lineWidth = r * 0.42; ctx.strokeStyle = col.base; ctx.beginPath(); ctx.arc(0, 0, r * 0.7, 0, TAU); ctx.stroke();
  const sp = ["#ffffff", "#ff5d8d", "#5dd0ff", "#9be86f", "#ffd24d"];
  for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + 0.4; ctx.save(); ctx.translate(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); ctx.rotate(a + 1); ctx.fillStyle = sp[k % sp.length]; ctx.fillRect(-r * 0.13, -r * 0.05, r * 0.26, r * 0.1); ctx.restore(); }
  ctx.restore();
}
function drawMapCandy(it, x, y) {
  if (it.kind === "lollipop") drawLollipop(x, y, it.r, it.rot, it.col);
  else if (it.kind === "gumdrop") drawGumdrop(x, y, it.r, it.col);
  else drawDonut(x, y, it.r, it.col);
}

function drawMap() {
  if (!mapDecor) buildMapDecor();
  const curCh = currentMapChapter();
  drawMapBackground(curCh);
  // 飄動的雲（固定視口層）
  for (const c of mapDecor.clouds) {
    let x = c.xf * W + clock * 0.012 * c.drift; const span = W + 240; x = ((x % span) + span) % span - 120;
    drawCloud(x, c.yf * H, c.s, c.alpha);
  }
  const nodes = mapNodes();
  const kinds = ["lollipop", "gumdrop", "donut"];
  // 沿路糖果裝飾（僅對可見節點即時依確定性 hash 繪製）
  for (const n of nodes) {
    const r1 = hashLv(n.lv * 3 + 1), r2 = hashLv(n.lv * 7 + 5), r3 = hashLv(n.lv * 13 + 9);
    const nodeRight = n.x > W / 2;
    const xf = nodeRight ? 0.10 + r1 * 0.12 : 0.78 + r1 * 0.12;
    const yc = n.y + (r2 - 0.5) * MAP_SPACING * 0.36;
    const it = { kind: kinds[Math.floor(r3 * kinds.length)], r: tile * (0.38 + r2 * 0.22), rot: (r1 - 0.5) * 0.5, col: GUM_COLORS[n.lv % GUM_COLORS.length] };
    drawMapCandy(it, xf * W, yc + Math.sin(clock * 0.002 + r3 * TAU) * tile * 0.08);
    // 每章第 1 關（1, 101, 201...）顯示章節里程牌
    if ((n.lv - 1) % 100 === 0) {
      const ch = getChapter(n.lv);
      const pw = Math.min(W - 40, 260), px = (W - pw) / 2, py = n.y - n.r - 44;
      ctx.save();
      roundRectPath(px, py, pw, 26, 13);
      ctx.fillStyle = "rgba(26, 10, 46, 0.72)"; ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = "#ffe98a"; ctx.font = "bold 12px -apple-system, system-ui, 'PingFang TC', sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(ch.icon + " 第 " + ch.id + " 章 · " + ch.name + " (" + ch.range[0] + "–" + ch.range[1] + ")", W / 2, py + 13);
      ctx.restore();
    }
  }

  // 糖果小路：寬白底路 + 粉色虛線中心
  if (nodes.length >= 2) {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = Math.max(11, tile * 0.46);
    ctx.beginPath(); for (let k = 0; k < nodes.length; k++) { const n = nodes[k]; k === 0 ? ctx.moveTo(n.x, n.y) : ctx.lineTo(n.x, n.y); } ctx.stroke();
    ctx.strokeStyle = "rgba(255,150,200,0.9)"; ctx.lineWidth = Math.max(3, tile * 0.1); ctx.setLineDash([tile * 0.2, tile * 0.24]);
    ctx.beginPath(); for (let k = 0; k < nodes.length; k++) { const n = nodes[k]; k === 0 ? ctx.moveTo(n.x, n.y) : ctx.lineTo(n.x, n.y); } ctx.stroke();
    ctx.setLineDash([]);
  }
  // 節點（果凍糖珠：放射漸層＋高光＋按壓壓扁＋魔王金邊）
  for (const n of nodes) {
    if (n.y < -tile * 1.6 || n.y > H + tile * 1.6) continue;
    const cfg = getLevelConfig(n.lv);
    const isBoss = cfg.boss;
    ctx.save();
    applyPress("node" + n.lv, n.x, n.y);
    // 本體
    ctx.save();
    ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, TAU);
    const g = ctx.createRadialGradient(n.x - n.r * 0.34, n.y - n.r * 0.42, n.r * 0.1, n.x, n.y, n.r * 1.05);
    if (n.unlocked) {
      if (isBoss) { g.addColorStop(0, "#fff5b8"); g.addColorStop(0.5, "#ffb84d"); g.addColorStop(1, "#e65100"); ctx.shadowColor = "rgba(255,210,70,0.7)"; }
      else { g.addColorStop(0, "#ffd9ec"); g.addColorStop(0.5, "#ff84b8"); g.addColorStop(1, "#ff3d83"); ctx.shadowColor = "rgba(255,77,141,0.5)"; }
      ctx.shadowBlur = 14; ctx.shadowOffsetY = 3;
    } else { g.addColorStop(0, "rgba(154,128,184,0.72)"); g.addColorStop(1, "rgba(96,72,128,0.6)"); }
    ctx.fillStyle = g; ctx.fill(); ctx.restore();
    // 高光
    if (n.unlocked) { ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.beginPath(); ctx.ellipse(n.x - n.r * 0.3, n.y - n.r * 0.42, n.r * 0.4, n.r * 0.24, -0.5, 0, TAU); ctx.fill(); }
    // 描邊
    ctx.lineWidth = isBoss ? 3.2 : 2.5;
    ctx.strokeStyle = n.unlocked ? (isBoss ? "#ffe57f" : "rgba(255,255,255,0.92)") : "rgba(255,255,255,0.32)";
    ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, TAU); ctx.stroke();
    // 關號 / 鎖 / 目標圖示
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if (n.unlocked) {
      ctx.fillStyle = "#fff"; ctx.shadowColor = "rgba(150,30,90,0.55)"; ctx.shadowBlur = 4;
      const fs = n.lv >= 100 ? n.r * 0.68 : n.r * 0.84;
      ctx.font = "bold " + Math.round(fs) + "px -apple-system, system-ui, sans-serif"; ctx.fillText(n.lv, n.x, n.y - n.r * 0.08);
      ctx.shadowBlur = 0; ctx.font = Math.round(n.r * 0.48) + "px sans-serif";
      const iconStr = (isBoss ? "👑" : "") + OBJ_ICON[cfg.obj];
      ctx.fillText(iconStr, n.x, n.y + n.r * 0.5);
    } else { ctx.fillStyle = "rgba(255,255,255,0.75)"; ctx.font = Math.round(n.r * 0.9) + "px sans-serif"; ctx.fillText("🔒", n.x, n.y); }
    // 星星
    if (n.unlocked) {
      for (let s = 0; s < 3; s++) {
        const sx = n.x + (s - 1) * n.r * 0.62, sy = n.y - n.r - 10;
        ctx.save(); ctx.translate(sx, sy); star(ctx, 0, 0, n.r * 0.24, n.r * 0.1, 5);
        ctx.fillStyle = s < n.stars ? "#FFD23E" : "rgba(255,255,255,0.45)";
        if (s < n.stars) { ctx.shadowColor = "#FFD23E"; ctx.shadowBlur = 8; }
        ctx.fill(); ctx.restore();
      }
    }
    ctx.restore();
  }
  // 前景閃爍星星
  for (const sp of mapDecor.sparkles) { const tw = Math.abs(Math.sin(clock * 0.003 + sp.phase)); drawSparkle(sp.xf * W, sp.yf * H, sp.r * (0.6 + 0.4 * tw), 0.25 + 0.6 * tw, sp.col); }
  // 標題列（目前章節 + 總星數）
  const hb = ctx.createLinearGradient(0, 0, 0, SAFE.top + 96);
  hb.addColorStop(0, "rgba(42,16,74,0.92)"); hb.addColorStop(0.75, "rgba(42,16,74,0.65)"); hb.addColorStop(1, "rgba(42,16,74,0)");
  ctx.fillStyle = hb; ctx.fillRect(0, 0, W, SAFE.top + 96);
  ctx.fillStyle = "#fff"; ctx.font = "bold 18px -apple-system, system-ui, 'PingFang TC', sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(40,10,60,0.6)"; ctx.shadowBlur = 6;
  ctx.fillText(curCh.icon + " 第 " + curCh.id + " 章 · " + curCh.name, W / 2, SAFE.top + 28);
  ctx.font = "bold 13px -apple-system, system-ui, 'PingFang TC', sans-serif"; ctx.fillStyle = "#ffe98a";
  ctx.fillText("★ " + save.totalStars + " / " + (CAMPAIGN_LEVELS * 3) + "　·　關卡 " + curCh.range[0] + "–" + curCh.range[1], W / 2, SAFE.top + 70);
  ctx.shadowBlur = 0;
  drawButtons();
}

// ============================================================
//  主迴圈
// ============================================================
let lastTs = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  if (!lastTs) lastTs = ts;
  let dt = ts - lastTs; lastTs = ts;
  if (dt > 60) dt = 60; // 切後台回來避免大跳
  update(dt);
  render();
}
function update(dt) {
  const active = !paused;
  if (active) clock += dt;
  updateTweens();
  updateParticles(active ? dt : 0);
  updatePress(dt);             // 按鈕/節點按壓回彈
  updateMapScroll(dt);         // 世界地圖慣性滑動
  bgmTick(dt);                 // 背景音樂淡入淡出/切軌（即使暫停也要跑，才能淡出靜音）

  // 計時（僅遊戲中、待機、未暫停、未凍結）
  if (scene === "game" && !busy && !paused) {
    if (mode === "run" && !bossVariant) {
      // 肉鴿一般關：限步、不排時間
    } else if (timerFreeze > 0) { timerFreeze -= dt; }
    else {
      timeLeft -= (dt / 1000) * (mode === "endless" ? endlessDrain : 1);
      const sec = Math.ceil(timeLeft);
      if (timeLeft <= 10 && sec !== lastTickSec && sec > 0) { sfxTick(timeLeft <= 5); lastTickSec = sec; }
      if (timeLeft <= 0) { timeLeft = 0; onTimeUp(); }
    }
    // 提示
    idleTime += dt;
    if (idleTime >= HINT_DELAY && hintMove) hintShown = true;
  }
}
// ============================================================
//  糖果肉鴿 Candy Run：場景繪製
// ============================================================
const RUNFT = "-apple-system, system-ui, 'PingFang TC', sans-serif";
function rarityLabel(r) { return r === "rare" ? "傳說" : r === "uncommon" ? "稀有" : "普通"; }
function rarityColor(r) { return r === "rare" ? "#ffd34d" : r === "uncommon" ? "#74dcff" : "#bdaecb"; }
function bossLabel(v) { return v === "yellow_mute" ? "黃糖不計分" : v === "shrink" ? "棋盤縮小" : "BOSS"; }
function fmtMult(m) { return (m % 1 === 0) ? String(m) : m.toFixed(2).replace(/0+$/, "").replace(/\.$/, ""); }

function drawRunHUD() {
  const top = SAFE.top + 8, barW = boardPx, barH = 13;
  ctx.textBaseline = "middle";
  // 第一行：關卡（左）+ 金幣（右）
  ctx.font = "bold 16px " + RUNFT; ctx.textAlign = "left"; ctx.fillStyle = "#fff";
  const head = (bossVariant ? "👹 BOSS " : "🍬 ") + "第 " + (run.roundIndex + 1) + "/9 關";
  ctx.fillText(head, boardX, top + 12);
  ctx.textAlign = "right"; ctx.font = "bold 18px " + RUNFT; ctx.fillStyle = "#ffd34d";
  ctx.fillText("🪙 " + run.gold, boardX + boardPx, top + 12);
  // 第二行：目標分數進度（甜度條）
  const barY = top + 34;
  const prog = clamp01(roundScore / (roundTarget || 1));
  const g = ctx.createLinearGradient(boardX, 0, boardX + barW, 0); g.addColorStop(0, "#ff7eb3"); g.addColorStop(1, "#ffd34d");
  jellyBar(boardX, barY, barW, barH, prog, g);
  ctx.font = "bold 11px " + RUNFT; ctx.fillStyle = "#fff"; ctx.textAlign = "center";
  ctx.fillText(Math.round(roundScore).toLocaleString() + " / " + roundTarget.toLocaleString(), boardX + barW / 2, barY + barH / 2);
  // 第三行：限步 或 Boss 限時
  const tY = top + 54;
  if (bossVariant) {
    const tp = clamp01(timeLeft / (levelTimeTotal || 1)), low = timeLeft <= 10;
    let tcol;
    if (low) { const bl = 0.5 + 0.5 * Math.sin(clock * 0.02); tcol = "rgba(255," + Math.round(80 * bl) + "," + Math.round(80 * bl) + ",1)"; }
    else { const g2 = ctx.createLinearGradient(boardX, 0, boardX + barW, 0); g2.addColorStop(0, "#ffd34d"); g2.addColorStop(1, "#ff9a2e"); tcol = g2; }
    jellyBar(boardX, tY, barW, barH, tp, tcol);
    ctx.font = "bold 12px " + RUNFT; ctx.fillStyle = low ? "#fff" : "#5c2a6e"; ctx.textAlign = "center";
    ctx.fillText("⏱ " + fmtTime(timeLeft) + "  ·  " + bossLabel(bossVariant), boardX + barW / 2, tY + barH / 2 + 0.5);
  } else {
    ctx.font = "bold 14px " + RUNFT; ctx.textAlign = "left"; ctx.fillStyle = movesLeft <= 3 ? "#ff7e9d" : "#fff";
    ctx.fillText("步數 " + movesLeft, boardX, tY + barH / 2);
    ctx.textAlign = "right"; ctx.fillStyle = "#cdbce0"; ctx.font = "12px " + RUNFT;
    ctx.fillText("護身符 " + run.charms.length + "/" + CHARM_CAP, boardX + boardPx, tY + barH / 2);
  }
  drawCharmRow();
  drawRunPop();
}
function drawCharmRow() {
  const cs = run.charms; if (!cs.length) return;
  const sz = 24, gap = 6, totalW = cs.length * sz + (cs.length - 1) * gap;
  let x = boardX + (boardPx - totalW) / 2;
  const y = Math.max(SAFE.top + 72, boardY - sz - 6);
  for (const c of cs) {
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.3)"; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
    const g = ctx.createLinearGradient(0, y, 0, y + sz); g.addColorStop(0, "rgba(255,255,255,0.32)"); g.addColorStop(1, "rgba(255,255,255,0.13)");
    ctx.fillStyle = g; roundRectPath(x, y, sz, sz, 8); ctx.fill(); ctx.restore();
    ctx.fillStyle = "#fff"; ctx.font = "15px " + RUNFT; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(CHARM_ICON[c.id] || "🍬", x + sz / 2, y + sz / 2 + 1);
    x += sz + gap;
  }
}
function drawRunPop() {
  if (!runPop) return;
  const age = clock - runPop.born;
  if (age < 0 || age > 1000) { if (age > 1000) runPop = null; return; }
  const t = age / 1000;
  const alpha = age < 180 ? age / 180 : (1 - (age - 180) / 820);
  const yc = boardY + boardPx * 0.40 - t * 46;
  ctx.save(); ctx.globalAlpha = clamp01(alpha);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(255,126,179,0.7)"; ctx.shadowBlur = 16;
  ctx.font = "bold 26px " + RUNFT; ctx.fillStyle = "#fff";
  ctx.fillText(Math.round(runPop.chips) + " × " + fmtMult(runPop.mult), W / 2, yc - 16);
  ctx.font = "bold 40px " + RUNFT; ctx.fillStyle = "#ffd34d";
  ctx.fillText("+" + runPop.delta.toLocaleString(), W / 2, yc + 20);
  ctx.restore();
}

function shopLayout() {
  const pw = Math.min(W - 24, 384), px = (W - pw) / 2;
  const top = SAFE.top + 92, cardH = 90, gap = 12;
  const cards = [];
  const m = shop ? shop.offers.length : 0;
  for (let k = 0; k < m; k++) {
    const cy = top + k * (cardH + gap), buyW = 80, buyH = 38;
    cards.push({ offer: shop.offers[k], x: px, y: cy, w: pw, h: cardH,
      buy: { x: px + pw - buyW - 14, y: cy + cardH - buyH - 14, w: buyW, h: buyH } });
  }
  const afterY = top + m * (cardH + gap) + 10;
  return { px, pw, top, cardH, cards,
    reroll: { x: px, y: afterY, w: 150, h: 46 },
    next: { x: px + pw - 200, y: afterY, w: 200, h: 46 } };
}
function drawShop() {
  drawBackground();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "bold 30px " + RUNFT; ctx.fillStyle = "#fff";
  ctx.shadowColor = "rgba(255,126,179,0.5)"; ctx.shadowBlur = 14;
  ctx.fillText("🍬 糖果鋪", W / 2, SAFE.top + 42); ctx.shadowBlur = 0;
  ctx.font = "bold 20px " + RUNFT; ctx.fillStyle = "#ffd34d";
  ctx.fillText("🪙 " + run.gold, W / 2, SAFE.top + 72);
  const L = shopLayout();
  for (const cd of L.cards) {
    const o = cd.offer;
    jellyPanel(cd.x, cd.y, cd.w, cd.h, 20);
    const def = o.kind === "charm" ? CHARMS[o.id] : TONICS[o.id];
    const icon = (o.kind === "charm" ? CHARM_ICON[o.id] : TONIC_ICON[o.id]) || "🍬";
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.font = "30px " + RUNFT; ctx.fillStyle = "#fff"; ctx.fillText(icon, cd.x + 18, cd.y + cd.h / 2);
    ctx.font = "bold 17px " + RUNFT; ctx.fillStyle = "#fff"; ctx.fillText(def.name, cd.x + 60, cd.y + 26);
    if (o.kind === "charm") { ctx.font = "11px " + RUNFT; ctx.fillStyle = rarityColor(def.rarity); ctx.fillText(rarityLabel(def.rarity), cd.x + 60, cd.y + 44); }
    else { ctx.font = "11px " + RUNFT; ctx.fillStyle = "#c79bff"; ctx.fillText("戰術糖", cd.x + 60, cd.y + 44); }
    ctx.font = "12px " + RUNFT; ctx.fillStyle = "#e9d8f5"; ctx.fillText(def.desc, cd.x + 60, cd.y + 64);
    if (o.sold) { ctx.save(); ctx.fillStyle = "rgba(8,4,16,0.5)"; roundRectPath(cd.x, cd.y, cd.w, cd.h, 20); ctx.fill(); ctx.restore(); }
  }
  drawButtons();
}
function drawRunEnd() {
  drawBackground();
  const win = scene === "run_clear";
  if (win) drawConfetti();
  ctx.fillStyle = "rgba(10,4,18,0.5)"; ctx.fillRect(0, 0, W, H);
  const pw = Math.min(W - 36, 330), px = (W - pw) / 2, py = H * 0.22, ph = (H * 0.62 + 120) - py;
  jellyPanel(px, py, pw, ph, 30);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "bold 38px " + RUNFT; ctx.fillStyle = "#fff";
  ctx.shadowColor = win ? "rgba(255,210,80,0.7)" : "rgba(255,77,141,0.5)"; ctx.shadowBlur = 18;
  ctx.fillText(win ? "🏆 通關！" : "挑戰失敗", W / 2, H * 0.30); ctx.shadowBlur = 0;
  ctx.font = "18px " + RUNFT; ctx.fillStyle = "#e9d8f5";
  ctx.fillText("打到 第 " + (run.roundIndex + 1) + "/9 關", W / 2, H * 0.40);
  ctx.fillText("護身符 " + run.charms.length + " 張　·　🪙 " + run.gold, W / 2, H * 0.40 + 30);
  ctx.font = "15px " + RUNFT; ctx.fillStyle = "#cdbce0";
  ctx.fillText("最遠紀錄 " + (save.runBestRound || 0) + "/9", W / 2, H * 0.40 + 62);
  drawButtons();
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (scene === "menu") { drawMenu(); return; }
  if (scene === "help") { drawHelp(); return; }
  if (scene === "map") { drawMap(); return; }
  if (scene === "shop") { drawShop(); return; }
  if (scene === "run_clear" || scene === "run_over") { drawRunEnd(); return; }

  drawBackground();
  // 螢幕震動
  let sx = 0, sy = 0;
  if (shake.amp > 0) { const d = 1 - shake.t / shake.dur; sx = (Math.random() * 2 - 1) * shake.amp * d; sy = (Math.random() * 2 - 1) * shake.amp * d; }
  ctx.save(); ctx.translate(sx, sy);
  drawBoard();
  // 低時間 vignette
  if (scene === "game" && timeLeft <= 10 && !paused) {
    const a = (timeLeft <= 3 ? 0.25 : 0.14) * (0.6 + 0.4 * Math.sin(clock * 0.02));
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.6);
    vg.addColorStop(0, "rgba(255,0,0,0)"); vg.addColorStop(1, "rgba(255,0,0," + a.toFixed(2) + ")");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();

  drawToast();
  drawBanner();
  drawHUD();
  drawFlyers();
  if (scene === "game") {
    if (paused) { drawPauseOverlay(); drawButtons(); }
    else { drawButtons(); if (boosterMode) drawBoosterHint(); }
  } else if (scene === "levelclear") { drawLevelClear(); }
  else if (scene === "gameover") { drawGameOver(); }
}
function drawBoosterHint() {
  const bm = BOOSTER_META.find((b) => b.id === boosterMode); if (!bm) return;
  ctx.save(); ctx.globalAlpha = 0.85 + 0.15 * Math.sin(clock * 0.008);
  ctx.fillStyle = "#ffd34d"; ctx.font = "bold 15px -apple-system, system-ui, 'PingFang TC', sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(bm.icon + " 點一顆糖果使用「" + bm.name + "」（再點道具取消）", W / 2, boardY - 12);
  ctx.restore();
}

// ============================================================
//  尺寸與啟動
// ============================================================
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2.5);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  canvas.style.width = W + "px"; canvas.style.height = H + "px";
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  SAFE = readSafeInsets();
  layout();
}
function layout() {
  const margin = 12;
  const topPad = SAFE.top + 8;
  const hudH = 86;
  const bottomH = SAFE.bottom + 20;
  const availW = W - margin * 2;
  const availH = H - topPad - hudH - bottomH;
  const side = Math.min(availW, availH);
  tile = Math.floor(side / COLS);
  boardPx = tile * COLS;
  boardX = Math.round((W - boardPx) / 2);
  boardY = Math.round(topPad + hudH + (availH - boardPx) / 2);
  if (tile !== lastSpriteTile) { rebuildSprites(); lastSpriteTile = tile; } // 僅格子尺寸改變才重建精靈（避免網址列伸縮狂重繪）
  bgCache.key = ""; // 尺寸變了 → 主題背景快取重建
  mapDecor = null;  // 尺寸變了 → 地圖裝飾重建
  for (let i = 0; i < N; i++) if (cells[i]) placeHome(i);
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 200));
document.addEventListener("visibilitychange", () => { if (document.hidden && scene === "game") paused = true; });

resize();
requestAnimationFrame(frame);

// 直接遊玩連結：#play 直接開局、#level=N 從指定關卡開始（方便分享/測試）
try {
  const h = (location.hash || "").toLowerCase();
  const lm = h.match(/level=(\d+)/);
  if (lm) { startRun(); level = clamp(parseInt(lm[1], 10) || 1, 1, CAMPAIGN_LEVELS); startLevel(); }
  else if (h.indexOf("play") >= 0) { startRun(); }
} catch (e) {}

// 除錯／測試掛鉤（對遊戲本身無副作用；供自動化驗證使用）
if (typeof window !== "undefined") {
  window.CandyPop = {
    SP, COLS, ROWS, N, idx, rowOf, colOf,
    get cells() { return cells; },
    setLevelColors: (n) => { levelColors = n; },
    setBoard: (grid) => { // grid: 二維陣列，元素為 {c:color,s:special} 或 color 整數 或 null
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
        const v = grid[r] && grid[r][c] != null ? grid[r][c] : null;
        let cand = null;
        if (v != null) { if (typeof v === "number") cand = mk(v, SP.NONE); else cand = mk(v.c, v.s || SP.NONE); }
        cells[idx(r, c)] = cand; if (cand) placeHome(idx(r, c));
      }
    },
    dump: () => cells.map((cand) => cand ? (cand.special === SP.COLORBOMB ? "B" : cand.color + (cand.special ? "*" + cand.special : "")) : "."),
    findMatches, mapShapeToSpecial, decideSpawn, resolveActivations, computeBlast,
    applyGravityRefill, hasAnyValidMove, firstValidMove, generateBoard, dominantColor,
    setSwapCells: (a, b) => { swapCells = (a == null ? null : [a, b]); },
    // 無頭整合測試：手動推進時鐘 + 驅動動畫
    tick: (dt) => { clock += dt; updateTweens(); updateParticles(dt); updateMapScroll(dt); },
    attemptSwap, startRun, startLevel,
    get busy() { return busy; },
    get scene() { return scene; },
    get level() { return level; },
    get levelScore() { return levelScore; },
    get target() { return objGoal; },
    get timeLeft() { return timeLeft; },
    set timeLeft(v) { timeLeft = v; },
    renderNow: () => render(),
    setScene: (s) => { scene = s; },
    // UI 按壓動畫測試掛鉤
    pressBegin, pressEnd, updatePress, pressScale,
    get particleCount() { return particles.length; }, get effectCount() { return effects.length; },
    get shakeAmp() { return shake.amp; }, get effectsList() { return effects; }, sfxZap,
    // BGM（背景音樂）與顆粒音效／口白測試掛鉤
    bgmEnsure, bgmTick, bgmActiveTrack,
    get bgm() { return bgm; },
    sfxPop, playVoiceCallout, triggerHypeCallout,
    get vo() { return vo; },
    get comboStreak() { return comboStreak; },
    setSound, get soundOn() { return soundOn; },
    get paused() { return paused; }, set paused(v) { paused = v; },
    // v2：模式 / 目標 / 障礙物
    OBJ, applyCleared, collectBottomIngredients, collapseRefillCollect,
    objectiveMet, objProgress, jellyRemaining, frozenRemaining, reshuffle,
    placeJelly, placeIce, placeIngredients, setupObstacles, onTimeUp,
    placeStone, placeChocolate, spreadChocolate, stoneRemaining, chocoRemaining, isBlocker, finishTurn,
    get stoneBroken() { return stoneBroken; },
    get chocoBroken() { return chocoBroken; },
    get CAMPAIGN_LEVELS() { return CAMPAIGN_LEVELS; },
    CHAPTERS, getLevelConfig, getChapter, getUnlockHint, getStageTheme,
    fishEnabled, crossEnabled, supernovaEnabled,
    lockRemaining, bombRemaining,
    get lockBroken() { return lockBroken; },
    get bombsDefused() { return bombsDefused; },
    get colorCollected() { return colorCollected; },
    get levelObjs() { return levelObjs; },
    get conveyors() { return conveyors; },
    get portals() { return portals; },
    stepConveyors, tickBombs, stepChameleons, pickFishTargets,
    get popoCharge() { return popoCharge; },
    setPopoCharge: (v) => { popoCharge = clamp(v, 0, 100); },
    usePopoSkill, runSugarCrush,
    get sugarCrushActive() { return sugarCrushActive; },
    get flyersCount() { return flyers.length; },
    sfxJelly, sfxIceCrack, sfxBlockerHit, sfxSpecialCreate, sfxFirework, sfxCandyLand,
    sfxStarEarn, sfxFishSwim,
    get liveStarsEarned() { return liveStarsEarned; },
    get clearStarAnim() { return clearStarAnim; },
    visibleMapRange, mapNodes, jumpMapToLevel, currentMapChapter,
    get mapScroll() { return mapScroll; },
    get mapVel() { return mapVel; }, set mapVel(v) { mapVel = v; },
    startCampaignLevel, startEndless, useBooster, boosterHammer, boosterColor,
    get boosters() { return boosters; },
    get boosterMode() { return boosterMode; },
    get unlocked() { return save.unlocked; },
    get mode() { return mode; },
    set mode(m) { mode = m; },
    set level(v) { level = v; },
    setObjective: (t, g) => { objType = t; objGoal = g; levelObjs = [{ type: t, goal: g, initTotal: g }]; },
    get jelly() { return jelly; },
    setJelly: (i, v) => { jelly[i] = v; },
    get ingredientsCollected() { return ingredientsCollected; },
    get ingredientGoal() { return ingredientGoal; },
    get iceBroken() { return iceBroken; },
    get objType() { return objType; },
    // 糖果肉鴿 Candy Run 測試掛鉤
    startNewRun, startRunRound,
    CHARMS, TONICS, RUN_ROUNDS, CHIP_BASE, SPECIAL_CHIP,
    get run() { return run; },
    get roundScore() { return roundScore; },
    get roundTarget() { return roundTarget; },
    get movesLeft() { return movesLeft; },
    get movesTotal() { return movesTotal; },
    get runResult() { return runResult; },
    get bossVariant() { return bossVariant; },
    get moveChips() { return moveChips; },
    get moveMult() { return moveMult; },
    get lastMoveDelta() { return lastMoveDelta; },
    get lastMoveChips() { return lastMoveChips; },
    get lastMoveMult() { return lastMoveMult; },
    addCharm: (id) => { if (run.charms.length < CHARM_CAP && CHARMS[id]) run.charms.push({ id }); },
    addTonic, useTonic, hasCharm, hasTonic, spawnRainbow, recolorBoard,
    openShop, buyShopItem, rerollShop, shopContinue, runAdvance, runCashOut, rollShopOffers, applyBossVariant,
    get shop() { return shop; }, get lastCashOut() { return lastCashOut; }, set gold(v) { run.gold = v; },
    get moveCleared() { return moveCleared; },
    set critNext(v) { critNext = v; },
    // 計分層純函式（單元測試用）
    runMoveBegin, runScoreEvent, runFinishTurn, charmEmit, addChips, addMult, mulMult,
    set roundTarget(v) { roundTarget = v; },
    set roundScore(v) { roundScore = v; },
    set movesLeft(v) { movesLeft = v; },
    set bossVariant(v) { bossVariant = v; },
  };
}

})();
