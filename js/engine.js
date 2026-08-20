/* =========================================================
   Grow a Tree — game engine
   ========================================================= */
window.G = {
  state: null, species: null, stage: null, tree: null,
  level: 1, incomePerMin: 0, growthRate: 0, growthMult: 1,
  waterPower: 1.5, moist: 0, cashAcc: 0,
  cam: { y: 0.5, zoom: 40, targetY: 0.5, viewH: 20, autoFollow: true, followTimer: 0 },
  viewH: 20,
  time: 0, timeOfDay: 8, cycleSeconds: 480, dayFactor: 1,
  activeEvents: {}, eventTimer: 12, weather: { rain: false, wind: false, storm: false },
  windStrength: 0, windSway: 0.02, goldenLeaf: null,
  disaster: null, disasterWarn: null, disasterTimer: 420, disasterShake: 0, recovery: 0,
  animalTimer: 3, growthFxTimer: 0, incomeFxTimer: 0, achvTimer: 1, autosaveTimer: 10,
  running: false, mode: "guest", user: null, lastSave: 0, slot: 0,
  savedServer: false,
};

const SLOT_COUNT = 4;
const SLOT_META_KEY = "growatree_slotmeta";

function readSlotMeta() {
  try { return JSON.parse(localStorage.getItem(SLOT_META_KEY)) || {}; } catch (e) { return {}; }
}
function writeSlotMeta(m) { localStorage.setItem(SLOT_META_KEY, JSON.stringify(m)); }
function guestKey(i) { return "growatree_guest_" + i; }

/* move a pre-slot save (growatree_guest) into slot 0 once */
function ensureLegacyGuest() {
  const legacy = localStorage.getItem("growatree_guest");
  if (legacy && !localStorage.getItem(guestKey(0))) localStorage.setItem(guestKey(0), legacy);
  localStorage.removeItem("growatree_guest");
}

function guestSlotMeta(i) {
  const raw = localStorage.getItem(guestKey(i));
  if (!raw) return null;
  try {
    const st = JSON.parse(raw);
    return {
      slot: i, used: true,
      species: st.species || "oak",
      height: st.height || 0, level: st.level || 1,
      cash: st.treeCash || 0,
      updatedAt: st.lastSeen || 0, createdAt: st.createdAt || 0,
    };
  } catch (e) { return null; }
}

