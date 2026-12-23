(function () {
  if (window.__rblxShellReady) return;
  window.__rblxShellReady = true;

  // Use the same reaction states for server-rendered and dynamically inserted buttons.
  var reactionStyle = document.createElement("style");
  var likeControls = '[data-ugc-feedback="like"],[data-feedback="like"],[data-member-reaction="like"],[data-vote="like"],[data-ugc-vote="like"],[data-community-comment-vote="like"],[data-comment-reaction="heart"],[data-community-like],[data-community-card-like],[data-asset-card-like],[data-chat-action="heart"],[data-community-comment-action="heart"],.vote-button[data-vote="true"]';
  var dislikeControls = '[data-ugc-feedback="dislike"],[data-feedback="dislike"],[data-member-reaction="dislike"],[data-vote="dislike"],[data-ugc-vote="dislike"],[data-community-comment-vote="dislike"],[data-comment-reaction="x"],[data-comment-reaction="dislike"],.vote-button[data-vote="false"]';
  var reactionControl = 'button:is(' + likeControls + ',' + dislikeControls + ')';
  reactionStyle.textContent = [
    '@layer rblxReactions {',
    'button:is(' + likeControls + '){--reaction-rgb:255,97,179}',
    'button:is(' + dislikeControls + '){--reaction-rgb:255,65,74}',
    reactionControl + ':is(.is-active,.is-selected,[aria-pressed="true"]){background:rgba(var(--reaction-rgb),.22)!important;color:rgb(var(--reaction-rgb))!important;box-shadow:inset 0 0 0 1px rgba(var(--reaction-rgb),.65)!important;border-color:rgba(var(--reaction-rgb),.75)!important}',
    reactionControl + ':is(.is-active,.is-selected,[aria-pressed="true"]) :is(span,b,svg){color:inherit!important}',
    '@media (hover:hover) {',
    reactionControl + ':enabled:hover{background:rgba(var(--reaction-rgb),.19)!important;color:rgb(var(--reaction-rgb))!important;border-color:transparent!important;box-shadow:inset 0 0 0 1px rgba(var(--reaction-rgb),.56)!important}',
    reactionControl + ':enabled:hover :is(span,b,svg){color:inherit!important}',
    'button:is([data-community-share],[data-share], [data-share-page],.share-btn,.share-copy-btn):enabled:hover{background:rgba(74,221,128,.19)!important;color:#88f2a6!important;border-color:rgba(74,221,128,.66)!important;box-shadow:0 0 0 1px rgba(74,221,128,.12)!important}',
    'button:is([data-tip],.ai-post-button.tip,#aiAssetsTipForm button[type="submit"]):enabled:hover{background:rgba(255,196,63,.19)!important;color:#ffe293!important;border-color:rgba(255,196,63,.68)!important;box-shadow:0 0 0 1px rgba(255,196,63,.15)!important}',
    '}}'
  ].join('\n');
  document.head.appendChild(reactionStyle);

  // Normalize legacy reaction glyphs on dynamic cards without replacing their handlers or counts.
  function initializeActionIcons() {
    var sharing = 'button[data-share="true"],button[data-community-share="true"],button[data-share-asset],button[data-share-post]';
    var selectors = 'button:is(' + dislikeControls + '),.member-reaction.is-dislike,' + sharing;
    function makeIcon(kind) {
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("focusable", "false");
      svg.classList.add("rblx-action-icon");
      svg.dataset.rblxActionIcon = kind;
      var paths = kind === "dislike"
        ? ["M8 14h-4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h4z", "M8 3h10a2 2 0 0 1 1.9 1.4l2.1 7a2 2 0 0 1-1.9 2.6h-6l1 4a3 3 0 0 1-.8 2.8L13 22l-5-8"]
        : ["M21 11 14 4v5C7 9 3 13 3 20c3-4 7-6 11-6v5z"];
      paths.forEach(function (d) {
        var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("d", d);
        svg.appendChild(p);
      });
      return svg;
    }
    function normalize(control) {
      var share = control.matches(sharing);
      var kind = share ? "share" : "dislike";
      if (control.querySelector('[data-rblx-action-icon="' + kind + '"]')) return;
      // Existing label/count children are left intact except for the old symbol.
      Array.from(control.childNodes).forEach(function (node) {
        if (node.nodeType === 3) {
          node.textContent = share
            ? node.textContent.replace(/(?:[↗➦➜→]|\bshare\b)/gi, "")
            : node.textContent.replace(/(?:[×✕✖♧☹👎]|\bdislike\b)/gi, "");
          if (!node.textContent.trim()) node.remove();
        } else if (node.nodeType === 1 && (node.matches("svg") || (node.matches("span,i") && /^(?:[×✕✖♧☹👎↗➦➜→]|(?:dislike|share))$/i.test(node.textContent.trim())))) {
          node.remove();
        }
      });
      control.prepend(makeIcon(kind));
      if (!control.getAttribute("aria-label")) control.setAttribute("aria-label", share ? "Share" : "Dislike");
      if (!control.title) control.title = share ? "Share" : "Dislike";
    }
    function scan(root) {
      if (root?.nodeType !== 1) return;
      if (root.matches(selectors)) normalize(root);
      root.querySelectorAll(selectors).forEach(normalize);
    }
    scan(document.body);
    new MutationObserver(function (records) {
      records.forEach(function (record) {
        if (record.target.nodeType === 1 && record.target.matches(selectors)) normalize(record.target);
        record.addedNodes.forEach(scan);
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  window.RBLXToolsToast = {
    show: function (message, type) {
      if (!message || !document.body) return;
      var toast = document.getElementById("rblxSiteToast");
      if (!toast) {
        toast = document.createElement("div");
        toast.id = "rblxSiteToast";
        toast.className = "rblx-site-toast";
        toast.dataset.rblxShellOverlay = "true";
        document.body.appendChild(toast);
      }
      var tone = type === "success" || type === "info" || type === "warning" ? type : "error";
      toast.className = "rblx-site-toast is-" + tone + " is-visible";
      toast.setAttribute("role", tone === "error" ? "alert" : "status");
      toast.setAttribute("aria-atomic", "true");
      toast.textContent = String(message);
      clearTimeout(this.timer);
      this.timer = setTimeout(function () { toast.classList.remove("is-visible"); }, 5000);
    },
    showResult: function (element, message, tone) {
      if (!message || (tone !== "error" && tone !== "success")) return false;
      if (element) element.textContent = "";
      this.show(message, tone);
      return true;
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initializeActionIcons, { once: true });
  else initializeActionIcons();

  // Keep the streak actions distinct even under member theme overrides.
  var streakActions = document.createElement("style");
  streakActions.textContent = [
    '@layer streakActions {',
    '#rblxDailyStreakRestore { background:#147345!important; border-color:#48d98a!important; color:white!important }',
    '#rblxDailyStreakRestart { background:#af293b!important; border-color:#ff7888!important; color:white!important }',
    ':is(#rblxDailyStreakRestore,#rblxDailyStreakRestart):enabled:hover { filter:brightness(1.1) }',
    '}'
  ].join('\n');
  document.head.appendChild(streakActions);

  var licenseIcon = '<svg aria-hidden="true" width="26" height="16" viewBox="0 0 28 16" style="display:inline-block;vertical-align:middle;flex:none;margin-right:5px;color:var(--rblx-license-color,#ffd26a)" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M14 8C10 3 9 2 6.5 2C0 2 0 14 6.5 14C11 14 17 2 21.5 2C28 2 28 14 21.5 14C19 14 18 13 14 8Z"/></svg>';
  // One full-size viewer per batch. Both pages use the same upload order and controls.
  window.RBLXBatchViewer = function (host, selected, entries, select, versions) {
    var previous = host.querySelector('.rblx-batch-nav');
    var items = versions || (selected && selected.batchId ? entries.filter(function (item) {
      return item.batchId === selected.batchId && item.creatorId === selected.creatorId;
    }).sort(function (a,b) { return a.batchIndex - b.batchIndex; }) : []);
    var index = items.findIndex(function (item) { return item.id === selected.id; });
    if (items.length < 2 || index < 0) { if (previous) previous.remove(); return; }
    if (!document.getElementById('rblxBatchStyles')) {
      var style = document.createElement('style');
      style.id = 'rblxBatchStyles';
      style.textContent = [
        '.rblx-batch-nav{position:absolute;z-index:15;top:16px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:5px;padding:4px;border:1px solid #ffffff38;background:#091323e8;color:white;box-shadow:0 6px 22px #0004;border-radius:25px;backdrop-filter:blur(12px);pointer-events:auto}',
        '.rblx-batch-nav button{display:grid;place-items:center;background:#ffffff0c;color:white;border:0;border-radius:50%;cursor:pointer;width:38px;height:38px;padding:0;font:24px/1 Arial}',
        '.rblx-batch-nav button:is(:hover,:focus-visible){background:color-mix(in srgb,var(--rblx-theme-accent-2,#65b9ff) 30%,transparent);outline:1px solid var(--rblx-theme-accent-2,#65b9ff)}',
        '.rblx-batch-nav output{font:700 13px/1.2 system-ui;font-variant-numeric:tabular-nums;min-width:48px;text-align:center;white-space:nowrap}',
        '@media(max-width:720px){.ai-model-stage .rblx-batch-nav{left:auto;right:10px;transform:none;top:10px}.ugc-result .rblx-batch-nav{top:62px}}'
      ].join('');
      document.head.appendChild(style);
    }
    var nav = previous || document.createElement('nav');
    if (!previous) {
      nav.className = 'rblx-batch-nav';
      nav.innerHTML = '<button type="button" aria-label="Previous model" data-step="-1">‹</button><output aria-live="polite"></output><button type="button" aria-label="Next model" data-step="1">›</button>';
      host.appendChild(nav);
    }
    nav.setAttribute('aria-label', versions ? 'Regenerated versions' : 'Models in this batch');
    nav.querySelector('output').textContent = (versions ? 'Version ' : '') + (index + 1) + ' / ' + items.length;
    function move(step) { select(items[(index + step + items.length) % items.length]); }
    nav.onclick = function (event) {
      var button = event.target.closest('button[data-step]');
      if (button) move(Number(button.dataset.step));
    };
    nav.onkeydown = function (event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    };
  };

  var API_BASE = window.location.origin;
  var BRAND_LOGO_URL = "/assets/rblxtools-logo.png";
  var THEME_LOGO_URLS = {
    aurora: "/assets/site%20themes/aurora.png",
    cherry: "/assets/site%20themes/cherry%20blossom.png",
    cotton: "/assets/site%20themes/cotton%20candy.png",
    ember: "/assets/site%20themes/ember.png",
    midnight: "/assets/site%20themes/midnight%20violet.png"
  };
  // Theme switches should feel instant on the first use too. Warm the browser
  // cache for every small header mark as soon as the shared shell loads.
  function preloadThemeLogos() {
    var urls = [BRAND_LOGO_URL].concat(Object.keys(THEME_LOGO_URLS).map(function (key) { return THEME_LOGO_URLS[key]; }));
    urls.forEach(function (url) {
      if (document.querySelector('link[data-rblx-theme-logo-preload][href="' + url + '"]')) return;
      var preload = document.createElement("link");
      preload.rel = "preload";
      preload.as = "image";
      preload.href = url;
      preload.setAttribute("data-rblx-theme-logo-preload", "");
      document.head.appendChild(preload);
    });
  }
  preloadThemeLogos();
  var GOOGLE_ANALYTICS_ID = "G-Z6QK1TBNFQ";
  var TOKEN_KEY = "rblxtools_auth_token";
  var ACTIVE_SESSION_TOKEN_KEY = "rblxtools_active_session_token";
  var USER_KEY = "rblxtools_auth_user";
  var SITE_THEME_KEY = "rblxtools_site_theme_v1";
  var SITE_THEME_PRESETS = {
    original: { label: "RBLXTools", accent: "#62adff", accent2: "#72fff5", glow: "rgba(75, 153, 255, .20)", page: "#0d111c", surface: "#101d35", surface2: "#091321", tint: .14 },
    cherry: { label: "Cherry Blossom", accent: "#ff78b5", accent2: "#ffd0e4", glow: "rgba(255, 92, 164, .18)", page: "#1a1019", surface: "#2a1627", surface2: "#150d18", tint: .19 },
    cotton: { label: "Cotton Candy", accent: "#ff8bca", accent2: "#79d9ff", glow: "rgba(123, 208, 255, .16)", page: "#151524", surface: "#25223e", surface2: "#101624", tint: .19 },
    aurora: { label: "Aurora", accent: "#76f0be", accent2: "#9b8cff", glow: "rgba(81, 233, 174, .16)", page: "#0d1a1c", surface: "#153332", surface2: "#10152b", tint: .18 },
    ember: { label: "Ember", accent: "#ff9b5e", accent2: "#ffdb75", glow: "rgba(255, 111, 56, .16)", page: "#1c130e", surface: "#392418", surface2: "#18100d", tint: .19 },
    midnight: { label: "Midnight Violet", accent: "#a78bfa", accent2: "#6ecbff", glow: "rgba(130, 98, 255, .16)", page: "#151126", surface: "#2a1e46", surface2: "#10152d", tint: .18 }
  };
  function readSiteTheme() {
    try { var saved = JSON.parse(localStorage.getItem(SITE_THEME_KEY) || "{}"); return saved && typeof saved === "object" ? saved : {}; } catch (_error) { return {}; }
  }
  function getThemeLogoUrl(theme) {
    var preset = String(theme && theme.preset || "original").toLowerCase();
    return THEME_LOGO_URLS[preset] || BRAND_LOGO_URL;
  }
  function updateThemeLogo(theme) {
    var logoUrl = getThemeLogoUrl(theme);
    document.querySelectorAll(".rblx-shell-brand-mark img, .rblx-shell-footer-logo img").forEach(function (image) {
      if (image.getAttribute("src") !== logoUrl) image.setAttribute("src", logoUrl);
    });
    var favicon = document.querySelector('link[rel="icon"]');
    if (favicon) favicon.href = logoUrl;
  }
  function installSiteThemeCascade() {
    if (document.getElementById("rblxSiteThemeCascade")) return;
    var style = document.createElement("style");
    style.id = "rblxSiteThemeCascade";
    // This is appended at runtime, after individual legacy page styles, so a
    // preset reliably reaches old tools, home cards, and shell overlays too.
    style.textContent = 'html[data-rblx-theme]:not([data-rblx-theme="original"]) body{background-color:var(--rblx-theme-page)!important;background-image:radial-gradient(940px 690px at -8% -12%,color-mix(in srgb,var(--rblx-theme-accent) var(--rblx-theme-tint),transparent),transparent 68%),radial-gradient(850px 660px at 108% 0,color-mix(in srgb,var(--rblx-theme-accent-2) var(--rblx-theme-tint),transparent),transparent 68%),linear-gradient(145deg,var(--rblx-theme-page),var(--rblx-theme-surface-2) 58%,var(--rblx-theme-page))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-home-page :is(.home-card,.tool-card,.faq-card,.faq-item,.social-card):not(.plus-card,.rblx-membership-promo,.rblx-pro-promo){border-color:color-mix(in srgb,var(--rblx-theme-accent) 37%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 92%,rgba(5,8,15,.95)),color-mix(in srgb,var(--rblx-theme-surface-2) 94%,rgba(5,8,15,.98)))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(.tool-card,.showcase-card,.share-card,.rblx-tool-stats-panel,.ugc-panel,.ugc-history-item):not(.plus-card,.rblx-membership-promo,.rblx-pro-promo,.plan-card,.subscription-card){border-color:color-mix(in srgb,var(--rblx-theme-accent) 37%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 92%,rgba(5,8,15,.95)),color-mix(in srgb,var(--rblx-theme-surface-2) 94%,rgba(5,8,15,.98)))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-header,.rblx-shell-left,.rblx-shell-right){border-color:color-mix(in srgb,var(--rblx-theme-accent) 28%,rgba(255,255,255,.08))!important;background:radial-gradient(circle at 95% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 12%,transparent),transparent 34%),linear-gradient(180deg,color-mix(in srgb,var(--rblx-theme-surface) 92%,#05080e),color-mix(in srgb,var(--rblx-theme-surface-2) 94%,#05080e))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-daily-streak-modal,.rblx-daily-claim-modal,.rblx-shell-profile-modal,.rblx-shell-auth-modal,.rblx-shell-support-modal,.rblx-shell-checkout-modal,.rblx-shell-retention-modal,.rblx-shell-reward-modal){border-color:color-mix(in srgb,var(--rblx-theme-accent) 72%,rgba(255,255,255,.20))!important;background:radial-gradient(circle at 88% 8%,color-mix(in srgb,var(--rblx-theme-accent-2) 18%,transparent),transparent 31%),radial-gradient(circle at 10% 92%,color-mix(in srgb,var(--rblx-theme-accent) 15%,transparent),transparent 36%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2) 76%)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-daily-streak-card{border-color:color-mix(in srgb,var(--rblx-theme-accent) 23%,rgba(255,255,255,.10))!important;background:linear-gradient(155deg,color-mix(in srgb,var(--rblx-theme-surface) 80%,#080b11),color-mix(in srgb,var(--rblx-theme-surface-2) 90%,#05070c))!important}';
    // The remaining rules target the old standalone tool markup. Those pages
    // still carry inline legacy colours, so this deliberately comes last.
    style.textContent += 'html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .rblx-title:not(.tool-card-title) span:last-child,html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .promo-card h2 span:last-child,html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .hero-title .accent{color:var(--rblx-theme-accent-2)!important;-webkit-text-fill-color:var(--rblx-theme-accent-2)!important;text-shadow:0 8px 22px color-mix(in srgb,var(--rblx-theme-accent-2) 20%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(.tutorial-video-box,.video-box){border-color:color-mix(in srgb,var(--rblx-theme-accent) 38%,rgba(255,255,255,.14))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 78%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 88%,#030508))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .tutorial-video-cover__icon{background:linear-gradient(180deg,var(--rblx-theme-accent-2),var(--rblx-theme-accent))!important;box-shadow:0 14px 30px color-mix(in srgb,var(--rblx-theme-accent) 32%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(.showcase-card .logo-preview,.showcase-card .logo-tag,.showcase-card .mini-btn,.showcase-card .showcase-progress){border-color:color-mix(in srgb,var(--rblx-theme-accent) 42%,rgba(255,255,255,.15))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 78%,var(--rblx-theme-accent)),color-mix(in srgb,var(--rblx-theme-surface-2) 88%,#05070c))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .showcase-card .showcase-progress span{background:linear-gradient(90deg,var(--rblx-theme-accent),var(--rblx-theme-accent-2))!important;box-shadow:0 0 16px color-mix(in srgb,var(--rblx-theme-accent-2) 40%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-footer,.rblx-shell-footer-group,.rblx-shell-chat-card,.rblx-shell-chat-message,.rblx-shell-chat-compose,.rblx-shell-notification-panel,.rblx-shell-notification-item,.rblx-shell-admin-preview-panel,.rblx-shell-admin-window-shell){border-color:color-mix(in srgb,var(--rblx-theme-accent) 31%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 93%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 96%,#040609))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-header-search,.rblx-shell-streak-trigger,.rblx-shell-notification-trigger,.rblx-shell-toggle,.rblx-shell-admin-preview summary,.rblx-shell-chat-compose input){border-color:color-mix(in srgb,var(--rblx-theme-accent) 48%,rgba(255,255,255,.14))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 88%,var(--rblx-theme-accent)),color-mix(in srgb,var(--rblx-theme-surface-2) 96%,#040609))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-chat-compose button:not(.rblx-shell-chat-admin-button),.rblx-shell-notification-head button,.rblx-shell-admin-preview-panel button){border-color:color-mix(in srgb,var(--rblx-theme-accent) 52%,rgba(255,255,255,.16))!important;color:var(--rblx-theme-accent-2)!important;background:color-mix(in srgb,var(--rblx-theme-accent) 12%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-notification-item.is-unread{background:linear-gradient(100deg,color-mix(in srgb,var(--rblx-theme-accent) 22%,transparent),color-mix(in srgb,var(--rblx-theme-accent-2) 7%,transparent))!important;border-color:color-mix(in srgb,var(--rblx-theme-accent) 48%,rgba(255,255,255,.12))!important}html[data-rblx-theme] :is(.rblx-shell-mini-banner,.rblx-shell-mini-banner *){filter:none!important}';
    style.textContent += 'html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(.card,.rblx-ugc-stack-card):not(.plus-card,.rblx-membership-promo,.rblx-pro-promo,.plan-card,.subscription-card){border-color:color-mix(in srgb,var(--rblx-theme-accent) 37%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 91%,rgba(5,8,15,.95)),color-mix(in srgb,var(--rblx-theme-surface-2) 94%,rgba(5,8,15,.98)))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page #roblox-ugc-title span:last-child,html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(.rblx-page-title,.rblx-title):not(.tool-card-title) span:last-child{color:var(--rblx-theme-accent-2)!important;-webkit-text-fill-color:var(--rblx-theme-accent-2)!important;text-shadow:0 8px 22px color-mix(in srgb,var(--rblx-theme-accent-2) 20%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .ugc-cube div{background:color-mix(in srgb,var(--rblx-theme-accent) 82%,#120908)!important;border-color:color-mix(in srgb,var(--rblx-theme-accent-2) 35%,rgba(255,255,255,.18))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .ugc-cube .right,html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .ugc-cube .bottom{background:color-mix(in srgb,var(--rblx-theme-accent) 58%,#08070a)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .ugc-cube .left,html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page .ugc-cube .top{background:color-mix(in srgb,var(--rblx-theme-accent-2) 72%,var(--rblx-theme-accent))!important}';
    style.textContent += 'html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-site-settings-page{background:radial-gradient(circle at 18% 6%,color-mix(in srgb,var(--rblx-theme-accent) var(--rblx-theme-tint),transparent),transparent 28%),linear-gradient(145deg,var(--rblx-theme-page),var(--rblx-theme-surface-2) 55%,var(--rblx-theme-page))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .site-settings :is(.site-settings-panel,.custom-field input,.site-settings-actions button:not(.primary)){border-color:color-mix(in srgb,var(--rblx-theme-accent) 38%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 92%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 95%,#040609))!important}html[data-rblx-theme] .site-settings .theme-option{border-color:color-mix(in srgb,var(--theme-a) 55%,rgba(255,255,255,.16))!important;background:linear-gradient(145deg,var(--theme-bg-1),var(--theme-bg-2))!important;color:#f2f7ff!important}html[data-rblx-theme] .site-settings .theme-option :is(strong,small){color:#f2f7ff!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-panel-tabs{border-color:color-mix(in srgb,var(--rblx-theme-accent) 36%,rgba(255,255,255,.12))!important;background:color-mix(in srgb,var(--rblx-theme-surface-2) 92%,#040609)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-panel-tabs button{color:#f5f7fb!important;background:transparent!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-panel-tabs button.is-active{background:linear-gradient(135deg,color-mix(in srgb,var(--rblx-theme-accent) 28%,transparent),color-mix(in srgb,var(--rblx-theme-accent-2) 15%,transparent))!important;box-shadow:inset 0 -2px var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(.search,.saved,.panel,.ratings,.post-card,.game,.guide-top,.codes-panel,.wheel-hero,.wheel-panel,.wheel-prizes,.wheel-modal-card,.wheel-all-rarity,.overview-frame,.acct-profile-header,.acct-block,.acct-pill-card,.acct-input,.acct-textarea){border-color:color-mix(in srgb,var(--rblx-theme-accent) 34%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 92%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 95%,#040609))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(.cover,.cover-fallback,.wheel-disc:after){background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 72%,var(--rblx-theme-accent)),color-mix(in srgb,var(--rblx-theme-surface-2) 92%,#040609))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(.wheel-primary,.wheel-secondary,.wheel-view-all,.wheel-modal-actions button,.wheel-win-close){border-color:color-mix(in srgb,var(--rblx-theme-accent) 58%,rgba(255,255,255,.15))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 13%,transparent)!important;color:#f8fbff!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-page :is(p a,.note a,.back,.official,.login-required a){border:0!important;border-radius:0!important;color:var(--rblx-theme-accent-2)!important;background:transparent!important;box-shadow:none!important;text-decoration:underline!important;text-decoration-color:color-mix(in srgb,var(--rblx-theme-accent-2) 65%,transparent)!important;text-underline-offset:3px!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-header-token-balance small,.rblx-shell-referral-balance small,.rblx-shell-profile-card:not(.is-plus,.is-pro) .rblx-shell-profile-card-subtitle){color:#f5f7fb!important}';
    // Membership identity remains a benefit, never a user-selected theme.
    style.textContent += '#rbtools-account-overview .acct-card.is-plus .acct-profile-header{border-color:rgba(219,231,248,.68)!important;background:linear-gradient(125deg,rgba(25,36,56,.97),rgba(131,151,181,.5) 48%,rgba(22,31,48,.97))!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.36),0 18px 36px rgba(114,139,178,.25)!important}#rbtools-account-overview .acct-card.is-pro .acct-profile-header{border-color:rgba(255,199,71,.66)!important;background:linear-gradient(130deg,rgba(33,27,16,.96),rgba(116,78,20,.52) 47%,rgba(25,22,16,.96))!important;box-shadow:inset 0 1px 0 rgba(255,237,176,.28),0 18px 36px rgba(56,34,4,.34)!important}';
    style.textContent += 'html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-profile-menu-panel,.rblx-header-menu>div,.rblx-shell-token-bonus-popover,.rblx-header-search-results){border-color:color-mix(in srgb,var(--rblx-theme-accent) 42%,rgba(255,255,255,.14))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 95%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 97%,#040609))!important;box-shadow:0 20px 44px rgba(0,0,0,.34)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-profile-menu-item,.rblx-header-menu>div a,.rblx-header-search-results a){color:#f4f7fb!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-profile-menu-item:hover,.rblx-header-menu>div a:hover,.rblx-header-search-results a:hover){background:color-mix(in srgb,var(--rblx-theme-accent) 14%,transparent)!important;color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-chat-compose button:not(.rblx-shell-chat-admin-button),.rblx-shell-toggle){color:var(--rblx-theme-accent-2)!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-toggle svg{stroke:currentColor!important;fill:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) *{scrollbar-color:var(--rblx-theme-accent) color-mix(in srgb,var(--rblx-theme-surface-2) 90%,#030507)}html[data-rblx-theme]:not([data-rblx-theme="original"]) ::-webkit-scrollbar-track{background:color-mix(in srgb,var(--rblx-theme-surface-2) 90%,#030507)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) ::-webkit-scrollbar-thumb{background:linear-gradient(var(--rblx-theme-accent-2),var(--rblx-theme-accent))!important;border-color:var(--rblx-theme-surface-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-panel,.acct-block,.acct-pill-card,.acct-dropzone,.acct-input,.acct-textarea,.acct-tabs,.acct-tab,.acct-modal-card,.acct-stripe-element,.acct-billing-panel,.acct-billing-history,.acct-bot-dashboard,.acct-bot-setup-gate,.acct-bot-metrics div,.acct-bot-info-popover){border-color:color-mix(in srgb,var(--rblx-theme-accent) 36%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 93%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 96%,#040609))!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-tab.is-active,.acct-profile-edit,.acct-bot-info){border-color:color-mix(in srgb,var(--rblx-theme-accent) 55%,rgba(255,255,255,.16))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 14%,transparent)!important;color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme] .rblx-shell-mini-banner-plus{border-color:rgba(226,235,247,.58)!important;background:linear-gradient(135deg,#273545,#101925 52%,#334557)!important;color:#f5f9ff!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.46),0 8px 20px rgba(154,176,201,.16)!important}html[data-rblx-theme] .rblx-shell-mini-banner-pro{border-color:rgba(255,215,119,.7)!important;background:linear-gradient(135deg,#624810,#241a06 52%,#765713)!important;color:#fff6d5!important;box-shadow:inset 0 1px 0 rgba(255,245,191,.48),0 8px 20px rgba(216,159,33,.2)!important}html[data-rblx-theme] .rblx-shell-mini-banner-plus span{color:#f5f9ff!important}html[data-rblx-theme] .rblx-shell-mini-banner-pro span{color:#ffe7a0!important}';
    style.textContent += 'html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview .acct-card{border-color:color-mix(in srgb,var(--rblx-theme-accent) 36%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 93%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 96%,#040609))!important}';
    // Legacy pages ship their own blue/red palettes.  This final layer keeps
    // their layout and product-specific states while routing neutral UI
    // surfaces, controls, and emphasis through the selected site theme.
    style.textContent += [
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.page-root)::before,html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.page-root) .bg-wrap{display:none!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.page-root) :is(.hero,.nav-card,.content-card,.summary-card,.notice-card,.section-card,.stat-card,.tool-card,.value-card,.contact-card){border-color:color-mix(in srgb,var(--rblx-theme-accent) 38%,rgba(255,255,255,.13))!important;background:radial-gradient(circle at top right,color-mix(in srgb,var(--rblx-theme-accent-2) 11%,transparent),transparent 31%),linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 94%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 97%,#040609))!important;box-shadow:0 18px 40px rgba(0,0,0,.28)!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.page-root) :is(.eyebrow,.summary-label,.stat-label,.card-label,.subhead,.footer-note,a){color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.page-root) .accent{background:none!important;color:var(--rblx-theme-accent)!important;-webkit-text-fill-color:var(--rblx-theme-accent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.page-root) :is(.nav-link,.btn,.section-number){border-color:color-mix(in srgb,var(--rblx-theme-accent) 55%,rgba(255,255,255,.14))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 14%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-leaderboards :is(.leaderboards-hero,.leaderboard-card){border-color:color-mix(in srgb,var(--rblx-theme-accent) 38%,rgba(255,255,255,.13))!important;background:radial-gradient(circle at 90% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 12%,transparent),transparent 30%),linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 94%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 97%,#040609))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-leaderboards :is(.leaderboards-kicker,.leaderboard-value,.leaderboard-name:hover){color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-leaderboards :is(.leaderboard-card-head,.leaderboard-row,.leaderboard-pager){border-color:color-mix(in srgb,var(--rblx-theme-accent) 18%,rgba(255,255,255,.11))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-leaderboards :is(.leaderboard-row:hover,.leaderboard-pager button){border-color:color-mix(in srgb,var(--rblx-theme-accent) 52%,rgba(255,255,255,.14))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 13%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-leaderboards .leaderboard-avatar{background:color-mix(in srgb,var(--rblx-theme-accent) 46%,var(--rblx-theme-surface-2))!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview{--muted:color-mix(in srgb,#f4f7fb 72%,var(--rblx-theme-accent));--muted-2:color-mix(in srgb,#f4f7fb 48%,var(--rblx-theme-accent));--panel:var(--rblx-theme-surface);--panel-2:var(--rblx-theme-surface-2);--card:color-mix(in srgb,var(--rblx-theme-accent) 7%,transparent);--border:color-mix(in srgb,var(--rblx-theme-accent) 34%,rgba(255,255,255,.12));--shadow:0 18px 40px rgba(0,0,0,.28)}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-info-grid,.acct-billing-invoice,.acct-transaction-empty,.acct-levels-loading,.acct-levels-card,.acct-levels-summary,.acct-rakeback-meter,.acct-rakeback-metrics>div,.acct-promotion-card,.acct-referral-card,.acct-bot-role-rule,.acct-bot-dashboard,.acct-bot-setup-gate,.acct-discord-block){border-color:color-mix(in srgb,var(--rblx-theme-accent) 32%,rgba(255,255,255,.12))!important;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 94%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 97%,#040609))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-section-kicker,.acct-pill-label,.acct-billing-invoice a,.acct-rakeback-ring-copy b){color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-button.secondary,.acct-profile-edit,.acct-bot-invite,.acct-bot-info,.acct-bot-action-row .acct-button){border-color:color-mix(in srgb,var(--rblx-theme-accent) 58%,rgba(255,255,255,.15))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 14%,transparent)!important;color:#f5f7fb!important}',
      // Account routes include a large older stylesheet with fixed navy fills.
      // Apply the preset surfaces to every neutral account workspace panel, while
      // keeping Plus and Pro identity styling limited to their profile header.
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-card,.acct-grid,.acct-panel,.acct-block,.acct-info-grid,.acct-pill-card,.acct-form,.acct-dropzone,.acct-billing-panel,.acct-billing-history,.acct-billing-invoice,.acct-transaction-empty,.acct-transactions,.acct-levels,.acct-level-banner,.acct-levels-card,.acct-levels-summary,.acct-levels-loading,.acct-rakeback-meter,.acct-rakeback-next,.acct-rakeback-metrics>div,.acct-quest-panel,.acct-quest,.acct-quest-countdown,.acct-promotion-card,.acct-promotion-summary,.acct-referral-card,.acct-referral-request,.acct-bot-dashboard,.acct-bot-setup-gate,.acct-bot-role-rule,.acct-discord-block,.acct-modal-card){border-color:color-mix(in srgb,var(--rblx-theme-accent) 39%,rgba(255,255,255,.14))!important;background:radial-gradient(circle at 92% 2%,color-mix(in srgb,var(--rblx-theme-accent-2) 10%,transparent),transparent 35%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;box-shadow:0 18px 40px rgba(0,0,0,.22)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview .acct-card:not(.is-plus):not(.is-pro) .acct-profile-header{border-color:color-mix(in srgb,var(--rblx-theme-accent) 42%,rgba(255,255,255,.15))!important;background:radial-gradient(circle at 88% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 12%,transparent),transparent 38%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-input,.acct-textarea,.acct-stripe-element,.acct-transaction-controls select,.acct-quest-period-picker select){border-color:color-mix(in srgb,var(--rblx-theme-accent) 47%,rgba(255,255,255,.15))!important;background:color-mix(in srgb,var(--rblx-theme-surface-2) 88%,var(--rblx-theme-accent) 12%)!important;color:#f5f7fb!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-profile-rank-bar i,.acct-level-progress span,.acct-rakeback-bar i){background:linear-gradient(90deg,var(--rblx-theme-accent),var(--rblx-theme-accent-2))!important;box-shadow:0 0 14px color-mix(in srgb,var(--rblx-theme-accent) 38%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview .acct-levels::before{background:radial-gradient(circle,color-mix(in srgb,var(--rblx-theme-accent-2) 22%,transparent),transparent 68%)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview .acct-rakeback-ring{background:conic-gradient(from var(--rake-start),var(--rblx-theme-accent-2) 0deg var(--rake-sweep),color-mix(in srgb,var(--rblx-theme-accent) 14%,transparent) var(--rake-sweep) 360deg)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview .acct-rakeback-ring::before{background:linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) #rbtools-account-overview :is(.acct-section-kicker,.acct-pill-label,.acct-field-label,.acct-transaction-status,.acct-quest-label){color:var(--rblx-theme-accent-2)!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-shell-page .page :is(.bot-profile,.builder,.summary,.how,.usage-dashboard,.unlimited,.command-item,.step){border-color:color-mix(in srgb,var(--rblx-theme-accent) 37%,rgba(255,255,255,.13))!important;background:radial-gradient(circle at 90% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 11%,transparent),transparent 31%),linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 94%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 97%,#040609))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-shell-page .page :is(.bot-profile-kicker,.summary-kicker,.command-item code,.usage-dashboard-copy p,.license-xp){color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-shell-page .page :is(.checkout,.quick-picks button,.bot-profile-actions a,.unlimited button){border-color:color-mix(in srgb,var(--rblx-theme-accent) 58%,rgba(255,255,255,.15))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 14%,transparent)!important;color:#f5f7fb!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-wheel-page :is(.wheel-hero,.wheel-panel,.wheel-prizes,.wheel-prize-card,.wheel-recent-item,.wheel-modal-card,.wheel-all-rarity,.wheel-spin-card){border-color:color-mix(in srgb,var(--rblx-theme-accent) 38%,rgba(255,255,255,.13))!important;background:radial-gradient(circle at 90% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 11%,transparent),transparent 31%),linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-surface) 94%,#05070c),color-mix(in srgb,var(--rblx-theme-surface-2) 97%,#040609))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-wheel-page :is(.wheel-primary,.wheel-secondary,.wheel-view-all,.wheel-modal-actions button,.wheel-win-close){border-color:color-mix(in srgb,var(--rblx-theme-accent) 58%,rgba(255,255,255,.15))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 14%,transparent)!important;color:#f5f7fb!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body.rblx-wheel-page :is(.wheel-ticket-count strong,.wheel-recent-item b,.wheel-spin-message){color:var(--rblx-theme-accent-2)!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-notification-head button,.rblx-shell-notification-item button){border-color:color-mix(in srgb,var(--rblx-theme-accent) 58%,rgba(255,255,255,.15))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 14%,transparent)!important;color:var(--rblx-theme-accent-2)!important}',
      // Theme color should read through the surfaces, not as a bright outline
      // around every identity element or small shell control.
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-header-token-balance,.rblx-shell-referral-balance){border-color:color-mix(in srgb,var(--rblx-theme-accent) 56%,rgba(255,255,255,.18))!important;box-shadow:0 8px 20px rgba(0,0,0,.18)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-streak-trigger,.rblx-shell-notification-trigger,.rblx-shell-toggle,.rblx-shell-profile-card){border-color:transparent!important;box-shadow:0 8px 20px rgba(0,0,0,.18)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-chat-message,.rblx-shell-notification-item){border-color:rgba(255,255,255,.07)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-chat-avatar,.rblx-shell-profile-card-avatar,.rblx-shell-chat-avatar-button,.rblx-shell-chat-name-button,.rblx-shell-chat-name-text,.rblx-shell-profile-card-title,.rblx-shell-profile-card-subtitle){border-color:transparent!important;outline:0!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-chat-avatar-button,.rblx-shell-chat-name-button):focus-visible{outline:2px solid color-mix(in srgb,var(--rblx-theme-accent-2) 80%,white)!important;outline-offset:3px!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-renewal-notice{border-color:color-mix(in srgb,var(--rblx-theme-accent-2) 62%,rgba(255,255,255,.22))!important;color:#fff!important;background:radial-gradient(circle at 88% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 24%,transparent),transparent 42%),linear-gradient(115deg,color-mix(in srgb,var(--rblx-theme-accent) 42%,var(--rblx-theme-surface)),color-mix(in srgb,var(--rblx-theme-surface-2) 78%,#08080d))!important;box-shadow:0 14px 30px color-mix(in srgb,var(--rblx-theme-accent) 24%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-renewal-notice :is(a,button){border-color:rgba(255,255,255,.18)!important;background:rgba(255,255,255,.07)!important;color:#fff!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-renewal-notice :is(a,button):hover{border-color:rgba(255,255,255,.30)!important;background:rgba(255,255,255,.13)!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-chat-message,.rblx-shell-chat-avatar,.rblx-shell-chat-avatar-button,.rblx-shell-chat-name-button,.rblx-shell-chat-name-text){border:0!important;outline:0!important;box-shadow:none!important;text-decoration:none!important;-webkit-text-stroke:0!important;text-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-chat-compose{gap:8px!important;padding-bottom:10px!important;border:0!important;border-bottom:1px solid color-mix(in srgb,var(--rblx-theme-accent) 34%,transparent)!important;background:transparent!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-chat-bottom{border-color:color-mix(in srgb,var(--rblx-theme-accent) 18%,rgba(255,255,255,.08))!important;background:linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-chat-compose :is(input,button:not(.rblx-shell-chat-admin-button)){border-color:transparent!important;background:transparent!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-shell-chat-name-button:hover>span:last-child,[data-community-profile]:hover .rblx-shell-chat-name-text,.leaderboard-name:hover){color:var(--rblx-theme-accent-2)!important;text-decoration:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-chat-action:hover,html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-chat-action.is-active{border-color:transparent!important;color:var(--rblx-theme-accent-2)!important;background:color-mix(in srgb,var(--rblx-theme-accent) 16%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-profile-preview{border-color:color-mix(in srgb,var(--rblx-theme-accent) 46%,rgba(255,255,255,.16))!important;color:#f5f7fb!important;background:radial-gradient(circle at 88% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 16%,transparent),transparent 42%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;box-shadow:0 16px 36px rgba(0,0,0,.38)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-profile-preview :is(.rblx-shell-profile-preview-avatar,.rblx-shell-profile-preview-avatar-fallback){border:0!important;background:color-mix(in srgb,var(--rblx-theme-accent) 46%,var(--rblx-theme-surface-2))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-shell-profile-preview :is(.rblx-shell-profile-preview-stats,.rblx-shell-profile-preview-copy small,.rblx-shell-profile-preview-joined){color:var(--rblx-theme-accent-2)!important}',
      'html[data-rblx-theme]:not([data-rblx-theme="original"]) .code-tabs{border-color:color-mix(in srgb,var(--rblx-theme-accent) 42%,rgba(255,255,255,.15))!important;background:var(--rblx-theme-surface-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .code-tab{color:color-mix(in srgb,#f5f7fb 68%,var(--rblx-theme-accent))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .code-tab+.code-tab{border-left-color:color-mix(in srgb,var(--rblx-theme-accent) 35%,rgba(255,255,255,.12))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .code-tab.is-active{color:#f5f7fb!important;background:linear-gradient(135deg,color-mix(in srgb,var(--rblx-theme-accent) 28%,transparent),color-mix(in srgb,var(--rblx-theme-accent-2) 12%,transparent))!important;box-shadow:inset 0 -2px 0 var(--rblx-theme-accent-2)!important}'
    ].join("");
    style.textContent += '.rblx-shell-chat-panel :is(.rblx-shell-chat-avatar,.rblx-shell-chat-avatar-image,.rblx-shell-chat-avatar-fallback,.rblx-shell-chat-avatar-button,.rblx-shell-chat-name-button,.rblx-shell-chat-name-text){border:0!important;outline:0!important;box-shadow:none!important;text-decoration:none!important;-webkit-text-stroke:0!important;text-shadow:none!important}.rblx-shell-chat-admin-button{border:1px solid rgba(110,179,255,.38)!important;background:linear-gradient(180deg,rgba(110,179,255,.30),rgba(45,84,163,.96))!important;color:#eef4ff!important;box-shadow:0 10px 18px rgba(49,90,231,.28)!important}.rblx-shell-chat-admin-button svg{fill:currentColor!important;stroke:none!important}.rblx-shell-chat-leaderboard-rank{display:inline-block;font-size:11px;font-weight:1000;letter-spacing:-.03em;line-height:1;vertical-align:middle}.rblx-shell-chat-leaderboard-rank.is-gold{color:#ffe08a;animation:rblxChatRankGold 1.8s ease-in-out infinite}.rblx-shell-chat-leaderboard-rank.is-silver{color:#e7eef6;animation:rblxChatRankSilver 2s ease-in-out infinite}.rblx-shell-chat-leaderboard-rank.is-bronze{color:#ffc5a1;animation:rblxChatRankBronze 2.2s ease-in-out infinite}@keyframes rblxChatRankGold{50%{filter:brightness(1.35);text-shadow:0 0 14px rgba(255,211,87,.7)}}@keyframes rblxChatRankSilver{50%{filter:brightness(1.25);text-shadow:0 0 12px rgba(224,237,255,.65)}}@keyframes rblxChatRankBronze{50%{filter:brightness(1.28);text-shadow:0 0 12px rgba(255,172,121,.65)}}';
    style.textContent += 'html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) :is(.code-recommendations,.code-recommendation-card,.code-recommendation-controls button,.code-recommendation-progress,.post-card,.live-guide .panel){border-color:color-mix(in srgb,var(--rblx-theme-accent) 42%,rgba(255,255,255,.14))!important;background:linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .hero .search{border-color:color-mix(in srgb,var(--rblx-theme-accent) 34%,rgba(255,255,255,.10))!important;border-radius:9px!important;background:color-mix(in srgb,var(--rblx-theme-surface-2) 86%,var(--rblx-theme-accent) 7%)!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .hero .search:focus-within{border-color:color-mix(in srgb,var(--rblx-theme-accent-2) 68%,rgba(255,255,255,.18))!important;background:color-mix(in srgb,var(--rblx-theme-surface-2) 76%,var(--rblx-theme-accent) 13%)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--rblx-theme-accent) 10%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .code-search-results{border-color:color-mix(in srgb,var(--rblx-theme-accent) 38%,rgba(255,255,255,.12))!important;background:var(--rblx-theme-surface-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .code-search-result:hover{background:color-mix(in srgb,var(--rblx-theme-accent) 15%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .search input{color:#f5f7fb!important;background:transparent!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .search input::placeholder{color:color-mix(in srgb,#f5f7fb 52%,var(--rblx-theme-accent))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .game-request a{border:0!important;background:transparent!important;color:var(--rblx-theme-accent-2)!important;text-decoration:underline!important;text-decoration-color:color-mix(in srgb,var(--rblx-theme-accent) 58%,transparent)!important;text-underline-offset:3px!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) :is(.meta,.meta b,.views-stat,.code-recommendation-meta,.code-recommendation-count,.code-recommendation-count i,.rate b,.rate small,.code-table code,.copy){color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) :is(.code-table code,.copy){border-color:color-mix(in srgb,var(--rblx-theme-accent) 42%,rgba(255,255,255,.12))!important;background:color-mix(in srgb,var(--rblx-theme-surface-2) 82%,var(--rblx-theme-accent) 18%)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .code-recommendation-progress i{background:linear-gradient(90deg,var(--rblx-theme-accent),var(--rblx-theme-accent-2))!important}body:has(main.codes) .stars button{border:0!important;outline:0!important;box-shadow:none!important;background:transparent!important;color:#a78227!important;text-shadow:none!important}body:has(main.codes) .stars button:is(.is-lit,:hover){color:#ffd34d!important;text-shadow:0 0 12px rgba(255,211,77,.48)!important}';
    style.textContent += 'html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .hero h1 b{color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .hero .search :is(input,input::placeholder){color:#aab3c2!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) .game-request :is(a,button,[data-request-game]){border:0!important;outline:0!important;background:transparent!important;box-shadow:none!important;color:var(--rblx-theme-accent-2)!important;text-decoration:none!important;text-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(main.codes) :is(.meta,.meta span,.meta b,.views-stat,.code-recommendation-meta,.code-recommendation-count,.code-recommendation-count i,.rate b,.rate small,.code-table code,.copy){color:var(--rblx-theme-accent-2)!important}';
    style.textContent += 'html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-header-search{border-color:color-mix(in srgb,var(--rblx-theme-accent) 42%,rgba(255,255,255,.13))!important;background:color-mix(in srgb,var(--rblx-theme-surface-2) 84%,var(--rblx-theme-accent) 7%)!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-header-search:focus-within{border-color:var(--rblx-theme-accent-2)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--rblx-theme-accent) 10%,transparent)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-header-search-results small{color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.members-page) :is(.member-card,.member-section,.member-asset,.member-code,.member-person){border-color:color-mix(in srgb,var(--rblx-theme-accent) 40%,rgba(255,255,255,.13))!important;background:linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;box-shadow:none!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.members-page) :is(.member-back,.member-section h2,.member-code-copy small,.member-card-copy small,.member-comment-copy a){color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) body:has(.members-page) :is(.member-avatar,.member-comment-avatar,.member-person-avatar){border-color:color-mix(in srgb,var(--rblx-theme-accent) 52%,rgba(255,255,255,.16))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 40%,var(--rblx-theme-surface-2))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) :is(.rblx-daily-streak-multiplier,.rblx-daily-streak-card.is-claimed,.rblx-daily-streak-card.is-today){border-color:color-mix(in srgb,var(--rblx-theme-accent) 48%,rgba(255,255,255,.14))!important;background:linear-gradient(135deg,color-mix(in srgb,var(--rblx-theme-accent) 20%,var(--rblx-theme-surface)),color-mix(in srgb,var(--rblx-theme-accent-2) 10%,var(--rblx-theme-surface-2)))!important}html[data-rblx-theme]:not([data-rblx-theme="original"]) .rblx-daily-streak-card.is-claimed :is(b,small){color:var(--rblx-theme-accent-2)!important}';
    // Last-resort coverage for the older standalone tool pages. These pages
    // own hundreds of legacy blue/red/orange rules, so the selected site theme
    // must intentionally win for surfaces, controls, previews and promos.
    style.textContent += 'html[data-rblx-theme] body:has(#toolMount),html[data-rblx-theme] body:has(.tool-stack),html[data-rblx-theme] body:has(.calculator){background:linear-gradient(145deg,var(--rblx-theme-page),var(--rblx-theme-surface-2) 58%,var(--rblx-theme-page))!important}html[data-rblx-theme] .rblx-shell-page :is(.card,.rblx-ugc-stack-card,#roblox-ugc-card,.rblx-result-card,#previewShell,#resultBox,#audioResult,.rblx-preview-shell,.rblx-preview-stage,.previewCarousel,.preview-shell,.result-box,.tool-panel,.calculator,.calc-card,.tool-card,.showcase-card){border-color:color-mix(in srgb,var(--rblx-theme-accent) 48%,rgba(255,255,255,.15))!important;background:radial-gradient(circle at 90% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 12%,transparent),transparent 32%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;box-shadow:0 16px 34px rgba(0,0,0,.24)!important}html[data-rblx-theme] .rblx-shell-page :is(.rblx-meta-pill,.metaPill,.tool-pill,.preview-meta,.status-pill,#assetStatsPanel,.asset-stats-grid,.asset-stat,.rblx-warning-pill){border-color:color-mix(in srgb,var(--rblx-theme-accent) 48%,rgba(255,255,255,.13))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 12%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important;box-shadow:none!important}html[data-rblx-theme] .rblx-shell-page :is(button:not(.rblx-shell-chat-admin-button),.rblx-button,.rblx-soft-button,.mini-btn,#downloadBtn,#downloadCurrentBtn,#downloadAllBtn,#statsForNerdsBtn,.plans-btn){border-color:color-mix(in srgb,var(--rblx-theme-accent) 62%,rgba(255,255,255,.16))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 16%,var(--rblx-theme-surface-2))!important;color:#f7f9ff!important;box-shadow:none!important}html[data-rblx-theme] .rblx-shell-page :is(button:hover,.rblx-button:hover,.rblx-soft-button:hover,.mini-btn:hover){background:color-mix(in srgb,var(--rblx-theme-accent) 27%,var(--rblx-theme-surface))!important}html[data-rblx-theme] .rblx-shell-page :is(input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea,select){border-color:color-mix(in srgb,var(--rblx-theme-accent) 52%,rgba(255,255,255,.16))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 10%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important;box-shadow:none!important}html[data-rblx-theme] .rblx-shell-page :is(input,textarea)::placeholder{color:color-mix(in srgb,#f5f7fb 56%,var(--rblx-theme-accent))!important}html[data-rblx-theme] .rblx-shell-page :is(.showcase-card,.showcase-panel,#showcasePanel,.showcase-viewport,.slide-logo-preview,.logo-preview){background:radial-gradient(circle at 90% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 16%,transparent),transparent 38%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important}html[data-rblx-theme] .rblx-shell-page :is(.showcase-progress span,.progress-fill,.success-bar){background:linear-gradient(90deg,var(--rblx-theme-accent),var(--rblx-theme-accent-2))!important}';
    style.textContent += 'html[data-rblx-theme] #rblxShellPage :is(.rblx-cleaner-card,.rblx-cleaner-preview-shell,.rblx-cleaner-preview-wrap,.rblx-cleaner-empty-preview,.rblx-cleaner-empty-card,.rblx-cleaner-upload-zone,.rblx-cleaner-upload-strip,.rblx-cleaner-promo-card,.ai-token-slide){border-color:color-mix(in srgb,var(--rblx-theme-accent) 52%,rgba(255,255,255,.15))!important;background:radial-gradient(circle at 88% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 16%,transparent),transparent 38%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;box-shadow:none!important}html[data-rblx-theme] #rblxShellPage :is(.rblx-cleaner-btn,.rblx-cleaner-arrow,.rblx-cleaner-pill,.ai-token-arrow,.ai-token-buy){border-color:color-mix(in srgb,var(--rblx-theme-accent) 58%,rgba(255,255,255,.16))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 16%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important;box-shadow:none!important}html[data-rblx-theme] #rblxShellPage :is(.rblx-cleaner-empty-grid>*,.ai-token-coin){border-color:color-mix(in srgb,var(--rblx-theme-accent-2) 52%,rgba(255,255,255,.18))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 32%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important}';
    // Membership tiers are product identities, never user theme surfaces.
    // Their purchase CTA is intentionally a permanent green conversion cue.
    style.textContent += 'html[data-rblx-theme] #rblxShellPage :is(#plusCheckoutBtn,#proCheckoutBtn,.rblx-membership-promo-action):not(.is-owned){border:1px solid rgba(163,255,191,.88)!important;background:linear-gradient(135deg,#31d878,#159d50 58%,#0b7539)!important;color:#f4fff7!important;box-shadow:0 0 0 1px rgba(124,255,169,.24),0 12px 28px rgba(20,208,105,.38),inset 0 1px 0 rgba(239,255,244,.42)!important;text-shadow:0 1px 0 rgba(0,50,20,.34)!important;animation:rblxPurchaseCtaPulse 2.25s ease-in-out infinite!important}html[data-rblx-theme] #rblxShellPage :is(#plusCheckoutBtn,#proCheckoutBtn,.rblx-membership-promo-action):not(.is-owned):hover{filter:brightness(1.1)!important;transform:translateY(-2px) scale(1.015)!important}@keyframes rblxPurchaseCtaPulse{0%,100%{box-shadow:0 0 0 1px rgba(124,255,169,.24),0 12px 28px rgba(20,208,105,.38),inset 0 1px 0 rgba(239,255,244,.42)}50%{box-shadow:0 0 0 4px rgba(78,244,139,.15),0 18px 36px rgba(20,208,105,.58),inset 0 1px 0 rgba(239,255,244,.58)}}';
    style.textContent += 'html[data-rblx-theme] body:has(#toolMount) .orb{display:none!important}html[data-rblx-theme] #rblxShellPage :is(.rblx-media-card,#rblxMediaCard,#roblox-ugc-card,.rblx-ugc-stack-card,.rblx-cleaner-card,.calculator-card,.calc-card,.tool-stack>article){background:radial-gradient(circle at 92% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 14%,transparent),transparent 34%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;border-color:color-mix(in srgb,var(--rblx-theme-accent) 54%,rgba(255,255,255,.15))!important}html[data-rblx-theme] #rblxShellPage :is(.hero h1 span:last-child,.rblx-title span:last-child,.rblx-page-title span:last-child,#roblox-ugc-title span:last-child,.rblx-cleaner-title span:last-child){color:var(--rblx-theme-accent-2)!important;-webkit-text-fill-color:var(--rblx-theme-accent-2)!important;background:none!important;text-shadow:0 8px 22px color-mix(in srgb,var(--rblx-theme-accent-2) 22%,transparent)!important}';
    // Final action hierarchy: purchase, download, decline, and report actions
    // must stay unmistakable regardless of a selected site theme.
    style.textContent += 'html[data-rblx-theme] .rblx-shell-renewal-notice [data-shell-renew-membership]{border-color:rgba(166,255,193,.9)!important;background:linear-gradient(135deg,#32db7b,#159c50)!important;color:#f4fff7!important;box-shadow:0 8px 20px rgba(21,210,105,.38)!important}html[data-rblx-theme] .rblx-shell-renewal-notice [data-shell-renewal-decline]{border-color:rgba(255,119,128,.72)!important;background:linear-gradient(135deg,#d93c4b,#941f31)!important;color:#fff4f5!important;box-shadow:0 8px 18px rgba(198,39,57,.22)!important}html[data-rblx-theme] .rblx-shell-renewal-notice [data-shell-renewal-dismiss]{border-style:dashed!important;border-color:rgba(235,240,248,.58)!important;background:transparent!important;color:#e6eaf2!important;box-shadow:none!important}html[data-rblx-theme] #rblxShellPage :is(button,a)[id*="download" i]:not(.rblx-membership-promo-action){border-color:rgba(152,255,185,.82)!important;background:linear-gradient(135deg,#2ad675,#118946)!important;color:#f5fff8!important;box-shadow:0 10px 22px rgba(20,206,101,.28)!important}html[data-rblx-theme] #rblxShellPage :is(button,a)[id*="report" i],html[data-rblx-theme] #rblxShellPage :is(button,a)[class*="report" i]{border-color:rgba(255,116,127,.76)!important;background:linear-gradient(135deg,rgba(215,57,70,.9),rgba(132,27,41,.94))!important;color:#fff5f6!important;box-shadow:0 9px 18px rgba(190,35,51,.22)!important}html[data-rblx-theme] #rblxShellPage .ugc-mode-picker{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px!important;padding:5px!important;border:1px solid color-mix(in srgb,var(--rblx-theme-accent) 52%,rgba(255,255,255,.15))!important;border-radius:12px!important;background:var(--rblx-theme-surface-2)!important}html[data-rblx-theme] #rblxShellPage .ugc-mode-option{min-height:38px!important;border:1px solid transparent!important;border-radius:8px!important;background:transparent!important;color:#dce7f6!important;box-shadow:none!important}html[data-rblx-theme] #rblxShellPage .ugc-mode-option.is-active{border-color:var(--rblx-theme-accent-2)!important;background:linear-gradient(135deg,color-mix(in srgb,var(--rblx-theme-accent) 30%,transparent),color-mix(in srgb,var(--rblx-theme-accent-2) 15%,transparent))!important;color:#fff!important;box-shadow:inset 0 -2px 0 var(--rblx-theme-accent-2),0 4px 14px color-mix(in srgb,var(--rblx-theme-accent) 16%,transparent)!important}html[data-rblx-theme] #rblxShellPage #statsForNerdsBtn{min-height:31px!important;padding:0 12px!important;border:1px solid var(--rblx-theme-accent-2)!important;border-radius:9px!important;background:linear-gradient(135deg,color-mix(in srgb,var(--rblx-theme-accent) 34%,var(--rblx-theme-surface-2)),color-mix(in srgb,var(--rblx-theme-accent-2) 16%,var(--rblx-theme-surface))!important;color:#fff!important;box-shadow:0 7px 16px color-mix(in srgb,var(--rblx-theme-accent) 20%,transparent)!important;font-weight:950!important}html[data-rblx-theme] body:has(.reward){--bg:var(--rblx-theme-page);--panel:var(--rblx-theme-surface);--line:color-mix(in srgb,var(--rblx-theme-accent) 38%,rgba(255,255,255,.16));--muted:color-mix(in srgb,#f5f7fb 68%,var(--rblx-theme-accent));--blue:var(--rblx-theme-accent-2);--gold:var(--rblx-theme-accent);background:linear-gradient(145deg,var(--rblx-theme-page),var(--rblx-theme-surface-2))!important}html[data-rblx-theme] body:has(.reward) :is(.balance,.goal,.reward,.feature,.modal-card,.goal-box){border-color:var(--line)!important;background:linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important}html[data-rblx-theme] body:has(.reward) .tabs{padding:5px;border:1px solid var(--line);border-radius:13px;background:var(--rblx-theme-surface-2)}html[data-rblx-theme] body:has(.reward) .tabs button.active,html[data-rblx-theme] body:has(.reward) .tabs button:hover{border-color:var(--rblx-theme-accent-2)!important;background:color-mix(in srgb,var(--rblx-theme-accent) 22%,transparent)!important}';
    // Fetch obtains a preview/result; download saves that result. Keep both
    // states visually obvious, and give the Robux Calculator the same complete
    // surface treatment as every other standalone tool.
    style.textContent += 'html[data-rblx-theme] #rblxShellPage :is(#templateButton,#ugcButton,#fetchButton,#audioButton,#animationButton,#rblx-cleaner-process){border-color:rgba(152,255,185,.82)!important;background:linear-gradient(135deg,#2ad675,#118946)!important;color:#f5fff8!important;box-shadow:0 10px 22px rgba(20,206,101,.28)!important}html[data-rblx-theme] #rblxShellPage :is(#templateButton,#ugcButton,#fetchButton,#audioButton,#animationButton,#rblx-cleaner-process):hover{filter:brightness(1.1)!important;transform:translateY(-1px)!important}html[data-rblx-theme] body:has(.calc-page){background:linear-gradient(145deg,var(--rblx-theme-page),var(--rblx-theme-surface-2) 58%,var(--rblx-theme-page))!important}html[data-rblx-theme] body:has(.calc-page) :is(.calc-hero,.calc-shell,.main-card,.calc-side-card,.calc-footer-card,.hero-info-card,.hero-point,.calc-panel,.result-card,.chart-card){border-color:color-mix(in srgb,var(--rblx-theme-accent) 48%,rgba(255,255,255,.15))!important;background:radial-gradient(circle at 90% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 13%,transparent),transparent 34%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;box-shadow:0 16px 34px rgba(0,0,0,.24)!important}html[data-rblx-theme] body:has(.calc-page) :is(.field input,.field select,.field textarea){border-color:color-mix(in srgb,var(--rblx-theme-accent) 52%,rgba(255,255,255,.16))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 10%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important;box-shadow:none!important}html[data-rblx-theme] body:has(.calc-page) :is(.tab-btn,.choice-btn,.preset-btn,.calc-btn,.share-btn){border-color:color-mix(in srgb,var(--rblx-theme-accent) 56%,rgba(255,255,255,.15))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 15%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important;box-shadow:none!important}html[data-rblx-theme] body:has(.calc-page) :is(.tab-btn.active,.choice-btn.active,.calc-btn.primary){border-color:var(--rblx-theme-accent-2)!important;background:linear-gradient(135deg,var(--rblx-theme-accent),var(--rblx-theme-accent-2))!important;color:#fff!important;box-shadow:0 10px 22px color-mix(in srgb,var(--rblx-theme-accent) 28%,transparent)!important}html[data-rblx-theme] body:has(.calc-page) .calc-hero .accent{color:var(--rblx-theme-accent-2)!important}';
    // Some legacy tool embeds are mounted outside #rblxShellPage. Action
    // colors must therefore target the document body, not only the shell.
    style.textContent += 'html[data-rblx-theme] body :is(#templateButton,#ugcButton,#fetchButton,#audioButton,#animationButton,#rblx-cleaner-process),html[data-rblx-theme] body :is(button,a)[id*="download" i]:not(.rblx-membership-promo-action){border-color:rgba(152,255,185,.82)!important;background:linear-gradient(135deg,#2ad675,#118946)!important;color:#f5fff8!important;box-shadow:0 10px 22px rgba(20,206,101,.28)!important}html[data-rblx-theme] body :is(#templateButton,#ugcButton,#fetchButton,#audioButton,#animationButton,#rblx-cleaner-process):hover,html[data-rblx-theme] body :is(button,a)[id*="download" i]:not(.rblx-membership-promo-action):hover{filter:brightness(1.1)!important;transform:translateY(-1px)!important}';
    // Keep shared controls stable across the independently-styled tool pages.
    // The shell selector intentionally matches the legacy theme rule's weight,
    // so fetch buttons cannot be recolored by an active site theme.
    style.textContent += 'html[data-rblx-theme] :is(#rblxShellPage,body) :is(#templateButton,#ugcButton,#fetchButton,#audioButton,#animationButton,#rblx-cleaner-process){border-color:rgba(152,255,185,.92)!important;background:linear-gradient(135deg,#35df7e,#11904a)!important;color:#f5fff8!important;box-shadow:0 10px 24px rgba(20,206,101,.34)!important}html[data-rblx-theme] :is(#rblxShellPage,body) :is(#templateButton,#ugcButton,#fetchButton,#audioButton,#animationButton,#rblx-cleaner-process):hover{filter:brightness(1.12)!important;transform:translateY(-1px)!important}html[data-rblx-theme] :is(.ai-token-promo,.ai-token-slide){min-width:0!important}html[data-rblx-theme] .ai-token-controls{display:grid!important;grid-template-columns:32px minmax(0,1fr) 32px!important;align-items:center!important;gap:10px!important;width:100%!important;min-height:32px!important;margin-top:14px!important}html[data-rblx-theme] .ai-token-arrow{position:static!important;display:grid!important;flex:none!important;width:32px!important;min-width:32px!important;height:32px!important;margin:0!important;padding:0!important;place-items:center!important;line-height:1!important}html[data-rblx-theme] .ai-token-dots{display:flex!important;align-items:center!important;justify-content:center!important;gap:6px!important;min-width:0!important;width:100%!important;overflow:hidden!important}html[data-rblx-theme] .ai-token-dot{position:static!important;display:block!important;flex:0 0 auto!important;margin:0!important}html[data-rblx-theme] .ai-token-buy{position:static!important;display:inline-flex!important;box-sizing:border-box!important;width:100%!important;min-height:42px!important;margin:15px 0 0!important;align-items:center!important;justify-content:center!important}html[data-rblx-theme] .tutorial-video-box{position:relative!important;isolation:isolate!important;background:var(--rblx-theme-surface-2)!important}html[data-rblx-theme] .tutorial-video-box .tutorial-video{position:relative!important;z-index:0!important;opacity:.72!important;filter:saturate(.9) brightness(.82)!important}html[data-rblx-theme] .tutorial-video-box .tutorial-video-cover{z-index:1!important;background:linear-gradient(135deg,color-mix(in srgb,var(--rblx-theme-surface) 45%,transparent),color-mix(in srgb,var(--rblx-theme-surface-2) 28%,transparent))!important;backdrop-filter:blur(1.5px)!important}html[data-rblx-theme] body:has(.reward) :is(.balance,.goal,.reward,.feature,.art,.art span,.tabs,.modal-card,.modal-art,.modal-copy,.points-chart,.points-chart-item,.cash-conversion,.modal-options,.goal-controls select){border-color:color-mix(in srgb,var(--rblx-theme-accent) 44%,rgba(255,255,255,.15))!important;background:radial-gradient(circle at 88% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 13%,transparent),transparent 38%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;color:#f5f7fb!important;box-shadow:none!important}html[data-rblx-theme] body:has(.reward) :is(.pill,.modal-options button,.goal-box,.modal button.action,.close){border-color:color-mix(in srgb,var(--rblx-theme-accent) 56%,rgba(255,255,255,.16))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 17%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important;box-shadow:none!important}html[data-rblx-theme] body:has(.reward) :is(.kicker,.balance strong,.points-chart-item b,.price,#redeem){color:var(--rblx-theme-accent-2)!important}html[data-rblx-theme] body:has(.reward) :is(.modal,.feature:after){background:color-mix(in srgb,var(--rblx-theme-page) 74%,transparent)!important}';
    document.head.appendChild(style);
  }
  function applySiteTheme(nextTheme, persist) {
    var theme = nextTheme && typeof nextTheme === "object" ? nextTheme : {};
    var preset = SITE_THEME_PRESETS[theme.preset] || SITE_THEME_PRESETS.original;
    var root = document.documentElement;
    root.dataset.rblxTheme = theme.preset === "custom" ? "custom" : (theme.preset && SITE_THEME_PRESETS[theme.preset] ? theme.preset : "original");
    root.style.setProperty("--rblx-theme-accent", String(theme.accent || preset.accent));
    root.style.setProperty("--rblx-theme-accent-2", String(theme.accent2 || preset.accent2));
    root.style.setProperty("--rblx-theme-glow", String(theme.glow || preset.glow));
    root.style.setProperty("--rblx-theme-page", String(theme.page || preset.page || "#0d111c"));
    root.style.setProperty("--rblx-theme-surface", String(theme.surface || preset.surface || "#101d35"));
    root.style.setProperty("--rblx-theme-surface-2", String(theme.surface2 || preset.surface2 || "#091321"));
    var tint = Number(theme.tint);
    if (!isFinite(tint)) tint = Number(preset.tint || .15);
    tint = Math.max(.05, Math.min(.35, tint));
    root.style.setProperty("--rblx-theme-tint", Math.round(tint * 100) + "%");
    if (persist !== false) { try { localStorage.setItem(SITE_THEME_KEY, JSON.stringify(theme)); } catch (_error) {} }
    updateThemeLogo(theme);
    window.dispatchEvent(new CustomEvent("rblxtools-theme-updated", { detail: theme }));
    return theme;
  }
  window.RBLXToolsTheme = { presets: SITE_THEME_PRESETS, read: readSiteTheme, apply: applySiteTheme, key: SITE_THEME_KEY };
  installSiteThemeCascade();
  applySiteTheme(readSiteTheme(), false);
  var REFERRAL_CODE_KEY = "rblxtools_referral_code";
  function getAssetBatchPlan() {
    if (document.body && document.body.classList.contains("rblx-shell-pro-user")) return "pro";
    if (document.body && document.body.classList.contains("rblx-shell-plus-user")) return "plus";
    try {
      var saved = JSON.parse(localStorage.getItem(USER_KEY) || "{}");
      var plan = String(saved.plan || saved.subscription || saved.tier || "").toLowerCase();
      return plan === "pro" ? "pro" : plan === "plus" || saved.premiumActive || saved.plusActive ? "plus" : "free";
    } catch (_error) { return "free"; }
  }
  function getAssetBatchLimit() {
    var plan = getAssetBatchPlan();
    return plan === "pro" ? 10 : plan === "plus" ? 5 : 1;
  }
  window.RBLXToolsAssetBatch = { getPlan: getAssetBatchPlan, getLimit: getAssetBatchLimit };
  // Some browsers retain an old worker or origin-specific network state after
  // a site update. Regular creator tools can retry a 5xx/network failure on
  // the other official hostname without changing valid 4xx responses.
  window.RBLXToolsFetchWithFallback = async function (input, options) {
    var primaryUrl = new URL(String(input || ""), window.location.origin);
    var requestOptions = Object.assign({ cache: "no-store" }, options || {});
    var primaryResponse = null;
    var primaryError = null;
    try {
      primaryResponse = await fetch(primaryUrl.toString(), requestOptions);
      if (primaryResponse.ok || primaryResponse.status < 500) return primaryResponse;
    } catch (error) {
      primaryError = error;
    }

    var host = String(primaryUrl.hostname || "").toLowerCase();
    if (host !== "rblxtools.net" && host !== "www.rblxtools.net") {
      if (primaryResponse) return primaryResponse;
      throw primaryError || new Error("The request could not be completed.");
    }

    var alternateUrl = new URL(primaryUrl.toString());
    alternateUrl.hostname = host === "www.rblxtools.net" ? "rblxtools.net" : "www.rblxtools.net";
    var alternateOptions = Object.assign({}, requestOptions);
    if (alternateOptions.credentials === "include") alternateOptions.credentials = "omit";
    try {
      return await fetch(alternateUrl.toString(), alternateOptions);
    } catch (error) {
      if (primaryResponse) return primaryResponse;
      throw error;
    }
  };
  function initAssetBatchInputs() {
    var configs = [
      { sourceId: "robloxId", buttonId: "templateButton", label: "Roblox Clothing Asset ID" },
      { sourceId: "audioInput", buttonId: "audioButton", label: "Roblox Audio Asset ID" },
      { sourceId: "ugcId", buttonId: "ugcButton", label: "Roblox Catalog Asset ID" },
      { sourceId: "mediaInput", buttonId: "fetchButton", label: "Roblox Media Asset ID" },
      { sourceId: "animationAssetId", buttonId: "animationButton", label: "Roblox Animation Asset ID" }
    ];
    configs.forEach(function (config) {
      var source = document.getElementById(config.sourceId);
      if (!source || source.dataset.batchInputsReady === "true") return;
      source.dataset.batchInputsReady = "true";
      source.hidden = true;
      source.setAttribute("aria-hidden", "true");
      var batch = document.createElement("div");
      batch.className = "rblx-id-batch";
      batch.setAttribute("data-rblx-id-batch", config.sourceId);
      var rows = document.createElement("div");
      rows.className = "rblx-id-batch-rows";
      var add = document.createElement("button");
      add.type = "button";
      add.className = "rblx-id-batch-add";
      var note = document.createElement("div");
      note.className = "rblx-id-batch-note";
      batch.appendChild(rows);
      batch.appendChild(add);
      batch.appendChild(note);
      source.parentNode.insertBefore(batch, source.nextSibling);
      function allInputs() { return Array.prototype.slice.call(rows.querySelectorAll("input")); }
      function syncSource() { source.value = allInputs().map(function (input) { return input.value.trim(); }).filter(Boolean).join(","); }
      function removeRow(row) { row.remove(); syncSource(); renderAccess(); }
      function addRow(value) {
        var row = document.createElement("div");
        row.className = "rblx-id-batch-row";
        var input = document.createElement("input");
        input.type = "text";
        input.inputMode = "numeric";
        input.autocomplete = "off";
        input.placeholder = config.label;
        input.value = value || "";
        input.addEventListener("input", function () { input.value = input.value.replace(/\D/g, ""); syncSource(); });
        input.addEventListener("keydown", function (event) {
          if (event.key === "Enter") { event.preventDefault(); var button = document.getElementById(config.buttonId); if (button) button.click(); }
        });
        row.appendChild(input);
        var remove = document.createElement("button");
        remove.type = "button";
        remove.className = "rblx-id-batch-remove";
        remove.textContent = "×";
        remove.setAttribute("aria-label", "Remove asset ID");
        remove.addEventListener("click", function () { removeRow(row); });
        row.appendChild(remove);
        rows.appendChild(row);
      }
      function renderAccess() {
        var limit = getAssetBatchLimit();
        var count = allInputs().length;
        var paid = limit > 1;
        allInputs().forEach(function (input, index) { var remove = input.nextElementSibling; if (remove) remove.hidden = index === 0 && count === 1; });
        add.disabled = paid && count >= limit;
        add.classList.remove("is-locked");
        add.setAttribute("aria-label", paid ? "Add another asset ID" : "More IDs require Plus or Pro");
        add.textContent = "+ Add another ID";
        note.hidden = paid;
        note.innerHTML = 'Multiple IDs: <strong>Plus 2–5</strong> &middot; <strong>Pro 6–10</strong>. <a href="./subscriptions">View plans</a>';
      }
      add.addEventListener("click", function () {
        var limit = getAssetBatchLimit();
        if (limit === 1) {
          if (window.RBLXToolsMembershipGate && typeof window.RBLXToolsMembershipGate.open === "function") {
            window.RBLXToolsMembershipGate.open({
              title: 'Add more IDs with <span class="rblx-shell-gate-plus">Plus</span> or <span class="rblx-shell-gate-pro">Pro</span>.',
              copy: "Choose a membership to unlock multi-ID downloads and other creator benefits."
            });
          } else {
            window.location.href = "./subscriptions";
          }
          return;
        }
        if (allInputs().length >= limit) return;
        addRow(""); renderAccess();
        var inputs = allInputs(); if (inputs.length) inputs[inputs.length - 1].focus();
      });
      addRow(source.value.trim());
      syncSource(); renderAccess();
      window.addEventListener("rblxtools-membership-updated", renderAccess);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAssetBatchInputs);
  else initAssetBatchInputs();
  function getReferralCode() {
    try { return String(localStorage.getItem(REFERRAL_CODE_KEY) || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20); } catch (_error) { return ""; }
  }
  try {
    var incomingReferralCode = new URLSearchParams(window.location.search || "").get("ref");
    if (incomingReferralCode) localStorage.setItem(REFERRAL_CODE_KEY, String(incomingReferralCode).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20));
  } catch (_error) {}
  window.RBLXToolsReferral = { getCode: getReferralCode };
  // Keep a verified identity available while the cookie session is checked on a
  // new page.  A navigation must never briefly render a signed-in member as a
  // guest just because that background request has not completed yet.
  var SESSION_SNAPSHOT_KEY = "rblxtools_verified_session_snapshot";
  var PLUS_STATUS_KEY = "rblxtools_plus_cache";
  var PROFILE_KEY = "rblxtools_profile_overview";
  var DEVICE_KEY = "rblxtools_device_id";
  var TOOL_ACTIVITY_CACHE_KEY = "rblxtools_tool_activity_cache";
  var CHAT_CACHE_KEY = "rblxtools_shell_chat_cache_v1";
  var COMMUNITY_NOTIFICATION_READ_KEY = "rblxtools_community_notification_reads_v1";
  var COMMUNITY_RECENTLY_SEEN_KEY = "rblxtools_community_recently_seen_v1";
  var COMMUNITY_NOTIFICATION_CACHE_KEY = "rblxtools_community_notification_cache_v1";
  var LEFT_STATE_KEY = "rblxtools_shell_left_collapsed";
  var RIGHT_STATE_KEY = "rblxtools_shell_right_collapsed";
  var GOOGLE_SCRIPT_SRC = "https://accounts.google.com/gsi/client";
  var AUTH_PENDING_OPEN_KEY = "rblxtools_auth_modal_pending";
  var AUTH_PENDING_MODE_KEY = "rblxtools_auth_modal_pending_mode";
  var shellState = {
    chatMessages: [],
    chatLeaderboardRanks: {},
    chatLeaderboardRanksRefreshing: false,
    chatLeaderboardRanksLoaded: false,
    chatList: null,
    chatInput: null,
    chatSendButton: null,
    chatAdminButton: null,
    currentUser: null,
    currentProfile: null,
    profileCache: [],
    socket: null,
    socketReady: false,
    chatSyncTimer: null,
    chatSyncInFlight: false,
    chatHistoryHydrated: false,
    chatAuthToken: "",
    // The active visitor is part of the room even before Socket.IO confirms its join.
    onlineCount: 1,
    isAdmin: false,
    // Once the server has confirmed this account is an administrator, retain
    // that UI capability for this browser session. This prevents a delayed or
    // stale refresh from briefly removing the admin-only navigation and the
    // View as picker. Server endpoints still independently enforce access.
    verifiedAdminUserId: "",
    adminFalseRefreshCount: 0,
    deviceId: "",
    moderation: null,
    profileOverlay: null,
    profileModal: null,
    profileAvatar: null,
    profileAvatarImage: null,
    profileAvatarFallback: null,
    profilePlusMark: null,
    profileName: null,
    profilePlan: null,
    profileUserId: null,
    profileDisplayName: null,
    profileClose: null,
    adminWindow: null,
    adminWindowFrame: null,
    adminWindowClose: null,
    siteLockOverlay: null,
    siteLockReason: null,
    chatAlert: null,
    chatAlertText: null,
    chatReportButton: null,
    supportOverlay: null,
    supportModal: null,
    supportCategory: null,
    supportReporterId: null,
    supportReporterDiscord: null,
    supportReporterEmail: null,
    supportReportedIdWrap: null,
    supportReportedId: null,
    supportDetails: null,
    supportAttachment: null,
    supportAttachmentName: null,
    supportStatus: null,
    supportSubmit: null,
    supportCancel: null,
    authOverlay: null,
    authModal: null,
    authClose: null,
    authLoginTab: null,
    authSignupTab: null,
    authForm: null,
    authTitle: null,
    authCopy: null,
    authSubmit: null,
    authEmail: null,
    authPassword: null,
    authTogglePassword: null,
    authStatus: null,
    authGoogleWrap: null,
    authGoogleSection: null,
    authGoogleNote: null,
    authDivider: null,
    authSwitchPrompt: null,
    authSwitchButton: null,
    authReturnUrl: "",
    authMode: "signup",
    authGoogleClientId: "",
    lastViewedProfileUserId: "",
    moderationCountdownTimer: null,
    chatSpecials: null,
    chatBottom: null,
    chatRainOverlay: null,
    checkoutSuccessOverlay: null,
    checkoutSuccessModal: null,
    checkoutSuccessClose: null,
    checkoutSuccessItem: null,
    checkoutSuccessAmount: null,
    checkoutSuccessCopy: null,
    checkoutSuccessTimer: null,
    checkoutSuccessCountdown: null,
    roomSpecials: null,
    roomSpecialsTimer: null,
    serverTimeOffset: 0,
    chatMessageRefreshTimer: null,
    chatSocketBooting: false,
    chatReplyTo: null,
    authUiSignature: "",
    communityNotifications: [],
    communityUnreadCount: 0,
    notificationsForUserId: "",
    communityVisitReadAttempt: "",
    renderedCommunityUnreadCount: null,
    authResolved: false,
    authGeneration: 0,
    sessionCheckPromise: null
  };

  window.__rblxShellState = shellState;

  var navGroups = [
    {
      title: "Tools",
      items: [
        { href: "./index", label: "Home", icon: "home" },
        { href: "./template-downloader", label: "Clothing", icon: "shirt" },
        { href: "./template-background-changer", label: "Background Changer", icon: "spark" },
        { href: "./ugc-downloader", label: "UGC", icon: "hat" },
        { href: "./media-downloader", label: "Media", icon: "media" },
        { href: "./audio-downloader", label: "Audio", icon: "audio" },
        { href: "./robux-calculator", label: "Robux Calculator", icon: "calc" },
        { href: "./animation-spoofer", label: "Animations", icon: "rig" }
      ]
    },
    {
      title: "AI Tools",
      items: [
        { href: "./ai-clothing-studio", label: "AI Clothing Templates", icon: "ai", adminOnly: true },
        { href: "./ugc-ai", label: "AI UGC", icon: "hat" },
        { href: "./ai-media", label: "AI Media", icon: "spark" }
      ]
    },
    {
      title: "Earnings",
      items: [
        { href: "./rewards", label: "Redeem", icon: "spark" }
      ]
    },
    {
      title: "Store",
      items: [
        { href: "./ai-tokens", label: "AI Tokens", icon: "spark" },
        { href: "./discord-bot", label: "Discord Bot", icon: "community" },
        { href: "./subscriptions", label: "Subscriptions", icon: "plan" }
      ]
    },
    {
      title: "Player Tools",
      items: [
        { href: "./game-codes", label: "Roblox Codes", icon: "calc" }
      ]
    },
    {
      title: "Social",
      items: [
        { href: "./community", label: "Community", icon: "community" }
      ]
    }
  ];

  var starterMessages = [];

  function getCachedChatMessages() {
    try {
      var cached = JSON.parse(sessionStorage.getItem(CHAT_CACHE_KEY) || "null");
      if (!cached || !Array.isArray(cached.messages) || Date.now() - Number(cached.savedAt || 0) > 10 * 60 * 1000) return [];
      return cached.messages.filter(function (message) { return message && !message.specialType; }).slice(-80);
    } catch (_error) {
      return [];
    }
  }

  function cacheChatMessages(messages) {
    try {
      sessionStorage.setItem(CHAT_CACHE_KEY, JSON.stringify({
        savedAt: Date.now(),
        messages: (Array.isArray(messages) ? messages : []).filter(function (message) { return message && !message.specialType; }).slice(-80)
      }));
    } catch (_error) {}
  }

  function isMobileShellViewport() {
    // Smaller laptops and tablets use the drawer navigation so the desktop
    // header never has to compress every control into one row.
    return window.matchMedia("(max-width: 1180px)").matches;
  }

  function closeMobilePanels() {
    document.body.classList.remove("rblx-mobile-nav-open");
    document.body.classList.remove("rblx-mobile-chat-open");
    var menuButton = document.getElementById("rblxMobileSideMenuButton");
    if (menuButton) menuButton.setAttribute("aria-expanded", "false");
    var overlay = document.getElementById("rblxMobileOverlay");
    if (overlay) {
      overlay.hidden = true;
    }
  }

  function openMobilePanel(kind) {
    if (!isMobileShellViewport()) return;
    var overlay = document.getElementById("rblxMobileOverlay");
    document.body.classList.toggle("rblx-mobile-nav-open", kind === "nav");
    document.body.classList.toggle("rblx-mobile-chat-open", kind === "chat");
    if (overlay) {
      overlay.hidden = false;
    }
  }

  function syncMobileHeaderActions() {
    var actions = document.querySelector(".rblx-shell-header-actions");
    var header = document.querySelector(".rblx-shell-header");
    var navInner = document.querySelector(".rblx-shell-left-inner");
    if (!actions || !header || !navInner) return;

    if (isMobileShellViewport()) {
      if (actions.parentElement !== navInner) {
        navInner.insertBefore(actions, navInner.firstChild);
      }
      return;
    }

    if (actions.parentElement !== header) {
      header.appendChild(actions);
    }
  }

  function syncMobileShellState() {
    syncMobileHeaderActions();
    if (isMobileShellViewport()) {
      document.body.classList.add("rblx-mobile-shell");
      document.body.classList.remove("rblx-shell-left-collapsed");
      document.body.classList.remove("rblx-shell-right-collapsed");
      closeMobilePanels();
      return;
    }

    document.body.classList.remove("rblx-mobile-shell");
    closeMobilePanels();
  }

  // The desktop header may become taller than its nominal CSS row while its
  // account controls are loading. Keep fixed notices tied to its real height
  // so they can never tuck underneath it on full-width pages.
  function syncMeasuredShellHeaderHeight() {
    var header = document.querySelector(".rblx-shell-header");
    if (!header) return;
    var height = Math.ceil(header.getBoundingClientRect().height || 0);
    if (height > 0) document.documentElement.style.setProperty("--shell-measured-header-height", height + "px");
  }

  // Safari can restore a page from its back-forward cache with a stale overlay state.
  window.addEventListener("pageshow", function () {
    closeMobilePanels();
  });

  function getEffectiveMemberPlan(state) {
    if (state && state.plan != null) return String(state.plan || "guest").toLowerCase();
    if (shellState.isAdmin) {
      var previewMode = getAdminPreviewMode();
      if (previewMode !== "admin") return previewMode;
    }
    return String(shellState.currentUser && shellState.currentUser.plan || "guest").toLowerCase();
  }

  function isProMember(state) {
    var plan = getEffectiveMemberPlan(state);
    return String(plan || "").toLowerCase() === "pro";
  }

  var ADMIN_PREVIEW_KEY = "rblxtools_admin_view_as";
  function getAdminPreviewMode() {
    try {
      var mode = String(sessionStorage.getItem(ADMIN_PREVIEW_KEY) || "admin").toLowerCase();
      return ["admin", "guest", "plus", "pro"].indexOf(mode) >= 0 ? mode : "admin";
    } catch (_error) {
      return "admin";
    }
  }

  function buildAdminPreviewMarkup() {
    if (!shellState.isAdmin) return "";
    var mode = getAdminPreviewMode();
    var label = mode === "admin" ? "Admin" : mode.charAt(0).toUpperCase() + mode.slice(1);
    return '<details class="rblx-shell-admin-preview"><summary>View as <strong>' + label + '</strong></summary><div class="rblx-shell-admin-preview-panel"><button type="button" data-shell-admin-preview="guest">View as guest</button><button type="button" data-shell-admin-preview="plus">View as Plus</button><button type="button" data-shell-admin-preview="pro">View as Pro</button><button type="button" data-shell-admin-preview="admin">View as Admin</button></div></details>';
  }

  function refreshAdminPreviewControl() {
    var host = document.getElementById("rblxShellAdminPreviewHost");
    if (host) host.innerHTML = buildAdminPreviewMarkup();
  }

  function applyAdminPreview() {
    var mode = shellState.isAdmin ? getAdminPreviewMode() : "admin";
    var effectivePlan = mode === "admin" ? getEffectiveMemberPlan({ plan: shellState.currentUser && shellState.currentUser.plan }) : mode;
    document.body.dataset.rblxAdminPreview = mode;
    document.body.dataset.rblxEffectivePlan = effectivePlan;
    document.body.classList.toggle("rblx-preview-guest", shellState.isAdmin && mode === "guest");
    document.body.classList.toggle("rblx-preview-plus", shellState.isAdmin && mode === "plus");
    document.body.classList.toggle("rblx-preview-pro", shellState.isAdmin && mode === "pro");
    if (shellState.isAdmin) syncMemberAdVisibility({ plan: effectivePlan });
    window.rblxToolsPreview = { mode: mode, plan: effectivePlan, active: shellState.isAdmin && mode !== "admin" };
    document.dispatchEvent(new CustomEvent("rblxtools-admin-preview", { detail: window.rblxToolsPreview }));
  }

  var RENEWAL_NOTICE_PREVIEW_KEY = "rblxtools_renewal_notice_preview";
  var UI_PREVIEW_KEY = "rblxtools_admin_ui_preview";
  var DAILY_STREAK_CACHE_KEY = "rblxtools_daily_streak_cache";
  var DAILY_STREAK_AUTO_OPEN_KEY = "rblxtools_daily_streak_auto_opened";
  var dailyStreakOpenRequestId = 0;
  var dismissedRenewalNoticeKeys = {};
  function getRenewalNoticePreview() {
    try {
      var preview = String(sessionStorage.getItem(RENEWAL_NOTICE_PREVIEW_KEY) || "").toLowerCase();
      return preview === "upcoming" || preview === "overdue" ? preview : "";
    } catch (_error) { return ""; }
  }

  function runAdminUiPreview() {
    if (!shellState.isAdmin) return;
    var preview = "";
    try { preview = String(sessionStorage.getItem(UI_PREVIEW_KEY) || ""); sessionStorage.removeItem(UI_PREVIEW_KEY); } catch (_error) {}
    try {
      var previewUrl = new URL(window.location.href);
      var previewFromUrl = String(previewUrl.searchParams.get("admin_ui_preview") || "");
      if (previewFromUrl) {
        preview = previewFromUrl;
        previewUrl.searchParams.delete("admin_ui_preview");
        if (window.history && window.history.replaceState) window.history.replaceState({}, document.title, previewUrl.pathname + previewUrl.search + previewUrl.hash);
      }
    } catch (_error) {}
    if (!preview) return;
    if (preview === "renewal-upcoming" || preview === "renewal-overdue") {
      try { sessionStorage.setItem(RENEWAL_NOTICE_PREVIEW_KEY, preview === "renewal-upcoming" ? "upcoming" : "overdue"); } catch (_error) {}
      renderRenewalNotice(shellState.currentUser || {});
      return;
    }
    if (preview === "auth") {
      openAuthModal({ mode: "login", message: "Preview of the sign-in and sign-up screen." });
      return;
    }
    if (preview === "membership-gate") {
      if (window.RBLXToolsMembershipGate && typeof window.RBLXToolsMembershipGate.open === "function") window.RBLXToolsMembershipGate.open({ title: "Plus or Pro required", copy: "Preview of the shared membership access gate." });
      else openAuthModal({ mode: "login", message: "Preview of the Plus / Pro access gate." });
      return;
    }
    if (preview === "daily-streak") { openDailyStreakPreview(); return; }
    if (preview === "daily-streak-restore") { openDailyStreakRestorePreview(); return; }
    if (preview === "retention") { openNoRenewalPreview(); return; }
    if (preview === "checkout") { window.location.assign("./checkout?item=plus&billing=month&admin_preview=1"); return; }
    if (preview === "checkout-success") { window.location.assign("./purchase-success?admin_preview=1"); return; }
    if (preview === "reward") {
      var rewardChoices = {
        tokens: { title: "Creator reward", rewardType: "tokens", amount: 100, note: "100 AI Generation Tokens have been added to your account." },
        plus: { title: "Creator reward", rewardType: "plus", amount: 30, note: "You received 30 days of RBLXTools Plus." },
        pro: { title: "Creator reward", rewardType: "pro", amount: 30, note: "You received 30 days of RBLXTools Pro." }
      };
      var rewardChoice = "tokens";
      try { rewardChoice = new URL(window.location.href).searchParams.get("preview_product") || rewardChoice; } catch (_error) {}
      var rewardPreview = rewardChoices[rewardChoice] || rewardChoices.tokens;
      var picker = document.createElement("label");
      picker.className = "rblx-admin-preview-picker";
      picker.innerHTML = 'Preview product <select aria-label="Preview product"><option value="tokens">AI token reward</option><option value="plus">Plus reward</option><option value="pro">Pro reward</option></select>';
      picker.querySelector("select").value = rewardChoices[rewardChoice] ? rewardChoice : "tokens";
      picker.querySelector("select").addEventListener("change", function () { window.location.assign("./?admin_ui_preview=reward&preview_product=" + encodeURIComponent(this.value)); });
      document.body.appendChild(picker);
      showMemberReward({ id: "admin-preview", title: rewardPreview.title, rewardType: rewardPreview.rewardType, amount: rewardPreview.amount, note: rewardPreview.note, claimDelayMs: 0 });
    }
  }

  function getServerRenewalNoticeSnapshot() {
    try {
      var match = String(document.cookie || "").match(/(?:^|;\s*)rblxtools_renewal_notice=([^;]+)/);
      if (!match || !match[1]) return null;
      var encoded = String(match[1]).replace(/-/g, "+").replace(/_/g, "/");
      var padded = encoded + "=".repeat((4 - encoded.length % 4) % 4);
      var snapshot = JSON.parse(window.atob(padded));
      if (!snapshot || !snapshot.id || !snapshot.issuedAt || Date.now() - Number(snapshot.issuedAt) > 2 * 60 * 1000) return null;
      return snapshot;
    } catch (_error) { return null; }
  }

  function getRenewalNoticeDismissalCookie() {
    try {
      var match = String(document.cookie || "").match(/(?:^|;\s*)rblxtools_renewal_notice_dismissed=([^;]+)/);
      return match && match[1] ? JSON.parse(decodeURIComponent(match[1])) : null;
    } catch (_error) { return null; }
  }

  function renderRenewalNotice(user) {
    var notice = document.getElementById("rblxShellRenewalNotice");
    var message = document.getElementById("rblxShellRenewalNoticeMessage");
    if (!notice || !message) return;
    var member = user || {};
    var preview = getRenewalNoticePreview();
    var expiry = String(member.plusExpiresAt || member.currentPeriodEndAt || "").trim();
    var userId = String(member.id || member.userId || shellState.currentUser && shellState.currentUser.userId || "").trim();
    var plan = String(member.plan || shellState.currentUser && shellState.currentUser.plan || "membership").toLowerCase() === "pro" ? "Pro" : "Plus";
    var expiresAt = expiry ? new Date(expiry) : null;
    if (preview) expiresAt = new Date(Date.now() + (preview === "upcoming" ? 3 : -3) * 86400000);
    if (!expiresAt || Number.isNaN(expiresAt.getTime()) || (!member.premiumActive && !expiry && !preview)) {
      notice.hidden = true;
      return;
    }
    var remainingMs = expiresAt.getTime() - Date.now();
    var days = Math.ceil(remainingMs / 86400000);
    if (!preview && days > 7) { notice.hidden = true; return; }
    var noticeKey = "rblxtools_renewal_notice_dismissed:" + (userId || "member") + ":" + plan.toLowerCase() + ":" + expiresAt.toISOString();
    var membershipDismissalKey = "rblxtools_renewal_notice_membership:" + (userId || "member");
    // A live membership poll can re-render this element immediately after a
    // click. Keep that exact membership dismissed in the DOM as well as in
    // persisted storage, and only release it for a genuinely newer plan.
    var dismissedDomExpiry = Number(notice.dataset.dismissedExpiry || 0);
    if (!preview && notice.dataset.dismissed === "true" && notice.dataset.dismissedPlan === plan.toLowerCase() && expiresAt.getTime() <= dismissedDomExpiry + 36 * 60 * 60 * 1000) {
      notice.hidden = true;
      return;
    }
    var dismissedMembership = getRenewalNoticeDismissalCookie();
    try {
      dismissedMembership = JSON.parse(localStorage.getItem(membershipDismissalKey) || sessionStorage.getItem(membershipDismissalKey) || "null") || dismissedMembership;
      // Membership snapshots may differ slightly between the auth cookie and
      // a fresh Stripe read. Keep the dismissal through a 36-hour tolerance;
      // a genuine renewal/new plan has a materially later expiry and shows
      // normally when it next becomes eligible for a notice.
      if (!preview && dismissedMembership && (!dismissedMembership.userId || String(dismissedMembership.userId) === userId) && dismissedMembership.plan === plan.toLowerCase() && expiresAt.getTime() <= Number(dismissedMembership.expiresAt || 0) + 36 * 60 * 60 * 1000) { notice.hidden = true; return; }
      if (!preview && (dismissedRenewalNoticeKeys[noticeKey] || sessionStorage.getItem(noticeKey) === "1" || localStorage.getItem(noticeKey) === "1")) { notice.hidden = true; return; }
    } catch (_error) {}
    if (!preview && dismissedMembership && (!dismissedMembership.userId || String(dismissedMembership.userId) === userId) && dismissedMembership.plan === plan.toLowerCase() && expiresAt.getTime() <= Number(dismissedMembership.expiresAt || 0) + 36 * 60 * 60 * 1000) { notice.hidden = true; return; }
    if (!preview && dismissedRenewalNoticeKeys[noticeKey]) { notice.hidden = true; return; }
    var dateText = expiresAt.toLocaleDateString();
    if (remainingMs < 0) {
      // Count fully elapsed calendar-day periods from the live server expiry,
      // rather than letting a fractional day round the notice forward early.
      var elapsed = Math.max(1, Math.floor((Date.now() - expiresAt.getTime()) / 86400000));
      message.textContent = "Your " + plan + " plan expired " + elapsed + " day" + (elapsed === 1 ? "" : "s") + " ago. Renew to restore your membership benefits.";
    } else {
      message.textContent = "Your " + plan + " plan expires on " + dateText + ". Renew before then to keep your membership benefits active.";
    }
    notice.dataset.dismissKey = noticeKey;
    notice.dataset.membershipDismissKey = membershipDismissalKey;
    notice.dataset.membershipExpiry = String(expiresAt.getTime());
    notice.dataset.plan = plan.toLowerCase();
    notice.dataset.userId = userId;
    notice.dataset.dismissed = "false";
    notice.hidden = false;
  }

  function beginRenewalCheckout(button) {
    var notice = document.getElementById("rblxShellRenewalNotice");
    var plan = String(notice && notice.dataset.plan || "plus").toLowerCase() === "pro" ? "pro" : "plus";
    button.disabled = true;
    button.textContent = "Opening checkout...";
    // Keep renewal inside the first-party RBLXTools checkout. That page owns
    // the embedded Stripe step and preserves the selected plan and promotion.
    var params = new URLSearchParams({ item: plan, billing: "month", renew: "1" });
    window.location.assign("./checkout?" + params.toString());
  }

  function dismissRenewalNotice() {
    var notice = document.getElementById("rblxShellRenewalNotice");
    if (!notice) return;
    var noticeKey = String(notice.dataset.dismissKey || "");
    var membershipDismissalKey = String(notice.dataset.membershipDismissKey || "");
    var membershipExpiry = Number(notice.dataset.membershipExpiry || 0);
    var plan = String(notice.dataset.plan || "").toLowerCase();
    var userId = String(notice.dataset.userId || "");
    if (noticeKey) dismissedRenewalNoticeKeys[noticeKey] = true;
    notice.dataset.dismissed = "true";
    notice.dataset.dismissedPlan = plan;
    notice.dataset.dismissedExpiry = String(membershipExpiry);
    try {
      if (noticeKey) { localStorage.setItem(noticeKey, "1"); sessionStorage.setItem(noticeKey, "1"); }
      if (membershipDismissalKey && membershipExpiry) {
        var dismissal = JSON.stringify({ userId: userId, plan: plan, expiresAt: membershipExpiry });
        localStorage.setItem(membershipDismissalKey, dismissal);
        sessionStorage.setItem(membershipDismissalKey, dismissal);
        document.cookie = "rblxtools_renewal_notice_dismissed=" + encodeURIComponent(dismissal) + "; Path=/; Max-Age=31536000; SameSite=Lax";
      }
    } catch (_error) {}
    notice.hidden = true;
  }

  function closeRetentionOffer() {
    var overlay = document.getElementById("rblxShellRetentionOverlay");
    if (!overlay) return;
    overlay.classList.remove("is-open");
    overlay.setAttribute("aria-hidden", "true");
  }

  async function refreshRenewalNoticeFromServer() {
    if (!shellState.currentUser || !shellState.currentUser.loggedIn || getRenewalNoticePreview()) return;
    try {
      var details = await authApiRequest("/auth/renewal-notice?notice=" + Date.now(), { method: "GET", cache: "no-store", headers: { Authorization: "Bearer " + getToken(), "Cache-Control": "no-store" } });
      if (!details) return;
      // Build this from the current response rather than merging it with a
      // cached account object. A cleared/renewed expiry must replace old data.
      renderRenewalNotice({
        id: shellState.currentUser.userId,
        plan: details.plan || shellState.currentUser.plan,
        premiumActive: Boolean(details.premiumActive),
        plusExpiresAt: details.plusExpiresAt || null,
        currentPeriodEndAt: details.currentPeriodEndAt || null
      });
    } catch (_error) {}
  }

  function openNoRenewalPreview() {
    var overlay = document.getElementById("rblxShellRetentionOverlay");
    var title = document.getElementById("rblxShellRetentionTitle");
    var copy = document.getElementById("rblxShellRetentionCopy");
    var price = document.getElementById("rblxShellRetentionPrice");
    var accept = document.getElementById("rblxShellRetentionAccept");
    var decline = document.getElementById("rblxShellRetentionDecline");
    var notInterested = document.getElementById("rblxShellRetentionNotInterested");
    if (!overlay || !title || !copy || !price || !accept || !decline || !notInterested) return;
    title.textContent = "No renewal offer available";
    copy.textContent = "This is a preview of the state shown when no renewal offer is available for a membership.";
    price.textContent = "";
    accept.hidden = true;
    notInterested.hidden = true;
    decline.hidden = false;
    decline.disabled = false;
    decline.dataset.retentionDone = "true";
    decline.textContent = "Close preview";
    overlay.classList.add("is-open");
    overlay.setAttribute("aria-hidden", "false");
  }

  function formatRetentionMoney(amount, currency) {
    try { return new Intl.NumberFormat("en-US", { style: "currency", currency: String(currency || "USD") }).format((Number(amount) || 0) / 100); }
    catch (_error) { return "$" + ((Number(amount) || 0) / 100).toFixed(2); }
  }

  async function openRetentionOffer(source) {
    var overlay = document.getElementById("rblxShellRetentionOverlay");
    var title = document.getElementById("rblxShellRetentionTitle");
    var copy = document.getElementById("rblxShellRetentionCopy");
    var price = document.getElementById("rblxShellRetentionPrice");
    var accept = document.getElementById("rblxShellRetentionAccept");
    var decline = document.getElementById("rblxShellRetentionDecline");
    var notInterested = document.getElementById("rblxShellRetentionNotInterested");
    var modal = document.querySelector(".rblx-shell-retention-modal");
    if (!overlay || !title || !copy || !price || !accept || !decline || !notInterested) return false;
    overlay.dataset.source = String(source || "account");
    var declineLabel = "Cancel plan";
    overlay.classList.add("is-open");
    overlay.setAttribute("aria-hidden", "false");
    title.textContent = "Before you cancel...";
    copy.textContent = "";
    price.textContent = "";
    if (modal) modal.classList.remove("is-eligible");
    accept.hidden = true;
    decline.hidden = true;
    notInterested.hidden = true;
    delete decline.dataset.retentionDone;
    decline.textContent = declineLabel;
    try {
      // This result is account-specific and can change immediately after a
      // purchase.  A versioned, no-store request prevents a browser or proxy
      // from reusing an earlier failed eligibility response.
      var retentionPath = "/auth/billing/retention-offer?check=" + Date.now();
      var details = await authApiRequest(retentionPath, { method: "GET", cache: "no-store", headers: { Authorization: "Bearer " + getToken(), "Cache-Control": "no-store" } });
      if (!details || !details.eligible) {
        title.textContent = "Cancellation confirmation";
        copy.textContent = details && details.reason || "No retention offer is available for this membership.";
        accept.hidden = true;
        decline.hidden = Boolean(details && details.canCancel === false);
        notInterested.hidden = true;
        decline.textContent = declineLabel;
        return true;
      }
      var discounted = Math.round((Number(details.amount) || 0) / 2);
      if (modal) modal.classList.add("is-eligible");
      var normalPrice = formatRetentionMoney(details.amount, details.currency);
      var discountedPrice = formatRetentionMoney(discounted, details.currency);
      title.textContent = "Keep your " + (details.plan || "membership") + " plan";
      copy.textContent = "One month at " + discountedPrice + ", then " + normalPrice + "/month.";
      price.innerHTML = '<strong>' + discountedPrice + '</strong><span>this month · then ' + normalPrice + '/month</span>';
      accept.hidden = false;
      accept.disabled = false;
      accept.textContent = "Renew subscription";
      decline.hidden = !details.canCancel;
      notInterested.hidden = false;
      notInterested.textContent = "Still not interested";
      decline.textContent = declineLabel;
      return true;
    } catch (error) {
      title.textContent = "Cancellation confirmation";
      copy.textContent = error.message || "We could not check for a membership offer.";
      accept.hidden = true;
      decline.textContent = declineLabel;
      notInterested.hidden = true;
      return true;
    }
  }

  window.rblxToolsOpenRetentionOffer = openRetentionOffer;

  function getStableAdminState(state) {
    var incomingAdmin = Boolean(state && state.isAdmin);
    var incomingUserId = String(state && state.userId || "");
    var currentUserId = String(shellState.currentUser && shellState.currentUser.userId || "");
    if (incomingAdmin && incomingUserId) {
      shellState.verifiedAdminUserId = incomingUserId;
      shellState.adminFalseRefreshCount = 0;
      return true;
    }
    // Auth status is refreshed in the background. A mixed deployment or one
    // incomplete response must not make the header blink out for the same
    // signed-in administrator. A real logout or account switch clears it.
    if (state && state.loggedIn && shellState.isAdmin && incomingUserId && incomingUserId === currentUserId && shellState.verifiedAdminUserId === incomingUserId) {
      shellState.adminFalseRefreshCount += 1;
      // Do not react to a single stale reply, but do eventually reconcile a
      // deliberate admin removal without requiring the member to log out.
      if (shellState.adminFalseRefreshCount < 5) return true;
    }
    if (!state || !state.loggedIn || (incomingUserId && currentUserId && incomingUserId !== currentUserId)) {
      shellState.verifiedAdminUserId = "";
    }
    shellState.adminFalseRefreshCount = 0;
    return false;
  }

  function shouldShowMemberAds() {
    // Wait for the account check so a Pro member never receives a display-ad
    // request during the brief anonymous shell state.
    if (!shellState.authResolved) return false;
    var memberState = shellState.isAdmin ? { plan: getEffectiveMemberPlan() } : shellState.currentUser;
    return !isProMember(memberState);
  }

  function syncMemberAdVisibility(state) {
    var hideAds = isProMember(state);
    document.body.classList.toggle("rblx-pro-ad-free", hideAds);
    Array.prototype.forEach.call(document.querySelectorAll("[data-rblx-shell-box-ad], [data-rblx-promo-box-ad], [data-rblx-modal-ad], [data-rblx-vertical-ad], [data-rblx-banner-ad], [data-rblx-mobile-banner-ad]"), function (host) {
      host.hidden = hideAds;
      if (!hideAds) return;
      // Remove any ad that was mounted before the account state was resolved.
      if (host.hasAttribute("data-rblx-banner-ad")) {
        Array.prototype.forEach.call(host.querySelectorAll(".rblx-tool-banner-ad-slot"), function (slot) {
          slot.textContent = "";
          delete slot.dataset.rblxBannerLoaded;
        });
        return;
      }
      host.textContent = "";
      delete host.dataset.rblxBoxAdMounted;
      delete host.dataset.rblxVerticalAdMounted;
    });
    if (!hideAds && shellState.authResolved) {
      mountDesktopShellBoxAds();
      mountDesktopVerticalAds();
      initShellSidebarAds();
      initSharedToolBannerAd();
      initSharedToolHeaderBannerAd();
      initSharedToolFooterBannerAd();
      initSharedStoreFooterBannerAd();
      initSharedHomeBannerAds();
      initSharedMobileBannerAds();
      Array.prototype.forEach.call(document.querySelectorAll("[data-rblx-mobile-banner-ad] .rblx-home-mobile-banner-ad-slot"), mountMobileBannerAd);
    }
  }

  function ensureGoogleAnalyticsSetup() {
    if (!GOOGLE_ANALYTICS_ID) return;
    var head = document.head || document.getElementsByTagName("head")[0];
    if (!head) return;

    window.dataLayer = window.dataLayer || [];

    if (typeof window.gtag !== "function") {
      window.gtag = function gtag() {
        window.dataLayer.push(arguments);
      };
    }

    var existingScript = document.querySelector('script[data-rblxtools-ga="true"]');
    if (!existingScript) {
      var script = document.createElement("script");
      script.async = true;
      script.dataset.rblxtoolsGa = "true";
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GOOGLE_ANALYTICS_ID);
      head.appendChild(script);
    }

    if (!window.__rblxGaConfigured) {
      window.gtag("js", new Date());
      window.gtag("config", GOOGLE_ANALYTICS_ID);
      window.__rblxGaConfigured = true;
    }
  }

  ensureGoogleAnalyticsSetup();

  function getNavIcon(kind) {
    var icons = {
      home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.8v-6.2H9.8V21H5a1 1 0 0 1-1-1v-9.5Z"/></svg>',
      shirt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 4.2 10.8 6h2.4l2.6-1.8 3.7 2.5-1.9 3.7-2.1-1V20H8.5V9.4l-2.1 1-1.9-3.7 3.7-2.5Z"/></svg>',
      spark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 1.9 4.6L18.5 9l-4.6 1.4L12 15l-1.9-4.6L5.5 9l4.6-1.4L12 3Zm6.5 10.5 1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5ZM5.5 14l.8 2 .2.1 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z"/></svg>',
      hat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14.5c.5-3.8 2.7-6.3 6-6.3s5.5 2.5 6 6.3H6Zm-2 1.7h16c0 2.1-1.8 3.8-4 3.8H8c-2.2 0-4-1.7-4-3.8Z"/></svg>',
      media: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1.6 11h10.8l-3.3-4.1-2.7 3-1.9-2.1L6.6 16ZM8.5 10.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z"/></svg>',
      audio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14h2.8l3.4-4.7V20l-3.4-4.7H4V14Zm10.8-4.6a5.5 5.5 0 0 1 0 5.2m2.7-7.7a9 9 0 0 1 0 10.2"/></svg>',
      calc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm2 3h6v2H9V6Zm0 5h2v2H9v-2Zm4 0h2v2h-2v-2Zm-4 4h2v2H9v-2Zm4 0h2v2h-2v-2Z"/></svg>',
      texture: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h6v6H5V5Zm8 0h6v6h-6V5ZM5 13h6v6H5v-6Zm8 0h6v6h-6v-6Z"/></svg>',
      rig: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4ZM9.2 10l2.8 1.5 2.8-1.5 1.2 2.1-2.6 1.4v2.1l2.1 4.1-2.1 1-1.4-3-1.4 3-2.1-1 2.1-4.1v-2.1L8 12.1 9.2 10Z"/></svg>',
      ai: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7.5A2.5 2.5 0 1 1 10.5 10 2.5 2.5 0 0 1 8 7.5Zm5.8 1.7h3.7a1.8 1.8 0 0 1 1.8 1.8v4.8a1.8 1.8 0 0 1-1.8 1.8H12a2.7 2.7 0 0 1-2.7-2.7v-1.2m-2.6 1.6h2.1m7 0h2.1M15 6.2V4.5m0 15v-1.7M4.7 12h1.7m8.1-7.3 1.2 1.2m-10.1 0-1.2 1.2m10.1 9.9 1.2-1.2m-10.1 0-1.2-1.2"/></svg>',
      plan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 14.6 8l5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L5.2 8.7l5-.7L12 3.5Z"/></svg>',
      account: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5a3.7 3.7 0 1 1 0 7.4 3.7 3.7 0 0 1 0-7.4ZM5 19c.6-3 3.4-5 7-5s6.4 2 7 5H5Z"/></svg>',
      login: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 5h6v14h-6M4 12h10m-3.5-3.5L14 12l-3.5 3.5"/></svg>',
      shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 19 6v5.5c0 4.2-2.9 7.5-7 9-4.1-1.5-7-4.8-7-9V6l7-2.5Zm0 4.2v8.2"/></svg>',
      community: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v8A1.5 1.5 0 0 1 18.5 16H9l-4.2 3.1c-.3.2-.8 0-.8-.4V16H5.5A1.5 1.5 0 0 1 4 14.5v-8Zm4 2.2h8v1.6H8V8.7Zm0 3.5h6.2v1.6H8v-1.6Z"/></svg>',
      about: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm-.8 5.2a1.1 1.1 0 1 0 1.6 0 1.1 1.1 0 0 0-1.6 0ZM11 11h2v5h-2v-5Z"/></svg>',
      privacy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 19 6v5.5c0 4.2-2.9 7.5-7 9-4.1-1.5-7-4.8-7-9V6l7-2.5Zm0 5a2.5 2.5 0 0 0-2.5 2.5v1.2H9v4.8h6v-4.8h-.5V11A2.5 2.5 0 0 0 12 8.5Z"/></svg>',
      terms: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h8l4 4v12H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm7 1.5V9h3.5M9 12h6m-6 3h6"/></svg>'
    };
    return icons[kind] || "";
  }

  function getSocialIcon(kind) {
    var icons = {
      x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9 2H22l-6.76 7.73L23 22h-6.08l-4.76-6.22L6.72 22H3.6l7.23-8.27L1 2h6.24l4.3 5.67L18.9 2Zm-1.06 18h1.69L6.33 3.9H4.51L17.84 20Z"/></svg>',
      youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.6 31.6 0 0 0 0 12a31.6 31.6 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.6 31.6 0 0 0 24 12a31.6 31.6 0 0 0-.5-5.8ZM9.6 15.7V8.3l6.4 3.7-6.4 3.7Z"/></svg>',
      discord: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.3 4.4A16.7 16.7 0 0 0 16.2 3l-.2.4a15.4 15.4 0 0 1 3.6 1.4 13.7 13.7 0 0 0-7.6-2.1 13.7 13.7 0 0 0-7.6 2.1A15.4 15.4 0 0 1 8 3.4L7.8 3A16.7 16.7 0 0 0 3.7 4.4C1 8.4.4 12.2.7 16l.1.2a16.9 16.9 0 0 0 5 2.5l.2-.4a10.7 10.7 0 0 1-1.6-.8l.4-.3c3 1.4 6.3 1.4 9.2 0l.4.3c-.5.3-1 .5-1.6.8l.2.4a16.9 16.9 0 0 0 5-2.5l.1-.2c.4-4.4-.7-8.2-3.4-11.6ZM9.5 14.5c-.9 0-1.7-.8-1.7-1.9 0-1 .7-1.8 1.7-1.8.9 0 1.7.8 1.7 1.8 0 1.1-.8 1.9-1.7 1.9Zm5 0c-.9 0-1.7-.8-1.7-1.9 0-1 .8-1.8 1.7-1.8 1 0 1.7.8 1.7 1.8 0 1.1-.8 1.9-1.7 1.9Z"/></svg>',
      twitch: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2 2 6v14h5v2h2l2-2h3l6-6V2H4Zm14 11-3 3h-3l-2 2v-2H6V4h12v9Zm-3-6h-2v5h2V7Zm-5 0H8v5h2V7Z"/></svg>'
    };
    return icons[kind] || "";
  }

  function getToggleIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7.25h14M5 12h14M5 16.75h14"/></svg>';
  }

  function getChatToggleIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5.5h14v10H9l-4 3v-13z"></path><path d="M8 9h8M8 12h5"></path></svg>';
  }

    function getSupportCategoryOptionsMarkup() {
      return [
        '<option value="website_bug">🐞 Website Bugs</option>',
        '<option value="live_chat_issue">💬 Live Chat Related Issues</option>',
        '<option value="membership_issue">💎 Membership Related Issues</option>',
        '<option value="billing_issue">💳 Billing / Purchase Issues</option>',
        '<option value="user_report">🚨 Report A Member</option>',
        '<option value="other">🧩 Other Reason</option>'
      ].join("");
    }

  function buildCheckoutConfetti() {
    var pieces = "";
    for (var index = 0; index < 26; index += 1) {
      var left = 4 + ((index * 13) % 92);
      var delay = ((index % 8) * 0.28).toFixed(2);
      var duration = (4.6 + (index % 5) * 0.55).toFixed(2);
      var size = 8 + (index % 4) * 3;
      var hue = index % 3 === 0 ? "green" : (index % 3 === 1 ? "gold" : "blue");
      pieces += '<span class="rblx-shell-checkout-confetti-piece is-' + hue + '" style="--confetti-left:' + left + '%;--confetti-delay:' + delay + 's;--confetti-duration:' + duration + 's;--confetti-size:' + size + 'px;"></span>';
    }
    return pieces;
  }

  function buildModalAdRailsMarkup() {
    return '<aside class="rblx-shell-modal-ad-rail is-left" data-rblx-modal-ad aria-label="Advertisement"><span>Advertisement</span></aside>' +
      '<aside class="rblx-shell-modal-ad-rail is-right" data-rblx-modal-ad aria-label="Advertisement"><span>Advertisement</span></aside>';
  }

  function buildAnimationMembershipGateMarkup() {
    return (
      '<div class="rblx-shell-membership-gate" id="rblxShellAnimationGate" aria-hidden="true">' +
        '<div class="rblx-shell-membership-gate-card" role="dialog" aria-modal="true" aria-labelledby="rblxShellAnimationGateTitle">' +
          '<h3 id="rblxShellAnimationGateTitle">Animations is available with <span class="rblx-shell-gate-plus">Plus</span> or <span class="rblx-shell-gate-pro">Pro</span>.</h3>' +
          '<p>Choose a membership to unlock the animation tool and the creator benefits that come with it.</p>' +
          '<div class="rblx-shell-gate-benefits"><section><strong>Plus</strong><span>30 AI Credits Every Month</span><span>Animation Studio</span><span>Bulk Downloads (1-5)</span><span>Much More</span></section><section><strong>Pro</strong><span>Everything from Plus</span><span>200 AI Credits Every Month</span><span>' + licenseIcon + 'Discord Bot License</span><span>Bulk Downloads (5-10)</span><span>Much More to Offer</span></section></div>' +
          '<div class="rblx-shell-membership-gate-actions"><button class="rblx-shell-membership-gate-cancel" type="button" data-rblx-animation-gate-cancel="true">Cancel</button><a class="rblx-shell-membership-gate-button" href="./subscriptions">View Plans</a></div>' +
          '</div>' +
        buildModalAdRailsMarkup() +
      '</div>'
    );
  }

  function initAnimationMembershipGate() {
    var gate = document.getElementById("rblxShellAnimationGate");
    if (!gate || gate.dataset.rblxBound === "true") return;
    gate.dataset.rblxBound = "true";

    function hasAnimationAccess(state) {
      var plan = String(state && state.plan || "").toLowerCase();
      return plan === "plus" || plan === "pro";
    }

    var title = gate.querySelector("#rblxShellAnimationGateTitle");
    var copy = gate.querySelector(".rblx-shell-membership-gate-card > p");
    var defaultTitle = title ? title.innerHTML : "";
    var defaultCopy = copy ? copy.textContent : "";
    function showGate(options) {
      var settings = options && typeof options === "object" ? options : {};
      if (title) title.innerHTML = settings.title || defaultTitle;
      if (copy) copy.textContent = settings.copy || defaultCopy;
      gate.classList.add("is-open");
      gate.setAttribute("aria-hidden", "false");
      mountModalVerticalAds(gate);
    }

    window.RBLXToolsMembershipGate = {
      open: function (options) { showGate(options); }
    };

    var cancelButton = gate.querySelector("[data-rblx-animation-gate-cancel]");
    if (cancelButton) cancelButton.addEventListener("click", function () {
      gate.classList.remove("is-open");
      gate.setAttribute("aria-hidden", "true");
    });

    document.addEventListener("click", function (event) {
      if (event.defaultPrevented || (typeof event.button === "number" && event.button !== 0) || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      var href = String(link.getAttribute("href") || "");
      var path = href.split("?")[0].split("#")[0].replace(/^\.\//, "").replace(/\.html$/i, "");
      if (path !== "animation-spoofer") return;

      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();

      function continueOrGate(state) {
        if (hasAnimationAccess(state)) {
          window.location.href = href;
          return;
        }
        showGate();
      }

      if (shellState.authResolved) {
        continueOrGate(shellState.currentUser);
        return;
      }
      resolveUserState().then(function (state) {
        shellState.authResolved = true;
        updateAuthUi(state);
        continueOrGate(state);
      }).catch(function () {
        continueOrGate(getImmediateUserState());
      });
    }, true);
  }

  function initLoginRequiredNavigation() {
    if (!document.body || document.body.dataset.rblxLoginNavigationBound === "true") return;
    document.body.dataset.rblxLoginNavigationBound = "true";

    // Store and studio pages are public previews. Their individual actions gate login.
    var protectedPages = {};
    var freeToolPages = {
      "template-downloader": true,
      "template-background-changer": true,
      "ugc-downloader": true,
      "media-downloader": true,
      "audio-downloader": true,
      "robux-calculator": true
    };

    document.addEventListener("click", function (event) {
      if (event.defaultPrevented || (typeof event.button === "number" && event.button !== 0) || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      var href = String(link.getAttribute("href") || "");
      var path = href.split("?")[0].split("#")[0].replace(/^\.\//, "").replace(/\.html$/i, "");
      if (freeToolPages[path]) return;
      var message = protectedPages[path];
      if (!message) return;

      function continueOrPrompt(state) {
        if (state && state.loggedIn) {
          window.location.href = href;
          return;
        }
        openAuthModal({ mode: "login", message: message, returnTo: getCleanCurrentUrl() });
      }

      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();

      if (shellState.authResolved) {
        continueOrPrompt(shellState.currentUser);
        return;
      }
      resolveUserState().then(function (state) {
        shellState.authResolved = true;
        updateAuthUi(state);
        continueOrPrompt(state);
      }).catch(function () {
        continueOrPrompt(getImmediateUserState());
      });
    }, true);
  }

  function getToken() {
    try { return shellState.chatAuthToken || sessionStorage.getItem(ACTIVE_SESSION_TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || ""; }
    catch (_error) { return ""; }
  }

  function clearLegacyAuthTokenCache() {
    try { localStorage.removeItem(TOKEN_KEY); } catch (_error) {}
  }

  function readStorage(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (_error) {
      return fallback;
    }
  }

  function readRawStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch (_error) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_error) {}
  }

  function readToolActivityCache() {
    var value = readStorage(TOOL_ACTIVITY_CACHE_KEY, null);
    return Array.isArray(value) ? value : [];
  }

  function writeToolActivityCache(entries) {
    writeStorage(TOOL_ACTIVITY_CACHE_KEY, Array.isArray(entries) ? entries.slice(-80) : []);
  }

  function getInitials(value) {
    var text = String(value || "").trim();
    if (!text) return "R";
    var parts = text.split(/\s+/).filter(Boolean);
    if (!parts.length) return "R";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].slice(0, 1) + parts[1].slice(0, 1)).toUpperCase();
  }

  function getEmailNamePart(value) {
    var text = String(value || "").trim();
    if (!text) return "";
    return text.split("@")[0].trim();
  }

  function maskEmailAddress(value) {
    var text = String(value || "").trim();
    if (!text || text.indexOf("@") === -1) return "";
    var parts = text.split("@");
    var local = parts[0] || "";
    var domain = parts.slice(1).join("@");
    if (!local || !domain) return "";
    var keep = Math.min(3, Math.max(1, local.length));
    return local.slice(0, keep) + "***@" + domain;
  }

  function getCurrentActivityActorName() {
    var currentUser = shellState.currentUser || {};
    var currentProfile = shellState.currentProfile || readSavedProfile(currentUser.userId);
    var profileName = String(currentProfile && currentProfile.displayName || "").trim();
    if (profileName) return profileName;

    var userName = String(currentUser.displayName || currentUser.username || "").trim();
    if (userName) return userName;

    var cachedUser = getCachedAuthUser();
    var cachedDisplayName = String(cachedUser && (cachedUser.displayName || cachedUser.username || cachedUser.name) || "").trim();
    if (cachedDisplayName) return cachedDisplayName;

    var cachedEmailName = getEmailNamePart(cachedUser && cachedUser.email);
    if (cachedEmailName) return cachedEmailName;

    return "Guest";
  }

  function resolveToolActivityActor(message, defaultActorName) {
    var safeDefault = String(defaultActorName || "").trim() || "Guest";
    var messageId = String(message && message.id || "").trim();
    var toolName = String(message && message.text || "").trim();
    var messageCreatedAt = new Date(message && message.createdAt || "").getTime();
    if (!messageId || !toolName || !messageCreatedAt) {
      return safeDefault;
    }

    var cache = readToolActivityCache();
    var pinned = null;
    var pending = [];

    for (var index = 0; index < cache.length; index += 1) {
      var entry = cache[index];
      if (!entry || typeof entry !== "object") continue;
      if (String(entry.messageId || "").trim() === messageId && String(entry.actorName || "").trim()) {
        pinned = String(entry.actorName || "").trim();
        break;
      }
      if (!entry.messageId && String(entry.toolName || "").trim() === toolName) {
        pending.push(entry);
      }
    }

    if (pinned) {
      return pinned;
    }

    var matchedEntry = null;
    var matchedIndex = -1;
    for (var pendingIndex = 0; pendingIndex < pending.length; pendingIndex += 1) {
      var candidate = pending[pendingIndex];
      var candidateTime = new Date(candidate.createdAt || "").getTime();
      if (!candidateTime) continue;
      var delta = Math.abs(candidateTime - messageCreatedAt);
      if (delta > 2 * 60 * 1000) continue;
      matchedEntry = candidate;
      matchedIndex = cache.indexOf(candidate);
      break;
    }

    if (!matchedEntry || matchedIndex < 0) {
      return safeDefault;
    }

    cache[matchedIndex] = {
      messageId: messageId,
      toolName: toolName,
      actorName: String(matchedEntry.actorName || "").trim(),
      createdAt: message && message.createdAt ? String(message.createdAt) : matchedEntry.createdAt
    };
    writeToolActivityCache(cache);
    return String(matchedEntry.actorName || "").trim() || safeDefault;
  }

  function getPreferredUserName(user, payload) {
    var source = user || {};
    var extra = payload || {};
    var savedProfile = source && source.id ? readSavedProfile(String(source.id)) : null;
    var candidates = [
      savedProfile && savedProfile.displayName,
      extra.displayName,
      source.displayName,
      source.username,
      source.name,
      getEmailNamePart(source.email),
      "Member"
    ];
    for (var index = 0; index < candidates.length; index += 1) {
      var candidate = String(candidates[index] || "").trim();
      // "Guest" is a visitor-only label. It can linger in an older local
      // profile record, but must never replace a verified account identity.
      if (candidate && !/^guest$/i.test(candidate)) return candidate;
    }
    return "Member";
  }

  function getCachedAuthUser() {
    var raw = readRawStorage(USER_KEY) || "";
    if (!raw) raw = readRawStorage(SESSION_SNAPSHOT_KEY) || "";
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (parsed && parsed.user && typeof parsed.user === "object") {
        return parsed.user;
      }
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (_error) {
      return null;
    }
  }

  function clearVerifiedSessionSnapshot() {
    try { localStorage.removeItem(SESSION_SNAPSHOT_KEY); } catch (_error) {}
  }

  function saveCachedAuthUser(user) {
    try {
      if (user && typeof user === "object") {
        localStorage.setItem(USER_KEY, JSON.stringify(user));
        localStorage.setItem(SESSION_SNAPSHOT_KEY, JSON.stringify({
          user: user,
          verifiedAt: Date.now()
        }));
        localStorage.setItem(PLUS_STATUS_KEY, JSON.stringify({
          isPlus: hasPlusFromPayload(user),
          updatedAt: Date.now()
        }));
      } else {
        localStorage.removeItem(USER_KEY);
        localStorage.removeItem(PLUS_STATUS_KEY);
      }
    } catch (_error) {}
  }

  function writeCachedPlusStatus(isPlus) {
    try {
      localStorage.setItem(PLUS_STATUS_KEY, JSON.stringify({
        isPlus: Boolean(isPlus),
        updatedAt: Date.now()
      }));
    } catch (_error) {}
  }

  function dispatchMembershipUpdate(detail) {
    try {
      window.dispatchEvent(new CustomEvent("rblxtools-membership-updated", {
        detail: detail || {}
      }));
    } catch (_error) {}
  }

  function getDeviceId() {
    try {
      var stored = localStorage.getItem(DEVICE_KEY) || "";
      if (!stored) {
        stored = "device-" + Math.random().toString(16).slice(2) + Date.now().toString(16);
        localStorage.setItem(DEVICE_KEY, stored);
      }
      return stored;
    } catch (_error) {
      return "device-fallback";
    }
  }

  function loadSocketScript() {
    if (window.io) return Promise.resolve(window.io);
    if (window.__rblxSocketScriptPromise) return window.__rblxSocketScriptPromise;

    window.__rblxSocketScriptPromise = new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-rblx-socket="true"]');
      if (existing) {
        existing.addEventListener("load", function () { resolve(window.io); }, { once: true });
        existing.addEventListener("error", function () { reject(new Error("Could not load live chat.")); }, { once: true });
        return;
      }

      var script = document.createElement("script");
      script.src = API_BASE + "/socket.io/socket.io.js";
      script.async = true;
      script.defer = true;
      script.setAttribute("data-rblx-socket", "true");
      script.onload = function () { resolve(window.io); };
      script.onerror = function () { reject(new Error("Could not load live chat.")); };
      document.head.appendChild(script);
    });

    return window.__rblxSocketScriptPromise;
  }

  function getSocketChatIdentity() {
    var currentProfile = shellState.currentProfile || readSavedProfile(shellState.currentUser && shellState.currentUser.userId);
    var isLoggedIn = Boolean(shellState.currentUser && shellState.currentUser.loggedIn);
    var fallbackName = isLoggedIn
      ? (currentProfile.displayName || shellState.currentUser.displayName || shellState.currentUser.username || "Member")
      : "Guest";
    var guestId = isLoggedIn ? "" : getGuestHash();

    return {
      deviceId: shellState.deviceId || getDeviceId(),
      room: "rblxtools-main",
      userId: shellState.currentUser && shellState.currentUser.userId ? String(shellState.currentUser.userId) : guestId,
      displayName: currentProfile.displayName || fallbackName,
      username: currentProfile.displayName || (shellState.currentUser && shellState.currentUser.username) || fallbackName,
      avatarUrl: currentProfile.avatarUrl || "",
      bio: currentProfile.bio || "",
      isPlus: shellState.currentUser && ["plus", "pro"].includes(String(shellState.currentUser.plan || "").toLowerCase()),
      isGuest: !isLoggedIn,
      plan: shellState.currentUser && shellState.currentUser.plan ? shellState.currentUser.plan : "guest",
      favoriteTools: []
    };
  }

  function getSocketJoinPayload() {
    var identity = getSocketChatIdentity();
    return {
      room: "rblxtools-main",
      deviceId: shellState.deviceId || getDeviceId(),
      userId: identity.userId,
      displayName: identity.displayName,
      username: identity.username,
      avatarUrl: identity.avatarUrl,
      bio: identity.bio,
      isPlus: identity.isPlus,
      isGuest: identity.isGuest,
      plan: identity.plan,
      favoriteTools: identity.favoriteTools || [],
      authToken: shellState.chatAuthToken || ""
    };
  }

  function setChatAuthToken(token) {
    var nextToken = String(token || "").trim();
    var changed = shellState.chatAuthToken !== nextToken;
    shellState.chatAuthToken = nextToken;
    try {
      if (nextToken) sessionStorage.setItem(ACTIVE_SESSION_TOKEN_KEY, nextToken);
      else sessionStorage.removeItem(ACTIVE_SESSION_TOKEN_KEY);
    } catch (_error) {
    }
    if (changed && shellState.socket && shellState.socketReady) {
      shellState.socket.emit("join-room", getSocketJoinPayload());
    }
  }

  // Tool pages are separate scripts on the same authenticated site. They need
  // the freshly issued session token after the legacy local-storage token has
  // been cleared, while keeping the token private to this browser origin.
  window.RBLXToolsAuth = window.RBLXToolsAuth || {};
  window.RBLXToolsAuth.getSessionToken = function () {
    try {
      return shellState.chatAuthToken || sessionStorage.getItem(ACTIVE_SESSION_TOKEN_KEY) || getToken();
    } catch (_error) {
      return shellState.chatAuthToken || getToken();
    }
  };

  function setChatComposeState(disabled, placeholder, statusMessage) {
    if (shellState.chatInput) {
      shellState.chatInput.disabled = Boolean(disabled);
      if (placeholder) shellState.chatInput.placeholder = placeholder;
    }
    if (shellState.chatSendButton) {
      shellState.chatSendButton.disabled = Boolean(disabled);
    }
    if (statusMessage && shellState.chatList) {
      shellState.chatList.setAttribute("data-chat-status", statusMessage);
    }
  }

  function clearModerationCountdown() {
    if (shellState.moderationCountdownTimer) {
      window.clearInterval(shellState.moderationCountdownTimer);
      shellState.moderationCountdownTimer = null;
    }
  }

  function formatRemainingDuration(ms) {
    var totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    var days = Math.floor(totalSeconds / 86400);
    var hours = Math.floor((totalSeconds % 86400) / 3600);
    var minutes = Math.floor((totalSeconds % 3600) / 60);
    var seconds = totalSeconds % 60;
    var parts = [];

    if (days) parts.push(days + "d");
    if (hours) parts.push(hours + "h");
    if (minutes) parts.push(minutes + "m");
    if (seconds || !parts.length) parts.push(seconds + "s");

    return parts.join(" ");
  }

  function setChatAlert(message, tone) {
    if (!shellState.chatAlert || !shellState.chatAlertText) return;
    clearModerationCountdown();
    if (!message) {
      shellState.chatAlert.hidden = true;
      shellState.chatAlert.className = "rblx-shell-chat-alert";
      shellState.chatAlertText.textContent = "";
      return;
    }
    shellState.chatAlert.hidden = false;
    shellState.chatAlert.className = "rblx-shell-chat-alert" + (tone ? " is-" + tone : "");
    shellState.chatAlertText.textContent = message;
  }

  function setTimedOutAlert(expiresAt) {
    if (!shellState.chatAlert || !shellState.chatAlertText) return;
    clearModerationCountdown();

    function renderCountdown() {
      var ms = new Date(expiresAt).getTime() - Date.now();
      if (ms <= 0) {
        clearModerationCountdown();
        setChatAlert("", "");
        loadPublicModerationState();
        return;
      }
      shellState.chatAlert.hidden = false;
      shellState.chatAlert.className = "rblx-shell-chat-alert is-timeout";
      shellState.chatAlertText.textContent = "You are timed out for " + formatRemainingDuration(ms) + ".";
    }

    renderCountdown();
    shellState.moderationCountdownTimer = window.setInterval(renderCountdown, 1000);
  }

  function clearRoomSpecialsTimer() {
    if (shellState.roomSpecialsTimer) {
      window.clearInterval(shellState.roomSpecialsTimer);
      shellState.roomSpecialsTimer = null;
    }
  }

  function clearChatMessageRefreshTimer() {
    if (shellState.chatMessageRefreshTimer) {
      window.clearInterval(shellState.chatMessageRefreshTimer);
      shellState.chatMessageRefreshTimer = null;
    }
  }

  function updateChatMessageRefresh() {
    clearChatMessageRefreshTimer();
    var messages = Array.isArray(shellState.chatMessages) ? shellState.chatMessages : [];
    var needsRefresh = messages.some(function (message) {
      if (!message) return false;
      if (message.specialType === "toolActivity" && message.createdAt) return true;
      if (message.specialType === "claimDrop" && message.claimDrop && message.claimDrop.expiresAt) return true;
      if (message.moderationTimeoutUntil && new Date(message.moderationTimeoutUntil).getTime() > Date.now()) return true;
      return false;
    });

    if (!needsRefresh || shellState.roomSpecialsTimer || !shellState.chatList) {
      return;
    }

    shellState.chatMessageRefreshTimer = window.setInterval(function () {
      if (!shellState.chatList) return;
      renderChatMessages(shellState.chatList, shellState.chatMessages);
    }, 1000);
  }

  function formatCountdownTo(value) {
    var targetTime = new Date(value).getTime();
    if (!targetTime) return "0s";
    return formatRemainingDuration(targetTime - (Date.now() + (shellState.serverTimeOffset || 0)));
  }

  function formatRelativeTimeSince(value) {
    var sourceTime = new Date(value).getTime();
    if (!sourceTime) return "just now";
    var elapsedMs = Math.max(0, (Date.now() + (shellState.serverTimeOffset || 0)) - sourceTime);
    var elapsedSeconds = Math.floor(elapsedMs / 1000);
    if (elapsedSeconds < 5) return "just now";
    if (elapsedSeconds < 60) return elapsedSeconds + " seconds ago";
    var elapsedMinutes = Math.floor(elapsedSeconds / 60);
    if (elapsedMinutes < 60) return elapsedMinutes + (elapsedMinutes === 1 ? " minute ago" : " minutes ago");
    var elapsedHours = Math.floor(elapsedMinutes / 60);
    if (elapsedHours < 24) return elapsedHours + (elapsedHours === 1 ? " hour ago" : " hours ago");
    var elapsedDays = Math.floor(elapsedHours / 24);
    return elapsedDays + (elapsedDays === 1 ? " day ago" : " days ago");
  }

  function buildPlusBurstMarkup(className, count) {
    var items = [];
    for (var index = 0; index < count; index += 1) {
      items.push(
        '<span class="' + className + '" style="--plus-left:' + ((index * 17) % 100) + '%;--plus-delay:' + (index * -0.18).toFixed(2) + 's;--plus-size:' + (12 + (index % 5) * 3) + 'px;">+</span>'
      );
    }
    return items.join("");
  }

  function getEventRewardLabel(rewardType, amount) {
    if (rewardType === "tokens") return String(amount || 0) + " AI tokens";
    return String(amount || 0) + " " + (rewardType === "pro" ? "Pro days" : "Plus days");
  }

  function buildRewardBurstMarkup(className, count, rewardType) {
    var items = [];
    for (var index = 0; index < count; index += 1) {
      var symbol = rewardType === "tokens" ? "AI" : (index % 2 ? "&#128296;" : "&#127913;");
      items.push('<span class="' + className + '" style="--plus-left:' + ((index * 17) % 100) + '%;--plus-delay:' + (index * -0.18).toFixed(2) + 's;--plus-size:' + (12 + (index % 5) * 3) + 'px;">' + symbol + "</span>");
    }
    return items.join("");
  }

  function renderRoomSpecials() {
    if (!shellState.chatSpecials) return;
    clearRoomSpecialsTimer();
    var specials = shellState.roomSpecials || {};
    var hasChatRain = Boolean(specials.chatRain && !specials.chatRain.ended);

    if (!hasChatRain) {
      shellState.chatSpecials.hidden = true;
      shellState.chatSpecials.innerHTML = "";
      renderChatRainOverlay();
      return;
    }

    var html = "";

    var rain = specials.chatRain;
    var rainDurationMs = Math.max(1, new Date(rain.expiresAt).getTime() - new Date(rain.createdAt || rain.expiresAt).getTime());
    var rainRemainingMs = Math.max(0, new Date(rain.expiresAt).getTime() - (Date.now() + (shellState.serverTimeOffset || 0)));
    var rainProgressPercent = Math.max(0, Math.min(100, (rainRemainingMs / rainDurationMs) * 100));
    html += (
      '<section class="rblx-shell-special-card is-rain">' +
        '<div class="rblx-shell-special-head">' +
          '<div><div class="rblx-shell-special-kicker">Chat Rain</div><h3 class="rblx-shell-special-title">' + escapeHtml(rain.title || "Live Chat Rain") + "</h3></div>" +
          '<div class="rblx-shell-special-chip">Ends In ' + escapeHtml(formatCountdownTo(rain.expiresAt)) + "</div>" +
        "</div>" +
        '<p class="rblx-shell-special-copy">Join the live chat rain for <strong>' + escapeHtml(String(rain.winnersCount || 1)) + "</strong> " + escapeHtml(String(rain.rewardType === "tokens" ? "AI token" : rain.rewardType === "pro" ? "Pro" : "Plus")) + " winner" + ((rain.winnersCount || 1) === 1 ? "" : "s") + ".</p>" +
        '<div class="rblx-shell-event-progress"><span class="rblx-shell-event-progress-fill" style="width:' + rainProgressPercent.toFixed(2) + '%;"></span></div>' +
        '<div class="rblx-shell-special-meta"><span>' + escapeHtml(String(rain.participantCount || 0)) + " joined</span><span>" + escapeHtml(getEventRewardLabel(rain.rewardType || "plus", rain.amount || rain.days)) + "</span></div>" +
        '<div class="rblx-shell-special-actions"><button class="rblx-shell-special-btn is-rain" type="button" data-special-action="join-rain">Join Rain</button></div>' +
      "</section>"
    );

    shellState.chatSpecials.hidden = false;
    shellState.chatSpecials.innerHTML = html;
    renderChatRainOverlay();
    shellState.roomSpecialsTimer = window.setInterval(function () {
      renderRoomSpecials();
      if (shellState.chatList && shellState.chatMessages && shellState.chatMessages.length) {
        renderChatMessages(shellState.chatList, shellState.chatMessages);
      }
    }, 1000);
  }

  function renderChatRainOverlay() {
    if (!shellState.chatRainOverlay || !shellState.chatSpecials || !shellState.chatBottom) return;
    var specials = shellState.roomSpecials || {};
    var hasChatRain = Boolean(specials.chatRain && !specials.chatRain.ended);
    if (!hasChatRain || shellState.chatSpecials.hidden) {
      shellState.chatRainOverlay.hidden = true;
      shellState.chatRainOverlay.innerHTML = "";
      return;
    }

    var top = shellState.chatSpecials.offsetTop + shellState.chatSpecials.offsetHeight - 6;
    var bottomInset = Math.max(12, shellState.chatBottom.offsetHeight + 12);
    shellState.chatRainOverlay.style.top = top + "px";
    shellState.chatRainOverlay.style.bottom = bottomInset + "px";
    shellState.chatRainOverlay.hidden = false;
    if (shellState.chatRainOverlay.dataset.rewardType !== String(specials.chatRain && specials.chatRain.rewardType || "plus")) {
      shellState.chatRainOverlay.innerHTML = buildRewardBurstMarkup("rblx-shell-chat-rain-plus", 72, specials.chatRain && specials.chatRain.rewardType);
      shellState.chatRainOverlay.dataset.rewardType = String(specials.chatRain && specials.chatRain.rewardType || "plus");
    }
  }

  function applyModerationState(moderation) {
    shellState.moderation = moderation || null;

    if (shellState.siteLockOverlay && shellState.siteLockReason) {
      var locked = Boolean(moderation && moderation.websiteBlacklisted);
      shellState.siteLockOverlay.classList.toggle("is-open", locked);
      shellState.siteLockOverlay.setAttribute("aria-hidden", locked ? "false" : "true");
      shellState.siteLockReason.textContent = locked
        ? (moderation.websiteBlacklistReason || "This browser is blocked from using the website.")
        : "";
    }

    if (moderation && moderation.websiteBlacklisted) {
      if (location.pathname !== "/banned" && shellState.currentUser?.loggedIn && moderation.activeActions?.some(function (action) { return action.type === "site_blacklist_account"; })) location.replace("/banned");
      setChatComposeState(true, "Website access locked", moderation.websiteBlacklistReason || "Website access locked");
      setChatAlert(moderation.websiteBlacklistReason || "This browser is blocked from using the website.", "ban");
      return;
    }

    if (moderation && moderation.chatBanned) {
      setChatComposeState(true, "You are banned from chat", moderation.chatBanReason || "You are banned from chat");
      setChatAlert(moderation.chatBanReason || "You are chat banned.", "ban");
      return;
    }

    if (moderation && moderation.chatTimeoutUntil && new Date(moderation.chatTimeoutUntil).getTime() > Date.now()) {
      setChatComposeState(true, "You are timed out from chat", "Timed out until " + new Date(moderation.chatTimeoutUntil).toLocaleString());
      setTimedOutAlert(moderation.chatTimeoutUntil);
      return;
    }

    setChatComposeState(false, "Enter a message...", "");
    setChatAlert("", "");
  }

  function applyMaintenanceState(settings) {
    shellState.maintenanceState = settings || null;
    if (!shellState.maintenanceOverlay || !shellState.maintenanceTitle || !shellState.maintenanceNotice) return;
    var enabled = Boolean(settings && settings.maintenanceEnabled);
    var currentPath = normalizePath(window.location.pathname).replace(/\.html$/i, "").replace(/\/$/, "") || "/";
    var selectedPaths = Array.isArray(settings && settings.maintenancePaths) ? settings.maintenancePaths : [];
    var targeted = selectedPaths.some(function (path) {
      return normalizePath(path).replace(/\.html$/i, "").replace(/\/$/, "") === currentPath;
    });
    var shouldShow = (enabled || targeted) && !shellState.isAdmin;
    shellState.maintenanceOverlay.classList.toggle("is-open", shouldShow);
    shellState.maintenanceOverlay.setAttribute("aria-hidden", shouldShow ? "false" : "true");
    shellState.maintenanceTitle.textContent = settings && settings.maintenanceTitle
      ? settings.maintenanceTitle
      : "Sorry, the site is under maintenance right now.";
    shellState.maintenanceNotice.textContent = settings && settings.maintenanceNotice
      ? settings.maintenanceNotice
      : "This does not mean the servers are down. The RBLXTeam is currently updating the site. Please come back later.";
  }

  async function refreshSiteMaintenanceState() {
    try {
      var response = await fetch(API_BASE + "/api/site-status", { cache: "no-store" });
      if (!response.ok) return;
      var payload = await response.json().catch(function () { return null; });
      applyMaintenanceState(payload && payload.settings ? payload.settings : null);
    } catch (_error) {
    }
  }

  function initSiteMaintenancePolling() {
    if (shellState.maintenanceRefreshTimer) return;
    refreshSiteMaintenanceState();
    shellState.maintenanceRefreshTimer = window.setInterval(refreshSiteMaintenanceState, 30000);
    window.addEventListener("focus", refreshSiteMaintenanceState);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) refreshSiteMaintenanceState();
    });
  }

  function hashText(value) {
    var text = String(value || "");
    var hash = 2166136261;
    for (var index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  function getGuestHash() {
    try {
      var key = "rblxtools_guest_hash";
      var stored = localStorage.getItem(key) || "";
      if (!stored) {
        var seed = [
          navigator.userAgent,
          navigator.language,
          navigator.platform,
          String(screen.width || 0) + "x" + String(screen.height || 0),
          String(new Date().getTimezoneOffset())
        ].join("|");
        stored = "guest-" + hashText(seed + "|" + Math.random().toString(16).slice(2));
        localStorage.setItem(key, stored);
      }
      return stored;
    } catch (_error) {
      return "guest-" + hashText(navigator.userAgent + "|" + navigator.language + "|" + navigator.platform);
    }
  }

  function readProfileFromKey(key) {
    try {
      var raw = localStorage.getItem(key) || "";
      var parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== "object") return null;
      return {
        displayName: parsed.displayName && !/^guest$/i.test(String(parsed.displayName).trim()) ? String(parsed.displayName).trim() : "",
        bio: parsed.bio ? String(parsed.bio).trim().slice(0, 150) : "",
        avatarUrl: parsed.avatarUrl ? String(parsed.avatarUrl).trim() : "",
        avatarScale: parsed.avatarScale != null ? Number(parsed.avatarScale) : 1,
        avatarX: parsed.avatarX != null ? Number(parsed.avatarX) : 50,
        avatarY: parsed.avatarY != null ? Number(parsed.avatarY) : 50
      };
    } catch (_error) {
      return null;
    }
  }

  function readSavedProfile(userId) {
    var keys = [];
    var keyPrefix = PROFILE_KEY + ":";

    if (userId) {
      keys.push(PROFILE_KEY + ":" + userId);
      keys.push(PROFILE_KEY);
    } else {
      keys.push(PROFILE_KEY);
    }

    try {
      if (!userId) {
        for (var index = 0; index < localStorage.length; index += 1) {
          var storageKey = localStorage.key(index) || "";
          if (storageKey.indexOf(keyPrefix) === 0) {
            keys.push(storageKey);
          }
        }
      }
    } catch (_error) {}

    for (var i = 0; i < keys.length; i += 1) {
      var profile = readProfileFromKey(keys[i]);
      if (profile) return profile;
    }

    return {
      displayName: "",
      bio: "",
      avatarUrl: "",
      avatarScale: 1,
      avatarX: 50,
      avatarY: 50
    };
  }

  function refreshCurrentProfile() {
    var userId = shellState.currentUser && shellState.currentUser.userId ? String(shellState.currentUser.userId) : "";
    shellState.currentProfile = readSavedProfile(userId);
    return shellState.currentProfile;
  }

  function hydratePersistentCommunityProfile() {
    var userId = shellState.currentUser && shellState.currentUser.userId ? String(shellState.currentUser.userId) : "";
    if (!userId) return Promise.resolve();
    return fetch(API_BASE + "/api/community-profile", { credentials: "include", headers: getToken() ? { Authorization: "Bearer " + getToken() } : {} })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (payload) {
        var saved = payload && payload.profile;
        if (!saved) return;
        var local = readSavedProfile(userId);
        var profile = Object.assign({}, local, {
          displayName: !/^guest$/i.test(String(saved.displayName || "").trim()) ? String(saved.displayName || "").trim() : String(local.displayName || ""),
          bio: String(saved.bio || local.bio || ""),
          avatarUrl: String(saved.avatarUrl || local.avatarUrl || "")
        });
        try { localStorage.setItem(PROFILE_KEY + ":" + userId, JSON.stringify(profile)); } catch (_error) {}
        shellState.currentProfile = profile;
        syncChatIdentity();
        if (shellState.socket && shellState.socketReady) shellState.socket.emit("join-room", getSocketJoinPayload());
      }).catch(function () {});
  }

  var liveAuthorProfiles = new Map();
  var liveAuthorTimer = 0;
  var loadingLiveAuthors = false;

  function scheduleLiveAuthors() {
    if (!liveAuthorTimer) liveAuthorTimer = window.setTimeout(refreshLiveAuthors, 80);
  }

  function updateLiveAvatar(node, profile) {
    var url = /^(?:https?:\/\/|\/(?!\/))/i.test(profile.avatarUrl) ? profile.avatarUrl : "";
    var initials = getInitials(profile.name);
    var key = url + "|" + initials;
    if (node.dataset.liveAvatarKey === key) return;
    node.dataset.liveAvatarKey = key;
    var fallback = document.createElement("span");
    fallback.textContent = initials;
    node.replaceChildren(fallback);
    if (!url) return;
    var image = document.createElement("img");
    image.alt = "";
    image.style.display = "none";
    image.addEventListener("load", function () { fallback.style.display = "none"; image.style.removeProperty("display"); }, { once:true });
    image.addEventListener("error", function () { image.remove(); }, { once:true });
    image.src = url;
    node.appendChild(image);
  }

  function updateLiveComment(node, profile) {
    var avatar = node.dataset.liveAuthorPart === "avatar" ? node : node.querySelector(".member-comment-avatar,.ai-community-comment-avatar,.ai-asset-comment-avatar");
    if (avatar) updateLiveAvatar(avatar, profile);
    var name = node.querySelector(".comment-author-name,[data-live-author-name],.ai-community-comment-user,.ai-assets-comment-head > strong");
    if (name) {
      if (name.textContent !== profile.name) name.textContent = profile.name;
      var badge = name.parentElement.querySelector(".comment-member-tag,.member-comment-tag,.rblx-shell-chat-plus-mark");
      var isPro = !profile.anonymous && profile.plan === "pro";
      var paid = !profile.anonymous && (isPro || profile.plan === "plus");
      if (paid) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = node.matches(".comment") ? "comment-member-tag" : "rblx-shell-chat-plus-mark";
          name.after(badge);
        }
        badge.classList.toggle("is-pro", isPro);
        badge.title = isPro ? "Pro member" : "Plus member";
        var mark = isPro ? String.fromCodePoint(0x1f6e0) : "+";
        if (badge.textContent !== mark) badge.textContent = mark;
      } else if (badge) badge.remove();
      if (name.matches(".ai-community-comment-user")) {
        name.classList.toggle("rblx-shell-chat-name-text", paid);
        name.classList.toggle("is-pro", isPro);
        name.classList.toggle("is-plus", profile.plan === "plus");
      }
    }
    if (profile.anonymous) {
      node.querySelectorAll("a[href*='/members/'],[data-member-profile-id],[data-asset-member-profile-id],[data-community-profile]").forEach(function (link) { link.dataset.anonymousProfile = "true"; link.removeAttribute("href"); link.setAttribute("aria-disabled", "true"); });
    }
    var links = node.matches("[data-member-profile-id]") ? [node] : node.querySelectorAll("[data-member-profile-id]");
    Array.from(links).forEach(function (link) {
      if (link.dataset.memberProfileId !== node.dataset.liveAuthor) return;
      link.dataset.memberProfileName = profile.name;
      link.dataset.memberProfileAvatar = profile.avatarUrl;
      link.dataset.memberProfilePlan = profile.plan;
      if (link.hasAttribute("aria-label")) link.setAttribute("aria-label", "Open profile for " + profile.name);
    });
  }

  async function refreshLiveAuthors() {
    liveAuthorTimer = 0;
    if (document.hidden || loadingLiveAuthors) return;
    var nodes = Array.from(document.querySelectorAll("[data-live-author]"));
    var ids = [...new Set(nodes.map(function (node) { return node.dataset.liveAuthor; }))].filter(function (id) { return /^[a-f0-9-]{36}$/i.test(id) || /^anonymous-[a-f0-9]{24}$/.test(id); });
    var now = Date.now();
    var stale = ids.filter(function (id) { return (liveAuthorProfiles.get(id)?.expiresAt || 0) <= now; });
    var changed = new Set();
    loadingLiveAuthors = true;
    try {
      for (var offset = 0; offset < stale.length; offset += 50) {
        var batch = stale.slice(offset, offset + 50);
        var response = await fetch("/api/public-author-profiles?ids=" + encodeURIComponent(batch.join(",")), { cache:"no-store" });
        if (!response.ok) break;
        var payload = await response.json();
        batch.forEach(function (id) {
          var profile = payload.profiles?.[id] || null;
          if (profile && JSON.stringify(liveAuthorProfiles.get(id)?.profile) !== JSON.stringify(profile)) changed.add(id);
          liveAuthorProfiles.set(id, { profile:profile, expiresAt:Date.now() + 24000 });
        });
      }
    } catch (_error) { /* Retry on the next refresh. */ }
    finally { loadingLiveAuthors = false; }
    var chatChanged = false;
    document.querySelectorAll("[data-live-author]").forEach(function (node) {
      var id = node.dataset.liveAuthor;
      if (node.dataset.liveAuthorPart === "chat") {
        if (changed.has(id)) chatChanged = true;
      } else {
        var profile = liveAuthorProfiles.get(id)?.profile;
        if (profile) updateLiveComment(node, profile);
      }
    });
    if (chatChanged) renderChatMessages(shellState.chatList, shellState.chatMessages);
  }

  function invalidateLiveAuthor(id) {
    var cached = liveAuthorProfiles.get(String(id));
    if (cached) cached.expiresAt = 0;
    scheduleLiveAuthors();
  }

  function initLiveAuthors() {
    var selector = "[data-live-author]";
    new MutationObserver(function (records) {
      if (records.some(function (record) {
        return Array.from(record.addedNodes).some(function (node) { return node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector)); });
      })) scheduleLiveAuthors();
    }).observe(document.body, { childList:true, subtree:true });
    document.addEventListener("visibilitychange", scheduleLiveAuthors);
    window.addEventListener("rblxtools-profile-updated", function () { invalidateLiveAuthor(shellState.currentUser?.userId); });
    window.setInterval(scheduleLiveAuthors, 25000);
    scheduleLiveAuthors();
  }

  function getMessageProfile(message) {
    var currentUser = shellState.currentUser || {};
    var currentProfile = shellState.currentProfile || readSavedProfile(currentUser.userId);
    var profile = {
      displayName: String((message && (message.displayName || message.name)) || "Unknown").trim() || "Unknown",
      userId: String((message && message.userId) || "").trim(),
      badge: String((message && message.badge) || "Free Plan").trim() || "Free Plan",
      plan: String((message && message.plan) || "").trim(),
      avatarUrl: String((message && message.avatarUrl) || "").trim(),
      avatarText: String((message && message.avatar) || "").trim(),
      bio: String((message && message.bio) || "").trim(),
      favoriteTools: Array.isArray(message && message.favoriteTools) ? message.favoriteTools.slice() : [],
      anonymous: Boolean(message?.anonymous || String(message?.userId || "").startsWith("anonymous-")),
      chatCosmeticsDisabled: Boolean(message?.chatCosmeticsDisabled),
      system: Boolean(message && message.system),
      moderationChatBanned: Boolean(message && message.moderationChatBanned),
      moderationTimeoutUntil: String((message && message.moderationTimeoutUntil) || "").trim(),
      moderationTimeoutReason: String((message && message.moderationTimeoutReason) || "").trim()
    };
    var isGuestMessage = Boolean(
      message && (
        message.badge === "Guest" ||
        message.name === "Guest" ||
        message.plan === "guest" ||
        !profile.userId
      )
    );

        if (currentProfile && profile.userId && currentUser.userId && String(profile.userId) === String(currentUser.userId)) {
      profile.displayName = currentProfile.displayName || profile.displayName;
      profile.avatarUrl = currentProfile.avatarUrl || profile.avatarUrl;
      profile.bio = currentProfile.bio || profile.bio;
    }

    if (!profile.userId) {
      profile.userId = isGuestMessage ? getGuestHash() : "N/A";
    }

    var savedProfile = profile.userId !== "N/A" ? readSavedProfile(profile.userId) : null;
    if (savedProfile) {
      profile.displayName = savedProfile.displayName || profile.displayName;
      profile.avatarUrl = savedProfile.avatarUrl || profile.avatarUrl;
      profile.bio = savedProfile.bio || profile.bio;
    }

    if (!profile.bio && currentProfile && currentProfile.bio && profile.userId && currentUser.userId && profile.userId === String(currentUser.userId)) {
      profile.bio = currentProfile.bio;
    }

    var liveProfile = liveAuthorProfiles.get(profile.userId)?.profile;
    if (liveProfile && !profile.system) {
      profile.displayName = liveProfile.name;
      profile.avatarUrl = liveProfile.avatarUrl;
      profile.plan = liveProfile.plan;
      profile.anonymous = Boolean(liveProfile.anonymous || profile.anonymous);
      profile.chatCosmeticsDisabled = Boolean(liveProfile.chatCosmeticsDisabled || profile.chatCosmeticsDisabled);
      if (profile.badge.toLowerCase() === "plus") profile.badge = liveProfile.plan;
      profile.avatarText = getInitials(liveProfile.name);
    }

    if (profile.anonymous) { profile.displayName = "Anonymous"; profile.username = "Anonymous"; profile.avatarUrl = ""; profile.avatarText = "A"; profile.bio = ""; profile.favoriteTools = []; profile.plan = "free"; profile.badge = ""; profile.chatCosmeticsDisabled = true; }
    if (!profile.avatarText) {
      profile.avatarText = getInitials(profile.displayName);
    }

    if (profile.system && (!message || message.specialType !== "toolActivity")) {
      profile.displayName = "RBLXTools Bot";
      profile.badge = "Bot";
      profile.plan = "bot";
      profile.avatarUrl = "";
      profile.avatarText = "RB";
    }

    if (!profile.plan) {
      if (profile.badge.toLowerCase() === "staff") profile.plan = "staff";
      else if (profile.badge.toLowerCase() === "plus") profile.plan = "plus";
      else if (profile.badge.toLowerCase() === "local") profile.plan = "local";
      else profile.plan = "free";
    }

    if (profile.moderationTimeoutUntil && new Date(profile.moderationTimeoutUntil).getTime() <= Date.now()) {
      profile.moderationTimeoutUntil = "";
      profile.moderationTimeoutReason = "";
    }

    return profile;
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizePath(path) {
    return String(path || "").split("?")[0].split("#")[0].toLowerCase();
  }

  var bookmarkTools = {
    "/template-downloader": "Clothing", "/template-background-changer": "Background Changer",
    "/ugc-downloader": "UGC", "/media-downloader": "Media", "/audio-downloader": "Audio",
    "/robux-calculator": "Robux Calculator", "/animation-spoofer": "Animations",
    "/ugc-ai": "AI UGC Studio", "/ai-media": "AI Media", "/ai-clothing-studio": "AI Clothing Studio",
    "/game-launcher": "Game Joiner"
  };

  function canonicalBookmarkPath(value) {
    var pathname;
    try { var url = new URL(value, location.origin + "/"); if (url.origin !== location.origin) return ""; pathname = url.pathname.toLowerCase().replace(/\.html$/, "").replace(/\/+$/, ""); } catch (_error) { return ""; }
    var aliases = { "/clothing": "/template-downloader", "/background-changer": "/template-background-changer", "/ugc": "/ugc-downloader", "/media": "/media-downloader", "/audio": "/audio-downloader", "/animations": "/animation-spoofer", "/ai-ugc": "/ugc-ai", "/ai-ugc-studio": "/ugc-ai", "/ai-ugc/index": "/ugc-ai", "/ugc-ai/index": "/ugc-ai", "/thumbnail-ai": "/ai-media", "/thumbnail-ai/index": "/ai-media", "/ai-thumbnail-studio": "/ai-media", "/ai-media/index": "/ai-media", "/ai-clothing-templates": "/ai-clothing-studio" };
    var tool = aliases[pathname] || pathname;
    return bookmarkTools[tool] ? tool : "";
  }

  function readToolBookmarks() {
    try {
      var saved = JSON.parse(localStorage.getItem("rblxtools-bookmarked-tools") || "{}");
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
      var normalized = {};
      Object.keys(saved).forEach(function (key) { var tool = canonicalBookmarkPath(key); if (tool) normalized[tool] = bookmarkTools[tool]; });
      return normalized;
    } catch (_error) { return {}; }
  }

  function renderToolBookmarks() {
    var nav = document.getElementById("rblxShellNavScroll");
    if (!nav) return;
    var group = nav.querySelector("[data-shell-tool-bookmarks]");
    if (group) group.remove();
    var items = Object.entries(readToolBookmarks());
    if (!items.length) return;
    group = document.createElement("section");
    group.className = "rblx-shell-nav-group";
    group.dataset.shellToolBookmarks = "";
    group.innerHTML = '<h3 class="rblx-shell-nav-group-title">Favorite Tools</h3>' + items.map(function (item) {
      return '<a class="rblx-shell-nav-link" href="' + item[0] + '"><span>' + escapeHtml(item[1]) + "</span></a>";
    }).join("");
    nav.prepend(group);
  }

  function buildNavMarkup() {
    var currentPath = normalizePath(window.location.pathname);
    var isLoggedIn = Boolean(shellState.currentUser && shellState.currentUser.loggedIn);
    return navGroups.map(function (group) {
      var items = group.items.filter(function (item) {
        if (item.href === "./account-overview") return isLoggedIn;
        if (item.adminOnly) return Boolean(shellState.isAdmin);
        return true;
      });
      if (!items.length) return "";

      var links = items.map(function (item) {
        var normalizedHref = normalizePath(item.href).replace("./", "/");
        var active = currentPath.endsWith(normalizedHref) || currentPath.endsWith(normalizedHref.slice(1));
        var communityBadge = item.href === "./community" && shellState.communityUnreadCount > 0
          ? '<span class="rblx-shell-nav-notification-badge" aria-label="' + shellState.communityUnreadCount + ' unread community notifications">' + (shellState.communityUnreadCount > 99 ? '99+' : shellState.communityUnreadCount) + '</span>'
          : '';
        return (
          '<a class="rblx-shell-nav-link' + (active ? ' is-active' : '') + '" href="' + item.href + '">' +
            '<span class="rblx-shell-nav-icon">' + getNavIcon(item.icon) + '</span>' +
            '<span>' + escapeHtml(item.label) + '</span>' +
            communityBadge +
            '<span class="rblx-shell-nav-tooltip">' + escapeHtml(item.label) + '</span>' +
          "</a>"
        );
      }).join("");

      return (
        '<section class="rblx-shell-nav-group">' +
          '<h3 class="rblx-shell-nav-group-title">' + escapeHtml(group.title) + "</h3>" +
          links +
        "</section>"
      );
    }).join("");
  }

  function initNavScrollCue() {
    var nav = document.getElementById("rblxShellNavScroll");
    var cue = document.getElementById("rblxShellNavScrollCue");
    if (!nav || !cue || cue.dataset.bound === "true") return;
    cue.dataset.bound = "true";
    var update = function () {
      var hasMoreBelow = nav.scrollHeight > nav.clientHeight + 4 && nav.scrollTop + nav.clientHeight < nav.scrollHeight - 4;
      cue.hidden = !hasMoreBelow;
    };
    cue.addEventListener("click", function () {
      nav.scrollTo({ top: nav.scrollHeight, behavior: "smooth" });
    });
    nav.addEventListener("scroll", update, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(update).observe(nav);
    if (window.MutationObserver) new MutationObserver(update).observe(nav, { childList: true, subtree: true });
    window.addEventListener("resize", update, { passive: true });
    window.setTimeout(update, 0);
  }


  function buildFooterLinkGroupMarkup(title, items) {
    if (!Array.isArray(items) || !items.length) return "";
    var links = items.map(function (item) {
      var externalAttrs = item.external ? ' target="_blank" rel="noopener noreferrer"' : "";
      return '<a href="' + item.href + '"' + externalAttrs + ">" + escapeHtml(item.label) + "</a>";
    }).join("");
    return (
      '<section class="rblx-shell-footer-group">' +
        '<h3 class="rblx-shell-footer-title">' + escapeHtml(title) + "</h3>" +
        '<div class="rblx-shell-footer-links">' + links + "</div>" +
      "</section>"
    );
  }

  function buildFooterMarkup() {
    var year = new Date().getFullYear();
    return (
      '<footer class="rblx-shell-footer">' +
        '<div class="rblx-shell-footer-top">' +
          '<section class="rblx-shell-footer-brand">' +
            '<a class="rblx-shell-footer-logo" href="./index" aria-label="RBLXTools home"><img src="' + getThemeLogoUrl(readSiteTheme()) + '" alt=""><span>RBLX<span>Tools</span></span></a>' +
            '<h2>Creator tools, cleaner workflows, and more ways to earn.</h2>' +
            '<p>Browse creator tools, discover affiliate earnings, and move between every part of RBLXTools from one place.</p>' +
          "</section>" +
          '<div class="rblx-shell-footer-grid">' +
            buildFooterLinkGroupMarkup("Tools", [
              { href: "./index", label: "Home" },
              { href: "./template-downloader", label: "Clothing" },
              { href: "./template-background-changer", label: "Background Changer" },
              { href: "./ugc-downloader", label: "UGC" },
              { href: "./media-downloader", label: "Media" },
              { href: "./audio-downloader", label: "Audio" },
              { href: "./robux-calculator", label: "Robux Calculator" },
              { href: "./animation-spoofer", label: "Animations" }
            ]) +
            buildFooterLinkGroupMarkup("Account", [
              { href: "./subscriptions", label: "Subscriptions" },
              { href: "./wheel-of-fortune", label: "Wheel of Fortune" },
              { href: "./account-settings", label: "Account Settings" },
              { href: "https://discord.gg/TMmBQgYK32", label: "Discord", external: true },
              { href: "./login", label: "Login / Sign Up" }
            ]) +
            buildFooterLinkGroupMarkup("Info", [
              { href: "./about-us", label: "About Us" },
              { href: "./leaderboards", label: "Leaderboards" },
              { href: "./privacy-policy", label: "Privacy Policy" },
              { href: "./terms-and-conditions", label: "Terms & Conditions" }
            ]) +
            '<section class="rblx-shell-footer-group">' +
              '<h3 class="rblx-shell-footer-title">Community</h3>' +
              '<div class="rblx-shell-footer-links">' +
                '<a href="https://discord.gg/TMmBQgYK32" target="_blank" rel="noopener noreferrer">Discord</a>' +
                '<a href="https://x.com/Reese28575571" target="_blank" rel="noopener noreferrer">X</a>' +
                '<a href="https://www.youtube.com/@OfficialRBLXTools" target="_blank" rel="noopener noreferrer">YouTube</a>' +
                '<a href="https://www.twitch.tv/2muchreese" target="_blank" rel="noopener noreferrer">Twitch</a>' +
              "</div>" +
              '<div class="rblx-shell-footer-socials">' +
                '<a href="https://discord.gg/TMmBQgYK32" target="_blank" rel="noopener noreferrer" aria-label="Discord">' + getSocialIcon("discord") + "</a>" +
                '<a href="https://x.com/Reese28575571" target="_blank" rel="noopener noreferrer" aria-label="X">' + getSocialIcon("x") + "</a>" +
                '<a href="https://www.youtube.com/@OfficialRBLXTools" target="_blank" rel="noopener noreferrer" aria-label="YouTube">' + getSocialIcon("youtube") + "</a>" +
                '<a href="https://www.twitch.tv/2muchreese" target="_blank" rel="noopener noreferrer" aria-label="Twitch">' + getSocialIcon("twitch") + "</a>" +
              "</div>" +
            "</section>" +
          "</div>" +
        "</div>" +
        '<div class="rblx-shell-footer-bottom">' +
          '<span>© ' + year + ' RBLXTools. All rights reserved.</span>' +
          '<span>Built for Roblox creator workflows, cleaner access, and easier navigation.</span>' +
        "</div>" +
      "</footer>"
    );
  }

  function buildAuthMarkup() {
    var currentUser = shellState.currentUser || {};
    var currentProfile = shellState.currentProfile || readSavedProfile(currentUser.userId);
    var displayName = String(currentProfile && currentProfile.displayName || currentUser.displayName || "").trim();
    var maskedEmail = maskEmailAddress(currentUser.email);
    var title = displayName || maskedEmail || currentUser.username || "My Account";
    var rank = currentUser.rewardsRank || {};
    var levelLabel = rank && rank.name ? ("Level " + Number(rank.level || 1) + " · " + String(rank.name)) : "";
    var subtitle = levelLabel || (displayName ? (maskedEmail || "Personal profile") : "Personal profile");
    var avatarUrl = String(currentProfile && currentProfile.avatarUrl || "").trim();
    var avatarFallback = getInitials(displayName || getEmailNamePart(currentUser.email) || currentUser.username || "R");
    var isPro = String(currentUser.plan || "").toLowerCase() === "pro";
    var isPlus = String(currentUser.plan || "").toLowerCase() === "plus";
    var xpProgress = getHeaderXpProgress(currentUser);
    if (currentUser.loggedIn) {
      return (
        '<div class="rblx-shell-auth" id="rblxShellAuth">' +
          '<a class="rblx-shell-header-token-balance" id="rblxShellTokenBanner" href="./ai-tokens"><small>AI Tokens</small><strong id="rblxShellTokenBalance">' + (currentUser.aiTokens != null ? String(currentUser.aiTokens) : "0") + '</strong><span class="rblx-shell-token-bonus-popover" id="rblxShellTokenBonusPopover" hidden></span></a>' +
          '<a class="rblx-shell-header-token-balance" href="./rewards"><small>Points</small><strong id="rblxShellPointsBalance">' + (currentUser.rewardPoints != null ? String(currentUser.rewardPoints) : "0") + '</strong></a>' +
          '<a class="rblx-shell-referral-balance" href="./affiliate-marketing"><span id="rblxShellReferralBalance">$0.00</span><small>Your balance</small></a>' +
          (shellState.currentUser && shellState.currentUser.loggedIn ? '<button class="rblx-shell-streak-trigger" type="button" data-shell-daily-streak="true" aria-label="Open daily streak" title="Daily streak"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="15" rx="3"></rect><path d="M8 3v6m8-6v6M4 11h16m-12 4h2m2 0h2m2 0h1m-9 3h2m2 0h2"></path></svg><span class="rblx-shell-notification-count" id="rblxDailyStreakBadge" aria-hidden="true" hidden>1</span></button>' : '') +
          '<details class="rblx-shell-notification-menu" id="rblxShellNotificationMenu">' +
            '<summary class="rblx-shell-notification-trigger" aria-label="Open notifications">' +
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 10.5a6 6 0 0 0-12 0c0 7-2.5 7-2.5 8.5h17C20.5 17.5 18 17.5 18 10.5ZM9.5 21h5"></path></svg>' +
              '<span class="rblx-shell-notification-count" id="rblxShellNotificationCount"' + (shellState.communityUnreadCount > 0 ? '' : ' hidden') + '>' + (shellState.communityUnreadCount > 99 ? '99+' : shellState.communityUnreadCount) + '</span>' +
            '</summary>' +
            '<div class="rblx-shell-notification-panel">' +
              '<div class="rblx-shell-notification-head"><button type="button" class="rblx-shell-mobile-panel-back" data-shell-mobile-panel-back="true">‹ Navigation</button><strong>Notifications</strong><button type="button" data-shell-notifications-read-all="true">Mark all read</button></div>' +
              '<div class="rblx-shell-notification-list" id="rblxShellNotificationList"></div>' +
            '</div>' +
          '</details>' +
          '<details class="rblx-shell-profile-menu">' +
            '<summary class="rblx-shell-profile-menu-summary" aria-label="Open account menu">' +
              '<span class="rblx-shell-profile-card' + (isPro ? ' is-pro' : (isPlus ? ' is-plus' : '')) + '">' +
                ((isPro || isPlus) ? ('<span class="rblx-shell-profile-card-pluses" aria-hidden="true">' + (isPro ? buildHeaderProfileProMarkup() : buildHeaderProfilePlusMarkup()) + '</span>') : '') +
                '<span class="rblx-shell-profile-card-avatar' + (avatarUrl ? ' has-image' : '') + '">' +
                  (avatarUrl
                    ? ('<img src="' + escapeHtml(avatarUrl) + '" alt="" />')
                    : ('<span class="rblx-shell-profile-card-fallback">' + escapeHtml(avatarFallback) + '</span>')) +
                '</span>' +
                '<span class="rblx-shell-profile-card-copy">' +
                  '<span class="rblx-shell-profile-card-title">' + escapeHtml(title) + '</span>' +
                  '<span class="rblx-shell-profile-card-subtitle">' + escapeHtml(subtitle) + '</span>' +
                  '<span class="rblx-shell-profile-xp" title="' + escapeHtml(xpProgress.label) + '" aria-label="' + escapeHtml(xpProgress.label) + '"><span class="rblx-shell-profile-xp-track"><i style="width:' + xpProgress.percent + '%"></i></span></span>' +
                '</span>' +
                '<span class="rblx-shell-profile-card-arrow" aria-hidden="true">' +
                  '<svg viewBox="0 0 20 20"><path d="M5.6 7.4a1 1 0 0 1 1.4 0L10 10.38l2.99-2.99a1 1 0 1 1 1.41 1.42l-3.7 3.69a1 1 0 0 1-1.4 0L5.6 8.82a1 1 0 0 1 0-1.42Z"/></svg>' +
                '</span>' +
              '</span>' +
            '</summary>' +
            '<div class="rblx-shell-profile-menu-panel">' +
              '<button class="rblx-shell-mobile-panel-back" type="button" data-shell-mobile-panel-back="true">‹ Navigation</button>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./account-settings">Account Settings</a>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./site-settings">Site Settings</a>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./payments-billing">Payments &amp; Billing</a>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./promotions">Promotions</a>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./affiliate-marketing">Affiliate Marketing</a>' +
              '<a class="rblx-shell-profile-menu-item" target="_self" href="./wheel-of-fortune">Wheel of Fortune</a>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./quests-levels">Quests &amp; Levels</a>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./rake-back">Rake Back</a>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./my-transactions">My Transactions</a>' +
              '<a class="rblx-shell-profile-menu-item" data-shell-account-page="true" target="_self" href="./bot-dashboard">Bot Dashboard</a>' +
              '<button class="rblx-shell-profile-menu-item is-danger" type="button" data-shell-logout="true">Log Out</button>' +
            "</div>" +
          "</details>" +
        "</div>"
      );
    }

    return (
      '<div class="rblx-shell-auth is-guest" id="rblxShellAuth">' +
        '<a class="rblx-shell-btn rblx-shell-login-button" href="./login">Login / Sign Up</a>' +
      "</div>"
    );
  }

  function getHeaderXpProgress(user) {
    var tiers = [
      { level: 1, name: "Builder", xp: 0 },
      { level: 2, name: "Creator", xp: 10000 },
      { level: 3, name: "Architect", xp: 50000 },
      { level: 4, name: "Tycoon", xp: 150000 },
      { level: 5, name: "Visionary", xp: 500000 },
      { level: 6, name: "Legend", xp: 1500000 }
    ];
    var rank = user && user.rewardsRank || {};
    var level = Math.max(1, Number(rank.level || 1));
    var current = tiers.filter(function (tier) { return tier.level === level; })[0] || tiers[0];
    var next = tiers.filter(function (tier) { return tier.level === level + 1; })[0] || null;
    var lifetimeXp = Math.max(0, Number(user && user.lifetimeXp || 0));
    if (!next) return { percent: 100, label: "Maximum level reached" };
    var span = Math.max(1, next.xp - current.xp);
    var percent = Math.max(0, Math.min(100, ((lifetimeXp - current.xp) / span) * 100));
    return { percent: Math.round(percent * 10) / 10, label: Math.max(0, next.xp - lifetimeXp).toLocaleString() + " XP to " + next.name };
  }

  async function logoutCurrentUser() {
    try {
      await fetch(API_BASE + "/auth/logout", { method: "POST", credentials: "include" });
    } catch (_error) {
    }
    shellState.authGeneration += 1;
    shellState.sessionCheckPromise = null;
    clearLegacyAuthTokenCache();
    setChatAuthToken("");
    saveCachedAuthUser(null);
    clearVerifiedSessionSnapshot();
    writeCachedPlusStatus(false);
    updateAuthUi(getImmediateUserState());
    refreshCurrentProfile();
    if (shellState.socket && shellState.socketReady) {
      shellState.socket.emit("join-room", getSocketJoinPayload());
    }
    window.location.href = "./index";
  }

  function buildStatusPlusMarkup() {
    var specs = [
      ["12%", "56%", "11px", "-0.4s", "0.18"],
      ["28%", "24%", "13px", "-1.5s", "0.26"],
      ["44%", "66%", "10px", "-2.2s", "0.16"],
      ["61%", "20%", "14px", "-3.0s", "0.22"],
      ["76%", "62%", "12px", "-1.1s", "0.18"],
      ["90%", "30%", "10px", "-2.7s", "0.15"]
    ];

    return specs.map(function (spec) {
      return '<span class="rblx-shell-status-plus" style="--status-plus-left:' + spec[0] + ';--status-plus-top:' + spec[1] + ';--status-plus-size:' + spec[2] + ';--status-plus-delay:' + spec[3] + ';--status-plus-opacity:' + spec[4] + ';">+</span>';
    }).join("");
  }

  function buildHeaderProfilePlusMarkup() {
    var specs = [
      ["16%", "62%", "10px", "-0.8s", "0.16"],
      ["34%", "24%", "12px", "-2.0s", "0.24"],
      ["57%", "68%", "9px", "-1.2s", "0.14"],
      ["78%", "28%", "11px", "-2.8s", "0.18"]
    ];

    return specs.map(function (spec) {
      return '<span class="rblx-shell-profile-card-plus" style="--profile-card-plus-left:' + spec[0] + ';--profile-card-plus-top:' + spec[1] + ';--profile-card-plus-size:' + spec[2] + ';--profile-card-plus-delay:' + spec[3] + ';--profile-card-plus-opacity:' + spec[4] + ';">+</span>';
    }).join("");
  }

  function buildHeaderProfileProMarkup() {
    var specs = [["16%", "62%", "10px", "-0.8s", "0.32"], ["34%", "24%", "12px", "-2.0s", "0.42"], ["57%", "68%", "9px", "-1.2s", "0.28"], ["78%", "28%", "11px", "-2.8s", "0.36"]];
    return specs.map(function (spec) {
      return '<span class="rblx-shell-profile-card-plus rblx-shell-profile-card-pro" style="--profile-card-plus-left:' + spec[0] + ';--profile-card-plus-top:' + spec[1] + ';--profile-card-plus-size:' + spec[2] + ';--profile-card-plus-delay:' + spec[3] + ';--profile-card-plus-opacity:' + spec[4] + ';">&#128736;</span>';
    }).join("");
  }

  function buildSitePlusBackdropMarkup() {
    var specs = [
      ["6%", "12%", "18px", "8.4s", "-1.2s", "0.12"],
      ["15%", "34%", "14px", "7.1s", "-3.8s", "0.10"],
      ["24%", "72%", "20px", "9.0s", "-2.4s", "0.14"],
      ["38%", "18%", "16px", "7.8s", "-0.6s", "0.11"],
      ["46%", "58%", "13px", "8.7s", "-3.4s", "0.10"],
      ["59%", "26%", "21px", "9.3s", "-1.9s", "0.13"],
      ["66%", "82%", "15px", "7.0s", "-4.1s", "0.10"],
      ["78%", "12%", "19px", "8.8s", "-2.7s", "0.13"],
      ["88%", "48%", "14px", "7.6s", "-1.3s", "0.11"],
      ["92%", "80%", "17px", "8.2s", "-3.9s", "0.12"]
    ];

    return specs.map(function (spec) {
      return '<span class="rblx-shell-plus-sigil" style="--bg-plus-left:' + spec[0] + ';--bg-plus-top:' + spec[1] + ';--bg-plus-size:' + spec[2] + ';--bg-plus-duration:' + spec[3] + ';--bg-plus-delay:' + spec[4] + ';--bg-plus-opacity:' + spec[5] + ';">+</span>';
    }).join("");
  }

  function ensureSitePlusBackdrop() {
    if (!document.body || document.getElementById("rblxShellPlusBackdrop")) return;
    var layer = document.createElement("div");
    layer.className = "rblx-shell-plus-backdrop";
    layer.id = "rblxShellPlusBackdrop";
    layer.setAttribute("aria-hidden", "true");
    layer.innerHTML = buildSitePlusBackdropMarkup();
    document.body.appendChild(layer);
  }

  function applyPlanAtmosphere(plan) {
    if (!document.body) return;
    var normalizedPlan = String(plan || "guest").toLowerCase();
    var tier = normalizedPlan === "pro" ? "pro" : normalizedPlan === "plus" ? "plus" : "free";
    document.body.classList.toggle("rblx-shell-plus-user", tier === "plus");
    document.body.classList.toggle("rblx-shell-pro-user", tier === "pro");
    document.body.classList.toggle("rblx-shell-free-user", tier === "free");

    var layer = document.getElementById("rblxPlanAtmosphere");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "rblxPlanAtmosphere";
      layer.setAttribute("aria-hidden", "true");
      document.body.insertBefore(layer, document.body.firstChild);
    }

    if (layer.dataset.plan === tier) return;
    layer.dataset.plan = tier;
    layer.className = "rblx-plan-atmosphere is-" + tier;
    if (tier === "free") {
      layer.innerHTML = "";
      return;
    }

    var mark = tier === "pro" ? "&#128736;" : "+";
    var marks = [];
    for (var index = 0; index < 9; index += 1) marks.push("<span>" + mark + "</span>");
    layer.innerHTML = marks.join("");
  }

  function buildShellMarkup() {
    return (
      '<div class="rblx-shell" id="rblxShellRoot">' +
        '<header class="rblx-shell-header">' +
          '<a class="rblx-shell-brand" href="./index">' +
            '<span class="rblx-shell-brand-mark"><img src="' + getThemeLogoUrl(readSiteTheme()) + '" alt="RBLXTools"></span>' +
            '<span class="rblx-shell-brand-text">' +
              '<span class="rblx-shell-brand-title">RBLXTools</span>' +
              '<span class="rblx-shell-brand-subtitle">Roblox creator toolkit</span>' +
            "</span>" +
          "</a>" +
          buildHeaderNavigationMarkup() +
          '<button class="rblx-mobile-side-menu-button" type="button" id="rblxMobileSideMenuButton" aria-label="Open navigation" aria-expanded="false"><i></i><i></i><i></i></button>' +
          '<div class="rblx-shell-header-actions">' +
            buildAuthMarkup() +
          "</div>" +
        "</header>" +
        '<div class="rblx-shell-body">' +
          '<aside class="rblx-shell-left">' +
            '<div class="rblx-shell-left-inner">' +
              '<div class="rblx-shell-panel-head">' +
                '<h2 class="rblx-shell-panel-title">Navigation</h2>' +
                '<button class="rblx-shell-toggle" type="button" id="rblxShellLeftToggle" aria-label="Toggle navigation">' + getToggleIcon() + '</button>' +
              "</div>" +
              '<div class="rblx-shell-nav-scroll" id="rblxShellNavScroll">' + buildNavMarkup() + '<button class="rblx-shell-nav-scroll-cue" id="rblxShellNavScrollCue" type="button" hidden><span>Scroll down for more</span><b aria-hidden="true">↓</b></button></div>' +
              '<div class="rblx-shell-left-foot">' +
                '<div class="rblx-shell-plan-rotator" id="rblxShellPlanRotator"><a class="rblx-shell-mini-banner rblx-shell-mini-banner-pro" data-rblx-plan-slide="pro" href="./subscriptions"><strong>Pro Plan</strong><span>$5.00 / month</span><i class="rblx-shell-plan-timer"><b></b></i></a><a class="rblx-shell-mini-banner rblx-shell-mini-banner-plus" data-rblx-plan-slide="plus" href="./subscriptions"><strong>Plus Plan</strong><span>$1.00 / month</span><i class="rblx-shell-plan-timer"><b></b></i></a></div>' +
                '<div class="rblx-shell-socials">' +
                  '<a href="https://x.com/Reese28575571" target="_blank" rel="noreferrer" aria-label="X">' + getSocialIcon("x") + '</a>' +
                  '<a href="https://www.youtube.com/@OfficialRBLXTools" target="_blank" rel="noreferrer" aria-label="YouTube">' + getSocialIcon("youtube") + '</a>' +
                  '<a href="https://discord.gg/TMmBQgYK32" target="_blank" rel="noreferrer" aria-label="Discord">' + getSocialIcon("discord") + '</a>' +
                  '<a href="https://www.twitch.tv/2muchreese" target="_blank" rel="noreferrer" aria-label="Twitch">' + getSocialIcon("twitch") + '</a>' +
                "</div>" +
              "</div>" +
            "</div>" +
          "</aside>" +
          '<div class="rblx-shell-center" role="main">' +
            '<section class="rblx-shell-renewal-notice" id="rblxShellRenewalNotice" hidden role="status"><span id="rblxShellRenewalNoticeMessage"></span><div><button type="button" data-shell-renew-membership>Renew membership</button><button type="button" data-shell-renewal-decline>I’m not renewing</button><button type="button" data-shell-renewal-dismiss>Dismiss</button></div></section>' +
            '<div class="rblx-shell-page" id="rblxShellPage"></div>' +
          "</div>" +
          '<aside class="rblx-shell-right">' +
            '<div class="rblx-shell-right-inner">' +
              '<div class="rblx-shell-panel-head">' +
                '<div class="rblx-shell-panel-tabs" role="tablist" aria-label="Side panel"><button class="is-active" type="button" data-shell-panel-tab="quests" role="tab" aria-selected="true">Quests</button><button type="button" data-shell-panel-tab="chat" role="tab" aria-selected="false">Live Chat</button></div>' +
                '<button class="rblx-shell-toggle" type="button" id="rblxShellRightToggle" aria-label="Toggle chat">' + getChatToggleIcon() + '</button>' +
              "</div>" +
              '<section class="rblx-shell-quests-panel" id="rblxShellQuestsPanel"><div class="rblx-shell-quests-loading">Loading quests...</div></section>' +
              '<div class="rblx-shell-chat-panel" id="rblxShellChatPanel" hidden>' +
              '<div class="rblx-shell-chat-specials" id="rblxShellChatSpecials" hidden></div>' +
              '<div class="rblx-shell-chat-rain-overlay" id="rblxShellChatRainOverlay" hidden></div>' +
              '<div class="rblx-shell-chat-scroll" id="rblxShellChatScroll"></div>' +
              '<div class="rblx-shell-chat-bottom" id="rblxShellChatBottom">' +
                '<div class="rblx-shell-chat-alert" id="rblxShellChatAlert" hidden><span id="rblxShellChatAlertText"></span></div>' +
                '<div class="rblx-shell-chat-reply-banner" id="rblxShellChatReplyBanner" hidden><span id="rblxShellChatReplyText"></span><button type="button" data-chat-action="clear-reply" aria-label="Cancel reply">&times;</button></div>' +
                '<form class="rblx-shell-chat-compose" id="rblxShellChatForm">' +
                  '<input id="rblxShellChatInput" type="text" maxlength="160" placeholder="Enter a message..." />' +
                  '<div class="rblx-shell-chat-compose-actions">' +
                    '<button class="rblx-shell-btn is-primary" type="submit" id="rblxShellChatSendButton">Send</button>' +
                  "</div>" +
                "</form>" +
                '<div class="rblx-shell-chat-foot">' +
                  '<a class="rblx-shell-chat-rules" href="#" id="rblxShellRulesLink">Chat Rules</a>' +
                "</div>" +
              "</div>" +
              "</div>" +
              '<button class="rblx-shell-chat-admin-button rblx-shell-chat-admin-rail" style="border:1px solid rgba(110,179,255,.38)!important;background:linear-gradient(180deg,rgba(110,179,255,.30),rgba(45,84,163,.96))!important;color:#eef4ff!important;box-shadow:0 10px 18px rgba(49,90,231,.28)!important" type="button" id="rblxShellAdminButton" aria-label="Open admin panel" hidden>' + getNavIcon("shield") + '</button>' +
            "</div>" +
          "</aside>" +
        "</div>" +
        '<button class="rblx-mobile-overlay" type="button" id="rblxMobileOverlay" hidden aria-label="Close mobile panel"></button>' +
        '<div class="rblx-shell-profile-overlay" id="rblxShellProfileOverlay" aria-hidden="true">' +
          '<div class="rblx-shell-profile-modal" id="rblxShellProfileModal" role="dialog" aria-modal="true" aria-labelledby="rblxShellProfileName">' +
            '<button class="rblx-shell-profile-close" type="button" id="rblxShellProfileClose" aria-label="Close profile" style="position:absolute;top:10px;right:10px;left:auto;z-index:4;">X</button>' +
            '<div class="rblx-shell-profile-top">' +
              '<div class="rblx-shell-profile-avatar" id="rblxShellProfileAvatar">' +
                '<span class="rblx-shell-profile-avatar-fallback" id="rblxShellProfileAvatarFallback">R</span>' +
                '<img id="rblxShellProfileAvatarImage" alt="" />' +
              "</div>" +
              '<div class="rblx-shell-profile-copy">' +
                '<div class="rblx-shell-profile-title-row">' +
                  '<h3 class="rblx-shell-profile-name" id="rblxShellProfileName">Profile</h3>' +
                "</div>" +
              "</div>" +
              '<div class="rblx-shell-profile-bio">' +
                '<div class="rblx-shell-profile-bio-label">Bio</div>' +
                '<div class="rblx-shell-profile-bio-text" id="rblxShellProfileBio">No bio added yet.</div>' +
              "</div>" +
            "</div>" +
            '<div class="rblx-shell-profile-grid">' +
              '<div class="rblx-shell-profile-row"><span>Display Name</span><strong id="rblxShellProfileDisplayName">-</strong></div>' +
              '<div class="rblx-shell-profile-row"><span>User ID</span><strong id="rblxShellProfileUserId">-</strong></div>' +
              '<div class="rblx-shell-profile-row"><span>Plan</span><strong id="rblxShellProfilePlanValue">-</strong></div>' +
            "</div>" +
          "</div>" +
        "</div>" +
        '<div class="rblx-shell-checkout-overlay" id="rblxShellCheckoutOverlay" aria-hidden="true">' +
          '<div class="rblx-shell-checkout-modal" id="rblxShellCheckoutModal" role="dialog" aria-modal="true" aria-labelledby="rblxShellCheckoutTitle">' +
            '<div class="rblx-shell-checkout-confetti" aria-hidden="true">' + buildCheckoutConfetti() + '</div>' +
            '<h3 class="rblx-shell-checkout-title" id="rblxShellCheckoutTitle">Thanks for shopping on RBLXTools</h3>' +
            '<div class="rblx-shell-checkout-grid">' +
              '<div class="rblx-shell-checkout-row"><span>Purchased</span><strong id="rblxShellCheckoutItem">RBTools Plus</strong></div>' +
              '<div class="rblx-shell-checkout-row"><span>Charged</span><strong id="rblxShellCheckoutAmount">$0.00</strong></div>' +
            '</div>' +
            '<button class="rblx-shell-btn is-primary rblx-shell-checkout-button" type="button" id="rblxShellCheckoutClose" disabled>Back To Account (10)</button>' +
          '</div>' +
          buildModalAdRailsMarkup() +
        '</div>' +
        '<div class="rblx-shell-retention-overlay" id="rblxShellRetentionOverlay" aria-hidden="true">' +
          '<section class="rblx-shell-retention-modal" role="dialog" aria-modal="true" aria-labelledby="rblxShellRetentionTitle">' +
            '<button class="rblx-shell-retention-close" type="button" data-rblx-retention-close aria-label="Close">×</button>' +
            '<h3 id="rblxShellRetentionTitle">Before you cancel...</h3>' +
            '<p id="rblxShellRetentionCopy"></p>' +
            '<div class="rblx-shell-retention-price" id="rblxShellRetentionPrice"></div>' +
            '<div class="rblx-shell-retention-actions"><button class="rblx-shell-btn is-primary" id="rblxShellRetentionAccept" type="button" hidden>Renew subscription</button><button class="rblx-shell-btn" id="rblxShellRetentionNotInterested" type="button" hidden>Still not interested</button><button class="rblx-shell-btn" id="rblxShellRetentionDecline" type="button">Continue to cancellation</button></div>' +
          '</section>' +
        '</div>' +
        '<div class="rblx-shell-reward-overlay" id="rblxShellRewardOverlay" aria-hidden="true">' +
          '<div class="rblx-shell-reward-modal" id="rblxShellRewardModal" role="dialog" aria-modal="true" aria-labelledby="rblxShellRewardTitle">' +
            '<div class="rblx-shell-reward-kicker">A gift from the RBLXTools team</div>' +
            '<h3 class="rblx-shell-reward-title" id="rblxShellRewardTitle">You\'ve received a reward!</h3>' +
            '<p class="rblx-shell-reward-value" id="rblxShellRewardValue"></p>' +
            '<div class="rblx-shell-reward-note"><span>Moderator note</span><p id="rblxShellRewardNote"></p></div>' +
            '<p class="rblx-shell-reward-wait" id="rblxShellRewardWait">Please take a moment to read this note.</p>' +
            '<button class="rblx-shell-btn is-primary rblx-shell-reward-claim" type="button" id="rblxShellRewardClaim" disabled>Claim reward</button>' +
            '<section class="rblx-shell-reward-feedback" id="rblxShellRewardFeedback" hidden><div class="rblx-shell-reward-feedback-head"><strong>Enjoying RBLXTools?</strong><span>Write a review</span></div><div class="rblx-shell-reward-stars" id="rblxShellRewardStars" role="radiogroup" aria-label="Rate RBLXTools from 1 to 5 stars"><button type="button" data-reward-rating="1" aria-label="1 star">★</button><button type="button" data-reward-rating="2" aria-label="2 stars">★</button><button type="button" data-reward-rating="3" aria-label="3 stars">★</button><button type="button" data-reward-rating="4" aria-label="4 stars">★</button><button type="button" data-reward-rating="5" aria-label="5 stars">★</button></div><label class="rblx-shell-reward-feedback-field"><span>Review title</span><input id="rblxShellRewardFeedbackTitle" type="text" maxlength="140" placeholder="What stood out?" /></label><label class="rblx-shell-reward-feedback-field"><span>Review</span><textarea id="rblxShellRewardFeedbackBody" maxlength="1200" placeholder="Tell us what you like or what we should improve."></textarea></label><p class="rblx-shell-reward-feedback-status" id="rblxShellRewardFeedbackStatus" aria-live="polite"></p><button class="rblx-shell-btn rblx-shell-reward-feedback-submit" type="button" id="rblxShellRewardFeedbackSubmit">Post feedback</button></section><p class="rblx-shell-reward-feedback-thanks" id="rblxShellRewardFeedbackThanks" hidden aria-live="polite">Your feedback has been documented. Thank you!</p>' +
          '</div>' +
          buildModalAdRailsMarkup() +
        '</div>' +
        '<div class="rblx-shell-auth-overlay" id="rblxShellAuthOverlay" aria-hidden="true">' +
          '<div class="rblx-shell-auth-modal" id="rblxShellAuthModal" role="dialog" aria-modal="true" aria-labelledby="rblxShellAuthTitle">' +
            '<button class="rblx-shell-auth-close" type="button" id="rblxShellAuthClose" aria-label="Close account dialog">×</button>' +
            '<h3 class="rblx-shell-auth-title" id="rblxShellAuthTitle">Create your account</h3>' +
            '<p class="rblx-shell-auth-copy" id="rblxShellAuthCopy">Create an account to connect your tools, membership, and purchases to one profile.</p>' +
            '<div class="rblx-shell-auth-google hidden" id="rblxShellAuthGoogleSection">' +
              '<div class="rblx-shell-auth-google-wrap" id="rblxShellAuthGoogleWrap"></div>' +
              '<div class="rblx-shell-auth-google-note" id="rblxShellAuthGoogleNote"></div>' +
            '</div>' +
            '<div class="rblx-shell-auth-divider hidden" id="rblxShellAuthDivider"><span>or</span></div>' +
            '<form class="rblx-shell-auth-form" id="rblxShellAuthForm">' +
              '<label class="rblx-shell-auth-field" data-signup-only><span>Display name</span><input id="rblxShellAuthDisplayName" type="text" name="displayName" autocomplete="nickname" maxlength="80" placeholder="Your display name" required /></label>' +
              '<label class="rblx-shell-auth-field">' +
                '<span>Email</span>' +
                '<input id="rblxShellAuthEmail" name="email" required type="email" autocomplete="email" placeholder="you@example.com" />' +
              '</label>' +
              '<label class="rblx-shell-auth-field">' +
                '<span>Password</span>' +
                '<div class="rblx-shell-auth-password-wrap">' +
                  '<input id="rblxShellAuthPassword" name="password" required type="password" autocomplete="new-password" placeholder="Enter your password" />' +
                  '<button class="rblx-shell-auth-password-toggle" type="button" id="rblxShellAuthTogglePassword">Show</button>' +
                '</div>' +
              '</label>' +
              '<label class="rblx-shell-auth-field" data-signup-only><span>Confirm password</span><input id="rblxShellAuthConfirmPassword" name="confirmPassword" type="password" autocomplete="new-password" placeholder="Re-enter your password" required /></label>' +
              '<label class="rblx-shell-auth-field" data-signup-only><span>Affiliate code (optional)</span><input id="rblxShellAuthAffiliateCode" name="affiliateCode" type="text" maxlength="20" autocomplete="off" placeholder="Enter a creator code" aria-describedby="rblxShellAuthAffiliateHelp" /><small id="rblxShellAuthAffiliateHelp" class="rblx-shell-auth-field-help">Optional. You can add an affiliate code in your account within 30 days of signing up.</small></label>' +
              '<div class="rblx-shell-auth-status" id="rblxShellAuthStatus" role="status" aria-live="polite"></div>' +
              '<button class="rblx-shell-btn is-primary rblx-shell-auth-submit" type="submit" id="rblxShellAuthSubmit">Create Account</button>' +
            '</form>' +
            '<div class="rblx-shell-auth-switch" id="rblxShellAuthSwitchPrompt">Already have an account? <button type="button" id="rblxShellAuthSwitchButton">Login</button></div>' +
          '</div>' +
          buildModalAdRailsMarkup() +
        '</div>' +
        '<div class="rblx-shell-support-overlay" id="rblxShellSupportOverlay" aria-hidden="true">' +
          '<div class="rblx-shell-support-modal" id="rblxShellSupportModal" role="dialog" aria-modal="true" aria-labelledby="rblxShellSupportTitle">' +
            '<div class="rblx-shell-support-kicker">Website Support</div>' +
            '<h3 class="rblx-shell-support-title" id="rblxShellSupportTitle">Send a report</h3>' +
            '<p class="rblx-shell-support-copy">Use this if something on the site, chat, or membership flow is off. Add a Discord username or an email so we can contact you back. If you are reporting a member, open their chat profile and copy the user ID shown there.</p>' +
            '<div class="rblx-shell-support-grid">' +
              '<label class="rblx-shell-support-field">' +
                '<span>Report reason</span>' +
                '<select id="rblxShellSupportCategory">' + getSupportCategoryOptionsMarkup() + '</select>' +
              '</label>' +
              '<label class="rblx-shell-support-field">' +
                '<span>Your user ID</span>' +
                '<input id="rblxShellSupportReporterId" type="text" placeholder="Your account user ID" maxlength="80" />' +
              '</label>' +
            '</div>' +
            '<div class="rblx-shell-support-grid">' +
              '<label class="rblx-shell-support-field">' +
                '<span>Discord username</span>' +
                '<input id="rblxShellSupportReporterDiscord" type="text" placeholder="Example: reese1234" maxlength="120" />' +
              '</label>' +
              '<label class="rblx-shell-support-field">' +
                '<span>Reply email</span>' +
                '<input id="rblxShellSupportReporterEmail" type="email" placeholder="name@example.com" maxlength="160" />' +
              '</label>' +
            '</div>' +
            '<div class="rblx-shell-support-help">At least one contact method is required so we can follow up with you.</div>' +
            '<div class="rblx-shell-support-target-wrap" id="rblxShellSupportReportedWrap" hidden>' +
              '<label class="rblx-shell-support-field">' +
                '<span>Reported user ID</span>' +
                '<input id="rblxShellSupportReportedId" type="text" placeholder="Open their chat profile and paste the user ID here" maxlength="80" />' +
              '</label>' +
              '<div class="rblx-shell-support-help">Tip: click their profile in live chat, then copy the user ID from the popup.</div>' +
            '</div>' +
            '<label class="rblx-shell-support-field">' +
              '<span>What happened?</span>' +
              '<textarea id="rblxShellSupportDetails" maxlength="1800" placeholder="Explain the issue as clearly as you can."></textarea>' +
            '</label>' +
            '<label class="rblx-shell-support-field">' +
              '<span>Picture / document (optional)</span>' +
              '<input id="rblxShellSupportAttachment" type="file" accept="image/*,.pdf,.txt,.doc,.docx,.zip" />' +
              '<div class="rblx-shell-support-help" id="rblxShellSupportAttachmentName">No file attached.</div>' +
            '</label>' +
            '<div class="rblx-shell-support-status" id="rblxShellSupportStatus"></div>' +
            '<div class="rblx-shell-support-actions">' +
              '<button class="rblx-shell-btn" type="button" id="rblxShellSupportCancel">Cancel</button>' +
              '<button class="rblx-shell-btn is-primary" type="button" id="rblxShellSupportSubmit">Submit Report</button>' +
            '</div>' +
          '</div>' +
          buildModalAdRailsMarkup() +
        '</div>' +        '<div class="rblx-shell-site-lock" id="rblxShellSiteLock" aria-hidden="true">' +
          '<div class="rblx-shell-site-lock-card">' +
            '<div class="rblx-shell-site-lock-kicker">Website Locked</div>' +
            '<h3>Access Restricted</h3>' +
            '<p id="rblxShellSiteLockReason"></p>' +
          "</div>" +
        "</div>" +
        '<div class="rblx-shell-site-lock" id="rblxShellMaintenanceLock" aria-hidden="true">' +
          '<div class="rblx-shell-site-lock-card">' +
            '<div class="rblx-shell-site-lock-kicker">Maintenance Notice</div>' +
            '<h3 id="rblxShellMaintenanceTitle">Sorry, the site is under maintenance right now.</h3>' +
            '<p>This page is temporarily unavailable.</p>' +
            '<div class="rblx-shell-site-lock-note" id="rblxShellMaintenanceNote">This does not mean the servers are down. The RBLXTeam is currently updating the site. Please come back later.</div>' +
          "</div>" +
        "</div>" +
        buildAnimationMembershipGateMarkup() +
        '<div class="rblx-shell-admin-window" id="rblxShellAdminWindow" hidden>' +
          '<div class="rblx-shell-admin-window-shell">' +
            '<div class="rblx-shell-admin-window-head" id="rblxShellAdminWindowHead">' +
              '<span>Admin Panel</span>' +
              '<button type="button" id="rblxShellAdminWindowClose" aria-label="Close admin panel">X</button>' +
            "</div>" +
            '<div class="rblx-shell-admin-window-body">' +
              '<iframe id="rblxShellAdminWindowFrame" src="./admin-panel" title="Admin Panel"></iframe>' +
            "</div>" +
            '<span class="rblx-shell-admin-resize handle-se" data-resize="se"></span>' +
            '<span class="rblx-shell-admin-resize handle-e" data-resize="e"></span>' +
            '<span class="rblx-shell-admin-resize handle-s" data-resize="s"></span>' +
            '<span class="rblx-shell-admin-resize handle-n" data-resize="n"></span>' +
            '<span class="rblx-shell-admin-resize handle-w" data-resize="w"></span>' +
            '<span class="rblx-shell-admin-resize handle-ne" data-resize="ne"></span>' +
            '<span class="rblx-shell-admin-resize handle-nw" data-resize="nw"></span>' +
            '<span class="rblx-shell-admin-resize handle-sw" data-resize="sw"></span>' +
          "</div>" +
        "</div>" +
      "</div>"
    );
  }

  function buildClaimDropMessage(message, drop) {
    var claimedCount = drop && Array.isArray(drop.claimedBy) ? drop.claimedBy.length : 0;
    var maxClaims = drop && drop.maxClaims ? drop.maxClaims : 0;
    var remainingClaims = Math.max(0, maxClaims - claimedCount);
    var currentPlan = String(shellState.currentUser && shellState.currentUser.plan || "").toLowerCase();
    var rewardType = drop && drop.rewardType || "plus";
    var rewardName = rewardType === "tokens" ? "AI Tokens" : rewardType === "pro" ? "Pro" : "Plus";
    var alreadyPlus = rewardType === "plus" && currentPlan === "plus";
    var expired = Boolean(drop && (drop.ended || new Date(drop.expiresAt).getTime() <= (Date.now() + (shellState.serverTimeOffset || 0))));
    var winnerLabel = claimedCount === 0 ? "No Winners" : (claimedCount === 1 ? "1 Winner" : claimedCount + " Winners");
    var buttonLabel = expired ? winnerLabel : (alreadyPlus ? "You Already Have Plus" : "Claim " + rewardName);
    var buttonAttrs = (expired || alreadyPlus) ? ' disabled aria-disabled="true"' : "";
    var durationMs = Math.max(1, new Date(drop.expiresAt).getTime() - new Date(drop.createdAt || drop.expiresAt).getTime());
    var remainingMs = Math.max(0, new Date(drop.expiresAt).getTime() - (Date.now() + (shellState.serverTimeOffset || 0)));
    var progressPercent = Math.max(0, Math.min(100, (remainingMs / durationMs) * 100));

    return (
      '<div class="rblx-shell-drop-message">' +
        '<div class="rblx-shell-drop-glare" aria-hidden="true"></div>' +
        '<div class="rblx-shell-drop-burst" aria-hidden="true">' + buildRewardBurstMarkup("rblx-shell-drop-plus", 16, rewardType) + "</div>" +
        '<div class="rblx-shell-drop-head">' +
          '<div class="rblx-shell-drop-kicker">Claimable ' + escapeHtml(rewardName) + " Drop</div>" +
          '<div class="rblx-shell-drop-chip' + (expired ? ' is-expired' : '') + '">' + (expired ? "Expired" : ("Ends In " + escapeHtml(formatCountdownTo(drop.expiresAt)))) + "</div>" +
        "</div>" +
        '<div class="rblx-shell-drop-title">' + escapeHtml(drop.title || ("Claim Free " + rewardName)) + "</div>" +
        '<div class="rblx-shell-event-progress"><span class="rblx-shell-event-progress-fill" style="width:' + progressPercent.toFixed(2) + '%;"></span></div>' +
        '<div class="rblx-shell-drop-meta"><span>' + escapeHtml(String(remainingClaims)) + " claims left</span><span>" + escapeHtml(getEventRewardLabel(rewardType, drop.amount || drop.days)) + "</span></div>" +
        '<div class="rblx-shell-drop-actions"><button class="rblx-shell-drop-btn" type="button" data-special-action="claim-drop"' + buttonAttrs + ">" + escapeHtml(buttonLabel) + "</button></div>" +
      "</div>"
    );
  }

  // rblx-shell-heart-burst
  function createShellHeartBurst(button) {
    if (!button) return;
    var rect = button.getBoundingClientRect();
    var heart = document.createElement("span");
    heart.className = "rblx-shell-heart-burst";
    heart.setAttribute("aria-hidden", "true");
    heart.innerHTML = "&#10084;";
    heart.style.left = (rect.left + rect.width / 2) + "px";
    heart.style.top = (rect.top + rect.height / 2) + "px";
    document.body.appendChild(heart);
    button.classList.add("is-hearting");
    window.setTimeout(function () { button.classList.remove("is-hearting"); }, 520);
    window.setTimeout(function () { heart.remove(); }, 900);
  }

  function buildChatReplyContext(replyTo, messagesById) {
    var id = String(replyTo?.id || "");
    if (!id) return "";
    var original = messagesById.get(id);
    if (!original) {
      return '<div class="rblx-shell-chat-reply-context"><strong>↪ Reply to an earlier message</strong><span>Original message unavailable</span></div>';
    }
    var anonymous = original.anonymous || String(original.userId || "").startsWith("anonymous-");
    var name = anonymous ? "Anonymous" : (original.displayName || original.name || original.username || "Member");
    var preview = String(original.text || "").trim().slice(0,120);
    return '<button class="rblx-shell-chat-reply-context" type="button" data-chat-reply-jump="' + escapeHtml(id) + '" title="Jump to original message"><strong>↪ Replying to ' + escapeHtml(name) + '</strong>' +
      (preview ? '<span>' + escapeHtml(preview) + '</span>' : '') + '</button>';
  }

  function renderChatMessages(target, messages, options) {
    var settings = options || {};
    var previousScrollTop = target.scrollTop;
    var previousScrollHeight = target.scrollHeight;
    var previousClientHeight = target.clientHeight;
    var distanceFromBottom = previousScrollHeight - (previousScrollTop + previousClientHeight);
    var shouldStickToBottom = Boolean(settings.forceBottom || distanceFromBottom <= 24);

    shellState.chatMessages = (Array.isArray(messages) ? messages : []).filter(function (message) {
      return !(message && message.specialType === "toolActivity");
    });
    var messagesById = new Map(shellState.chatMessages.filter(function (message) { return message?.id; }).map(function (message) { return [String(message.id), message]; }));
    shellState.profileCache = [];
    target.innerHTML = shellState.chatMessages.map(function (message, index) {
      var profile = getMessageProfile(message);
      shellState.profileCache[index] = profile;
      var isPro = !profile.chatCosmeticsDisabled && String(profile.plan || "").toLowerCase() === "pro";
      var isPlus = !profile.chatCosmeticsDisabled && (String(profile.plan || "").toLowerCase() === "plus" || (!isPro && String(profile.badge || "").toLowerCase() === "plus"));
      var isSystem = Boolean(profile.system);
      var isTimedOut = Boolean(profile.moderationTimeoutUntil && new Date(profile.moderationTimeoutUntil).getTime() > Date.now());
      var chatIdentityStyle = ' style="border:0!important;outline:0!important;box-shadow:none!important;text-decoration:none!important;text-shadow:none!important;-webkit-text-stroke:0!important"';
      var avatarMarkup = profile.avatarUrl
        ? '<img class="rblx-shell-chat-avatar-image"' + chatIdentityStyle + ' src="' + escapeHtml(profile.avatarUrl) + '" alt="" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'grid\';" />' +
          '<span class="rblx-shell-chat-avatar-fallback" style="display:none;">' + escapeHtml(profile.avatarText) + "</span>"
        : '<span class="rblx-shell-chat-avatar-fallback">' + escapeHtml(profile.avatarText) + "</span>";
      var leaderboardMarkup = profile.chatCosmeticsDisabled ? "" : renderLeaderboardBadges(profile.userId);
      var nameClass = isPro ? ' class="rblx-shell-chat-name-text is-pro"' : (isPlus ? ' class="rblx-shell-chat-name-text is-plus"' : ' class="rblx-shell-chat-name-text"');
      var messageBody = message && message.specialType === "claimDrop" && message.claimDrop
        ? buildClaimDropMessage(message, message.claimDrop)
        : '<div class="rblx-shell-chat-text">' + escapeHtml(message.text) + "</div>";
      var heartUserIds = Array.isArray(message && message.heartUserIds) ? message.heartUserIds.map(String) : [];
      var viewerId = String((shellState.currentUser && shellState.currentUser.userId) || "");
      var hearted = Boolean(viewerId && (heartUserIds.includes(viewerId) || heartUserIds.includes(String(getCachedAuthUser()?.publicAlias || ""))));
      var chatActions = !isSystem
        ? '<div class="rblx-shell-chat-actions"><button type="button" class="rblx-shell-chat-action' + (hearted ? ' is-active' : '') + '" data-chat-action="heart" data-chat-index="' + index + '">&#10084; ' + heartUserIds.length + '</button><button type="button" class="rblx-shell-chat-action" data-chat-action="reply" data-chat-index="' + index + '">&#8618; Reply</button></div>'
        : "";

        return (
        '<article class="rblx-shell-chat-message' + (isSystem ? ' is-system' : '') + '" data-live-author="' + escapeHtml(isSystem ? '' : profile.userId) + '" data-live-author-part="chat" data-chat-index="' + index + '" data-chat-message-id="' + escapeHtml(message.id || "") + '" tabindex="-1">' +
          (isTimedOut
            ? '<span class="rblx-shell-chat-timeout-flag" aria-hidden="true"><span class="rblx-shell-chat-timeout-icon">!</span><span class="rblx-shell-chat-timeout-tip">Timed out: ' + escapeHtml(profile.moderationTimeoutReason || "No reason given") + ' | ' + escapeHtml(formatRemainingDuration(new Date(profile.moderationTimeoutUntil).getTime() - Date.now())) + " left</span></span>"
            : "") +
          '<button class="rblx-shell-chat-avatar-button"' + chatIdentityStyle + ' type="button" data-chat-action="profile" data-chat-index="' + index + '" aria-label="Open profile for ' + escapeHtml(profile.displayName) + '">' +
            '<span class="rblx-shell-chat-avatar' + (profile.avatarUrl ? ' has-image' : '') + '"' + chatIdentityStyle + '>' + avatarMarkup + "</span>" +
          "</button>" +
          '<div>' +
            '<div class="rblx-shell-chat-name">' +
              '<button class="rblx-shell-chat-name-button"' + chatIdentityStyle + ' type="button" data-chat-action="profile" data-chat-index="' + index + '">' +
                '<span' + nameClass + chatIdentityStyle + '>' + escapeHtml(profile.displayName) + "</span>" +
                (isPro ? '<span class="rblx-shell-chat-plus-mark is-pro">&#128736;</span>' : (isPlus ? '<span class="rblx-shell-chat-plus-mark">+</span>' : "")) +
                leaderboardMarkup +
              "</button>" +
            "</div>" +
            messageBody + buildChatReplyContext(message.replyTo, messagesById) + chatActions +
          "</div>" +
        "</article>"
        );
      }).join("");
    Array.prototype.forEach.call(target.querySelectorAll("[data-chat-action='profile']"), function (button) {
      button.addEventListener("mouseenter", function (event) {
        var index = Number(button.getAttribute("data-chat-index"));
        var message = shellState.chatMessages[index];
        if (!message) return;
        message.__chatIndex = index;
        window.RBLXToolsProfile.preview(message, event);
      });
      button.addEventListener("mouseleave", function () { window.RBLXToolsProfile.hidePreview(); });
    });
    shellState.chatMessages.slice(-30).forEach(function (message) { warmProfilePreview(message); });
    if (shouldStickToBottom) {
      target.scrollTop = target.scrollHeight;
    } else {
      var nextScrollHeight = target.scrollHeight;
      var heightDelta = nextScrollHeight - previousScrollHeight;
      target.scrollTop = previousScrollTop + Math.max(0, heightDelta);
    }
    updateChatMessageRefresh();
  }

  function collectLeaderboardPlacements(leaderboards) {
    var labels = { aiTokens: "AI Tokens", points: "RBLX Points", withdrawals: "Top Withdrawals", xp: "Highest Level", tokensTipped: "Most Tokens Tipped", streaks: "Longest Daily Streak", toolsUsed: "Most Tools Used", moneySpent: "Most Money Spent" };
    var placements = Object.create(null);
    Object.entries(labels).forEach(function (entry) {
      var rows = leaderboards[entry[0]];
      if (!Array.isArray(rows)) return;
      rows.slice(0, 3).forEach(function (row, index) {
        var userId = String(row?.id || "");
        if (!userId || row.anonymous) return;
        var ranks = placements[userId] ||= {};
        (ranks[index + 1] ||= []).push(entry[1]);
      });
    });
    return placements;
  }

  function renderLeaderboardBadges(userId) {
    var ranks = shellState.chatLeaderboardRanks[String(userId || "")];
    if (!ranks) return "";
    var tones = ["", "gold", "silver", "bronze"];
    return Object.keys(ranks).map(function (rank) {
      var label = "#" + rank + " on " + ranks[rank].join(", ");
      return '<span class="rblx-shell-chat-leaderboard-rank is-' + tones[rank] + '" title="' + escapeHtml(label) + '" aria-label="' + escapeHtml(label) + '">#' + rank + '</span>';
    }).join("");
  }

  async function refreshChatLeaderboardRanks() {
    if (shellState.chatLeaderboardRanksRefreshing || document.hidden) return;
    shellState.chatLeaderboardRanksRefreshing = true;
    var storageKey = "rblxtools_chat_leaderboard_ranks_v1";
    function apply(data) {
      if (!data?.leaderboards) return;
      var next = collectLeaderboardPlacements(data.leaderboards);
      if (JSON.stringify(next) === JSON.stringify(shellState.chatLeaderboardRanks)) return;
      shellState.chatLeaderboardRanks = next;
      if (shellState.chatList && shellState.chatMessages.length) renderChatMessages(shellState.chatList, shellState.chatMessages);
    }
    try {
      if (!shellState.chatLeaderboardRanksLoaded) {
        var saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
        if (saved?.data && Date.now() - Number(saved.savedAt || 0) < 5 * 60 * 1000) apply(saved.data);
      }
    } catch (_error) {}
    try {
      var response = await fetch("/api/leaderboards", { credentials: "include", cache: "no-store", headers: { Accept: "application/json" } });
      if (!response.ok) return;
      var data = await response.json();
      if (!data?.leaderboards) return;
      shellState.chatLeaderboardRanksLoaded = true;
      try { sessionStorage.setItem(storageKey, JSON.stringify({ savedAt: Date.now(), data: data })); } catch (_error) {}
      apply(data);
    } catch (_error) {} finally {
      shellState.chatLeaderboardRanksRefreshing = false;
    }
  }

  function renderChatMessagesFallback(target, messages) {
    if (!target) return;
    var safeMessages = Array.isArray(messages) ? messages : [];
    var messagesById = new Map(safeMessages.filter(function (message) { return message?.id; }).map(function (message) { return [String(message.id), message]; }));
    target.innerHTML = safeMessages.map(function (message) {
      var name = escapeHtml(String((message && (message.displayName || message.username || message.name)) || 'Guest'));
      var textValue = escapeHtml(String((message && message.text) || ''));
      var isPro = String((message && message.plan) || '').toLowerCase() === 'pro';
      var isPlus = String((message && message.plan) || '').toLowerCase() === 'plus' || (!isPro && Boolean(message && message.isPlus));
      var badgeMarkup = isPro ? '<span class="rblx-shell-chat-plus-mark is-pro">&#128736;</span>' : (isPlus ? '<span class="rblx-shell-chat-plus-mark">+</span>' : "");
      return '<article class="rblx-shell-chat-message" data-chat-message-id="' + escapeHtml(message?.id || "") + '" tabindex="-1">' +
        '<div class="rblx-shell-chat-avatar-button"><span class="rblx-shell-chat-avatar"><span class="rblx-shell-chat-avatar-fallback">' + name.charAt(0).toUpperCase() + '</span></span></div>' +
        '<div><div class="rblx-shell-chat-name">' + badgeMarkup + '<span class="rblx-shell-chat-name-text' + (isPro ? ' is-pro' : (isPlus ? ' is-plus' : '')) + '">' + name + '</span></div><div class="rblx-shell-chat-text">' + textValue + '</div>' + buildChatReplyContext(message?.replyTo, messagesById) + '</div>' +
      '</article>';
    }).join('');
  }

  function buildProfilePlusFloats() {
    var specs = [
      ["6%", "12%", "14px", "7.2s", "-1.4s", "0.22"],
      ["16%", "22%", "18px", "8.1s", "-3.0s", "0.18"],
      ["28%", "8%", "12px", "6.4s", "-2.2s", "0.14"],
      ["40%", "18%", "16px", "7.8s", "-0.8s", "0.20"],
      ["54%", "10%", "20px", "9.2s", "-4.1s", "0.16"],
      ["66%", "24%", "13px", "6.9s", "-2.7s", "0.12"],
      ["78%", "14%", "17px", "8.8s", "-1.0s", "0.19"],
      ["88%", "30%", "15px", "7.1s", "-3.6s", "0.15"],
      ["10%", "42%", "13px", "6.8s", "-1.9s", "0.13"],
      ["22%", "54%", "21px", "9.0s", "-4.6s", "0.17"],
      ["34%", "46%", "14px", "7.5s", "-2.4s", "0.21"],
      ["48%", "58%", "18px", "8.4s", "-0.5s", "0.16"],
      ["62%", "48%", "12px", "6.6s", "-3.3s", "0.11"],
      ["74%", "60%", "19px", "8.9s", "-2.1s", "0.18"],
      ["86%", "50%", "15px", "7.4s", "-4.0s", "0.14"],
      ["94%", "44%", "13px", "6.3s", "-1.2s", "0.12"],
      ["8%", "70%", "16px", "8.0s", "-3.8s", "0.19"],
      ["20%", "82%", "12px", "6.5s", "-2.0s", "0.10"],
      ["32%", "76%", "18px", "8.6s", "-4.4s", "0.20"],
      ["46%", "86%", "14px", "7.0s", "-1.7s", "0.15"],
      ["58%", "74%", "20px", "9.4s", "-3.2s", "0.17"],
      ["70%", "84%", "13px", "6.7s", "-0.9s", "0.12"],
      ["82%", "72%", "17px", "8.3s", "-2.9s", "0.18"],
      ["92%", "88%", "15px", "7.6s", "-4.8s", "0.14"],
      ["14%", "94%", "12px", "6.2s", "-1.5s", "0.11"],
      ["38%", "96%", "16px", "8.7s", "-3.7s", "0.16"],
      ["64%", "92%", "18px", "9.1s", "-2.6s", "0.19"],
      ["76%", "96%", "13px", "6.9s", "-4.3s", "0.13"]
    ];

    return specs.map(function (spec) {
      return (
        '<span class="rblx-shell-profile-plus-float" style="' +
        '--float-left:' + spec[0] + ';' +
        '--float-top:' + spec[1] + ';' +
        '--float-size:' + spec[2] + ';' +
        '--float-duration:' + spec[3] + ';' +
        '--float-delay:' + spec[4] + ';' +
        '--float-opacity:' + spec[5] + ';' +
        '">+</span>'
      );
    }).join("");
  }

  function buildProfileProFloats() {
    return buildProfilePlusFloats().replaceAll('rblx-shell-profile-plus-float', 'rblx-shell-profile-plus-float rblx-shell-profile-pro-float').replaceAll('>+</span>', '>&#128736;</span>');
  }

  function openProfileModal(message, anchorEl) {
    if (message?.anonymous || String(message?.userId || "").startsWith("anonymous-")) return;
    var index = message && message.__chatIndex != null ? Number(message.__chatIndex) : -1;
    if (!shellState.currentProfile || !shellState.currentProfile.displayName) {
      refreshCurrentProfile();
    }
    var profile = index >= 0 && shellState.profileCache[index] ? shellState.profileCache[index] : getMessageProfile(message);
    var isPro = String(profile.plan || "").toLowerCase() === "pro";
    var isPlus = String(profile.plan || "").toLowerCase() === "plus" || (!isPro && String(profile.badge || "").toLowerCase() === "plus");
    shellState.lastViewedProfileUserId = profile.userId || "";

    shellState.profileAvatar.classList.toggle("has-image", Boolean(profile.avatarUrl));
    if (profile.avatarUrl) {
      shellState.profileAvatarImage.src = profile.avatarUrl;
      shellState.profileAvatarImage.style.display = "block";
      shellState.profileAvatarFallback.style.display = "none";
      shellState.profileAvatarImage.onerror = function () {
        shellState.profileAvatarImage.style.display = "none";
        shellState.profileAvatarFallback.style.display = "flex";
        shellState.profileAvatarFallback.textContent = profile.avatarText || getInitials(profile.displayName);
        shellState.profileAvatar.classList.remove("has-image");
      };
    } else {
      shellState.profileAvatarImage.removeAttribute("src");
      shellState.profileAvatarImage.style.display = "none";
      shellState.profileAvatarFallback.style.display = "flex";
      shellState.profileAvatarFallback.textContent = profile.avatarText || getInitials(profile.displayName);
    }

    shellState.profileName.classList.toggle("is-plus", isPlus);
    shellState.profileName.classList.toggle("is-pro", isPro);
    shellState.profileModal.classList.toggle("is-plus", isPlus);
    shellState.profileModal.classList.toggle("is-pro", isPro);
    if (shellState.profilePlan) {
      shellState.profilePlan.classList.toggle("is-plus", isPlus);
      shellState.profilePlan.classList.toggle("is-pro", isPro);
    }
    var profileFloats = shellState.profileModal && shellState.profileModal.querySelector(".rblx-shell-profile-pluses");
    if (profileFloats) profileFloats.innerHTML = isPro ? buildProfileProFloats() : buildProfilePlusFloats();
    if (shellState.profilePlusMark) shellState.profilePlusMark.innerHTML = isPro ? "&#128736;" : "+";
    shellState.profileName.textContent = profile.displayName || "Profile";
    shellState.profileUserId.textContent = profile.userId || "-";
    shellState.profileDisplayName.textContent = profile.displayName || "-";
    if (shellState.profileBio) {
      shellState.profileBio.textContent = profile.bio || "No bio added yet.";
      shellState.profileBio.classList.toggle("is-empty", !profile.bio);
    }
    shellState.profileUserId.textContent = shellState.isAdmin ? (profile.userId || "N/A") : "";
    shellState.profileUserId.closest(".rblx-shell-profile-row").hidden = !shellState.isAdmin;
    if (shellState.profilePlanValue) {
      shellState.profilePlanValue.textContent = profile.plan ? profile.plan.charAt(0).toUpperCase() + profile.plan.slice(1) : "Free";
    }

    shellState.profileOverlay.classList.add("is-open");
    shellState.profileOverlay.setAttribute("aria-hidden", "false");

    if (anchorEl && typeof anchorEl.getBoundingClientRect === "function") {
      var rect = anchorEl.getBoundingClientRect();
      shellState.profileModal.style.setProperty("--profile-anchor-x", Math.round(rect.left + rect.width / 2) + "px");
      shellState.profileModal.style.setProperty("--profile-anchor-y", Math.round(rect.top + rect.height / 2) + "px");
    }
  }

  function closeProfileModal() {
    if (!shellState.profileOverlay) return;
    shellState.profileOverlay.classList.remove("is-open");
    shellState.profileOverlay.setAttribute("aria-hidden", "true");
  }

  function buildDailyStreakModalMarkup() {
    return '<div class="rblx-daily-streak-overlay" id="rblxDailyStreakOverlay" data-rblx-shell-overlay="true" hidden>' +
      '<section class="rblx-daily-streak-modal" role="dialog" aria-modal="true" aria-labelledby="rblxDailyStreakTitle">' +
        '<button class="rblx-daily-streak-close" type="button" data-shell-daily-streak-close aria-label="Close daily streak">×</button>' +
        '<div class="rblx-daily-streak-standard" id="rblxDailyStreakStandard">' +
        '<div class="rblx-daily-streak-hero"><div><h2 id="rblxDailyStreakTitle"><span>Daily</span> Streak</h2></div><div class="rblx-daily-streak-stats"><div><small>Current streak</small><strong id="rblxDailyStreakCount">0</strong><em>days</em></div><div><small>Today’s reward</small><strong id="rblxDailyStreakToday">—</strong></div></div></div>' +
        '<div class="rblx-daily-streak-multiplier"><span>Your current reward multiplier</span><strong id="rblxDailyStreakMultiplierValue">1×</strong><p id="rblxDailyStreakMultiplierPlan">Free plan · standard streak rewards</p><a href="./subscriptions">View plans <b>→</b></a></div>' +
        '<div class="rblx-daily-streak-track" id="rblxDailyStreakTrack"></div>' +
        '<div class="rblx-daily-streak-footer"><button type="button" id="rblxDailyStreakClaim" disabled>Claim today’s reward</button><p id="rblxDailyStreakStatus"></p></div>' +
        '</div>' +
        '<div class="rblx-daily-streak-loss-panel" id="rblxDailyStreakLoss" hidden><h2><span>Streak</span> Lost <i aria-hidden="true">☹</i></h2><p>Your streak ended at</p><strong id="rblxDailyStreakLostCount">0</strong><em>days</em><button type="button" id="rblxDailyStreakRestore">Restore streak</button><span class="rblx-streak-free-restore" id="rblxFreeStreakRestore" hidden>You have 1 free restore.</span><button type="button" id="rblxDailyStreakRestart">Restart streak</button><button type="button" id="rblxHideStreakLossReminder">Turn off streak loss reminders</button><small id="rblxDailyStreakLossStatus" aria-live="polite"></small></div>' +
      '</section></div>' +
      '<div class="rblx-daily-claim-overlay" id="rblxDailyClaimOverlay" data-rblx-shell-overlay="true" hidden><section class="rblx-daily-claim-modal" role="dialog" aria-modal="true" aria-labelledby="rblxDailyClaimTitle"><button type="button" class="rblx-daily-claim-close" aria-label="Close reward" data-shell-daily-claim-close>×</button><small>Daily streak reward</small><h2 id="rblxDailyClaimTitle">XP earned</h2><strong id="rblxDailyClaimAmount">0 XP</strong><p id="rblxDailyClaimCopy">Keep your streak going for more rewards.</p><button type="button" data-shell-daily-claim-close>Nice!</button></section></div>';
  }

  function dailyBonusLabel(bonus) {
    if (!bonus) return "XP reward";
    var labels = { p: "RBLX Points", t: "AI Tokens", c: "% AI-token coupon", l: "days of Plus", r: "Pro reward" };
    return "+" + bonus.amount + " " + (labels[bonus.type] || "reward");
  }

  function renderDailyStreak(streak) {
    var count = document.getElementById("rblxDailyStreakCount"), today = document.getElementById("rblxDailyStreakToday"), multiplierValue = document.getElementById("rblxDailyStreakMultiplierValue"), multiplierPlan = document.getElementById("rblxDailyStreakMultiplierPlan"), track = document.getElementById("rblxDailyStreakTrack"), claim = document.getElementById("rblxDailyStreakClaim"), status = document.getElementById("rblxDailyStreakStatus");
    if (!count || !track) return;
    var title = document.getElementById("rblxDailyStreakTitle");
    var lost = Boolean(streak.streakLost && streak.lostStreak);
    var overlay = document.getElementById("rblxDailyStreakOverlay");
    var standard = document.getElementById("rblxDailyStreakStandard"), lossPanel = document.getElementById("rblxDailyStreakLoss"), lostCount = document.getElementById("rblxDailyStreakLostCount"), lossStatus = document.getElementById("rblxDailyStreakLossStatus");
    if (overlay) overlay.classList.toggle("is-streak-lost", lost);
    if (standard) standard.hidden = lost;
    if (lossPanel) lossPanel.hidden = !lost;
    if (lost) {
      if (lostCount) lostCount.textContent = String(Math.max(0, Number(streak.lostStreak) || 0));
      var restore = document.getElementById("rblxDailyStreakRestore");
      var freeNotice = document.getElementById("rblxFreeStreakRestore");
      var hideReminder = document.getElementById("rblxHideStreakLossReminder");
      restore.textContent = streak.freeRestoreAvailable ? "Restore streak for free" : "Restore streak · $" + (Number(streak.restorePriceCents || 49) / 100).toFixed(2);
      restore.dataset.freeRestore = String(Boolean(streak.freeRestoreAvailable));
      freeNotice.hidden = !streak.freeRestoreAvailable;
      hideReminder.hidden = streak.showStreakLossReminder === false || overlay.dataset.preview === "true";
      if (lossStatus) lossStatus.textContent = "";
      return;
    }
    if (title) title.innerHTML = '<span>Daily</span> Streak';
    count.textContent = String(streak.currentStreak || 0);
    today.innerHTML = Number(streak.multiplier || 1) > 1 ? '<s>+' + Number(streak.baseXp || 0).toLocaleString() + ' XP</s> <strong>+' + Number(streak.xp || 0).toLocaleString() + ' XP</strong>' : '+' + Number(streak.xp || 0).toLocaleString() + ' XP';
    var multiplier = Number(streak.multiplier || 1);
    if (multiplierValue) multiplierValue.textContent = multiplier.toFixed(1).replace(".0", "") + "×";
    if (multiplierPlan) multiplierPlan.textContent = "Applies to XP, RBLX Points & AI Tokens only";
    // Completed cards always come from the saved server response. Inferring
    // them from the highlighted card could make a stale payload show a whole
    // reward page as claimed.
    var claimedDays = Array.isArray(streak.claimedDays) ? streak.claimedDays.map(Number) : [];
    var activeDay = Number(streak.activeDay);
    if (!Number.isFinite(activeDay) || activeDay < 1) {
      activeDay = Boolean(streak.claimedToday) ? Math.max(1, Number(streak.currentStreak) || 1) : Math.max(1, (Number(streak.currentStreak) || 0) + 1);
    }
    track.innerHTML = (streak.window || []).map(function (item) {
      var day = Number(item.day), isToday = day === activeDay, claimed = !lost && (typeof item.claimed === "boolean" ? item.claimed : claimedDays.indexOf(day) !== -1), upcoming = !lost && day > activeDay;
      var xpLabel = item.bonus ? dailyBonusLabel(item.bonus) : (Number(streak.multiplier || 1) > 1 ? '<s>+' + Number(item.baseXp || 0).toLocaleString() + ' XP</s><strong>+' + Number(item.xp || 0).toLocaleString() + ' XP</strong>' : '+' + Number(item.xp || 0).toLocaleString() + ' XP');
      return '<article class="rblx-daily-streak-card' + (isToday ? ' is-today' : '') + (claimed ? ' is-claimed' : '') + (upcoming ? ' is-upcoming' : '') + '"><span>Day ' + item.day + '</span><b class="' + (item.bonus ? 'rblx-daily-streak-bonus' : 'rblx-daily-streak-xp') + '">' + xpLabel + '</b><small>' + (item.bonus ? ('+' + Number(item.xp || 0).toLocaleString() + ' XP') : 'Daily XP') + '</small></article>';
    }).join("");
    claim.disabled = !streak.available;
    claim.dataset.restoreStreak = "";
    if (!streak.claimedToday) delete claim.dataset.claimedToday;
    delete claim.dataset.claimInFlight;
    claim.textContent = lost ? "Restore streak · $0.99" : streak.claimedToday ? "Come back tomorrow" : streak.available ? "Claim today’s reward" : "Come back tomorrow";
    status.textContent = "";
  }

  // Keep the modal complete while the account request is resolving. This is
  // intentionally presentation-only: saved streak data always replaces it.
  function buildDailyStreakPreview() {
    var previewXp = [50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 400];
    var previewBonuses = {
      1: { type: "p", amount: 2 }, 4: { type: "p", amount: 50 },
      7: { type: "l", amount: 7 }, 9: { type: "c", amount: 10 },
      11: { type: "p", amount: 50 }, 14: { type: "t", amount: 50 }
    };
    return {
      currentStreak: 0,
      xp: previewXp[0],
      multiplier: 1,
      available: false,
      claimedToday: false,
      window: previewXp.map(function (xp, index) {
        var day = index + 1;
        return { day: day, xp: xp, bonus: previewBonuses[day] || null };
      })
    };
  }

  function openDailyStreakPreview() {
    var overlay = document.getElementById("rblxDailyStreakOverlay");
    if (!overlay) return;
    var preview = buildDailyStreakPreview();
    preview.activeDay = 1;
    preview.claimedDays = [];
    overlay.hidden = false;
    overlay.dataset.preview = "true";
    document.body.classList.add("rblx-shell-modal-open");
    renderDailyStreak(preview);
    var status = document.getElementById("rblxDailyStreakStatus");
    if (status) status.textContent = "Admin preview — this does not read or change your streak.";
  }

  function openDailyStreakRestorePreview() {
    var overlay = document.getElementById("rblxDailyStreakOverlay");
    if (!overlay) return;
    var preview = buildDailyStreakPreview();
    preview.currentStreak = 0;
    preview.activeDay = 1;
    preview.claimedDays = [];
    preview.streakLost = true;
    preview.lostStreak = 7;
    overlay.hidden = false;
    overlay.dataset.preview = "true";
    document.body.classList.add("rblx-shell-modal-open");
    renderDailyStreak(preview);
    var status = document.getElementById("rblxDailyStreakLossStatus");
    if (status) status.textContent = "Admin preview — restore checkout is not opened from this preview.";
  }

  function readDailyStreakCache() {
    try {
      var cached = JSON.parse(sessionStorage.getItem(DAILY_STREAK_CACHE_KEY) || "null");
      var userId = String(shellState.currentUser && (shellState.currentUser.id || shellState.currentUser.userId) || "");
      return cached && cached.userId === userId && cached.day === new Date().toISOString().slice(0, 10) && cached.streak ? cached.streak : null;
    } catch (_error) { return null; }
  }

  function updateDailyStreakBadge(streak) {
    var badge = document.getElementById("rblxDailyStreakBadge");
    if (!badge) return;
    var claimable = Boolean(streak?.available && !streak.claimedToday && !streak.streakLost);
    badge.hidden = !claimable;
    badge.closest("button")?.setAttribute("aria-label", claimable ? "Daily streak, 1 reward available" : "Open daily streak");
  }

  function writeDailyStreakCache(streak) {
    updateDailyStreakBadge(streak);
    try {
      sessionStorage.setItem(DAILY_STREAK_CACHE_KEY, JSON.stringify({ userId: String(shellState.currentUser && (shellState.currentUser.id || shellState.currentUser.userId) || ""), day: new Date().toISOString().slice(0, 10), streak: streak }));
    } catch (_error) {}
  }

  function getDailyStreakAutoOpenKey() {
    var userId = String(shellState.currentUser && (shellState.currentUser.id || shellState.currentUser.userId) || "");
    return DAILY_STREAK_AUTO_OPEN_KEY + ":" + userId + ":" + new Date().toISOString().slice(0, 10);
  }

  function shouldAutoOpenDailyStreak(streak) {
    if (!streak || !streak.available || streak.claimedToday || (streak.streakLost && streak.showStreakLossReminder === false)) return false;
    try { return localStorage.getItem(getDailyStreakAutoOpenKey()) !== "1"; }
    catch (_error) { return true; }
  }

  function markDailyStreakAutoOpened() {
    try { localStorage.setItem(getDailyStreakAutoOpenKey(), "1"); } catch (_error) {}
  }

  function closeDailyStreak() {
    // Invalidate every pending load before hiding the overlay. This prevents a
    // second pointer/click request from re-opening a streak the member closed.
    dailyStreakOpenRequestId += 1;
    var overlay = document.getElementById("rblxDailyStreakOverlay");
    if (overlay) overlay.hidden = true;
    document.body.classList.remove("rblx-shell-modal-open");
  }

  async function loadDailyStreak() {
    var userId = shellState.currentUser?.userId;
    var payload = await authApiRequest("/api/daily-streak", { method: "GET", cache: "no-store", headers: { Authorization: "Bearer " + getToken() } });
    var streak = payload && payload.streak || {};
    if (shellState.currentUser?.userId === userId) writeDailyStreakCache(streak);
    return streak;
  }

  async function openDailyStreak(preloadedStreak) {
    var requestId = ++dailyStreakOpenRequestId;
    var overlay = document.getElementById("rblxDailyStreakOverlay");
    if (!overlay && document.body) {
      document.body.insertAdjacentHTML("beforeend", buildDailyStreakModalMarkup());
      overlay = document.getElementById("rblxDailyStreakOverlay");
    }
    // This is a shared-shell overlay. A visible admin control must always open
    // it, even if the background account refresh is still in flight.
    if (!overlay) return;
    delete overlay.dataset.preview;
    // If the member deliberately opens the calendar before the initial check
    // returns, count that as today's appearance and do not surprise them with
    // a second automatic popup a moment later.
    if (!preloadedStreak) markDailyStreakAutoOpened();
    if (preloadedStreak) {
      overlay.hidden = false;
      document.body.classList.add("rblx-shell-modal-open");
      renderDailyStreak(preloadedStreak);
      return;
    }
    var cached = readDailyStreakCache();
    if (cached) { overlay.hidden = false; document.body.classList.add("rblx-shell-modal-open"); renderDailyStreak(cached); }
    try {
      var streak = await loadDailyStreak();
      if (requestId !== dailyStreakOpenRequestId) return;
      if (overlay.hidden) { overlay.hidden = false; document.body.classList.add("rblx-shell-modal-open"); }
      renderDailyStreak(streak);
    } catch (error) {
      if (requestId !== dailyStreakOpenRequestId) return;
      if (overlay.hidden) { overlay.hidden = false; document.body.classList.add("rblx-shell-modal-open"); }
      var status = document.getElementById("rblxDailyStreakStatus");
      if (status) status.textContent = (error.message === "Missing bearer token." || error.message === "User not found.")
        ? "Your sign-in session needs a refresh. Please sign out and sign back in."
        : (error.message || "Could not load daily streak.");
    }
  }

  async function claimDailyStreak() {
    var claim = document.getElementById("rblxDailyStreakClaim");
    var status = document.getElementById("rblxDailyStreakStatus");
    if (!claim || claim.disabled || claim.dataset.claimInFlight === "true" || claim.dataset.claimedToday === "true") return;
    claim.dataset.claimInFlight = "true";
    claim.disabled = true;
    if (status) status.textContent = "";
    try {
      var payload = await authApiRequest("/api/daily-streak/claim", { method: "POST", cache: "no-store", headers: { Authorization: "Bearer " + getToken() } });
      writeDailyStreakCache(payload.streak || {});
      renderDailyStreak(payload.streak || {});
      // Keep the control inert for the remainder of this open modal even if a
      // delayed UI render or click event arrives after the successful claim.
      claim.disabled = true;
      claim.dataset.claimedToday = "true";
      delete claim.dataset.claimInFlight;
      if (status) status.textContent = "";
      showDailyClaimCelebration(payload.reward || {}, payload.benefit);
      refreshCommunityNotifications();
      refreshMembershipStateFromServer();
    } catch (error) {
      if (status) status.textContent = error.message || "Could not claim today’s reward.";
      claim.disabled = false;
      delete claim.dataset.claimInFlight;
    }
  }

  function showDailyClaimCelebration(reward, benefit) {
    var overlay = document.getElementById("rblxDailyClaimOverlay"), title = document.getElementById("rblxDailyClaimTitle"), amount = document.getElementById("rblxDailyClaimAmount"), copy = document.getElementById("rblxDailyClaimCopy");
    if (!overlay || !title || !amount || !copy) return;
    var coupon = reward && reward.bonus && String(reward.bonus.type || "") === "c";
    overlay.hidden = false;
    document.body.classList.add("rblx-shell-modal-open");
    if (coupon) {
      var couponText = (benefit || (reward.bonus.amount + "% AI-token coupon")).replace(/^\+/, "");
      overlay.classList.add("is-coupon"); title.textContent = "You unlocked a coupon"; amount.textContent = couponText; copy.textContent = "Use it on your next eligible AI-token purchase.";
      return;
    }
    overlay.classList.remove("is-coupon"); title.textContent = "XP earned"; copy.textContent = benefit ? "Plus " + benefit + "." : "Keep your streak going for more rewards.";
    var target = Math.max(0, Number(reward && reward.xp || 0)), started = performance.now(), duration = Math.min(1200, Math.max(500, target * 7));
    function tick(now) { var progress = Math.min(1, (now - started) / duration); var value = Math.floor(target * (1 - Math.pow(1 - progress, 3))); amount.textContent = "+" + value.toLocaleString() + " XP"; if (progress < 1) requestAnimationFrame(tick); }
    amount.textContent = "+0 XP"; requestAnimationFrame(tick);
  }

  async function beginStreakRestoreCheckout() {
    var restore = document.getElementById("rblxDailyStreakRestore") || document.getElementById("rblxDailyStreakClaim"), status = document.getElementById("rblxDailyStreakLossStatus") || document.getElementById("rblxDailyStreakStatus"), overlay = document.getElementById("rblxDailyStreakOverlay");
    if (!restore || (overlay && overlay.dataset.preview === "true")) return;
    restore.disabled = true;
    if (status) status.textContent = restore.dataset.freeRestore === "true" ? "Restoring your streak…" : "Opening secure checkout…";
    try {
      var payload = await authApiRequest("/store/create-streak-restore-checkout", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() }, body: "{}" });
      if (payload?.restored && payload.streak) {
        writeDailyStreakCache(payload.streak);
        renderDailyStreak(payload.streak);
        return;
      }
      if (!payload || !payload.url) throw new Error("Stripe checkout could not be opened.");
      window.location.assign(payload.url);
    } catch (error) {
      if (status) status.textContent = error.message || "Could not open streak restore checkout.";
    } finally {
      restore.disabled = false;
    }
  }

  async function restartDailyStreak() {
    var restart = document.getElementById("rblxDailyStreakRestart"), status = document.getElementById("rblxDailyStreakLossStatus"), overlay = document.getElementById("rblxDailyStreakOverlay");
    if (!restart || restart.dataset.busy === "true" || (overlay && overlay.dataset.preview === "true")) return;
    restart.dataset.busy = "true";
    restart.disabled = true;
    if (status) status.textContent = "Starting a new streak…";
    try {
      var payload = await authApiRequest("/api/daily-streak/restart", { method: "POST", cache: "no-store", headers: { Authorization: "Bearer " + getToken() } });
      writeDailyStreakCache(payload.streak || {});
      renderDailyStreak(payload.streak || {});
    } catch (error) {
      if (status) status.textContent = error.message || "Could not restart your streak.";
      restart.disabled = false;
    } finally {
      delete restart.dataset.busy;
    }
  }

  async function confirmStreakRestoreFromUrl() {
    var params; try { params = new URLSearchParams(window.location.search || ""); } catch (_error) { return; }
    var sessionId = String(params.get("session_id") || "").trim();
    if (params.get("streak_restore") !== "1" || !sessionId) return;
    try {
      var payload = await authApiRequest("/store/confirm-streak-restore-checkout", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() }, body: JSON.stringify({ sessionId: sessionId }) });
      if (window.history && window.history.replaceState) window.history.replaceState({}, document.title, window.location.pathname);
      await openDailyStreak();
      writeDailyStreakCache(payload.streak || {});
      renderDailyStreak(payload.streak || {});
    } catch (_error) {}
  }

  async function saveStreakLossReminder(enabled) {
    var payload = await authApiRequest("/api/daily-streak/reminder", {
      method:"POST", headers:{ "Content-Type":"application/json", Authorization:"Bearer " + getToken() },
      body:JSON.stringify({ enabled:enabled }),
    });
    var cached = readDailyStreakCache();
    if (cached) writeDailyStreakCache(Object.assign({}, cached, { showStreakLossReminder:payload.enabled }));
    return payload.enabled;
  }

  function initStreakReminderSetting() {
    var setting = document.getElementById("streakLossReminders");
    if (!setting) return;
    var status = document.getElementById("streakLossReminderStatus");
    var version = 0;
    async function load() {
      var request = ++version;
      setting.disabled = true;
      if (!shellState.currentUser?.loggedIn) { status.textContent = "Sign in to change this setting."; return; }
      try {
        var payload = await authApiRequest("/api/daily-streak", { cache:"no-store", headers:{ Authorization:"Bearer " + getToken() } });
        if (request !== version) return;
        setting.checked = payload.streak?.showStreakLossReminder !== false;
        setting.disabled = false;
        status.textContent = "";
      } catch (error) { if (request === version) status.textContent = error.message; }
    }
    setting.addEventListener("change", async function () {
      setting.disabled = true;
      try { setting.checked = await saveStreakLossReminder(setting.checked); status.textContent = "Saved."; }
      catch (error) { setting.checked = !setting.checked; status.textContent = error.message; }
      finally { setting.disabled = false; }
    });
    document.addEventListener("rblxtools-session-ready", load);
    load();
  }

  function initDailyStreak() {
    initStreakReminderSetting();
    document.addEventListener("click", function (event) {
      if (event.target.closest("[data-shell-daily-streak]")) openDailyStreak();
      if (event.target.closest("#rblxDailyStreakClaim")) { var claim=event.target.closest("#rblxDailyStreakClaim"); if (claim && claim.dataset.restoreStreak === "true") beginStreakRestoreCheckout(); else claimDailyStreak(); }
      if (event.target.closest("#rblxDailyStreakRestore")) beginStreakRestoreCheckout();
      if (event.target.closest("#rblxDailyStreakRestart")) restartDailyStreak();
      var hideReminder = event.target.closest("#rblxHideStreakLossReminder");
      if (hideReminder) {
        hideReminder.disabled = true;
        saveStreakLossReminder(false).then(closeDailyStreak).catch(function (error) {
          document.getElementById("rblxDailyStreakLossStatus").textContent = error.message;
        }).finally(function () { hideReminder.disabled = false; });
      }
      if (event.target.closest("[data-shell-daily-streak-close]") || event.target.id === "rblxDailyStreakOverlay") closeDailyStreak();
      if (event.target.closest("[data-shell-daily-claim-close]") || event.target.id === "rblxDailyClaimOverlay") {
        var rewardOverlay = document.getElementById("rblxDailyClaimOverlay");
        if (rewardOverlay) rewardOverlay.hidden = true;
        var streakOverlay = document.getElementById("rblxDailyStreakOverlay");
        if (!streakOverlay || streakOverlay.hidden) document.body.classList.remove("rblx-shell-modal-open");
      }
    });
    var loadedKey = "";
    function loadStreakIndicator() {
      if (!shellState.currentUser?.loggedIn || !shellState.currentUser?.userId) {
        loadedKey = "";
        updateDailyStreakBadge(null);
        return;
      }
      var key = getDailyStreakAutoOpenKey();
      if (loadedKey === key) return;
      loadedKey = key;
      updateDailyStreakBadge(readDailyStreakCache());
      loadDailyStreak().then(function (streak) {
        if (getDailyStreakAutoOpenKey() !== key || !shouldAutoOpenDailyStreak(streak)) return;
        markDailyStreakAutoOpened();
        openDailyStreak(streak);
      }).catch(function () { if (loadedKey === key) loadedKey = ""; });
      confirmStreakRestoreFromUrl();
    }
    document.addEventListener("rblxtools-session-ready", loadStreakIndicator);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) loadStreakIndicator(); });
    window.setTimeout(loadStreakIndicator, 0);
  }

  function bindDailyStreakTrigger() {
    updateDailyStreakBadge(readDailyStreakCache());
    Array.prototype.slice.call(document.querySelectorAll("[data-shell-daily-streak]")).forEach(function (button) {
      if (button.dataset.dailyStreakBound) return;
      button.dataset.dailyStreakBound = "true";
      button.addEventListener("click", function (event) { event.preventDefault(); event.stopPropagation(); openDailyStreak(); });
    });
  }

  function initHeaderMenus() {
    var selector = "details.rblx-header-menu, details.rblx-shell-profile-menu, details.rblx-shell-notification-menu, details.rblx-shell-admin-preview";
    var closeTimers = new WeakMap();
    function clearClose(menu) {
      window.clearTimeout(closeTimers.get(menu));
      closeTimers.delete(menu);
    }
    function openMenu(menu) {
      document.querySelectorAll(selector).forEach(function (other) {
        if (other === menu) return;
        clearClose(other);
        other.open = false;
      });
      menu.open = true;
    }
    var hoverSupported = window.matchMedia("(any-hover: hover) and (any-pointer: fine)");
    function isMouse(event) { return event.pointerType === "mouse" && hoverSupported.matches; }
    document.addEventListener("pointerover", function (event) {
      if (!isMouse(event)) return;
      var menu = event.target.closest?.(selector);
      if (!menu) return;
      clearClose(menu);
      if (!menu.contains(event.relatedTarget)) openMenu(menu);
    });
    document.addEventListener("pointerout", function (event) {
      if (!isMouse(event)) return;
      var menu = event.target.closest?.(selector);
      if (!menu || menu.contains(event.relatedTarget)) return;
      clearClose(menu);
      closeTimers.set(menu, window.setTimeout(function () {
        closeTimers.delete(menu);
        if (!menu.matches(":has(:focus-visible)")) menu.open = false;
      }, 220));
    });
    document.addEventListener("focusout", function (event) {
      var menu = event.target.closest?.(selector);
      if (menu && !menu.contains(event.relatedTarget) && !menu.matches(":hover")) menu.open = false;
    });
    document.addEventListener("click", function (event) {
      var summary = event.target.closest?.("summary");
      var menu = summary?.parentElement;
      if (!menu?.matches(selector)) return;
      event.preventDefault();
      clearClose(menu);
      var mouseClick = isMouse(event) || (!event.pointerType && hoverSupported.matches && menu.matches(":hover"));
      if (mouseClick && event.detail > 0) openMenu(menu);
      else if (menu.open) menu.open = false;
      else openMenu(menu);
    });
  }

  function buildHeaderNavigationMarkup() {
    function menu(label, links) { return '<details class="rblx-header-menu"><summary>' + label + '<span>⌄</span></summary><div>' + links.map(function (link) { return '<a href="' + link[0] + '">' + link[1] + '</a>'; }).join('') + '</div></details>'; }
    return '<div class="rblx-header-center"><nav class="rblx-header-nav" aria-label="Primary navigation"><a href="./index">Home</a>' + menu('Tools', [['./template-background-changer', 'Background Changer'], ['./media-downloader', 'Media'], ['./audio-downloader', 'Audio'], ['./robux-calculator', 'Robux Calculator'], ['./animation-spoofer', 'Animations']]) + menu('AI tools', [['./ai-clothing-studio', 'AI Clothing Studio'], ['./ai-ugc', 'AI UGC Studio'], ['./thumbnail-ai', 'AI Thumbnail Studio']]) + '<a class="rblx-header-popular" href="./template-downloader">Clothing <small>Popular</small></a><a class="rblx-header-popular" href="./ugc-downloader">UGC <small>Popular</small></a><a href="./codes">Roblox Codes</a><a href="./discord-bot">Discord Bot</a><a href="./rewards">Rewards</a>' + menu('More', [['./subscriptions', 'Subscriptions'], ['./ai-tokens', 'AI Tokens'], ['./discord-bot', 'Discord Bot'], ['./rewards', 'Rewards'], ['./community', 'Community'], ['./leaderboards', 'Leaderboards']]) + '</nav><form id="rblxHeaderSearch" class="rblx-header-search" role="search" autocomplete="off"><label for="rblxHeaderSearchInput">Search RBLXTools</label><span aria-hidden="true">⌕</span><input id="rblxHeaderSearchInput" type="search" name="q" placeholder="Search pages, codes &amp; posts"><button type="button" aria-label="Clear search" hidden>×</button><div id="rblxHeaderSearchResults" class="rblx-header-search-results" role="listbox" hidden></div></form></div>';
  }

  // Kept close to the initializer so every shell uses the current product names.
  function buildHeaderNavigationMarkup() {
    function menu(label, links) { return '<details class="rblx-header-menu"><summary>' + label + '<span>⌄</span></summary><div>' + links.map(function (link) { return '<a href="' + link[0] + '">' + link[1] + '</a>'; }).join('') + '</div></details>'; }
    return '<div class="rblx-header-center"><nav class="rblx-header-nav" aria-label="Primary navigation"><a href="./index">Home</a>' + menu('Tools', [['./template-background-changer', 'Background Changer'], ['./media-downloader', 'Media'], ['./audio-downloader', 'Audio'], ['./robux-calculator', 'Robux Calculator'], ['./animation-spoofer', 'Animations']]) + menu('AI tools', [['./ai-clothing-studio', 'AI Clothing Templates'], ['./ugc-ai', 'AI UGC'], ['./ai-media', 'AI Media']]) + '<a class="rblx-header-popular" href="./template-downloader">Clothing <small>Popular</small></a><a class="rblx-header-popular" href="./ugc-downloader">UGC <small>Popular</small></a><a href="./codes">Roblox Codes</a><a href="./discord-bot">Discord Bot</a><a href="./rewards">Rewards</a>' + menu('More', [['./subscriptions', 'Subscriptions'], ['./ai-tokens', 'AI Tokens'], ['./discord-bot', 'Discord Bot'], ['./rewards', 'Rewards'], ['./community', 'Community'], ['./leaderboards', 'Leaderboards']]) + '</nav><form id="rblxHeaderSearch" class="rblx-header-search" role="search" autocomplete="off"><label for="rblxHeaderSearchInput">Search RBLXTools</label><span aria-hidden="true">⌕</span><input id="rblxHeaderSearchInput" type="search" name="q" placeholder="Search pages, codes &amp; posts"><button type="button" aria-label="Clear search" hidden>×</button><div id="rblxHeaderSearchResults" class="rblx-header-search-results" role="listbox" hidden></div></form></div>';
  }

  function trackQuestActivity(action, detail) {
    var token = getToken();
    if (!token && !shellState.currentUser?.loggedIn) return;
    fetch(API_BASE + "/api/rewards/daily-activity", {
      method: "POST", credentials: "include", keepalive: true,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(Object.assign({ action: action }, detail)),
    }).catch(function () {});
  }
  window.RBLXToolsQuestActivity = trackQuestActivity;

  function initQuestInteractions() {
    var tool = normalizePath(location.pathname);
    document.addEventListener("ended", function (event) {
      if (event.target.matches?.(".tutorial-video-box video, .video-box video")) trackQuestActivity("tutorial_watch", { tool: tool });
    }, true);
    document.addEventListener("toggle", function (event) {
      var menu = event.target;
      if (!menu.open || !menu.matches?.(".rblx-header-menu,.rblx-shell-profile-menu")) return;
      var category = menu.matches(".rblx-shell-profile-menu") ? "account" : menu.querySelector("summary")?.textContent.replace("⌄", "").trim().toLowerCase();
      if (category) trackQuestActivity("nav_category", { id: category });
    }, true);
    document.addEventListener("click", function (event) {
      var target = event.target;
      if (!target.closest) return;
      var link = target.closest(".rblx-shell-nav-group .rblx-shell-nav-link, #rblxHeaderSearchResults a, .rblx-header-popular");
      if (link?.closest("#rblxHeaderSearchResults")) trackQuestActivity("tool_search", { tool: new URL(link.href).pathname });
      else if (link?.closest(".rblx-shell-nav-group")) {
        var category = link.closest(".rblx-shell-nav-group").querySelector(".rblx-shell-nav-group-title").textContent.toLowerCase();
        trackQuestActivity("nav_category", { id: category });
      } else if (link?.classList.contains("rblx-header-popular")) trackQuestActivity("nav_category", { id: new URL(link.href).pathname.includes("ugc") ? "ugc" : "clothing" });
      if (target.closest("[data-share-page]") || (tool === "/robux-calculator" && target.closest("[data-share]"))) trackQuestActivity("tool_share", { tool: tool });
    });
  }

  function updateToolBookmarkButton(button, href) {
    var tool = canonicalBookmarkPath(href);
    if (!tool) return;
    var saved = Boolean(readToolBookmarks()[tool]);
    button.dataset.bookmarkTool = tool;
    button.setAttribute("aria-pressed", String(saved));
    button.setAttribute("aria-label", (saved ? "Remove from favorites: " : "Favorite ") + bookmarkTools[tool]);
    button.title = button.getAttribute("aria-label");
    button.textContent = button.classList.contains("is-icon") ? (saved ? "★" : "☆") : (saved ? "★ Favorited" : "☆ Favorite");
  }

  function createToolBookmark(href, iconOnly) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "rblx-tool-bookmark" + (iconOnly ? " is-icon" : "");
    updateToolBookmarkButton(button, href);
    button.addEventListener("click", function () {
      var tool = button.dataset.bookmarkTool;
      if (!tool) return;
      var bookmarks = readToolBookmarks();
      var saving = !bookmarks[tool];
      if (saving) bookmarks[tool] = bookmarkTools[tool];
      else delete bookmarks[tool];
      try { localStorage.setItem("rblxtools-bookmarked-tools", JSON.stringify(bookmarks)); } catch (_error) { return; }
      document.querySelectorAll("[data-bookmark-tool]").forEach(function (control) {
        updateToolBookmarkButton(control, control.dataset.bookmarkTool);
      });
      renderToolBookmarks();
      if (saving) trackQuestActivity("tool_bookmark", { tool: tool });
    });
    return button;
  }

  function initAdminMemberMenus() {
    var scheduled = false;
    function identifier(node) {
      var data = node.dataset || {};
      var id = data.memberProfileId || data.assetMemberProfileId || data.communityProfileUserId || data.communityProfile || data.liveAuthor || data.memberId || "";
      if (!id && node.getAttribute("href")) {
        var match = node.getAttribute("href").match(new RegExp("/members/([^/?#]+)"));
        if (match) id = decodeURIComponent(match[1]);
      }
      return /^(?:anonymous-[a-f0-9]{24}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(id) ? id : "";
    }
    function addMenu(target, id) {
      if (!shellState.isAdmin || !id || id === shellState.currentUser?.userId || id === getCachedAuthUser()?.publicAlias || !target?.parentElement || target.dataset.adminMemberAttached) return;
      target.dataset.adminMemberAttached = "true";
      var button = document.createElement("button");
      button.type = "button";
      button.className = "rblx-admin-member-dots";
      button.dataset.adminMemberTarget = id;
      button.title = "Manage member";
      button.setAttribute("aria-label", "Manage member");
      button.textContent = "⋮";
      target.insertAdjacentElement("afterend", button);
    }
    function scan() {
      scheduled = false;
      if (!shellState.isAdmin) document.querySelectorAll(".rblx-admin-member-dots").forEach(function (button) { button.previousElementSibling?.removeAttribute("data-admin-member-attached"); button.remove(); });
      var identities = document.querySelectorAll('a[href*="/members/"],[data-member-profile-id],[data-asset-member-profile-id],[data-community-profile-user-id],.ai-community-comment [data-community-profile],.leaderboard-row[data-member-id]');
      identities.forEach(function (node) {
        var id = identifier(node);
        if (!id) return;
        if (id.startsWith("anonymous-")) {
          if (node.tagName === "A") node.removeAttribute("href");
          node.setAttribute("aria-disabled", "true");
          node.dataset.anonymousProfile = "true";
        }
      });

      // Keep creator cards, asset details and leaderboards free of member controls.
      var commentRows = ".ai-assets-comment,.ai-community-comment,.community-comment,.member-profile-comment,.comment[data-live-author]";
      document.querySelectorAll(commentRows).forEach(function (row) {
        var target = row.querySelector(".ai-assets-comment-head > strong,.ai-community-comment-user,.community-comment-author .rblx-shell-chat-name-button,.comment-author-name,.member-comment-copy > a");
        if (!target || target.closest(commentRows) !== row) return;
        var name = target.querySelector(".rblx-shell-chat-name-text,[data-live-author-name]");
        var badge = name && target.querySelector(".rblx-shell-chat-plus-mark,.member-comment-tag");
        if (badge && name.nextElementSibling !== badge) name.after(badge);
        addMenu(target, identifier(row) || identifier(target));
      });
      document.querySelectorAll(".rblx-shell-chat-message[data-live-author]").forEach(function (row) {
        var id = identifier(row);
        if (id.startsWith("anonymous-")) row.querySelectorAll("[data-chat-action=profile]").forEach(function (button) { button.dataset.anonymousProfile = "true"; button.setAttribute("aria-disabled", "true"); });
        addMenu(row.querySelector(".rblx-shell-chat-name-button"), id);
      });
      var profileHeading = document.querySelector("#memberCard .member-copy h1");
      if (profileHeading) {
        var id = location.pathname.split("/members/")[1] || "";
        if (id) addMenu(profileHeading, id);
      }
    }
    function schedule() { if (!scheduled) { scheduled = true; requestAnimationFrame(scan); } }
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("rblxtools-session-ready", schedule);
    document.addEventListener("click", function (event) {
      var blocked = event.target.closest?.("[data-anonymous-profile]");
      if (blocked && !event.target.closest(".rblx-admin-member-dots")) { event.preventDefault(); event.stopImmediatePropagation(); return; }
      var trigger = event.target.closest?.("[data-admin-member-target]");
      if (!trigger || !shellState.isAdmin) return;
      event.preventDefault();
      event.stopPropagation();
      openAdminMemberMenu(trigger.dataset.adminMemberTarget);
    }, true);
    schedule();
  }

  async function openAdminMemberMenu(identifier) {
    if (!shellState.isAdmin || document.getElementById("rblxMemberAdminDialog")) return;
    var dialog = document.createElement("dialog");
    dialog.id = "rblxMemberAdminDialog";
    dialog.dataset.rblxShellOverlay = "true";
    dialog.className = "rblx-member-admin-dialog";
    dialog.innerHTML = '<h2>Manage member</h2><p data-admin-identity>Loading account…</p><div class="rblx-member-admin-actions"><button type="button" data-admin-copy disabled>Copy user ID</button></div><label>Moderation reason<textarea data-admin-reason rows="3" maxlength="280" placeholder="Explain the action to the member"></textarea></label><label>Timeout duration (minutes)<input data-admin-minutes type="number" min="1" max="40320" value="10"></label><p data-admin-status role="status"></p><div class="rblx-member-admin-actions"><button type="button" data-admin-timeout disabled>Timeout chat</button><button type="button" data-admin-ban disabled>Ban website account</button><button type="button" data-admin-close>Close</button></div>';
    document.body.appendChild(dialog);
    dialog.addEventListener("close", function () { dialog.remove(); });
    dialog.querySelector("[data-admin-close]").onclick = function () { dialog.close(); };
    dialog.showModal();
    var status = dialog.querySelector("[data-admin-status]");
    try {
      var data = await authApiRequest("/admin/member-management/" + encodeURIComponent(identifier), { method: "GET", cache: "no-store" });
      var member = data.member;
      dialog.querySelector("[data-admin-identity]").textContent = member.displayName + " · " + member.id;
      var copy = dialog.querySelector("[data-admin-copy]");
      copy.disabled = false;
      copy.onclick = async function () { try { await navigator.clipboard.writeText(member.id); status.textContent = "User ID copied."; } catch (_error) { status.textContent = "Could not copy the ID. Select it above."; } };
      var timeout = dialog.querySelector("[data-admin-timeout]"), ban = dialog.querySelector("[data-admin-ban]");
      timeout.disabled = ban.disabled = Boolean(member.isAdmin);
      async function act(button, endpoint, values) {
        var reason = dialog.querySelector("[data-admin-reason]").value.trim();
        if (!reason) { status.textContent = "A written moderation reason is required."; return; }
        timeout.disabled = ban.disabled = true;
        try {
          var result = await authApiRequest(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ userId: member.id, reason: reason }, values)) });
          status.textContent = result.message || "Moderation action applied.";
        } catch (error) { status.textContent = error.message; }
        finally { timeout.disabled = ban.disabled = false; }
      }
      timeout.onclick = function () { var minutes = Number(dialog.querySelector("[data-admin-minutes]").value); if (!Number.isInteger(minutes) || minutes < 1 || minutes > 40320) { status.textContent = "Choose a valid timeout duration."; return; } act(timeout, "/admin/chat-timeout", { minutes: minutes }); };
      ban.onclick = function () { if (window.confirm("Ban this member from RBLXTools?")) act(ban, "/admin/site-blacklist", {}); };
    } catch (error) { status.textContent = error.message; }
  }

  function initToolBookmarkControls() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initToolBookmarkControls, { once: true });
      return;
    }
    document.querySelectorAll("#tools-section a.tool-card, .tool-category a.tool-card").forEach(function (card) {
      var tool = canonicalBookmarkPath(card.getAttribute("href"));
      if (!tool || card.parentElement.classList.contains("rblx-home-tool-favorite-wrap")) return;
      var wrapper = document.createElement("div");
      wrapper.className = "rblx-home-tool-favorite-wrap";
      card.parentNode.insertBefore(wrapper, card);
      wrapper.appendChild(card);
      wrapper.appendChild(createToolBookmark(tool, true));
      var reportButton = document.createElement("button");
      reportButton.type = "button";
      reportButton.className = "rblx-home-tool-report";
      reportButton.textContent = "⚠";
      reportButton.dataset.toolReportTarget = bookmarkTools[tool];
      reportButton.dataset.toolReportPage = tool;
      reportButton.title = "Report issue with " + bookmarkTools[tool];
      reportButton.setAttribute("aria-label", reportButton.title);
      wrapper.appendChild(reportButton);
    });
    var tool = canonicalBookmarkPath(location.pathname);
    if (!tool && document.querySelector(".rblx-home-tool-report") && !document.querySelector('script[src*="tool-report.js"]')) {
      var homeReportScript = document.createElement("script");
      homeReportScript.src = "/tool-report.js?v=20261216-report-v2";
      document.body.appendChild(homeReportScript);
    }
    if (!tool || document.getElementById("rblxToolActions")) return;
    var heading = document.querySelector("#rblxShellPage .tool-card-title, #roblox-ugc-title, #rblx-hub-title");
    if (tool === "/ugc-ai") heading = document.querySelector(".ugc-left .ugc-control-head");
    if (!heading || !heading.getClientRects().length) heading = document.querySelector("#rblxShellPage main h1, #rblxShellPage h1");
    if (!heading) return;
    var actions = document.createElement("div");
    actions.id = "rblxToolActions";
    actions.className = "rblx-tool-actions";
    actions.dataset.toolName = document.body.dataset.toolReport || bookmarkTools[tool];
    actions.appendChild(createToolBookmark(tool, false));
    var studioScreen = tool === "/ai-media" ? document.querySelector("#rblxShellPage main.screen") : null;
    if (studioScreen) {
      actions.classList.add("rblx-tool-actions-studio");
      studioScreen.prepend(actions);
    } else if (heading.classList.contains("ugc-control-head")) {
      heading.appendChild(actions);
    } else {
      var row = document.createElement("div");
      row.className = "rblx-tool-heading-row";
      heading.parentNode.insertBefore(row, heading);
      row.appendChild(heading);
      row.appendChild(actions);
    }
    var report = document.querySelector(".tool-report-trigger");
    if (report) { report.onclick = null; report.dataset.toolReportTarget = actions.dataset.toolName; report.textContent = "Report issue"; actions.appendChild(report); }
    if (!window.RBLXToolsToolReport && !document.querySelector('script[src*="report-v2"]')) {
      var reportScript = document.createElement("script");
      reportScript.src = "/tool-report.js?v=20261216-report-v2";
      document.body.appendChild(reportScript);
    }
  }

  function initHeaderSearch() {
    var form = document.getElementById("rblxHeaderSearch");
    var input = document.getElementById("rblxHeaderSearchInput");
    var clear = form && form.querySelector("button");
    var results = document.getElementById("rblxHeaderSearchResults");
    if (!form || !input || !results || form.dataset.ready === "1") return;
    form.dataset.ready = "1";
    var timer = 0;
    var requestId = 0;
    var currentResults = [];

    function close() { results.hidden = true; results.replaceChildren(); currentResults = []; }
    function render(items, message) {
      results.replaceChildren();
      currentResults = Array.isArray(items) ? items : [];
      if (message) {
        var note = document.createElement("div"); note.className = "rblx-header-search-note"; note.textContent = message; results.appendChild(note);
      } else {
        currentResults.forEach(function (item) {
          var link = document.createElement("a");
          link.href = String(item.href || "/"); link.setAttribute("role", "option");
          var thumbnail = String(item.thumbnail || "").trim();
          if (thumbnail) { var image = document.createElement("img"); image.src = thumbnail; image.alt = ""; image.loading = "lazy"; link.appendChild(image); }
          var copy = document.createElement("div"); copy.className = "rblx-header-search-result-copy";
          var type = document.createElement("small"); type.textContent = String(item.type || "Page");
          var title = document.createElement("strong"); title.textContent = String(item.title || "RBLXTools");
          var detail = document.createElement("span"); detail.textContent = String(item.description || "");
          copy.append(type, title); if (detail.textContent) copy.appendChild(detail); link.appendChild(copy); results.appendChild(link);
        });
      }
      results.hidden = false;
    }
    function search() {
      var query = String(input.value || "").trim();
      if (clear) clear.hidden = !query;
      if (query.length < 2) { close(); return; }
      var thisRequest = ++requestId;
      render([], "Searching public RBLXTools pages…");
      fetch(API_BASE + "/api/site-search?q=" + encodeURIComponent(query), { credentials: "include", cache: "no-store" })
        .then(function (response) { return response.ok ? response.json() : Promise.reject(new Error("Search unavailable")); })
        .then(function (payload) {
          if (thisRequest !== requestId) return;
          var items = Array.isArray(payload && payload.results) ? payload.results : [];
          render(items, items.length ? "" : "No public pages, code guides, or community posts matched that search.");
        })
        .catch(function () { if (thisRequest === requestId) render([], "Search is temporarily unavailable. Please try again."); });
    }
    input.addEventListener("input", function () { window.clearTimeout(timer); timer = window.setTimeout(search, 150); });
    input.addEventListener("focus", function () { if (String(input.value || "").trim().length >= 2) search(); });
    form.addEventListener("submit", function (event) { event.preventDefault(); if (currentResults[0] && currentResults[0].href) { trackQuestActivity("tool_search", { tool: new URL(currentResults[0].href, location.href).pathname }); window.location.href = currentResults[0].href; } else search(); });
    if (clear) clear.addEventListener("click", function () { input.value = ""; clear.hidden = true; close(); input.focus(); });
    document.addEventListener("click", function (event) { if (!form.contains(event.target)) close(); });
    document.addEventListener("keydown", function (event) { if (event.key === "Escape" && !results.hidden) { close(); input.blur(); } });
  }

  var profilePreview = null;
  var profilePreviewHideTimer = null;
  var profilePreviewStatsCache = Object.create(null);
  var profilePreviewMemberCache = Object.create(null);
  var profilePreviewRequest = 0;
  function profilePreviewIdMarkup(profileId, allowed) {
    var style = ' style="overflow:hidden;max-width:205px;color:#7f94ae;font-size:8px;font-weight:700;letter-spacing:.015em;text-overflow:ellipsis;white-space:nowrap"';
    return profileId && allowed && shellState.isAdmin ? '<small class="rblx-shell-profile-preview-id"' + style + '>User ID: ' + escapeHtml(profileId) + '</small>' : '<small class="rblx-shell-profile-preview-id"' + style + ' hidden></small>';
  }
  function ensureProfilePreview() {
    if (profilePreview) return profilePreview;
    profilePreview = document.createElement("div");
    profilePreview.className = "rblx-shell-profile-preview";
    profilePreview.setAttribute("role", "status");
    profilePreview.hidden = true;
    document.body.appendChild(profilePreview);
    return profilePreview;
  }

  function positionProfilePreview(x, y) {
    var preview = ensureProfilePreview();
    var width = preview.offsetWidth || 220;
    var height = preview.offsetHeight || 64;
    preview.style.left = Math.max(10, Math.min(window.innerWidth - width - 10, Number(x || 0) + 16)) + "px";
    preview.style.top = Math.max(10, Math.min(window.innerHeight - height - 10, Number(y || 0) + 16)) + "px";
  }

  // Start the two small member lookups while cards/messages are rendered, so a
  // hover can use cached identity and follower data instead of making users wait.
  function warmProfilePreview(profile) {
    if (profile && (profile.skipLookup || profile.anonymous || String(profile.userId || "").startsWith("anonymous-"))) return;
    var profileId = String(profile && profile.userId || "");
    if (!profileId) return;
    var headers = getToken() ? { Authorization: 'Bearer ' + getToken() } : {};
    if (!profilePreviewStatsCache[profileId] && !profilePreviewStatsCache[profileId + ':loading']) {
      profilePreviewStatsCache[profileId + ':loading'] = true;
      fetch('/api/members/' + encodeURIComponent(profileId), { credentials: 'include', headers: headers })
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (payload) { if (payload) profilePreviewStatsCache[profileId] = { followerCount: payload.followerCount, followingCount: payload.followingCount, canViewMemberId: Boolean(payload.canViewMemberId) }; })
        .catch(function () {}).finally(function () { delete profilePreviewStatsCache[profileId + ':loading']; });
    }
    if (!profilePreviewMemberCache[profileId] && !profilePreviewMemberCache[profileId + ':loading']) {
      profilePreviewMemberCache[profileId + ':loading'] = true;
      fetch('/api/community-members/' + encodeURIComponent(profileId), { credentials: 'include', headers: headers })
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (payload) { var member = payload && payload.member; if (member) profilePreviewMemberCache[profileId] = { displayName: String(member.name || profile.displayName || 'Member'), avatarUrl: String(member.avatarUrl || ''), bio: String(member.bio || profile.bio || ''), joinedAt: String(member.joinedAt || ''), plan: String(member.plan || profile.plan || 'free') }; })
        .catch(function () {}).finally(function () { delete profilePreviewMemberCache[profileId + ':loading']; });
    }
  }

  function previewProfile(profile, eventOrAnchor) {
    if (!profile || profile.anonymous || String(profile.userId || "").startsWith("anonymous-")) return;
    if (profilePreviewHideTimer) window.clearTimeout(profilePreviewHideTimer);
    var preview = ensureProfilePreview();
    var profileId = String(profile.userId || "");
    var requestId = ++profilePreviewRequest;
    var savedMember = profilePreviewMemberCache[profileId];
    if (savedMember) profile = Object.assign({}, profile, savedMember);
    var plan = String(profile.plan || "free").toLowerCase();
    var avatarFallback = escapeHtml(profile.avatarText || getInitials(profile.displayName));
    var avatar = profile.avatarUrl ? '<img src="' + escapeHtml(profile.avatarUrl) + '" alt="" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'grid\';"><span class="rblx-shell-profile-preview-avatar-fallback" style="display:none">' + avatarFallback + '</span>' : '<span class="rblx-shell-profile-preview-avatar-fallback">' + avatarFallback + '</span>';
    var cachedStats = profilePreviewStatsCache[profileId];
    var statsText = cachedStats ? Number(cachedStats.followerCount || 0) + ' followers · ' + Number(cachedStats.followingCount || 0) + ' following' : (profile.skipLookup ? 'Member profile' : 'Loading profile…');
    preview.className = "rblx-shell-profile-preview is-" + (plan === "pro" || plan === "plus" ? plan : "free");
    preview.dataset.memberId = profileId;
    var joinedText = profile.joinedAt && !Number.isNaN(new Date(profile.joinedAt).getTime()) ? 'Account created ' + new Date(profile.joinedAt).toLocaleDateString() : '';
    var bioText = String(profile.bio || '').trim();
    preview.innerHTML = '<span class="rblx-shell-profile-preview-avatar">' + avatar + '</span><span class="rblx-shell-profile-preview-copy"><strong>' + escapeHtml(profile.displayName || "Member") + '</strong>' + (bioText ? '<small class="rblx-shell-profile-preview-bio">' + escapeHtml(bioText) + '</small>' : '') + '<small class="rblx-shell-profile-preview-stats">' + escapeHtml(statsText) + '</small>' + (joinedText ? '<small class="rblx-shell-profile-preview-joined">' + escapeHtml(joinedText) + '</small>' : '') + '<small>View profile</small>' + profilePreviewIdMarkup(profileId, true) + '</span>';
    preview.hidden = false;
    var x = eventOrAnchor && Number.isFinite(eventOrAnchor.clientX) ? eventOrAnchor.clientX : 0;
    var y = eventOrAnchor && Number.isFinite(eventOrAnchor.clientY) ? eventOrAnchor.clientY : 0;
    if (!x && eventOrAnchor && typeof eventOrAnchor.getBoundingClientRect === "function") { var rect = eventOrAnchor.getBoundingClientRect(); x = rect.right; y = rect.top + (rect.height / 2); }
    positionProfilePreview(x, y);
    if (!profile.skipLookup && profileId && !cachedStats && !profilePreviewStatsCache[profileId + ':loading']) {
      profilePreviewStatsCache[profileId + ':loading'] = true;
      fetch('/api/members/' + encodeURIComponent(profileId), { credentials: 'include', headers: getToken() ? { Authorization: 'Bearer ' + getToken() } : {} }).then(function (response) { return response.ok ? response.json() : null; }).then(function (payload) {
        if (!payload) return;
        profilePreviewStatsCache[profileId] = { followerCount: payload.followerCount, followingCount: payload.followingCount, canViewMemberId: Boolean(payload.canViewMemberId) };
        if (requestId === profilePreviewRequest && profilePreview && !profilePreview.hidden && profilePreview.dataset.memberId === profileId) {
          var stats = profilePreview.querySelector('.rblx-shell-profile-preview-stats');
          if (stats) stats.textContent = Number(payload.followerCount || 0) + ' followers · ' + Number(payload.followingCount || 0) + ' following';
          var memberIdLine = profilePreview.querySelector('.rblx-shell-profile-preview-id');
          if (memberIdLine && payload.canViewMemberId && shellState.isAdmin) { memberIdLine.hidden = false; memberIdLine.textContent = 'User ID: ' + profileId; }
        }
      }).catch(function () {}).finally(function () { delete profilePreviewStatsCache[profileId + ':loading']; });
    }
    if (!profile.skipLookup && profileId && !savedMember && !profilePreviewMemberCache[profileId + ':loading']) {
      profilePreviewMemberCache[profileId + ':loading'] = true;
      fetch('/api/community-members/' + encodeURIComponent(profileId), { credentials: 'include', headers: getToken() ? { Authorization: 'Bearer ' + getToken() } : {} })
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (payload) {
          var member = payload && payload.member;
          if (!member) return;
          var resolved = { displayName: String(member.name || profile.displayName || 'Member'), avatarUrl: String(member.avatarUrl || ''), bio: String(member.bio || profile.bio || ''), joinedAt: String(member.joinedAt || profile.joinedAt || ''), plan: String(member.plan || profile.plan || 'free') };
          profilePreviewMemberCache[profileId] = resolved;
          // A fetch that finishes after the cursor has left must never resurrect
          // a preview at the pointer location.
          if (requestId !== profilePreviewRequest || !profilePreview || profilePreview.hidden || profilePreview.dataset.memberId !== profileId) return;
          var avatarNode = profilePreview.querySelector('.rblx-shell-profile-preview-avatar');
          var fallback = escapeHtml(getInitials(resolved.displayName));
          if (avatarNode) avatarNode.innerHTML = resolved.avatarUrl ? '<img src="' + escapeHtml(resolved.avatarUrl) + '" alt="" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'grid\';"><span class="rblx-shell-profile-preview-avatar-fallback" style="display:none">' + fallback + '</span>' : '<span class="rblx-shell-profile-preview-avatar-fallback">' + fallback + '</span>';
          var nameNode = profilePreview.querySelector('.rblx-shell-profile-preview-copy strong');
          if (nameNode) nameNode.textContent = resolved.displayName;
          var bioNode = profilePreview.querySelector('.rblx-shell-profile-preview-bio');
          if (bioNode) bioNode.textContent = resolved.bio;
          else if (resolved.bio) { bioNode = document.createElement('small'); bioNode.className = 'rblx-shell-profile-preview-bio'; bioNode.textContent = resolved.bio; var statsNode = profilePreview.querySelector('.rblx-shell-profile-preview-stats'); if (statsNode) statsNode.parentNode.insertBefore(bioNode, statsNode); }
          var joinedNode = profilePreview.querySelector('.rblx-shell-profile-preview-joined');
          if (joinedNode && resolved.joinedAt && !Number.isNaN(new Date(resolved.joinedAt).getTime())) joinedNode.textContent = 'Account created ' + new Date(resolved.joinedAt).toLocaleDateString();
          else if (resolved.joinedAt && !Number.isNaN(new Date(resolved.joinedAt).getTime())) { joinedNode = document.createElement('small'); joinedNode.className = 'rblx-shell-profile-preview-joined'; joinedNode.textContent = 'Account created ' + new Date(resolved.joinedAt).toLocaleDateString(); var viewNode = profilePreview.querySelector('.rblx-shell-profile-preview-copy > small:not(.rblx-shell-profile-preview-stats):not(.rblx-shell-profile-preview-bio):not(.rblx-shell-profile-preview-joined)'); if (viewNode) viewNode.parentNode.insertBefore(joinedNode, viewNode); }
          profilePreview.className = 'rblx-shell-profile-preview is-' + (resolved.plan === 'pro' || resolved.plan === 'plus' ? resolved.plan : 'free');
        }).catch(function () {}).finally(function () { delete profilePreviewMemberCache[profileId + ':loading']; });
    }
  }

  function hideProfilePreview(delay) {
    if (profilePreviewHideTimer) window.clearTimeout(profilePreviewHideTimer);
    profilePreviewRequest += 1;
    profilePreviewHideTimer = window.setTimeout(function () { if (profilePreview) profilePreview.hidden = true; }, Number(delay || 0));
  }

  document.addEventListener("pointermove", function (event) { if (profilePreview && !profilePreview.hidden) positionProfilePreview(event.clientX, event.clientY); }, { passive: true });

  window.RBLXToolsProfile = {
    open: function (profile, anchorEl) {
      if (!profile) return;
      openProfileModal(profile, anchorEl || null);
    },
    close: closeProfileModal,
    preview: previewProfile,
    preload: warmProfilePreview,
    hidePreview: hideProfilePreview,
    getCurrentIdentity: function () {
      var identity = getSocketChatIdentity() || {};
      return {
        userId: shellState.currentUser && shellState.currentUser.userId ? String(shellState.currentUser.userId) : "",
        displayName: identity.displayName || "",
        username: identity.username || "",
        avatarUrl: identity.avatarUrl || "",
        bio: identity.bio || "",
        plan: identity.plan || "free",
        isPlus: Boolean(identity.isPlus)
      };
    }
  };

  window.RBLXToolsMembers = {
    href: function (userId) {
      var id = String(userId || "").trim();
      return id && !id.startsWith("anonymous-") ? "/members/" + encodeURIComponent(id) : "";
    },
    open: function (userId) {
      var href = this.href(userId);
      if (href) window.location.assign(href);
    }
  };

  function setSupportStatus(message, tone) {
    if (!shellState.supportStatus) return;
    if (window.RBLXToolsToast.showResult(shellState.supportStatus, message, tone)) return;
    shellState.supportStatus.textContent = message || "";
    shellState.supportStatus.className = "rblx-shell-support-status" + (tone ? " is-" + tone : "");
  }

  function setAuthStatus(message, tone) {
    if (!shellState.authStatus) return;
    if (window.RBLXToolsToast.showResult(shellState.authStatus, message, tone)) return;
    shellState.authStatus.textContent = message || "";
    shellState.authStatus.className = "rblx-shell-auth-status" + (tone ? " is-" + tone : "");
  }

  function getCleanCurrentUrl() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete("auth");
      return url.toString();
    } catch (_error) {
      return window.location.href;
    }
  }

  // A login should always return to this site. Do not trust a return path
  // supplied by any page or third-party script.
  function getSafeAuthReturnUrl(value) {
    var fallback = getCleanCurrentUrl();
    try {
      var destination = new URL(String(value || fallback), window.location.href);
      return destination.origin === window.location.origin ? destination.href : fallback;
    } catch (_error) {
      return fallback;
    }
  }

  function loadGoogleScript() {
    if (window.google && window.google.accounts && window.google.accounts.id) {
      return Promise.resolve();
    }
    if (window.__rblxGoogleScriptPromise) {
      return window.__rblxGoogleScriptPromise;
    }

    window.__rblxGoogleScriptPromise = new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[src="' + GOOGLE_SCRIPT_SRC + '"]');
      if (existing) {
        existing.addEventListener("load", function () { resolve(); }, { once: true });
        existing.addEventListener("error", function () { reject(new Error("Could not load Google Sign-In.")); }, { once: true });
        return;
      }

      var script = document.createElement("script");
      script.src = GOOGLE_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.onload = function () { resolve(); };
      script.onerror = function () { reject(new Error("Could not load Google Sign-In.")); };
      document.head.appendChild(script);
    });

    return window.__rblxGoogleScriptPromise;
  }

  function setAuthMode(mode) {
    shellState.authMode = mode === "signup" ? "signup" : "login";
    var signup = shellState.authMode === "signup";
    if (shellState.authForm) {
      shellState.authForm.querySelectorAll("[data-signup-only]").forEach(function (field) {
        field.hidden = !signup;
        field.querySelector("input").disabled = !signup;
      });
    }
    if (!signup && shellState.authConfirmPassword) shellState.authConfirmPassword.value = "";
    if (shellState.authLoginTab) {
      shellState.authLoginTab.classList.toggle("is-active", shellState.authMode === "login");
    }
    if (shellState.authSignupTab) {
      shellState.authSignupTab.classList.toggle("is-active", shellState.authMode === "signup");
    }
    if (shellState.authTitle) {
      shellState.authTitle.textContent = shellState.authMode === "signup" ? "Create your account" : "Welcome back - sign in";
    }
    if (shellState.authCopy) {
      shellState.authCopy.textContent = shellState.authMode === "signup"
        ? "Create an account to connect your tools, membership, and future purchases to one profile."
        : "Sign in to keep your tools, membership, and account access connected.";
    }
    if (shellState.authSubmit) {
      shellState.authSubmit.textContent = shellState.authMode === "signup" ? "Create Account" : "Sign In";
      shellState.authSubmit.disabled = false;
    }
    if (shellState.authPassword) {
      shellState.authPassword.autocomplete = shellState.authMode === "signup" ? "new-password" : "current-password";
    }
    if (shellState.authSwitchPrompt && shellState.authSwitchButton) {
      shellState.authSwitchPrompt.firstChild.textContent = shellState.authMode === "signup" ? "Already have an account? " : "New to RBLXTools? ";
      shellState.authSwitchButton.textContent = shellState.authMode === "signup" ? "Login" : "Sign Up";
    }
    if (shellState.authGoogleNote) {
      shellState.authGoogleNote.textContent = shellState.authMode === "signup"
        ? "Use Google with the email you want tied to your RBLXTools account."
        : "Use the same Google email tied to your existing RBLXTools account.";
    }
    renderAuthGoogleButton();
    setAuthStatus("", "");
  }

  function closeAuthModal() {
    if (!shellState.authOverlay || !shellState.authModal) return;
    shellState.authOverlay.classList.remove("is-open");
    shellState.authOverlay.setAttribute("aria-hidden", "true");
    shellState.authModal.classList.remove("is-open");
    document.body.classList.remove("rblx-shell-modal-open");
    shellState.authReturnUrl = "";
    setAuthStatus("", "");
  }

  function openAuthModal(options) {
    options = options || {};
    if (!shellState.authOverlay || !shellState.authModal) return;
    shellState.authReturnUrl = getSafeAuthReturnUrl(options.returnTo);
    setAuthMode("signup");
    if (shellState.authConfirmPassword) shellState.authConfirmPassword.value = "";
    if (shellState.authAffiliateCode) shellState.authAffiliateCode.value = getReferralCode();
    if (shellState.authPassword) {
      shellState.authPassword.value = "";
      shellState.authPassword.type = "password";
    }
    if (shellState.authTogglePassword) {
      shellState.authTogglePassword.textContent = "Show";
    }
    setAuthStatus(options.message || "", "");
    shellState.authOverlay.classList.add("is-open");
    shellState.authOverlay.setAttribute("aria-hidden", "false");
    shellState.authModal.classList.add("is-open");
    document.body.classList.add("rblx-shell-modal-open");
    // Login and sign-up use the same desktop ad rails as the membership and
    // reward modals. Mount them only after the overlay is visible.
    mountModalVerticalAds(shellState.authOverlay);
    if (shellState.authEmail && !shellState.authEmail.value) {
      var cachedUser = getCachedAuthUser();
      shellState.authEmail.value = String(cachedUser && cachedUser.email || "").trim();
    }
    window.setTimeout(function () {
      if (shellState.authMode === "signup" && shellState.authDisplayName) shellState.authDisplayName.focus();
      else if (shellState.authEmail) shellState.authEmail.focus();
    }, 40);
    loadAuthGoogleConfig();
  }

  window.RBLXToolsAuth = window.RBLXToolsAuth || {};
  window.RBLXToolsAuth.open = function (options) {
    openAuthModal(options || { mode: "login" });
  };
  window.addEventListener("rblxtools-open-auth", function (event) {
    openAuthModal(event && event.detail ? event.detail : { mode: "login" });
  });

  function finishAuthSuccess(result, successMessage) {
    var user = result && result.user ? result.user : null;
    shellState.authGeneration += 1;
    shellState.sessionCheckPromise = null;
    shellState.authResolved = true;
    setChatAuthToken(result && result.token ? result.token : "");
    saveCachedAuthUser(user);
    writeCachedPlusStatus(hasPlusFromPayload(result) || hasPlusFromPayload(user));
    clearLegacyAuthTokenCache();
    setAuthStatus(successMessage, "success");
    var nextState = buildUserStateFromPayload(result, shellState.moderation) || resolveUserState();
    if (nextState && typeof nextState.then !== "function") {
      updateAuthUi(nextState);
    }
    dispatchMembershipUpdate({
      user: user || {},
      plan: getMembershipPlan(result, user, hasPlusFromPayload(result) || hasPlusFromPayload(user)),
      premiumActive: hasPlusFromPayload(result) || hasPlusFromPayload(user)
    });
    window.setTimeout(function () {
      var destination = getSafeAuthReturnUrl(shellState.authReturnUrl);
      closeAuthModal();
      window.location.href = destination;
    }, 350);
  }

  function waitForAuthRetry(delay) {
    return new Promise(function (resolve) { window.setTimeout(resolve, delay); });
  }

  function isTemporaryAuthStatus(status) {
    return status === 429 || status === 502 || status === 503 || status === 504;
  }

  async function authApiRequest(path, options) {
    var requestOptions = Object.assign({ credentials: "include" }, options || {});

    // A brief retry covers a cold/restarting app server without showing a false failed login.
    for (var attempt = 0; attempt < 2; attempt += 1) {
      var response;
      try {
        response = await fetch(API_BASE + path, requestOptions);
      } catch (_error) {
        if (attempt === 0) {
          await waitForAuthRetry(600);
          continue;
        }
        throw new Error("The sign-in service is temporarily unavailable. Please try again in a moment.");
      }

      var contentType = response.headers.get("content-type") || "";
      var payload = contentType.indexOf("application/json") !== -1
        ? await response.json().catch(function () { return null; })
        : null;

      if (response.ok) return payload || {};
      if (payload?.websiteBlacklisted) { location.replace("/banned"); throw new Error(payload.error || "Website access revoked."); }

      if (isTemporaryAuthStatus(response.status) && attempt === 0) {
        await waitForAuthRetry(600);
        continue;
      }

      if (payload && payload.error) throw new Error(payload.error);
      throw new Error(isTemporaryAuthStatus(response.status)
        ? "The sign-in service is temporarily unavailable. Please try again in a moment."
        : "We could not complete that request. Please check your details and try again.");
    }

    throw new Error("The sign-in service is temporarily unavailable. Please try again in a moment.");
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    if (!shellState.authEmail || !shellState.authPassword || !shellState.authSubmit) return;

    var email = String(shellState.authEmail.value || "").trim();
    var password = shellState.authPassword.value || "";
    if (!email || !password) {
      setAuthStatus("Enter your email and password first.", "error");
      return;
    }

    var signup = shellState.authMode === "signup";
    var payload = { email: email, password: password };
    if (signup) {
      payload.displayName = String(shellState.authDisplayName.value || "").trim();
      payload.confirmPassword = shellState.authConfirmPassword.value;
      payload.affiliateCode = String(shellState.authAffiliateCode.value || "").trim();
      if (!payload.displayName) return setAuthStatus("Enter a display name.", "error");
      if (password.length < 8 || password.length > 72) return setAuthStatus("Password must be between 8 and 72 characters.", "error");
      if (password !== payload.confirmPassword) return setAuthStatus("Passwords do not match.", "error");
    }
    shellState.authSubmit.disabled = true;
    setAuthStatus(shellState.authMode === "signup" ? "Creating your account..." : "Signing you in...", "");

    try {
      var result = await authApiRequest(shellState.authMode === "signup" ? "/auth/signup" : "/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      finishAuthSuccess(result, shellState.authMode === "signup" ? "Account created. Redirecting..." : "Login successful. Redirecting...");
    } catch (error) {
      setAuthStatus(error.message || "Request failed.", "error");
      shellState.authSubmit.disabled = false;
    }
  }

  function toggleAuthPasswordVisibility() {
    if (!shellState.authPassword || !shellState.authTogglePassword) return;
    var hidden = shellState.authPassword.type === "password";
    shellState.authPassword.type = hidden ? "text" : "password";
    shellState.authTogglePassword.textContent = hidden ? "Hide" : "Show";
  }

  async function handleGoogleCredential(response) {
    if (!response || !response.credential) {
      setAuthStatus("Google sign-in did not return a credential.", "error");
      return;
    }
    if (shellState.authSubmit) {
      shellState.authSubmit.disabled = true;
    }
    setAuthStatus("Signing you in with Google...", "");
    try {
      var result = await authApiRequest("/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: response.credential, displayName: shellState.authMode === "signup" ? String(shellState.authDisplayName.value || "").trim() : "", affiliateCode: shellState.authMode === "signup" ? String(shellState.authAffiliateCode.value || "").trim() : "" })
      });
      finishAuthSuccess(result, "Google sign-in successful. Redirecting...");
    } catch (error) {
      setAuthStatus(error.message || "Google sign-in failed.", "error");
      if (shellState.authSubmit) {
        shellState.authSubmit.disabled = false;
      }
    }
  }

  function renderAuthGoogleButton() {
    if (!shellState.authGoogleWrap || !shellState.authGoogleClientId || !window.google || !window.google.accounts || !window.google.accounts.id) {
      return;
    }
    shellState.authGoogleWrap.innerHTML = "";
    window.google.accounts.id.initialize({
      client_id: shellState.authGoogleClientId,
      callback: handleGoogleCredential
    });
    window.google.accounts.id.renderButton(shellState.authGoogleWrap, {
      theme: "outline",
      size: "large",
      shape: "pill",
      text: shellState.authMode === "signup" ? "signup_with" : "signin_with",
      logo_alignment: "left",
      width: Math.min(380, Math.max(240, Math.floor(window.innerWidth - 90)))
    });
  }

  async function loadAuthGoogleConfig() {
    if (shellState.authGoogleClientId) {
      renderAuthGoogleButton();
      return;
    }
    try {
      var config = await authApiRequest("/auth/google/config", { method: "GET", cache: "no-store" });
      if (!config || !config.enabled || !config.clientId) {
        return;
      }
      shellState.authGoogleClientId = String(config.clientId || "");
      if (shellState.authDivider) {
        shellState.authDivider.classList.remove("hidden");
      }
      if (shellState.authGoogleSection) {
        shellState.authGoogleSection.classList.remove("hidden");
      }
      await loadGoogleScript();
      renderAuthGoogleButton();
    } catch (_error) {}
  }

  function setupAuthModal() {
    shellState.authOverlay = document.getElementById("rblxShellAuthOverlay");
    shellState.authModal = document.getElementById("rblxShellAuthModal");
    shellState.authClose = document.getElementById("rblxShellAuthClose");
    shellState.authLoginTab = document.getElementById("rblxShellAuthLoginTab");
    shellState.authSignupTab = document.getElementById("rblxShellAuthSignupTab");
    shellState.authForm = document.getElementById("rblxShellAuthForm");
    shellState.authTitle = document.getElementById("rblxShellAuthTitle");
    shellState.authCopy = document.getElementById("rblxShellAuthCopy");
    shellState.authSubmit = document.getElementById("rblxShellAuthSubmit");
    shellState.authEmail = document.getElementById("rblxShellAuthEmail");
    shellState.authDisplayName = document.getElementById("rblxShellAuthDisplayName");
    shellState.authConfirmPassword = document.getElementById("rblxShellAuthConfirmPassword");
    shellState.authAffiliateCode = document.getElementById("rblxShellAuthAffiliateCode");
    shellState.authPassword = document.getElementById("rblxShellAuthPassword");
    shellState.authTogglePassword = document.getElementById("rblxShellAuthTogglePassword");
    shellState.authStatus = document.getElementById("rblxShellAuthStatus");
    shellState.authGoogleWrap = document.getElementById("rblxShellAuthGoogleWrap");
    shellState.authGoogleSection = document.getElementById("rblxShellAuthGoogleSection");
    shellState.authGoogleNote = document.getElementById("rblxShellAuthGoogleNote");
    shellState.authDivider = document.getElementById("rblxShellAuthDivider");
    shellState.authSwitchPrompt = document.getElementById("rblxShellAuthSwitchPrompt");
    shellState.authSwitchButton = document.getElementById("rblxShellAuthSwitchButton");
    shellState.authMode = "signup";

    if (shellState.authClose) {
      shellState.authClose.addEventListener("click", closeAuthModal);
    }
    if (shellState.authOverlay) {
      shellState.authOverlay.addEventListener("click", function (event) {
        if (event.target === shellState.authOverlay) {
          closeAuthModal();
        }
      });
    }
    if (shellState.authLoginTab) {
      shellState.authLoginTab.addEventListener("click", function () { setAuthMode("login"); });
    }
    if (shellState.authSignupTab) {
      shellState.authSignupTab.addEventListener("click", function () { setAuthMode("signup"); });
    }
    if (shellState.authSwitchButton) {
      shellState.authSwitchButton.addEventListener("click", function () {
        setAuthMode(shellState.authMode === "signup" ? "login" : "signup");
      });
    }
    if (shellState.authTogglePassword) {
      shellState.authTogglePassword.addEventListener("click", toggleAuthPasswordVisibility);
    }
    if (shellState.authForm) {
      shellState.authForm.addEventListener("submit", handleAuthSubmit);
    }

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && shellState.authOverlay && shellState.authOverlay.classList.contains("is-open")) {
        closeAuthModal();
      }
    });

    document.addEventListener("click", function (event) {
      var trigger = event.target && event.target.closest && event.target.closest('a[href="./login"], a[href="./login.html"], a[href*="./login?"], a[href="/login"], a[href="/login.html"], a[href*="/login?"], a[href="./signup"], a[href="/signup"], a[href="./signup.html"], a[href="/signup.html"]');
      if (!trigger) return;
      event.preventDefault();
      openAuthModal({ mode: "signup", returnTo: getCleanCurrentUrl() });
    });

    window.RBLXToolsAuthModal = {
      open: openAuthModal,
      close: closeAuthModal
    };

    var queryMode = "";
    try {
      queryMode = new URLSearchParams(window.location.search || "").get("auth") || "";
    } catch (_error) {}
    var pendingOpen = "";
    try {
      pendingOpen = sessionStorage.getItem(AUTH_PENDING_OPEN_KEY) || "";
    } catch (_error) {}
    var pendingMode = "";
    try {
      pendingMode = sessionStorage.getItem(AUTH_PENDING_MODE_KEY) || "";
      sessionStorage.removeItem(AUTH_PENDING_OPEN_KEY);
      sessionStorage.removeItem(AUTH_PENDING_MODE_KEY);
    } catch (_error) {}
    if (queryMode === "login" || queryMode === "signup" || pendingOpen === "1") {
      openAuthModal({ mode: pendingMode || queryMode || "login" });
    } else {
      setAuthMode(shellState.authMode);
    }
  }

  function getCurrentSupportReporterId() {
    if (shellState.currentUser && shellState.currentUser.userId) {
      return String(shellState.currentUser.userId);
    }
    var cachedUser = getCachedAuthUser();
    return cachedUser && cachedUser.id ? String(cachedUser.id) : "";
  }

  function getCurrentSupportReplyEmail() {
    if (shellState.currentUser && shellState.currentUser.email) {
      return String(shellState.currentUser.email);
    }
    var cachedUser = getCachedAuthUser();
    return String(cachedUser && cachedUser.email || "");
  }

  function toggleSupportTargetField() {
    if (!shellState.supportCategory || !shellState.supportReportedIdWrap) return;
    var needsTarget = String(shellState.supportCategory.value || "") === "user_report";
    shellState.supportReportedIdWrap.hidden = !needsTarget;
    if (needsTarget && shellState.supportReportedId && !shellState.supportReportedId.value && shellState.lastViewedProfileUserId) {
      shellState.supportReportedId.value = shellState.lastViewedProfileUserId;
    }
  }

  function openSupportModal() {
    if (!(shellState.currentUser && shellState.currentUser.loggedIn)) {
      window.alert("Please log in before sending a support report.");
      return;
    }
    if (!shellState.supportOverlay) return;
    if (shellState.supportReporterId) {
      shellState.supportReporterId.value = getCurrentSupportReporterId();
    }
    if (shellState.supportReporterDiscord) {
      shellState.supportReporterDiscord.value = "";
    }
    if (shellState.supportReporterEmail) {
      shellState.supportReporterEmail.value = getCurrentSupportReplyEmail();
    }
    if (shellState.supportCategory) {
      shellState.supportCategory.value = shellState.supportCategory.value || "website_bug";
    }
    if (shellState.supportDetails) {
      shellState.supportDetails.value = "";
    }
    if (shellState.supportAttachment) {
      shellState.supportAttachment.value = "";
    }
    if (shellState.supportAttachmentName) {
      shellState.supportAttachmentName.textContent = "No file attached.";
    }
    if (shellState.supportReportedId) {
      shellState.supportReportedId.value = shellState.lastViewedProfileUserId || "";
    }
    toggleSupportTargetField();
    setSupportStatus("", "");
    shellState.supportOverlay.classList.add("is-open");
    shellState.supportOverlay.setAttribute("aria-hidden", "false");
    mountModalVerticalAds(shellState.supportOverlay);
  }

  function closeSupportModal() {
    if (!shellState.supportOverlay) return;
    shellState.supportOverlay.classList.remove("is-open");
    shellState.supportOverlay.setAttribute("aria-hidden", "true");
    setSupportStatus("", "");
  }

  function readSupportAttachment(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        resolve(null);
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error("Attachment must be 5 MB or smaller."));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        resolve({
          name: file.name || "attachment",
          type: file.type || "application/octet-stream",
          size: file.size || 0,
          dataUrl: typeof reader.result === "string" ? reader.result : ""
        });
      };
      reader.onerror = function () {
        reject(new Error("Could not read that attachment."));
      };
      reader.readAsDataURL(file);
    });
  }

  async function submitSupportReport() {
    if (!(shellState.currentUser && shellState.currentUser.loggedIn)) {
      window.alert("Please log in before sending a support report.");
      return;
    }
    if (!shellState.supportCategory || !shellState.supportReporterId || !shellState.supportDetails || !shellState.supportSubmit) {
      return;
    }

    var category = String(shellState.supportCategory.value || "").trim();
    var reporterUserId = String(shellState.supportReporterId.value || "").trim();
    var reporterDiscordUsername = shellState.supportReporterDiscord ? String(shellState.supportReporterDiscord.value || "").trim() : "";
    var reporterEmail = shellState.supportReporterEmail ? String(shellState.supportReporterEmail.value || "").trim() : "";
    var details = String(shellState.supportDetails.value || "").trim();
    var reportedUserId = shellState.supportReportedId ? String(shellState.supportReportedId.value || "").trim() : "";

    if (!reporterUserId) {
      setSupportStatus("Your user ID is required.", "error");
      return;
    }
    if (!details) {
      setSupportStatus("Please explain what happened before sending the report.", "error");
      return;
    }
    if (!reporterDiscordUsername && !reporterEmail) {
      setSupportStatus("Add a Discord username or an email so we can contact you back.", "error");
      return;
    }
    if (category === "user_report" && !reportedUserId) {
      setSupportStatus("A reported user ID is required for member reports.", "error");
      return;
    }

    shellState.supportSubmit.disabled = true;
    if (shellState.supportCancel) {
      shellState.supportCancel.disabled = true;
    }
    setSupportStatus("Sending report...", "");

    try {
      var attachmentFile = shellState.supportAttachment && shellState.supportAttachment.files ? shellState.supportAttachment.files[0] : null;
      var attachment = await readSupportAttachment(attachmentFile);
      var response = await fetch(API_BASE + "/support/report", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          category: category,
          reporterUserId: reporterUserId,
          reporterDiscordUsername: reporterDiscordUsername,
          reporterEmail: reporterEmail,
          reportedUserId: reportedUserId,
          details: details,
          pageUrl: window.location.href,
          reporterDisplayName: shellState.currentUser && shellState.currentUser.displayName ? shellState.currentUser.displayName : "",
          attachment: attachment
        })
      });
      var result = await response.json().catch(function () { return null; });
      if (!response.ok) {
        throw new Error(result && result.error ? result.error : "Request failed.");
      }
      setSupportStatus("Report submitted successfully.", "success");
      window.setTimeout(function () {
        closeSupportModal();
      }, 700);
    } catch (error) {
      setSupportStatus(error.message || "Could not send the support report.", "error");
    } finally {
      shellState.supportSubmit.disabled = false;
      if (shellState.supportCancel) {
        shellState.supportCancel.disabled = false;
      }
    }
  }

  function syncChatIdentity() {
    if (!shellState.chatList || !shellState.chatMessages.length) return;
          renderChatMessages(shellState.chatList, shellState.chatMessages);
  }

  function updateChatReplyBanner() {
    var banner = document.getElementById("rblxShellChatReplyBanner");
    var text = document.getElementById("rblxShellChatReplyText");
    if (!banner || !text) return;
    var reply = shellState.chatReplyTo;
    if (!reply) {
      banner.hidden = true;
      text.textContent = "";
      return;
    }
    var name = String(reply.displayName || reply.username || "Member").trim() || "Member";
    var preview = String(reply.text || "").trim().replace(/\s+/g, " ").slice(0, 72);
    text.textContent = "Replying to " + name + (preview ? ": " + preview : "");
    banner.hidden = false;
  }

  async function postChatAction(path, body) {
    var response = await fetch(API_BASE + path, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-RBLX-Device-Id": shellState.deviceId || getDeviceId() },
      body: JSON.stringify(body)
    });
    var payload = await response.json().catch(function () { return null; });
    if (!response.ok) throw new Error((payload && payload.error) || "Live chat action failed.");
    return payload || {};
  }

  function applyChatSyncSnapshot(payload) {
    if (!payload || typeof payload !== "object") return;
    var history = Array.isArray(payload.history) ? payload.history.filter(function (message) {
      return !(message && message.specialType === "toolActivity");
    }) : null;
    if (history) {
      var historyChanged = history.length !== shellState.chatMessages.length || history.some(function (message, index) {
        var current = shellState.chatMessages[index];
        return !current || !message || String(current.id || "") !== String(message.id || "") ||
          String(current.updatedAt || current.createdAt || "") !== String(message.updatedAt || message.createdAt || "");
      });
      shellState.chatMessages = history;
      cacheChatMessages(history);
      // Always paint the first server response. Later background syncs only repaint changes.
      if ((!shellState.chatHistoryHydrated || historyChanged) && shellState.chatList) {
        renderChatMessages(shellState.chatList, history, { forceBottom: !shellState.chatHistoryHydrated });
      }
      shellState.chatHistoryHydrated = true;
    }
    if (typeof payload.onlineCount === "number") {
      // OpenLiteSpeed can briefly report an empty room during a socket reconnect.
      // Preserve the last confirmed count instead of visibly dropping to zero.
      var reportedCount = Math.max(0, payload.onlineCount);
      if (reportedCount > 0 || shellState.onlineCount === 0) shellState.onlineCount = reportedCount;
      var onlineEl = document.getElementById("rblxShellOnlineCount");
      if (onlineEl) onlineEl.textContent = String(Math.max(0, shellState.onlineCount));
    }
  }

  async function syncChatFromServer() {
    if (shellState.chatSyncInFlight) return;
    shellState.chatSyncInFlight = true;
    try {
      var response = await fetch(API_BASE + "/chat/sync?room=rblxtools-main", {
        method: "GET",
        credentials: "include",
        cache: "no-store"
      });
      if (!response.ok) return;
      applyChatSyncSnapshot(await response.json().catch(function () { return null; }));
    } catch (_error) {
      // Socket.IO remains the primary live transport; polling is its OpenLiteSpeed-safe fallback.
    } finally {
      shellState.chatSyncInFlight = false;
    }
  }

  function initChatSyncPolling() {
    if (shellState.chatSyncTimer) return;
    if (!shellState.socketReady) syncChatFromServer();
    shellState.chatSyncTimer = window.setInterval(function () {
      // Use HTTP sync only while the live socket is unavailable.
      ensureChatSocketConnection();
      if (!shellState.socketReady) syncChatFromServer();
    }, 15000);
    window.addEventListener("focus", function () {
      ensureChatSocketConnection();
      if (!shellState.socketReady) syncChatFromServer();
    });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        ensureChatSocketConnection();
        if (!shellState.socketReady) syncChatFromServer();
      }
    });
  }

  function ensureChatSocketConnection() {
    if (shellState.socketReady || shellState.chatSocketBooting) return;
    if (shellState.socket && typeof shellState.socket.connect === "function") {
      try {
        shellState.socket.connect();
        return;
      } catch (_error) {}
    }
    connectChatSocket();
  }

  function initChat() {
    var list = document.getElementById("rblxShellChatScroll");
    var form = document.getElementById("rblxShellChatForm");
    var input = document.getElementById("rblxShellChatInput");
    var sendButton = document.getElementById("rblxShellChatSendButton");
    var adminButton = document.getElementById("rblxShellAdminButton");
    var reportButton = document.getElementById("rblxShellReportButton");
    var chatAlert = document.getElementById("rblxShellChatAlert");
    var chatAlertText = document.getElementById("rblxShellChatAlertText");
    var chatSpecials = document.getElementById("rblxShellChatSpecials");
    var chatBottom = document.getElementById("rblxShellChatBottom");
    var chatRainOverlay = document.getElementById("rblxShellChatRainOverlay");
    var replyBanner = document.getElementById("rblxShellChatReplyBanner");
    if (!list || !form || !input || !sendButton) return;

    shellState.chatList = list;
    shellState.chatInput = input;
    shellState.chatSendButton = sendButton;
    shellState.chatAdminButton = adminButton;
    shellState.chatReportButton = reportButton;
    shellState.chatAlert = chatAlert;
    shellState.chatAlertText = chatAlertText;
    shellState.chatSpecials = chatSpecials;
    shellState.chatBottom = chatBottom;
    shellState.chatRainOverlay = chatRainOverlay;
    if (shellState.chatAdminButton) {
      shellState.chatAdminButton.style.setProperty("border", "1px solid rgba(110,179,255,.38)", "important");
      shellState.chatAdminButton.style.setProperty("background", "linear-gradient(180deg,rgba(110,179,255,.30),rgba(45,84,163,.96))", "important");
      shellState.chatAdminButton.style.setProperty("color", "#eef4ff", "important");
      shellState.chatAdminButton.querySelectorAll("svg").forEach(function (icon) { icon.style.setProperty("fill", "currentColor", "important"); icon.style.setProperty("stroke", "none", "important"); });
      shellState.chatAdminButton.hidden = true;
      shellState.chatAdminButton.style.display = "none";
    }
    if (shellState.chatReportButton) {
      shellState.chatReportButton.addEventListener("click", openSupportModal);
    }
    updateChatReplyBanner();
    if (replyBanner) {
      replyBanner.addEventListener("click", function (event) {
        var clearButton = event.target && event.target.closest ? event.target.closest("[data-chat-action=\"clear-reply\"]") : null;
        if (!clearButton) return;
        shellState.chatReplyTo = null;
        input.placeholder = "Enter a message...";
        updateChatReplyBanner();
      });
    }
    var cachedMessages = getCachedChatMessages();
    renderChatMessages(list, cachedMessages.length ? cachedMessages : starterMessages, { forceBottom: true });
    refreshChatLeaderboardRanks();
    window.setInterval(refreshChatLeaderboardRanks, 120000);
    initChatSyncPolling();

    if (shellState.chatSpecials) {
      shellState.chatSpecials.addEventListener("click", function (event) {
        var button = event.target && event.target.closest ? event.target.closest("[data-special-action]") : null;
        if (!button || !shellState.socket || !shellState.socketReady) return;
        var action = button.getAttribute("data-special-action") || "";
        if (action === "claim-drop") {
          shellState.socket.emit("claim-plus-drop");
        } else if (action === "join-rain") {
          shellState.socket.emit("join-chat-rain");
        }
      });
    }

    list.addEventListener("click", function (event) {
      var specialButton = event.target && event.target.closest ? event.target.closest("[data-special-action]") : null;
      if (specialButton && shellState.socket && shellState.socketReady) {
        var specialAction = specialButton.getAttribute("data-special-action") || "";
        if (specialAction === "claim-drop") {
          event.preventDefault();
          shellState.socket.emit("claim-plus-drop");
          return;
        }
      }

      var target = event.target;
      var replyLink = target.closest?.("[data-chat-reply-jump]");
      if (replyLink) {
        var original = Array.from(shellState.chatList.querySelectorAll("[data-chat-message-id]")).find(function (row) {
          return row.dataset.chatMessageId === replyLink.dataset.chatReplyJump;
        });
        if (original) {
          shellState.chatList.scrollTop += original.getBoundingClientRect().top - shellState.chatList.getBoundingClientRect().top;
          original.focus({ preventScroll: true });
        }
        return;
      }
      var actionButton = target && target.closest ? target.closest("[data-chat-action]") : null;
      if (actionButton && actionButton.getAttribute("data-chat-action") === "heart") {
        if (!shellState.currentUser || !shellState.currentUser.loggedIn) return void openAuthModal({ mode: "login", message: "Log in or sign up to react in live chat." });
        if (!actionButton.classList.contains("is-active")) createShellHeartBurst(actionButton);
        var messageId = shellState.chatMessages[Number(actionButton.getAttribute("data-chat-index"))]?.id;
        if (messageId) postChatAction("/chat/react", { room: "rblxtools-main", messageId: messageId }).then(function (payload) {
          if (Array.isArray(payload.history)) {
            shellState.chatMessages = payload.history;
            cacheChatMessages(payload.history);
            renderChatMessages(shellState.chatList, payload.history);
          }
        }).catch(function (error) { window.RBLXToolsToast.show(error.message || "Could not update that reaction.", "error"); });
        return;
      }
      if (actionButton && actionButton.getAttribute("data-chat-action") === "reply") {
        var replyMessage = shellState.chatMessages[Number(actionButton.getAttribute("data-chat-index"))];
        if (replyMessage) { shellState.chatReplyTo = { id: replyMessage.id, displayName: replyMessage.displayName || replyMessage.name, username: replyMessage.username || replyMessage.displayName || replyMessage.name, text: replyMessage.text }; input.placeholder = "Enter a message..."; updateChatReplyBanner(); input.focus(); }
        return;
      }
      var button = target && target.closest ? target.closest("[data-chat-action='profile']") : null;
      if (!button) return;

      var index = Number(button.getAttribute("data-chat-index"));
      if (!isFinite(index) || index < 0 || index >= shellState.chatMessages.length) return;
      var message = shellState.chatMessages[index];
      var profile = shellState.profileCache[index] || getMessageProfile(message);
      if (profile && profile.userId && !profile.isGuest) window.RBLXToolsMembers.open(profile.userId);
    });

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      if (!shellState.currentUser || !shellState.currentUser.loggedIn) {
        if (window.RBLXToolsAuth && typeof window.RBLXToolsAuth.open === "function") {
          window.RBLXToolsAuth.open({ mode: "login", message: "Log in or sign up to use live chat." });
        } else {
          window.dispatchEvent(new CustomEvent("rblxtools-open-auth", { detail: { mode: "login", message: "Log in or sign up to use live chat." } }));
        }
        return;
      }
      var value = input.value.trim();
      if (!value) return;
      try {
        var result = await postChatAction("/chat/message", {
        room: "rblxtools-main",
        text: value,
        displayName: getSocketChatIdentity().displayName,
        username: getSocketChatIdentity().username,
        avatarUrl: getSocketChatIdentity().avatarUrl,
        bio: getSocketChatIdentity().bio,
        plan: getSocketChatIdentity().plan,
        isPlus: getSocketChatIdentity().isPlus,
        isGuest: getSocketChatIdentity().isGuest,
        replyTo: shellState.chatReplyTo
        });
        if (result.message && !shellState.chatMessages.some(function (entry) { return entry && entry.id === result.message.id; })) {
          var nextMessages = shellState.chatMessages.concat(result.message).slice(-80);
          shellState.chatMessages = nextMessages;
          cacheChatMessages(nextMessages);
          renderChatMessages(shellState.chatList, nextMessages, { forceBottom: true });
        }
      } catch (error) {
        window.RBLXToolsToast.show(error.message || "Could not send your message.", "error");
        return;
      }
      shellState.chatReplyTo = null;
      input.placeholder = "Enter a message...";
      updateChatReplyBanner();
      input.value = "";
    });
  }

  function initRulesLink() {
    var link = document.getElementById("rblxShellRulesLink");
    if (!link) return;
    link.addEventListener("click", function (event) {
      event.preventDefault();
      window.alert(
        "RBLXTools Chat Rules\n\n" +
        "1. Keep it respectful.\n" +
        "2. No harassment or hate speech.\n" +
        "3. No spam, scams, or malicious links.\n" +
        "4. Keep the chat related to Roblox tools or creator help.\n" +
        "5. Repeated rule breaking may lead to chat removal later."
      );
    });
  }

  function connectChatSocket() {
    if (shellState.chatSocketBooting) return;
    shellState.chatSocketBooting = true;
    loadSocketScript().then(function () {
      if (!window.io) return;

      if (shellState.socket) {
        try { shellState.socket.disconnect(); } catch (_error) {}
      }

      shellState.socket = window.io(API_BASE, {
        transports: ["websocket", "polling"],
        withCredentials: true
      });

        window.__rblxShellSocket = shellState.socket;

      shellState.socket.on("connect", function () {
          console.log("[RBLX chat] connect fired");
        shellState.socketReady = true;
        shellState.socket.emit("join-room", getSocketJoinPayload());
      });

      shellState.socket.on("disconnect", function () {
        shellState.socketReady = false;
        syncChatFromServer();
      });

      shellState.socket.on("account-transactions-updated", function () {
        try { window.dispatchEvent(new CustomEvent("rblxtools-account-transactions-updated")); } catch (_error) {}
        // Revalidate quietly: cached balances remain on screen until the
        // replacement values arrive.
        refreshMembershipStateFromServer();
      });

      shellState.socket.on("global-bounty-updated", function (payload) {
        try { window.dispatchEvent(new CustomEvent("rblxtools-global-bounty", { detail: payload || {} })); } catch (_error) {}
      });

      // A code submission, approval, expiry action, or deletion is relevant to
      // the open code post as well as the staff queue. Re-broadcast it as a
      // browser event so individual pages can update without another socket.
      shellState.socket.on("codes-updated", function (payload) {
        try { window.dispatchEvent(new CustomEvent("rblxtools-codes-updated", { detail: payload || {} })); } catch (_error) {}
      });

      shellState.socket.on("connect_error", function (error) {
        shellState.socketReady = false;
        // The HTTP sync/post routes remain usable while Socket.IO retries.
        setChatComposeState(false);
        syncChatFromServer();
      });

      shellState.socket.on("public-author-updated", invalidateLiveAuthor);
      shellState.socket.on("public-privacy-updated", function () { liveAuthorProfiles.clear(); profilePreviewStatsCache = Object.create(null); profilePreviewMemberCache = Object.create(null); hideProfilePreview(); scheduleLiveAuthors(); });
      shellState.socket.on("chat-history", function (history) {
          console.log("[RBLX chat] history", Array.isArray(history) ? history.length : history);
        var messages = Array.isArray(history) ? history.filter(function (message) {
          return !(message && message.specialType === "toolActivity");
        }) : [];
        shellState.chatMessages = messages;
        cacheChatMessages(messages);
        renderChatMessages(shellState.chatList, messages, { forceBottom: true });
        if (shellState.chatList && messages.length && !String(shellState.chatList.innerHTML || '').trim()) {
          renderChatMessagesFallback(shellState.chatList, messages);
        }
      });

      shellState.socket.on("chat-message", function (message) {
          console.log("[RBLX chat] message", message);
        if (message && message.specialType === "toolActivity") {
          return;
        }
        var nextMessages = shellState.chatMessages.slice();
        if (message && message.id && nextMessages.some(function (entry) { return entry && entry.id === message.id; })) return;
        nextMessages.push(message);
        nextMessages = nextMessages.slice(-80);
        shellState.chatMessages = nextMessages;
        cacheChatMessages(nextMessages);
        renderChatMessages(shellState.chatList, nextMessages, { forceBottom: true });
        if (shellState.chatList && nextMessages.length && !String(shellState.chatList.innerHTML || '').trim()) {
          renderChatMessagesFallback(shellState.chatList, nextMessages);
        }
      });

      shellState.socket.on("room-users", function (users) {
          console.log("[RBLX chat] users", Array.isArray(users) ? users.length : users);
        var reportedCount = Array.isArray(users) ? users.length : 0;
        if (reportedCount > 0 || shellState.onlineCount === 0) shellState.onlineCount = reportedCount;
        var onlineEl = document.getElementById("rblxShellOnlineCount");
        if (onlineEl) onlineEl.textContent = String(Math.max(0, shellState.onlineCount));
      });

      shellState.socket.on("room-specials", function (specials) {
        shellState.roomSpecials = specials || null;
        shellState.serverTimeOffset = specials && specials.serverNow
          ? (new Date(specials.serverNow).getTime() - Date.now())
          : 0;
        renderRoomSpecials();
      });

      shellState.socket.on("moderation-state", function (moderation) {
        applyModerationState(moderation);
      });

      shellState.socket.on("membership-state", function (payload) {
        applyMembershipPayload(payload);
      });

      shellState.socket.on("member-reward-ready", function () {
        refreshMemberRewards();
      });

      shellState.socket.on("community-notifications-updated", function () {
        refreshCommunityNotifications();
      });

      shellState.socket.on("special-action-result", function (result) {
        if (!result) return;
        if (result.ok === true && (result.type === "claim-drop" || result.type === "chat-rain") && result.awarded && shellState.currentUser) {
          applyMembershipPayload({
            user: Object.assign({}, getCachedAuthUser() || {}, {
              id: shellState.currentUser.userId || "",
              username: shellState.currentUser.username || "",
              plan: "plus",
              premiumActive: true
            })
          });
          if (shellState.chatList) {
            renderChatMessages(shellState.chatList, shellState.chatMessages);
          }
          return;
        }
        if (result.ok !== false) return;
        if (result.type === "authentication") {
          if (window.RBLXToolsAuth && typeof window.RBLXToolsAuth.open === "function") {
            window.RBLXToolsAuth.open({ mode: "login", message: result.error || "Log in or sign up to use live chat." });
          }
          return;
        }
        if (result.type === "site-blacklist" || result.type === "chat-ban" || result.type === "chat-timeout") {
          setChatComposeState(true, result.error || "Chat unavailable", result.error || "Chat unavailable");
          if (result.type === "chat-timeout" && result.expiresAt) {
            applyModerationState({
              websiteBlacklisted: false,
              chatBanned: false,
              chatTimeoutUntil: result.expiresAt
            });
          } else if (result.type === "chat-ban") {
            applyModerationState({
              websiteBlacklisted: false,
              chatBanned: true,
              chatBanReason: result.error || "You are chat banned."
            });
          } else if (result.type === "site-blacklist") {
            applyModerationState({
              websiteBlacklisted: true,
              websiteBlacklistReason: result.error || "This browser is blocked from using the website."
            });
          }
        }
      });
    }).catch(function () {
      renderChatMessages(shellState.chatList, starterMessages, { forceBottom: true });
      setChatComposeState(true, "Live chat unavailable", "Live chat unavailable");
    }).finally(function () {
      shellState.chatSocketBooting = false;
    });
  }

  function openAdminWindow() {
    if (!shellState.adminWindow) return;
    shellState.adminWindow.hidden = false;
    shellState.adminWindow.classList.add("is-open");
    window.requestAnimationFrame(function () {
      window.dispatchEvent(new Event("resize"));
    });
  }

  function closeAdminWindow() {
    if (!shellState.adminWindow) return;
    shellState.adminWindow.classList.remove("is-open");
    shellState.adminWindow.hidden = true;
  }

  function initAdminWindow() {
    shellState.adminWindow = document.getElementById("rblxShellAdminWindow");
    shellState.adminWindowFrame = document.getElementById("rblxShellAdminWindowFrame");
    shellState.adminWindowClose = document.getElementById("rblxShellAdminWindowClose");
    shellState.siteLockOverlay = document.getElementById("rblxShellSiteLock");
    shellState.siteLockReason = document.getElementById("rblxShellSiteLockReason");

    if (shellState.adminWindowClose) {
      shellState.adminWindowClose.addEventListener("click", closeAdminWindow);
    }

    var shellEl = shellState.adminWindow && shellState.adminWindow.querySelector(".rblx-shell-admin-window-shell");
    var headEl = document.getElementById("rblxShellAdminWindowHead");
    if (!shellEl || !headEl) return;

    var activeInteraction = null;
    var activePointerId = null;
    var captureNode = null;

    function getMinWidth() {
      return Math.min(520, Math.max(360, window.innerWidth - 16));
    }

    function getMinHeight() {
      return Math.min(420, Math.max(300, window.innerHeight - 24));
    }

    function getViewportBounds() {
      return {
        left: 8,
        top: 8,
        right: Math.max(8, window.innerWidth - 8),
        bottom: Math.max(8, window.innerHeight - 8)
      };
    }

    function getShellRect() {
      var rect = shellEl.getBoundingClientRect();
      return {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      };
    }

    function clampRect(rect) {
      var bounds = getViewportBounds();
      var minWidth = getMinWidth();
      var minHeight = getMinHeight();
      var maxWidth = Math.max(minWidth, bounds.right - bounds.left);
      var maxHeight = Math.max(minHeight, bounds.bottom - bounds.top);
      var next = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      };

      next.width = Math.max(minWidth, Math.min(next.width, maxWidth));
      next.height = Math.max(minHeight, Math.min(next.height, maxHeight));
      next.left = Math.max(bounds.left, Math.min(next.left, bounds.right - next.width));
      next.top = Math.max(bounds.top, Math.min(next.top, bounds.bottom - next.height));

      return next;
    }

    function applyRect(rect) {
      var next = clampRect(rect);
      shellEl.style.left = Math.round(next.left) + "px";
      shellEl.style.top = Math.round(next.top) + "px";
      shellEl.style.width = Math.round(next.width) + "px";
      shellEl.style.height = Math.round(next.height) + "px";
    }

    function stopInteraction() {
      if (captureNode && activePointerId != null && captureNode.releasePointerCapture) {
        try { captureNode.releasePointerCapture(activePointerId); } catch (_error) {}
      }
      captureNode = null;
      activePointerId = null;
      activeInteraction = null;
      shellEl.classList.remove("is-dragging", "is-resizing");
      document.body.classList.remove("rblx-shell-admin-active");
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("blur", stopInteraction);
    }

    function onPointerMove(event) {
      if (!activeInteraction || activePointerId !== event.pointerId) return;
      var dx = event.clientX - activeInteraction.startX;
      var dy = event.clientY - activeInteraction.startY;
      var rect = {
        left: activeInteraction.startRect.left,
        top: activeInteraction.startRect.top,
        width: activeInteraction.startRect.width,
        height: activeInteraction.startRect.height
      };
      var mode = activeInteraction.mode;

      if (mode === "drag") {
        rect.left += dx;
        rect.top += dy;
        applyRect(rect);
        return;
      }

      if (mode.indexOf("e") !== -1) {
        rect.width = activeInteraction.startRect.width + dx;
      }
      if (mode.indexOf("s") !== -1) {
        rect.height = activeInteraction.startRect.height + dy;
      }
      if (mode.indexOf("w") !== -1) {
        rect.width = activeInteraction.startRect.width - dx;
        rect.left = activeInteraction.startRect.left + dx;
      }
      if (mode.indexOf("n") !== -1) {
        rect.height = activeInteraction.startRect.height - dy;
        rect.top = activeInteraction.startRect.top + dy;
      }

      rect = clampRect(rect);

      if (mode.indexOf("w") !== -1) {
        rect.left = activeInteraction.startRect.right - rect.width;
      }
      if (mode.indexOf("n") !== -1) {
        rect.top = activeInteraction.startRect.bottom - rect.height;
      }

      applyRect(rect);
    }

    function onPointerUp(event) {
      if (activePointerId !== event.pointerId) return;
      stopInteraction();
    }

    function startInteraction(mode, event, node) {
      if (event.button !== 0) return;
      stopInteraction();
      var startRect = getShellRect();
      activeInteraction = {
        mode: mode,
        startX: event.clientX,
        startY: event.clientY,
        startRect: {
          left: startRect.left,
          top: startRect.top,
          width: startRect.width,
          height: startRect.height,
          right: startRect.left + startRect.width,
          bottom: startRect.top + startRect.height
        }
      };
      activePointerId = event.pointerId;
      captureNode = node || event.currentTarget || null;
      if (captureNode && captureNode.setPointerCapture) {
        try { captureNode.setPointerCapture(activePointerId); } catch (_error) {}
      }
      shellEl.classList.toggle("is-dragging", mode === "drag");
      shellEl.classList.toggle("is-resizing", mode !== "drag");
      document.body.classList.add("rblx-shell-admin-active");
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);
      window.addEventListener("blur", stopInteraction);
      event.preventDefault();
      event.stopPropagation();
    }

    headEl.addEventListener("pointerdown", function (event) {
      if (event.target && event.target.closest && event.target.closest("button")) return;
      startInteraction("drag", event, headEl);
    });

    Array.prototype.slice.call(shellEl.querySelectorAll("[data-resize]")).forEach(function (handle) {
      handle.addEventListener("pointerdown", function (event) {
        startInteraction(handle.getAttribute("data-resize") || "", event, handle);
      });
    });

    window.addEventListener("resize", function () {
      applyRect(getShellRect());
    });

    if (shellState.adminWindow) {
      shellState.adminWindow.addEventListener("transitionend", function () {
        applyRect(getShellRect());
      });
    }
  }

  function initProfileOverlay() {
    shellState.profileOverlay = document.getElementById("rblxShellProfileOverlay");
    shellState.profileModal = document.getElementById("rblxShellProfileModal");
    shellState.profileAvatar = document.getElementById("rblxShellProfileAvatar");
    shellState.profileAvatarImage = document.getElementById("rblxShellProfileAvatarImage");
    shellState.profileAvatarFallback = document.getElementById("rblxShellProfileAvatarFallback");
    shellState.profilePlusMark = document.getElementById("rblxShellProfilePlusMark");
    shellState.profileName = document.getElementById("rblxShellProfileName");
    shellState.profilePlan = document.getElementById("rblxShellProfilePlan");
    shellState.profileUserId = document.getElementById("rblxShellProfileUserId");
    shellState.profileDisplayName = document.getElementById("rblxShellProfileDisplayName");
    shellState.profilePlanValue = document.getElementById("rblxShellProfilePlanValue");
    shellState.profileBio = document.getElementById("rblxShellProfileBio");
    shellState.profileClose = document.getElementById("rblxShellProfileClose");

    if (shellState.profileModal && !shellState.profileModal.querySelector(".rblx-shell-profile-pluses")) {
      var plusLayer = document.createElement("div");
      plusLayer.className = "rblx-shell-profile-pluses";
      plusLayer.setAttribute("aria-hidden", "true");
      plusLayer.innerHTML = buildProfilePlusFloats();
      shellState.profileModal.insertBefore(plusLayer, shellState.profileModal.firstChild);
    }

    if (!shellState.profilePlusMark && shellState.profileName && shellState.profileName.parentNode) {
      shellState.profilePlusMark = document.createElement("span");
      shellState.profilePlusMark.className = "rblx-shell-profile-plus-mark";
      shellState.profilePlusMark.id = "rblxShellProfilePlusMark";
      shellState.profilePlusMark.textContent = "+";
      shellState.profileName.parentNode.insertBefore(shellState.profilePlusMark, shellState.profileName);
    }

    if (shellState.profileClose) {
      shellState.profileClose.addEventListener("click", closeProfileModal);
    }

    if (shellState.profileOverlay) {
      shellState.profileOverlay.addEventListener("click", function (event) {
        if (event.target === shellState.profileOverlay) {
          closeProfileModal();
        }
      });
    }

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        closeProfileModal();
      }
    });
  }

  function initSupportModal() {
    shellState.supportOverlay = document.getElementById("rblxShellSupportOverlay");
    shellState.supportModal = document.getElementById("rblxShellSupportModal");
    shellState.supportCategory = document.getElementById("rblxShellSupportCategory");
    shellState.supportReporterId = document.getElementById("rblxShellSupportReporterId");
    shellState.supportReporterDiscord = document.getElementById("rblxShellSupportReporterDiscord");
    shellState.supportReporterEmail = document.getElementById("rblxShellSupportReporterEmail");
    shellState.supportReportedIdWrap = document.getElementById("rblxShellSupportReportedWrap");
    shellState.supportReportedId = document.getElementById("rblxShellSupportReportedId");
    shellState.supportDetails = document.getElementById("rblxShellSupportDetails");
    shellState.supportAttachment = document.getElementById("rblxShellSupportAttachment");
    shellState.supportAttachmentName = document.getElementById("rblxShellSupportAttachmentName");
    shellState.supportStatus = document.getElementById("rblxShellSupportStatus");
    shellState.supportSubmit = document.getElementById("rblxShellSupportSubmit");
    shellState.supportCancel = document.getElementById("rblxShellSupportCancel");
    var contactSupportButton = document.getElementById("rblxShellContactSupport");

    if (shellState.supportCategory) {
      shellState.supportCategory.addEventListener("change", toggleSupportTargetField);
    }
    if (shellState.supportAttachment && shellState.supportAttachmentName) {
      shellState.supportAttachment.addEventListener("change", function () {
        var file = shellState.supportAttachment.files && shellState.supportAttachment.files[0];
        shellState.supportAttachmentName.textContent = file ? (file.name + " (" + Math.max(1, Math.round(file.size / 1024)) + " KB)") : "No file attached.";
      });
    }
    if (shellState.supportSubmit) {
      shellState.supportSubmit.addEventListener("click", submitSupportReport);
    }
    if (shellState.supportCancel) {
      shellState.supportCancel.addEventListener("click", closeSupportModal);
    }
    if (contactSupportButton) {
      contactSupportButton.addEventListener("click", openSupportModal);
    }
    if (shellState.supportOverlay) {
      shellState.supportOverlay.addEventListener("click", function (event) {
        if (event.target === shellState.supportOverlay) {
          closeSupportModal();
        }
      });
    }
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && shellState.supportOverlay && shellState.supportOverlay.classList.contains("is-open")) {
        closeSupportModal();
      }
    });
  }

  function clearCheckoutSuccessTimer() {
    if (shellState.checkoutSuccessTimer) {
      clearInterval(shellState.checkoutSuccessTimer);
      shellState.checkoutSuccessTimer = null;
    }
  }

  function closeCheckoutSuccessModal() {
    clearCheckoutSuccessTimer();
    if (!shellState.checkoutSuccessOverlay || !shellState.checkoutSuccessModal) return;
    shellState.checkoutSuccessOverlay.classList.remove("is-open");
    shellState.checkoutSuccessOverlay.setAttribute("aria-hidden", "true");
    shellState.checkoutSuccessModal.classList.remove("is-open");
  }

  function openCheckoutSuccessModal(detail) {
    if (!shellState.checkoutSuccessOverlay || !shellState.checkoutSuccessModal) return;
    var itemName = detail && detail.itemName ? String(detail.itemName) : "RBTools Plus";
    var amountText = detail && detail.amountTotalFormatted ? String(detail.amountTotalFormatted) : "$0.00";
    var plusReady = Boolean(detail && detail.premiumActive);
    if (shellState.checkoutSuccessItem) {
      shellState.checkoutSuccessItem.textContent = itemName;
    }
    if (shellState.checkoutSuccessAmount) {
      shellState.checkoutSuccessAmount.textContent = amountText;
    }
    if (shellState.checkoutSuccessCopy) {
      shellState.checkoutSuccessCopy.textContent = detail && detail.successCopy ? String(detail.successCopy) : (plusReady
        ? "Your purchase went through and Plus is already active on this account."
        : "Your purchase went through and we are finishing your Plus sync now.");
    }
    var confetti = shellState.checkoutSuccessModal.querySelector(".rblx-shell-checkout-confetti");
    if (confetti) confetti.innerHTML = buildCheckoutConfetti();
    if (shellState.checkoutSuccessClose) {
      shellState.checkoutSuccessClose.disabled = true;
      shellState.checkoutSuccessClose.textContent = "Back To Account (10)";
    }
    shellState.checkoutSuccessCountdown = 10;
    shellState.checkoutSuccessOverlay.classList.add("is-open");
    shellState.checkoutSuccessOverlay.setAttribute("aria-hidden", "false");
    shellState.checkoutSuccessModal.classList.add("is-open");
    mountModalVerticalAds(shellState.checkoutSuccessOverlay);
    clearCheckoutSuccessTimer();
    shellState.checkoutSuccessTimer = setInterval(function () {
      shellState.checkoutSuccessCountdown -= 1;
      if (!shellState.checkoutSuccessClose) return;
      if (shellState.checkoutSuccessCountdown <= 0) {
        clearCheckoutSuccessTimer();
        shellState.checkoutSuccessClose.disabled = false;
        shellState.checkoutSuccessClose.textContent = "Back To Account";
        return;
      }
      shellState.checkoutSuccessClose.textContent = "Back To Account (" + shellState.checkoutSuccessCountdown + ")";
    }, 1000);
  }

  function initCheckoutSuccessModal() {
    shellState.checkoutSuccessOverlay = document.getElementById("rblxShellCheckoutOverlay");
    shellState.checkoutSuccessModal = document.getElementById("rblxShellCheckoutModal");
    shellState.checkoutSuccessClose = document.getElementById("rblxShellCheckoutClose");
    shellState.checkoutSuccessItem = document.getElementById("rblxShellCheckoutItem");
    shellState.checkoutSuccessAmount = document.getElementById("rblxShellCheckoutAmount");
    shellState.checkoutSuccessCopy = document.getElementById("rblxShellCheckoutCopy");

    if (shellState.checkoutSuccessClose) {
      shellState.checkoutSuccessClose.addEventListener("click", closeCheckoutSuccessModal);
    }

    window.addEventListener("rblxtools-checkout-success", function (event) {
      var detail = event && event.detail ? event.detail : {};
      openCheckoutSuccessModal(detail);
    });
  }

  function applyCollapsedState(body) {
    if (isMobileShellViewport()) {
      body.classList.remove("rblx-shell-left-collapsed");
      body.classList.remove("rblx-shell-right-collapsed");
      return;
    }
    var leftCollapsed = Boolean(readStorage(LEFT_STATE_KEY, false));
    var rightCollapsed = Boolean(readStorage(RIGHT_STATE_KEY, false));
    body.classList.toggle("rblx-shell-left-collapsed", leftCollapsed);
    body.classList.toggle("rblx-shell-right-collapsed", rightCollapsed);
  }

  function initToggles() {
    var leftToggle = document.getElementById("rblxShellLeftToggle");
    var rightToggle = document.getElementById("rblxShellRightToggle");
    if (leftToggle) {
      leftToggle.addEventListener("click", function () {
        if (isMobileShellViewport()) {
          openMobilePanel("nav");
          return;
        }
        var next = !document.body.classList.contains("rblx-shell-left-collapsed");
        document.body.classList.toggle("rblx-shell-left-collapsed", next);
        writeStorage(LEFT_STATE_KEY, next);
      });
    }
    if (rightToggle) {
      rightToggle.addEventListener("click", function () {
        if (isMobileShellViewport()) {
          openMobilePanel("chat");
          return;
        }
        var next = !document.body.classList.contains("rblx-shell-right-collapsed");
        document.body.classList.toggle("rblx-shell-right-collapsed", next);
        writeStorage(RIGHT_STATE_KEY, next);
      });
    }

    var mobileSideMenuButton = document.getElementById("rblxMobileSideMenuButton");
    var mobileOverlay = document.getElementById("rblxMobileOverlay");
    if (mobileSideMenuButton) {
      mobileSideMenuButton.addEventListener("click", function () {
        if (document.body.classList.contains("rblx-mobile-nav-open")) {
          closeMobilePanels();
          mobileSideMenuButton.setAttribute("aria-expanded", "false");
          return;
        }
        openMobilePanel("nav");
        mobileSideMenuButton.setAttribute("aria-expanded", "true");
      });
    }
    if (mobileOverlay) {
      mobileOverlay.addEventListener("click", closeMobilePanels);
    }
    document.addEventListener("click", function (event) {
      var target = event.target;
      if (!target || !isMobileShellViewport()) return;
      var actionLink = target.closest(".rblx-shell-left a, .rblx-shell-right a");
      if (actionLink) {
        closeMobilePanels();
      }
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        closeMobilePanels();
      }
    });
    window.addEventListener("resize", function () {
      syncMobileShellState();
      syncMeasuredShellHeaderHeight();
      applyCollapsedState(document.body);
    });
  }

  function formatCommunityNotificationCategory(category) {
    var labels = { announcement: "Announcement", changelog: "Changelog", "known-issue": "Known issue", like: "Like", tip: "Token tip", comment: "Comment", reply: "Reply", rating: "Rating", follow: "New follower", bounty: "Bounty", "daily-streak": "Daily streak" };
    return labels[String(category || "").toLowerCase()] || "Community update";
  }

  function getLocalCommunityNotificationReads() {
    var userId = String(shellState.currentUser && shellState.currentUser.userId || "");
    if (!userId) return [];
    try {
      var saved = JSON.parse(localStorage.getItem(COMMUNITY_NOTIFICATION_READ_KEY + ":" + userId) || "[]");
      return Array.isArray(saved) ? saved.map(String) : [];
    } catch (_error) { return []; }
  }

  function getCommunityNotificationCache() {
    var userId = String(shellState.currentUser && shellState.currentUser.userId || "");
    if (!userId) return null;
    try {
      var cached = JSON.parse(localStorage.getItem(COMMUNITY_NOTIFICATION_CACHE_KEY + ":" + userId) || "null");
      if (!cached || Date.now() - Number(cached.savedAt || 0) > 15 * 60 * 1000 || !Array.isArray(cached.items)) return null;
      return cached;
    } catch (_error) { return null; }
  }

  function saveCommunityNotificationCache() {
    var userId = String(shellState.currentUser && shellState.currentUser.userId || "");
    if (!userId) return;
    try {
      localStorage.setItem(COMMUNITY_NOTIFICATION_CACHE_KEY + ":" + userId, JSON.stringify({
        savedAt: Date.now(),
        items: Array.isArray(shellState.communityNotifications) ? shellState.communityNotifications : [],
        unreadCount: Math.max(0, Number(shellState.communityUnreadCount) || 0)
      }));
    } catch (_error) {}
  }

  function hydrateCommunityNotificationCache() {
    var cached = getCommunityNotificationCache();
    if (!cached) return;
    shellState.communityNotifications = cached.items;
    shellState.communityUnreadCount = Math.max(0, Number(cached.unreadCount) || 0);
  }

  function saveLocalCommunityNotificationReads(ids) {
    var userId = String(shellState.currentUser && shellState.currentUser.userId || "");
    if (!userId) return;
    try { localStorage.setItem(COMMUNITY_NOTIFICATION_READ_KEY + ":" + userId, JSON.stringify(Array.from(new Set(ids.map(String))).slice(-250))); } catch (_error) {}
  }

  async function getCommunityNotificationFallback() {
    var response = await fetch(API_BASE + "/api/community-posts", { credentials: "include" });
    var payload = await response.json().catch(function () { return null; });
    if (!response.ok) throw new Error("Could not load community updates.");
    var readIds = new Set(getLocalCommunityNotificationReads());
    var items = (Array.isArray(payload && payload.posts) ? payload.posts : [])
      .filter(function (post) {
        var category = String(post && post.category || "").toLowerCase();
        return category === "announcement" || category === "changelog" || category === "known-issue" || (category === "bug-report" && post && post.knownIssue);
      })
      .slice(0, 40)
      .map(function (post) {
        return {
          id: String(post.id || ""),
          title: String(post.title || "Official update"),
          category: post.knownIssue ? "known-issue" : String(post.category || ""),
          publishedAt: String(post.publishedAt || post.createdAt || ""),
          read: readIds.has(String(post.id || "")),
          href: "./community#post-" + encodeURIComponent(String(post.id || ""))
        };
      });
    return { items: items, unreadCount: items.filter(function (item) { return !item.read; }).length };
  }

  function rememberCommunityPostsSeen() {
    var unseenPostIds = shellState.communityNotifications.filter(function (item) { return !item.read && item.id; }).map(function (item) { return String(item.id); });
    var expiresAt = Date.now() + 60000;
    try { sessionStorage.setItem(COMMUNITY_RECENTLY_SEEN_KEY, JSON.stringify({ ids: unseenPostIds, expiresAt: expiresAt })); } catch (_storageError) {}
    window.dispatchEvent(new CustomEvent("rblxtools-community-posts-seen", { detail: { ids: unseenPostIds, expiresAt: expiresAt } }));
  }

  function renderCommunityNotifications() {
    var bellCount = document.getElementById("rblxShellNotificationCount");
    if (bellCount) {
      bellCount.hidden = shellState.communityUnreadCount <= 0;
      bellCount.textContent = shellState.communityUnreadCount > 99 ? "99+" : String(shellState.communityUnreadCount);
    }
    var list = document.getElementById("rblxShellNotificationList");
    if (list) {
      var items = Array.isArray(shellState.communityNotifications) ? shellState.communityNotifications : [];
      list.innerHTML = items.length
        ? items.map(function (item) {
            return '<a class="rblx-shell-notification-item' + (item.read ? '' : ' is-unread') + '" href="' + escapeHtml(item.href || './community') + '" data-shell-notification-post="' + escapeHtml(item.id || '') + '">' +
              '<span class="rblx-shell-notification-type">' + escapeHtml(formatCommunityNotificationCategory(item.category)) + '</span>' +
              '<strong>' + escapeHtml(item.title || 'Official community update') + '</strong>' +
              (item.read ? '' : '<span class="rblx-shell-notification-new">New</span>') +
            '</a>';
          }).join('')
        : '<div class="rblx-shell-notification-empty">You are all caught up.</div>';
    }
    var navScroll = document.getElementById("rblxShellNavScroll");
    if (navScroll && shellState.renderedCommunityUnreadCount !== shellState.communityUnreadCount) {
      navScroll.innerHTML = buildNavMarkup();
      renderToolBookmarks();
      shellState.renderedCommunityUnreadCount = shellState.communityUnreadCount;
    }
  }

  async function refreshCommunityNotifications() {
    var currentUser = shellState.currentUser || {};
    if (!currentUser.loggedIn || !currentUser.userId) {
      shellState.communityNotifications = [];
      shellState.communityUnreadCount = 0;
      shellState.notificationsForUserId = "";
      renderCommunityNotifications();
      return;
    }
    var requestedUserId = String(currentUser.userId);
    try {
      var response = await fetch(API_BASE + "/api/community-notifications", {
        credentials: "include",
        headers: { Authorization: "Bearer " + getToken() }
      });
      var payload = await response.json().catch(function () { return null; });
      if (String(shellState.currentUser && shellState.currentUser.userId || "") !== requestedUserId) return;
      if (!response.ok) throw new Error((payload && payload.error) || "Could not load notifications.");
      var items = Array.isArray(payload && payload.items) ? payload.items : [];
      // The Community feed is the durable source of official posts.  Use it as
      // a client fallback for a just-published update while an old VPS process
      // or notification-state file is catching up.
      if (!items.length) payload = await getCommunityNotificationFallback();
      shellState.communityNotifications = Array.isArray(payload && payload.items) ? payload.items : [];
      shellState.communityUnreadCount = Math.max(0, Number(payload && payload.unreadCount) || 0);
      shellState.notificationsForUserId = requestedUserId;
      saveCommunityNotificationCache();
      var currentPath = normalizePath(window.location.pathname);
      var visitReadKey = requestedUserId + ":" + currentPath;
      if ((currentPath.endsWith("/community") || currentPath.endsWith("/community.html")) && shellState.communityUnreadCount > 0 && shellState.communityVisitReadAttempt !== visitReadKey) {
        rememberCommunityPostsSeen();
        shellState.communityVisitReadAttempt = visitReadKey;
        await markCommunityNotificationsRead("", true);
        return;
      }
      renderCommunityNotifications();
    } catch (_error) {
      try {
        var fallback = await getCommunityNotificationFallback();
        shellState.communityNotifications = fallback.items;
        shellState.communityUnreadCount = fallback.unreadCount;
        saveCommunityNotificationCache();
        renderCommunityNotifications();
      } catch (_fallbackError) {}
    }
  }

  async function markCommunityNotificationsRead(postId, markAll) {
    if (!shellState.currentUser || !shellState.currentUser.loggedIn) return;
    var locallyRead = getLocalCommunityNotificationReads();
    var nextRead = markAll
      ? shellState.communityNotifications.map(function (item) { return String(item.id || ""); }).filter(Boolean)
      : locallyRead.concat(String(postId || ""));
    saveLocalCommunityNotificationReads(nextRead);
    shellState.communityNotifications = shellState.communityNotifications.map(function (item) {
      return Object.assign({}, item, { read: markAll || String(item.id || "") === String(postId || "") ? true : item.read });
    });
    shellState.communityUnreadCount = shellState.communityNotifications.filter(function (item) { return !item.read; }).length;
    saveCommunityNotificationCache();
    renderCommunityNotifications();
    try {
      await fetch(API_BASE + "/api/community-notifications/read", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() },
        body: JSON.stringify(markAll ? { all: true } : { postId: postId })
      });
      await refreshCommunityNotifications();
    } catch (_error) {}
  }

  function updateAuthUi(state) {
    var auth = document.getElementById("rblxShellAuth");
    var status = document.getElementById("rblxShellStatus");
    var statusText = document.getElementById("rblxShellStatusText");
    if (!auth) return;
    if (!state || !state.loggedIn) {
      var renewalNotice = document.getElementById("rblxShellRenewalNotice");
      if (renewalNotice) renewalNotice.hidden = true;
    }
    // Only rebuild the header for real session changes. Profile/name and token
    // refreshes are data updates, not a reason to visibly replace the UI.
    var stableAdmin = getStableAdminState(state);
    var nextSignature = [Boolean(state.loggedIn), state.userId || "", state.plan || "guest", stableAdmin].join("|");
    var identityChanged = nextSignature !== shellState.authUiSignature;
    if (status) status.setAttribute("data-plan", state.plan);
    if (statusText) statusText.textContent = state.message;
    applyPlanAtmosphere(state.plan);
    var previousUser = shellState.currentUser || {};
    shellState.currentUser = { loggedIn: Boolean(state.loggedIn), plan: state.plan || "guest", message: state.message || "", userId: state.userId || "", username: state.username || "", displayName: state.displayName || "", email: state.email || "", aiTokens: state.aiTokens != null && Number.isFinite(Number(state.aiTokens)) ? Math.max(0, Number(state.aiTokens)) : (previousUser.aiTokens != null ? previousUser.aiTokens : null), rewardPoints: state.rewardPoints != null && Number.isFinite(Number(state.rewardPoints)) ? Math.max(0, Number(state.rewardPoints)) : (previousUser.rewardPoints != null ? Number(previousUser.rewardPoints) : null), rewardsRank: state.rewardsRank || previousUser.rewardsRank || null, lifetimeXp: state.lifetimeXp != null && Number.isFinite(Number(state.lifetimeXp)) ? Math.max(0, Number(state.lifetimeXp)) : (previousUser.lifetimeXp != null ? Number(previousUser.lifetimeXp) : 0) };
    shellState.isAdmin = stableAdmin;
    // Pages with server-protected admin controls can re-check their own API
    // as soon as this verified account response resolves.
    document.dispatchEvent(new CustomEvent("rblxtools-session-ready", { detail: { loggedIn: Boolean(state.loggedIn), isAdmin: stableAdmin, userId: shellState.currentUser.userId } }));
    // The preview is a client-side visual mode. Its plan, rather than the
    // administrator's real subscription, controls whether the ad units show.
    syncMemberAdVisibility(shellState.isAdmin ? { plan: getEffectiveMemberPlan() } : state);
    var tokenBanner = document.getElementById("rblxShellTokenBanner");
    var tokenBalance = document.getElementById("rblxShellTokenBalance");
    if (tokenBanner && tokenBalance) {
      tokenBanner.hidden = false;
      tokenBalance.textContent = state.loggedIn && shellState.currentUser.aiTokens != null ? String(shellState.currentUser.aiTokens) : "0";
      if (state.loggedIn) {
        fetch(API_BASE + "/auth/ai-token-bonus", { credentials: "include", cache: "no-store", headers: { Authorization: "Bearer " + getToken() } }).then(function (response) { return response.ok ? response.json() : null; }).then(function (payload) {
          var popover = document.getElementById("rblxShellTokenBonusPopover"), bonus = payload && payload.bonus || {}, breakdown = payload && payload.breakdown || {}, amount = Math.max(0, Number(bonus.amount) || 0);
          if (!popover) return;
          var format = function (value) { return Math.max(0, Number(value) || 0).toLocaleString(); };
          var bonusNote = amount && bonus.expiresAt ? "Expires " + new Date(bonus.expiresAt).toLocaleDateString() : "No active bonus expiry";
          popover.innerHTML = '<span class="rblx-shell-token-popover-title">AI token balance</span>' +
            '<span class="rblx-shell-token-popover-plan">' + (String(breakdown.plan || "free").toUpperCase()) + ' plan</span>' +
            '<span class="rblx-shell-token-popover-rule"></span>' +
            '<span class="rblx-shell-token-popover-row"><b>Plan tokens</b><strong>' + format(breakdown.planTokens) + '</strong></span>' +
            '<span class="rblx-shell-token-popover-row"><b>Top-up tokens</b><strong>' + format(breakdown.topUpTokens) + '</strong></span>' +
            '<span class="rblx-shell-token-popover-row is-bonus"><b>Bonus tokens</b><strong>' + format(breakdown.bonusTokens) + '</strong></span>' +
            '<span class="rblx-shell-token-popover-expiry">' + bonusNote + '</span>' +
            '<span class="rblx-shell-token-popover-rule"></span>' +
            '<span class="rblx-shell-token-popover-total"><b>Total available</b><strong>' + format(breakdown.total) + '</strong></span>';
          popover.hidden = false;
        }).catch(function () {});
      }
    }
    var pointsBalance = document.getElementById("rblxShellPointsBalance");
    if (pointsBalance) pointsBalance.textContent = state.loggedIn && shellState.currentUser.rewardPoints != null ? String(shellState.currentUser.rewardPoints) : "0";
    refreshAdminPreviewControl();
    applyAdminPreview();
    shellState.authUiSignature = nextSignature;
    applyModerationState(state.moderation || shellState.moderation);
    applyMaintenanceState(shellState.maintenanceState);
    if (!identityChanged) return;
    var navScroll = document.getElementById("rblxShellNavScroll");
    if (navScroll) {
      navScroll.innerHTML = buildNavMarkup();
      renderToolBookmarks();
      shellState.renderedCommunityUnreadCount = shellState.communityUnreadCount;
    }
    refreshCurrentProfile();
    syncChatIdentity();
    if (shellState.socket && shellState.socketReady) shellState.socket.emit("join-room", getSocketJoinPayload());
    var authContent = document.createElement("template");
    authContent.innerHTML = buildAuthMarkup();
    var nextAuth = authContent.content.firstElementChild;
    auth.className = nextAuth.className;
    auth.replaceChildren.apply(auth, Array.from(nextAuth.childNodes));
    bindDailyStreakTrigger();
    if (state.loggedIn) {
      refreshMemberRewards();
      var questPath = String(window.location.pathname || "/").replace(/\.html$/i, "") || "/";
      fetch(API_BASE + "/api/rewards/explore", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() }, body: JSON.stringify({ path: questPath }) }).catch(function () {});
      fetch(API_BASE + "/referrals/me", { credentials: "include", headers: { Authorization: "Bearer " + getToken() } })
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (payload) {
          var balance = document.getElementById("rblxShellReferralBalance");
          if (balance && payload && payload.referral) balance.textContent = "$" + ((Number(payload.referral.totalBalanceCents != null ? payload.referral.totalBalanceCents : payload.referral.availableCents) || 0) / 100).toFixed(2);
        }).catch(function () {});
    }
    refreshCommunityNotifications();
    if (shellState.chatAdminButton) {
      shellState.chatAdminButton.hidden = !shellState.isAdmin;
      shellState.chatAdminButton.style.display = shellState.isAdmin ? "inline-flex" : "none";
    }
  }

  function hasPlusFromPayload(payload) {
    if (!payload || typeof payload !== "object") return false;
    var premiumFlag = payload.premiumActive === true || payload.plusActive === true || payload.plus === true || payload.isPlus === true || payload.hasPlus === true;
    var nestedPremiumFlag = payload.user && (
      payload.user.premiumActive === true ||
      payload.user.plusActive === true ||
      payload.user.plus === true ||
      payload.user.isPlus === true ||
      payload.user.hasPlus === true
    );
    return Boolean(premiumFlag || nestedPremiumFlag);
  }

  function getMembershipPlan(payload, user, premiumActive) {
    var rawPlan = String((user && user.plan) || (payload && payload.plan) || "").toLowerCase();
    if (rawPlan === "pro") return "pro";
    return premiumActive ? "plus" : "free";
  }

  function getMembershipMessage(plan, displayName) {
    var label = plan === "pro" ? "Pro member" : plan === "plus" ? "Plus subscriber" : "free plan user";
    return "You are browsing this website as a " + label + (displayName ? ", " + displayName : "") + ".";
  }

  window.addEventListener("rblxtools-ai-token-balance", function (event) {
    var nextBalance = Number(event && event.detail && event.detail.aiTokens);
    if (!Number.isFinite(nextBalance) || !shellState.currentUser || !shellState.currentUser.loggedIn) return;
    shellState.currentUser.aiTokens = Math.max(0, nextBalance);
    var cachedUser = getCachedAuthUser();
    if (cachedUser && (!cachedUser.id || !shellState.currentUser.userId || String(cachedUser.id) === String(shellState.currentUser.userId))) {
      cachedUser.aiTokens = shellState.currentUser.aiTokens;
      saveCachedAuthUser(cachedUser);
    }
    var tokenBalance = document.getElementById("rblxShellTokenBalance");
    if (tokenBalance) tokenBalance.textContent = String(shellState.currentUser.aiTokens);
  });

  window.addEventListener("rblxtools-reward-points-balance", function (event) {
    var nextBalance = Number(event && event.detail && event.detail.rewardPoints);
    if (!Number.isFinite(nextBalance) || !shellState.currentUser || !shellState.currentUser.loggedIn) return;
    shellState.currentUser.rewardPoints = Math.max(0, nextBalance);
    var cachedUser = getCachedAuthUser();
    if (cachedUser && (!cachedUser.id || !shellState.currentUser.userId || String(cachedUser.id) === String(shellState.currentUser.userId))) {
      cachedUser.rewardPoints = shellState.currentUser.rewardPoints;
      saveCachedAuthUser(cachedUser);
    }
    var pointsBalance = document.getElementById("rblxShellPointsBalance");
    if (pointsBalance) pointsBalance.textContent = String(shellState.currentUser.rewardPoints);
  });

  function buildUserStateFromPayload(payload, moderationOverride) {
    var user = payload && payload.user ? payload.user : payload;
    if (!user || typeof user !== "object" || !user.id) return null;

    var plus = hasPlusFromPayload(payload) || hasPlusFromPayload(user);
    var displayName = getPreferredUserName(user, payload);
    var plan = getMembershipPlan(payload, user, plus);
    return {
      loggedIn: true,
      plan: plan,
      message: getMembershipMessage(plan, displayName),
      userId: user && user.id ? String(user.id) : "",
      username: user && user.username ? String(user.username) : "",
      displayName: displayName,
      email: user && user.email ? String(user.email) : "",
      aiTokens: user && user.aiTokens != null ? Number(user.aiTokens) : null,
      rewardPoints: user && user.rewardPoints != null ? Number(user.rewardPoints) : null,
      rewardsRank: user && user.rewardsRank ? user.rewardsRank : null,
      lifetimeXp: user && user.lifetimeXp != null ? Number(user.lifetimeXp) : null,
      isAdmin: Boolean(user && user.isAdmin),
      moderation: moderationOverride || (payload && payload.moderation ? payload.moderation : shellState.moderation)
    };
  }

  async function refreshMembershipStateFromServer() {
    if (shellState.membershipRefreshInFlight) return;
    if (!shellState.currentUser?.loggedIn) {
      var sessionState = await resolveUserState();
      if (!sessionState.loggedIn) return;
      updateAuthUi(sessionState);
      dispatchMembershipUpdate({ user: getCachedAuthUser(), plan: sessionState.plan, premiumActive: ["plus", "pro"].includes(sessionState.plan) });
      return refreshMembershipStateFromServer();
    }
    var generation = shellState.authGeneration;
    shellState.membershipRefreshInFlight = true;
    try {
      var response = await fetch(API_BASE + "/auth/me", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        headers: {
          "X-RBLX-Device-Id": shellState.deviceId || getDeviceId()
        }
      });
      if (generation !== shellState.authGeneration) return;
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          if (response.status === 403 && (await response.clone().json().catch(function () { return null; }))?.websiteBlacklisted) { location.replace("/banned"); return; }
          setChatAuthToken("");
          clearLegacyAuthTokenCache();
          saveCachedAuthUser(null);
          clearVerifiedSessionSnapshot();
          updateAuthUi(getImmediateUserState());
        }
        return;
      }
      var payload = await response.json().catch(function () { return null; });
      if (generation !== shellState.authGeneration) return;
      if (payload && payload.user) {
        if (!shellState.chatAuthToken && payload.chatToken) setChatAuthToken(payload.chatToken);
        applyMembershipPayload(payload);
      }
    } catch (_error) {
    } finally {
      shellState.membershipRefreshInFlight = false;
    }
  }

  function initMembershipRefresh() {
    if (shellState.membershipRefreshTimer) return;
    shellState.membershipRefreshTimer = window.setInterval(function () { refreshMembershipStateFromServer(); refreshRenewalNoticeFromServer(); }, 30000);
    window.addEventListener("focus", function () { refreshMembershipStateFromServer(); refreshRenewalNoticeFromServer(); });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) { refreshMembershipStateFromServer(); refreshRenewalNoticeFromServer(); }
    });
  }

  function applyMembershipPayload(payload) {
    var nextState = buildUserStateFromPayload(payload, null);
    if (!nextState) return;
    if (shellState.currentUser?.loggedIn && shellState.currentUser.userId && nextState.userId && String(shellState.currentUser.userId) !== String(nextState.userId)) {
      return;
    }

    var user = payload && payload.user ? payload.user : payload;
    var cachedUser = getCachedAuthUser() || {};
    var mergedUser = Object.assign({}, cachedUser, user || {});
    if (shellState.isAdmin && shellState.verifiedAdminUserId && String(mergedUser.id || "") === shellState.verifiedAdminUserId && !mergedUser.isAdmin) {
      mergedUser.isAdmin = true;
    }
    saveCachedAuthUser(mergedUser);
    renderRenewalNotice(mergedUser);
    writeCachedPlusStatus(nextState.plan === "plus" || nextState.plan === "pro");
    updateAuthUi(nextState);
    dispatchMembershipUpdate({
      user: mergedUser,
      plan: nextState.plan,
      premiumActive: nextState.plan === "plus" || nextState.plan === "pro",
      membershipSource: mergedUser.membershipSource || null,
      plusDaysTotal: mergedUser.plusDaysTotal != null ? mergedUser.plusDaysTotal : null,
      plusDaysLeft: mergedUser.plusDaysLeft != null ? mergedUser.plusDaysLeft : 0,
      plusExpiresAt: mergedUser.plusExpiresAt || null,
      currentPeriodStartAt: mergedUser.currentPeriodStartAt || null,
      currentPeriodEndAt: mergedUser.currentPeriodEndAt || null
    });
  }

  function getImmediateUserState() {
    var cachedUser = getCachedAuthUser();
    if (!cachedUser) {
      return {
        loggedIn: false,
        plan: "guest",
        message: "You are browsing this website as a guest.",
        userId: getGuestHash(),
        username: "",
        displayName: "Guest",
        email: "",
        isAdmin: false,
        moderation: shellState.moderation
      };
    }

    var displayName = getPreferredUserName(cachedUser, cachedUser);
    var plus = hasPlusFromPayload(cachedUser);
    var plan = getMembershipPlan(cachedUser, cachedUser, plus);
    return {
      loggedIn: true,
      plan: plan,
      message: getMembershipMessage(plan, displayName),
      userId: cachedUser && cachedUser.id ? String(cachedUser.id) : "",
      username: cachedUser && cachedUser.username ? String(cachedUser.username) : "",
      displayName: displayName,
      email: cachedUser && cachedUser.email ? String(cachedUser.email) : "",
      aiTokens: cachedUser && cachedUser.aiTokens != null ? Number(cachedUser.aiTokens) : null,
      rewardPoints: cachedUser && cachedUser.rewardPoints != null ? Number(cachedUser.rewardPoints) : null,
      rewardsRank: cachedUser && cachedUser.rewardsRank ? cachedUser.rewardsRank : null,
      lifetimeXp: cachedUser && cachedUser.lifetimeXp != null ? Number(cachedUser.lifetimeXp) : null,
      // This is only used to keep an already server-verified header stable
      // during the first auth check after navigation. All admin API routes
      // continue to verify the allowlist on the server.
      isAdmin: Boolean(cachedUser && cachedUser.isAdmin),
      moderation: shellState.moderation
    };
  }

  function resolveUserState() {
    if (shellState.sessionCheckPromise) return shellState.sessionCheckPromise;
    var generation = shellState.authGeneration;
    var request = (async function () {
      try {
        var response = await fetch(API_BASE + "/auth/session?verify=" + Date.now(), {
          method: "GET",
          credentials: "include",
          cache: "no-store",
          headers: { "X-RBLX-Device-Id": shellState.deviceId || getDeviceId() }
        });
        if (generation !== shellState.authGeneration) return getImmediateUserState();
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            if (response.status === 403 && (await response.clone().json().catch(function () { return null; }))?.websiteBlacklisted) { location.replace("/banned"); return getImmediateUserState(); }
            setChatAuthToken("");
            clearLegacyAuthTokenCache();
            saveCachedAuthUser(null);
            clearVerifiedSessionSnapshot();
          }
          return getImmediateUserState();
        }
        var payload = await response.json();
        if (generation !== shellState.authGeneration) return getImmediateUserState();
        var state = buildUserStateFromPayload(payload);
        if (!state) return getImmediateUserState();
        if (payload.chatToken) setChatAuthToken(payload.chatToken);
        saveCachedAuthUser(payload.user);
        writeCachedPlusStatus(state.plan === "plus" || state.plan === "pro");
        return state;
      } catch (_error) {
        return getImmediateUserState();
      }
    })();
    shellState.sessionCheckPromise = request;
    request.finally(function () {
      if (shellState.sessionCheckPromise === request) shellState.sessionCheckPromise = null;
    });
    return request;
  }

  function loadPublicModerationState() {
    return fetch(API_BASE + "/auth/device-status", {
      method: "GET",
      headers: {
        "X-RBLX-Device-Id": shellState.deviceId || getDeviceId()
      }
    }).then(function (response) {
      return response.json().catch(function () { return null; });
    }).then(function (payload) {
      if (payload && payload.moderation) {
        applyModerationState(payload.moderation);
      }
    }).catch(function () {
      return null;
    });
  }

  function movePageContent(pageHost) {
    var nodes = Array.prototype.slice.call(document.body.childNodes);
    nodes.forEach(function (node) {
      if (node === document.getElementById("rblxShellRoot")) return;
      if (node.nodeType === 1 && (node.tagName === "SCRIPT" || node.hasAttribute("data-rblx-shell-overlay"))) return;
      pageHost.appendChild(node);
    });
  }

  function promotePageOverlays(pageHost) {
    if (!/^\/rewards\/?$/.test(window.location.pathname) || !pageHost) return;
    var rewardModal = pageHost.querySelector("#modal.modal");
    if (!rewardModal) return;
    // Fixed overlays must be direct body children. Keeping this inside the
    // shell content column makes some browsers position it at the page bottom.
    rewardModal.setAttribute("data-rblx-shell-overlay", "true");
    document.body.appendChild(rewardModal);
  }

  function placeSharedFooter(pageHost) {
    var footer = document.querySelector(".rblx-shell-footer");
    var shellCenter = pageHost && pageHost.parentElement;
    if (footer && shellCenter && footer.parentElement !== shellCenter) {
      shellCenter.appendChild(footer);
    }
  }

  function revealSharedFooter() {
    var footer = document.querySelector(".rblx-shell-footer");
    if (!footer) return;
    window.requestAnimationFrame(function () {
      footer.classList.add("rblx-shell-footer-ready");
    });
  }

  function captureStreamingPageContent(pageHost) {
    // A shell can be initialized while a fast navigation is replacing the
    // document. Do not start an observer until both its host and the body are
    // real nodes; observing null throws and prevents the later ad mounts.
    if (document.readyState !== "loading" || !pageHost || !document.body) return;

    var moveNode = function (node) {
      if (node === document.getElementById("rblxShellRoot")) return;
      if (node.nodeType === 1 && node.hasAttribute("data-rblx-shell-overlay")) return;
      pageHost.appendChild(node);
    };
    var observer = new MutationObserver(function (records) {
      records.forEach(function (record) {
        Array.prototype.slice.call(record.addedNodes).forEach(function (node) {
          // Parser-inserted scripts must remain in body until they execute.
          if (node.nodeType === 1 && node.tagName === "SCRIPT") return;
          moveNode(node);
        });
      });
    });
    observer.observe(document.body, { childList: true });
    document.addEventListener("DOMContentLoaded", function () {
      observer.disconnect();
      Array.prototype.slice.call(document.body.childNodes).forEach(function (node) {
        if (node !== document.getElementById("rblxShellRoot")) moveNode(node);
      });
      // Content can arrive after the shell script; run the cleanup once parsing has completed too.
      removePageFaqs(pageHost);
      placeSharedFooter(pageHost);
      initSharedToolBannerAd();
      initSharedStoreFooterBannerAd();
      revealSharedFooter();
    }, { once: true });
  }

  function prefetchShellPage(href) {
    if (!href || navigator.connection?.saveData) return;
    var destination;
    try {
      destination = new URL(href, window.location.href);
    } catch (_error) {
      return;
    }

    if (destination.origin !== window.location.origin || destination.pathname === window.location.pathname) return;
    var key = destination.pathname + destination.search;
    if (document.querySelector('link[data-rblx-page-prefetch="' + key.replace(/"/g, "\\\"") + '"]')) return;

    var link = document.createElement("link");
    link.rel = "prefetch";
    link.as = "document";
    link.href = destination.href;
    link.setAttribute("data-rblx-page-prefetch", key);
    document.head.appendChild(link);
  }

  function initStorePageNavigation() {
    var host = document.getElementById("rblxShellPage");
    if (!host || !host.querySelector("main[data-rblx-store-page]")) return;

    var supported = new Set(["discord-bot", "ai-tokens"]);
    var routes = new Map();
    var navigation = 0;
    var releaseLoader;
    var initialClasses = ["rblx-token-store-page"];

    function routeFor(url) {
      if (url.origin !== location.origin || url.search || url.hash) return "";
      var name = url.pathname.replace(/^\/+|\/+$/g, "").replace(/\.html$/, "");
      return supported.has(name) ? name : "";
    }

    function mountScript(route) {
      if (window.RBLXToolsStorePages?.[route]) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = "/" + route + "-page.js" + (route === "discord-bot" ? "?v=quick-pricing-3" : "");
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }

    function prepare(route) {
      if (routes.has(route)) return routes.get(route);
      var task = Promise.all([fetch("/" + route, { credentials:"same-origin" }), mountScript(route)]).then(async function (results) {
        if (!results[0].ok || results[0].redirected) throw Error("Store page unavailable.");
        var page = new DOMParser().parseFromString(await results[0].text(), "text/html");
        var main = page.querySelector("main[data-rblx-store-page]");
        if (main?.dataset.rblxStorePage !== route || !window.RBLXToolsStorePages?.[route]) throw Error("Store page unavailable.");
        return {
          main: main, title: page.title,
          styles: Array.from(page.querySelectorAll("style[data-rblx-store-style]"), function (style) { return style.textContent; }),
          classes: initialClasses.filter(function (name) { return page.body.classList.contains(name); }),
        };
      }).catch(function (error) { routes.delete(route); throw error; });
      routes.set(route, task);
      return task;
    }

    async function navigate(url, route, push) {
      var ticket = ++navigation;
      releaseLoader?.();
      var finish = window.RBLXToolsPageReady?.hold();
      releaseLoader = finish;
      try {
        var page = await prepare(route);
        if (ticket !== navigation) return;
        var previous = host.querySelector("main[data-rblx-store-page]");
        previous?.rblxStoreController?.abort();
        document.querySelectorAll("style[data-rblx-store-style]").forEach(function (style) { style.remove(); });
        page.styles.forEach(function (css) {
          var style = document.createElement("style");
          style.setAttribute("data-rblx-store-style", "");
          style.textContent = css;
          document.head.appendChild(style);
        });
        initialClasses.forEach(function (name) { document.body.classList.toggle(name, page.classes.includes(name)); });
        var content = document.importNode(page.main, true);
        host.replaceChildren(content);
        document.title = page.title;
        if (push) history.pushState({ rblxStorePage:route }, "", url.href);
        document.querySelectorAll(".rblx-shell-nav-link[href]").forEach(function (link) {
          link.classList.toggle("is-active", routeFor(new URL(link.href)) === route);
        });
        closeMobilePanels();
        window.scrollTo(0, 0);
        var controller = new AbortController();
        content.dataset.rblxStoreMounted = "true";
        content.rblxStoreController = controller;
        await window.RBLXToolsStorePages[route](content, controller.signal);
      } catch (_error) {
        if (ticket === navigation) location.assign(url.href);
      } finally {
        finish?.();
        if (releaseLoader === finish) releaseLoader = null;
      }
    }

    document.addEventListener("click", function (event) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var link = event.target?.closest("a[href]");
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      var url = new URL(link.href);
      var route = routeFor(url);
      if (!route || url.pathname === location.pathname) return;
      event.preventDefault();
      void navigate(url, route, true);
    });
    window.addEventListener("popstate", function () {
      var url = new URL(location.href);
      var route = routeFor(url);
      if (route && host.querySelector("main[data-rblx-store-page]")?.dataset.rblxStorePage !== route) void navigate(url, route, false);
    });
  }

  function initFastShellNavigation() {
    // Native document navigation still leaves the outgoing shell visible while the browser waits.
    // Same-document account and Codes navigation manages its own content readiness.
    document.addEventListener("click", function (event) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      var link = event.target?.closest(".rblx-header-nav a[href], .rblx-shell-nav-link[href], a[data-shell-account-page][href]");
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      var destination = new URL(link.href);
      if (destination.origin !== location.origin || destination.pathname === location.pathname) return;
      queueMicrotask(function () {
        if (event.defaultPrevented) return;
        var finish, timer = window.setTimeout(function () {
          finish = window.RBLXToolsPageReady?.hold({ immediate:true });
        }, 150);
        window.addEventListener("pagehide", function () {
          clearTimeout(timer);
          finish?.();
        }, { once:true });
      });
    });

    function getInternalLink(event) {
      var link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
      return link;
    }

    document.addEventListener("pointerover", function (event) {
      var link = getInternalLink(event);
      if (link) prefetchShellPage(link.href);
    }, { passive: true });
    document.addEventListener("pointerdown", function (event) {
      var link = getInternalLink(event);
      if (link) prefetchShellPage(link.href);
    }, { passive: true });
    document.addEventListener("touchstart", function (event) {
      var link = getInternalLink(event);
      if (link) prefetchShellPage(link.href);
    }, { passive: true });
    document.addEventListener("focusin", function (event) {
      var link = getInternalLink(event);
      if (link) prefetchShellPage(link.href);
    });
  }

  // Remote Roblox thumbnails are often the slowest part of an otherwise ready
  // tool page. Start the connection early and prioritize only the images the
  // visitor can actually see, while leaving the rest lazy so they do not block
  // the first screen from painting.
  function initFastImageLoading() {
    ["https://thumbnails.roblox.com", "https://tr.rbxcdn.com"].forEach(function (origin) {
      if (document.querySelector('link[data-rblx-image-preconnect="' + origin + '"]')) return;
      var connection = document.createElement("link");
      connection.rel = "preconnect";
      connection.href = origin;
      connection.crossOrigin = "anonymous";
      connection.setAttribute("data-rblx-image-preconnect", origin);
      document.head.appendChild(connection);
    });

    var prioritize = function (image, highPriority) {
      if (!image || !image.getAttribute("src")) return;
      image.decoding = "async";
      if (highPriority) {
        image.loading = "eager";
        try { image.fetchPriority = "high"; } catch (_error) {}
      } else if (!image.loading) {
        image.loading = "lazy";
      }
      // decode() keeps a downloaded image from flashing in late. It is a hint;
      // browsers that do not support it simply continue normally.
      if (highPriority && typeof image.decode === "function" && !image.complete) {
        image.decode().catch(function () {});
      }
    };

    var prioritizeVisibleImages = function (root) {
      var scope = root || document;
      var images = scope.matches && scope.matches("img[src]")
        ? [scope]
        : Array.prototype.slice.call(scope.querySelectorAll ? scope.querySelectorAll("img[src]") : []);
      var prioritized = 0;
      images.forEach(function (image) {
        var rect = image.getBoundingClientRect();
        var visibleSoon = rect.bottom >= -120 && rect.top <= window.innerHeight * 1.35;
        var highPriority = visibleSoon && prioritized < 8;
        if (highPriority) prioritized += 1;
        prioritize(image, highPriority);
      });
    };

    prioritizeVisibleImages(document);
    var imageObserver = new MutationObserver(function (records) {
      records.forEach(function (record) {
        if (record.type === "attributes" && record.target && record.target.tagName === "IMG") {
          prioritizeVisibleImages(record.target);
          return;
        }
        Array.prototype.forEach.call(record.addedNodes || [], function (node) {
          if (node.nodeType === 1) prioritizeVisibleImages(node);
        });
      });
    });
    imageObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  }


  function getSharedToolShowcaseIcon(kind) {
    var icons = {
      spark: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 6l2.9 8.1L35 17l-8.1 2.9L24 28l-2.9-8.1L13 17l8.1-2.9L24 6z"></path><path d="M36 26l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8 1.8-5z"></path><path d="M13 28l1.5 4.1 4.1 1.5-4.1 1.5L13 39l-1.5-4.1-4.1-1.5 4.1-1.5L13 28z"></path></svg>',
      hat: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 26c1.9-5.8 6.1-9 10-9s8.1 3.2 10 9"></path><path d="M8 28.5c4.9-2.7 10.4-4 16-4s11.1 1.3 16 4"></path><path d="M10 29v3.5c0 2.5 6.3 4.5 14 4.5s14-2 14-4.5V29"></path></svg>',
      calc: '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="13" y="7" width="22" height="34" rx="5"></rect><rect x="17" y="12" width="14" height="6" rx="2"></rect><path d="M18 25h4"></path><path d="M18 31h4"></path><path d="M18 37h4"></path><path d="M26 25h4"></path><path d="M26 31h4"></path><path d="M26 37h4"></path></svg>',
      media: '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="8" y="11" width="32" height="26" rx="5"></rect><circle cx="17" cy="19" r="3"></circle><path d="M13 32l7-7 5 5 5-4 5 6"></path></svg>',
      audio: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 29h5l7 7V12l-7 7h-5z"></path><path d="M32 18c2.8 2 4.5 5.2 4.5 8.5S34.8 33 32 35"></path><path d="M35.5 13.5c4.1 3.1 6.5 7.8 6.5 13s-2.4 9.9-6.5 13"></path></svg>',
      texture: '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="10" y="10" width="28" height="28" rx="5"></rect><path d="M19.5 10v28"></path><path d="M28.5 10v28"></path><path d="M10 19.5h28"></path><path d="M10 28.5h28"></path></svg>',
      rig: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="11" r="4"></circle><path d="M24 15v10"></path><path d="M24 19l-8 4"></path><path d="M24 19l8 4"></path><path d="M24 25l-6 10"></path><path d="M24 25l6 10"></path><path d="M18 35h12"></path></svg>'
    };
    return icons[kind] || icons.spark;
  }

  // Adsterra tags use document.write, so each placement receives its own
  // document and runs the supplied snippet normally.
  var ADSTERRA_DISPLAY_UNITS = {
    horizontal: { key: "fb95715336abfc09031edf4e6ef208c5", width: 728, height: 90 },
    box: { key: "d0b55a0366cbbdb50c4c68fe13fa1e3f", width: 300, height: 250 },
    skyscraper: { key: "c56a103ad60efdb3686d500b49552f97", width: 160, height: 600 },
    mobile: { key: "4f3f88a3c4de39df646d1819202a769b", width: 320, height: 50 }
  };
  function mountAdsterraBanner(host, unit, mountedKey) {
    // Advertising is intentionally disabled site-wide until the placement is a
    // verified, paying partnership again. Remove stale hosts as well so they
    // cannot leave empty ad-sized gaps in page layouts.
    if (host) host.remove();
    return;
    if (!host || !unit || host.dataset[mountedKey] === "true") return;
    host.dataset[mountedKey] = "true";
    if (!host.isConnected || !shouldShowMemberAds()) {
      delete host.dataset[mountedKey];
      return;
    }
    var slot = host.querySelector(":scope > .rblx-adsterra-slot");
    if (!slot) {
      slot = document.createElement("div");
      slot.className = "rblx-adsterra-slot";
      host.appendChild(slot);
    }
    slot.textContent = "";
    var frame = document.createElement("iframe");
    frame.className = "rblx-adsterra-unit";
    frame.title = "Advertisement";
    frame.width = String(unit.width);
    frame.height = String(unit.height);
    frame.setAttribute("scrolling", "no");
    frame.setAttribute("frameborder", "0");
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    frame.style.cssText = "display:block;width:" + String(unit.width) + "px;height:" + String(unit.height) + "px;max-width:100%;border:0;overflow:hidden;";
    frame.srcdoc = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0;overflow:hidden;background:transparent}</style></head><body><script>var atOptions={key:' + JSON.stringify(unit.key) + ',format:"iframe",height:' + Number(unit.height) + ',width:' + Number(unit.width) + ',params:{}};<\/script><script src="https://professionalsusceptible.com/' + encodeURIComponent(unit.key) + '/invoke.js"><\/script></body></html>';
    frame.addEventListener("error", function () {
      delete host.dataset[mountedKey];
      frame.remove();
    }, { once: true });
    slot.appendChild(frame);
  }

  function initInstantInfoTooltips() {
    if (shellState.instantInfoTooltipsBound) return;
    shellState.instantInfoTooltipsBound = true;
    var tooltip = document.createElement("div");
    tooltip.id = "rblxShellInfoTooltip";
    tooltip.className = "rblx-shell-info-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.hidden = true;
    document.body.appendChild(tooltip);

    var activeTrigger = null;
    function hideTooltip() {
      activeTrigger = null;
      tooltip.hidden = true;
    }
    function showTooltip(trigger) {
      var copy = trigger && trigger.getAttribute("data-rblx-info-tooltip");
      if (!copy) return;
      activeTrigger = trigger;
      tooltip.textContent = copy;
      tooltip.hidden = false;
      var rect = trigger.getBoundingClientRect();
      var tooltipRect = tooltip.getBoundingClientRect();
      var left = Math.max(12, Math.min(window.innerWidth - tooltipRect.width - 12, rect.left + (rect.width / 2) - (tooltipRect.width / 2)));
      var top = rect.top - tooltipRect.height - 10;
      if (top < 12) top = Math.min(window.innerHeight - tooltipRect.height - 12, rect.bottom + 10);
      tooltip.style.left = Math.round(left) + "px";
      tooltip.style.top = Math.round(top) + "px";
    }
    document.addEventListener("pointerover", function (event) {
      var trigger = event.target && event.target.closest ? event.target.closest("[data-rblx-info-tooltip]") : null;
      if (trigger) showTooltip(trigger);
    });
    document.addEventListener("pointerout", function (event) {
      if (!activeTrigger || !activeTrigger.contains(event.target)) return;
      if (event.relatedTarget && activeTrigger.contains(event.relatedTarget)) return;
      hideTooltip();
    });
    document.addEventListener("focusin", function (event) {
      var trigger = event.target && event.target.closest ? event.target.closest("[data-rblx-info-tooltip]") : null;
      if (trigger) showTooltip(trigger);
    });
    document.addEventListener("focusout", function (event) {
      if (activeTrigger && activeTrigger.contains(event.target)) hideTooltip();
    });
    document.addEventListener("scroll", hideTooltip, true);
    window.addEventListener("resize", hideTooltip, { passive: true });
  }

  function mountSharedBannerAd(slot) {
    if (!slot || !shouldShowMemberAds() || slot.dataset.rblxBannerLoaded === "true") return;
    mountAdsterraBanner(slot, ADSTERRA_DISPLAY_UNITS.horizontal, "rblxBannerLoaded");
    var host = slot.closest("[data-rblx-banner-ad]");
  }

  function createSharedBannerAd(id, className) {
    var banner = document.createElement("section");
    banner.id = id;
    banner.className = className;
    banner.setAttribute("data-rblx-banner-ad", "");
    banner.setAttribute("aria-label", "Advertisement");

    var label = document.createElement("span");
    label.className = "rblx-banner-ad-label";
    label.textContent = "Advertisement";
    banner.appendChild(label);

    var slot = document.createElement("div");
    slot.className = "rblx-tool-banner-ad-slot";
    banner.appendChild(slot);
    return { banner: banner, slot: slot };
  }

  function mountMobileHomeBannerAd(slot) {
    if (!slot || !shouldShowMemberAds() || slot.dataset.rblxMobileBannerLoaded === "true") return;
    var host = slot.closest("[data-rblx-mobile-banner-ad], .rblx-home-mobile-banner-ad");
    if (window.innerWidth < 320) {
      if (host) host.hidden = true;
      return;
    }
    mountAdsterraBanner(slot, ADSTERRA_DISPLAY_UNITS.mobile, "rblxMobileBannerLoaded");
  }

  function createMobileBannerAd(id, className) {
    var banner = document.createElement("section");
    banner.id = id;
    banner.className = "rblx-mobile-banner-ad " + className;
    banner.setAttribute("data-rblx-mobile-banner-ad", "");
    banner.setAttribute("aria-label", "Advertisement");
    banner.innerHTML = '<span class="rblx-banner-ad-label">Advertisement</span><div class="rblx-home-mobile-banner-ad-slot"></div>';
    return { banner: banner, slot: banner.querySelector(".rblx-home-mobile-banner-ad-slot") };
  }

  function mountMobileBannerAd(slot) {
    if (!shouldShowMemberAds()) return;
    mountMobileHomeBannerAd(slot);
  }

  function mountExistingSharedBanner(id) {
    var banner = document.getElementById(id);
    if (banner) mountSharedBannerAd(banner.querySelector(".rblx-tool-banner-ad-slot"));
    return banner;
  }

  function initSharedMobileBannerAds() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initSharedMobileBannerAds, { once: true });
      return;
    }

    var pageHost = document.getElementById("rblxShellPage");
    if (pageHost && pageHost.parentNode && !document.getElementById("rblxMobileHeaderBannerAd")) {
      var headerAd = createMobileBannerAd("rblxMobileHeaderBannerAd", "rblx-mobile-header-banner-ad");
      // The header is a shell-grid row. Keep this in the center page flow so it
      // sits below the header instead of becoming an overlapping grid child.
      pageHost.parentNode.insertBefore(headerAd.banner, pageHost);
      mountMobileBannerAd(headerAd.slot);
    }

    var planRotator = document.getElementById("rblxShellPlanRotator");
    if (planRotator && planRotator.parentNode && !document.getElementById("rblxMobileNavBannerAd")) {
      var navAd = createMobileBannerAd("rblxMobileNavBannerAd", "rblx-mobile-nav-banner-ad");
      planRotator.parentNode.insertBefore(navAd.banner, planRotator);
      mountMobileBannerAd(navAd.slot);
    }

    var showcaseCard = document.querySelector("#rblxShellPage .showcase-card");
    var toolPromo = document.querySelector("#rblxShellPage .plus-card");
    var tutorialCard = toolPromo && toolPromo.previousElementSibling;
    if (toolPromo && tutorialCard && tutorialCard.querySelector("video") && !document.getElementById("rblxMobileToolTutorialBannerAd")) {
      var tutorialAd = createMobileBannerAd("rblxMobileToolTutorialBannerAd", "rblx-mobile-tool-tutorial-banner-ad");
      toolPromo.parentNode.insertBefore(tutorialAd.banner, toolPromo);
      mountMobileBannerAd(tutorialAd.slot);
    }
    if (showcaseCard && toolPromo && !document.getElementById("rblxMobileToolPromoBannerAd")) {
      var toolAd = createMobileBannerAd("rblxMobileToolPromoBannerAd", "rblx-mobile-tool-promo-banner-ad");
      showcaseCard.parentNode.insertBefore(toolAd.banner, showcaseCard);
      mountMobileBannerAd(toolAd.slot);
    }

    var footer = document.querySelector(".rblx-shell-footer");
    if (footer && !document.getElementById("rblxMobileFooterBannerAd")) {
      var footerAd = createMobileBannerAd("rblxMobileFooterBannerAd", "rblx-mobile-footer-banner-ad");
      footer.parentNode.insertBefore(footerAd.banner, footer);
      mountMobileBannerAd(footerAd.slot);
    }
  }

  function initSharedToolBannerAd() {
    if (document.readyState === "loading") {
      if (!window.__rblxToolBannerQueued) {
        window.__rblxToolBannerQueued = true;
        document.addEventListener("DOMContentLoaded", function () {
          window.__rblxToolBannerQueued = false;
          initSharedToolBannerAd();
        }, { once: true });
      }
      return;
    }

    var showcaseCard = document.querySelector(".showcase-card");
    if (!showcaseCard) return;
    if (mountExistingSharedBanner("rblxToolBannerAd")) return;

    var ad = createSharedBannerAd("rblxToolBannerAd", "rblx-tool-banner-ad");
    showcaseCard.parentNode.insertBefore(ad.banner, showcaseCard);
    mountSharedBannerAd(ad.slot);
  }

  function initSharedToolFooterBannerAd() {
    if (document.readyState === "loading") {
      if (!window.__rblxToolFooterBannerQueued) {
        window.__rblxToolFooterBannerQueued = true;
        document.addEventListener("DOMContentLoaded", function () {
          window.__rblxToolFooterBannerQueued = false;
          window.setTimeout(initSharedToolFooterBannerAd, 0);
        }, { once: true });
      }
      return;
    }

    if (!document.querySelector("#rblxShellPage .showcase-card")) return;
    if (mountExistingSharedBanner("rblxToolFooterBannerAd")) return;

    var footer = document.querySelector(".rblx-shell-footer");
    if (!footer || !footer.parentNode) return;

    var ad = createSharedBannerAd("rblxToolFooterBannerAd", "rblx-store-footer-banner-ad");
    footer.parentNode.insertBefore(ad.banner, footer);
    mountSharedBannerAd(ad.slot);
  }

  function initSharedStoreFooterBannerAd() {
    var currentPath = String(window.location.pathname || "/").replace(/\/+$/g, "").replace(/^\//, "").replace(/\.html$/i, "");
    var storePages = ["subscriptions", "discord-bot", "ai-tokens"];
    if (storePages.indexOf(currentPath) === -1) return;
    if (mountExistingSharedBanner("rblxStoreFooterBannerAd")) return;

    var footer = document.querySelector(".rblx-shell-footer");
    if (!footer || !footer.parentNode) return;

    var ad = createSharedBannerAd("rblxStoreFooterBannerAd", "rblx-store-footer-banner-ad");
    footer.parentNode.insertBefore(ad.banner, footer);
    mountSharedBannerAd(ad.slot);
  }

  function initSharedToolHeaderBannerAd() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initSharedToolHeaderBannerAd, { once: true });
      return;
    }

    var toolPages = ["template-downloader", "template-background-changer", "ugc-downloader", "media-downloader", "audio-downloader", "robux-calculator", "animation-spoofer", "ai-clothing-studio", "game-launcher"];
    var currentPath = String(window.location.pathname || "/").replace(/\/+$/g, "").replace(/^\//, "").replace(/\.html$/i, "");
    if (toolPages.indexOf(currentPath) === -1) return;
    if (mountExistingSharedBanner("rblxToolHeaderBannerAd")) return;

    var hero = document.querySelector("#rblxShellPage main > .hero, #rblxShellPage .tool-hero, #rblxShellPage .page-hero, #rblxShellPage .calc-hero, #rblxShellPage #intro, #rblxShellPage .ai-hero");
    if (!hero) return;

    var ad = createSharedBannerAd("rblxToolHeaderBannerAd", "rblx-tool-header-banner-ad");
    hero.insertAdjacentElement("afterend", ad.banner);
    mountSharedBannerAd(ad.slot);
  }

  function initSharedHomeBannerAds() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initSharedHomeBannerAds, { once: true });
      return;
    }

    var currentPath = String(window.location.pathname || "/").replace(/\/+$/g, "").replace(/^\//, "").replace(/\.html$/i, "");
    if (currentPath !== "" && currentPath !== "index") return;

    var homeTop = document.querySelector("#rblxShellPage .home-grid-top");
    var toolsSection = document.getElementById("tools-section");
    mountExistingSharedBanner("rblxHomeToolsBannerAd");
    mountExistingSharedBanner("rblxHomeFooterBannerAd");
    if (homeTop && toolsSection && !document.getElementById("rblxHomeMobileBannerAd")) {
      var mobileAd = document.createElement("section");
      mobileAd.id = "rblxHomeMobileBannerAd";
      mobileAd.className = "rblx-home-mobile-banner-ad";
      mobileAd.setAttribute("aria-label", "Advertisement");
      mobileAd.innerHTML = '<span class="rblx-banner-ad-label">Advertisement</span><div class="rblx-home-mobile-banner-ad-slot"></div>';
      homeTop.insertAdjacentElement("afterend", mobileAd);
      mountMobileHomeBannerAd(mobileAd.querySelector(".rblx-home-mobile-banner-ad-slot"));
    }
    if (homeTop && toolsSection && !document.getElementById("rblxHomeToolsBannerAd")) {
      var toolsAd = createSharedBannerAd("rblxHomeToolsBannerAd", "rblx-home-banner-ad");
      toolsSection.parentNode.insertBefore(toolsAd.banner, toolsSection);
      mountSharedBannerAd(toolsAd.slot);
    }

    var socialGrid = document.querySelector("#rblxShellPage .social-grid");
    var socialSection = socialGrid && socialGrid.closest("section");
    if (socialSection && !document.getElementById("rblxHomeFooterBannerAd")) {
      var footerAd = createSharedBannerAd("rblxHomeFooterBannerAd", "rblx-home-banner-ad");
      socialSection.insertAdjacentElement("afterend", footerAd.banner);
      mountSharedBannerAd(footerAd.slot);
    }
  }

  function initSharedToolShowcase() {
    var currentPath = String(window.location.pathname || "/").replace(/\/+$|^\/+|\.html$/g, "");
    if (!currentPath) return;
    if (document.readyState === "loading") {
      if (!window.__rblxSharedShowcaseQueued) {
        window.__rblxSharedShowcaseQueued = true;
        document.addEventListener("DOMContentLoaded", function () {
          window.__rblxSharedShowcaseQueued = false;
          initSharedToolShowcase();
        }, { once: true });
      }
      return;
    }

    var showcasePanel = document.getElementById("showcasePanel");
    var showcaseViewport = document.getElementById("showcaseViewport");
    var showcaseProgress = document.getElementById("showcaseProgress");
    var slidePills = document.getElementById("slidePills");
    var slideName = document.getElementById("slideName");
    var slideDesc = document.getElementById("slideDesc");
    var slideGlyph = document.getElementById("slideGlyph");
    var slideTag = document.getElementById("slideTag");
    var slideLogoPreview = document.getElementById("slideLogoPreview");
    var prevTool = document.getElementById("prevTool");
    var nextTool = document.getElementById("nextTool");
    var openTool = document.getElementById("openTool");
    var plusGate = document.getElementById("plusGate");
    var closeGate = document.getElementById("closeGate");

    if (!showcasePanel || !showcaseViewport || !showcaseProgress || !slidePills || !slideName || !slideDesc || !slideGlyph || !slideTag || !slideLogoPreview || !prevTool || !nextTool || !openTool) {
      return;
    }
    if (showcaseViewport.dataset.sharedShowcaseBound === "true") return;
    showcaseViewport.dataset.sharedShowcaseBound = "true";
    var slideBookmark = createToolBookmark("", false);
    openTool.insertAdjacentElement("afterend", slideBookmark);

    var SHOWCASE_INTERVAL_MS = window.matchMedia && window.matchMedia("(max-width: 820px)").matches ? 30000 : 45000;
    var activeToolIndex = 0;
    var toolsData = [
      { name: "Clothing", desc: "Access supported Roblox clothing templates fast.", href: "./template-downloader", plus: false, icon: "spark", tag: "Clothing Tool", tone: "linear-gradient(180deg,#50395a,#2d2035)" },
      { name: "Template Background Changer", desc: "Remove marks and restore a clean classic template background.", href: "./template-background-changer", plus: false, icon: "spark", tag: "Cleanup Tool", tone: "linear-gradient(180deg,#31506a,#1f2f42)" },
      { name: "UGC", desc: "Access supported UGC accessory files for creator workflows.", href: "./ugc-downloader", plus: false, icon: "hat", tag: "UGC Tool", tone: "linear-gradient(180deg,#2a4a6c,#1e2f42)" },
      { name: "Robux Calculator", desc: "Fast conversion math for Robux and pricing plans.", href: "./robux-calculator", plus: false, icon: "calc", tag: "Value Tool", tone: "linear-gradient(180deg,#3e5b35,#27391f)" },
      { name: "Media", desc: "Access supported media assets quickly.", href: "./media-downloader", plus: false, icon: "media", tag: "Media Tool", tone: "linear-gradient(180deg,#5a3b61,#32213a)" },
      { name: "Audio", desc: "Fetch audio asset files from supported IDs.", href: "./audio-downloader", plus: false, icon: "audio", tag: "Audio Tool", tone: "linear-gradient(180deg,#6a3e3a,#3f2523)" },
      { name: "Animations", desc: "Premium animation utility for advanced workflows.", href: "./animation-spoofer", plus: true, icon: "rig", tag: "Plus Tool", tone: "linear-gradient(180deg,#3a456f,#212846)" },
      { name: "AI UGC", desc: "Create 3D Roblox assets from text or images.", href: "./ugc-ai", icon: "hat", tag: "AI Studio", tone: "linear-gradient(180deg,#354b80,#252743)" },
      { name: "AI Media", desc: "Create Roblox thumbnails from a prompt or reference images.", href: "./ai-media", icon: "media", tag: "AI Studio", tone: "linear-gradient(180deg,#514684,#2e2549)" },
      { name: "Game Joiner", desc: "Join a Roblox experience using its place ID.", href: "./game-launcher", icon: "spark", tag: "Game Tool", tone: "linear-gradient(180deg,#2e5761,#182d46)" }
    ];
    if (shellState.isAdmin) toolsData.push({ name: "AI Clothing Studio", desc: "Generate Roblox clothing templates.", href: "./ai-clothing-studio", icon: "texture", tag: "AI Studio", tone: "linear-gradient(180deg,#574171,#2d2346)" });
    var manualOffset = 0;
    var offsetKey = "rblx-other-tools-offset";
    function updateShowcase(initial) {
      if (!showcaseViewport.isConnected) { window.clearInterval(timer); return; }
      try { manualOffset = Number(sessionStorage.getItem(offsetKey)) || 0; } catch (_error) {}
      var elapsed = Date.now();
      var slot = Math.floor(elapsed / SHOWCASE_INTERVAL_MS) % toolsData.length;
      var index = ((slot + manualOffset) % toolsData.length + toolsData.length) % toolsData.length;
      showcaseProgress.style.transform = "scaleX(" + (elapsed % SHOWCASE_INTERVAL_MS) / SHOWCASE_INTERVAL_MS + ")";
      if (initial || index !== activeToolIndex) {
        activeToolIndex = index;
        renderToolSlide();
        if (!initial && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) showcasePanel.animate?.([{ opacity: .45 }, { opacity: 1 }], 220);
      }
    }

    function renderToolSlide() {
      var tool = toolsData[activeToolIndex];
      updateToolBookmarkButton(slideBookmark, tool.href);
      slidePills.innerHTML = '';
      slideName.textContent = tool.name;
      slideDesc.textContent = tool.desc;
      slideGlyph.innerHTML = getSharedToolShowcaseIcon(tool.icon);
      slideTag.textContent = tool.tag;
      slideLogoPreview.style.background = tool.tone;
    }

    function goToTool(direction) {
      var index = (activeToolIndex + direction + toolsData.length) % toolsData.length;
      var slot = Math.floor(Date.now() / SHOWCASE_INTERVAL_MS) % toolsData.length;
      manualOffset = index - slot;
      try { sessionStorage.setItem(offsetKey, String(manualOffset)); } catch (_error) {}
      updateShowcase(false);
    }

    function showPlusGate() {
      if (plusGate) plusGate.classList.add("open");
      else window.location.href = "./subscriptions";
    }

    function hidePlusGate() {
      if (plusGate) plusGate.classList.remove("open");
    }

    async function openCurrentTool() {
      var tool = toolsData[activeToolIndex];
      if (!tool.plus) {
        window.location.href = tool.href;
        return;
      }
      if (shellState.currentUser && ["plus", "pro"].includes(String(shellState.currentUser.plan || "").toLowerCase())) {
        window.location.href = tool.href;
        return;
      }
      try {
        var state = await resolveUserState();
        if (state && ["plus", "pro"].includes(String(state.plan || "").toLowerCase())) {
          window.location.href = tool.href;
          return;
        }
      } catch (_error) {}
      showPlusGate();
    }

    prevTool.addEventListener("click", function () { goToTool(-1); });
    nextTool.addEventListener("click", function () { goToTool(1); });
    openTool.addEventListener("click", openCurrentTool);
    if (closeGate) closeGate.addEventListener("click", hidePlusGate);
    if (plusGate && plusGate.dataset.rblxPersistentGate !== "true") {
      plusGate.addEventListener("click", function (event) {
        if (event.target && event.target.id === "plusGate") hidePlusGate();
      });
    }
    showcaseProgress.style.width = "100%";
    showcaseProgress.style.transformOrigin = "left center";
    showcaseProgress.style.transition = "none";
    var timer = window.setInterval(updateShowcase, 100);
    updateShowcase(true);
  }

  function initSharedToolActivityFeed() {
    var currentPath = String(window.location.pathname || "/").replace(/\/+$/g, "").replace(/^\/+|\.html$/g, "");
    var supported = ["template-downloader", "template-background-changer", "ugc-downloader", "media-downloader", "audio-downloader", "animation-spoofer"];
    if (supported.indexOf(currentPath) === -1 || document.getElementById("rblxToolActivityFeed")) return;
    var showcase = document.querySelector("#rblxShellPage .showcase-card") || document.querySelector(".showcase-card");
    if (!showcase || !showcase.parentNode) return;

    var style = document.getElementById("rblxToolActivityFeedStyle");
    if (!style) {
      style = document.createElement("style");
      style.id = "rblxToolActivityFeedStyle";
      style.textContent = ".rblx-tool-activity-feed{margin:24px auto;max-width:1120px;padding:18px;border:1px solid color-mix(in srgb,var(--rblx-theme-accent,#77d9ff) 40%,rgba(255,255,255,.13));border-radius:18px;background:linear-gradient(145deg,var(--rblx-theme-surface,#111827),var(--rblx-theme-surface-2,#10101b));box-shadow:0 12px 28px rgba(0,0,0,.13)}.rblx-tool-activity-head{display:flex;align-items:end;justify-content:space-between;gap:12px;margin-bottom:14px}.rblx-tool-activity-head h2{margin:0;font-size:1.18rem}.rblx-tool-activity-head p{margin:0;color:#aeb8c9;font-size:.78rem}.rblx-tool-activity-grid{display:flex;gap:12px;overflow-x:auto;padding-bottom:2px;scrollbar-width:thin}.rblx-tool-activity-card{flex:0 0 calc((100% - 60px)/6);min-width:138px;min-height:142px;overflow:hidden;border:1px solid color-mix(in srgb,var(--rblx-theme-accent,#77d9ff) 34%,rgba(255,255,255,.13));border-radius:13px;background:linear-gradient(145deg,var(--rblx-theme-surface,#121827),var(--rblx-theme-surface-2,#101624))}.rblx-tool-activity-card:last-child{opacity:.72;transition:opacity .35s ease}.rblx-tool-activity-preview{height:78px;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;background:linear-gradient(145deg,color-mix(in srgb,var(--rblx-theme-accent,#77d9ff) 10%,var(--rblx-theme-surface,#263858)),var(--rblx-theme-surface-2,#151b2a))}.rblx-tool-activity-preview>img{width:100%;height:100%;object-fit:cover}.rblx-tool-activity-copy{padding:9px 10px 11px}.rblx-tool-activity-copy strong{display:block;font-size:.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rblx-tool-activity-copy time{display:block;margin-top:3px;color:#9fabc0;font-size:.74rem}.rblx-tool-activity-rig{width:44px;height:67px;position:relative}.rblx-tool-activity-rig:before{content:'';position:absolute;left:15px;top:0;width:15px;height:15px;border-radius:50%;background:#e9edf7}.rblx-tool-activity-rig i{position:absolute;background:var(--rblx-rig-texture,linear-gradient(135deg,#71caf4,#405bb3));border-radius:3px}.rblx-tool-activity-rig .torso{left:10px;top:17px;width:25px;height:27px}.rblx-tool-activity-rig .arm{top:19px;width:9px;height:26px}.rblx-tool-activity-rig .arm.left{left:0}.rblx-tool-activity-rig .arm.right{right:0}.rblx-tool-activity-rig .leg{top:45px;width:11px;height:22px;background:#d7dde9}.rblx-tool-activity-rig .leg.left{left:10px}.rblx-tool-activity-rig .leg.right{right:10px}.rblx-tool-activity-icon{font-size:2rem;filter:drop-shadow(0 4px 10px rgba(0,0,0,.35))}.rblx-tool-activity-audio{display:flex;align-items:center;gap:8px}.rblx-tool-activity-audio-icon{display:grid;place-items:center;width:25px;height:34px;color:var(--rblx-theme-accent-2,#77d9ff);font-size:21px;text-shadow:0 0 16px color-mix(in srgb,var(--rblx-theme-accent-2,#77d9ff) 52%,transparent)}.rblx-tool-activity-play{border:1px solid var(--rblx-theme-accent,#77d9ff);border-radius:50%;width:34px;height:34px;color:#fff;background:color-mix(in srgb,var(--rblx-theme-accent,#77d9ff) 24%,var(--rblx-theme-surface-2,#121827));cursor:pointer}.rblx-tool-activity-wave{letter-spacing:1px;color:var(--rblx-theme-accent,#77d9ff);font-size:1.1rem}.rblx-shell-ready #rblxShellPage input:not([type=checkbox]):not([type=radio]):not([type=range]),.rblx-shell-ready #rblxShellPage textarea,.rblx-shell-ready #rblxShellPage select{background:color-mix(in srgb,var(--rblx-theme-accent,#77d9ff) 10%,#111827)!important;border-color:color-mix(in srgb,var(--rblx-theme-accent,#77d9ff) 55%,#304767)!important;color:#f4f7ff}.rblx-shell-ready #rblxShellPage input::placeholder,.rblx-shell-ready #rblxShellPage textarea::placeholder{color:#aeb8c9!important}@media(max-width:760px){.rblx-tool-activity-head{align-items:flex-start;flex-direction:column}.rblx-tool-activity-card{flex-basis:150px}}";
      style.textContent += ".rblx-tool-activity-feed{margin-left:0;margin-right:0;max-width:none}";
      style.textContent += ".rblx-tool-activity-card{opacity:1!important;background:linear-gradient(145deg,var(--rblx-theme-surface,#182238),var(--rblx-theme-surface-2,#0d1423))!important}.rblx-tool-activity-card:nth-child(6){opacity:.72!important}.rblx-tool-activity-copy strong{white-space:normal;overflow:visible;text-overflow:clip;line-height:1.25}.rblx-tool-activity-preview{background:radial-gradient(circle at 50% 18%,color-mix(in srgb,var(--rblx-theme-accent-2,#77d9ff) 26%,transparent),transparent 58%),linear-gradient(145deg,var(--rblx-theme-surface,#182238),var(--rblx-theme-surface-2,#0d1423))!important}.rblx-tool-activity-rig{width:54px;height:72px;transform-style:preserve-3d;animation:rblxActivityRigTurn 5s ease-in-out infinite}.rblx-tool-activity-rig i{background-color:var(--rblx-theme-accent,#77d9ff)!important;background-image:var(--rblx-rig-texture,linear-gradient(135deg,var(--rblx-theme-accent,#77d9ff),var(--rblx-theme-accent-2,#9b8cff)))!important;background-position:center!important;background-size:180px 230px!important;box-shadow:inset 0 0 0 1px rgba(255,255,255,.14),0 4px 8px rgba(0,0,0,.24)}.rblx-tool-activity-rig .leg{background-image:linear-gradient(145deg,#e6ecf5,#8898ac)!important}@keyframes rblxActivityRigTurn{0%,100%{transform:perspective(160px) rotateY(-18deg) rotateX(3deg)}50%{transform:perspective(160px) rotateY(18deg) rotateX(-3deg)}}";
      style.textContent += ".rblx-tool-activity-preview>img{object-fit:contain!important;padding:3px}.rblx-tool-activity-actor{display:inline;padding:0;border:0;background:transparent;color:var(--rblx-theme-accent-2,#77d9ff);font:inherit;font-weight:inherit;cursor:pointer;text-decoration:none}.rblx-tool-activity-actor:hover,.rblx-tool-activity-actor:focus-visible{text-decoration:underline;outline:0}.rblx-tool-activity-roblox-link{display:inline-block;margin-top:6px;color:var(--rblx-theme-accent-2,#77d9ff);font-size:.69rem;font-weight:800;text-decoration:none}.rblx-tool-activity-roblox-link:hover,.rblx-tool-activity-roblox-link:focus-visible{text-decoration:underline;outline:0}";
      document.head.appendChild(style);
    }
    var panel = document.createElement("section");
    panel.id = "rblxToolActivityFeed";
    panel.className = "rblx-tool-activity-feed";
    panel.innerHTML = '<div class="rblx-tool-activity-head"><div><h2>Live creator activity</h2><p>Recent successful tool results</p></div><p>Updates automatically</p></div><div class="rblx-tool-activity-grid" aria-live="polite"></div>';
    showcase.parentNode.insertBefore(panel, showcase);
    var grid = panel.querySelector(".rblx-tool-activity-grid");
    var ACTIVITY_FEED_CACHE_KEY = "rblxtools_public_tool_activity_v1";
    var latest = readStorage(ACTIVITY_FEED_CACHE_KEY, []);
    if (!Array.isArray(latest)) latest = [];
    latest = latest.slice(0, 6);
    function cacheActivities(entries) {
      writeStorage(ACTIVITY_FEED_CACHE_KEY, Array.isArray(entries) ? entries.slice(0, 6) : []);
    }

    function relativeTime(value) {
      var seconds = Math.max(0, Math.floor((Date.now() - Number(value || Date.now())) / 1000));
      if (seconds < 60) return "just now";
      if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
      if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
      return Math.floor(seconds / 86400) + "d ago";
    }
    function buildPreview(entry) {
      var preview = entry.preview || {};
      var kind = String(preview.kind || "");
      if (!kind) {
        kind = entry.tool === "template-downloader" ? "clothing" : entry.tool === "background-changer" ? "background" : entry.tool === "audio-downloader" ? "audio" : entry.tool === "ugc-downloader" ? "ugc" : entry.tool === "animation-spoofer" ? "animation" : "media";
      }
      var holder = document.createElement("div");
      holder.className = "rblx-tool-activity-preview";
      if (kind === "clothing" && entry.assetId) {
        // Use the actual classic-shirt/pants texture, not a generated graphic
        // or a distorted miniature rig. This is also a view-only request, so
        // loading it cannot create another public activity entry.
        var template = document.createElement("img");
        template.src = "/template?id=" + encodeURIComponent(entry.assetId) + "&activityPreview=1";
        template.alt = "Roblox clothing template preview";
        template.loading = "eager";
        template.decoding = "async";
        template.fetchPriority = "high";
        template.style.objectFit = "contain";
        holder.appendChild(template);
      } else if (kind === "background" && preview.imageUrl) {
        var backgroundImage = document.createElement("img"); backgroundImage.src = preview.imageUrl; backgroundImage.alt = "Background changer result"; backgroundImage.loading = "eager"; backgroundImage.decoding = "async"; backgroundImage.fetchPriority = "high"; backgroundImage.style.objectFit = "contain"; holder.appendChild(backgroundImage);
      } else if (kind === "audio") {
        var wrap = document.createElement("div"); wrap.className = "rblx-tool-activity-audio";
        var audioIcon = document.createElement("span"); audioIcon.className = "rblx-tool-activity-audio-icon"; audioIcon.setAttribute("aria-hidden", "true"); audioIcon.textContent = "♪";
        var button = document.createElement("button"); button.type = "button"; button.className = "rblx-tool-activity-play"; button.textContent = "▶"; button.setAttribute("aria-label", "Play audio preview");
        var wave = document.createElement("span"); wave.className = "rblx-tool-activity-wave"; wave.textContent = "▂▅▇▅▂";
        if (entry.assetId) { var audio = new Audio("/audio?input=" + encodeURIComponent(entry.assetId) + "&stream=1"); audio.preload = "none"; button.addEventListener("click", function () { if (audio.paused) { audio.play().then(function(){button.textContent="❚❚";}).catch(function(){}); } else { audio.pause(); } }); audio.addEventListener("pause", function(){button.textContent="▶";}); }
        wrap.appendChild(audioIcon); wrap.appendChild(button); wrap.appendChild(wave); holder.appendChild(wrap);
      } else if ((kind === "ugc" || kind === "media" || kind === "animation") && entry.assetId) {
        // The activity record keeps Roblox's real CDN thumbnail. Prefer it over
        // our proxy: it works on every tool page and does not depend on the
        // browser reaching a separately restarted Node route.
        var savedCatalogImage = String(preview.imageUrl || "").trim();
        var catalogImage = document.createElement("img");
        catalogImage.src = savedCatalogImage || "/tool-activity-thumbnail/" + encodeURIComponent(entry.assetId);
        catalogImage.alt = (entry.label || "Roblox") + " catalog preview";
        catalogImage.loading = "eager";
        catalogImage.decoding = "async";
        catalogImage.fetchPriority = "high";
        catalogImage.addEventListener("error", function () {
          if (catalogImage.dataset.triedActivityProxy !== "1" && savedCatalogImage) {
            catalogImage.dataset.triedActivityProxy = "1";
            catalogImage.src = "/tool-activity-thumbnail/" + encodeURIComponent(entry.assetId);
            return;
          }
          // Never leave a broken-image icon or alt text behind when Roblox has
          // temporarily not finished its thumbnail. A clear UGC placeholder is
          // preferable, and the card refresh will retry the real thumbnail.
          catalogImage.remove();
          var icon = document.createElement("span");
          icon.className = "rblx-tool-activity-icon";
          icon.textContent = kind === "ugc" ? "◈" : kind === "animation" ? "♙" : "◉";
          holder.appendChild(icon);
        });
        holder.appendChild(catalogImage);
      } else if (preview.imageUrl) {
        var image = document.createElement("img"); image.src = preview.imageUrl; image.alt = (entry.label || "Tool") + " result preview"; image.loading = "eager"; image.decoding = "async"; image.fetchPriority = "high"; holder.appendChild(image);
      } else {
        var icon = document.createElement("span"); icon.className = "rblx-tool-activity-icon"; icon.textContent = kind === "ugc" ? "◈" : kind === "animation" ? "♙" : "◉"; holder.appendChild(icon);
      }
      return holder;
    }
    function buildActivityCard(entry) {
      var card = document.createElement("article");
      card.className = "rblx-tool-activity-card";
      card.dataset.activityId = String(entry.id || "");
      card.appendChild(buildPreview(entry));
      var copy = document.createElement("div"); copy.className = "rblx-tool-activity-copy";
      var title = document.createElement("strong");
      var actorName = String(entry.actorName || "Guest");
      var actorUserId = String(entry.actorUserId || "");
      if (actorUserId && window.RBLXToolsProfile && window.RBLXToolsMembers) {
        var actor = document.createElement("button");
        actor.type = "button";
        actor.className = "rblx-tool-activity-actor";
        actor.textContent = actorName;
        var profile = { userId: actorUserId, displayName: actorName, plan: "free" };
        actor.addEventListener("mouseenter", function (event) { window.RBLXToolsProfile.preview(profile, event); });
        actor.addEventListener("mouseleave", function () { window.RBLXToolsProfile.hidePreview(); });
        actor.addEventListener("focus", function () { window.RBLXToolsProfile.preview(profile, actor); });
        actor.addEventListener("blur", function () { window.RBLXToolsProfile.hidePreview(); });
        actor.addEventListener("click", function () { window.RBLXToolsMembers.open(actorUserId); });
        title.appendChild(actor);
        title.appendChild(document.createTextNode(" used " + (entry.label || "a tool")));
      } else {
        title.textContent = actorName + " used " + (entry.label || "a tool");
      }
      var time = document.createElement("time"); time.dataset.createdAt = String(entry.createdAt || Date.now()); time.textContent = relativeTime(entry.createdAt);
      copy.appendChild(title); copy.appendChild(time);
      if (entry.assetId) {
        var robloxLink = document.createElement("a");
        robloxLink.className = "rblx-tool-activity-roblox-link";
        // Catalog assets belong on the public Roblox catalog; audio is the one
        // tool that is managed through Creator Store instead.
        robloxLink.href = entry.tool === "audio-downloader"
          ? "https://create.roblox.com/store/asset/" + encodeURIComponent(entry.assetId)
          : "https://www.roblox.com/catalog/" + encodeURIComponent(entry.assetId);
        robloxLink.target = "_blank";
        robloxLink.rel = "noopener noreferrer";
        robloxLink.textContent = "View in Roblox ↗";
        copy.appendChild(robloxLink);
      }
      card.appendChild(copy);
      return card;
    }
    function render(entries) {
      latest = Array.isArray(entries) ? entries.slice(0, 6) : [];
      cacheActivities(latest);
      var existingCards = Object.create(null);
      Array.prototype.forEach.call(grid.children, function (card) { if (card.dataset.activityId) existingCards[card.dataset.activityId] = card; });
      var fragment = document.createDocumentFragment();
      latest.forEach(function (entry) {
        var id = String(entry.id || "");
        var card = id && existingCards[id] ? existingCards[id] : buildActivityCard(entry);
        fragment.appendChild(card);
      });
      grid.replaceChildren(fragment);
    }
    function refresh() { fetch("/api/tool-activity-feed", { credentials: "same-origin", cache: "no-store" }).then(function(response){ return response.ok ? response.json() : null; }).then(function(payload){ if (payload && Array.isArray(payload.activities)) render(payload.activities); }).catch(function(){}); }
    window.setInterval(function(){ panel.querySelectorAll("time[data-created-at]").forEach(function(time){ time.textContent = relativeTime(time.dataset.createdAt); }); }, 1000);
    render(latest); window.setInterval(refresh, 15000); refresh();
    window.addEventListener("rblxtools-tool-use", function(event) {
      var detail = event && event.detail || {}; if (!detail.tool) return;
      render([{
        id: "pending-" + Date.now(), tool: detail.tool,
        label: detail.tool === "template-downloader" ? "Clothing" : detail.tool === "background-changer" ? "Background Changer" : detail.tool === "ugc-downloader" ? "UGC" : detail.tool === "media-downloader" ? "Media" : detail.tool === "audio-downloader" ? "Audio" : "Animations",
        actorName: getCurrentActivityActorName(), actorUserId: shellState.currentUser && shellState.currentUser.userId || "", assetId: detail.assetId || "", preview: detail.preview || {}, createdAt: Date.now()
      }].concat(latest).slice(0, 6));
      // Every successful tool event is recorded here as well as by any server
      // endpoint. The server safely de-duplicates these entries, while this
      // guarantees Media, Audio, Animation, UGC, and client-only tools retain
      // the exact asset ID and preview required by the public activity card.
      var headers = { "Content-Type": "application/json" }; var token = window.RBLXToolsAuth && window.RBLXToolsAuth.getSessionToken ? window.RBLXToolsAuth.getSessionToken() : ""; if (token) { headers.Authorization = "Bearer " + token; headers["X-RBLXTools-Session"] = token; }
      if (detail.tool === "background-changer" && window.crypto?.randomUUID) detail.requestId = window.crypto.randomUUID();
      fetch("/tool-activity", { method: "POST", credentials: "same-origin", headers: headers, body: JSON.stringify(detail) }).then(function(){ refresh(); }).catch(function(){});
    });
  }

  function setFaqItemOpenState(item, isOpen) {
    if (!item) return;
    item.classList.toggle("open", Boolean(isOpen));
    var button = item.querySelector(".faq-q");
    if (button) {
      button.setAttribute("aria-expanded", isOpen ? "true" : "false");
    }
  }

  function normalizeFaqWrap(wrap) {
    if (!wrap) return;
    var items = Array.prototype.slice.call(wrap.querySelectorAll(".faq-item"));
    items.forEach(function (item) {
      setFaqItemOpenState(item, false);
    });
  }

  function initFaqAccordions() {
    if (document.body.hasAttribute("data-rblx-faq-bound")) return;
    document.body.setAttribute("data-rblx-faq-bound", "true");

    document.querySelectorAll(".faq-wrap").forEach(normalizeFaqWrap);

    document.addEventListener("click", function (event) {
      var button = event.target && event.target.closest ? event.target.closest(".faq-q") : null;
      if (!button) return;

      var item = button.closest(".faq-item");
      var wrap = button.closest(".faq-wrap");
      if (!item || !wrap) return;

      var shouldOpen = !item.classList.contains("open");
      wrap.querySelectorAll(".faq-item.open").forEach(function (openItem) {
        setFaqItemOpenState(openItem, false);
      });
      setFaqItemOpenState(item, shouldOpen);
    });
  }

  function getToolStatsLabel(element, index) {
    var labels = {
      activeAssetId: "Asset ID",
      activeTemplateId: "Template ID",
      idPill: "Animation ID",
      playablePill: "Playable ID",
      typePill: "Asset type",
      countPill: "Selection",
      audioPreviewTitle: "Audio title",
      audioPreviewFile: "Audio file",
      audioPreviewCounter: "Selection",
      previewModePill: "Preview type",
      activeItemTitle: "Media title",
      previewCounter: "Selection"
    };
    return labels[element.id] || element.getAttribute("data-stat-label") || "Property " + (index + 1);
  }

  function appendToolStat(grid, label, value) {
    if (!value) return;
    var stat = document.createElement("div");
    stat.className = "rblx-tool-stat";
    var statLabel = document.createElement("span");
    statLabel.textContent = label;
    var statValue = document.createElement("strong");
    statValue.textContent = value;
    stat.appendChild(statLabel);
    stat.appendChild(statValue);
    grid.appendChild(stat);
  }

  function getActiveToolAssetId(row) {
    var candidates = [];
    ["#robloxId", "#ugcId", "#mediaInput", "#audioInput", "#animationAssetId", "#activeAssetId", "#activeTemplateId"].forEach(function (selector) {
      var element = document.querySelector(selector);
      if (element) candidates.push(element.value || element.textContent || "");
    });
    if (row) candidates.push(row.textContent || "");
    for (var index = 0; index < candidates.length; index += 1) {
      var match = String(candidates[index] || "").match(/\b(\d{4,30})\b/);
      if (match) return match[1];
    }
    return "";
  }

  function formatCatalogDate(value) {
    var timestamp = Date.parse(String(value || ""));
    return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : "";
  }

  function loadRobloxCatalogStats(grid, assetId) {
    if (!assetId || !grid) return;
    var loading = document.createElement("div");
    loading.className = "rblx-tool-stat";
    loading.textContent = "Loading Roblox catalog details…";
    grid.appendChild(loading);

    fetch("/api/asset-stats?id=" + encodeURIComponent(assetId), { credentials: "same-origin" })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (details) {
        loading.remove();
        if (!details || !details.ok) return;
        appendToolStat(grid, "Catalog name", details.name);
        appendToolStat(grid, "Asset type", details.assetType);
        appendToolStat(grid, "Creator", details.creatorName);
        appendToolStat(grid, "Creator type", details.creatorType);
        appendToolStat(grid, "Creator ID", details.creatorId);
        appendToolStat(grid, "Created", formatCatalogDate(details.created));
        appendToolStat(grid, "Last updated", formatCatalogDate(details.updated));
        if (Number.isFinite(details.sales)) appendToolStat(grid, "Sales", Number(details.sales).toLocaleString());
        if (Number.isFinite(details.price)) appendToolStat(grid, "Price", Number(details.price).toLocaleString() + " Robux");
        if (typeof details.isForSale === "boolean") appendToolStat(grid, "For sale", details.isForSale ? "Yes" : "No");
        appendToolStat(grid, "Product ID", details.productId);
        appendToolStat(grid, "Roblox catalog", details.catalogUrl);
      })
      .catch(function () { loading.remove(); });
  }

  function renderToolStats(panel, row) {
    panel.replaceChildren();
    var heading = document.createElement("h4");
    heading.textContent = "Asset stats for nerds";
    var grid = document.createElement("div");
    grid.className = "rblx-tool-stats-grid";
    var assetId = getActiveToolAssetId(row);
    appendToolStat(grid, "Roblox asset ID", assetId);
    Array.prototype.slice.call(row.querySelectorAll(".metaPill, .rblx-meta-pill")).forEach(function (pill, index) {
      appendToolStat(grid, getToolStatsLabel(pill, index), String(pill.textContent || "").trim());
    });
    var image = document.querySelector("#activeTemplateImage, #activePreviewImage, #thumbnailImage, #templatePreview, #previewImage");
    if (image && image.src) {
      appendToolStat(grid, "Preview image", image.currentSrc || image.src);
      if (image.naturalWidth && image.naturalHeight) appendToolStat(grid, "Image resolution", image.naturalWidth + " × " + image.naturalHeight);
    }
    var audio = document.getElementById("audioPreviewPlayer");
    if (audio && audio.src) {
      appendToolStat(grid, "Audio source", audio.currentSrc || audio.src);
      if (Number.isFinite(audio.duration)) appendToolStat(grid, "Duration", audio.duration.toFixed(1) + " seconds");
    }
    appendToolStat(grid, "Tool page", document.title || window.location.pathname);
    panel.appendChild(heading);
    panel.appendChild(grid);
    loadRobloxCatalogStats(grid, assetId);
  }

  function initSharedToolStats() {
    var pageHost = document.getElementById("rblxShellPage");
    if (!pageHost) return;
    function installStatsControls() {
      Array.prototype.slice.call(pageHost.querySelectorAll("#metaRow, .rblx-meta-row")).forEach(function (row) {
        if (!row.querySelector(".metaPill, .rblx-meta-pill")) return;
        row.classList.add("rblx-tool-meta-hidden");
        var actionRow = row.parentNode && row.parentNode.querySelector ? row.parentNode.querySelector("#actionRow, .rblx-result-actions") : null;
        /* The control belongs in the action row, not the hidden metadata row.
           Looking in the wrong container made each observer update create a
           fresh button, which eventually overwhelmed the result panel. */
        var existingToggle = (actionRow && actionRow.querySelector("#statsForNerdsBtn, .rblx-tool-stats-toggle")) || row.querySelector("#statsForNerdsBtn, .rblx-tool-stats-toggle");
        if (existingToggle) {
          if (actionRow && existingToggle.parentNode !== actionRow) actionRow.appendChild(existingToggle);
          if (actionRow) {
            Array.prototype.slice.call(actionRow.querySelectorAll(".rblx-tool-stats-toggle")).forEach(function (toggle) {
              if (toggle !== existingToggle) toggle.remove();
            });
          }
          return;
        }
        var toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "rblx-tool-stats-toggle";
        toggle.textContent = "Stats for Nerds";
        toggle.setAttribute("aria-expanded", "false");
        var panel = document.createElement("section");
        panel.className = "rblx-tool-stats-panel";
        panel.setAttribute("aria-live", "polite");
        toggle.addEventListener("click", function () {
          var isOpen = panel.classList.toggle("is-open");
          toggle.setAttribute("aria-expanded", String(isOpen));
          if (isOpen) renderToolStats(panel, row);
        });
        if (actionRow) actionRow.appendChild(toggle);
        else row.appendChild(toggle);
        row.insertAdjacentElement("afterend", panel);
      });
    }
    installStatsControls();
    var queued = false;
    var observer = new MutationObserver(function () {
      if (queued) return;
      queued = true;
      window.setTimeout(function () {
        queued = false;
        installStatsControls();
      }, 0);
    });
    observer.observe(pageHost, { childList: true, subtree: true });
  }

  function decorateMembershipText(root) {
    if (!root || !document.createTreeWalker) return;
    var matcher = /\b(plus|pro)\b/gi;
    var ignoredSelector = ".rblx-plus-word, .rblx-pro-word, .rblx-shell-gate-plus, .rblx-shell-gate-pro, .gate-plus, .gate-pro, .rblx-membership-promo-included, .rblx-no-membership-text-treatment, script, style, textarea, select, option, input, pre, code";
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (!matcher.test(node.nodeValue || "")) return NodeFilter.FILTER_REJECT;
        matcher.lastIndex = 0;
        var parent = node.parentElement;
        return parent && !parent.closest(ignoredSelector)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      }
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var value = node.nodeValue;
      matcher.lastIndex = 0;
      var match;
      var cursor = 0;
      var fragment = document.createDocumentFragment();
      while ((match = matcher.exec(value))) {
        if (match.index > cursor) fragment.appendChild(document.createTextNode(value.slice(cursor, match.index)));
        var word = document.createElement("span");
        word.className = match[0].toLowerCase() === "pro" ? "rblx-pro-word" : "rblx-plus-word";
        word.textContent = match[0];
        fragment.appendChild(word);
        cursor = match.index + match[0].length;
      }
      if (cursor < value.length) fragment.appendChild(document.createTextNode(value.slice(cursor)));
      if (node.parentNode) node.parentNode.replaceChild(fragment, node);
    });
  }

  function initMembershipTextTreatment() {
    decorateMembershipText(document.body);
    var observer = new MutationObserver(function (records) {
      records.forEach(function (record) {
        Array.prototype.forEach.call(record.addedNodes, function (node) {
          if (node.nodeType === 3) decorateMembershipText(node.parentNode);
          else if (node.nodeType === 1 && !node.classList.contains("rblx-plus-word") && !node.classList.contains("rblx-pro-word")) decorateMembershipText(node);
        });
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function buildMembershipPromoMarkup(plan, actionLabel, showBoxAd) {
    var isPro = plan === "pro";
    var floatingMark = isPro ? "&#128736;" : "+";
    var config = isPro ? {
      price: "$5.00",
      subtitle: "Monthly membership",
      title: "Pro",
      action: actionLabel || "Try Now",
      generalPerks: ["Includes All Plus Benefits", licenseIcon + "Discord Bot License <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Your Discord bot license lets you use the bot on your server without a time limit while your Pro membership is active.\" aria-label=\"More information about the Discord Bot License\" tabindex=\"0\">!</span>", "Bulk Downloads (5-10) <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Download or process up to 10 supported IDs together in one batch, depending on the tool.\" aria-label=\"More information about Pro bulk downloads\" tabindex=\"0\">!</span>", "Custom Chat Tag", "2× XP Multiplier <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Earn double the usual XP from eligible RBLXTools activity, including AI generations, tool use, and purchases.\" aria-label=\"More information about the Pro XP multiplier\" tabindex=\"0\">!</span>", "2× Daily Reward Multiplier <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Your daily streak rewards earn double XP, RBLX Points, and AI Tokens.\" aria-label=\"More information about the Pro daily reward multiplier\" tabindex=\"0\">!</span>"],
      aiPerks: ["200 AI Credits Every Month", "30 Savable Thumbnail Generations (+27)", "18 Savable AI UGC Slots (+15)", "6 AI Thumbnail References <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Add up to six images as visual references when creating an AI thumbnail, giving the generator more direction.\" aria-label=\"More information about thumbnail references\" tabindex=\"0\">!</span>", "All Thumbnail Aspect Ratios", "4K AI Thumbnail Quality", "8K Source Textures in UGC AI (Game Assets)", "UGC AI PBR Texture Enhancements <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Adds material-style texture details such as surface depth, shine, and roughness to supported AI UGC texture work.\" aria-label=\"More information about PBR texture enhancements\" tabindex=\"0\">!</span>", "20% Off Your AI Generations"]
    } : {
      price: "$1.00",
      subtitle: "Monthly membership",
      title: "Plus",
      action: actionLabel || "Try Now",
      generalPerks: ["Chat Tag Cosmetic", "Animation Tool", "Custom affiliate code <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Create your own code to share RBLXTools and receive credit for eligible purchases made through it.\" aria-label=\"More information about custom affiliate codes\" tabindex=\"0\">!</span>", "Bulk Downloads (1-5) <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"A batch of up to 5 downloads counts as one tool use.\" aria-label=\"More information about bulk downloads\" tabindex=\"0\">!</span>", "1.5× XP Multiplier <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Earn 1.5 times the usual XP from eligible RBLXTools activity, including AI generations, tool use, and purchases.\" aria-label=\"More information about the Plus XP multiplier\" tabindex=\"0\">!</span>", "1.5× Daily Reward Multiplier <span class=\"perk-info rblx-membership-promo-info\" data-rblx-info-tooltip=\"Your daily streak rewards earn 1.5 times the normal XP, RBLX Points, and AI Tokens.\" aria-label=\"More information about the Plus daily reward multiplier\" tabindex=\"0\">!</span>"],
      aiPerks: ["30 Tokens Every Month", "10 Savable Thumbnail Generations", "8 Savable AI UGC Slots (+5)", "4K Textures in UGC AI (Game Assets)", "1440p AI Thumbnail Quality", "10% Off Your AI Generations"]
    };
    return [
      '<div class="rblx-membership-promo-floaters ' + (isPro ? 'is-pro' : 'is-plus') + '" aria-hidden="true"><span>' + floatingMark + '</span><span>' + floatingMark + '</span><span>' + floatingMark + '</span><span>' + floatingMark + '</span><span>' + floatingMark + '</span><span>' + floatingMark + '</span></div>',
      '<h3 class="rblx-membership-promo-title">' + config.title + '</h3>',
      '<div class="rblx-membership-promo-price-box"><span class="rblx-membership-promo-price">' + config.price + '</span><small>' + config.subtitle + '</small></div>',
      '<div class="rblx-membership-promo-perks"><div class="rblx-membership-promo-section">General benefits</div>' + config.generalPerks.map(function (perk) { return perk === "Includes All Plus Benefits" ? '<span class="rblx-membership-promo-included"><b>+</b>Includes All Plus Benefits</span>' : '<span>' + (perk.startsWith(licenseIcon) ? '' : '<b>+</b>') + perk + '</span>'; }).join("") + '<div class="rblx-membership-promo-section">AI benefits</div>' + config.aiPerks.map(function (perk) { return '<span><b>+</b>' + perk + '</span>'; }).join("") + '</div>',
      showBoxAd ? '<div class="rblx-token-promo-ad" data-rblx-promo-box-ad><span>Advertisement</span></div>' : '',
      '<div class="rblx-membership-promo-footer"><div class="rblx-membership-promo-nav"><button type="button" class="rblx-membership-promo-arrow" data-membership-promo-prev aria-label="Show previous membership plan"></button><div class="rblx-membership-promo-progress" aria-label="Membership plan rotation timer"><span></span></div><button type="button" class="rblx-membership-promo-arrow" data-membership-promo-next aria-label="Show next membership plan"></button></div><a class="rblx-membership-promo-action" href="./subscriptions">' + config.action + '</a></div>'
    ].join("");
  }

  function buildAiTokenPromoMarkup(tokenPack) {
    return [
      '<div class="rblx-token-promo-kicker">AI Generation Tokens</div>',
      '<h3 class="rblx-token-promo-title">Keep creating<br><span>without waiting</span></h3>',
      '<p class="rblx-token-promo-copy">Power RBLXTools AI features with a token pack whenever you need more generations.</p>',
      '<div class="rblx-token-promo-pack"><div class="rblx-token-promo-coin">AI</div><strong>' + tokenPack.tokens + ' Tokens</strong><span>AI generation credits</span><b>' + tokenPack.price + '</b><small>' + tokenPack.note + '</small></div>',
      '',
      '<div class="rblx-membership-promo-footer"><div class="rblx-membership-promo-nav"><button type="button" class="rblx-membership-promo-arrow" data-membership-promo-prev aria-label="Show previous offer"></button><div class="rblx-membership-promo-progress" aria-label="Offer rotation timer"><span></span></div><button type="button" class="rblx-membership-promo-arrow" data-membership-promo-next aria-label="Show next offer"></button></div><a class="rblx-membership-promo-action" href="./ai-tokens">Buy tokens</a></div>'
    ].join("");
  }

  function mountAiTokenPromoAd(promo) {
    var host = promo.querySelector("[data-rblx-promo-box-ad]");
    if (!host || !shouldShowMemberAds()) return;

    mountBoxAd(host);
  }

  function mountBoxAd(host) {
    if (!host || !shouldShowMemberAds() || host.dataset.rblxBoxAdMounted === "true") return;
    mountAdsterraBanner(host, ADSTERRA_DISPLAY_UNITS.box, "rblxBoxAdMounted");
  }

  function mountDesktopShellBoxAds() {
    if (!shouldShowMemberAds() || !window.matchMedia("(min-width: 1180px)").matches) return;
    Array.prototype.forEach.call(document.querySelectorAll("[data-rblx-shell-box-ad]"), mountBoxAd);
  }

  function mountVerticalAd(host) {
    if (!host || !shouldShowMemberAds() || host.dataset.rblxVerticalAdMounted === "true") return;
    mountAdsterraBanner(host, ADSTERRA_DISPLAY_UNITS.skyscraper, "rblxVerticalAdMounted");
  }

  // Full-screen features can be added after the shared shell initializes.
  // They use this helper to mount the same standard, membership-aware unit.
  window.RBLXToolsAds = window.RBLXToolsAds || {};
  window.RBLXToolsAds.mountHorizontalAds = function (root) {
    if (!root || !shouldShowMemberAds()) return;
    Array.prototype.forEach.call(root.querySelectorAll("[data-rblx-horizontal-ad-slot]"), function (slot) {
      mountAdsterraBanner(slot, ADSTERRA_DISPLAY_UNITS.horizontal, "rblxHorizontalAdMounted");
    });
  };
  window.RBLXToolsAds.mountVerticalAds = function (root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll("[data-rblx-vertical-ad]"), mountVerticalAd);
  };

  function mountModalVerticalAds(overlay) {
    if (!overlay || !shouldShowMemberAds() || !window.matchMedia("(min-width: 1280px) and (min-height: 820px)").matches) return;
    Array.prototype.forEach.call(overlay.querySelectorAll("[data-rblx-modal-ad]"), mountVerticalAd);
  }

  function mountDesktopVerticalAds() {
    if (!shouldShowMemberAds() || !window.matchMedia("(min-width: 1180px)").matches) return;
    Array.prototype.forEach.call(document.querySelectorAll("[data-rblx-vertical-ad]"), mountVerticalAd);
  }

  function createShellSidebarAd(id) {
    var host = document.createElement("section");
    host.id = id;
    host.className = "rblx-shell-sidebar-ad";
    host.setAttribute("data-rblx-shell-box-ad", "");
    host.setAttribute("aria-label", "Advertisement");
    host.innerHTML = '<span>Advertisement</span>';
    return host;
  }

  function initShellSidebarAds() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initShellSidebarAds, { once: true });
      return;
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-rblx-mobile-banner-ad] .rblx-home-mobile-banner-ad-slot"), mountMobileBannerAd);
    if (!shouldShowMemberAds() || !window.matchMedia("(min-width: 1180px)").matches) return;

    var leftFoot = document.querySelector(".rblx-shell-left-foot");
    if (leftFoot && leftFoot.parentNode && !document.getElementById("rblxShellNavigationAd")) {
      var navigationAd = createShellSidebarAd("rblxShellNavigationAd");
      leftFoot.parentNode.insertBefore(navigationAd, leftFoot);
      mountBoxAd(navigationAd);
    }

    var chatBottom = document.getElementById("rblxShellChatBottom");
    if (chatBottom && chatBottom.parentNode && !document.getElementById("rblxShellLiveChatAd")) {
      var liveChatAd = createShellSidebarAd("rblxShellLiveChatAd");
      chatBottom.insertAdjacentElement("afterend", liveChatAd);
      mountBoxAd(liveChatAd);
    }
  }

  function initMembershipPromoRotation() {
    var selector = ".plus-promo, body.rblx-home-page .home-grid-top > .plus-card";
    Array.prototype.slice.call(document.querySelectorAll(selector)).forEach(function (promo) {
      if (promo.dataset.rblxPromoRotationBound === "true") return;
      promo.dataset.rblxPromoRotationBound = "true";
      var timerId = null;
      var activePlan = (shellState.currentUser && shellState.currentUser.plan) || "free";
      var offerIndex = 0;
      var rotationKey = "rblxtools_membership_promo_started:" + activePlan;
      var tokenPacks = [
        { tokens: 200, price: "$3.79", note: "Great for a quick project" },
        { tokens: 450, price: "$5.99", note: "More room to experiment" },
        { tokens: 1300, price: "$14.49", note: "Built for active creators" },
        { tokens: 2450, price: "$24.99", note: "Stock up for bigger ideas" },
        { tokens: 5000, price: "$47.99", note: "Best value · Save 49%" }
      ];

      function getOffers() {
        if (document.body.classList.contains("rblx-home-page")) return [{ type: "plan", plan: "plus" }, { type: "plan", plan: "pro" }];
        if (activePlan === "pro") return tokenPacks.map(function (pack) { return { type: "token", pack: pack }; });
        if (activePlan === "plus") return [{ type: "plan", plan: "pro" }].concat(tokenPacks.map(function (pack) { return { type: "token", pack: pack }; }));
        return [{ type: "plan", plan: "plus" }, { type: "plan", plan: "pro" }];
      }

      function getOfferDuration(offer) {
        return offer && offer.type === "token" ? 6500 : 30000;
      }

      function getSavedRotationStart() {
        var start = 0;
        try { start = Number(sessionStorage.getItem(rotationKey)) || 0; } catch (_error) {}
        if (!start || start > Date.now()) {
          start = Date.now();
          try { sessionStorage.setItem(rotationKey, String(start)); } catch (_error) {}
        }
        return start;
      }

      function getRotationSnapshot(offers) {
        var total = offers.reduce(function (sum, offer) { return sum + getOfferDuration(offer); }, 0);
        var elapsed = total ? (Date.now() - getSavedRotationStart()) % total : 0;
        for (var index = 0; index < offers.length; index += 1) {
          var duration = getOfferDuration(offers[index]);
          if (elapsed < duration) return { index: index, elapsed: elapsed };
          elapsed -= duration;
        }
        return { index: 0, elapsed: 0 };
      }

      function render(nextIndex, elapsedInOffer) {
        var offers = getOffers();
        offerIndex = (nextIndex + offers.length) % offers.length;
        var offer = offers[offerIndex];
        var elapsed = Math.max(0, Math.min(getOfferDuration(offer) - 1, Number(elapsedInOffer) || 0));
        if (timerId) window.clearTimeout(timerId);
        promo.classList.toggle("rblx-pro-promo", offer.type === "plan" && offer.plan === "pro");
        promo.classList.toggle("rblx-token-promo", offer.type === "token");
        if (promo.parentElement) promo.parentElement.classList.toggle("rblx-token-promo-card", offer.type === "token");
        var showPromoBoxAd = shouldShowMemberAds() && !document.body.classList.contains("rblx-home-page") && !document.body.classList.contains("rblx-subscription-store") && !document.body.classList.contains("rblx-token-store-page");
        promo.innerHTML = offer.type === "token"
          ? buildAiTokenPromoMarkup(offer.pack)
          : buildMembershipPromoMarkup(offer.plan, document.body.classList.contains("rblx-home-page") ? "View" : "Try Now", showPromoBoxAd);
        promo.setAttribute("data-rblx-promo-ready", "");
        if (showPromoBoxAd) mountAiTokenPromoAd(promo);

        var progress = promo.querySelector(".rblx-membership-promo-progress span");
        var duration = getOfferDuration(offer);
        if (progress) {
          progress.style.animation = "none";
          window.requestAnimationFrame(function () {
            progress.style.animation = "membershipPromoTimer " + duration + "ms linear forwards";
            progress.style.animationDelay = "-" + elapsed + "ms";
          });
        }
        Array.prototype.forEach.call(promo.querySelectorAll("[data-membership-promo-prev], [data-membership-promo-next]"), function (button) {
          button.addEventListener("click", function () {
            try { sessionStorage.setItem(rotationKey, String(Date.now())); } catch (_error) {}
            render(offerIndex + (button.hasAttribute("data-membership-promo-prev") ? -1 : 1), 0);
          });
        });
        timerId = window.setTimeout(function () {
          render(offerIndex + 1, 0);
        }, duration - elapsed);
      }

      promo._rblxSetMembershipPromoPlan = function (nextPlan) {
        var normalizedPlan = nextPlan === "pro" ? "pro" : nextPlan === "plus" ? "plus" : "free";
        if (normalizedPlan === activePlan) return;
        activePlan = normalizedPlan;
        rotationKey = "rblxtools_membership_promo_started:" + activePlan;
        try { sessionStorage.setItem(rotationKey, String(Date.now())); } catch (_error) {}
        render(0, 0);
      };
      var snapshot = getRotationSnapshot(getOffers());
      render(snapshot.index, snapshot.elapsed);
    });
  }

  function initSidebarPlanRotation() {
    var rotator = document.getElementById("rblxShellPlanRotator");
    if (!rotator) return;
    function sync() {
      var now = Date.now();
      var activePlan = Math.floor(now / 30000) % 2 === 0 ? "pro" : "plus";
      var progress = ((now % 30000) / 30000) * 100;
      rotator.dataset.activePlan = activePlan;
      Array.prototype.forEach.call(rotator.querySelectorAll("[data-rblx-plan-slide]"), function (slide) {
        slide.classList.toggle("is-active", slide.getAttribute("data-rblx-plan-slide") === activePlan);
        var timer = slide.querySelector(".rblx-shell-plan-timer b");
        if (timer) timer.style.width = progress.toFixed(2) + "%";
      });
    }
    sync();
    window.setInterval(sync, 1000);
  }

  function removePageFaqs(pageHost) {
    if (!pageHost) return;
    var sections = Array.prototype.slice.call(pageHost.querySelectorAll("section"));
    sections.forEach(function (section) {
      var heading = section.querySelector("h1, h2, h3");
      var hasFaqContent = section.matches(".faq-wrap, .faq-card, .faq-section") ||
        Boolean(section.querySelector(".faq-wrap, .faq-card, .faq-section, #rblx-hub-faq")) ||
        Boolean(heading && /\b(faqs?|frequently asked questions)\b/i.test(String(heading.textContent || "")));
      if (hasFaqContent) section.remove();
    });

    Array.prototype.slice.call(pageHost.querySelectorAll(".faq-wrap, .faq-card, .faq-section")).forEach(function (faq) {
      var section = faq.closest("section");
      (section || faq).remove();
    });

    Array.prototype.slice.call(pageHost.querySelectorAll("#rblx-hub-faq")).forEach(function (faq) {
      var card = faq.closest(".calc-side-card");
      (card || faq).remove();
    });
  }

  function getRewardValueLabel(reward) {
    var amount = Math.max(0, Number(reward && reward.amount) || 0);
    if (reward && reward.rewardType === "tokens") return amount + " AI tokens have been added to your balance.";
    return "You have been granted " + (reward && reward.rewardType === "pro" ? "Pro" : "Plus") + " for " + amount + " days.";
  }

  function getRewardFeedbackNodes() {
    return {
      panel: document.getElementById("rblxShellRewardFeedback"),
      stars: document.getElementById("rblxShellRewardStars"),
      title: document.getElementById("rblxShellRewardFeedbackTitle"),
      body: document.getElementById("rblxShellRewardFeedbackBody"),
      status: document.getElementById("rblxShellRewardFeedbackStatus"),
      submit: document.getElementById("rblxShellRewardFeedbackSubmit"),
      thanks: document.getElementById("rblxShellRewardFeedbackThanks")
    };
  }

  function setRewardFeedbackRating(stars, rating, previewRating) {
    if (!stars) return;
    var selected = Math.max(0, Math.min(5, Number(rating) || 0));
    var preview = Math.max(0, Math.min(5, Number(previewRating) || selected));
    stars.dataset.rating = String(selected);
    Array.prototype.forEach.call(stars.querySelectorAll("[data-reward-rating]"), function (button) {
      var value = Number(button.getAttribute("data-reward-rating")) || 0;
      button.classList.toggle("is-selected", value === selected);
      button.classList.toggle("is-preview", value <= preview);
      button.setAttribute("aria-checked", value === selected ? "true" : "false");
    });
  }

  function resetRewardFeedback() {
    var nodes = getRewardFeedbackNodes();
    if (!nodes.panel) return;
    nodes.panel.hidden = true;
    if (nodes.thanks) nodes.thanks.hidden = true;
    if (nodes.title) nodes.title.value = "";
    if (nodes.body) nodes.body.value = "";
    if (nodes.status) nodes.status.textContent = "";
    if (nodes.submit) { nodes.submit.disabled = false; nodes.submit.textContent = "Post feedback"; }
    setRewardFeedbackRating(nodes.stars, 0);
  }

  async function maybeShowRewardFeedback(overlay) {
    var userId = String(shellState.currentUser && shellState.currentUser.userId || "").trim();
    if (!overlay || !userId) return;
    try {
      var response = await fetch(API_BASE + "/api/community-posts?filter=feedback", { credentials: "include", cache: "no-store" });
      var payload = await response.json().catch(function () { return null; });
      if (!response.ok || !payload || !Array.isArray(payload.posts) || !overlay.classList.contains("is-open")) return;
      var hasFeedback = payload.posts.some(function (post) {
        return String(post && post.category || "") === "feedback" && String(post && post.authorId || "") === userId;
      });
      var nodes = getRewardFeedbackNodes();
      if (!nodes.panel || hasFeedback) return;
      nodes.panel.hidden = false;
      Array.prototype.forEach.call(nodes.stars.querySelectorAll("[data-reward-rating]"), function (button) {
        button.onmouseenter = function () { setRewardFeedbackRating(nodes.stars, nodes.stars.dataset.rating, button.getAttribute("data-reward-rating")); };
        button.onfocus = function () { setRewardFeedbackRating(nodes.stars, nodes.stars.dataset.rating, button.getAttribute("data-reward-rating")); };
        button.onclick = function () { setRewardFeedbackRating(nodes.stars, button.getAttribute("data-reward-rating")); };
      });
      nodes.stars.onmouseleave = function () { setRewardFeedbackRating(nodes.stars, nodes.stars.dataset.rating); };
      if (nodes.submit) nodes.submit.onclick = async function () {
        var rating = Number(nodes.stars && nodes.stars.dataset.rating || 0);
        var title = String(nodes.title && nodes.title.value || "").trim();
        var body = String(nodes.body && nodes.body.value || "").trim();
        if (!rating) { if (nodes.status) nodes.status.textContent = "Choose a rating from 1 to 5 stars."; return; }
        if (!title || !body) { if (nodes.status) nodes.status.textContent = "Add a review title and a short description."; return; }
        nodes.submit.disabled = true;
        nodes.submit.textContent = "Posting...";
        if (nodes.status) nodes.status.textContent = "";
        try {
          var submitResponse = await fetch(API_BASE + "/api/community-posts/member-posts", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: title, body: body, category: "feedback", rating: rating, plan: String(shellState.currentUser && shellState.currentUser.plan || "free") })
          });
          var submitPayload = await submitResponse.json().catch(function () { return null; });
          if (!submitResponse.ok) throw new Error(submitPayload && submitPayload.error || "Could not post feedback.");
          nodes.panel.hidden = true;
          if (nodes.thanks) nodes.thanks.hidden = false;
        } catch (error) {
          nodes.submit.disabled = false;
          nodes.submit.textContent = "Post feedback";
          if (nodes.status) nodes.status.textContent = error.message || "Could not post feedback.";
        }
      };
    } catch (_error) {
      // Do not show a review form if feedback history cannot be verified.
    }
  }

  function showMemberReward(reward) {
    var overlay = document.getElementById("rblxShellRewardOverlay");
    var modal = document.getElementById("rblxShellRewardModal");
    var title = document.getElementById("rblxShellRewardTitle");
    var value = document.getElementById("rblxShellRewardValue");
    var note = document.getElementById("rblxShellRewardNote");
    var wait = document.getElementById("rblxShellRewardWait");
    var claim = document.getElementById("rblxShellRewardClaim");
    if (!overlay || !modal || !claim || !reward) return;
    if (reward.presentation === "robux_checkout") {
      openCheckoutSuccessModal({ itemName: reward.productName || reward.title || "RBLXTools purchase", amountTotalFormatted: "Paid with Robux", premiumActive: true, successCopy: "Your Robux purchase is complete and the item is active on this account." });
      fetch(API_BASE + "/member-rewards/claim", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() }, body: JSON.stringify({ rewardId: reward.id }) }).then(function () { refreshMembershipStateFromServer(); }).catch(function () {});
      return;
    }
    title.textContent = reward.title || "You've received a RBLXTools reward!";
    value.textContent = getRewardValueLabel(reward);
    note.textContent = reward.note || "Enjoy your reward from the RBLXTools team.";
    resetRewardFeedback();
    overlay.classList.add("is-open"); overlay.setAttribute("aria-hidden", "false"); modal.classList.add("is-open"); document.body.classList.add("rblx-shell-modal-open");
    mountModalVerticalAds(overlay);
    maybeShowRewardFeedback(overlay);
    // The server sends the remaining delay so an inaccurate device clock cannot stretch five seconds into minutes.
    var unlockAt = Date.now() + Math.max(0, Number(reward.claimDelayMs) || 0);
    function updateClaimState() {
      var seconds = Math.max(0, Math.ceil((unlockAt - Date.now()) / 1000));
      claim.disabled = seconds > 0;
      claim.textContent = seconds > 0 ? "Please read the note (" + seconds + ")" : "Claim reward";
      wait.textContent = seconds > 0 ? "Your claim unlocks in " + seconds + " second" + (seconds === 1 ? "" : "s") + "." : "Everything is ready. Claim your reward when you are ready.";
      return seconds;
    }
    var timer = window.setInterval(function () { if (updateClaimState() === 0) window.clearInterval(timer); }, 250);
    updateClaimState();
    claim.onclick = async function () {
      if (claim.disabled) return;
      claim.disabled = true; claim.textContent = "Claiming...";
      try {
        var response = await fetch(API_BASE + "/member-rewards/claim", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() }, body: JSON.stringify({ rewardId: reward.id }) });
        var payload = await response.json().catch(function () { return null; });
        if (!response.ok) throw new Error(payload && payload.error || "Could not claim this reward.");
        overlay.classList.remove("is-open"); overlay.setAttribute("aria-hidden", "true"); modal.classList.remove("is-open"); document.body.classList.remove("rblx-shell-modal-open");
        refreshMembershipStateFromServer(); refreshMemberRewards();
      } catch (error) { claim.disabled = false; wait.textContent = error.message || "Could not claim this reward."; updateClaimState(); }
    };
  }

  async function refreshMemberRewards() {
    var currentUser = shellState.currentUser || {};
    if (!currentUser.loggedIn || !currentUser.userId) return;
    try {
      var response = await fetch(API_BASE + "/member-rewards/pending", { credentials: "include", cache: "no-store", headers: { Authorization: "Bearer " + getToken() } });
      var payload = await response.json().catch(function () { return null; });
      if (!response.ok || !Array.isArray(payload && payload.rewards) || !payload.rewards.length) return;
      showMemberReward(payload.rewards[0]);
    } catch (_error) {}
  }

  function initRightPanel() {
    var quests = document.getElementById("rblxShellQuestsPanel");
    var chat = document.getElementById("rblxShellChatPanel");
    var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-shell-panel-tab]"));
    var panelPreferenceKey = "rblxtools-shell-right-panel";
    var show = function (view) {
      var showQuests = view === "quests";
      if (quests) quests.hidden = !showQuests;
      if (chat) chat.hidden = showQuests;
      tabs.forEach(function (tab) {
        var active = tab.dataset.shellPanelTab === view;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", active ? "true" : "false");
        // Some standalone pages have legacy button rules that are more
        // specific than the shared stylesheet. Apply the switch state here
        // so Quests/Live Chat always reads like the same selected tab.
        tab.style.setProperty("border-color", active ? "var(--rblx-theme-accent-2, #59baff)" : "transparent", "important");
        tab.style.setProperty("background", active ? "linear-gradient(135deg, color-mix(in srgb, var(--rblx-theme-accent, #3487e1) 34%, transparent), color-mix(in srgb, var(--rblx-theme-accent-2, #59baff) 18%, transparent))" : "transparent", "important");
        tab.style.setProperty("color", active ? "#fff" : "var(--shell-muted, #aeb8c9)", "important");
        tab.style.setProperty("box-shadow", active ? "inset 0 -2px 0 var(--rblx-theme-accent-2, #59baff), 0 5px 14px color-mix(in srgb, var(--rblx-theme-accent, #3487e1) 18%, transparent)" : "none", "important");
      });
      try { window.localStorage.setItem(panelPreferenceKey, view); } catch (_error) {}
      if (showQuests) loadShellQuests();
    };
    tabs.forEach(function (tab) { tab.addEventListener("click", function () { show(tab.dataset.shellPanelTab); }); });
    var savedView = "";
    try { savedView = window.localStorage.getItem(panelPreferenceKey) || ""; } catch (_error) {}
    show(savedView === "chat" ? "chat" : "quests");
    document.addEventListener("rblxtools-session-ready", function () { if (quests && !quests.hidden) loadShellQuests(); });
  }

  async function loadShellQuests() {
    var panel = document.getElementById("rblxShellQuestsPanel");
    var userId = shellState.currentUser?.loggedIn ? shellState.currentUser.userId : "";
    if (!panel) return;
    if (!userId) {
      panel.classList.add("is-guest");
      panel.innerHTML = '<div class="rblx-shell-quests-guest"><strong>Unlock your quests</strong><p>Sign up or log in to earn XP and discover rewards.</p><a href="./login">Get started</a></div>';
      panel.rblxQuestMarkup = "";
      delete panel.dataset.questUser;
      delete panel.dataset.loading;
      delete panel.dataset.questLoadedAt;
      return;
    }
    panel.classList.remove("is-guest");
    if (panel.dataset.questUser === userId && (panel.dataset.loading === "true" || Date.now() - Number(panel.dataset.questLoadedAt || 0) < 45000)) return;
    if (panel.dataset.questUser !== userId) { panel.innerHTML = '<div class="rblx-shell-quests-loading">Loading quests...</div>'; panel.rblxQuestMarkup = ""; delete panel.dataset.questLoadedAt; }
    panel.dataset.questUser = userId;
    panel.dataset.loading = "true";
    function render(questGroups) {
      var groups = [{ key: "global", label: "Global" }, { key: "daily", label: "Daily" }, { key: "weekly", label: "Weekly" }, { key: "monthly", label: "Monthly" }];
      var renderQuest = function (quest) {
        var target = Math.max(0, Number(quest.target) || 0);
        var progress = quest.completed ? target : Math.max(0, Math.min(target, Number(quest.progress) || 0));
        var title = escapeHtml(quest.title || "Quest");
        return '<article class="rblx-shell-quest' + (quest.completed ? ' is-complete' : '') + '">' +
          '<strong>' + title + '</strong><span>' + escapeHtml(quest.description || "Complete this quest to earn XP.") + '</span>' +
          '<div><b>' + progress.toLocaleString() + ' / ' + target.toLocaleString() + '</b><em>' + (quest.completed ? '✓ Done' : '+' + Number(quest.xp || 0) + ' XP') + '</em></div>' +
          '<progress class="rblx-shell-quest-progress" aria-label="' + title + ' progress" value="' + (target ? progress : Number(Boolean(quest.completed))) + '" max="' + (target || 1) + '"></progress></article>';
      };
      var sections = groups.map(function (group) {
        var quests = Array.isArray(questGroups?.[group.key]) ? questGroups[group.key].filter(function (quest) { return !quest.completed; }).slice(0, group.key === "global" ? 1 : 3) : [];
        return '<section class="rblx-shell-quest-group"><h3>' + group.label + '</h3><div class="rblx-shell-quests-list">' + (quests.length ? quests.map(renderQuest).join('') : '<div class="rblx-shell-quests-empty">No quests available.</div>') + '</div></section>';
      }).join("");
      var markup = sections + '<a class="rblx-shell-quests-link" href="./quests-levels">More quests</a>';
      if (panel.rblxQuestMarkup !== markup || !panel.firstElementChild) panel.innerHTML = markup;
      panel.rblxQuestMarkup = markup;
    }
    var key = "rblxtools-shell-quests-v2:" + userId;
    var cached;
    try { cached = JSON.parse(sessionStorage.getItem(key) || "null"); } catch (_error) {}
    try {
      if (cached?.quests && Date.now() - cached.savedAt < 300000) {
        render(cached.quests);
        if (Date.now() - cached.savedAt < 45000) { panel.dataset.questLoadedAt = String(cached.savedAt); return; }
      }
      var response = await fetch(API_BASE + "/rewards/overview", { credentials:"include", cache:"no-store", headers:{ Authorization:"Bearer " + getToken() } });
      var payload = await response.json().catch(function () { return null; });
      if (panel.dataset.questUser !== userId) return;
      if (!response.ok || !payload?.rewards) throw Error("Could not load quests.");
      var quests = payload.rewards.quests || {};
      render(quests);
      panel.dataset.questLoadedAt = String(Date.now());
      try { sessionStorage.setItem(key, JSON.stringify({ savedAt:Date.now(), quests:quests })); } catch (_error) {}
    } catch (_error) {
      if (panel.dataset.questUser === userId && !panel.rblxQuestMarkup) panel.replaceChildren();
    } finally {
      if (panel.dataset.questUser === userId) delete panel.dataset.loading;
    }
  }

  function initSharedDiscordToolPromos(pageHost) {
    var promos = pageHost.querySelectorAll(".rblx-discord-tool-promo");
    if (!promos.length) return;
    var commandPreview = [
      ["/clothing", "Download shirt and pants templates."],
      ["/ugc", "Download a textured Roblox UGC model."],
      ["/media", "Download Roblox media and assets."],
      ["/audio", "Download Roblox audio assets."],
      ["/animations", "Download Roblox animation data."],
      ["/robux", "Calculate tax, DevEx, prices, and splits."],
      ["/verify license", "Activate the bot in your server."],
      ["/tools", "See all commands in Discord."]
    ];
    promos.forEach(function (promo) {
      if (promo.querySelector(".rblx-discord-tool-commands")) return;
      var heading = promo.querySelector("h2");
      var intro = promo.querySelector("p");
      var link = promo.querySelector("a");
      if (!heading || !intro || !link) return;

      var header = document.createElement("div");
      header.className = "rblx-discord-tool-header";
      var icon = document.createElement("img");
      icon.src = "/assets/rblxtools-logo.png";
      icon.alt = "";
      icon.width = icon.height = 44;
      icon.loading = "lazy";
      var badge = document.createElement("span");
      badge.className = "rblx-discord-tool-app";
      badge.textContent = "APP";
      heading.appendChild(badge);
      heading.before(header);
      header.append(icon, heading);
      intro.textContent = "Add the bot to your Discord server and verify your license to use RBLXTools commands there.";

      var commandSection = document.createElement("div");
      commandSection.className = "rblx-discord-tool-commands";
      var label = document.createElement("h3");
      label.textContent = "Commands";
      var list = document.createElement("dl");
      commandPreview.forEach(function (entry) {
        var item = document.createElement("div");
        var name = document.createElement("dt");
        var command = document.createElement("code");
        command.textContent = entry[0];
        name.appendChild(command);
        var description = document.createElement("dd");
        description.textContent = entry[1];
        item.append(name, description);
        list.appendChild(item);
      });
      commandSection.append(label, list);
      link.before(commandSection);
    });
  }

  function initSharedToolStyles() {
    var forcedToolActionStyle = document.createElement("style");
    forcedToolActionStyle.textContent = '@keyframes rblxFetchActionPulse{0%,100%{transform:translateY(0) scale(1);box-shadow:0 10px 24px rgba(20,206,101,.34),0 0 0 0 rgba(61,234,125,.26)}50%{transform:translateY(-2px) scale(1.018);box-shadow:0 16px 34px rgba(20,206,101,.52),0 0 0 6px rgba(61,234,125,0)}}.rblx-forced-fetch-action{border-color:rgba(152,255,185,.95)!important;background:linear-gradient(135deg,#3ae486,#11904a)!important;color:#f5fff8!important;animation:rblxFetchActionPulse 2.15s ease-in-out infinite!important}.rblx-shell-renewal-notice [data-shell-renew-membership]{border:1px solid rgba(166,255,193,.9)!important;border-style:solid!important;outline:0!important;background:linear-gradient(135deg,#32db7b,#159c50)!important;color:#f4fff7!important;box-shadow:0 8px 20px rgba(21,210,105,.38)!important}.rblx-shell-renewal-notice [data-shell-renewal-decline]{border:1px solid rgba(255,119,128,.72)!important;border-style:solid!important;outline:0!important;background:linear-gradient(135deg,#d93c4b,#941f31)!important;color:#fff4f5!important;box-shadow:0 8px 18px rgba(198,39,57,.22)!important}.rblx-shell-renewal-notice [data-shell-renewal-dismiss]{border:1px dashed rgba(235,240,248,.58)!important;outline:0!important;background:transparent!important;color:#e6eaf2!important;box-shadow:none!important}html[data-rblx-theme] #rblxShellPage :is(.balance,.goal,.reward,.feature,.art,.art span,.tabs,.modal-card,.modal-art,.modal-copy,.points-chart,.points-chart-item,.cash-conversion,.modal-options,.goal-controls select){border-color:color-mix(in srgb,var(--rblx-theme-accent) 46%,rgba(255,255,255,.16))!important;background:radial-gradient(circle at 88% 0,color-mix(in srgb,var(--rblx-theme-accent-2) 14%,transparent),transparent 38%),linear-gradient(145deg,var(--rblx-theme-surface),var(--rblx-theme-surface-2))!important;color:#f5f7fb!important;box-shadow:none!important}html[data-rblx-theme] #rblxShellPage :is(.pill,.modal-options button,.goal-box,.modal button.action,.close){border-color:color-mix(in srgb,var(--rblx-theme-accent) 58%,rgba(255,255,255,.16))!important;background:color-mix(in srgb,var(--rblx-theme-accent) 18%,var(--rblx-theme-surface-2))!important;color:#f5f7fb!important}body.rblx-dedicated-account-page #rbtools-account-overview :is(.acct-tab-panel,.acct-block,.acct-referral-content,.acct-transactions,.acct-bot-dashboard){overflow:visible!important;clip-path:none!important;mask-image:none!important;contain:none!important}html[data-rblx-theme] body.rblx-ugc-studio-page #rblxShellPage .ugc-segment{gap:4px!important;padding:4px!important;overflow:visible!important;border:1px solid color-mix(in srgb,var(--rblx-theme-accent,#6ba8ff) 56%,rgba(255,255,255,.17))!important;border-radius:11px!important;background:var(--rblx-theme-surface-2,#0d1628)!important}html[data-rblx-theme] body.rblx-ugc-studio-page #rblxShellPage #ugcInputModeSegment{grid-template-columns:repeat(3,minmax(0,1fr))!important}html[data-rblx-theme] body.rblx-ugc-studio-page #rblxShellPage .ugc-segment button{min-height:34px!important;border:1px solid transparent!important;border-radius:7px!important;background:transparent!important;color:#b9c8dc!important;box-shadow:none!important}html[data-rblx-theme] body.rblx-ugc-studio-page #rblxShellPage .ugc-segment button.is-active{border-color:var(--rblx-theme-accent-2,#6ba8ff)!important;background:linear-gradient(135deg,color-mix(in srgb,var(--rblx-theme-accent,#6ba8ff) 36%,transparent),color-mix(in srgb,var(--rblx-theme-accent-2,#8bd8ff) 19%,transparent))!important;color:#fff!important;box-shadow:inset 0 -2px 0 var(--rblx-theme-accent-2,#6ba8ff),0 5px 14px color-mix(in srgb,var(--rblx-theme-accent,#6ba8ff) 20%,transparent)!important}';
    document.head.appendChild(forcedToolActionStyle);
    forcedToolActionStyle.textContent += 'html[data-rblx-theme="original"] #rblxShellPage :is(.hero h1 span:last-child,.rblx-title span:last-child,.rblx-page-title span:last-child,#roblox-ugc-title span:last-child,.rblx-cleaner-title span:last-child,.tool-card-title span:last-child,.promo-card h2 span:last-child),html:not([data-rblx-theme]) #rblxShellPage :is(.hero h1 span:last-child,.rblx-title span:last-child,.rblx-page-title span:last-child,#roblox-ugc-title span:last-child,.rblx-cleaner-title span:last-child,.tool-card-title span:last-child,.promo-card h2 span:last-child){color:#ff3e4f!important;-webkit-text-fill-color:#ff3e4f!important;background:none!important;text-shadow:0 8px 22px rgba(255,62,79,.24)!important}#rblxShellPage .rblx-tool-meta-hidden :is(.metaPill,.rblx-meta-pill){display:none!important}#rblxShellPage #actionRow :is(#statsForNerdsBtn,.rblx-tool-stats-toggle),#rblxShellPage .rblx-result-actions .rblx-tool-stats-toggle{order:9!important;margin-left:6px!important}';
    forcedToolActionStyle.textContent += 'body[data-tool-report="Background Changer"] #rblxShellPage .rblx-cleaner-title.tool-card-title span:last-child{color:#f8fbff!important;-webkit-text-fill-color:#f8fbff!important;text-shadow:none!important}';
    var greenActions = `html[data-rblx-theme] :is(body, #rblxShellPage) :is(
      button[id*="download" i], a[id*="download" i], a[download], button.download, a.download,
      .packages .package > button, .token-robux-link, .robux-checkout-link,
      a.checkout[href*="checkout"], #plusCheckoutBtn, #proCheckoutBtn,
      .ai-post-button[data-asset-purchase], .rblx-token-promo .rblx-membership-promo-action
    ):not(.is-owned, a[href^="roblox:"], a[href*="roblox.com/games/"])`;
    forcedToolActionStyle.textContent += `
      body[data-tool-report] #rblxShellPage .share-kicker { display:none !important; }
      body[data-tool-report] #rblxShellPage .share-card h3 { margin-top:0 !important; }
      html[data-rblx-theme]:not([data-rblx-theme="original"]) body #rblxShellPage :is(.share-card, .rblx-calc-share-card):not(.code-post-share) {
        border-color:color-mix(in srgb, var(--rblx-theme-accent) 42%, transparent) !important;
        background:radial-gradient(circle at top right, color-mix(in srgb, var(--rblx-theme-accent) 16%, transparent), transparent 36%),
          linear-gradient(145deg, var(--rblx-theme-surface), var(--rblx-theme-surface-2)) !important;
      }
      html[data-rblx-theme]:not([data-rblx-theme="original"]) body #rblxShellPage :is(.share-card, .rblx-calc-share-card):not(.code-post-share) :is(.share-btn, .share-copy-btn) {
        border:1px solid color-mix(in srgb, var(--rblx-theme-accent) 62%, transparent) !important;
        background:color-mix(in srgb, var(--rblx-theme-accent) 20%, var(--rblx-theme-surface-2)) !important;
        color:#f8faff !important;
        box-shadow:none !important;
      }
      html[data-rblx-theme]:not([data-rblx-theme="original"]) body #rblxShellPage :is(.share-card, .rblx-calc-share-card):not(.code-post-share) :is(.share-btn, .share-copy-btn):is(:hover, :focus-visible) {
        background:color-mix(in srgb, var(--rblx-theme-accent) 35%, var(--rblx-theme-surface-2)) !important;
      }

      @keyframes rblxGreenActionGlow {
        0%, 100% { outline-offset:1px; text-shadow:0 0 3px rgba(157, 255, 197, .2); }
        50% { outline-offset:3px; text-shadow:0 0 9px rgba(157, 255, 197, .65); }
      }
      ${greenActions} {
        border-color:#54dc90 !important;
        background:linear-gradient(135deg, #167840, #095b30) !important;
        color:#fff !important;
        -webkit-text-fill-color:#fff !important;
        font-weight:900 !important;
        transition:filter .18s ease, transform .18s ease;
      }
      ${greenActions}:not(:disabled, .disabled, [aria-disabled="true"]) {
        box-shadow:0 4px 14px rgba(33, 216, 112, .24);
      }
      ${greenActions}:not(:disabled, .disabled, [aria-disabled="true"]):is(:hover, :focus-visible) {
        filter:brightness(1.14) !important;
        transform:translateY(-1px);
        animation:rblxGreenActionGlow 1.4s ease-in-out infinite !important;
        outline:1px solid #9dffc5;
      }
      @media (prefers-reduced-motion: reduce) {
        ${greenActions} { animation:none !important; transition:none !important; transform:none !important; }
      }
    `;
  }

  function initShell() {
    var favicon = document.querySelector('link[rel="icon"]') || document.createElement("link");
    favicon.rel = "icon";
    favicon.type = "image/png";
    favicon.href = getThemeLogoUrl(readSiteTheme());
    if (!favicon.parentNode) document.head.appendChild(favicon);
    var initialState = getImmediateUserState();
    shellState.currentUser = {
      loggedIn: Boolean(initialState.loggedIn),
      plan: initialState.plan || "guest",
      message: initialState.message || "",
      userId: initialState.userId || "",
      username: initialState.username || "",
      displayName: initialState.displayName || "",
      email: initialState.email || "",
      aiTokens: initialState.aiTokens != null ? initialState.aiTokens : null,
      rewardPoints: initialState.rewardPoints != null ? initialState.rewardPoints : null,
      rewardsRank: initialState.rewardsRank || null,
      lifetimeXp: initialState.lifetimeXp != null ? initialState.lifetimeXp : 0
    };
    shellState.isAdmin = Boolean(initialState.isAdmin);
    hydrateCommunityNotificationCache();
    refreshCurrentProfile();

    document.body.insertAdjacentHTML("beforeend", buildShellMarkup());
    syncMeasuredShellHeaderHeight();
    window.requestAnimationFrame(syncMeasuredShellHeaderHeight);
    initNavScrollCue();
    document.body.insertAdjacentHTML("beforeend", buildDailyStreakModalMarkup());
    initDailyStreak();
    bindDailyStreakTrigger();
    initHeaderSearch();
    initHeaderMenus();
    renderRenewalNotice(getServerRenewalNoticeSnapshot() || {});
    applyAdminPreview();
    document.addEventListener("click", function (event) {
      var button = event.target.closest("[data-shell-admin-preview]");
      if (!button || !shellState.isAdmin) return;
      try { sessionStorage.setItem(ADMIN_PREVIEW_KEY, button.dataset.shellAdminPreview); } catch (_error) {}
      window.location.reload();
    });
    document.addEventListener("click", function (event) {
      var dismiss = event.target && event.target.closest ? event.target.closest("[data-shell-renewal-dismiss]") : null;
      if (!dismiss) return;
      dismissRenewalNotice();
    });
    document.addEventListener("click", function (event) {
      var declineRenewal = event.target && event.target.closest ? event.target.closest("[data-shell-renewal-decline]") : null;
      if (!declineRenewal) return;
      openRetentionOffer("renewal");
    });
    document.addEventListener("click", function (event) {
      var renew = event.target && event.target.closest ? event.target.closest("[data-shell-renew-membership]") : null;
      if (!renew) return;
      beginRenewalCheckout(renew);
    });
    document.addEventListener("click", function (event) {
      var close = event.target && event.target.closest ? event.target.closest("[data-rblx-retention-close]") : null;
      if (close) closeRetentionOffer();
      var accept = event.target && event.target.closest ? event.target.closest("#rblxShellRetentionAccept") : null;
      if (accept) {
        accept.disabled = true;
        accept.textContent = "Applying your offer...";
        authApiRequest("/auth/billing/retention-offer/accept", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() }, body: "{}" }).then(function (result) {
          if (result && result.checkoutUrl) { window.location.assign(result.checkoutUrl); return; }
          var title = document.getElementById("rblxShellRetentionTitle");
          var copy = document.getElementById("rblxShellRetentionCopy");
          var decline = document.getElementById("rblxShellRetentionDecline");
          if (title) title.textContent = "Your membership is staying active";
          if (copy) copy.textContent = "Your next renewal will be 50% off. After that one billing cycle, your normal plan price returns.";
          if (decline) { decline.textContent = "Done"; decline.hidden = false; }
          accept.hidden = true;
          var notice = document.getElementById("rblxShellRenewalNotice");
          if (notice) notice.hidden = true;
          document.dispatchEvent(new CustomEvent("rblxtools-retention-accepted"));
        }).catch(function (error) {
          accept.disabled = false;
          accept.textContent = "Renew subscription";
          var copy = document.getElementById("rblxShellRetentionCopy");
          if (copy) copy.textContent = error.message || "We could not apply that offer. You can still manage cancellation from Payments & Billing.";
        });
      }
      var decline = event.target && event.target.closest ? event.target.closest("#rblxShellRetentionDecline") : null;
      if (decline) {
        if (decline.dataset.retentionDone === "true") { closeRetentionOffer(); return; }
        decline.disabled = true;
        decline.textContent = "Cancelling plan...";
        authApiRequest("/auth/billing/subscription", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() }, body: JSON.stringify({ action: "cancel" }) }).then(function (result) {
          var title = document.getElementById("rblxShellRetentionTitle");
          var copy = document.getElementById("rblxShellRetentionCopy");
          var accept = document.getElementById("rblxShellRetentionAccept");
          if (title) title.textContent = "Your plan will not renew";
          if (copy) copy.textContent = result && result.currentPeriodEndAt ? "Your benefits remain available until " + new Date(result.currentPeriodEndAt).toLocaleDateString() + "." : "Your plan has been scheduled to end at the close of its current billing period.";
          if (accept) accept.hidden = true;
          decline.textContent = "Done";
          decline.dataset.retentionDone = "true";
          decline.disabled = false;
          document.dispatchEvent(new CustomEvent("rblxtools-retention-declined", { detail: { source: "direct" } }));
        }).catch(function (error) {
          decline.disabled = false;
          decline.textContent = "Cancel plan";
          var copy = document.getElementById("rblxShellRetentionCopy");
          if (copy) copy.textContent = error.message || "We could not cancel this plan. Please try again.";
        });
      }
      var notInterested = event.target && event.target.closest ? event.target.closest("#rblxShellRetentionNotInterested") : null;
      if (notInterested) {
        dismissRenewalNotice();
        closeRetentionOffer();
      }
    });
    // Account links use the current account controller when possible, then the shared page boundary.
    document.addEventListener("click", function (event) {
      var accountLink = event.target && event.target.closest ? event.target.closest("[data-shell-account-page]") : null;
      if (!accountLink || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      try {
        var destination = new URL(accountLink.href, window.location.href);
        if (destination.origin === window.location.origin && window.RBLXToolsAccount && typeof window.RBLXToolsAccount.navigate === "function" && window.RBLXToolsAccount.navigate(destination.pathname)) {
          var accountMenu = accountLink.closest(".rblx-shell-profile-menu");
          if (accountMenu) accountMenu.removeAttribute("open");
          return;
        }
      } catch (_error) {}
      if (accountLink.href !== location.href) window.location.assign(accountLink.href);
    });
    // Header menus are lightweight overlays, not persistent panels. Keep only
    // the menu the member is interacting with open and dismiss them on any
    // outside click, like native desktop menus.
    document.addEventListener("click", function (event) {
      Array.prototype.slice.call(document.querySelectorAll(".rblx-shell-admin-preview[open], .rblx-shell-profile-menu[open], .rblx-shell-notification-menu[open], .rblx-header-menu[open]")).forEach(function (menu) {
        if (!menu.contains(event.target)) menu.removeAttribute("open");
      });
    });
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      Array.prototype.slice.call(document.querySelectorAll(".rblx-shell-admin-preview[open], .rblx-shell-profile-menu[open], .rblx-shell-notification-menu[open], .rblx-header-menu[open]")).forEach(function (menu) {
        menu.removeAttribute("open");
      });
    });
    shellState.renderedCommunityUnreadCount = shellState.communityUnreadCount;
    ensureSitePlusBackdrop();
    applyPlanAtmosphere(initialState.plan);
    var pageHost = document.getElementById("rblxShellPage");
    movePageContent(pageHost);
    promotePageOverlays(pageHost);
    removePageFaqs(pageHost);
    // Keep the shared footer outside individual page layouts so it always spans the shell center.
    pageHost.parentElement.insertAdjacentHTML("beforeend", buildFooterMarkup());
    captureStreamingPageContent(pageHost);
    window.setTimeout(function () {
      placeSharedFooter(pageHost);
      initSharedStoreFooterBannerAd();
      initSharedToolFooterBannerAd();
      if (document.readyState !== "loading") revealSharedFooter();
    }, 0);
    syncMobileShellState();
    closeMobilePanels();
    initFaqAccordions();
    initSharedToolBannerAd();
    initSharedToolHeaderBannerAd();
    initSharedHomeBannerAds();
    initSharedMobileBannerAds();
    initShellSidebarAds();
    initLiveAuthors();
    initQuestInteractions();
    renderToolBookmarks();
    initToolBookmarkControls();
    initAdminMemberMenus();
    initSharedToolShowcase();
    initSharedToolActivityFeed();
    initSharedToolStats();
    initSharedDiscordToolPromos(pageHost);
    initSharedToolStyles();
    function enforceRenewalNoticeActionStyles() {
      var renewalActions = [
        ['[data-shell-renew-membership]', { border: '1px solid rgba(166,255,193,.9)', background: 'linear-gradient(135deg,#32db7b,#159c50)', color: '#f4fff7', 'box-shadow': '0 8px 20px rgba(21,210,105,.38)', outline: '0' }],
        ['[data-shell-renewal-decline]', { border: '1px solid rgba(255,119,128,.72)', background: 'linear-gradient(135deg,#d93c4b,#941f31)', color: '#fff4f5', 'box-shadow': '0 8px 18px rgba(198,39,57,.22)', outline: '0' }],
        ['[data-shell-renewal-dismiss]', { border: '1px dashed rgba(235,240,248,.58)', background: 'transparent', color: '#e6eaf2', 'box-shadow': 'none', outline: '0' }]
      ];
      renewalActions.forEach(function (entry) {
        Array.prototype.forEach.call(document.querySelectorAll('.rblx-shell-renewal-notice ' + entry[0]), function (button) {
          Object.keys(entry[1]).forEach(function (property) { button.style.setProperty(property, entry[1][property], 'important'); });
        });
      });
    }
    enforceRenewalNoticeActionStyles();
    window.setTimeout(enforceRenewalNoticeActionStyles, 600);
    Array.prototype.forEach.call(document.querySelectorAll("#templateButton,#ugcButton,#fetchButton,#audioButton,#animationButton,#rblx-cleaner-process"), function (button) {
      button.classList.add("rblx-forced-fetch-action");
      button.style.setProperty("border-color", "rgba(152,255,185,.95)", "important");
      button.style.setProperty("background", "linear-gradient(135deg,#3ae486,#11904a)", "important");
      button.style.setProperty("color", "#f5fff8", "important");
      button.style.setProperty("box-shadow", "0 10px 24px rgba(20,206,101,.34)", "important");
    });
    Array.prototype.forEach.call(document.querySelectorAll(".tutorial-video-box .tutorial-video"), function (video) {
      video.preload = "auto";
      var revealPausedFrame = function () { try { if (video.paused && video.duration > .15) video.currentTime = .1; } catch (_error) {} };
      video.addEventListener("loadedmetadata", revealPausedFrame, { once: true });
      if (video.readyState >= 1) revealPausedFrame();
    });
    document.body.classList.add("rblx-shell-ready");
    // Do not run a whole-page text-rewriting observer. It touched every newly
    // added node (including ads and tool results), which adds avoidable work
    // and can make busy tool pages feel sluggish.
    initMembershipPromoRotation();
    initInstantInfoTooltips();
    initSidebarPlanRotation();
    mountDesktopShellBoxAds();
    mountDesktopVerticalAds();
    window.addEventListener("resize", mountDesktopShellBoxAds, { passive: true });
    window.addEventListener("resize", mountDesktopVerticalAds, { passive: true });
    initAnimationMembershipGate();
    window.addEventListener("rblxtools-membership-updated", function (event) {
      var detail = event && event.detail ? event.detail : {};
      var plan = detail.plan === "pro" ? "pro" : detail.plan === "plus" ? "plus" : "free";
      syncMemberAdVisibility(shellState.isAdmin ? { plan: getEffectiveMemberPlan() } : { plan: plan });
      Array.prototype.slice.call(document.querySelectorAll(".plus-promo, body.rblx-home-page .home-grid-top > .plus-card")).forEach(function (promo) {
        if (typeof promo._rblxSetMembershipPromoPlan === "function") promo._rblxSetMembershipPromoPlan(plan);
      });
    });
    // Tool pages load this shell before their promo markup, so bind again after parsing.
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initMembershipPromoRotation, { once: true });
    }
    shellState.deviceId = getDeviceId();
    applyCollapsedState(document.body);
    initProfileOverlay();
    initCheckoutSuccessModal();
    initSupportModal();
    setupAuthModal();
    runAdminUiPreview();
    initLoginRequiredNavigation();
    document.addEventListener("click", function (event) {
      var mobilePanelBack = event.target && event.target.closest ? event.target.closest("[data-shell-mobile-panel-back]") : null;
      if (mobilePanelBack) {
        event.preventDefault();
        var openPanel = mobilePanelBack.closest("details");
        if (openPanel) openPanel.open = false;
        return;
      }
      var markAllTrigger = event.target && event.target.closest ? event.target.closest("[data-shell-notifications-read-all]") : null;
      if (markAllTrigger) {
        event.preventDefault();
        markCommunityNotificationsRead("", true);
        return;
      }
      var notificationTrigger = event.target && event.target.closest ? event.target.closest(".rblx-shell-notification-trigger") : null;
      if (notificationTrigger && shellState.communityUnreadCount > 0) {
        // Viewing the inbox is enough to acknowledge every visible alert.
        // Persist immediately so the same alerts never return after refresh.
        window.setTimeout(function () { markCommunityNotificationsRead("", true); }, 0);
        return;
      }
      var notificationLink = event.target && event.target.closest ? event.target.closest("[data-shell-notification-post]") : null;
      if (notificationLink) {
        event.preventDefault();
        var destination = notificationLink.getAttribute("href") || "./community";
        markCommunityNotificationsRead(notificationLink.getAttribute("data-shell-notification-post") || "", false)
          .finally(function () { window.location.href = destination; });
        return;
      }
      var communityLink = event.target && event.target.closest ? event.target.closest('a[href="./community"], a[href="./community.html"]') : null;
      if (communityLink && shellState.communityUnreadCount > 0) {
        // Clear the indicator immediately; the server marks the same updates
        // read as the Community page opens.
        rememberCommunityPostsSeen();
        shellState.communityUnreadCount = 0;
        renderCommunityNotifications();
        markCommunityNotificationsRead("", true);
      }
      var logoutTrigger = event.target && event.target.closest ? event.target.closest("[data-shell-logout]") : null;
      if (!logoutTrigger) return;
      event.preventDefault();
      logoutCurrentUser();
    });
    initToggles();
    initStorePageNavigation();
    initFastShellNavigation();
    initFastImageLoading();
    initRightPanel();
    initChat();
    connectChatSocket();
    initGlobalBounty();
    initAdminWindow();
    initRulesLink();
    loadPublicModerationState();
    initMembershipRefresh();
    refreshMemberRewards();
    initSiteMaintenancePolling();
    // Socket events update immediately. This short fallback also catches a
    // notification published while the visitor was briefly disconnected.
    window.setInterval(refreshCommunityNotifications, 30000);
    window.setInterval(refreshMemberRewards, 60000);
    window.addEventListener("resize", renderChatRainOverlay);
    if (shellState.chatAdminButton) {
      shellState.chatAdminButton.addEventListener("click", openAdminWindow);
    }
    function syncCommunityProfileAvatar(profile) {
      var activeUserId = shellState.currentUser && shellState.currentUser.userId ? String(shellState.currentUser.userId) : "";
      if (!activeUserId) return;
      var identity = profile && typeof profile === "object" ? profile : getSocketChatIdentity();
      var avatarUrl = String(identity.avatarUrl || "");
      if (shellState.lastCommunityAvatarUrl === avatarUrl) return;
      shellState.lastCommunityAvatarUrl = avatarUrl;
      fetch(API_BASE + "/api/community-profile", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() },
        body: JSON.stringify({ avatarUrl: avatarUrl, bio: String(identity.bio || ""), displayName: String(identity.displayName || "") })
      }).catch(function () { shellState.lastCommunityAvatarUrl = null; });
    }

    window.addEventListener("rblxtools-profile-updated", function (event) {
      var detail = event && event.detail ? event.detail : {};
      var activeUserId = shellState.currentUser && shellState.currentUser.userId ? String(shellState.currentUser.userId) : "";
      if (detail.userId && activeUserId && String(detail.userId) !== activeUserId) return;
      refreshCurrentProfile();
      syncChatIdentity();
      syncCommunityProfileAvatar(detail.profile);
      if (shellState.socket && shellState.socketReady) {
        shellState.socket.emit("join-room", getSocketJoinPayload());
      }
    });
    window.addEventListener("storage", function (event) {
      if (!event || !event.key) return;
      if (event.key === PROFILE_KEY || event.key.indexOf(PROFILE_KEY + ":") === 0) {
        refreshCurrentProfile();
        syncChatIdentity();
        if (shellState.socket && shellState.socketReady) {
          shellState.socket.emit("join-room", getSocketJoinPayload());
        }
        return;
      }
      if (event.key === "rblxtools-bookmarked-tools") {
        renderToolBookmarks();
        document.querySelectorAll("[data-bookmark-tool]").forEach(function (control) { updateToolBookmarkButton(control, control.dataset.bookmarkTool); });
        return;
      }
      if (event.key === USER_KEY || event.key === PLUS_STATUS_KEY) {
        var nextState = getImmediateUserState();
        if (String(shellState.currentUser?.userId || "") !== String(nextState.userId || "")) {
          shellState.authGeneration += 1;
          shellState.sessionCheckPromise = null;
          setChatAuthToken("");
          resolveUserState().then(updateAuthUi);
        }
        updateAuthUi(nextState);
        dispatchMembershipUpdate({
          user: getCachedAuthUser(),
          plan: nextState.plan,
          premiumActive: nextState.plan === "plus" || nextState.plan === "pro"
        });
      }
    });
    updateAuthUi(initialState);
    resolveUserState().then(function (state) {
      shellState.authResolved = true;
      updateAuthUi(state);
      if (state.loggedIn) dispatchMembershipUpdate({ user: getCachedAuthUser(), plan: state.plan, premiumActive: ["plus", "pro"].includes(state.plan) });
      syncCommunityProfileAvatar();
      hydratePersistentCommunityProfile();
      refreshSiteMaintenanceState();
      if (state.loggedIn) { refreshMembershipStateFromServer(); refreshRenewalNoticeFromServer(); }
    }).catch(function () {
      shellState.authResolved = true;
      updateAuthUi(getImmediateUserState());
    }).finally(function () {});
  }


  function enhanceRewardsGiftCardPicker() {
    if (!/^\/rewards\/?$/.test(window.location.pathname)) return;
    var style = document.createElement("style");
    style.textContent = ".modal-options{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin:15px 0 23px}.modal-options button{min-height:45px;border:1px solid #465777;border-radius:9px;color:#e9f1ff;background:#202a3d;font-weight:800;cursor:pointer}.modal-options button:hover,.modal-options button.selected{border-color:#d9e5ff;background:#dce7ff;color:#132039}.modal-copy h2{font-size:36px}.modal-art img{object-fit:contain!important}.reward .art img[src*='rblxtoolscash']{object-fit:contain!important;background:#080b10}.modal button.action:disabled{opacity:.48;cursor:not-allowed}.goal-controls{display:grid;gap:8px;margin-top:14px}.goal-controls select{width:100%;border:1px solid #536683;border-radius:9px;padding:10px;color:#f7f9ff;background:#111a29;font:700 12px Arial}.goal-progress{height:9px;overflow:hidden;border-radius:99px;background:#0d1523}.goal-progress i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#8ec5ff,#a68bff)}.goal-meta{display:flex;justify-content:space-between;gap:8px;margin-top:8px;color:#cbd8ef;font-size:12px;font-weight:800}.goal-box{border:0;cursor:pointer;text-align:left;color:#fff;font:inherit}.reward .pill.manual{background:#7fe6b526;color:#a4f5c7}@media(max-width:420px){.modal-options{grid-template-columns:repeat(2,1fr)}}";
    document.head.appendChild(style);
    style.textContent += ".points-chart{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0 0 28px;padding:19px;border:1px solid #394a63;border-radius:18px;background:linear-gradient(145deg,#202b3e,#172131)}.points-chart h2{grid-column:1/-1;margin:0;font-size:21px}.points-chart p{grid-column:1/-1;margin:0;color:#aebbd0;font-size:13px}.points-chart-item{padding:14px;border:1px solid #465777;border-radius:12px;background:#111a29}.points-chart-item b{display:block;color:#ffdb70;font-size:22px}.points-chart-item span{display:block;margin-top:5px;color:#e8f0ff;font-weight:800}.points-chart-item small{display:block;margin-top:5px;color:#aebbd0;line-height:1.4}@media(max-width:600px){.points-chart{grid-template-columns:1fr}}";
    style.textContent += ".cash-conversion{display:grid;gap:10px;margin:14px 0 19px;padding:13px;border:1px solid rgba(102,229,194,.34);border-radius:12px;background:rgba(29,116,95,.13)}.cash-conversion[hidden],.modal-options[hidden],.modal-options-prompt[hidden]{display:none!important}.cash-conversion-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;color:#dffcf1;font-weight:900}.cash-conversion-head small{color:#a1c9bd;font-size:10px}.cash-conversion input[type=range]{width:100%;accent-color:#62e4bc}.cash-conversion-values{display:flex;align-items:center;justify-content:space-between;gap:12px}.cash-conversion-values output{color:#76f4c5;font-size:22px;font-weight:900}.cash-conversion-values label{display:flex;align-items:center;gap:4px;color:#cce8df;font-size:12px;font-weight:900}.cash-conversion-values input{width:84px;border:1px solid rgba(125,225,200,.42);border-radius:8px;padding:8px;color:#f1fffb;background:#102b29;font:800 14px Arial}.cash-conversion-note{color:#a6c9c0;font-size:10px;font-weight:700}@media(max-width:720px){.modal{padding:12px}.modal-card{max-height:calc(100dvh - 24px);overflow:auto}.modal-art{min-height:118px}.modal-copy{padding:18px}.modal-copy h2{font-size:29px}.modal-options{margin:10px 0 14px}.modal-options button{min-height:38px}.cash-conversion{margin:10px 0 14px;padding:10px}}";
    setTimeout(function () {
      var modal = document.getElementById("modal"), modalArt = document.getElementById("modalArt"), price = document.getElementById("modalPrice"), title = document.getElementById("title"), redeem = document.getElementById("redeem"), desc = document.getElementById("desc"), terms = document.getElementById("terms");
      if (!modal || !price || !title || !redeem) return;
      var options = document.createElement("div"), prompt = document.createElement("p"), cashControls = document.createElement("section"), amounts = [5, 10, 25, 50, 100], selectedAmount = 5, selectedBrand = "", selectedBasePoints = 0, cashMode = false, selectedCashCents = 100, giftCashGuard = null;
      options.className = "modal-options"; options.hidden = true;
      prompt.hidden = true; prompt.innerHTML = "<b>Select a gift-card amount:</b>";
      price.parentNode.insertBefore(prompt, price); price.parentNode.insertBefore(options, price);
      cashControls.className = "cash-conversion"; cashControls.hidden = true;
      cashControls.innerHTML = '<div class="cash-conversion-head"><span>Choose exact cash amount</span><small>10 points = $0.01</small></div><input type="range" min="100" max="10000" step="1" value="100" data-cash-range><div class="cash-conversion-values"><output data-cash-output>$1.00</output><label>$<input type="number" min="1" max="100" step="0.01" value="1.00" inputmode="decimal" data-cash-input></label></div><div class="cash-conversion-note" data-cash-note></div>';
      price.parentNode.insertBefore(cashControls, price);
      var cards = document.querySelectorAll(".reward");
      cards.forEach(function (card) {
        var heading = card.querySelector("h3"), pointText = card.querySelector(".price"), pill = card.querySelector(".pill.manual"), cardTitle = heading && heading.textContent || "";
        if (pill) pill.textContent = "1-7 days";
        if (/Gift Card/i.test(cardTitle)) {
          card.dataset.rewardBrand = cardTitle.replace(/^\$5\s*-\s*\$100\s*/i, "").trim();
          card.dataset.rewardBasePoints = String(Number((String(pointText && pointText.textContent || "").match(/[\d,]+/) || ["0"])[0].replace(/,/g, "")) || 0);
        }
      });
      var goal = document.querySelector(".goal"), pointBalance = 0, goalKey = "rblxtools-reward-goal", brands = { "Roblox Gift Card": 5500, "Amazon Gift Card": 6000, "Xbox Gift Card": 6000, "Microsoft Store Gift Card": 6000, "PlayStation Gift Card": 6000, "Steam Gift Card": 6000, "Apple Gift Card": 6000, "Google Play Gift Card": 6000 };
      var hero = document.querySelector(".hero");
      if (hero && !document.querySelector(".points-chart")) {
        var chart = document.createElement("section");
        chart.className = "points-chart";
        chart.innerHTML = '<h2>How to earn RBLX Points</h2><p>Your submission stays pending until an admin checks it. Points are added only after approval.</p><div class="points-chart-item"><b>+20 points</b><span>Submit a working code</span><small>Send a current code for the correct game post. If staff approve it, it is added to the working-code list.</small></div><div class="points-chart-item"><b>+3 points</b><span>Report an inactive code</span><small>Use “Report expired” on a code that no longer works. Staff confirm it before moving it to Expired.</small></div>';
        hero.insertAdjacentElement("afterend", chart);
      }
      function getGoal() { try { return JSON.parse(localStorage.getItem(goalKey) || "null") || { brand: "Roblox Gift Card", amount: 5 }; } catch (_) { return { brand: "Roblox Gift Card", amount: 5 }; } }
      function renderGoal(editing) {
        if (!goal) return; var saved = getGoal(), needed = Math.round((brands[saved.brand] || 5500) * Number(saved.amount || 5) / 5), percent = Math.min(100, needed ? Math.round(pointBalance / needed * 100) : 0), remaining = Math.max(0, needed - pointBalance);
        var brandOptions = Object.keys(brands).map(function (brand) { return '<option value="' + brand + '"' + (saved.brand === brand ? " selected" : "") + '>' + brand + '</option>'; }).join(""), amountOptions = amounts.map(function (amount) { return '<option value="' + amount + '"' + (Number(saved.amount) === amount ? " selected" : "") + '>$' + amount + '</option>'; }).join("");
        goal.innerHTML = '<div><div class="kicker">Set a rewards goal</div><h2>' + (editing ? "Choose your goal" : saved.brand + " · $" + saved.amount) + '</h2>' + (editing ? '<div class="goal-controls"><select data-goal-brand>' + brandOptions + '</select><select data-goal-amount>' + amountOptions + '</select><button class="goal-box" data-save-goal>Save reward goal</button></div>' : '<p>' + pointBalance.toLocaleString() + " of " + needed.toLocaleString() + ' points</p><div class="goal-progress"><i style="width:' + percent + '%"></i></div><div class="goal-meta"><span>' + percent + '% complete</span><span>' + remaining.toLocaleString() + ' to go</span></div><button class="goal-box" data-edit-goal>Change reward goal</button>') + '</div>';
        var edit = goal.querySelector("[data-edit-goal]"), save = goal.querySelector("[data-save-goal]");
        if (edit) edit.onclick = function () { renderGoal(true); };
        if (save) save.onclick = function () { var next = { brand: goal.querySelector("[data-goal-brand]").value, amount: Number(goal.querySelector("[data-goal-amount]").value) }; localStorage.setItem(goalKey, JSON.stringify(next)); renderGoal(false); };
      }
      fetch("/api/rewards/me", { credentials: "include" }).then(function (response) { return response.ok ? response.json() : null; }).then(function (payload) { pointBalance = Number(payload && payload.rewardPoints || 0); renderGoal(false); if (cashMode) renderCashControls(); }).catch(function () { renderGoal(false); });
      function isGift() { return Boolean(selectedBrand); }
      function renderCashControls() {
        var range = cashControls.querySelector("[data-cash-range]"), input = cashControls.querySelector("[data-cash-input]"), output = cashControls.querySelector("[data-cash-output]"), note = cashControls.querySelector("[data-cash-note]"), maxCents = 10000, pointsNeeded;
        cashControls.hidden = !cashMode;
        if (!cashMode) return;
        options.hidden = true; prompt.hidden = true;
        selectedCashCents = Math.max(100, Math.min(maxCents, Math.round(Number(selectedCashCents) || 100)));
        range.disabled = false; input.disabled = false; range.max = String(maxCents); range.value = String(selectedCashCents); input.max = (maxCents / 100).toFixed(2); input.value = (selectedCashCents / 100).toFixed(2);
        output.textContent = "$" + (selectedCashCents / 100).toFixed(2);
        pointsNeeded = selectedCashCents * 10;
        note.textContent = pointBalance >= pointsNeeded ? pointsNeeded.toLocaleString() + " points will be added to your RBLXTools balance instantly." : "You need " + (pointsNeeded - pointBalance).toLocaleString() + " more approved points for this amount.";
        if (title.textContent !== "RBLXTools Cash") title.textContent = "RBLXTools Cash"; price.textContent = (selectedCashCents * 10).toLocaleString() + " PTS";
        desc.textContent = "Convert approved RBLX Points directly into RBLXTools Cash. This is not a gift card.";
        terms.textContent = "The amount is credited instantly to your RBLXTools balance and can be selected to the cent.";
        redeem.textContent = pointBalance >= pointsNeeded ? "Convert to RBLXTools Cash" : "Not enough points"; redeem.disabled = pointBalance < pointsNeeded;
        range.oninput = function () { selectedCashCents = Number(range.value); renderCashControls(); };
        input.oninput = function () { selectedCashCents = Math.round(Number(input.value) * 100); renderCashControls(); };
      }
      new MutationObserver(function () {
        var showingCash = /RBLXTools Cash/i.test(String(title.textContent || ""));
        if (!showingCash) {
          cashMode = false;
          cashControls.hidden = true;
          return;
        }
        if (!cashMode) {
          cashMode = true;
          renderCashControls();
        }
      }).observe(title, { childList: true, characterData: true, subtree: true });
      function renderOptions() {
        var gift = isGift(), base = selectedBasePoints; options.hidden = !gift; prompt.hidden = !gift; cashControls.hidden = true;
        if (!gift) return;
        options.innerHTML = amounts.map(function (amount) { return '<button type="button" class="' + (selectedAmount === amount ? "selected" : "") + '" data-amount="' + amount + '">$' + amount + " gift card</button>"; }).join("");
        options.querySelectorAll("button").forEach(function (button) { button.onclick = function () { selectedAmount = Number(button.dataset.amount); renderOptions(); }; });
        title.textContent = "$" + selectedAmount + " " + selectedBrand;
        price.textContent = Math.round(base * selectedAmount / 5).toLocaleString() + " PTS";
        redeem.textContent = "Request $" + selectedAmount + " gift card";
      }
      document.addEventListener("click", function (event) {
        var card = event.target.closest(".reward");
        if (!card) return;
        setTimeout(function () { cashMode = String(card.dataset.id || "") === "cash"; selectedBrand = cashMode ? "" : String(card.dataset.rewardBrand || ""); selectedBasePoints = Number(card.dataset.rewardBasePoints || 0); selectedAmount = 5; selectedCashCents = 100; if (cashMode) renderCashControls(); else { renderOptions(); if (isGift()) { desc.textContent = "Choose $5, $10, $25, $50, or $100. Point costs scale from this card’s $5 price."; terms.textContent = "Your request is shown in Account Overview and fulfilled within 1-7 days."; } } }, 0);
      });
      redeem.onclick = async function () {
        if (cashMode) {
          if (pointBalance < 1000) return alert("You need at least 1,000 approved RBLX Points to convert RBLXTools Cash.");
          redeem.disabled = true;
          try {
            var cashResponse = await fetch("/api/rewards/redeem-cash", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cashCents: selectedCashCents }) });
            var cashPayload = await cashResponse.json().catch(function () { return {}; });
            if (!cashResponse.ok) throw Error(cashPayload.error || "Could not convert your points.");
            pointBalance = Math.max(0, Number(cashPayload.rewardPoints) || 0);
            var pointsElement = document.getElementById("points"); if (pointsElement) pointsElement.textContent = pointBalance.toLocaleString();
            try { window.dispatchEvent(new CustomEvent("rblxtools-reward-points-balance", { detail: { rewardPoints: pointBalance } })); } catch (_) {}
            fetch("/referrals/me", { credentials: "include" }).then(function (response) { return response.ok ? response.json() : null; }).then(function (payload) { var balance = document.getElementById("rblxShellReferralBalance"); if (balance && payload && payload.referral) balance.textContent = "$" + ((Number(payload.referral.totalBalanceCents) || 0) / 100).toFixed(2); }).catch(function () {});
            alert("$" + (selectedCashCents / 100).toFixed(2) + " was added to your RBLXTools balance.");
            modal.hidden = true;
          } catch (error) { alert(error.message); }
          finally { redeem.disabled = false; }
          return;
        }
        if (!isGift()) return alert("This reward is not available for redemption yet.");
        var basePoints = selectedBasePoints;
        redeem.disabled = true;
        try { var response = await fetch("/api/rewards/redeem", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brand: selectedBrand, amount: selectedAmount, basePoints: basePoints }) }), payload = await response.json().catch(function () { return {}; }); if (!response.ok) throw Error(payload.error || "Could not submit this request."); alert("Your gift-card request is pending fulfillment."); modal.hidden = true; } catch (error) { alert(error.message); } finally { redeem.disabled = false; }
      };

      // The rewards page has some older inline handlers which also populate the
      // shared modal.  Give those handlers a moment to finish, then make this
      // controller the single owner of the amount controls.  This prevents a
      // cash slider from being left behind when the next reward is a gift card.
      function removeLegacyAmountControls() {
        Array.prototype.forEach.call(price.parentNode.querySelectorAll(".modal-options, .modal-options-prompt, .cash-conversion"), function (node) {
          node.remove();
        });
      }
      function setModalCopyText(nextTitle, nextDescription, nextTerms, nextPrice) {
        title.textContent = nextTitle;
        if (desc) desc.textContent = nextDescription;
        if (terms) terms.textContent = nextTerms;
        price.textContent = nextPrice;
      }
      function redeemCash() {
        return (async function () {
          var pointsNeeded = selectedCashCents * 10;
          if (pointBalance < pointsNeeded) return alert("You need more approved RBLX Points for this cash amount.");
          redeem.disabled = true;
          try {
            var response = await fetch("/api/rewards/redeem-cash", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cashCents: selectedCashCents }) });
            var payload = await response.json().catch(function () { return {}; });
            if (!response.ok) throw Error(payload.error || "Could not convert your points.");
            pointBalance = Math.max(0, Number(payload.rewardPoints) || 0);
            var pointsElement = document.getElementById("points");
            if (pointsElement) pointsElement.textContent = pointBalance.toLocaleString();
            try { window.dispatchEvent(new CustomEvent("rblxtools-reward-points-balance", { detail: { rewardPoints: pointBalance } })); } catch (_) {}
            alert("$" + (selectedCashCents / 100).toFixed(2) + " was added to your RBLXTools balance.");
            modal.hidden = true;
          } catch (error) { alert(error.message); }
          finally { redeem.disabled = false; }
        }());
      }
      function redeemGiftCard() {
        return (async function () {
          redeem.disabled = true;
          try {
            var response = await fetch("/api/rewards/redeem", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brand: selectedBrand, amount: selectedAmount, basePoints: selectedBasePoints }) });
            var payload = await response.json().catch(function () { return {}; });
            if (!response.ok) throw Error(payload.error || "Could not submit this request.");
            alert("Your gift-card request is pending fulfillment.");
            modal.hidden = true;
          } catch (error) { alert(error.message); }
          finally { redeem.disabled = false; }
        }());
      }
      function mountCashConversion() {
        if (giftCashGuard) { giftCashGuard.disconnect(); giftCashGuard = null; }
        var cash = document.createElement("section");
        cash.className = "cash-conversion";
        cash.innerHTML = '<div class="cash-conversion-head"><span>Choose exact cash amount</span><small>10 points = $0.01</small></div><input type="range" min="100" max="10000" step="1" value="100" data-cash-range><div class="cash-conversion-values"><output data-cash-output>$1.00</output><label>$<input type="number" min="1" max="100" step="0.01" value="1.00" inputmode="decimal" data-cash-input></label></div><div class="cash-conversion-note" data-cash-note></div>';
        price.parentNode.insertBefore(cash, price);
        var range = cash.querySelector("[data-cash-range]"), input = cash.querySelector("[data-cash-input]"), output = cash.querySelector("[data-cash-output]"), note = cash.querySelector("[data-cash-note]");
        function syncCashAmount(nextCents) {
          selectedCashCents = Math.max(100, Math.min(10000, Math.round(Number(nextCents) || 100)));
          var pointsNeeded = selectedCashCents * 10;
          range.value = String(selectedCashCents);
          input.value = (selectedCashCents / 100).toFixed(2);
          output.textContent = "$" + (selectedCashCents / 100).toFixed(2);
          note.textContent = pointBalance >= pointsNeeded ? pointsNeeded.toLocaleString() + " points will be added to your RBLXTools balance instantly." : "You need " + (pointsNeeded - pointBalance).toLocaleString() + " more approved points for this amount.";
          setModalCopyText("RBLXTools Cash", "Convert approved RBLX Points directly into RBLXTools Cash. This is not a gift card.", "The selected amount is credited instantly to your RBLXTools balance.", pointsNeeded.toLocaleString() + " PTS");
          redeem.textContent = pointBalance >= pointsNeeded ? "Convert to RBLXTools Cash" : "Not enough points";
          redeem.disabled = pointBalance < pointsNeeded;
        }
        range.addEventListener("input", function () { syncCashAmount(range.value); });
        input.addEventListener("input", function () { syncCashAmount(Math.round(Number(input.value) * 100)); });
        redeem.onclick = redeemCash;
        syncCashAmount(selectedCashCents);
      }
      function mountGiftCardAmounts() {
        if (giftCashGuard) giftCashGuard.disconnect();
        function removeGiftCashControls() {
          Array.prototype.forEach.call(price.parentNode.querySelectorAll(".cash-conversion"), function (node) { node.remove(); });
        }
        // Other legacy rewards listeners may run after this controller. Keep the
        // cash-only panel out for the entire gift-card modal, not just one frame.
        giftCashGuard = new MutationObserver(removeGiftCashControls);
        giftCashGuard.observe(price.parentNode, { childList: true, subtree: true });
        // A gift card has fixed denominations.  Remove every cash-only control
        // before adding those choices so no old slider can survive a modal swap.
        removeGiftCashControls();
        var prompt = document.createElement("p"), giftOptions = document.createElement("div");
        prompt.className = "modal-options-prompt";
        prompt.innerHTML = "<b>Select a gift-card amount:</b>";
        giftOptions.className = "modal-options";
        price.parentNode.insertBefore(prompt, price);
        price.parentNode.insertBefore(giftOptions, price);
        function syncGiftAmount(nextAmount) {
          selectedAmount = Number(nextAmount) || 5;
          giftOptions.innerHTML = amounts.map(function (amount) { return '<button type="button" class="' + (selectedAmount === amount ? "selected" : "") + '" data-amount="' + amount + '">$' + amount + " gift card</button>"; }).join("");
          giftOptions.querySelectorAll("button").forEach(function (button) { button.onclick = function () { syncGiftAmount(button.dataset.amount); }; });
          setModalCopyText("$" + selectedAmount + " " + selectedBrand, "Choose $5, $10, $25, $50, or $100. Point costs scale from this card's $5 price.", "Your request is shown in Account Overview and fulfilled within 1-7 days.", Math.round(selectedBasePoints * selectedAmount / 5).toLocaleString() + " PTS");
          redeem.textContent = "Request $" + selectedAmount + " gift card";
          redeem.disabled = false;
        }
        redeem.onclick = redeemGiftCard;
        syncGiftAmount(selectedAmount);
      }
      function configureRewardModal(card) {
        if (!card || !modal || modal.hidden) return;
        var isCashReward = String(card.dataset.id || "") === "cash";
        selectedAmount = 5;
        selectedCashCents = 100;
        selectedBrand = isCashReward ? "" : String(card.dataset.rewardBrand || "");
        selectedBasePoints = Number(card.dataset.rewardBasePoints || 0);
        if (!isCashReward && !selectedBrand) return;
        cashMode = isCashReward;
        removeLegacyAmountControls();
        if (isCashReward) mountCashConversion();
        else mountGiftCardAmounts();
      }
      document.addEventListener("click", function (event) {
        var card = event.target.closest(".reward");
        if (!card) return;
        // This runs after the inline legacy reward listener (which waits 25ms).
        window.setTimeout(function () { configureRewardModal(card); }, 60);
      });
    }, 0);
  }

  function initGlobalBounty() {
    if (document.getElementById("rblxGlobalBounty")) return;
    var tray = document.createElement("aside"), cards = Object.create(null), timers = Object.create(null);
    tray.id = "rblxGlobalBounty"; tray.className = "rblx-global-bounty-tray"; tray.hidden = true; document.body.appendChild(tray);
    function removeCard(id) { if (timers[id]) { window.clearInterval(timers[id]); delete timers[id]; } if (cards[id]) { cards[id].remove(); delete cards[id]; } if (!tray.children.length) tray.hidden = true; }
    function updateCard(bounty) {
      var id = String(bounty.id), card = cards[id];
      if (!card) {
        card = document.createElement("section"); card.className = "rblx-global-bounty"; card.dataset.bountyId = id;
        card.style.setProperty("--bounty-y", String(Number(bounty.positionPercent) || 40) + "%");
        card.innerHTML = '<div class="rblx-global-bounty-head"><small>Global bounty</small><span class="rblx-global-bounty-count">0/1</span></div><strong class="rblx-global-bounty-reward"></strong><div class="rblx-global-bounty-track"><i></i></div><button type="button">Claim bounty</button>';
        card.querySelector("button").addEventListener("click", function () { claim(bounty.id, card); }); cards[id] = card; tray.appendChild(card);
      }
      card.querySelector(".rblx-global-bounty-reward").textContent = bounty.reward && bounty.reward.label || "Mystery reward";
      card.querySelector(".rblx-global-bounty-count").textContent = "0/1";
      var bar = card.querySelector("i"), expiresAt = Date.parse(bounty.expiresAt), createdAt = Date.parse(bounty.createdAt), fallbackDuration = 25000;
      // A bad or missing timestamp used to produce "NaN%", which left the
      // CSS default (a full bar) visible forever. Always use a real countdown.
      if (!Number.isFinite(expiresAt)) expiresAt = Date.now() + fallbackDuration;
      var duration = Math.max(1, Number.isFinite(createdAt) ? expiresAt - createdAt : fallbackDuration);
      function tick() { var remaining = Math.max(0, expiresAt - Date.now()), percent = Math.max(0, Math.min(100, (remaining / duration) * 100)); bar.style.width = percent.toFixed(2) + "%"; if (!remaining) removeCard(id); }
      if (!timers[id]) { tick(); timers[id] = window.setInterval(tick, 100); }
    }
    function show(data) {
      var active = Array.isArray(data && data.bounties) ? data.bounties : (data && data.active ? [data.active] : []);
      var ids = Object.create(null); active.filter(function (bounty) { return bounty && bounty.id && new Date(bounty.expiresAt).getTime() > Date.now(); }).forEach(function (bounty) { ids[String(bounty.id)] = true; updateCard(bounty); });
      Object.keys(cards).forEach(function (id) { if (!ids[id]) removeCard(id); }); tray.hidden = !tray.children.length;
    }
    function refresh() { fetch(API_BASE + "/api/global-bounty", { credentials: "include" }).then(function (r) { return r.json(); }).then(show).catch(function () {}); }
    function claim(id, card) {
      if (!(shellState.currentUser && shellState.currentUser.loggedIn)) { window.location.href = "./login?next=" + encodeURIComponent(window.location.pathname); return; }
      var button = card.querySelector("button"); button.disabled = true; button.textContent = "Claiming…";
      fetch(API_BASE + "/api/global-bounty/" + encodeURIComponent(id) + "/claim", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + getToken() } })
        .then(function (r) { return r.json().then(function (body) { if (!r.ok) throw new Error(body.error || "This bounty was already claimed."); return body; }); })
        .then(function () { card.querySelector(".rblx-global-bounty-count").textContent = "1/1"; card.querySelector(".rblx-global-bounty-reward").textContent = "Reward delivered!"; button.hidden = true; window.setTimeout(function () { removeCard(String(id)); refresh(); }, 1200); refreshMembershipStateFromServer(); refreshMemberRewards(); })
        .catch(function (error) { card.querySelector(".rblx-global-bounty-reward").textContent = error.message || "This bounty was already claimed."; button.disabled = true; });
    }
    window.addEventListener("rblxtools-global-bounty", function (event) { show(event && event.detail ? event.detail : {}); });
    refresh(); window.setInterval(refresh, 15000);
  }

  enhanceRewardsGiftCardPicker();
  // Several legacy tool pages load this shared script before their <main>.
  // Mounting immediately created an empty shell over content the HTML parser
  // had not inserted yet. Waiting for parsing means the shell and tool DOM are
  // moved together in a single frame on every page.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initShell, { once: true });
  else initShell();
}());
