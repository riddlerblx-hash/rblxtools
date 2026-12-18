(() => {
  if (window.RBLXToolsPageReady) return;

  const style = document.createElement("style");
  style.textContent = [
    "[data-rblx-content-pending] { min-height:min(280px,50vh); }",
    "[data-rblx-content-pending] > * { visibility:hidden!important; opacity:0!important; pointer-events:none!important; }",
    ".rblx-page-loading { position:fixed; z-index:25; transform:translate(-50%,-50%); display:flex; flex-direction:column; align-items:center; gap:20px; color:#c9fdf8; font:800 14px/1.4 Arial,sans-serif; text-align:center; pointer-events:none; }",
    ".rblx-page-loading span { width:48px; height:48px; box-sizing:border-box; border:4px solid #38e6e029; border-top-color:#79a4ff; border-right-color:#38e6e0; border-radius:50%; box-shadow:0 0 26px #38e6e033; animation:rblx-content-loading-spin .78s linear infinite; }",
    "@keyframes rblx-content-loading-spin { to { transform:rotate(360deg); } }",
    "@media(prefers-reduced-motion:reduce){ .rblx-page-loading span { animation:none; } }",
  ].join("\n");
  document.head.appendChild(style);

  let active = null;
  const contentHost = () => document.getElementById("rblxShellPage") || document.querySelector("body > main");

  function restoreHost(state) {
    if (!state.host) return;
    state.host.removeAttribute("data-rblx-content-pending");
    if (state.previousBusy === null) state.host.removeAttribute("aria-busy");
    else state.host.setAttribute("aria-busy", state.previousBusy);
  }

  function stop(state) {
    if (active !== state) return;
    active = null;
    clearTimeout(state.delay);
    clearTimeout(state.deadline);
    state.cancelImages?.();
    if (state.position) {
      window.removeEventListener("resize", state.position);
      window.removeEventListener("scroll", state.position, true);
    }
    state.screen?.remove();
    restoreHost(state);
    state.waiters.forEach((resolve) => resolve());
  }

  function attach(state) {
    if (active !== state) return;
    const host = contentHost();
    if (!host || host === state.host) return;
    restoreHost(state);
    state.host = host;
    state.previousBusy = host.getAttribute("aria-busy");
    host.setAttribute("data-rblx-content-pending", "");
    host.setAttribute("aria-busy", "true");
  }

  function show(state) {
    if (active !== state || state.screen) return;
    attach(state);
    if (!state.host || !document.body) return;

    const screen = document.createElement("div");
    screen.className = "rblx-page-loading";
    screen.setAttribute("data-rblx-shell-overlay", "true");
    screen.setAttribute("role", "status");
    const spinner = document.createElement("span");
    spinner.setAttribute("aria-hidden", "true");
    screen.append(spinner, "Loading…");
    state.screen = screen;
    state.position = () => {
      const { left, right } = state.host.getBoundingClientRect();
      const visibleLeft = Math.max(0, left);
      const visibleRight = Math.min(window.innerWidth, right);
      const headerBottom = document.querySelector(".rblx-shell-header")?.getBoundingClientRect().bottom || 0;
      const top = Math.min(window.innerHeight, Math.max(0, headerBottom));
      screen.style.left = (visibleRight > visibleLeft ? (visibleLeft + visibleRight) / 2 : window.innerWidth / 2) + "px";
      screen.style.top = (top + window.innerHeight) / 2 + "px";
    };
    document.body.appendChild(screen);
    state.position();
    window.addEventListener("resize", state.position);
    window.addEventListener("scroll", state.position, { capture:true, passive:true });
  }

  function reveal(state) {
    if (state.revealing) return;
    state.revealing = true;
    const afterLayout = () => requestAnimationFrame(() => {
      state.revealing = false;
      if (active !== state || state.count !== 0) return;
      const generation = state.generation;
      attach(state);
      const images = [...(state.host?.querySelectorAll("img:not([hidden])") || [])].filter((img) => {
        if (img.complete || !(img.currentSrc || img.getAttribute("src") || img.getAttribute("srcset"))) return false;
        const { width, height, top, bottom, left, right } = img.getBoundingClientRect();
        return width > 0 && height > 0 && top < window.innerHeight && bottom > 0 && left < window.innerWidth && right > 0;
      });
      if (!images.length) {
        stop(state);
        return;
      }
      const pendingImages = new AbortController();
      // A slow individual cover should not hold the whole catalog behind the spinner.
      const timer = setTimeout(() => pendingImages.abort(), state.host?.querySelector("#aiAssetsGrid") ? 180 : 1500);
      state.cancelImages = () => {
        clearTimeout(timer);
        pendingImages.abort();
      };
      const { signal } = pendingImages;
      const imageTasks = images.map((img) => new Promise((resolve) => {
        const done = () => {
          img.removeEventListener("load", done);
          img.removeEventListener("error", done);
          signal.removeEventListener("abort", done);
          resolve();
        };
        img.addEventListener("load", done, { once:true });
        img.addEventListener("error", done, { once:true });
        signal.addEventListener("abort", done, { once:true });
        if (img.loading === "lazy") img.loading = "eager";
        if (img.complete) done();
      }));
      Promise.all(imageTasks).then(() => {
        clearTimeout(timer);
        if (active === state && state.count === 0 && state.generation === generation) stop(state);
      });
    });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", afterLayout, { once:true });
    else afterLayout();
  }

  function hold(options = {}) {
    if (!active) {
      const state = { count:0, generation:0, waiters:[], host:null, screen:null, previousBusy:null };
      active = state;
      attach(state);
      state.timerPending = true;
      state.delay = setTimeout(() => { state.timerPending = false; show(state); }, options.immediate ? 0 : 150);
      state.deadline = setTimeout(() => stop(state), 10000);
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
          attach(state);
          if (!state.timerPending) show(state);
        }, { once:true });
      }
      requestAnimationFrame(() => attach(state));
    }
    const state = active;
    state.generation += 1;
    state.cancelImages?.();
    state.cancelImages = null;
    state.count += 1;
    let released = false;
    return () => {
      if (released || active !== state) return;
      released = true;
      if (--state.count === 0) reveal(state);
    };
  }

  function until(task) {
    const done = hold();
    Promise.resolve(task).then(done, done);
    return task;
  }

  function whenReady() {
    return active ? new Promise((resolve) => active.waiters.push(resolve)) : Promise.resolve();
  }

  window.RBLXToolsPageReady = { hold, until, whenReady };
  for (const task of window.RBLXToolsPendingPages || []) until(task);
  delete window.RBLXToolsPendingPages;

  // Pages with no explicit loading task still get the same spinner on slow
  // document loads. Fast pages do not acquire a hold or wait for images.
  if (document.readyState === "loading") {
    let release;
    const slowDocument = setTimeout(() => {
      if (!active && document.readyState === "loading" && contentHost()) {
        release = hold({ immediate: true });
      }
    }, 180);
    document.addEventListener("DOMContentLoaded", () => {
      clearTimeout(slowDocument);
      release?.();
    }, { once: true });
  }
})();
