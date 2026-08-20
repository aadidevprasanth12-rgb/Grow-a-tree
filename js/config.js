/* =========================================================
   Grow a Tree — game data & balance
   ========================================================= */
window.CONFIG = (function () {
  "use strict";

  /* ---------- growth stages ---------- */
  const STAGES = [
    { id: "seedling", name: "Seedling", min: 0, trunk: 0.16, leaves: 6 },
    { id: "small", name: "Small Tree", min: 5, trunk: 0.55, leaves: 14 },
    { id: "young", name: "Young Tree", min: 25, trunk: 1.2, leaves: 26 },
    { id: "mature", name: "Mature Tree", min: 100, trunk: 2.4, leaves: 44 },
    { id: "giant", name: "Giant Tree", min: 500, trunk: 4.4, leaves: 70 },
    { id: "ancient", name: "Ancient Tree", min: 2000, trunk: 7.0, leaves: 100 },
    { id: "world", name: "World Tree", min: 6000, trunk: 10.5, leaves: 140 },
  ];

  /* ---------- tree species ---------- */
  const SPECIES = [
    {
      id: "oak", name: "Oak", emoji: "🌳", desc: "The sturdy classic. Balanced growth and income.",
      unlock: { height: 0, cost: 0 }, growth: 1.0, income: 1.0,
      trunk: { c1: "#6b4a2f", c2: "#4a3120" },
      leaf: { colors: ["#3f8f3a", "#57b04b", "#2f7a30"], shape: "blob", density: 1.0, size: 1.0 },
      branchAngle: 0.62, branchSpread: 0.8, twist: 0.12,
    },
    {
      id: "pine", name: "Pine", emoji: "🌲", desc: "Evergreen conifer. Grows faster, earns a bit less.",
      unlock: { height: 25, cost: 250 }, growth: 1.15, income: 0.95,
      trunk: { c1: "#5c3d24", c2: "#3c2717" },
      leaf: { colors: ["#1f6b2c", "#2d8340", "#164e20"], shape: "needle", density: 1.15, size: 1.05 },
      branchAngle: 0.55, branchSpread: 0.68, twist: 0.05,
    },
    {
      id: "cherry", name: "Cherry Blossom", emoji: "🌸", desc: "Beautiful pink blooms boost Tree Cash.",
      unlock: { height: 100, cost: 1400 }, growth: 0.9, income: 1.25,
      trunk: { c1: "#7a4a35", c2: "#4f2e20" },
      leaf: { colors: ["#f6b8d1", "#f58fbe", "#d9779f"], shape: "petal", density: 1.2, size: 0.9 },
      branchAngle: 0.72, branchSpread: 0.95, twist: 0.18,
    },
    {
      id: "willow", name: "Willow", emoji: "🌿", desc: "Weeping branches that sway and grow wide.",
      unlock: { height: 250, cost: 5200 }, growth: 1.05, income: 1.1,
      trunk: { c1: "#5d4a30", c2: "#3a2e1d" },
      leaf: { colors: ["#7fae4a", "#9cc76a", "#5f8f38"], shape: "drape", density: 1.25, size: 1.05 },
      branchAngle: 0.95, branchSpread: 1.0, twist: 0.16,
    },
    {
      id: "maple", name: "Autumn Maple", emoji: "🍁", desc: "Fiery autumn leaves and richer income.",
      unlock: { height: 500, cost: 20000 }, growth: 1.0, income: 1.15,
      trunk: { c1: "#6e4630", c2: "#4a2c1d" },
      leaf: { colors: ["#e06a2b", "#ef8f3a", "#c94f2a"], shape: "leaf", density: 1.1, size: 1.1 },
      branchAngle: 0.68, branchSpread: 0.9, twist: 0.2,
    },
    {
      id: "crystal", name: "Crystal Tree", emoji: "🔮", desc: "Radiant crystal leaves. Grows fast and pays well.",
      unlock: { height: 2000, cost: 125000 }, growth: 1.25, income: 1.4,
      trunk: { c1: "#3a4a5e", c2: "#242e3c" },
      leaf: { colors: ["#8fd8ff", "#b3e6ff", "#5fb8e8"], shape: "crystal", density: 1.15, size: 1.0 },
      branchAngle: 0.6, branchSpread: 0.8, twist: 0.1,
    },
    {
      id: "world", name: "World Tree", emoji: "🌌", desc: "A cosmic giant. The ultimate form of growth.",
      unlock: { height: 6000, cost: 700000 }, growth: 1.4, income: 1.6,
      trunk: { c1: "#5a4632", c2: "#352a20" },
      leaf: { colors: ["#7ee08a", "#3ec96b", "#a8f0b0"], shape: "mega", density: 1.3, size: 1.25 },
      branchAngle: 0.62, branchSpread: 0.8, twist: 0.08,
    },
  ];

  /* ---------- income: [height, $/min] breakpoints (deliberately slow) ---------- */
  const INCOME_POINTS = [
    [100, 0.25], [250, 0.5], [500, 1], [1000, 2.5], [2500, 5], [5000, 12.5], [10000, 25],
  ];

  function incomeForHeight(h) {
    if (h < INCOME_POINTS[0][0]) return 0;
    for (let i = 0; i < INCOME_POINTS.length - 1; i++) {
      const [h0, v0] = INCOME_POINTS[i];
      const [h1, v1] = INCOME_POINTS[i + 1];
      if (h <= h1) {
        const t = (h - h0) / (h1 - h0);
        return v0 + t * (v1 - v0);
      }
    }
    const [hl, vl] = INCOME_POINTS[INCOME_POINTS.length - 1];
    const [hpl, vpl] = INCOME_POINTS[INCOME_POINTS.length - 2];
    const slope = (vl - vpl) / (hl - hpl);
    return vl + (h - hl) * slope;
  }

  /* ---------- growth ---------- */
  function baseGrowthRate(h) {
    return 0.12 * Math.pow(Math.max(h, 0.3), 0.35);
  }

  function stageForHeight(h) {
    let s = STAGES[0];
    for (const st of STAGES) if (h >= st.min) s = st;
    return s;
  }

  function xpForLevel(level) {
    return Math.round(120 * Math.pow(level, 1.7));
  }

  function levelForXP(xp) {
    let lvl = 1;
    while (xpForLevel(lvl) <= xp) lvl++;
    return lvl;
  }

  /* ---------- upgrades ---------- */
  const UPGRADES = [
    { id: "soil", name: "Better Soil", ico: "🪴", baseCost: 150, mult: 1.5, max: 30,
      desc: "+8% growth per level", effect: "growth", step: 0.08 },
    { id: "can", name: "Golden Watering Can", ico: "🚿", baseCost: 550, mult: 1.5, max: 20,
      desc: "+10% watering power per level", effect: "water", step: 0.10 },
    { id: "waterer", name: "Automatic Waterer", ico: "💧", baseCost: 450, mult: 1.6, max: 20,
      desc: "Auto-waters your tree; higher levels water more often", effect: "auto" },
    { id: "lamp", name: "Sun Lamp", ico: "☀️", baseCost: 700, mult: 1.55, max: 20,
      desc: "+12% growth per level, even at night", effect: "growth", step: 0.12 },
    { id: "rain", name: "Rain Machine", ico: "🌧️", baseCost: 2500, mult: 1.7, max: 10,
      desc: "Summons rain; rain boosts growth", effect: "rain" },
    { id: "cloud", name: "Cloud Generator", ico: "☁️", baseCost: 650, mult: 1.45, max: 15,
      desc: "+2 decorative clouds around your tree per level", effect: "cloud" },
    { id: "ward", name: "Weather Ward", ico: "🛡️", baseCost: 1300, mult: 1.6, max: 5,
      desc: "Blocks 20% of disaster damage per level", effect: "ward", step: 0.2 },
  ];

  function upgradeCost(u, level) {
    return Math.round(u.baseCost * Math.pow(u.mult, level));
  }

  /* ---------- consumables ---------- */
  const CONSUMABLES = [
    { id: "fertilizer", name: "Fertilizer", ico: "🧪", baseCost: 75, costMult: 1.35,
      desc: "2.5× growth for 60 seconds", kind: "buff", key: "fertilizer", duration: 60, mult: 2.5 },
    { id: "super", name: "Super Fertilizer", ico: "⚗️", baseCost: 350, costMult: 1.4,
      desc: "6× growth for 30 seconds", kind: "buff", key: "super", duration: 30, mult: 6 },
    { id: "potion", name: "Growth Potion", ico: "🧉", baseCost: 1100, costMult: 1.45,
      desc: "12× growth for 15 seconds + instant boost", kind: "buff", key: "potion", duration: 15, mult: 12 },
    { id: "feed", name: "Animal Feed", ico: "🌾", baseCost: 200, costMult: 1.3,
      desc: "Attracts animals to your tree for 2 minutes", kind: "feed", key: "feed", duration: 120 },
  ];

  function consumableCost(c, owned) {
    return Math.round(c.baseCost * Math.pow(c.costMult, owned));
  }

  /* ---------- decorations ---------- */
  const DECORATIONS = [
    { id: "ornament", name: "Ornament", ico: "🎄", cost: 50, kind: "ball", color: "#ff5d5d" },
    { id: "bauble", name: "Crystal Bauble", ico: "🔮", cost: 70, kind: "ball", color: "#9ad0ff" },
    { id: "goldball", name: "Golden Ornament", ico: "🟡", cost: 2500, kind: "ball", color: "#ffd166" },
    { id: "ribbon", name: "Ribbon", ico: "🎀", cost: 100, kind: "ribbon", color: "#ff8fb0" },
    { id: "lights", name: "Fairy Lights", ico: "✨", cost: 200, kind: "lights", color: "#ffe28a" },
    { id: "lantern", name: "Lantern", ico: "🏮", cost: 350, kind: "lantern", color: "#ffb35c" },
    { id: "birdhouse", name: "Birdhouse", ico: "🏠", cost: 600, kind: "house", color: "#c98a5b" },
    { id: "swing", name: "Tree Swing", ico: "🪢", cost: 850, kind: "swing", color: "#d9b98a" },
    { id: "star", name: "Star Topper", ico: "⭐", cost: 1300, kind: "star", color: "#ffd166" },
    { id: "cloudpuff", name: "Cloud Puff", ico: "☁️", cost: 260, kind: "cloud", color: "#ffffff" },
    { id: "treehouse", name: "Treehouse", ico: "🛖", cost: 4200, kind: "house", color: "#a9744f" },
  ];

  /* ---------- planets ------------------------------------------------
     Travel is gated behind Earth completion (EARTH_COMPLETE meters).
     Each world reshapes the sky AND grows a weird alien version of your
     tree (alien leaf colors, shapes, fruits and glowing decorations).
     ------------------------------------------------------------------ */
  const EARTH_COMPLETE = 100000; // meters — the Kármán line. Finish Earth here.
  const PLANETS = [
    { id: "elysium", name: "Elysium", ico: "🏝️", unlock: 100000, bonus: 0.05, reward: 50000,
      desc: "Floating islands above the clouds, where the wind hums. Trees bloom with teal crystal leaves.",
      top: "#0b3d4d", bottom: "#35c9b0", star: "#cfeaff", stars: 0.55, glow: "rgba(53,201,176,0.28)", motes: "#8ff0d8",
      tree: { leaf: ["#2fd6b8", "#6cf0d0", "#1aa88f"], shape: "crystal", glow: "#7dffe4", trunk: ["#2b6a63", "#13443e"], fruit: "#8ff0d8" },
      ground: { dirt: ["#1f4a45", "#122e2a"], grass: ["#1f6a55", "#37a884"], water: ["#35c9b0", "#0e4a44"] },
      fauna: [
        { id: "elysian_jelly", name: "Sky Jelly", ico: "🪼", kind: "alien", sizeM: 0.55, color: "#7dffe4" },
        { id: "elysian_wisp", name: "Elysian Wisp", ico: "✨", kind: "alien", sizeM: 0.25, color: "#c9fff0" },
      ] },
    { id: "cloudking", name: "Cloud Kingdom", ico: "🏰", unlock: 130000, bonus: 0.08, reward: 90000,
      desc: "Palaces woven from golden sunset clouds. Trees bear fluffy golden blossoms.",
      top: "#1b3a8f", bottom: "#ffd9a0", star: "#ffe9c8", stars: 0.6, glow: "rgba(255,217,160,0.24)", motes: "#ffe9c8",
      tree: { leaf: ["#ffd166", "#ffe9a0", "#f5b942"], shape: "mega", glow: "#ffd98a", trunk: ["#8a6a2f", "#5a441d"], fruit: "#ffe9a0" },
      ground: { dirt: ["#5a4a1f", "#352a10"], grass: ["#b58a2e", "#e0b050"], water: ["#ffd98a", "#8a5a1a"] },
      fauna: [
        { id: "zephyr", name: "Zephyr Swirl", ico: "🌀", kind: "alien", sizeM: 0.35, color: "#ffe9a0" },
        { id: "gold_cherub", name: "Golden Cherub", ico: "☁️", kind: "alien", sizeM: 0.5, color: "#ffd166" },
      ] },
    { id: "moon", name: "Silver Moon", ico: "🌕", unlock: 160000, bonus: 0.10, reward: 140000,
      desc: "A silent world of drifting silver dust. Trees shimmer like frost.",
      top: "#101018", bottom: "#cfd2e6", star: "#ffffff", stars: 0.9, glow: "rgba(207,210,230,0.24)", motes: "#e8eaf6",
      tree: { leaf: ["#d8dcf0", "#f0f2ff", "#aab2d8"], shape: "crystal", glow: "#e8ecff", trunk: ["#8a8fa8", "#4e5266"], fruit: "#f0f2ff" },
      ground: { dirt: ["#5a5e70", "#34363f"], grass: ["#aab2c8", "#d8dcf0"], water: ["#cfd2e6", "#5a5e8a"] },
      fauna: [
        { id: "moon_moth", name: "Moon Moth", ico: "🌙", kind: "alien", sizeM: 0.4, color: "#e8ecff" },
        { id: "silver_drifter", name: "Silver Drifter", ico: "🛸", kind: "alien", sizeM: 0.3, color: "#cfd2e6" },
      ] },
    { id: "mars", name: "Red Mars", ico: "🔴", unlock: 200000, bonus: 0.12, reward: 200000,
      desc: "Rust-red deserts under a thin amber sky. Trees grow spiky crimson spires.",
      top: "#3d0f0a", bottom: "#ff9a5c", star: "#ffd9c0", stars: 0.75, glow: "rgba(255,120,80,0.24)", motes: "#ffb98a",
      tree: { leaf: ["#e0502c", "#ff7a3c", "#b8321f"], shape: "needle", glow: "#ff9a5c", trunk: ["#8a3a22", "#52200f"], fruit: "#ffb98a" },
      ground: { dirt: ["#5a2a14", "#33180a"], grass: ["#b84a22", "#e07a3c"], water: ["#ff9a5c", "#7a2a10"] },
      fauna: [
        { id: "cactus_crab", name: "Cactus Crab", ico: "🦀", kind: "alien", sizeM: 0.6, color: "#ff9a5c" },
        { id: "dust_devil", name: "Dust Devil", ico: "🌪️", kind: "alien", sizeM: 0.5, color: "#ffb98a" },
      ] },
    { id: "saturn", name: "Ringed Saturn", ico: "🪐", unlock: 250000, bonus: 0.15, reward: 280000,
      desc: "A gentle giant crowned with rings of ice. Trees drip molten amber.", ringed: true,
      top: "#241a05", bottom: "#f5d08a", star: "#fff3d6", stars: 0.85, glow: "rgba(245,208,138,0.26)", motes: "#f5d08a",
      tree: { leaf: ["#e8a33c", "#f5c85e", "#c97f26"], shape: "leaf", glow: "#ffd98a", trunk: ["#8a5a28", "#523416"], fruit: "#f5d08a" },
      ground: { dirt: ["#4a3a1a", "#2a2210"], grass: ["#c99a3c", "#e8c060"], water: ["#f5d08a", "#8a5a1a"] },
      fauna: [
        { id: "ring_slug", name: "Ring Slug", ico: "🐌", kind: "alien", sizeM: 0.7, color: "#f5d08a" },
        { id: "amber_hopper", name: "Amber Hopper", ico: "🦗", kind: "alien", sizeM: 0.4, color: "#ffd98a" },
      ] },
    { id: "nebula", name: "Violet Nebula", ico: "🌌", unlock: 310000, bonus: 0.20, reward: 400000,
      desc: "Breathtaking clouds of newborn stars. Trees glow with nebula light.",
      top: "#150a2e", bottom: "#b07cf0", star: "#e6d9ff", stars: 1.1, glow: "rgba(176,124,240,0.3)", motes: "#d0b4ff",
      tree: { leaf: ["#a05ce8", "#c98aff", "#7a3cc9"], shape: "mega", glow: "#cf9aff", trunk: ["#5a3a80", "#33204d"], fruit: "#d0b4ff" },
      ground: { dirt: ["#3a2050", "#1f1130"], grass: ["#7a4ab0", "#a06cd8"], water: ["#b07cf0", "#4a2a6a"] },
      fauna: [
        { id: "sporeling", name: "Sporeling", ico: "🍄", kind: "alien", sizeM: 0.5, color: "#cf9aff" },
        { id: "star_eel", name: "Star Eel", ico: "🐍", kind: "alien", sizeM: 0.85, color: "#d0b4ff" },
      ] },
    { id: "andromeda", name: "Andromeda", ico: "🌠", unlock: 400000, bonus: 0.25, reward: 600000,
      desc: "The edge of the known universe. Trees crystallize into starlight.",
      top: "#02030d", bottom: "#3a6bd8", star: "#dfe8ff", stars: 1.3, glow: "rgba(90,130,255,0.28)", motes: "#9db8ff",
      tree: { leaf: ["#4f7dff", "#8fb0ff", "#2a4fc0"], shape: "crystal", glow: "#9db8ff", trunk: ["#3a4a80", "#202a4d"], fruit: "#dfe8ff" },
      ground: { dirt: ["#1a2450", "#0e1430"], grass: ["#3a5ad0", "#6a8aef"], water: ["#3a6bd8", "#101a3a"] },
      fauna: [
        { id: "star_wisp", name: "Star Wisp", ico: "✨", kind: "alien", sizeM: 0.3, color: "#9db8ff" },
        { id: "void_serpent", name: "Void Serpent", ico: "🐉", kind: "alien", sizeM: 1.2, color: "#dfe8ff" },
      ] },
  ];

  /* ---------- achievements ---------- */
  const ACHIEVEMENTS = [
    { id: "sprout", name: "First Sprout", emoji: "🌱", desc: "Grow your tree past 1 meter", reward: { cash: 5, xp: 25 }, check: (s) => s.height >= 1 },
    { id: "tall", name: "Getting Tall", emoji: "🌿", desc: "Reach 100 meters", reward: { cash: 50, xp: 150 }, check: (s) => s.height >= 100 },
    { id: "clouds", name: "Into the Clouds", emoji: "☁️", desc: "Reach 1,000 meters", reward: { cash: 500, xp: 800 }, check: (s) => s.height >= 1000 },
    { id: "skyhigh", name: "Sky High", emoji: "🛩️", desc: "Reach 5,000 meters", reward: { cash: 5000, xp: 4000 }, check: (s) => s.height >= 5000 },
    { id: "worldtree", name: "World Tree", emoji: "🌌", desc: "Reach 10,000 meters", reward: { cash: 25000, xp: 20000 }, check: (s) => s.height >= 10000 },
    { id: "firstdollar", name: "First Dollar", emoji: "💵", desc: "Earn your first Tree Cash", reward: { cash: 1, xp: 10 }, check: (s) => s.totalEarned >= 1 },
    { id: "rich", name: "Tree Tycoon", emoji: "💎", desc: "Earn 1,000 Tree Cash", reward: { cash: 250, xp: 500 }, check: (s) => s.totalEarned >= 1000 },
    { id: "loaded", name: "Branching Out", emoji: "🏦", desc: "Earn 25,000 Tree Cash", reward: { cash: 2500, xp: 3000 }, check: (s) => s.totalEarned >= 25000 },
    { id: "millionaire", name: "Tree Millionaire", emoji: "👑", desc: "Earn 1,000,000 Tree Cash", reward: { cash: 100000, xp: 60000 }, check: (s) => s.totalEarned >= 1000000 },
    { id: "firstwater", name: "Thirst Quencher", emoji: "💧", desc: "Water your tree for the first time", reward: { cash: 2, xp: 15 }, check: (s) => s.totalWatered >= 1 },
    { id: "waterwizard", name: "Water Wizard", emoji: "🚿", desc: "Water your tree 100 times", reward: { cash: 200, xp: 800 }, check: (s) => s.totalWatered >= 100 },
    { id: "soil", name: "Green Thumb", emoji: "🪴", desc: "Buy Better Soil", reward: { cash: 20, xp: 60 }, check: (s) => s.upgrades.soil >= 1 },
    { id: "automator", name: "Automator", emoji: "🤖", desc: "Buy an Automatic Waterer", reward: { cash: 60, xp: 150 }, check: (s) => s.upgrades.waterer >= 1 },
    { id: "storm", name: "Storm Chaser", emoji: "⛈️", desc: "Witness a thunderstorm", reward: { cash: 100, xp: 300 }, check: (s) => (s.flags || {}).storm },
    { id: "collector", name: "Collector", emoji: "🌲", desc: "Unlock 3 tree species", reward: { cash: 500, xp: 1000 }, check: (s) => (s.unlockedSpecies || []).length >= 3 },
    { id: "bestiary", name: "Bestiary", emoji: "🦉", desc: "Discover 5 kinds of animals", reward: { cash: 400, xp: 800 }, check: (s) => Object.keys(s.animalsDiscovered || {}).length >= 5 },
    { id: "decorator", name: "Interior Designer", emoji: "🎀", desc: "Place 5 decorations", reward: { cash: 150, xp: 400 }, check: (s) => (s.decorationsPlaced || []).length >= 5 },
    { id: "nightowl", name: "Night Owl", emoji: "🦉", desc: "Play while the moon is out", reward: { cash: 100, xp: 250 }, check: (s) => (s.flags || {}).night },
    { id: "level5", name: "Budding", emoji: "🌻", desc: "Reach tree level 5", reward: { cash: 80, xp: 300 }, check: (s) => s.level >= 5 },
    { id: "level10", name: "Deep Roots", emoji: "🌳", desc: "Reach tree level 10", reward: { cash: 400, xp: 1200 }, check: (s) => s.level >= 10 },
    { id: "level25", name: "Ancient", emoji: "🏛️", desc: "Reach tree level 25", reward: { cash: 3000, xp: 6000 }, check: (s) => s.level >= 25 },
    { id: "golden", name: "Golden Touch", emoji: "🍂", desc: "Collect a golden leaf", reward: { cash: 300, xp: 600 }, check: (s) => (s.flags || {}).goldenLeaf },
    { id: "survivor", name: "Storm Survivor", emoji: "🛡️", desc: "Survive 5 disasters", reward: { cash: 800, xp: 1500 }, check: (s) => (s.flags || {}).disastersSurvived >= 5 },
    { id: "edge", name: "Edge of Space", emoji: "🛰️", desc: "Finish Earth — grow past 100,000 meters", reward: { cash: 10000, xp: 25000 }, check: (s) => (s.flags || {}).earthComplete },
    { id: "firstplanet", name: "Beyond the Sky", emoji: "🚀", desc: "Unlock your first planet", reward: { cash: 1500, xp: 2000 }, check: (s) => (s.planets && s.planets.unlocked.length >= 1) },
    { id: "traveler", name: "Star Traveler", emoji: "🧭", desc: "Unlock 5 planets", reward: { cash: 25000, xp: 30000 }, check: (s) => (s.planets && s.planets.unlocked.length >= 5) },
    { id: "galaxy", name: "Galaxy's End", emoji: "🌌", desc: "Unlock Andromeda", reward: { cash: 100000, xp: 100000 }, check: (s) => (s.planets && s.planets.unlocked.indexOf("andromeda") !== -1) },
  ];

  /* ---------- animals ---------- */
  const ANIMALS = [
    { id: "rabbit", name: "Rabbit", emoji: "🐇", kind: "ground", min: 0, max: 60, time: "day", weight: 1, unlock: { height: 0 }, desc: "Hops around the meadow at ground level.", sizeM: 0.4 },
    { id: "squirrel", name: "Squirrel", emoji: "🐿️", kind: "climber", min: 5, max: 300, time: "day", weight: 1, unlock: { height: 5 }, desc: "Scampers up and down the trunk.", sizeM: 0.24 },
    { id: "butterfly", name: "Butterfly", emoji: "🦋", kind: "flutter", min: 0, max: 400, time: "day", weight: 1.4, unlock: { height: 10 }, desc: "Flutters among the flowers.", sizeM: 0.14 },
    { id: "bee", name: "Bee", emoji: "🐝", kind: "flutter", min: 0, max: 300, time: "day", weight: 1.1, unlock: { height: 25 }, desc: "Bumbles from bloom to bloom.", sizeM: 0.1 },
    { id: "bird", name: "Songbird", emoji: "🐦", kind: "bird", min: 10, max: 4000, time: "day", weight: 1.5, unlock: { height: 25 }, desc: "Flies between the branches.", sizeM: 0.32 },
    { id: "woodpecker", name: "Woodpecker", emoji: "🐦", kind: "pecker", min: 25, max: 1000, time: "day", weight: 0.8, unlock: { height: 100 }, desc: "Taps at the trunk for insects.", sizeM: 0.26 },
    { id: "fox", name: "Fox", emoji: "🦊", kind: "ground", min: 0, max: 20, time: "dusk", weight: 0.7, unlock: { height: 250 }, desc: "A clever visitor at dawn and dusk.", sizeM: 0.8 },
    { id: "deer", name: "Deer", emoji: "🦌", kind: "ground", min: 0, max: 20, time: "dusk", weight: 0.6, unlock: { height: 500 }, desc: "Grazes peacefully in the meadow.", sizeM: 1.5 },
    { id: "owl", name: "Owl", emoji: "🦉", kind: "owl", min: 50, max: 6000, time: "night", weight: 1.0, unlock: { height: 100 }, desc: "Perches silently and blinks in the dark.", sizeM: 0.38 },
    { id: "firefly", name: "Firefly", emoji: "✨", kind: "glower", min: 0, max: 2000, time: "night", weight: 1.6, unlock: { height: 25 }, desc: "Glowing lights that dance at night.", sizeM: 0.06 },
    { id: "eagle", name: "Eagle", emoji: "🦅", kind: "bird", min: 1000, max: 12000, time: "day", weight: 0.5, unlock: { height: 1000 }, desc: "Soars high above the clouds.", sizeM: 1.3 },
    { id: "phoenix", name: "Phoenix", emoji: "🔥", kind: "phoenix", min: 4000, max: 20000, time: "any", weight: 0.25, unlock: { height: 4000 }, desc: "A legendary bird of living flame.", sizeM: 1.6 },
    { id: "fish", name: "Goldfish", emoji: "🐟", kind: "fish", min: 0, max: 0, time: "any", weight: 1.2, unlock: { height: 0 }, desc: "Swims lazily in the meadow pond.", sizeM: 0.3 },
    { id: "koi", name: "Koi", emoji: "🎏", kind: "fish", min: 0, max: 0, time: "any", weight: 0.7, unlock: { height: 50 }, desc: "A graceful koi drifting through the water.", sizeM: 0.45 },
  ];

  /* ---------- events ---------- */
  const EVENTS = [
    { id: "rain", name: "Rain", emoji: "🌧️", dur: 30, weight: 30, growth: 1.5, min: 0, time: "any" },
    { id: "wind", name: "Gentle Wind", emoji: "🍃", dur: 24, weight: 20, growth: 1.15, min: 10, time: "any" },
    { id: "leaves", name: "Falling Leaves", emoji: "🍂", dur: 18, weight: 22, growth: 1.2, min: 10, time: "any" },
    { id: "butterflies", name: "Butterfly Swarm", emoji: "🦋", dur: 18, weight: 13, growth: 1.1, min: 10, time: "day" },
    { id: "migration", name: "Bird Migration", emoji: "🕊️", dur: 16, weight: 12, growth: 1.1, min: 25, time: "day" },
    { id: "storm", name: "Thunderstorm", emoji: "⛈️", dur: 24, weight: 11, growth: 1.9, min: 50, time: "any" },
    { id: "shooting", name: "Shooting Stars", emoji: "🌠", dur: 14, weight: 10, growth: 1.0, min: 25, time: "night" },
    { id: "fireflies", name: "Firefly Dance", emoji: "✨", dur: 20, weight: 13, growth: 1.0, min: 10, time: "night" },
    { id: "rainbow", name: "Rainbow", emoji: "🌈", dur: 22, weight: 7, growth: 1.0, income: 1.5, min: 100, time: "day" },
    { id: "golden", name: "Golden Leaf", emoji: "🍁", dur: 12, weight: 6, growth: 1.0, min: 100, time: "any" },
    { id: "rare", name: "Rare Visitor", emoji: "🦌", dur: 20, weight: 5, growth: 1.0, min: 500, time: "any" },
  ];

  /* ---------- daily quests ---------- */
  const QUESTS = [
    // water
    { id: "water10", metric: "watered", goal: 10, name: "Little Sprinkler", ico: "💧", desc: "Water your tree 10 times", reward: { cash: 15, xp: 40 } },
    { id: "water25", metric: "watered", goal: 25, name: "Watering Fanatic", ico: "💧", desc: "Water your tree 25 times", reward: { cash: 40, xp: 90 } },
    { id: "water50", metric: "watered", goal: 50, name: "Rainmaker", ico: "🌧️", desc: "Water your tree 50 times", reward: { cash: 110, xp: 220 } },
    { id: "water100", metric: "watered", goal: 100, name: "Hydro Hero", ico: "🚿", desc: "Water your tree 100 times", reward: { cash: 300, xp: 550 } },
    // grow
    { id: "grow30", metric: "height", goal: 30, name: "Reaching for the Sky", ico: "🌱", desc: "Grow 30m today", reward: { cash: 20, xp: 50 } },
    { id: "grow150", metric: "height", goal: 150, name: "Skyward", ico: "🌿", desc: "Grow 150m today", reward: { cash: 60, xp: 140 } },
    { id: "grow500", metric: "height", goal: 500, name: "Cloud Scraper", ico: "🌳", desc: "Grow 500m today", reward: { cash: 180, xp: 380 } },
    { id: "grow1500", metric: "height", goal: 1500, name: "Into the Clouds", ico: "☁️", desc: "Grow 1,500m today", reward: { cash: 600, xp: 1200 } },
    { id: "grow5000", metric: "height", goal: 5000, name: "Atmosphere Breaker", ico: "🚀", desc: "Grow 5,000m today", reward: { cash: 2500, xp: 4500 } },
    // earn
    { id: "earn5", metric: "earned", goal: 5, name: "First Earnings", ico: "💰", desc: "Earn $5 of Tree Cash today", reward: { cash: 10, xp: 30 } },
    { id: "earn50", metric: "earned", goal: 50, name: "Money Tree", ico: "🪙", desc: "Earn $50 of Tree Cash today", reward: { cash: 40, xp: 100 } },
    { id: "earn250", metric: "earned", goal: 250, name: "Cash Crop", ico: "💵", desc: "Earn $250 of Tree Cash today", reward: { cash: 150, xp: 320 } },
    { id: "earn1000", metric: "earned", goal: 1000, name: "Branch Bank", ico: "🏦", desc: "Earn $1,000 of Tree Cash today", reward: { cash: 700, xp: 1400 } },
    { id: "earn5000", metric: "earned", goal: 5000, name: "Fortune Forest", ico: "👑", desc: "Earn $5,000 of Tree Cash today", reward: { cash: 3200, xp: 6000 } },
    // misc
    { id: "events3", metric: "events", goal: 3, name: "Weather Watcher", ico: "🌦️", desc: "Witness 3 world events", reward: { cash: 50, xp: 120 } },
    { id: "animals2", metric: "animals", goal: 2, name: "Wildlife Photographer", ico: "🐾", desc: "Discover 2 new animals", reward: { cash: 60, xp: 140 } },
    { id: "buys3", metric: "buys", goal: 3, name: "Shopaholic", ico: "🛒", desc: "Buy 3 items from the shop", reward: { cash: 45, xp: 100 } },
    { id: "level2", metric: "level", goal: 2, name: "Rising Star", ico: "🌻", desc: "Gain 2 tree levels today", reward: { cash: 70, xp: 150 } },
  ];

  /* ---------- disasters (negative events ~every 10 min) ---------- */
  const DISASTERS = [
    { id: "blizzard", name: "Blizzard", emoji: "🌨️", weight: 18, min: 0, dur: 60, growth: 0.25, damage: 0,
      desc: "Freezing snow slows growth to a crawl." },
    { id: "frost", name: "Deep Frost", emoji: "🧊", weight: 14, min: 0, dur: 60, growth: 0.35, damage: 0.01,
      desc: "Bitter cold bites at the leaves." },
    { id: "drought", name: "Drought", emoji: "🏜️", weight: 16, min: 10, dur: 60, growth: 0.4, damage: 0,
      desc: "The soil dries up and growth slows." },
    { id: "gale", name: "Gale Winds", emoji: "💨", weight: 15, min: 25, dur: 60, growth: 0.45, damage: 0.012,
      desc: "Fierce winds tear at the branches." },
    { id: "lightning", name: "Lightning Storm", emoji: "⛈️", weight: 13, min: 50, dur: 60, growth: 0.5, damage: 0.025,
      desc: "Lightning strikes your tree!", warn: "Storm clouds gather…" },
    { id: "pests", name: "Pest Swarm", emoji: "🐛", weight: 12, min: 100, dur: 60, growth: 0.55, damage: 0.02,
      desc: "Hungry bugs feast on your leaves." },
    { id: "thieves", name: "Timber Thieves", emoji: "🪓", weight: 12, min: 250, dur: 60, growth: 0.7, damage: 0.03,
      desc: "Someone chopped your tree!", warn: "Footsteps in the woods…" },
  ];

  function disasterDamage(d, height, wardLvl) {
    if (!d.damage) return 0;
    const raw = height * d.damage;
    return Math.min(60, Math.max(0.2, raw * Math.max(0.05, 1 - 0.2 * (wardLvl || 0))));
  }

  /* ---------- day/night ---------- */
  const CYCLE_OPTIONS = [
    { id: "fast", name: "Fast (4 min)", seconds: 240 },
    { id: "normal", name: "Normal (8 min)", seconds: 480 },
    { id: "real", name: "Real time (24h)", seconds: 86400 },
  ];

  return {
    STAGES, SPECIES, INCOME_POINTS, UPGRADES, CONSUMABLES, DECORATIONS, PLANETS,
    ACHIEVEMENTS, ANIMALS, EVENTS, QUESTS, CYCLE_OPTIONS, DISASTERS,
    incomeForHeight, baseGrowthRate, stageForHeight, xpForLevel, levelForXP,
    upgradeCost, consumableCost, disasterDamage,
    EARTH_COMPLETE: 100000,
    IDLE_INCOME_PER_MIN: 0.20, // flat rate earned while away (offline)
    MAX_GROWTH_MULT: 60,
    OFFLINE_CAP_SECONDS: 8 * 3600,
  };
})();
