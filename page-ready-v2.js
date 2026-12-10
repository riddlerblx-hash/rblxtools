(() => {
  if (window.RBLXToolsPageReady) return;

  const style = document.createElement("style");
  style.textContent = [
    "[data-rblx-content-pending] { position:relative; min-height:min(280px,50vh); }",
    "[data-rblx-content-pending] > :not(.rblx-page-loading) { visibility:hidden!important; opacity:0!important; pointer-events:none!important; }",
    ".rblx-page-loading { position:absolute; z-index:2; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:flex-start; gap:20px; padding-top:clamp(36px,18vh,170px); background:var(--rblx-theme-page,#0d121b); color:#c9fdf8; font:800 14px/1.4 Arial,sans-serif; text-align:center; }",
    ".rblx-page-loading span { width:48px; height:48px; box-sizing:border-box; border:4px solid #38e6e029; border-top-color:#79a4ff; border-right-color:#38e6e0; border-radius:50%; box-shadow:0 0 26px #38e6e033; animation:rblx-content-loading-spin .78s linear infinite; }",
    "@keyframes rblx-content-loading-spin { to { transform:rotate(360deg); } }",
    "@media(prefers-reduced-motion:reduce){ .rblx-page-loading span { animation:none; } }",
  ].join("\n");
  document.head.appendChild(style);

  let active = null;
  const contentHost = () => document.getElementById("rblxShellPage") || document.querySelector("body > main");

  function stop(state) {
    if (active !== state) return;
    active = null;
    clearTimeout(state.delay);
    clearTimeout(state.deadline);
    state.screen?.remove();
    state.host?.removeAttribute("data-rblx-content-pending");
    if (state.previousBusy === null) state.host?.removeAttribute("aria-busy");
    else state.host?.setAttribute("aria-busy", state.previousBusy);
  }

  function attach(state) {
    if (active !== state) return;
    const host = contentHost();
    if (!host || host === state.host) return;
    if (state.host) {
      state.host.removeAttribute("data-rblx-content-pending");
      if (state.previousBusy === null) state.host.removeAttribute("aria-busy");
      else state.host.setAttribute("aria-busy", state.previousBusy);
    }
    state.host = host;
    state.previousBusy = host.getAttribute("aria-busy");
    host.setAttribute("data-rblx-content-pending", "");
    host.setAttribute("aria-busy", "true");
    if (state.screen) host.appendChild(state.screen);
  }

  function show(state) {
    if (active !== state) return;
    attach(state);
    if (!state.host) return;
    const screen = document.createElement("div");
    screen.className = "rblx-page-loading";
    screen.setAttribute("role", "status");
    const spinner = document.createElement("span");
    spinner.setAttribute("aria-hidden", "true");
    screen.append(spinner, "Loading…");
    state.screen = screen;
    state.host.appendChild(screen);
  }

  function hold(options = {}) {
    if (!active) {
      const state = { count:0, host:null, screen:null, previousBusy:null };
      active = state;
      attach(state);
      state.timerPending = true;
      state.delay = setTimeout(() => { state.timerPending = false; show(state); }, options.immediate ? 0 : 150);
      state.deadline = setTimeout(() => stop(state), 10000);
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
          attach(state);
          if (active === state && !state.screen && state.host && !state.timerPending) show(state);
        }, { once:true });
      }
      // The shell can move parsed content into its page host after this starts.
      requestAnimationFrame(() => attach(state));
    }
    const state = active;
    state.count += 1;
    let released = false;
    return () => {
      if (released || active !== state) return;
      released = true;
      if (--state.count === 0) stop(state);
    };
  }

  function until(task) {
    const done = hold();
    Promise.resolve(task).then(done, done);
    return task;
  }

  window.RBLXToolsPageReady = { hold, until };
  for (const task of window.RBLXToolsPendingPages || []) until(task);
  delete window.RBLXToolsPendingPages;
})();
