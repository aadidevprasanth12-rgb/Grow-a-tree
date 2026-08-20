# Grow a Tree 🌳

A complete, playable browser game: plant a seed, water it, and grow it from a tiny
sprout all the way to a World Tree that pierces the clouds.

## Run it

The game ships with its own zero-dependency backend (Python standard library +
SQLite). No `pip install` or Node needed.

```bash
python server.py          # serves on http://127.0.0.1:8000
# or: python server.py 9000
```

Open **http://127.0.0.1:8000** and play. Accounts and cloud saves are stored in
`growatree.db` (created automatically on first run).

## Deploy to Render (via GitHub)

The repo is already set up for Render — `render.yaml` is a Render Blueprint,
`requirements.txt` declares zero dependencies (stdlib only), and `server.py`
reads `$PORT` / `$HOST` / `$DB_PATH` the way Render expects.

**One-time setup (5 minutes):**

1. **Push this folder to GitHub** (if you haven't already):
   ```bash
   git init
   git add -A
   git commit -m "Grow a Tree"
   git branch -M main
   git remote add origin https://github.com/<you>/grow-a-tree.git
   git push -u origin main
   ```
   (Create the empty repo on github.com first — `grow-a-tree`.)
2. **Create a Render account** at https://render.com (free tier is fine).
3. In the Render dashboard click **New + → Blueprint**.
4. Connect your GitHub account, pick the `grow-a-tree` repo — Render reads
   `render.yaml` and creates the service automatically.
5. Click **Apply**. Render builds (nothing to build) and starts the game.

**What the Blueprint does:**

- Starts with `python server.py` on Render's injected `$PORT` (free plan
  included).
- Health check on `/api/health` so Render knows the game is up.
- Mounts a **1 GB persistent disk at `/data`** and points `DB_PATH` there —
  player accounts and cloud saves survive redeploys instead of being wiped.
- `autoDeploy: true` — every `git push` to `main` redeploys automatically.

**Notes**

- The database is SQLite (a single file). For a huge player base, swap
  `DB_PATH` for a managed Postgres later — the schema is a plain `users` +
  `sessions` + `saves` table.
- On the free plan the service sleeps when idle (~50s cold start on first
  visit after sleep). The `growatree.db` disk persists across sleep/wake.
- Set a custom domain under **Settings → Custom Domain** if you want one.

## Features

- **Accounts** — register / sign in / sign out, stay signed in, cloud saves per
  account (PBKDF2-hashed passwords, bearer-token sessions).
- **Guest mode** — play instantly with a device-local save, then migrate to an
  account anytime.
- **Save slots (My Trees)** — up to 4 independent trees per device/account.
  Switch between them, plant a brand-new tree in a free slot, or delete a slot.
  Guest slots live on the device, account slots in the cloud; both migrate
  together when you sign in.
- **Economy** — deliberately slow: Tree Cash unlocks at 100 m at $0.25/min and
  climbs to $25/min at 10,000 m; upgrades and species cost more, so meaningful
  choices matter more than grinding fast. **Idle income while away is a flat
  $0.20/min** (server-authoritative, capped at 8 h) — growing offline pays a
  trickle, never your full active rate.
- **Growth** — continuous growth, 7 visual growth stages, procedural branches,
  leaves, flowers, fruit, roots, knots, moss, vines, bark detail, and species-specific
  appearances (canopy, leaf shapes, per-species color). Fruit varies by species:
  acorns, maple samaras, pine cones, cherry berries, willow catkins, crystal gems
  and glowing world-tree orbs.
- **Realistic world** — vivid blue sky that slowly changes: cloud cover breathes
  over time (sunny ↔ cloudy), detailed cumulus with shaded undersides, high wispy
  cirrus, an organic irregular canopy shadow with dappled sunlight (no more
  perfect-circle shadows), and occasional airplanes that cross the sky trailing
  fading contrails.
- **Species picker** — choose your starting tree from all 7 species before planting;
  switch anytime later.
- **Water bucket cursor** — a living wooden bucket follows your pointer with a
  bobbing idle, a shadow, plank seams, twin metal bands with rivets, and water
  that **sloshes with your cursor's velocity** and drains as you pour. Tapping
  springs the bucket into a pour: a curved stream arcs from the tilted lip to
  where you aimed, droplets slide down it, and the impact erupts in a splash
  crown, ripple rings, rising mist and sparkle glints (also waters the golden
  leaf).
- **Tree Cash** — passive income unlocks at 100 m and scales with height.
- **Shop / Upgrades** — fertilizer, super fertilizer, growth potion, animal feed,
  better soil, auto-waterer, sun lamp, rain machine, cloud generator, decorations,
  and 7 unlockable tree species.
- **Animals** — birds, squirrels, butterflies, bees, woodpeckers, rabbits, foxes,
  deer, owls, fireflies, eagles and a phoenix, each with simple AI and real-world
  sizing — plus goldfish and koi that swim in the meadow pond (they never fly).
- **Vertical world** — smooth camera, free scrolling, clouds you pass through,
  changing sky with altitude.
