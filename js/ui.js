/* =========================================================
   Grow a Tree — UI layer
   ========================================================= */
window.UI = (function () {
  "use strict";
  const C = window.CONFIG;
  const $ = (id) => document.getElementById(id);
  const UI = {};

  let els = {};
  let activePanel = null;
  let shopTab = "consumables";
  let refreshTimer = 0;
  let hasScrolled = false;
  let last = {};

  function formatCash(v) {
    return "$" + (v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function formatHeight(h) {
    if (h >= 1000) return h.toLocaleString("en-US", { maximumFractionDigits: 0 }) + "m";
    if (h >= 100) return Math.round(h) + "m";
    return h.toFixed(1) + "m";
  }
  function fmt(v) { return (v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }); }

  /* ================= init ================= */
  UI.init = function () {
    els = {
      hud: $("hud"), nav: $("bottomNav"), auth: $("authScreen"),
      panels: $("panels"), backdrop: $("panelBackdrop"),
      levelValue: $("levelValue"), heightValue: $("heightValue"), stageName: $("stageName"),
      cashValue: $("cashValue"), incomeValue: $("incomeValue"),
      xpFill: $("xpFill"), xpText: $("xpText"),
      altitudeFill: $("altitudeFill"), altHigh: $("altHigh"),
      buffs: $("buffs"), scrollHint: $("scrollHint"), topBtn: $("topBtn"),
      disasterBanner: $("disasterBanner"), disasterIcon: $("disasterIcon"), disasterTitle: $("disasterTitle"), disasterTimer: $("disasterTimer"),
      toasts: $("toasts"), floaters: $("floaters"),
      welcomeModal: $("welcomeModal"), welcomeMsg: $("welcomeMsg"), welcomeStats: $("welcomeStats"),
      speciesPicker: $("speciesPicker"), speciesGrid: $("speciesGrid"),
      authError: $("authError"),
      shopBody: $("shopBody"), upgradesBody: $("upgradesBody"), inventoryBody: $("inventoryBody"),
      treeBody: $("treeBody"), animalsBody: $("animalsBody"), questsBody: $("questsBody"), settingsBody: $("settingsBody"), savesBody: $("savesBody"), planetsBody: $("planetsBody"),
      shopTabs: document.querySelector('[data-tabs="shop"]'),
    };

    // bottom nav
    els.nav.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        window.AudioFX.unlock();
        const p = btn.dataset.panel;
        if (p === "water") {
          window.Engine.water();
          pulseNav(btn);
          return;
        }
        togglePanel(p);
      });
    });

    // backdrop & close
    els.backdrop.addEventListener("click", closePanel);
    document.querySelectorAll(".close-panel").forEach((b) => b.addEventListener("click", closePanel));

    // press ripple on game-style controls (CSS animates the span)
    document.addEventListener("pointerdown", (e) => {
      const t = e.target.closest(".btn, .nav-btn, .item-card, .sp-card, .tab, .close-panel, .slot-card, .planet-card, .quest-card, .deal-banner");
      if (!t) return;
      const r = t.getBoundingClientRect();
      const d = Math.max(r.width, r.height);
      const span = document.createElement("span");
      span.className = "ripple";
      span.style.width = span.style.height = d + "px";
      span.style.left = e.clientX - r.left - d / 2 + "px";
      span.style.top = e.clientY - r.top - d / 2 + "px";
      t.appendChild(span);
      setTimeout(() => span.remove(), 600);
    });

    // top button
    els.topBtn.addEventListener("click", () => { window.AudioFX.play("click"); window.Engine.scrollToTop(); });
    $("welcomeClose").addEventListener("click", () => { els.welcomeModal.classList.add("hidden"); window.AudioFX.play("click"); });

    // mobile keyboard: keep the focused field above the on-screen keyboard.
    // The visual viewport shrinks when the keyboard opens; fixed full-screen
    // overlays otherwise bury the focused input behind it. A `keyboard-open`
    // class re-flows the auth/modal/picker screens to the top so their cards
    // can scroll internally above the keyboard.
    if (window.visualViewport) {
      const vv = window.visualViewport;
      const update = () => {
        document.documentElement.classList.toggle("keyboard-open", vv.height < window.innerHeight * 0.75);
      };
      vv.addEventListener("resize", update);
      vv.addEventListener("scroll", update);
      window.addEventListener("orientationchange", () => setTimeout(update, 300));
    }

    // auth forms
    wireAuth();
    // settings delegation
    els.settingsBody.addEventListener("input", onSettingsInput);
    els.settingsBody.addEventListener("click", onSettingsClick);
    // panel bodies delegation
    [els.shopBody, els.upgradesBody, els.inventoryBody, els.treeBody, els.animalsBody, els.questsBody, els.savesBody, els.planetsBody].forEach((b) => {
      b.addEventListener("click", onPanelClick);
    });

    // scroll input
    wireScrollInput();
    wireBucketCursor();

    // species picker
    els.speciesGrid.addEventListener("click", onSpeciesPick);
  };

  /* ================= cursor water bucket ================= */
  function wireBucketCursor() {
    const cv = $("game");
    window.addEventListener("pointermove", (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const over = el === cv || (cv && cv.contains && cv.contains(el));
      const rect = cv.getBoundingClientRect();
      window.Renderer.setPointer(e.clientX - rect.left, e.clientY - rect.top, over);
    });
    window.addEventListener("pointerleave", () => window.Renderer.setPointerVisible(false));
  }

  function wireScrollInput() {
    const cv = $("game");
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      window.AudioFX.unlock();
      const m = -e.deltaY / (window.G.cam.zoom || 40);
      window.Engine.scrollBy(m);
      hasScrolled = true;
    }, { passive: false });

    let down = null, moved = false;
    cv.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY, id: e.pointerId };
      moved = false;
      cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dy = e.clientY - down.y;
      if (Math.abs(dy) > 6) { moved = true; hasScrolled = true; }
      if (moved) {
        window.Engine.scrollBy(-dy / (window.G.cam.zoom || 40));
        down = { x: e.clientX, y: e.clientY, id: e.pointerId };
      }
    });
    cv.addEventListener("pointerup", (e) => {
      if (!down) return;
      window.AudioFX.unlock();
      if (!moved) {
        // tap: collect golden leaf, otherwise water at that spot with the bucket
        const rect = cv.getBoundingClientRect();
        const cam = window.G.cam;
        const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
        const wx = (sx - window.Renderer.w / 2) / cam.zoom;
        const wy = cam.y - (sy - window.Renderer.h / 2) / cam.zoom;
        const collected = window.Engine.tryCollectGolden(wx, wy);
        if (!collected && window.G.running && window.G.state) {
          window.Engine.waterAt(wx, wy);
          pulseNav(document.querySelector('.nav-btn[data-panel="water"]'));
        }
      }
      // no hover on touch screens — hide the bucket once the finger lifts
      if (e.pointerType === "touch" && window.Renderer) window.Renderer.setPointerVisible(false);
      down = null;
    });
    cv.addEventListener("pointercancel", () => {
      down = null;
      if (window.Renderer) window.Renderer.setPointerVisible(false);
    });
  }

  function pulseNav(btn) {
    btn.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.18)" }, { transform: "scale(1)" }],
      { duration: 320, easing: "ease-out" }
    );
  }

  /* ================= panels ================= */
  function togglePanel(p) {
    if (activePanel === p) { closePanel(); return; }
    openPanel(p);
  }

  function openPanel(p) {
    closePanel(true);
    activePanel = p;
    renderPanel(p);
    const panel = document.querySelector(`.panel[data-panel="${p}"]`);
    if (panel) panel.classList.add("open");
    els.backdrop.classList.add("show");
    els.nav.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.panel === p));
    window.AudioFX.play("open");
  }

  function closePanel(silent) {
    if (!activePanel) return;
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("open"));
    els.backdrop.classList.remove("show");
    els.nav.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    activePanel = null;
    if (!silent) window.AudioFX.play("click");
  }
  UI.openPanel = openPanel; // exposed so toasts/engine can jump to a panel

  function renderPanel(p) {
    if (p === "shop") renderShop();
    else if (p === "upgrades") renderUpgrades();
    else if (p === "inventory") renderInventory();
    else if (p === "tree") renderTree();
    else if (p === "animals") renderAnimals();
    else if (p === "quests") renderQuests();
    else if (p === "saves") renderSaves();
    else if (p === "planets") renderPlanets();
    else if (p === "settings") renderSettings();
  }

  function renderPlanets() {
    const s = window.G.state;
    const active = (s.planets || {}).active;
    const unlocked = (s.planets || {}).unlocked || [];
    const earthDone = !!(s.flags || {}).earthComplete;
    els.planetsBody.innerHTML = `<div class="inv-row"><span class="ico">🚀</span><div class="meta"><b>Your Universe</b><span>${earthDone ? "Earth is finished — every world below is yours to visit. Each one grows a weird alien tree and boosts growth." : "Finish Earth first: grow past " + formatHeight(C.EARTH_COMPLETE) + " and the sky opens up. Each world grows a weird alien tree."}</span></div><span class="count">${unlocked.length}/${C.PLANETS.length}</span></div>`;
    const home = !active ? `<span class="status unlocked">Current</span>` : `<button class="btn small" data-action="visit-planet" data-id="">🏠 Go home</button>`;
    const homeHtml = `<div class="planet-card ${!active ? "active" : ""}">
      <span class="planet-ico">🌍</span>
      <div class="meta"><b>Home World</b><span>Your own sky — the familiar blue of the world you started in.</span></div>
      ${home}
    </div>`;
    const html = homeHtml + (earthDone ? "" : `<div class="planet-card locked" style="border-style:dashed">
      <span class="planet-ico">🛰️</span>
      <div class="meta"><b>Earth not finished</b><span>Reach ${formatHeight(C.EARTH_COMPLETE)}m to leave Earth — the Kármán line, where your sky ends and the cosmos begins.</span></div>
      <span class="status locked">${Math.min(100, Math.round(clamp01(s.height / C.EARTH_COMPLETE) * 100))}%</span>
    </div>`) + C.PLANETS.map((p) => {
      const isUnlocked = unlocked.indexOf(p.id) !== -1;
      const isActive = active === p.id;
      const prog = clamp01(s.height / p.unlock) * 100;
      const pct = Math.min(100, Math.round(prog));
      let status;
      if (isActive) status = `<span class="status unlocked">Current</span>`;
      else if (isUnlocked) status = `<button class="btn small" data-action="visit-planet" data-id="${p.id}">🛸 Visit</button>`;
      else status = `<span class="status locked">${formatHeight(p.unlock)}</span>`;
      return `<div class="planet-card ${isActive ? "active" : ""} ${isUnlocked ? "unlocked" : "locked"}">
        <span class="planet-ico">${p.ico}</span>
        <div class="meta">
          <b>${p.name}</b>
          <span>${p.desc}</span>
          <span class="planet-bonus">+${Math.round(p.bonus * 100)}% growth while visiting</span>
          ${isUnlocked ? "" : `<div class="planet-bar"><div class="planet-fill" style="width:${pct}%"></div></div><span class="planet-prog">${formatHeight(Math.min(s.height, p.unlock))} / ${formatHeight(p.unlock)}</span>`}
        </div>
        ${status}
      </div>`;
    }).join("");
    els.planetsBody.insertAdjacentHTML("beforeend", html);
    localStorage.setItem("gatSeenPlanets", String(unlocked.length));
  }

  function renderSaves() {
    const listWrap = document.createElement("div");
    els.savesBody.innerHTML = `<div class="inv-row"><span class="ico">💾</span><div class="meta"><b>Your Trees</b><span>Switch between up to ${window.Engine.SLOT_COUNT} different trees</span></div><span class="count">${window.G.mode === "account" ? "☁️" : "📱"}</span></div>`;
    els.savesBody.appendChild(listWrap);
    window.Engine.slotMetaList().then((list) => {
      const active = window.G.slot;
      const html = list.map((m) => {
        const isActive = m.slot === active && m.used;
        if (!m.used) {
          return `<div class="slot-card empty">
            <span class="slot-emoji">🌱</span>
            <div class="meta"><b>Empty slot</b><span>Plant a brand new tree here</span></div>
            <div class="actions"><button class="btn small" data-action="new-tree" data-id="${m.slot}">New Tree</button></div>
          </div>`;
        }
        const sp = C.SPECIES.find((x) => x.id === m.species) || C.SPECIES[0];
        const stage = C.stageForHeight(m.height || 0);
        return `<div class="slot-card ${isActive ? "active" : ""}">
          <span class="slot-emoji">${sp.emoji}</span>
          <div class="meta">
            <b>${sp.name}</b>
            <span>${stage.name} · ${formatHeight(m.height || 0)} · Lv ${m.level || 1}</span>
            <span style="color:var(--gold)">${formatCash(m.cash || 0)}</span>
          </div>
          <div class="actions">
            ${isActive ? `<span class="status unlocked">Active</span>` : `<button class="btn small" data-action="switch-slot" data-id="${m.slot}">Play</button>`}
            ${!isActive ? `<button class="btn small danger" data-action="delete-slot" data-id="${m.slot}" title="Delete this tree">🗑</button>` : ""}
          </div>
        </div>`;
      }).join("");
      listWrap.innerHTML = html;
    });
  }

  function shopTabs() {
    const tabs = [["consumables", "🧪 Consumables"], ["decorations", "🎀 Decorations"], ["species", "🌲 Species"]];
    els.shopTabs.innerHTML = tabs.map(([id, label]) =>
      `<button class="tab ${id === shopTab ? "active" : ""}" data-tab="${id}">${label}</button>`
    ).join("");
    els.shopTabs.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
      shopTab = t.dataset.tab; renderShop(); window.AudioFX.play("click");
    }));
  }

  function renderShop() {
    shopTabs();
    const s = window.G.state;
    if (shopTab === "consumables") {
      // today's featured deal — a rotating storefront pick
      const deal = C.CONSUMABLES[new Date().getDate() % C.CONSUMABLES.length];
      const dealCost = C.consumableCost(deal, s.inventory[deal.id] || 0);
      const dealHtml = `<div class="deal-banner" data-action="buy-consumable" data-id="${deal.id}">
        <div class="deal-badge">🔥 Deal of the day</div>
        <span class="deal-ico">${deal.ico}</span>
        <div class="deal-meta"><b>${deal.name}</b><span>${deal.desc}</span></div>
        <span class="deal-price">💰 ${fmt(dealCost)}</span>
      </div>`;
      const cards = C.CONSUMABLES.map((c) => {
        const cost = C.consumableCost(c, s.inventory[c.id] || 0);
        const afford = s.treeCash >= cost;
        return `<div class="item-card ${afford ? "" : "cant-afford"}" data-action="buy-consumable" data-id="${c.id}">
          <span class="item-ico">${c.ico}</span>
          <span class="item-name">${c.name}</span>
          <span class="item-desc">${c.desc}</span>
          <span class="item-price">💰 ${fmt(cost)}</span>
          <span class="item-qty">Owned: ${s.inventory[c.id] || 0}</span>
        </div>`;
      }).join("");
      els.shopBody.innerHTML = dealHtml + `<div class="grid">${cards}</div>`;
    } else if (shopTab === "decorations") {
      const cards = C.DECORATIONS.map((d) => {
        const owned = s.decorations[d.id] || 0;
        const afford = s.treeCash >= d.cost;
        return `<div class="item-card ${afford ? "" : "cant-afford"} ${owned ? "owned" : ""}" data-action="buy-decoration" data-id="${d.id}">
          <span class="item-ico">${d.ico}</span>
          <span class="item-name">${d.name}</span>
          <span class="item-desc">Place on your tree</span>
          <span class="item-price">💰 ${fmt(d.cost)}</span>
          ${owned ? `<span class="item-badge">${owned}×</span>` : ""}
        </div>`;
      }).join("");
      els.shopBody.innerHTML = `<div class="grid">${cards}</div>`;
    } else {
      const cards = C.SPECIES.map((sp) => {
        const owned = s.unlockedSpecies.includes(sp.id);
        const active = s.species === sp.id;
        const locked = !owned;
        const reach = s.height >= sp.unlock.height;
        const afford = s.treeCash >= sp.unlock.cost;
        const badge = active ? `<span class="item-badge">Active</span>` : "";
        const status = locked
          ? (reach ? `<span class="item-price ${afford ? "" : "cant-afford"}">💰 ${fmt(sp.unlock.cost)}</span><span class="item-desc">Unlocks at ${sp.unlock.height}m</span>`
            : `<span class="item-desc">🔒 Grow to ${sp.unlock.height}m</span>`)
          : `<span class="item-qty">${sp.emoji} +${Math.round((sp.growth - 1) * 100)}% growth · +${Math.round((sp.income - 1) * 100)}% income</span>`;
        const action = locked && reach && afford ? "unlock-species" : (owned && !active ? "set-species" : null);
        return `<div class="item-card ${locked && !afford ? "cant-afford" : ""} ${active ? "owned" : ""}" ${action ? `data-action="${action}"` : ""} data-id="${sp.id}">
          <span class="item-ico">${sp.emoji}</span>
          <span class="item-name">${sp.name}</span>
          ${badge}${status}
        </div>`;
      }).join("");
      els.shopBody.innerHTML = `<div class="grid">${cards}</div>`;
    }
  }

  function renderUpgrades() {
    const s = window.G.state;
    const cards = C.UPGRADES.map((u) => {
      const lvl = s.upgrades[u.id] || 0;
      const maxed = lvl >= u.max;
      const cost = maxed ? 0 : C.upgradeCost(u, lvl);
      const afford = !maxed && s.treeCash >= cost;
      return `<div class="item-card ${afford ? "" : "cant-afford"} ${maxed ? "owned" : ""}" ${maxed ? "" : 'data-action="buy-upgrade"'} data-id="${u.id}">
        <span class="item-ico">${u.ico}</span>
        <span class="item-name">${u.name}</span>
        <span class="item-desc">${u.desc}</span>
        <span class="item-lvl">Level ${lvl}/${u.max}</span>
        ${maxed ? `<span class="item-price">MAX</span>` : `<span class="item-price">💰 ${fmt(cost)}</span>`}
      </div>`;
    }).join("");
    els.upgradesBody.innerHTML = `<div class="grid">${cards}</div>`;
  }

  function renderInventory() {
    const s = window.G.state;
    let html = "";
    const consumables = C.CONSUMABLES.filter((c) => (s.inventory[c.id] || 0) > 0);
    if (consumables.length) {
      html += `<div class="section-title">Consumables</div>`;
      html += consumables.map((c) => `
        <div class="inv-row">
          <span class="ico">${c.ico}</span>
          <div class="meta"><b>${c.name}</b><span>${c.desc}</span></div>
          <span class="count">×${s.inventory[c.id]}</span>
          <button class="btn small" data-action="use-consumable" data-id="${c.id}">Use</button>
        </div>`).join("");
    }
    const decos = Object.keys(s.decorations || {}).filter((id) => (s.decorations[id] || 0) > 0);
    if (decos.length) {
      html += `<div class="section-title">Decorations (${(s.decorationsPlaced || []).length} placed)</div>`;
      html += decos.map((id) => {
        const d = C.DECORATIONS.find((x) => x.id === id);
        return d ? `<div class="inv-row"><span class="ico">${d.ico}</span><div class="meta"><b>${d.name}</b><span>on your tree</span></div><span class="count">×${s.decorations[id]}</span></div>` : "";
      }).join("");
    }
    const species = (s.unlockedSpecies || []).map((id) => C.SPECIES.find((x) => x.id === id)).filter(Boolean);
    html += `<div class="section-title">Tree Species</div>`;
    html += species.map((sp) => `<div class="inv-row"><span class="ico">${sp.emoji}</span><div class="meta"><b>${sp.name}</b><span>${s.species === sp.id ? "Active species" : "Unlocked"}</span></div>${s.species === sp.id ? '<span class="count">●</span>' : ""}</div>`).join("");

    html += `<div class="section-title">Animals discovered</div>`;
    const found = Object.keys(s.animalsDiscovered || {});
    html += found.length
      ? `<div class="inv-row"><span class="ico">🐾</span><div class="meta"><b>${found.length} of ${C.ANIMALS.length}</b><span>${found.length ? "Keep growing to meet more!" : ""}</span></div></div>`
      : `<div class="inv-empty">No animals yet — grow your tree to meet them!</div>`;

    if (!consumables.length && !decos.length && !found.length) {
      html += `<div class="inv-empty">Your inventory is empty. Visit the shop to stock up! 🛒</div>`;
    }
    els.inventoryBody.innerHTML = html;
  }

  function renderTree() {
    const s = window.G.state;
    const sp = window.G.species;
    const stage = window.G.stage;
    const next = C.STAGES.find((x) => x.min > s.height);
    let stageHtml = C.STAGES.map((st) => {
      const reached = s.height >= st.min;
      const current = st.id === stage.id;
      return `<div class="achv ${current ? "unlocked" : reached ? "unlocked" : ""}">
        <span class="medal">${st.min === 0 ? "🌱" : "🌳"}</span>
        <div class="meta"><b>${st.name}</b><span>${st.min === 0 ? "Start" : "at " + st.min + "m"}</span></div>
        ${current ? '<span class="status unlocked">Current</span>' : reached ? '<span class="status unlocked">✓</span>' : ""}
      </div>`;
    }).join("");

    const rows = C.SPECIES.map((spd) => {
      const owned = s.unlockedSpecies.includes(spd.id);
      return `<div class="achv ${s.species === spd.id ? "unlocked" : ""}">
        <span class="medal">${spd.emoji}</span>
        <div class="meta"><b>${spd.name}</b><span>${owned ? "+" + Math.round((spd.growth - 1) * 100) + "% growth · +" + Math.round((spd.income - 1) * 100) + "% income" : "🔒 " + spd.unlock.height + "m"}</span></div>
        ${owned && s.species !== spd.id ? `<button class="btn small" data-action="set-species" data-id="${spd.id}">Grow</button>` : ""}
      </div>`;
    }).join("");

    const curPl = (s.planets || {}).active ? (C.PLANETS.find((p) => p.id === s.planets.active) || null) : null;
    const worldRow = `
      <div class="inv-row"><span class="ico">${curPl ? curPl.ico : "🌍"}</span>
        <div class="meta"><b>${curPl ? curPl.name : "Home World (Earth)"}</b><span>${curPl ? "alien ecosystem — foreign sky, alien tree & fauna" : "your home sky — finish Earth at 100,000m to travel"}</span></div>
        ${(s.flags || {}).earthComplete
          ? `<button class="btn small" data-action="open-planets">🪐 Switch Planet</button>`
          : `<span class="status locked">🔒 Finish Earth</span>`}
      </div>`;

    els.treeBody.innerHTML = `
      <div class="inv-row"><span class="ico">${sp.emoji}</span>
        <div class="meta"><b>${sp.name}</b><span>${stage.name} stage</span></div>
        <span class="count">${formatHeight(s.height)}</span>
      </div>
      <div class="inv-row"><span class="ico">⚡</span><div class="meta"><b>Growth rate</b><span>includes water, upgrades & buffs</span></div><span class="count">${fmt(window.G.growthRate * 60)} m/min</span></div>
      <div class="inv-row"><span class="ico">📈</span><div class="meta"><b>Tree income</b><span>passive Tree Cash</span></div><span class="count">+${fmt(window.G.incomePerMin)}/min</span></div>
      <div class="inv-row"><span class="ico">🏅</span><div class="meta"><b>Achievements</b><span>milestones reached</span></div><span class="count">${s.achievements.length}/${C.ACHIEVEMENTS.length}</span></div>

      <div class="section-title">Current World</div>
      ${worldRow}
      <div class="section-title">Growth Stages</div>
      ${stageHtml}
      <div class="section-title">Species</div>
      ${rows}
    `;
  }

  function renderAnimals() {
    const s = window.G.state;
    const rows = C.ANIMALS.map((a) => {
      const disc = s.animalsDiscovered[a.id];
      const unlocked = s.height >= a.unlock.height;
      const status = disc ? `<span class="status unlocked">Discovered ✓</span>` :
        unlocked ? `<span class="status">Nearby…</span>` : `<span class="status">🔒 ${a.unlock.height}m</span>`;
      return `<div class="animal-row">
        <span class="face">${a.emoji}</span>
        <div class="meta"><b>${a.name}</b><span>${a.desc}</span></div>
        ${status}
      </div>`;
    }).join("");
    const feed = s.inventory.feed || 0;
    els.animalsBody.innerHTML = `
      <div class="inv-row">
        <span class="ico">🌾</span>
        <div class="meta"><b>Animal Feed</b><span>Attracts animals for 2 minutes</span></div>
        <span class="count">×${feed}</span>
        <button class="btn small" data-action="use-consumable" data-id="feed" ${feed ? "" : "disabled"}>Use</button>
      </div>
      <div class="section-title">Field Guide (${Object.keys(s.animalsDiscovered).length}/${C.ANIMALS.length})</div>
      ${rows}
    `;
  }

  function renderQuests() {
    const s = window.G.state;
    const d = s.daily;
    if (!d) return;
    const now = new Date();
    const cards = d.quests.map((q) => {
      const qd = C.QUESTS.find((x) => x.id === q.id);
      if (!qd) return "";
      const prog = window.Engine.questProgress(q);
      const pct = Math.min(1, prog / qd.goal);
      let status;
      if (q.claimed) status = `<span class="status unlocked">Claimed ✓</span>`;
      else if (q.ready) status = `<button class="btn small" data-action="claim-quest" data-id="${q.id}" style="background:var(--gold);color:#3a2c00;border:none;white-space:nowrap">🎁 Claim</button>`;
      else status = `<span class="status">${Math.floor(pct * 100)}%</span>`;
      return `<div class="quest-card ${q.ready ? "ready" : ""} ${q.claimed ? "done" : ""}">
        <span class="ico">${qd.ico}</span>
        <div class="meta"><b>${qd.name}</b><span>${qd.desc}</span>
          <div class="quest-bar"><div class="quest-fill" style="width:${Math.round(pct * 100)}%"></div></div>
          <span class="q-prog">${fmt(Math.min(prog, qd.goal))} / ${fmt(qd.goal)} · Reward +${fmt(qd.reward.cash)} 💰 +${fmt(qd.reward.xp)} XP</span>
        </div>
        ${status}
      </div>`;
    }).join("");
    els.questsBody.innerHTML = `
      <div class="inv-row"><span class="ico">📅</span><div class="meta"><b>Daily Quests</b><span>New challenges every day at midnight · ${now.toLocaleDateString()}</span></div></div>
      ${cards}
    `;
  }

  function renderSettings() {
    const s = window.G.state;
    const st = s.settings;
    const cycleOpts = C.CYCLE_OPTIONS.map((o) => `<option value="${o.id}" ${st.cycle === o.id ? "selected" : ""}>${o.name}</option>`).join("");
    let account;
    if (window.G.mode === "account" && window.G.user) {
      const initial = window.G.user.username[0].toUpperCase();
      account = `<div class="account-box">
        <div class="who"><div class="avatar">${initial}</div><div><b>${window.G.user.username}</b><br><span style="font-size:12px;color:var(--txt-dim)">Cloud save enabled</span></div></div>
        <button class="btn small" data-action="save">💾 Save now</button>
        <button class="btn small danger" data-action="signout">Sign out</button>
      </div>`;
    } else {
      account = `<div class="account-box">
        <div class="who"><div class="avatar">🌱</div><div><b>Guest</b><br><span style="font-size:12px;color:var(--txt-dim)">Saved on this device only</span></div></div>
        <button class="btn small" data-action="create-account">Create account (cloud save)</button>
      </div>`;
    }
    els.settingsBody.innerHTML = `
      <div class="setting">
        <div class="lbl"><b>🎵 Music Volume</b><span>Generative background music</span></div>
        <input type="range" min="0" max="1" step="0.05" value="${st.music}" data-setting="music" />
      </div>
      <div class="setting">
        <div class="lbl"><b>🔊 Sound Effects</b><span>Water, coins, animals & more</span></div>
        <input type="range" min="0" max="1" step="0.05" value="${st.sfx}" data-setting="sfx" />
      </div>
      <div class="setting">
        <div class="lbl"><b>🌗 Day/Night Cycle</b><span>How fast time passes</span></div>
        <select data-setting="cycle">${cycleOpts}</select>
      </div>
      <div class="setting">
        <div class="lbl"><b>🖥️ Graphics Quality</b><span>Low helps weaker devices run smoother</span></div>
        <select data-setting="quality">
          <option value="high" ${st.quality === "high" ? "selected" : ""}>High</option>
          <option value="low" ${st.quality === "low" ? "selected" : ""}>Low</option>
        </select>
      </div>
      ${account}
      <div class="setting" style="border-bottom:none">
        <div class="lbl"><b>⚠️ Reset Progress</b><span>Start a brand new tree</span></div>
        <button class="btn small danger" data-action="reset">Reset</button>
      </div>
    `;
  }

  /* ================= actions ================= */
  function onPanelClick(e) {
    const card = e.target.closest("[data-action]");
    if (!card) return;
    const action = card.dataset.action;
    const id = card.dataset.id;
    window.AudioFX.unlock();
    let res;
    if (action === "buy-consumable") {
      res = window.Engine.buyConsumable(id);
      if (res.ok) {
        const c = C.CONSUMABLES.find((x) => x.id === id);
        UI.toast(c.ico, `${c.name} activated!`, c.desc);
      }
    } else if (action === "use-consumable") {
      res = window.Engine.useConsumable(id);
      if (res.ok) UI.toast("✅", "Used!", "");
    } else if (action === "buy-upgrade") {
      res = window.Engine.buyUpgrade(id);
      if (res.ok) {
        const u = C.UPGRADES.find((x) => x.id === id);
        UI.toast(u.ico, `${u.name} → Level ${window.G.state.upgrades[id]}`, u.desc);
      }
    } else if (action === "buy-decoration") {
      res = window.Engine.buyDecoration(id);
      if (res.ok) {
        const d = C.DECORATIONS.find((x) => x.id === id);
        UI.toast(d.ico, `${d.name} placed!`, "Your tree looks lovely.");
      }
    } else if (action === "unlock-species") {
      res = window.Engine.unlockSpecies(id);
      if (res.ok) {
        const sp = C.SPECIES.find((x) => x.id === id);
        UI.toast(sp.emoji, `${sp.name} unlocked!`, "Switched to your new species.");
      }
    } else if (action === "set-species") {
      window.Engine.setSpecies(id);
      UI.toast("🌳", "Species changed", "Your tree transformed!");
    } else if (action === "claim-quest") {
      res = window.Engine.claimQuest(id);
    } else if (action === "visit-planet") {
      res = window.Engine.visitPlanet(id);
    } else if (action === "open-planets") {
      openPanel("planets");
      return;
    } else if (action === "switch-slot") {
      window.Engine.switchSlot(parseInt(id, 10)).then((r) => {
        if (!r || !r.ok) { UI.toast("🚫", "Can't switch", (r && r.msg) || "Something went wrong"); return; }
        window.Renderer.animals.length = 0; window.Renderer.particles.length = 0;
        closePanel();
        window.Engine.applySettings();
        UI.toast(window.G.species.emoji, `Switched to ${window.G.species.name}`, `${formatHeight(window.G.state.height)} · Lv ${window.G.level}`);
        if (!window.G.state.speciesChosen) showSpeciesPicker();
        else if (r.offline && (r.offline.cashEarned > 0.05 || r.offline.growthMeters > 0.1)) showWelcome(r.offline);
      });
      return;
    } else if (action === "new-tree") {
      window.Engine.createNewTree().then((r) => {
        if (!r || !r.ok) { UI.toast("🚫", "No free slots", (r && r.msg) || "All slots are full"); return; }
        window.Renderer.animals.length = 0; window.Renderer.particles.length = 0;
        closePanel();
        showSpeciesPicker();
      });
      return;
    } else if (action === "delete-slot") {
      if (!confirm("Delete this tree forever? This cannot be undone.")) return;
      window.Engine.deleteSlot(parseInt(id, 10)).then((r) => {
        if (r && r.ok) { UI.toast("🗑️", "Tree deleted", "That slot is now free."); renderPanel(activePanel); }
        else UI.toast("🚫", "Can't delete", (r && r.msg) || "Something went wrong");
      });
      return;
    }
    if (res && !res.ok) {
      window.AudioFX.play("error");
      UI.toast("🚫", "Not so fast", res.msg);
    } else if (res && res.ok) {
      renderPanel(activePanel);
    }
  }

  function onSettingsInput(e) {
    const el = e.target;
    if (!el.dataset.setting) return;
    const key = el.dataset.setting;
    const val = key === "cycle" || key === "quality" ? el.value : parseFloat(el.value);
    window.G.state.settings[key] = val;
    if (key === "quality") window.Renderer.resize(); // re-cap DPR for the new quality
    window.Engine.applySettings();
    window.Engine.saveSoon();
  }

  async function onSettingsClick(e) {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    window.AudioFX.unlock();
    if (action === "save") { await window.Engine.save(); UI.toast("💾", "Progress saved", "Safe in the cloud."); }
    else if (action === "signout") { await doSignOut(); }
    else if (action === "create-account") { showAuth(true); }
    else if (action === "reset") {
      if (confirm("Reset all progress? This cannot be undone.")) {
        await window.Engine.resetProgress();
        closePanel();
        UI.toast("🌱", "Fresh start", "A new seed is planted.");
      }
    }
  }

  async function doSignOut() {
    await window.Engine.signOut();
    window.Renderer.animals.length = 0;
    window.Renderer.particles.length = 0;
    showAuth(false);
  }

  /* ================= auth ================= */
  function wireAuth() {
    $("toRegister").addEventListener("click", () => switchAuthForm("register"));
    $("toLogin").addEventListener("click", () => switchAuthForm("login"));
    $("playGuest").addEventListener("click", () => { window.AudioFX.unlock(); playGuest(); });

    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const u = $("loginUser").value.trim(), p = $("loginPass").value;
      setAuthError("");
      try {
        const { user } = await window.API.login(u, p);
        const offline = await window.Engine.startAccount(user);
        enterGame(offline);
      } catch (err) { setAuthError(err.message); window.AudioFX.play("error"); }
    });

    $("registerForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const u = $("regUser").value.trim(), p = $("regPass").value, p2 = $("regPass2").value;
      if (p !== p2) { setAuthError("Passwords do not match."); return; }
      setAuthError("");
      try {
        const { user } = await window.API.register(u, p);
        let offline = null;
        if (window.G.mode === "guest" && window.G.state) {
          await window.Engine.migrateToAccount(user);
        } else if (window.Engine.hasGuestSave()) {
          offline = window.Engine.startGuest();
          await window.Engine.migrateToAccount(user);
        } else {
          offline = await window.Engine.startAccount(user);
          await window.Engine.save();
        }
        enterGame(offline);
      } catch (err) { setAuthError(err.message); window.AudioFX.play("error"); }
    });
  }

  function switchAuthForm(which) {
    $("loginForm").classList.toggle("hidden", which !== "login");
    $("registerForm").classList.toggle("hidden", which !== "register");
    setAuthError("");
    window.AudioFX.play("click");
  }
  function setAuthError(msg) { els.authError.textContent = msg; }

  function showAuth(migrate) {
    els.auth.classList.remove("hidden");
    els.hud.classList.add("hidden");
    els.nav.classList.add("hidden");
    closePanel(true);
    setAuthError("");
    if (migrate) {
      switchAuthForm("register");
      setAuthError("Create an account to save your current tree to the cloud. 🌳");
    }
  }

  function playGuest() {
    const offline = window.Engine.startGuest();
    enterGame(offline);
  }

  /* ================= species picker ================= */
  function onSpeciesPick(e) {
    const card = e.target.closest("[data-action]");
    if (!card) return;
    const id = card.dataset.id;
    window.AudioFX.unlock();
    window.AudioFX.play("click");
    els.speciesPicker.classList.add("hidden");
    window.Engine.chooseStartSpecies(id).then(() => {
      const sp = C.SPECIES.find((x) => x.id === id);
      UI.toast(sp.emoji, `${sp.name} planted!`, "Tap anywhere to water your new tree. 💧");
      if (enterGame._pendingOffline) {
        const off = enterGame._pendingOffline;
        enterGame._pendingOffline = null;
        showWelcome(off);
      }
    });
  }

  function showSpeciesPicker() {
    const s = window.G.state;
    const cards = C.SPECIES.map((sp) => {
      const g = Math.round((sp.growth - 1) * 100), inc = Math.round((sp.income - 1) * 100);
      const bonus = g >= 0 && inc >= 0 ? `+${g}% growth · +${inc}% income`
        : g > 0 ? `+${g}% growth · ${inc}% income`
        : g < 0 ? `${g}% growth · +${inc}% income` : `+${inc}% income`;
      return `<div class="sp-card" data-action="pick" data-id="${sp.id}">
        <span class="sp-emoji">${sp.emoji}</span>
        <b>${sp.name}</b>
        <span class="sp-desc">${sp.desc}</span>
        <span class="sp-bonus">${bonus}</span>
        <span class="btn small primary sp-plant">🌱 Plant this tree</span>
      </div>`;
    }).join("");
    els.speciesGrid.innerHTML = cards;
    els.speciesPicker.classList.remove("hidden");
  }

  function enterGame(offline) {
    els.auth.classList.add("hidden");
    els.hud.classList.remove("hidden");
    els.nav.classList.remove("hidden");
    window.Engine.applySettings();
    window.Renderer.resize(); // apply saved graphics quality (DPR cap)
    hasScrolled = false;
    if (!window.G.state.speciesChosen) {
      enterGame._pendingOffline = offline || null;
      showSpeciesPicker();
      return;
    }
    if (offline && (offline.cashEarned > 0.05 || offline.growthMeters > 0.1)) {
      showWelcome(offline);
    } else if (window.G.state.totalWatered === 0 && window.G.state.height < 1) {
      UI.toast("🌱", "Welcome to Grow a Tree!", "Tap anywhere to water your tree. 💧");
    }
  }

  function showWelcome(offline) {
    const mins = Math.max(1, Math.round(offline.seconds / 60));
    $("welcomeMsg").textContent = `Your tree grew while you were away (${mins} min).`;
    $("welcomeStats").innerHTML = `
      <div class="wstat"><b>+${fmt(offline.cashEarned)}</b><span>Tree Cash</span></div>
      <div class="wstat"><b>+${fmt(offline.growthMeters)}m</b><span>Growth</span></div>
    `;
    els.welcomeModal.classList.remove("hidden");
    window.AudioFX.play("achieve");
  }

  /* ================= toasts & floaters ================= */
  UI.toast = function (ico, title, sub, kind, action) {
    const t = document.createElement("div");
    t.className = "toast " + (kind || "");
    const life = action ? 9000 : 6000;
    t.innerHTML = `<span class="t-ico">${ico}</span><div class="t-body"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}${action ? `<button class="btn small toast-act" style="margin-top:8px">${action.label}</button>` : ""}</div><div class="toast-bar"></div>`;
    if (action) t.querySelector(".toast-act").addEventListener("click", (e) => { e.stopPropagation(); action.fn(); });
    els.toasts.appendChild(t);
    while (els.toasts.children.length > 4) els.toasts.firstChild.remove();
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 320); }, life);
  };

  UI.questCompleteToast = function (qd) {
    UI.toast("✅", `Quest complete: ${qd.name}`, "Tap 📋 Quests to claim your reward.", "gold");
  };

  UI.planetUnlocked = function (p) {
    UI.toast(p.ico, `New world discovered: ${p.name}!`, `Reach the 🪐 Planets tab to visit it · +$${fmt(p.reward)} Tree Cash`, "blue");
    // brief celebratory sparkles
    for (let i = 0; i < 18; i++) {
      setTimeout(() => {
        window.Renderer.addParticle({
          type: "sparkle", x: (Math.random() - 0.5) * 6, y: window.G.state.height * 0.9 + (Math.random() - 0.5) * 3,
          vx: (Math.random() - 0.5) * 2, vy: -1 - Math.random() * 2, life: 1.2, color: p.motes,
        });
      }, i * 60);
    }
  };

  UI.disasterWarn = function (d) {
    els.disasterBanner.classList.remove("warn");
    els.disasterBanner.classList.add("warn");
    els.disasterBanner.classList.remove("hidden");
    els.disasterIcon.textContent = "⚠️";
    els.disasterTitle.textContent = `${d.emoji} ${d.name} incoming…`;
    els.disasterTimer.textContent = "8s";
  };

  UI.disasterStart = function (d) {
    els.disasterBanner.classList.remove("warn");
    els.disasterBanner.classList.remove("hidden");
    els.disasterIcon.textContent = d.emoji;
    els.disasterTitle.textContent = `${d.name}!`;
    els.disasterTimer.textContent = `${d.dur}s`;
  };

  UI.disasterEnd = function () {
    els.disasterBanner.classList.add("hidden");
  };

  /* Canvas confetti burst + ring around the tree for big moments. */
  function celebrate(colors, n, big) {
    const R = window.Renderer;
    const H = window.G.state.height;
    for (let i = 0; i < n; i++) {
      R.addParticle({
        type: "confetti",
        x: (Math.random() - 0.5) * (big ? 14 : 8),
        y: H * (0.45 + Math.random() * 0.25),
        vx: (Math.random() - 0.5) * (big ? 12 : 8),
        vy: 2 + Math.random() * (big ? 6 : 4), grav: 3.2,
        life: 1.4 + Math.random() * 1.3, size: 1.3 + Math.random() * 2,
        rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 12,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }
    R.addParticle({
      type: "ring", x: 0, y: H * 0.55, radius: 1.5, grow: big ? 46 : 30,
      life: 0.75, size: 3, color: "#ffe28a",
    });
    window.AudioFX.play("achieve");
  }
  const CONFETTI_COLORS = ["#ffd166", "#7ee08a", "#6bc7ff", "#ff8fb0", "#b39dff", "#ffe28a", "#ff9a5c"];

  UI.achievementToast = function (a) {
    celebrate(CONFETTI_COLORS, 18, false);
    UI.toast(a.emoji, `Achievement: ${a.name}`, `+${a.reward.cash} Tree Cash · +${a.reward.xp} XP`, "gold");
  };
  UI.eventToast = function (ev) {
    const growth = ev.growth && ev.growth > 1 ? ` · +${Math.round((ev.growth - 1) * 100)}% growth` : "";
    UI.toast(ev.emoji, ev.name, ev.growth ? `The forest stirs${growth}` : "Something is happening…", "blue");
  };
  UI.levelUpToast = function (lvl, bonus) {
    celebrate(CONFETTI_COLORS, 30, true);
    UI.toast("🌻", `Tree Level ${lvl}!`, `+${bonus} Tree Cash bonus`, "gold");
  };
  UI.onAnimalDiscovered = function (type) {
    UI.toast(type.emoji, `${type.name} discovered!`, "New entry in your field guide.", "blue");
    window.AudioFX.play("chirp");
  };
  UI.incomeTick = function (add) {
    UI.floaterScreen(window.innerWidth - 90, 92, `+$${fmt(add)}`, "cash");
  };

  UI.floater = function (wx, wy, text, kind) {
    const [sx, sy] = window.Renderer.worldToScreen(wx, wy);
    UI.floaterScreen(sx, sy, text, kind);
  };
  UI.floaterScreen = function (sx, sy, text, kind) {
    const f = document.createElement("div");
    f.className = "floater " + (kind || "info");
    f.textContent = text;
    f.style.left = Math.max(10, Math.min(window.innerWidth - 80, sx)) + "px";
    f.style.top = Math.max(10, sy) + "px";
    els.floaters.appendChild(f);
    setTimeout(() => f.remove(), 1150);
  };

  /* ================= HUD update ================= */
  UI.update = function (dt) {
    const s = window.G.state;
    if (!s) return;
    refreshTimer -= dt;
    if (refreshTimer <= 0 && activePanel && activePanel !== "settings") {
      renderPanel(activePanel);
      refreshTimer = 1.5;
    }

    // top-left
    if (last.level !== window.G.level) { els.levelValue.textContent = window.G.level; els.levelValue.classList.remove("pop"); void els.levelValue.offsetWidth; els.levelValue.classList.add("pop"); last.level = window.G.level; }
    const h = formatHeight(s.height);
    if (last.height !== h) { els.heightValue.textContent = h; last.height = h; }
    if (last.stage !== window.G.stage.id || last.planet !== (s.planets || {}).active) {
      const pl = (s.planets || {}).active ? (C.PLANETS.find((p) => p.id === s.planets.active) || null) : null;
      els.stageName.textContent = pl ? pl.ico + " " + pl.name + " · " + window.G.stage.name : "🌍 Earth · " + window.G.stage.name;
      last.stage = window.G.stage.id;
      last.planet = (s.planets || {}).active;
    }

    // top-right
    const cash = formatCash(s.treeCash);
    if (last.cash !== cash) { els.cashValue.textContent = cash; els.cashValue.classList.remove("pop"); void els.cashValue.offsetWidth; els.cashValue.classList.add("pop"); last.cash = cash; }
    const inc = "+" + formatCash(window.G.incomePerMin) + "/min";
    if (last.inc !== inc) { els.incomeValue.textContent = inc; last.inc = inc; }

    // xp bar
    const lvl = window.G.level;
    const prevXp = C.xpForLevel(lvl - 1);
    const nextXp = C.xpForLevel(lvl);
    const pct = clamp01((s.growthXP - prevXp) / (nextXp - prevXp)) * 100;
    if (Math.abs((last.xpPct || -1) - pct) > 0.5) {
      els.xpFill.style.width = pct + "%";
      els.xpText.textContent = `Level ${lvl} · ${Math.round(s.growthXP)} XP`;
      last.xpPct = pct;
    }

    // altitude
    const maxH = Math.max(s.height, 1);
    const fill = clamp01(window.G.cam.y / maxH);
    els.altitudeFill.style.height = (fill * 100) + "%";
    if (last.altHigh !== maxH) { els.altHigh.textContent = formatHeight(maxH); last.altHigh = maxH; }

    // scroll hint
    if (s.height >= 16 && !hasScrolled && !window.G.hasScrolled && window.G.cam.autoFollow) {
      els.scrollHint.style.opacity = "1";
    } else {
      els.scrollHint.style.opacity = "0";
    }

    // disaster banner countdown
    const bw = window.G.disasterWarn, bd = window.G.disaster;
    if (bw) {
      els.disasterBanner.classList.remove("hidden");
      els.disasterTimer.textContent = Math.max(1, Math.ceil(bw.t)) + "s";
    } else if (bd) {
      els.disasterBanner.classList.remove("hidden");
      const dd = C.DISASTERS.find((x) => x.id === bd.id);
      els.disasterTimer.textContent = Math.max(0, Math.ceil(bd.endsAt - window.G.time)) + "s";
      if (dd) els.disasterTitle.textContent = `${dd.name}!`;
    } else {
      els.disasterBanner.classList.add("hidden");
    }

    // quest claim notification dot
    const qNav = document.querySelector('.nav-btn[data-panel="quests"]');
    const readyCount = (s.daily ? s.daily.quests : []).filter((q) => q.ready && !q.claimed).length;
    if (qNav) qNav.classList.toggle("notify", readyCount > 0);

    // planet discovery notification dot (cleared when the panel is opened)
    const plNav = document.querySelector('.nav-btn[data-panel="planets"]');
    const seenPlanets = parseInt(localStorage.getItem("gatSeenPlanets") || "0", 10);
    const unlockedN = (s.planets || {}).unlocked ? s.planets.unlocked.length : 0;
    if (plNav) plNav.classList.toggle("notify", unlockedN > seenPlanets);

    renderBuffs();
  };

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function renderBuffs() {
    const s = window.G.state;
    const items = [];
    if (window.G.moist > 0) items.push(["💧", "Watered", window.G.moist / 60, "#4dd0ff"]);
    for (const k of ["fertilizer", "super", "potion", "feed"]) {
      const t = s.buffs[k];
      if (t > 0) {
        const c = C.CONSUMABLES.find((x) => x.key === k);
        items.push([c.ico, c.name, t / c.duration, "#ffd166"]);
      }
    }
    if (window.G.activeEvents.rain || window.G.activeEvents.storm) items.push(["🌧️", "Rain", 1, "#9fd8ff"]);
    if (window.G.activeEvents.wind) items.push(["🍃", "Wind", 1, "#c9e8a8"]);
    if (window.G.activeEvents.rainbow) items.push(["🌈", "Rainbow", 1, "#ffb3d9"]);
    if (window.G.disaster) {
      const dd = C.DISASTERS.find((x) => x.id === window.G.disaster.id);
      if (dd) items.push([dd.emoji, dd.name, Math.max(0, (window.G.disaster.endsAt - window.G.time)) / dd.dur, "#ff6b6b"]);
    }
    if (window.G.recovery > 0) items.push(["🌿", "Recovering", window.G.recovery / 45, "#7ee08a"]);

    const sig = items.map((i) => i[0] + i[1]).join("|");
    if (sig !== renderBuffs._sig) {
      els.buffs.innerHTML = items.map(([ico, name, frac, color]) => `
        <div class="buff"><span>${ico}</span><span>${name}</span>
        <div class="buff-bar"><div class="buff-fill" style="width:${Math.round(frac * 100)}%;background:${color}"></div></div>
      </div>`).join("");
      renderBuffs._sig = sig;
    }
    els.buffs.querySelectorAll(".buff").forEach((node, i) => {
      const fill = node.querySelector(".buff-fill");
      if (fill && items[i]) fill.style.width = Math.round(items[i][2] * 100) + "%";
    });
  }

  /* ================= boot ================= */
  UI.boot = async function () {
    const splash = $("splash");
    const hideSplash = () => {
      if (!splash) return;
      splash.classList.add("done");
      setTimeout(() => splash.remove(), 500);
    };
    setTimeout(hideSplash, 1800); // never leave it up forever, even offline
    const ok = await window.API.health();
    hideSplash();
    if (ok && window.API.token) {
      try {
        const user = await window.API.me();
        const offline = await window.Engine.startAccount(user);
        enterGame(offline);
        return;
      } catch (e) {
        window.API.setToken(null);
      }
    }
    // resume a guest session that was saved on this device
    if (window.Engine.hasGuestSave()) {
      const offline = window.Engine.startGuest();
      enterGame(offline);
      return;
    }
    showAuth(false);
  };

  return UI;
})();