window.Engine = (function () {
  "use strict";
  const C = window.CONFIG;
  const E = {};

  /* ---------------- day/night ---------------- */
  function smoothstep(a, b, x) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }
  function dayFactorFor(t) {
    const rise = 5.6, set = 18.4, half = 1.6;
    if (t < rise - half || t > set + half) return 0;
    if (t < rise + half) return smoothstep(rise - half, rise + half, t);
    if (t < set - half) return 1;
    return 1 - smoothstep(set - half, set + half, t);
  }

  /* ---------------- state ---------------- */
  function newState() {
    return {
      version: 1,
      createdAt: Date.now(),
      height: 0.35,
      growthXP: 0,
      treeCash: 10,
      totalEarned: 0,
      totalWatered: 0,
      species: "oak",
      speciesChosen: false,
      unlockedSpecies: ["oak"],
      upgrades: { soil: 0, can: 0, waterer: 0, lamp: 0, rain: 0, cloud: 0 },
      inventory: { fertilizer: 0, super: 0, potion: 0, feed: 0 },
      decorations: {},
      decorationsPlaced: [],
      achievements: [],
      animalsDiscovered: {},
      flags: {},
      planets: { unlocked: [], active: null },
      settings: { music: 0.5, sfx: 0.8, cycle: "normal", quality: "high" },
      buffs: { fertilizer: 0, super: 0, potion: 0, feed: 0 },
      daily: null,
      lastSeen: Date.now(),
      seed: Math.floor(Math.random() * 1e9),
    };
  }

  function sanitize(s) {
    const def = newState();
    if (!s || typeof s !== "object") return def;
    for (const k in def) if (!(k in s)) s[k] = def[k];
    if (typeof s.height !== "number" || !isFinite(s.height)) s.height = def.height;
    if (typeof s.treeCash !== "number" || !isFinite(s.treeCash)) s.treeCash = def.treeCash;
    s.upgrades = Object.assign({ soil: 0, can: 0, waterer: 0, lamp: 0, rain: 0, cloud: 0 }, s.upgrades || {});
    s.inventory = Object.assign({ fertilizer: 0, super: 0, potion: 0, feed: 0 }, s.inventory || {});
    s.buffs = Object.assign({ fertilizer: 0, super: 0, potion: 0, feed: 0 }, s.buffs || {});
    s.settings = Object.assign({ music: 0.5, sfx: 0.8, cycle: "normal", quality: "high" }, s.settings || {});
    s.decorations = s.decorations || {};
    s.decorationsPlaced = s.decorationsPlaced || [];
    s.achievements = s.achievements || [];
    s.animalsDiscovered = s.animalsDiscovered || {};
    s.unlockedSpecies = s.unlockedSpecies || ["oak"];
    s.flags = s.flags || {};
    s.planets = Object.assign({ unlocked: [], active: null }, s.planets || {});
    if (!Array.isArray(s.planets.unlocked)) s.planets.unlocked = [];
    if (!C.PLANETS.some((p) => p.id === s.planets.active)) s.planets.active = null;
    if (typeof s.speciesChosen !== "boolean") s.speciesChosen = false;
    if (!C.SPECIES.some((sp) => sp.id === s.species)) s.species = "oak";
    ensureDaily(s);
    return s;
  }

  /* ---------------- daily quests ---------------- */
  function todayStr() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function pickDailyQuests(s) {
    const byMetric = (m) => C.QUESTS.filter((q) => q.metric === m);
    const tier = s.height < 100 ? 0 : s.height < 500 ? 1 : s.height < 2000 ? 2 : s.height < 8000 ? 3 : 4;
    const pick = (pool) => pool[Math.min(tier, pool.length - 1)];
    const chosen = [byMetric("watered"), byMetric("height"), byMetric("earned")].map(pick);
    const misc = byMetric("events").concat(byMetric("animals"), byMetric("buys"), byMetric("level"));
    chosen.push(misc[Math.floor(Math.random() * misc.length)]);
    return chosen.map((q) => ({ id: q.id, ready: false, claimed: false }));
  }

  function rollDailyQuests() {
    const s = G.state;
    s.daily = {
      day: todayStr(),
      startHeight: s.height || 0,
      startLevel: s.level || 1,
      watered: 0, earned: 0, events: 0, animals: 0, buys: 0,
      quests: pickDailyQuests(s),
    };
  }

  function ensureDaily(s) {
    if (!s.daily || s.daily.day !== todayStr()) rollDailyQuests();
    if (!s.daily.quests) s.daily.quests = pickDailyQuests(s);
  }

  E.questProgress = function (q) {
    const s = G.state;
    const qd = C.QUESTS.find((x) => x.id === q.id);
    if (!qd || !s.daily) return 0;
    const d = s.daily;
    switch (qd.metric) {
      case "watered": return d.watered;
      case "height": return Math.max(0, (s.height || 0) - d.startHeight);
      case "earned": return d.earned;
      case "events": return d.events;
      case "animals": return d.animals;
      case "buys": return d.buys;
      case "level": return Math.max(0, G.level - d.startLevel);
    }
    return 0;
  };

  function checkQuests() {
    const s = G.state;
    if (!s.daily) return;
    for (const q of s.daily.quests) {
      if (q.claimed || q.ready) continue;
      const qd = C.QUESTS.find((x) => x.id === q.id);
      if (qd && E.questProgress(q) >= qd.goal) {
        q.ready = true;
        window.AudioFX.play("achieve");
        window.UI && UI.questCompleteToast(qd);
        E.saveSoon();
      }
    }
  }

  E.claimQuest = function (id) {
    const s = G.state;
    const q = (s.daily && s.daily.quests) ? s.daily.quests.find((x) => x.id === id) : null;
    if (!q || !q.ready || q.claimed) return { ok: false, msg: "Not ready to claim yet" };
    const qd = C.QUESTS.find((x) => x.id === id);
    q.claimed = true;
    s.treeCash = round2(s.treeCash + qd.reward.cash);
    s.totalEarned = round2(s.totalEarned + qd.reward.cash);
    s.growthXP += qd.reward.xp;
    window.AudioFX.play("buy");
    window.UI && UI.toast("🎁", "Quest reward!", `+${qd.reward.cash} Tree Cash · +${qd.reward.xp} XP`, "gold");
    E.checkAchievements();
    E.saveSoon();
    return { ok: true };
  };

  E.onAnimalFound = function () {
    if (G.state && G.state.daily) G.state.daily.animals++;
  };

  /* ---------------- derived stats ---------------- */
  function ensureWorld() {
    if (!G.pond) G.pond = { x: 9, y: 0, rx: 6.5, ry: 1.7 };
  }

  function recompute() {
    const s = G.state;
    if (!s) return;
    ensureWorld();
    const species = C.SPECIES.find((sp) => sp.id === s.species) || C.SPECIES[0];
    G.species = species;
    G.stage = C.stageForHeight(s.height);
    G.level = C.levelForXP(s.growthXP);
    s.level = G.level;

    // water buff
    G.waterPower = 1.5 + (s.upgrades.can || 0) * 0.10;
    const waterBuff = G.moist > 0 ? G.waterPower : 1;

    // consumable buffs (multiply active)
    let buffMult = 1;
    for (const k in s.buffs) {
      if (s.buffs[k] > 0) {
        const c = C.CONSUMABLES.find((x) => x.key === k);
        if (c && c.mult) buffMult *= c.mult;
      }
    }

    // event growth mult
    let eventMult = 1;
    for (const id in G.activeEvents) {
      const ev = C.EVENTS.find((x) => x.id === id);
      if (ev && ev.growth && ev.growth > 1) eventMult *= ev.growth;
    }
    if (G.activeEvents.rain || G.activeEvents.storm) {
      eventMult *= 1 + (s.upgrades.rain || 0) * 0.15;
    }
    // active disaster slows growth; brief recovery boost after it passes
    if (G.disaster) {
      const dd = C.DISASTERS.find((x) => x.id === G.disaster.id);
      if (dd) eventMult *= dd.growth;
    }
    if (G.recovery > 0) eventMult *= 1.3;

    const rainMachine = (s.upgrades.rain || 0) > 0;
    const upgradesMult =
      (1 + (s.upgrades.soil || 0) * 0.08) *
      (1 + (s.upgrades.lamp || 0) * 0.12) *
      (1 + (G.level - 1) * 0.01) *
      (rainMachine ? 1.05 : 1);

    // active planet grants a growth bonus
    const activePlanet = s.planets && s.planets.active ? C.PLANETS.find((p) => p.id === s.planets.active) : null;
    const planetMult = activePlanet ? (1 + activePlanet.bonus) : 1;

    G.growthMult = Math.min(C.MAX_GROWTH_MULT,
      species.growth * upgradesMult * waterBuff * buffMult * eventMult * planetMult);
    G.growthRate = C.baseGrowthRate(s.height) * G.growthMult;

    // income
    let incomeMult = species.income * (1 + (G.level - 1) * 0.005);
    if (G.activeEvents.rainbow) incomeMult *= 1.5;
    G.incomePerMin = C.incomeForHeight(s.height) * incomeMult;
  }

  /* ---------------- camera ---------------- */
  function updateCamera(dt) {
    const s = G.state;
    const target = Math.max(1.2, Math.min(64, s.height * 3.5));
    // also zoom out just enough that the slim tree fits on screen horizontally
    let fit = target;
    if (G.tree && G.tree.W && window.Renderer && Renderer.h) {
      const aspect = Renderer.h / Math.max(1, Renderer.w);
      fit = Math.max(target, Math.min(150, G.tree.W * 2 * aspect * 1.3));
    }
    G.viewH += (fit - G.viewH) * Math.min(1, dt * 3);
    G.cam.zoom = window.Renderer && Renderer.h ? Renderer.h / G.viewH : 40;
    G.cam.viewH = G.viewH;

    if (G.cam.followTimer > 0) {
      G.cam.followTimer -= dt;
      if (G.cam.followTimer <= 0) G.cam.autoFollow = true;
    }
    let targetY;
    if (G.cam.autoFollow) {
      targetY = G.viewH >= s.height * 1.1
        ? s.height * 0.5
        : s.height - G.viewH * 0.32;
    } else {
      targetY = G.cam.y;
    }
    G.cam.y += (targetY - G.cam.y) * Math.min(1, dt * 3.5);
    G.cam.targetY = targetY;
  }

  E.scrollBy = function (meters) {
    G.hasScrolled = true;
    // The taller the tree, the more ground you need to cover — scale scroll
    // sensitivity so a giant tree doesn't take thousands of swipes to travel.
    // Small trees feel exactly the same; a 100 km tree scrolls ~26× faster.
    const h = G.state ? G.state.height : 0;
    const boost = 1 + Math.min(30, h / 3500);
    G.cam.y += meters * boost;
    G.cam.y = Math.max(-G.viewH * 0.4, Math.min(G.state.height + G.viewH * 0.6, G.cam.y));
    G.cam.autoFollow = false;
    G.cam.followTimer = 6;
  };

  E.scrollToTop = function () {
    G.cam.autoFollow = true;
    G.cam.followTimer = 0;
  };

  /* ---------------- effects ---------------- */
  function spawnWaterFx() {
    const H = G.state.height;
    const R = window.Renderer;
    for (let i = 0; i < 16; i++) {
      R.addParticle({
        type: "drop", x: (Math.random() - 0.5) * 2, y: H * (0.2 + Math.random() * 0.7),
        vx: (Math.random() - 0.5) * 1.5, vy: -2 - Math.random() * 4, grav: 9,
        life: 0.7 + Math.random() * 0.6, color: "#7fd4ff", size: 1.4,
      });
    }
  }

  function spawnGrowthFx() {
    const H = G.state.height;
    const W = (G.tree && G.tree.W) ? G.tree.W * 1.6 : Math.min(H * 0.19, 26);
    const R = window.Renderer;
    const n = 3;
    for (let i = 0; i < n; i++) {
      R.addParticle({
        type: "sparkle", x: (Math.random() - 0.5) * W * 2, y: H * (0.6 + Math.random() * 0.4),
        vx: (Math.random() - 0.5) * 2, vy: 1 + Math.random() * 2, life: 0.9,
        color: "#a8f0b0", size: 1.6 + Math.random() * 1.6,
      });
    }
  }

  /* ---------------- actions ---------------- */
  E.water = function () {
    if (!G.state || !G.running) return;
    const s = G.state;
    G.moist = Math.min(60, G.moist + 15);
    s.totalWatered++;
    if (s.daily) s.daily.watered++;
    s.growthXP += 5;
    s.height += 0.03 * (1 + (s.upgrades.can || 0) * 0.1);
    spawnWaterFx();
    window.AudioFX.play("water");
    window.AudioFX.play("grow");
    E.checkAchievements();
    E.saveSoon();
  };

  function applyBuff(key) {
    const c = C.CONSUMABLES.find((x) => x.key === key);
    if (!c) return;
    G.state.buffs[key] = Math.max(G.state.buffs[key] || 0, c.duration);
    if (key === "potion") {
      G.state.height += Math.max(0.5, G.state.height * 0.02);
      G.state.growthXP += 40;
    }
  }

  E.buyConsumable = function (id) {
    const s = G.state;
    const c = C.CONSUMABLES.find((x) => x.id === id);
    if (!c) return { ok: false, msg: "Unknown item" };
    const cost = C.consumableCost(c, s.inventory[id] || 0);
    if (s.treeCash < cost) return { ok: false, msg: "Not enough Tree Cash" };
    s.treeCash = round2(s.treeCash - cost);
    s.inventory[id] = (s.inventory[id] || 0) + 1;
    if (s.daily) s.daily.buys++;
    if (c.kind === "buff") {
      applyBuff(c.key);
      s.growthXP += Math.round(cost / 20);
    } else if (c.kind === "feed") {
      s.buffs.feed = Math.max(s.buffs.feed || 0, c.duration);
      // burst of animals
      for (let i = 0; i < 4; i++) spawnRandomAnimal(true);
    }
    window.AudioFX.play("buy");
    E.checkAchievements();
    E.saveSoon();
    return { ok: true };
  };

  E.useConsumable = function (id) {
    const s = G.state;
    const c = C.CONSUMABLES.find((x) => x.id === id);
    if (!c || !s.inventory[id]) return { ok: false, msg: "None owned" };
    s.inventory[id]--;
    if (c.kind === "buff") {
      applyBuff(c.key);
      window.AudioFX.play("plant");
    } else if (c.kind === "feed") {
      s.buffs.feed = Math.max(s.buffs.feed || 0, c.duration);
      for (let i = 0; i < 4; i++) spawnRandomAnimal(true);
      window.AudioFX.play("chirp");
    }
    E.saveSoon();
    return { ok: true };
  };

  E.buyUpgrade = function (id) {
    const s = G.state;
    const u = C.UPGRADES.find((x) => x.id === id);
    if (!u) return { ok: false, msg: "Unknown upgrade" };
    const lvl = s.upgrades[id] || 0;
    if (lvl >= u.max) return { ok: false, msg: "Max level reached" };
    const cost = C.upgradeCost(u, lvl);
    if (s.treeCash < cost) return { ok: false, msg: "Not enough Tree Cash" };
    s.treeCash = round2(s.treeCash - cost);
    s.upgrades[id] = lvl + 1;
    if (s.daily) s.daily.buys++;
    s.growthXP += Math.round(cost / 20);
    window.AudioFX.play("buy");
    if (id === "cloud") window.Renderer.ensureClouds(G);
    E.checkAchievements();
    E.saveSoon();
    return { ok: true };
  };

  E.buyDecoration = function (id) {
    const s = G.state;
    const d = C.DECORATIONS.find((x) => x.id === id);
    if (!d) return { ok: false, msg: "Unknown decoration" };
    if (s.treeCash < d.cost) return { ok: false, msg: "Not enough Tree Cash" };
    s.treeCash = round2(s.treeCash - d.cost);
    s.decorations[id] = (s.decorations[id] || 0) + 1;
    s.decorationsPlaced.push(id);
    if (s.daily) s.daily.buys++;
    window.AudioFX.play("buy");
    E.checkAchievements();
    E.saveSoon();
    return { ok: true };
  };

  E.unlockSpecies = function (id) {
    const s = G.state;
    const sp = C.SPECIES.find((x) => x.id === id);
    if (!sp) return { ok: false, msg: "Unknown species" };
    if (s.unlockedSpecies.includes(id)) return { ok: false, msg: "Already unlocked" };
    if (s.height < sp.unlock.height) return { ok: false, msg: `Grow to ${sp.unlock.height}m first` };
    if (s.treeCash < sp.unlock.cost) return { ok: false, msg: "Not enough Tree Cash" };
    s.treeCash = round2(s.treeCash - sp.unlock.cost);
    s.unlockedSpecies.push(id);
    if (s.daily) s.daily.buys++;
    E.setSpecies(id);
    window.AudioFX.play("achieve");
    E.checkAchievements();
    E.saveSoon();
    return { ok: true };
  };

  E.setSpecies = function (id) {
    const s = G.state;
    if (!s.unlockedSpecies.includes(id)) return;
    s.species = id;
    G.tree.genKey = "";
    recompute();
    window.AudioFX.play("plant");
    E.saveSoon();
  };

  E.chooseStartSpecies = async function (id) {
    const s = G.state;
    const sp = C.SPECIES.find((x) => x.id === id);
    if (!sp) return;
    if (!s.unlockedSpecies.includes(id)) s.unlockedSpecies.push(id);
    s.species = id;
    s.speciesChosen = true;
    G.tree.genKey = "";
    recompute();
    window.Renderer.genTree(G);
    window.AudioFX.play("plant");
    window.AudioFX.play("achieve");
    await E.save();
  };

  E.waterAt = function (wx, wy) {
    E.water();
    window.Renderer.sprayWater(wx, wy);
  };

  E.collectGolden = function () {
    const s = G.state;
    if (!G.goldenLeaf) return;
    G.goldenLeaf = null;
    const reward = 25 + Math.floor(s.height * 0.5);
    s.treeCash = round2(s.treeCash + reward);
    s.totalEarned = round2(s.totalEarned + reward);
    s.growthXP += 120;
    s.flags.goldenLeaf = true;
    window.AudioFX.play("golden");
    window.UI && window.UI.floater(G.goldenLeafX || 0, G.goldenLeafY || 0, `+$${reward}`, "cash");
    E.checkAchievements();
    E.saveSoon();
  };

  E.tryCollectGolden = function (wx, wy) {
    if (!G.goldenLeaf) return false;
    const dx = G.goldenLeaf.x - wx, dy = G.goldenLeaf.y - wy;
    if (dx * dx + dy * dy < 4) {
      G.goldenLeafX = G.goldenLeaf.x; G.goldenLeafY = G.goldenLeaf.y;
      E.collectGolden();
      return true;
    }
    return false;
  };

  /* ---------------- achievements ---------------- */
  E.checkAchievements = function () {
    const s = G.state;
    if (!s) return;
    for (const a of C.ACHIEVEMENTS) {
      if (s.achievements.includes(a.id)) continue;
      try {
        if (a.check(s)) {
          s.achievements.push(a.id);
          s.treeCash = round2(s.treeCash + a.reward.cash);
          s.totalEarned = round2(s.totalEarned + a.reward.cash);
          s.growthXP += a.reward.xp;
          window.AudioFX.play("achieve");
          if (window.UI) UI.achievementToast(a);
        }
      } catch (e) { /* ignore bad checks */ }
    }
  };

  /* ---------------- planets ---------------- */
  E.checkEarth = function () {
    const s = G.state;
    if (!s || s.flags.earthComplete || s.height < C.EARTH_COMPLETE) return;
    s.flags.earthComplete = true;
    window.AudioFX.play("achieve");
    if (window.UI) UI.toast("🛰️", "Earth complete!", "You outgrew the sky — the cosmos is open. Travel in the Planets tab.", "gold", {
      label: "🪐 Explore worlds",
      fn: function () { if (window.UI && window.UI.openPanel) window.UI.openPanel("planets"); },
    });
    E.checkAchievements();
    E.saveSoon();
  };

  E.checkPlanets = function () {
    const s = G.state;
    if (!s) return;
    // the cosmos only opens after Earth is finished
    if (!s.flags.earthComplete) return;
    for (const p of C.PLANETS) {
      if (s.planets.unlocked.indexOf(p.id) !== -1) continue;
      if (s.height >= p.unlock) {
        s.planets.unlocked.push(p.id);
        s.treeCash = round2(s.treeCash + p.reward);
        s.totalEarned = round2(s.totalEarned + p.reward);
        window.AudioFX.play("achieve");
        if (window.UI) UI.planetUnlocked(p);
        E.saveSoon();
      }
    }
  };

  E.visitPlanet = function (id) {
    const s = G.state;
    if (!s || !s.planets) return { ok: false, msg: "Not available yet" };
    // the cosmos only opens after Earth is finished
    if (!s.flags.earthComplete) return { ok: false, msg: "Finish Earth first — grow past " + C.EARTH_COMPLETE.toLocaleString() + "m" };
    // empty id = return home
    if (!id) {
      if (!s.planets.active) return { ok: false, msg: "You're already home" };
      s.planets.active = null;
      if (window.Renderer && window.Renderer.animals) window.Renderer.animals.length = 0;
      recompute();
      window.AudioFX.play("click");
      window.UI && UI.toast("🌍", "Welcome home", "Your own familiar sky returns.");
      E.saveSoon();
      return { ok: true };
    }
    if (s.planets.unlocked.indexOf(id) === -1) {
      return { ok: false, msg: "Reach its height to unlock this world" };
    }
    if (s.planets.active === id) return { ok: false, msg: "Already visiting " + (C.PLANETS.find((p) => p.id === id) || {}).name };
    s.planets.active = id;
    if (window.Renderer && window.Renderer.animals) window.Renderer.animals.length = 0;
    recompute();
    window.AudioFX.play("buy");
    window.UI && UI.toast((C.PLANETS.find((p) => p.id === id) || {}).ico, "Traveling to " + (C.PLANETS.find((p) => p.id === id) || {}).name, "The sky changes around you…");
    E.saveSoon();
    return { ok: true };
  };

  /* ---------------- disasters ---------------- */
  function pickDisaster() {
    const pool = C.DISASTERS.filter((d) => G.state.height >= d.min);
    if (!pool.length) return null;
    let total = 0;
    for (const d of pool) total += d.weight;
    let r = Math.random() * total;
    for (const d of pool) { r -= d.weight; if (r <= 0) return d; }
    return pool[pool.length - 1];
  }

  E.startDisasterWarn = function () {
    const d = pickDisaster();
    if (!d) { G.disasterTimer = 300; return; }
    G.disasterWarn = { id: d.id, t: 8 };
    window.AudioFX.play("warn");
    window.UI && UI.disasterWarn(d);
  };

  function startDisaster(d) {
    G.disaster = { id: d.id, endsAt: G.time + d.dur };
    if (G.state.daily) G.state.daily.events++;
    if (d.id === "blizzard") window.AudioFX.play("snow");
    if (d.id === "frost") window.AudioFX.play("frost");
    if (d.id === "lightning") {
      window.AudioFX.setStorm(true);
      G.disasterShake = 1;
      window.Renderer.setFlash(0.9);
    }
    if (d.id === "gale") {
      window.AudioFX.setWind(true);
      G.disasterShake = 0.5;
    }
    if (d.id === "thieves") window.AudioFX.play("warn");
    window.UI && UI.disasterStart(d);
  }

  function endDisaster() {
    const s = G.state;
    const d = C.DISASTERS.find((x) => x.id === G.disaster.id);
    const loss = d ? C.disasterDamage(d, s.height, s.upgrades.ward || 0) : 0;
    if (loss > 0.05) {
      s.height = Math.max(0.5, s.height - loss);
      window.AudioFX.play("chop");
      G.disasterShake = 0.8;
      window.UI && UI.toast(d.emoji, `${d.name} hit your tree!`, `Your tree lost ${loss.toFixed(1)}m`, "danger");
    } else {
      window.AudioFX.play("thud");
      window.UI && UI.toast(d.emoji, `${d.name} has passed`, "Your tree survived.", "blue");
    }
    s.flags.disastersSurvived = (s.flags.disastersSurvived || 0) + 1;
    G.recovery = 45; // recovery growth boost after surviving
    if (d && d.id === "lightning") window.AudioFX.setStorm(false);
    if (d && d.id === "gale") window.AudioFX.setWind(false);
    G.disaster = null;
    G.disasterTimer = 600;
    E.checkAchievements();
    E.saveSoon();
  }

  function updateDisaster(dt) {
    if (G.disasterWarn) {
      G.disasterWarn.t -= dt;
      if (G.disasterWarn.t <= 0) {
        const d = C.DISASTERS.find((x) => x.id === G.disasterWarn.id);
        G.disasterWarn = null;
        if (d) startDisaster(d);
      }
    }
    if (G.disaster) {
      const d = C.DISASTERS.find((x) => x.id === G.disaster.id);
      if (G.time >= G.disaster.endsAt) { endDisaster(); return; }
      const R = window.Renderer;
      const H = G.state.height;
      const W = (G.tree && G.tree.W) ? G.tree.W : 10;
      const halfW = (R.w / 2) / G.cam.zoom;
      if ((d.id === "blizzard" || d.id === "frost") && Math.random() < 12 * dt) {
        R.addParticle({
          type: "snow", x: (Math.random() - 0.5) * halfW * 2.2, y: G.cam.y + G.viewH * 0.62,
          vx: (Math.random() - 0.5) * 1.6, vy: -(1.5 + Math.random() * 2.5),
          grav: 0.8, drag: 1.1, life: 26, size: 0.7 + Math.random() * 1.3,
        });
      }
      if (d.id === "pests" && Math.random() < 14 * dt) {
        R.addParticle({
          type: "bug", x: (Math.random() - 0.5) * W * 2, y: H * (0.3 + Math.random() * 0.6),
          vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4, drag: 0.4,
          life: 2.5, size: 0.7 + Math.random() * 0.8,
        });
      }
      if (d.id === "gale" && Math.random() < 8 * dt) {
        R.addParticle({
          type: "leaf", x: (Math.random() - 0.5) * W * 2, y: H * (0.25 + Math.random() * 0.7),
          vx: 8 + Math.random() * 14, vy: -5 - Math.random() * 6, grav: 3,
          life: 3.5, color: Math.random() < 0.5 ? "#7fae4a" : "#5f8f38",
          size: 1.4, spin: (Math.random() - 0.5) * 10, rot: Math.random() * 6,
        });
      }
      if (d.id === "lightning" && Math.random() < dt * 0.6) {
        window.Renderer.setFlash(0.8);
        window.AudioFX.play("thunder");
        G.disasterShake = Math.max(G.disasterShake, 0.6);
      }
      if (d.id === "drought" && G.moist > 0) G.moist = Math.max(0, G.moist - dt * 2);
    }
    if (G.disasterTimer > 0) G.disasterTimer -= dt;
    if (G.disasterTimer <= 0 && !G.disaster && !G.disasterWarn) E.startDisasterWarn();
    if (G.recovery > 0) G.recovery -= dt;
    if (G.disasterShake > 0) G.disasterShake -= dt * 2.2;
  }

  /* ---------------- events ---------------- */
  function eventEligible(ev) {
    const s = G.state;
    if (s.height < ev.min) return false;
    const day = G.dayFactor;
    if (ev.time === "day" && day < 0.5) return false;
    if (ev.time === "night" && day > 0.5) return false;
    return true;
  }

  function pickEvent() {
    const pool = C.EVENTS.filter(eventEligible);
    if (!pool.length) return null;
    let total = 0;
    for (const e of pool) total += e.weight;
    let r = Math.random() * total;
    for (const e of pool) { r -= e.weight; if (r <= 0) return e; }
    return pool[0];
  }

  E.triggerEvent = function (id) {
    const ev = C.EVENTS.find((x) => x.id === id);
    if (!ev) return;
    G.activeEvents[id] = { endsAt: G.time + ev.dur };
    if (G.state.daily) G.state.daily.events++;
    window.UI && UI.eventToast(ev);
    if (id === "storm") {
      G.state.flags.storm = true;
      window.AudioFX.setStorm(true);
      window.Renderer.setFlash(0.9);
    }
    if (id === "rain") window.AudioFX.setRain(true);
    if (id === "wind") window.AudioFX.setWind(true);
    if (id === "golden") spawnGoldenLeaf();
    if (id === "rare") spawnRareAnimal();
    if (id === "shooting") spawnShootingStars();
    if (id === "migration") spawnMigration();
    if (id === "butterflies") spawnButterflySwarm();
    E.checkAchievements();
  };

  function updateEvents(dt) {
    G.eventTimer -= dt;
    if (G.eventTimer <= 0) {
      const ev = pickEvent();
      if (ev) E.triggerEvent(ev.id);
      G.eventTimer = 28 + Math.random() * 40;
    }
    for (const id in G.activeEvents) {
      if (G.activeEvents[id].endsAt <= G.time) {
        delete G.activeEvents[id];
        if (id === "rain" || id === "storm") {
          if (!G.activeEvents.storm) window.AudioFX.setRain(false);
        }
        if (id === "storm") window.AudioFX.setStorm(false);
        if (id === "wind" && !G.activeEvents.storm) window.AudioFX.setWind(false);
      }
    }
    // weather visual FX
    const raining = G.activeEvents.rain || G.activeEvents.storm;
    if (raining && Math.random() < 60 * dt) {
      window.Renderer.addParticle({
        type: "drop", x: (Math.random() - 0.5) * 80, y: G.cam.y + G.viewH * 0.6,
        vx: -1, vy: -30, grav: 0, life: 1.2, color: "#9fd8ff", size: 1.2,
      });
    }
    if (G.activeEvents.storm && Math.random() < dt * 0.5) {
      window.Renderer.setFlash(0.8);
      window.AudioFX.play("thunder");
    }
    if (G.activeEvents.leaves && Math.random() < 12 * dt) {
      const H = G.state.height;
      const W = (G.tree && G.tree.W) ? G.tree.W * 1.6 : Math.min(H * 0.19, 26);
      window.Renderer.addParticle({
        type: "leaf", x: (Math.random() - 0.5) * W * 2, y: H * (0.3 + Math.random() * 0.6),
        vx: (Math.random() - 0.5) * 6, vy: -4 - Math.random() * 4, grav: 2,
        life: 3 + Math.random() * 2, color: ["#e0a03c", "#c9872f", "#efb54a"][Math.floor(Math.random() * 3)],
        size: 1.6, spin: (Math.random() - 0.5) * 6, rot: Math.random() * 6,
      });
    }
    if (G.activeEvents.fireflies && Math.random() < 10 * dt) {
      window.Renderer.addParticle({
        type: "firefly", x: (Math.random() - 0.5) * 40, y: G.cam.y + (Math.random() - 0.5) * G.viewH,
        vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, life: 2.5,
        size: 1.6,
      });
    }
    // wind strength
    const windTarget = (G.activeEvents.wind || G.activeEvents.storm) ? 1 : 0;
    G.windStrength += (windTarget - G.windStrength) * Math.min(1, dt * 2);
    G.windSway = 0.02 + G.windStrength * 0.16;
  }

  function spawnGoldenLeaf() {
    const H = G.state.height;
    const W = (G.tree && G.tree.W) ? G.tree.W * 1.4 : Math.min(H * 0.19, 26);
    G.goldenLeaf = {
      x: (Math.random() - 0.5) * W * 2,
      y: H * (0.25 + Math.random() * 0.7),
      life: 12,
    };
  }

  function spawnShootingStars() {
    for (let i = 0; i < 6; i++) {
      setTimeout(() => {
        window.Renderer.addParticle({
          type: "shooting", x: (Math.random() - 0.5) * 120, y: G.cam.y + G.viewH * 0.7,
          vx: 40 + Math.random() * 30, vy: -10 - Math.random() * 10, life: 1.4, size: 2,
        });
      }, i * 350);
    }
  }

  function spawnMigration() {
    for (let i = 0; i < 10; i++) {
      setTimeout(() => {
        const bird = C.ANIMALS.find((a) => a.id === "bird");
        window.Renderer.spawnAnimal(bird, G);
      }, i * 250);
    }
  }
  function spawnButterflySwarm() {
    for (let i = 0; i < 8; i++) {
      const b = C.ANIMALS.find((a) => a.id === "butterfly");
      window.Renderer.spawnAnimal(b, G);
    }
  }
  /* Animals on alien worlds come from that planet's own fauna; on Earth the
     usual unlocked creatures wander by. */
  function animalPool() {
    const s = G.state;
    if (s && s.planets && s.planets.active) {
      const pl = C.PLANETS.find((p) => p.id === s.planets.active);
      if (pl && pl.fauna && pl.fauna.length) return pl.fauna;
    }
    const day = G.dayFactor;
    return C.ANIMALS.filter((a) => {
      if (a.unlock.height > G.state.height) return false;
      if (a.time === "day" && day < 0.5) return false;
      if (a.time === "night" && day > 0.5) return false;
      if (a.time === "dusk" && (day > 0.85 || day < 0.15)) return false;
      return true;
    });
  }

  function spawnRareAnimal() {
    let pool;
    if (G.state && G.state.planets && G.state.planets.active) {
      const pl = C.PLANETS.find((p) => p.id === G.state.planets.active);
      pool = (pl && pl.fauna) || C.ANIMALS;
    } else {
      pool = C.ANIMALS.filter((a) => a.unlock.height <= G.state.height && (a.id === "phoenix" || a.id === "eagle" || a.id === "deer" || a.id === "fox"));
    }
    const pick = pool[Math.floor(Math.random() * pool.length)] || C.ANIMALS[0];
    window.Renderer.spawnAnimal(pick, G);
  }

  /* ---------------- animals ---------------- */
  function spawnRandomAnimal(force) {
    const pool = animalPool();
    if (!pool.length) return;
    let total = 0; for (const a of pool) total += a.weight;
    let r = Math.random() * total;
    let pick = pool[0];
    for (const a of pool) { r -= a.weight; if (r <= 0) { pick = a; break; } }
    window.Renderer.spawnAnimal(pick, G);
  }

  function updateAnimalSpawner(dt) {
    G.animalTimer -= dt;
    if (G.animalTimer <= 0) {
      const feedMult = G.state.buffs.feed > 0 ? 2.5 : 1;
      const stageIdx = C.STAGES.indexOf(G.stage);
      const base = Math.max(1.2, 4.5 - stageIdx * 0.4);
      G.animalTimer = (base / feedMult) * (0.6 + Math.random() * 0.8);
      const n = 1 + (stageIdx >= 3 ? 1 : 0) + (stageIdx >= 5 ? 1 : 0);
      for (let i = 0; i < n; i++) spawnRandomAnimal(false);
    }
  }

  /* ---------------- update ---------------- */
  function update(dt) {
    const s = G.state;
    if (!s || !G.running) return;
    G.time += dt;

    G.timeOfDay = (G.timeOfDay + dt * (24 / G.cycleSeconds)) % 24;
    G.dayFactor = dayFactorFor(G.timeOfDay);
    if (G.dayFactor < 0.5) s.flags.night = true;

    // daily quest rollover
    if (!s.daily || s.daily.day !== todayStr()) {
      rollDailyQuests();
      window.AudioFX.play("achieve");
      window.UI && UI.toast("📅", "New daily quests!", "Fresh challenges await in the Quests tab.");
    }

    recompute();

    // growth
    const growth = G.growthRate * dt;
    if (growth > 0) {
      s.height += growth;
      s.growthXP += growth * 30;
      G.growthFxTimer -= dt;
      if (G.growthFxTimer <= 0) { spawnGrowthFx(); G.growthFxTimer = 0.8; }
    }

    // finishing Earth opens the cosmos; planet unlocks happen after that
    E.checkEarth();
    E.checkPlanets();

    const newLevel = C.levelForXP(s.growthXP);
    if (newLevel > G.level) {
      G.level = newLevel;
      window.AudioFX.play("levelup");
      const bonus = newLevel * 10;
      s.treeCash = round2(s.treeCash + bonus);
      s.totalEarned = round2(s.totalEarned + bonus);
      window.UI && UI.levelUpToast(newLevel, bonus);
    }

    // income
    G.cashAcc += (G.incomePerMin / 60) * dt;
    if (G.cashAcc >= 0.01) {
      const add = Math.floor(G.cashAcc * 100) / 100;
      s.treeCash = round2(s.treeCash + add);
      s.totalEarned = round2(s.totalEarned + add);
      if (s.daily) s.daily.earned += add;
      G.cashAcc -= add;
      G.incomeFxTimer -= dt;
      if (G.incomeFxTimer <= 0 && G.incomePerMin > 0) {
        window.UI && UI.incomeTick(add);
        G.incomeFxTimer = 3;
      }
    }

    // buff timers
    for (const k in s.buffs) if (s.buffs[k] > 0) s.buffs[k] = Math.max(0, s.buffs[k] - dt);
    if (G.moist > 0) G.moist = Math.max(0, G.moist - dt);
    if ((s.upgrades.waterer || 0) > 0) {
      G.moist = Math.max(G.moist, Math.min(60, (s.upgrades.waterer || 0) * 6));
      if (Math.random() < dt * 0.5) spawnWaterFx();
    }

    updateEvents(dt);
    updateDisaster(dt);
    updateAnimalSpawner(dt);
    if (G.goldenLeaf) { G.goldenLeaf.life -= dt; if (G.goldenLeaf.life <= 0) G.goldenLeaf = null; }

    updateCamera(dt);

    // tree detail regeneration (species/stage/planet/quality aware)
    if (!G.tree || G.tree.genKey !== window.Renderer.genKey(G)) window.Renderer.genTree(G);

    G.achvTimer -= dt;
    if (G.achvTimer <= 0) { E.checkAchievements(); checkQuests(); G.achvTimer = 1.5; }

    G.autosaveTimer -= dt;
    if (G.autosaveTimer <= 0) { E.save(); G.autosaveTimer = 10; }
  }

  /* ---------------- save / load ---------------- */
  function round2(v) { return Math.round(v * 100) / 100; }

  function serialize() {
    const s = G.state;
    s.incomePerMin = round2(G.incomePerMin);
    s.growthRate = round2(G.growthRate * 100) / 100;
    s.level = G.level;
    s.lastSeen = Date.now();
    return JSON.parse(JSON.stringify(s));
  }

  E.saveSoon = function () {
    G.autosaveTimer = Math.min(G.autosaveTimer, 2);
  };

  E.save = async function () {
    const s = G.state;
    if (!s) return;
    const data = serialize();
    if (G.mode === "account") {
      try {
        await window.API.save(data, G.slot || 0);
        G.lastSave = Date.now();
        G.savedServer = true;
      } catch (e) {
        console.warn("Save failed", e);
        if (window.UI) UI.toast("⚠️", "Could not save to cloud", e.message);
      }
    } else {
      localStorage.setItem(guestKey(G.slot || 0), JSON.stringify(data));
      G.lastSave = Date.now();
    }
  };

  function applyOfflineLocal(state) {
    const now = Date.now();
    const elapsed = Math.max(0, (now - (state.lastSeen || now)) / 1000);
    const capped = Math.min(elapsed, C.OFFLINE_CAP_SECONDS);
    if (capped < 30) return null;
    // idle income is a flat rate while away, regardless of your active rate
    const income = (window.CONFIG.IDLE_INCOME_PER_MIN || 0.2) * (capped / 60);
    const growth = (state.growthRate || 0) * capped;
    state.treeCash = round2(state.treeCash + income);
    state.totalEarned = round2(state.totalEarned + income);
    state.height += growth;
    state.lastSeen = now;
    return { seconds: capped, cashEarned: round2(income), growthMeters: round2(growth) };
  }

  E.startGuest = function (slotIdx) {
    ensureLegacyGuest();
    const i = slotIdx == null ? (readSlotMeta().active || 0) : slotIdx;
    const raw = localStorage.getItem(guestKey(i));
    let offline = null;
    let st = null;
    if (raw) {
      try {
        st = sanitize(JSON.parse(raw));
        offline = applyOfflineLocal(st);
      } catch (e) { st = null; }
    }
    if (!st) st = newState();
    G.state = st;
    G.slot = i;
    G.mode = "guest";
    G.user = null;
    G.running = true;
    G.tree = null;
    G.disaster = null; G.disasterWarn = null; G.disasterTimer = 420; G.recovery = 0; G.disasterShake = 0;
    const m = readSlotMeta(); m.active = i; writeSlotMeta(m);
    ensureDaily(G.state);
    recompute();
    window.Renderer.genTree(G);
    return offline;
  };

  E.startAccount = async function (user, slotIdx) {
    const i = slotIdx == null ? (readSlotMeta().active || 0) : slotIdx;
    const data = await window.API.load(i);
    let st = data.state ? sanitize(data.state) : newState();
    G.state = st;
    G.slot = i;
    G.mode = "account";
    G.user = user;
    G.running = true;
    G.tree = null;
    G.disaster = null; G.disasterWarn = null; G.disasterTimer = 420; G.recovery = 0; G.disasterShake = 0;
    const m = readSlotMeta(); m.active = i; writeSlotMeta(m);
    ensureDaily(G.state);
    recompute();
    window.Renderer.genTree(G);
    return data.offline;
  };

  E.switchSlot = async function (i) {
    if (i < 0 || i >= SLOT_COUNT) return { ok: false, msg: "Bad slot" };
    if (i === G.slot && G.state) return { ok: true, offline: null };
    await E.save();
    let offline = null;
    if (G.mode === "account") {
      const data = await window.API.load(i);
      G.state = data.state ? sanitize(data.state) : newState();
      offline = data.offline;
    } else {
      const raw = localStorage.getItem(guestKey(i));
      if (raw) {
        try { G.state = sanitize(JSON.parse(raw)); offline = applyOfflineLocal(G.state); }
        catch (e) { G.state = newState(); }
      } else {
        G.state = newState();
      }
    }
    G.slot = i;
    G.running = true;
    G.tree = null;
    G.disaster = null; G.disasterWarn = null; G.disasterTimer = 420; G.recovery = 0; G.disasterShake = 0;
    const m = readSlotMeta(); m.active = i; writeSlotMeta(m);
    ensureDaily(G.state);
    recompute();
    window.Renderer.genTree(G);
    return { ok: true, offline };
  };

  E.createNewTree = async function () {
    await E.save();
    const used = [];
    if (G.mode === "account") {
      try {
        const list = await window.API.slots();
        for (const s of list) used.push(s.slot);
      } catch (e) { /* fall through */ }
    } else {
      for (let i = 0; i < SLOT_COUNT; i++) if (localStorage.getItem(guestKey(i))) used.push(i);
    }
    let target = -1;
    for (let i = 0; i < SLOT_COUNT; i++) if (!used.includes(i)) { target = i; break; }
    if (target < 0) return { ok: false, msg: "All " + SLOT_COUNT + " slots are full. Delete a tree first." };
    G.state = newState();
    G.slot = target;
    G.running = true;
    G.tree = null;
    G.disaster = null; G.disasterWarn = null; G.disasterTimer = 420; G.recovery = 0; G.disasterShake = 0;
    const m = readSlotMeta(); m.active = target; writeSlotMeta(m);
    ensureDaily(G.state);
    recompute();
    window.Renderer.genTree(G);
    await E.save();
    return { ok: true, slot: target };
  };

  E.deleteSlot = async function (i) {
    if (i === G.slot) return { ok: false, msg: "You can't delete the tree you're playing." };
    if (G.mode === "account") {
      try { await window.API.deleteSlot(i); } catch (e) { return { ok: false, msg: e.message }; }
    } else {
      localStorage.removeItem(guestKey(i));
    }
    return { ok: true };
  };

  E.hasGuestSave = function () {
    if (localStorage.getItem("growatree_guest")) return true; // legacy single-slot save
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (localStorage.getItem(guestKey(i))) return true;
    }
    return false;
  };

  E.slotMetaList = async function () {
    const out = [];
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (G.mode === "account") {
        try {
          const list = await window.API.slots();
          for (let i2 = 0; i2 < SLOT_COUNT; i2++) {
            const m = list.find((x) => x.slot === i2);
            out.push(m || { slot: i2, used: false });
          }
          return out;
        } catch (e) { /* fall through to guest-style */ }
      }
      out.push(guestSlotMeta(i) || { slot: i, used: false });
    }
    return out;
  };

  E.migrateToAccount = async function (user) {
    G.user = user;
    G.mode = "account";
    // migrate every used guest slot into the matching cloud slot
    for (let i = 0; i < SLOT_COUNT; i++) {
      const raw = localStorage.getItem(guestKey(i));
      if (!raw) continue;
      try {
        const st = sanitize(JSON.parse(raw));
        await window.API.save(st, i);
        localStorage.removeItem(guestKey(i));
      } catch (e) { /* keep the guest copy if the upload fails */ }
    }
    await E.save();
    const m = readSlotMeta(); m.active = G.slot || 0; writeSlotMeta(m);
  };

  E.signOut = async function () {
    G.running = false;
    await E.save();
    await window.API.logout();
    G.state = null;
    G.user = null;
  };

  E.applySettings = function () {
    const s = G.state.settings;
    window.AudioFX.setMusicVolume(s.music);
    window.AudioFX.setSfxVolume(s.sfx);
    const opt = C.CYCLE_OPTIONS.find((o) => o.id === s.cycle) || C.CYCLE_OPTIONS[1];
    G.cycleSeconds = opt.seconds;
    if (s.music > 0) window.AudioFX.startMusic();
    else window.AudioFX.stopMusic();
  };

  E.resetProgress = async function () {
    G.running = false;
    G.state = newState();
    G.running = true;
    G.tree = null;
    G.disaster = null; G.disasterWarn = null; G.disasterTimer = 420; G.recovery = 0; G.disasterShake = 0;
    ensureDaily(G.state);
    recompute();
    window.Renderer.genTree(G);
    await E.save();
  };

  return Object.assign(E, {
    newState, sanitize, recompute, serialize, update, round2,
    dayFactorFor,
    SLOT_COUNT, guestKey,
    get state() { return G.state; },
    get slot() { return G.slot; },
    get activeSlot() { return G.slot; },
  });
})();
