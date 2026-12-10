(() => {
  if (window.RBLXToolsPageReady) return;

  const root = document.documentElement;
  let pending = 1;
  let finished = false;
  let screen;
  root.setAttribute("data-rblx-page-pending", "");

  const style = document.createElement("style");
  style.textContent = [
    "html[data-rblx-page-pending] body > :not(#rblx-page-loading) { opacity:0!important; visibility:hidden!important; pointer-events:none!important; }",
    "#rblx-page-loading { position:fixed; inset:0; z-index:2147483647; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:24px; margin:0; background:radial-gradient(ellipse at 82% 53%, #19151d, transparent 60%), #0d121b; color:#c9fdf8; font:800 14px/1.4 Arial,sans-serif; text-align:center; }",
    "#rblx-page-loading span { width:48px; height:48px; box-sizing:border-box; border:4px solid #38e6e029; border-top-color:#79a4ff; border-right-color:#38e6e0; border-radius:50%; box-shadow:0 0 26px #38e6e033; animation:rblx-page-loading-spin .78s linear infinite; }",
    "@keyframes rblx-page-loading-spin { to { transform:rotate(360deg); } }",
    "@media (prefers-reduced-motion:reduce) { #rblx-page-loading span { animation:none; } }",
  ].join("\n");
  document.head.appendChild(style);

  function showLoading() {
    if (finished) return;
    if (!document.body) {
      requestAnimationFrame(showLoading);
      return;
    }
    screen = document.createElement("div");
    screen.id = "rblx-page-loading";
    screen.setAttribute("role", "status");
    const spinner = document.createElement("span");
    spinner.setAttribute("aria-hidden", "true");
    screen.append(spinner, "Loading…");
    document.body.appendChild(screen);
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(delay);
    clearTimeout(deadline);
    root.removeAttribute("data-rblx-page-pending");
    screen?.remove();
  }

  function release() {
    if (!finished && --pending === 0) finish();
  }

  window.RBLXToolsPageReady = {
    hold() {
      if (finished) return () => {};
      pending += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        release();
      };
    },
    until(task) {
      const done = this.hold();
      Promise.resolve(task).then(done, done);
      return task;
    },
  };

  const delay = setTimeout(showLoading, 150);
  const deadline = setTimeout(finish, 10000);
  const documentReady = () => requestAnimationFrame(release);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", documentReady, { once:true });
  } else {
    documentReady();
  }
})();
