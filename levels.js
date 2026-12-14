/* ============================================================
   糖果消消樂 Candy Pop — 1,000 關關卡藍圖與章節資料
   純資料與決定性產生器（無 DOM 依賴，支援瀏覽器與 Node 測試）
   ============================================================ */
(function (root) {
  "use strict";

  const CAMPAIGN_LEVELS = 1000;

  const CHAPTERS = [
    { id: 1,  name: "草莓糖果鎮",   range: [1, 100],   icon: "🍓", mapColors: ["#ffd9ef", "#d8b0f0", "#a87adf", "#7b54bf"] },
    { id: 2,  name: "焦糖工廠",     range: [101, 200], icon: "🍊", mapColors: ["#ffe4c4", "#f4b183", "#d67c4a", "#8c3d2b"] },
    { id: 3,  name: "檸檬奇幻谷",   range: [201, 300], icon: "🍋", mapColors: ["#fff6b8", "#c8eb8f", "#68bf7d", "#2f7d65"] },
    { id: 4,  name: "翡翠果凍林",   range: [301, 400], icon: "🍏", mapColors: ["#c8ffe8", "#6ee0b8", "#2ea89c", "#1a5c6b"] },
    { id: 5,  name: "藍莓冰川城",   range: [401, 500], icon: "🫐", mapColors: ["#d4f0ff", "#88c8ff", "#4a82db", "#223c82"] },
    { id: 6,  name: "紫晶魔法塔",   range: [501, 600], icon: "🍇", mapColors: ["#f0d4ff", "#c084f5", "#7e42c2", "#3c1870"] },
    { id: 7,  name: "熔岩軟糖山",   range: [601, 700], icon: "🌋", mapColors: ["#ffd0c2", "#ff8570", "#cc3b4e", "#6b162d"] },
    { id: 8,  name: "星雲棉花糖海", range: [701, 800], icon: "🌌", mapColors: ["#c7e0ff", "#6e8ef0", "#3b4ab5", "#181d5c"] },
    { id: 9,  name: "皇家糖霜殿堂", range: [801, 900], icon: "👑", mapColors: ["#fff0b5", "#f2be5c", "#b56cd4", "#4e1c73"] },
    { id: 10, name: "終極糖果宇宙", range: [901, 1000], icon: "✨", mapColors: ["#ffd1f7", "#9c78ff", "#4c35b8", "#170c47"] },
  ];

  // 12 種 8×8 棋盤地形遮罩（wall 座標 [r, c]，每種皆保留 >= 44 可玩格與頂部補糖口）
  const BOARD_SHAPES = {
    full: [],
    corners: [[0, 0], [0, 7], [7, 0], [7, 7]],
    diamond: [[0, 0], [0, 1], [1, 0], [0, 6], [0, 7], [1, 7], [6, 0], [7, 0], [7, 1], [6, 7], [7, 6], [7, 7]],
    center_pillar: [[3, 3], [3, 4], [4, 3], [4, 4]],
    hourglass: [[2, 0], [3, 0], [4, 0], [5, 0], [2, 7], [3, 7], [4, 7], [5, 7]],
    twin_towers: [[2, 2], [3, 2], [4, 2], [5, 2], [2, 5], [3, 5], [4, 5], [5, 5]],
    cross_arena: [
      [0, 0], [0, 1], [1, 0], [1, 1],
      [0, 6], [0, 7], [1, 6], [1, 7],
      [6, 0], [6, 1], [7, 0], [7, 1],
      [6, 6], [6, 7], [7, 6], [7, 7],
    ],
    moat: [[2, 2], [2, 5], [5, 2], [5, 5], [3, 3], [4, 4]],
    diagonal_bars: [[1, 1], [2, 2], [5, 5], [6, 6], [1, 6], [2, 5], [5, 2], [6, 1]],
    gate: [[3, 1], [3, 2], [3, 5], [3, 6], [4, 1], [4, 6]],
    fortress: [[1, 2], [1, 5], [3, 0], [3, 7], [4, 0], [4, 7], [6, 2], [6, 5]],
    crown: [
      [0, 0], [0, 2], [0, 5], [0, 7],
      [1, 0], [1, 7],
      [6, 0], [6, 7],
      [7, 0], [7, 1], [7, 6], [7, 7],
    ],
  };

  const SHAPE_NAMES = Object.keys(BOARD_SHAPES).filter((k) => k !== "full" && k !== "crown");

  const UNLOCK_HINTS = {
    21:  "🏰 新地形！特殊棋盤登場，善用地形規劃消除！",
    31:  "🐟 新糖果！湊出 2×2 同色方塊可生成「糖果小魚」，自動飛擊目標！",
    45:  "🎯 新目標！收集指定顏色的糖果過關！",
    61:  "🔒 新障礙！甘草糖鎖會鎖住糖果，用同色配對或特效解鎖！",
    101: "🎁 新糖果！驚喜禮盒消除後可能開出特效糖果…或小陷阱！",
    121: "🪨 新障礙！強化硬石塊需要撞擊 2 次才會碎裂！",
    151: "⚡ 新糖果！湊出 4+3 十字／大 L 形可生成「十字星糖」，全盤十字爆破＋加時！",
    161: "⛓️ 新機關！輸送帶每回合會移動上面的糖果，抓準時機連消！",
    201: "💣 新危機！倒數炸彈歸零會扣 10 秒，務必搶先消除！",
    251: "🌀 新機關！糖果傳送門會把掉落的糖果與水果傳送到出口！",
    301: "🎯 雙重目標！本關起需同時完成兩項關卡目標！",
    351: "🌟 新糖果！6 連直線或 7 顆以上大組合可生成「超新星糖」！",
    361: "🌈 新糖果！變色龍糖每回合會變換顏色，看準時機再出手！",
    401: "🍫 新障礙！暗黑巧克力需要消 2 次才會徹底清除！",
    451: "🧊 新障礙！雙層厚冰塊需要破冰 2 次才能解凍！",
  };

  // 保留前 18 關手調教學體驗
  const INTRO_LEVELS = [
    { time: 70, colors: 5, obj: "score", target: 1500 },
    { time: 75, colors: 5, obj: "jelly", jelly: 16 },
    { time: 70, colors: 5, obj: "score", target: 3200 },
    { time: 75, colors: 5, obj: "ice", ice: 8 },
    { time: 80, colors: 5, obj: "ingredient", ingredient: 2 },
    { time: 70, colors: 6, obj: "jelly", jelly: 24, double: true },
    { time: 65, colors: 6, obj: "score", target: 7500 },
    { time: 80, colors: 6, obj: "ingredient", ingredient: 3 },
    { time: 70, colors: 6, obj: "ice", ice: 14 },
    { time: 70, colors: 6, obj: "jelly", jelly: 32, double: true },
    { time: 85, colors: 6, obj: "ingredient", ingredient: 4 },
    { time: 60, colors: 6, obj: "score", target: 15000 },
    { time: 75, colors: 6, obj: "ice", ice: 18 },
    { time: 75, colors: 6, obj: "jelly", jelly: 42, double: true },
    { time: 90, colors: 6, obj: "ingredient", ingredient: 5 },
    { time: 75, colors: 6, obj: "stone", stone: 6 },
    { time: 80, colors: 6, obj: "choco", choco: 3 },
    { time: 95, colors: 6, obj: "choco", choco: 4 },
  ];

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }

  // 決定性 PRNG（Mulberry32）
  function seededRng(lv) {
    let a = (lv * 2654435761) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function getChapter(lv) {
    const idx = clamp(Math.floor((lv - 1) / 100), 0, CHAPTERS.length - 1);
    return CHAPTERS[idx];
  }

  function getUnlockHint(lv) {
    return UNLOCK_HINTS[lv] || null;
  }

  // 每 10 關更換一個專屬糖果主題背景（共 100 組不重複糖果主題）
  const THEME_FLAVORS = [
    ["草莓", "🍓"], ["焦糖", "🍮"], ["檸檬", "🍋"], ["抹茶", "🍵"], ["藍莓", "🫐"],
    ["葡萄", "🍇"], ["水蜜桃", "🍑"], ["黑巧", "🍫"], ["香草", "🍦"], ["彩虹", "🌈"],
  ];
  const THEME_PLACES = [
    "棉花糖丘", "布丁河谷", "汽水樂園", "麻糬森林", "冰晶城堡",
    "果凍神殿", "馬卡龍鎮", "熔岩糖崖", "甜甜圈原", "星糖花園",
  ];
  const STAGE_MOTIFS = [
    "lollipop_garden", "donut_meadow", "macaron_towers", "gummy_bubbles",
    "wafer_grid", "candy_cane_stripes", "chocolate_falls", "cotton_candy_sky",
    "crystal_rock_candy", "jelly_waves", "cupcake_carnival", "starlight_nebula",
  ];
  const STAGE_TRIMS = ["drip", "cream", "bunting", "icicles", "aurora", "confetti"];
  const STAGE_AMBIENTS = ["bubbles", "sparkles", "sprinkles", "snow"];

  function getStageTheme(lv) {
    lv = clamp(Math.round(lv || 1), 1, CAMPAIGN_LEVELS);
    const stageIdx = Math.floor((lv - 1) / 10);
    const flavorIdx = (stageIdx * 3) % 10;
    const placeIdx = (Math.floor(stageIdx / 10) + stageIdx * 7) % 10;
    const [flavorName, icon] = THEME_FLAVORS[flavorIdx];
    const hue = Math.round((stageIdx * 137.508 + 318) % 360);
    const hue2 = (hue + 38 + (stageIdx % 3) * 24) % 360;
    return {
      stageIdx,
      range: [stageIdx * 10 + 1, stageIdx * 10 + 10],
      icon,
      name: flavorName + THEME_PLACES[placeIdx],
      hue,
      bgTop: "hsl(" + hue + ", 58%, 26%)",
      bgMid: "hsl(" + ((hue + 12) % 360) + ", 54%, 17%)",
      bgBot: "hsl(" + ((hue + 24) % 360) + ", 56%, 10%)",
      accent1: "hsl(" + hue + ", 86%, 72%)",
      accent2: "hsl(" + hue2 + ", 88%, 74%)",
      dripColor: "hsl(" + hue + ", 78%, 62%)",
      motif: STAGE_MOTIFS[(stageIdx * 5) % STAGE_MOTIFS.length],
      topTrim: STAGE_TRIMS[stageIdx % STAGE_TRIMS.length],
      ambient: STAGE_AMBIENTS[stageIdx % STAGE_AMBIENTS.length],
    };
  }

  function wallSetFor(shape) {
    const s = new Set();
    const list = BOARD_SHAPES[shape] || [];
    for (const [r, c] of list) s.add(r * 8 + c);
    return s;
  }

  function buildConveyors(lv, shape, rng, count) {
    const walls = wallSetFor(shape);
    const belts = [];
    const candidateRows = lv >= 260 ? [2, 5, 3, 4] : [3, 4, 2, 5];
    for (let k = 0; k < candidateRows.length && belts.length < count; k++) {
      const r = candidateRows[k];
      const cells = [];
      for (let c = 0; c < 8; c++) {
        if (!walls.has(r * 8 + c)) cells.push(r * 8 + c);
      }
      if (cells.length >= 4) {
        if ((belts.length + (rng() < 0.5 ? 0 : 1)) % 2 === 1) cells.reverse();
        belts.push(cells);
      }
    }
    return belts;
  }

  function buildPortals(shape, rng, count) {
    const walls = wallSetFor(shape);
    const pairs = [];
    const used = new Set();
    const cols = [1, 6, 2, 5, 3, 4];
    for (let k = 0; k < cols.length && pairs.length < count; k++) {
      const cIn = cols[k];
      const cOut = 7 - cIn;
      // 找同一欄中可作為出口/入口的空格（避開 wall，且入口在下、出口在上）
      let rIn = 6;
      while (rIn >= 4 && (walls.has(rIn * 8 + cIn) || used.has(rIn * 8 + cIn))) rIn--;
      let rOut = 0;
      while (rOut <= 2 && (walls.has(rOut * 8 + cOut) || used.has(rOut * 8 + cOut))) rOut++;
      if (rIn >= 4 && rOut <= 2 && !walls.has(rIn * 8 + cIn) && !walls.has(rOut * 8 + cOut)) {
        const inIdx = rIn * 8 + cIn;
        const outIdx = rOut * 8 + cOut;
        used.add(inIdx); used.add(outIdx);
        pairs.push({ in: inIdx, out: outIdx, colIdx: pairs.length });
      }
    }
    return pairs;
  }

  function buildObjectiveEntry(type, lv, diff, playable, colors, rng) {
    switch (type) {
      case "score": {
        const target = Math.round((2200 + 84000 * Math.pow(diff, 1.38)) / 100) * 100;
        return { type: "score", goal: target };
      }
      case "jelly": {
        const maxJ = Math.max(12, playable - 6);
        const count = Math.round(clamp(16 + diff * 34, 14, maxJ));
        const doubleRatio = lv < 20 ? 0.35 : clamp(0.25 + diff * 0.65, 0.25, 0.90);
        return { type: "jelly", goal: count, double: lv >= 6, doubleRatio };
      }
      case "ice": {
        const count = Math.round(clamp(10 + diff * 26, 8, Math.max(10, playable - 12)));
        const doubleIceRatio = lv >= 451 ? clamp((lv - 450) / 550 * 0.75 + 0.15, 0.15, 0.85) : 0;
        return { type: "ice", goal: count, doubleIceRatio };
      }
      case "ingredient": {
        const count = Math.round(clamp(2 + diff * 4.5, 2, 7));
        return { type: "ingredient", goal: count };
      }
      case "stone": {
        const count = Math.round(clamp(5 + diff * 13, 5, 18));
        const hardRatio = lv >= 121 ? clamp((lv - 120) / 700 * 0.75 + 0.2, 0.2, 0.85) : 0;
        return { type: "stone", goal: count, hardRatio };
      }
      case "choco": {
        const count = Math.round(clamp(3 + diff * 6, 3, 9));
        const darkRatio = lv >= 401 ? clamp((lv - 400) / 600 * 0.7 + 0.2, 0.2, 0.85) : 0;
        return { type: "choco", goal: count, darkRatio };
      }
      case "collect": {
        const color = Math.floor(rng() * colors);
        const count = Math.round(clamp(22 + diff * 52, 20, 78));
        return { type: "collect", goal: count, color };
      }
      case "lock": {
        const count = Math.round(clamp(6 + diff * 16, 6, 22));
        return { type: "lock", goal: count };
      }
      case "bomb": {
        const count = Math.round(clamp(3 + diff * 7, 3, 10));
        const timer = Math.round(clamp(12 - diff * 5, 7, 12));
        return { type: "bomb", goal: count, timer };
      }
    }
    return { type: "score", goal: 5000 };
  }

  function makeSingleObjConfig(entry) {
    const out = {};
    if (entry.type === "score") out.target = entry.goal;
    else if (entry.type === "jelly") { out.jelly = entry.goal; out.double = !!entry.double; out.doubleRatio = entry.doubleRatio || 0.45; }
    else if (entry.type === "ice") { out.ice = entry.goal; out.doubleIceRatio = entry.doubleIceRatio || 0; }
    else if (entry.type === "ingredient") { out.ingredient = entry.goal; }
    else if (entry.type === "stone") { out.stone = entry.goal; out.hardRatio = entry.hardRatio || 0; }
    else if (entry.type === "choco") { out.choco = entry.goal; out.darkRatio = entry.darkRatio || 0; }
    else if (entry.type === "collect") { out.collect = entry.goal; out.collectColor = entry.color; }
    else if (entry.type === "lock") { out.lock = entry.goal; }
    else if (entry.type === "bomb") { out.bombGoal = entry.goal; out.bombTimer = entry.timer; }
    return out;
  }

  function getLevelConfig(lv) {
    lv = clamp(Math.round(lv), 1, CAMPAIGN_LEVELS);
    const ch = getChapter(lv);

    if (lv <= INTRO_LEVELS.length) {
      const base = INTRO_LEVELS[lv - 1];
      const entry = { type: base.obj, goal: base.target || base.jelly || base.ice || base.ingredient || base.stone || base.choco };
      if (base.double) { entry.double = true; entry.doubleRatio = 0.45; }
      return Object.assign({}, base, {
        level: lv,
        chapter: ch.id,
        chapterName: ch.name,
        shape: "full",
        boss: lv === 10,
        chapterBoss: false,
        diff: (lv - 1) / 999,
        objs: [entry],
        conveyors: [],
        portals: [],
        bombs: null,
        locks: 0,
        mystery: 0,
        chameleons: 0,
      });
    }

    const rng = seededRng(lv);
    const posIn10 = ((lv - 1) % 10) + 1;
    const isBoss = lv % 10 === 0;
    const isChapterBoss = lv % 100 === 0;
    const baseDiff = (lv - 1) / 999;
    const wave = (posIn10 - 1) / 9;
    const diff = clamp01(baseDiff * 0.82 + wave * 0.14 + (isBoss ? 0.06 : 0) + (isChapterBoss ? 0.08 : 0));
    const colors = 6;

    // 1. 地形選擇
    let shape = "full";
    if (lv === 1000) {
      shape = "crown";
    } else if (lv >= 21) {
      const shapeChance = lv === 21 ? 1 : clamp(0.28 + diff * 0.48, 0.28, 0.78);
      if (rng() < shapeChance || isBoss) {
        shape = SHAPE_NAMES[Math.floor(rng() * SHAPE_NAMES.length)];
      }
    }
    const wallCount = (BOARD_SHAPES[shape] || []).length;
    const playable = 64 - wallCount;

    // 2. 可用目標池（隨關數解鎖）
    const pool = ["score", "jelly", "ice", "ingredient", "stone", "choco"];
    if (lv >= 45) pool.push("collect");
    if (lv >= 61) pool.push("lock");
    if (lv >= 201) pool.push("bomb");

    let primaryType;
    if (lv === 45) primaryType = "collect";
    else if (lv === 61) primaryType = "lock";
    else if (lv === 201) primaryType = "bomb";
    else if (lv === 121) primaryType = "stone";
    else if (lv === 401) primaryType = "choco";
    else if (lv === 451) primaryType = "ice";
    else if (lv === 1000) primaryType = "jelly";
    else primaryType = pool[(lv + Math.floor(rng() * pool.length)) % pool.length];

    const primary = buildObjectiveEntry(primaryType, lv, diff, playable, colors, rng);
    const objs = [primary];

    // 3. Lv 301+ 雙重目標（相容搭配，不互相排擠）
    const compatMap = {
      jelly:      ["lock", "collect", "ice", "stone"],
      ice:        ["collect", "lock", "bomb", "stone"],
      ingredient: ["stone", "lock", "collect", "jelly"],
      stone:      ["jelly", "collect", "lock", "bomb"],
      choco:      ["collect", "lock", "score"],
      collect:    ["jelly", "ice", "lock", "stone", "bomb"],
      lock:       ["jelly", "ice", "collect", "ingredient"],
      bomb:       ["jelly", "ice", "collect", "stone"],
      score:      ["lock", "collect", "stone"],
    };

    const dualChance = lv === 301 ? 1 : (lv >= 301 ? (isBoss ? 1 : 0.46 + diff * 0.22) : 0);
    if (rng() < dualChance) {
      const cands = (compatMap[primaryType] || ["collect"]).filter((t) => pool.indexOf(t) >= 0);
      if (cands.length) {
        const secType = lv === 301 ? "lock" : cands[Math.floor(rng() * cands.length)];
        const sec = buildObjectiveEntry(secType, lv, diff * 0.85, playable, colors, rng);
        // 雙重目標時略微縮減單項數量，保持手感流暢
        if (sec.type !== "score") sec.goal = Math.max(2, Math.round(sec.goal * 0.72));
        if (primary.type !== "score") primary.goal = Math.max(2, Math.round(primary.goal * 0.82));
        objs.push(sec);
      }
    }

    // 4. 額外輔助機關與障礙
    const hasObj = (t) => objs.some((o) => o.type === t);

    let locks = 0;
    if (lv >= 81 && !hasObj("lock") && rng() < clamp(0.18 + diff * 0.35, 0.18, 0.55)) {
      locks = Math.round(clamp(2 + diff * 6, 2, 8));
    }

    let mystery = 0;
    if (lv === 101 || (lv >= 101 && rng() < clamp(0.24 + diff * 0.3, 0.24, 0.52))) {
      mystery = lv === 101 ? 4 : Math.round(clamp(2 + diff * 4, 2, 6));
    }

    let conveyors = [];
    if (lv === 161 || (lv >= 161 && !hasObj("choco") && rng() < clamp(0.22 + diff * 0.28, 0.22, 0.48))) {
      const beltCount = (lv >= 420 && rng() < 0.45) ? 2 : 1;
      conveyors = buildConveyors(lv, shape, rng, beltCount);
    }

    let bombs = null;
    if (hasObj("bomb")) {
      const bo = objs.find((o) => o.type === "bomb");
      bombs = {
        initCount: Math.min(3, Math.max(2, Math.ceil(bo.goal / 3))),
        timer: bo.timer,
        respawn: true,
        maxActive: 3,
      };
    } else if (lv >= 220 && rng() < clamp(0.12 + diff * 0.22, 0.12, 0.34)) {
      bombs = {
        initCount: lv >= 600 ? 2 : 1,
        timer: Math.round(clamp(13 - diff * 5, 8, 13)),
        respawn: lv >= 501 && isBoss,
        maxActive: 2,
      };
    }

    let portals = [];
    if (lv === 251 || (lv >= 251 && rng() < clamp(0.22 + diff * 0.28, 0.22, 0.5))) {
      const pCount = (lv >= 520 && rng() < 0.45) ? 2 : 1;
      portals = buildPortals(shape, rng, pCount);
    }

    let chameleons = 0;
    if (lv === 361 || (lv >= 361 && rng() < clamp(0.22 + diff * 0.32, 0.22, 0.54))) {
      chameleons = lv === 361 ? 3 : Math.round(clamp(2 + diff * 4, 2, 6));
    }

    // 5. 時間預算（高難度更緊湊，但對高負載／雙目標／運送水果微調以維持可通關性）
    let time = 78 - diff * 20;
    if (hasObj("ingredient")) time += 10;
    if (hasObj("choco")) time += 6;
    if (objs.length > 1) time += 8;
    if (isBoss) time += 6;
    if (isChapterBoss) time += 6;
    time = Math.round(clamp(time, 56, 98));

    const compatSingle = makeSingleObjConfig(primary);

    return Object.assign({}, compatSingle, {
      level: lv,
      chapter: ch.id,
      chapterName: ch.name,
      time,
      colors,
      obj: primary.type,
      objs,
      shape,
      boss: isBoss,
      chapterBoss: isChapterBoss,
      diff,
      locks,
      mystery,
      conveyors,
      portals,
      bombs,
      chameleons,
      theme: getStageTheme(lv),
    });
  }

  const api = {
    CAMPAIGN_LEVELS,
    CHAPTERS,
    BOARD_SHAPES,
    UNLOCK_HINTS,
    STAGE_MOTIFS,
    getLevelConfig,
    getChapter,
    getUnlockHint,
    getStageTheme,
    seededRng,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.CandyPopLevels = api;
})(typeof window !== "undefined" ? window : globalThis);
