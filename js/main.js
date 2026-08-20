/* =========================================================
   Grow a Tree — boot
   ========================================================= */
(function () {
  "use strict";

  const canvas = document.getElementById("game");
  window.Renderer.init(canvas);
  window.UI.init();

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const G = window.G;
    if (G.running && G.state) {
      window.Engine.update(dt);
      window.Renderer.update(dt, G);
      window.Renderer.draw(G);
      window.UI.update(dt);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // keyboard scrolling
  window.addEventListener("keydown", (e) => {
    const G = window.G;
    if (!G.running || !G.state) return;
    if (e.key === "ArrowUp") { e.preventDefault(); G.hasScrolled = true; window.Engine.scrollBy(10); }
    else if (e.key === "ArrowDown") { e.preventDefault(); G.hasScrolled = true; window.Engine.scrollBy(-10); }
  });

  // save on exit / tab switch
  window.addEventListener("beforeunload", () => {
    const G = window.G;
    if (!G.state) return;
    try { localStorage.setItem("growatree_last_backup", JSON.stringify(window.Engine.serialize())); } catch (e) { /* ignore */ }
    window.Engine.save();
  });
  document.addEventListener("visibilitychange", () => {
    const G = window.G;
    if (document.hidden && G.state) window.Engine.save();
  });

  window.UI.boot();
})();