- **Planets** — Earth is a whole world to finish first: grow past 100,000 m (the
  Kármán line) to complete it, then the cosmos opens. 7 alien worlds unlock
  progressively from 100,000 m (Elysium, Cloud Kingdom, Silver Moon, Red Mars,
  Ringed Saturn, Violet Nebula, Andromeda). Each changes the sky, stars and
  atmosphere, adds drifting motes and a visible planet (with rings on Saturn),
  and grants a growth bonus while you visit — and it grows a **weird alien
  version of your tree** (alien leaf colors/shapes, glowing fruit, alien bark).
  The whole ecosystem changes: alien terrain colors, a tinted ground/pond,
  and **alien fauna** that drift through the foreign canopy (Sky Jellies on
  Elysium, Cactus Crabs on Mars, Star Wisps on Andromeda…). The HUD chip shows
  your current world (e.g. "🌍 Earth · Giant Tree" or "🔴 Mars · Ancient Tree"),
  and the My Tree tab has a **🪐 Switch Planet** button to travel or come home.
  At 100,000 m the "Earth complete!" toast offers an "🪐 Explore worlds"
  button straight into the Planets tab. Travel is locked until Earth is
  finished; unlock worlds by growing, then travel from the Planets tab.
- **Buyable-app polish** — favicon + installable PWA manifest (add to home
  screen), a storefront shop with a rotating "Deal of the Day" banner,
  premium icon-prefixed auth forms with feature badges and a version footer,
  styled audio sliders, and a shiny-animated login card.
- **Game-feel UI** — polished like a real game: branded loading splash, glass
  gradient HUD chips with cash/level pop animations, a shimmering XP bar,
  gradient panel headers with glowing titles and decorative section rules,
  3D press-depth buttons with tap ripples, toasts with draining progress bars,
  a glowing active nav tab, and a full emerald art direction (aurora login,
  gradient logo, green-tinted panels and scrollbars).
- **Showcase visuals** — a radiant soft halo glows behind the canopy, sun god
  rays shine through the canopy in daylight, ambient pollen motes drift through
  the air, and level-ups/achievements erupt in confetti bursts with expanding
  celebration rings — the kind of moment-to-moment polish that makes the game
  feel alive and sellable.
- **Volumetric canopy** — the crown is built from dozens of sun-lit leaf
  clusters (dark back layer + puffy front layer) shaded toward the sun/moon
  with inner leaf speckles, plus rim tufts that break the silhouette into
  jagged foliage instead of a smooth blob. Individual leaves carry a midrib
  vein and specular glint, the trunk gets horizontal bark fissures, and the
  meadow has curved swaying grass blades, flower stems, and shaded rocks.
- **Screen-space bloom** — every light source (sun with a hot core, moon with
  craters, stars with cross flares, planet discs, fireflies, shooting stars,
  the golden leaf, glowing alien fruit, lightning) stamps a soft additive glow
  into a low-res buffer that's composited back with `lighter` — a real
  cinematic glow pass, scaled down automatically on low-quality mode.
- **Day/night** — sunrise/sunset, sun, moon, stars, night creatures; cycle speed
  configurable.
- **Events** — rain, wind, thunderstorms, bird migrations, butterfly swarms,
  falling leaves, shooting stars, fireflies, rainbows, golden leaves, rare animals.
- **Daily quests** — 4 fresh challenges every day (water, grow, earn, plus a random
  one), with scaling goals and cash/XP rewards; claim them from the Quests tab.
- **Disasters** — every ~10 minutes a disaster strikes for a minute (blizzard, deep
  frost, drought, gale, lightning storm, pest swarm, timber thieves) with a warning
  countdown, weather FX, slowed growth and real height loss on the worst ones.
  The Weather Ward upgrade cuts damage 20% per level, and surviving disasters earns
  the Storm Survivor achievement.
- **Progression** — levels, XP, 21 achievements, offline progress (server-side,
  capped), autosave every 10 s.
- **Audio** — procedural sound effects and generative background music (no assets).
- **Responsive** — works on desktop and mobile (wheel, drag, keyboard arrows).
- **Works on every device** — `viewport-fit=cover` with safe-area insets for
  notched phones, `dvh` fallbacks so overlays never hide under mobile browser
  chrome, a `visualViewport` listener so the game canvas always fills the
  visible screen as the URL bar collapses (with a change-guard so the canvas
  never re-clears on spurious events), a `keyboard-open` class that lifts the
  auth/modal screens above the on-screen keyboard, `touch-action` partitioning
  (canvas owns gestures, panels scroll natively), pointer events for unified
  mouse/touch/pen input, tap-ripples on coarse pointers, real PNG app icons
  (`favicon-192.png`, `favicon-512.png`, `apple-touch-icon.png` — generated by
  `tools/gen_icons.py`, no image tools needed) plus the PWA manifest, and
  DPR-capped canvas rendering with a low-quality mode for weaker phones.

## Structure

- `server.py` — HTTP server, auth, SQLite save/load, offline reward calc.
- `tools/gen_icons.py` — regenerates the PNG app icons (pure Python stdlib).
- `index.html` / `style.css` — shell and UI.
- `js/config.js` — all game data and balance (including `PLANETS`).
- `js/audio.js` — Web Audio synth.
- `js/api.js` — backend client.
- `js/render.js` — canvas renderer (sky, tree, clouds, animals, particles).
- `js/engine.js` — simulation, economy, events, camera, save/offline.
- `js/ui.js` — HUD, panels, auth, toasts, input.
- `js/main.js` — boot and game loop.
