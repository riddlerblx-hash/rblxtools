(function () {
  function mount(root, signal) {
      var pricingHeaders = {};
      try {
        var pricingToken = localStorage.getItem('rblxtools_auth_token');
        if (pricingToken) pricingHeaders.Authorization = 'Bearer ' + pricingToken;
      } catch (_) {}
      // The HTML contains standard prices. Personalized offers and XP must not block navigation.
      var initialQuote = window.rblxInitialBotQuote;
      delete window.rblxInitialBotQuote;
      function requestQuote() {
        return fetch('/store/discord-bot-license-pricing', { credentials:'same-origin', headers:pricingHeaders, cache:'no-store', signal:signal });
      }
      var quote = initialQuote ? initialQuote.then(function(response) { return response || requestQuote(); }) : requestQuote();
      quote.then(function(response) {
        if (!response.ok) throw Error('Pricing is unavailable.');
        return response.json();
      }).then(function(prices) {
        if (signal.aborted) return;
        var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
        ['week', 'month', 'year', 'lifetime'].forEach(function(term) {
          var price = prices[term];
          var amount = root.querySelector('#'+'license-price-' + term);
          if (!amount) return;
          var hasOffer = Boolean(term !== 'lifetime' && price && Number.isInteger(price.firstPayment) && price.firstPayment < price.unitAmount);
          amount.textContent = price ? money.format((hasOffer ? price.firstPayment : price.unitAmount) / 100) : 'Currently unavailable';
          var offer = root.querySelector('#'+'license-offer-' + term);
          var originalPrice = root.querySelector('#'+'license-original-' + term);
          var badge = root.querySelector('#'+'license-badge-' + term);
          if (offer) offer.hidden = !hasOffer;
          if (originalPrice) originalPrice.hidden = !hasOffer;
          if (badge) badge.hidden = !hasOffer;
          if (hasOffer) {
            var regular = money.format(price.unitAmount / 100);
            originalPrice.textContent = regular;
            offer.textContent = 'First year for eligible buyers. Renews at ' + regular + ' per year.';
          }
          var xp = root.querySelector('#'+'license-xp-' + term);
          xp.hidden = !price || !Number.isFinite(price.purchaseXp);
          if (!xp.hidden) xp.textContent = '+' + price.purchaseXp.toLocaleString() + ' XP';
          amount.classList.toggle('license-price-unavailable', !price);
          root.querySelector('#'+'license-period-' + term).textContent = price && term !== 'lifetime' && !hasOffer ? ' / ' + price.period.replace(/^every (?:1 )?/, '') : '';
          root.querySelector('#'+'license-buy-' + term).hidden = !price;
        });
        root.querySelector('#license-pricing-status').hidden = true;
        root.querySelector('#license-pricing-grid').hidden = false;
      }).catch(function() {
        if (signal.aborted) return;
        var status=root.querySelector('#'+'license-pricing-status');
        root.querySelector('#license-offer-year').hidden = true;
        status.textContent='Showing standard prices. Checkout will confirm any eligible offers.';
        status.hidden=false;
      });
      root.querySelector('#'+'manageBotBilling').addEventListener('click', async function () {
        var button = this, status = root.querySelector('#'+'botBillingStatus');
        var headers = { 'Content-Type': 'application/json' };
        try {
          var token = localStorage.getItem('rblxtools_auth_token');
          if (token) headers.Authorization = 'Bearer ' + token;
        } catch (_) {}
        button.disabled = true;
        button.textContent = 'Opening Stripe…';
        status.textContent = '';
        try {
          var response = await fetch('/auth/create-portal-session', { method: 'POST', credentials: 'same-origin', headers: headers, body: JSON.stringify({ returnTo: 'discord-bot' }) });
          if (signal.aborted) return;
          if (response.status === 401) {
            window.top.location.assign('/login?next=' + encodeURIComponent('/discord-bot'));
            return;
          }
          var result = await response.json();
          if (!response.ok || !result.url) throw Error(result.error || 'Stripe billing is temporarily unavailable.');
          if (!signal.aborted) window.top.location.assign(result.url);
        } catch (error) {
          var message = error.message || 'Stripe billing is temporarily unavailable.';
          if (!window.RBLXToolsToast?.showResult?.(status, message, 'error')) status.textContent = message;
          button.disabled = false;
          button.textContent = 'Manage your billing in Stripe';
        }
      });
      fetch('/discord-bot/profile',{credentials:'same-origin',signal:signal}).then(function(response){return response.ok?response.json():null;}).then(function(profile){if(signal.aborted||!profile||!profile.ok)return;var avatar=root.querySelector('#'+'botProfileAvatar'),invite=root.querySelector('#'+'botProfileInvite'),name=root.querySelector('#'+'botProfileName');if(profile.avatarUrl)avatar.src=profile.avatarUrl;if(profile.name)name.innerHTML=String(profile.name).replace(/[&<>"']/g,function(character){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character];})+' <span class="bot-app">APP</span>';if(profile.inviteUrl)invite.href=profile.inviteUrl;else invite.hidden=true;}).catch(function(){});

  }

  const pages = window.RBLXToolsStorePages ||= {};
  pages["discord-bot"] = mount;
  const initial = document.querySelector('main[data-rblx-store-page="discord-bot"]');
  if (document.currentScript?.hasAttribute("data-rblx-store-entry") && initial && initial.dataset.rblxStoreMounted !== "true") {
    initial.dataset.rblxStoreMounted = "true";
    const controller = new AbortController();
    initial.rblxStoreController = controller;
    mount(initial, controller.signal);
  }
})();
