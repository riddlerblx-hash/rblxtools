(function () {
  var gallery = document.getElementById('ugcCommunityGallery');
  var page = document.querySelector('.community-page');
  if (!gallery || !page) return;

  var state = { items: [], active: null, viewer: null, viewerTimer: 0, communityPollTimer: 0 };
  var pendingAssetFeedback = new Map();
  var assetCatalogRequest = null;
  var assetCatalogLoaded = false;
  var assetCatalogError = false;
  // The Community reader is owned here. Keep it on the server's current reaction
  // state instead of reviving the retired client-side reaction cache.
  window.setTimeout(function () {
    var readerFixStyle = document.createElement('style');
    readerFixStyle.textContent =
      '.ai-community-reader{align-items:center;padding:24px;overflow:auto}' +
      '.ai-community-reader-card{width:min(1240px,calc(100vw - 48px));max-height:calc(100vh - 48px);overflow:auto;padding:28px;display:grid;grid-template-columns:minmax(0,1.55fr) minmax(330px,.75fr);gap:0 26px;border:1px solid rgba(150,195,250,.26);border-radius:18px;background:#101926;box-shadow:0 30px 90px rgba(0,0,0,.5)}' +
      '.ai-community-reader-card::before{display:none}.ai-community-reader-card>small,.ai-community-reader-card>h2,.ai-community-reader-card>.ai-community-reader-body{grid-column:1;position:relative;z-index:1;margin-left:0;margin-right:0}.ai-community-reader-card>small{margin-top:0}.ai-community-reader-card>.ai-community-reader-body{min-height:0;margin-bottom:26px;padding:24px;border:1px solid rgba(150,195,250,.18);border-radius:14px;background:linear-gradient(180deg,rgba(19,31,51,.98),rgba(10,18,31,.98));box-shadow:inset 0 1px rgba(255,255,255,.03)}' +
      '.ai-community-reader-actions{grid-column:2;grid-row:1;position:relative;z-index:1;align-self:start;margin:0 0 12px;padding:14px;border:1px solid rgba(150,195,250,.24);border-radius:15px;background:#101926;box-shadow:0 18px 45px rgba(0,0,0,.28)}' +
      '.ai-community-reader-comments{grid-column:2;grid-row:2 / span 3;position:relative;z-index:1;min-height:0;max-height:none;overflow:visible;margin:0;padding:18px 18px 24px;border:1px solid rgba(150,195,250,.24);border-radius:15px;background:#101926;box-shadow:0 18px 45px rgba(0,0,0,.28)}' +
      '.ai-community-reader-form{padding-bottom:8px}.ai-community-reader-form button{margin-bottom:0}.ai-community-comment-avatar.rblx-shell-chat-avatar-button{width:31px;height:31px;padding:0;border:0;background:transparent}.ai-community-comment-avatar .rblx-shell-chat-avatar{width:31px;height:31px}.ai-community-comment-head .rblx-shell-chat-name-text{font-size:12px}.ai-community-comment-head .rblx-shell-chat-plus-mark{margin-left:2px}' +
      '@media(max-width:860px){.ai-community-reader{align-items:start;padding:14px}.ai-community-reader-card{display:block;width:min(760px,100%);max-height:none;padding:20px}.ai-community-reader-card>.ai-community-reader-body{margin-bottom:18px}.ai-community-reader-actions,.ai-community-reader-comments{margin-top:12px}.ai-community-reader-comments{padding-bottom:20px}}';
    document.head.appendChild(readerFixStyle);

    function placeCommunityOwnerMenus() {
      document.querySelectorAll('.ai-community-card').forEach(function (card) {
        var menu = card.querySelector('.ai-community-card-menu');
        if (menu && menu.parentNode !== card) card.appendChild(menu);
      });
    }

    loadCommunityPosts = function () {
      return Promise.all([request('/api/community-session').catch(function () { return { authenticated: false, viewer: null }; }), request('/api/community-posts')]).then(function (responses) {
        var session = responses[0];
        var payload = responses[1];
        state.communityViewer = session.authenticated ? session.viewer : null;
        state.communityPosts = Array.isArray(payload.posts) ? payload.posts : [];
        state.communityCanCreateAll = Boolean(state.communityViewer?.canManageAll || payload.canCreateAll);
        if (state.communityViewer?.id) state.communityPosts.forEach(function (post) {
          post.viewerId = String(state.communityViewer.id);
          post.viewerCanManage = Boolean(post.viewerCanManage || String(post.authorId || '') === String(state.communityViewer.id) || state.communityViewer.canManageAll);
          if (String(post.authorId || '') === String(state.communityViewer.id) && state.communityViewer.avatarUrl) post.authorAvatarUrl = state.communityViewer.avatarUrl;
          (post.comments || []).forEach(function (comment) { if (String(comment.userId || '') === String(state.communityViewer.id) && state.communityViewer.avatarUrl) comment.avatarUrl = state.communityViewer.avatarUrl; });
        });
        setCommunityCreateOptions();
        updateCommunityCreateVisibility();
        render();
        placeCommunityOwnerMenus();
        normalizeCommunityMenus(document.getElementById('aiAssetsGrid'));
        openCommunityHashTarget();
        return true;
      }).catch(function (error) {
        if (!isAssetTab(state.currentTab)) document.getElementById('aiAssetsGrid').innerHTML = '<div class="ai-community-empty">' + escapeHtml(error.message) + '</div>';
        return false;
      });
    };

    function communityStatusMarkup(post) {
      var status = String(post.status || 'open');
      if (status === 'resolved') return '<span class="ai-community-status is-resolved">Resolved</span>';
      if (status === 'known') return '<span class="ai-community-status is-known">Known issue</span>';
      return (post.category === 'bug-report' || post.category === 'known-issue') ? '<span class="ai-community-status is-open">Unresolved</span>' : '';
    }

    function communityFeedbackStars(post) {
      var rating = Math.max(0, Math.min(5, Number(post.rating || 0) || 0));
      if (post.category !== 'feedback' || !rating) return '';
      var stars = '';
      for (var index = 1; index <= 5; index += 1) stars += '<span class="' + (index <= rating ? 'is-filled' : '') + '">&#9733;</span>';
      return '<div class="ai-community-feedback-stars" aria-label="' + rating + ' out of 5 stars">' + stars + '</div>';
    }

    function communityPostMenu(post, reader) {
      if (!post.viewerCanManage) return '';
      var actions = '';
      if (post.viewerIsAdmin) actions += '<button ' + (reader ? 'data-community-reader-manage' : 'data-community-post-manage') + '="pin" data-post-id="' + escapeHtml(post.id) + '">' + (post.pinned ? 'Unpin post' : 'Pin post') + '</button>';
      actions += '<button ' + (reader ? 'data-community-reader-manage' : 'data-community-post-manage') + '="edit" data-post-id="' + escapeHtml(post.id) + '">Edit post</button><button ' + (reader ? 'data-community-reader-manage' : 'data-community-post-manage') + '="delete" data-post-id="' + escapeHtml(post.id) + '">Delete post</button>';
      if (post.viewerIsAdmin && (post.category === 'bug-report' || post.category === 'known-issue')) {
        var actionAttribute = reader ? 'data-community-reader-manage' : 'data-community-post-manage';
        actions += '<button ' + actionAttribute + '="mark-resolved" data-post-id="' + escapeHtml(post.id) + '">Mark as resolved</button><button ' + actionAttribute + '="mark-known" data-post-id="' + escapeHtml(post.id) + '">Mark as known</button><button ' + actionAttribute + '="mark-unresolved" data-post-id="' + escapeHtml(post.id) + '">Mark as unresolved</button>';
      }
      return '<div class="' + (reader ? 'ai-community-reader-menu' : 'ai-community-card-menu') + '"><button type="button" class="ai-community-menu-trigger" data-community-menu-toggle aria-label="Post settings">&#8942;</button><div hidden>' + actions + '</div></div>';
    }

    renderCommunityPosts = function () {
      var tab = state.currentTab;
      var posts = state.communityPosts.filter(function (post) { return String(post.category || '') === tab || (tab === 'known-issue' && String(post.status || '') === 'known'); });
      if ((tab === 'bug-report' || tab === 'known-issue') && state.communityFilter && state.communityFilter !== 'all') posts = posts.filter(function (post) { return state.communityFilter === 'resolved' ? String(post.status || 'open') === 'resolved' : String(post.status || 'open') !== 'resolved'; });
      document.querySelector('.ai-assets-title').textContent = communityLabels[tab] || 'Community';
      document.querySelector('.ai-assets-copy').textContent = 'RBLXTools community updates and member conversations.';
      var grid = document.getElementById('aiAssetsGrid');
      grid.className = 'ai-community-strip' + (tab === 'bug-report' ? ' is-bug-reports' : '');
      grid.innerHTML = posts.length ? posts.map(function (post) {
        var menu = communityPostMenu(post, false);
        var status = communityStatusMarkup(post);
        return '<article class="ai-community-card is-status-' + escapeHtml(String(post.status || 'open')) + '"><button class="ai-community-topic" type="button" data-open-community-post="' + escapeHtml(post.id) + '"><small>' + escapeHtml(communityLabels[post.category] || 'Community') + ' &middot; ' + timeAgo(post.createdAt || post.created_at) + '</small>' + status + '<h2>' + escapeHtml(post.title || 'Community post') + '</h2>' + communityFeedbackStars(post) + '<p>' + escapeHtml(post.body || post.content || '') + '</p></button><div class="ai-community-topic-footer"><button class="ai-community-card-heart' + (post.liked ? ' is-active' : '') + '" type="button" data-community-card-like="' + escapeHtml(post.id) + '">' + (post.liked ? '&#9829;' : '&#9825;') + ' <b>' + postLikeCount(post) + '</b></button><span>' + postCommentCount(post) + ' comments</span>' + menu + '</div></article>';
      }).join('') : '<div class="ai-community-empty">No posts in this section yet.</div>';
    };

    setCommunityToolbar = function () {
      var toolbar = document.querySelector('.ai-assets-toolbar');
      if (isAssetTab(state.currentTab)) {
        toolbar.hidden = false;
        toolbar.innerHTML = '<select class="ai-assets-filter" id="aiAssetsSort"><option value="new">Newest</option><option value="popular">Most popular</option></select>';
        return;
      }
      var hasReportFilter = state.currentTab === 'known-issue' || state.currentTab === 'bug-report';
      toolbar.hidden = !hasReportFilter;
      if (!hasReportFilter) {
        toolbar.replaceChildren();
        return;
      }
      if (hasReportFilter) {
        toolbar.innerHTML = '<select class="ai-assets-filter" id="aiCommunityFilter"><option value="all">All reports</option><option value="unresolved">Unresolved</option><option value="resolved">Resolved</option></select>';
        document.getElementById('aiCommunityFilter').value = state.communityFilter || 'all';
      }
    };

    startCommunityPostPolling = function (id) {
      clearInterval(state.communityPollTimer);
      state.communityPollTimer = setInterval(function () {
        if (!state.activeCommunityPost || String(state.activeCommunityPost.id) !== String(id)) return;
        loadCommunityPosts();
      }, 45000);
    };
    setCommunityToolbar();

    communityAvatar = function (comment) {
      var url = String(comment.avatarUrl || '');
      var name = String(comment.authorName || 'Member');
      var image = /^(?:https?:|\/|data:image\/)/i.test(url)
        ? '<img class="rblx-shell-chat-avatar-image" src="' + escapeHtml(url) + '" alt="" loading="eager" decoding="sync" /><span class="rblx-shell-chat-avatar-fallback" style="display:none">' + escapeHtml(initials(name)) + '</span>'
        : '<span class="rblx-shell-chat-avatar-fallback">' + escapeHtml(initials(name)) + '</span>';
      return '<button class="ai-community-comment-avatar rblx-shell-chat-avatar-button" type="button" data-community-profile="' + escapeHtml(comment.userId || '') + '"><span class="rblx-shell-chat-avatar' + (url ? ' has-image' : '') + '">' + image + '</span></button>';
    };

    communityCommentMarkup = function (comment, post, depth) {
      var isOwner = String(post.viewerId || '') === String(comment.userId || '');
      var isPostOwner = String(post.authorId || '') === String(post.viewerId || '');
      var canManage = isOwner || isPostOwner;
      var pinned = String(post.pinnedCommentId || '') === String(comment.id || '');
      var plan = String(comment.plan || '').toLowerCase();
      var isPro = plan === 'pro';
      var isPlus = plan === 'plus';
      var nameClass = 'rblx-shell-chat-name-text' + (isPro ? ' is-pro' : (isPlus ? ' is-plus' : ''));
      var planMark = isPro ? '<span class="rblx-shell-chat-plus-mark is-pro">&#128736;</span>' : (isPlus ? '<span class="rblx-shell-chat-plus-mark">+</span>' : '');
      var reactions = '<button class="' + (comment.viewerReaction === 'like' ? 'is-active' : '') + '" data-community-comment-action="react" data-comment-id="' + escapeHtml(comment.id) + '" data-vote="like">&#9825; ' + Number(comment.likes || 0) + '</button><button class="' + (comment.viewerReaction === 'dislike' ? 'is-active' : '') + '" data-community-comment-action="react" data-comment-id="' + escapeHtml(comment.id) + '" data-vote="dislike">&#128078; ' + Number(comment.dislikes || 0) + '</button><button data-community-reply="' + escapeHtml(comment.id) + '">Reply</button>';
      var menu = canManage || isPostOwner ? '<div class="ai-community-comment-menu"><button type="button" class="ai-community-menu-trigger" data-community-menu-toggle aria-label="Comment settings">&#8942;</button><div class="ai-community-comment-menu-menu" hidden>' + (isOwner ? '<button data-community-comment-action="edit" data-comment-id="' + escapeHtml(comment.id) + '">Edit</button>' : '') + (canManage ? '<button data-community-comment-action="delete" data-comment-id="' + escapeHtml(comment.id) + '">Delete</button>' : '') + (isPostOwner ? '<button data-community-comment-action="pin" data-comment-id="' + escapeHtml(comment.id) + '">' + (pinned ? 'Unpin' : 'Pin') + '</button>' : '') + '</div></div>' : '';
      var children = (post.comments || []).filter(function (entry) { return String(entry.parentId || '') === String(comment.id); }).map(function (entry) { return communityCommentMarkup(entry, post, (depth || 0) + 1); }).join('');
      return '<article class="ai-community-comment' + ((depth || 0) ? ' is-reply' : '') + '" data-live-author="' + escapeHtml(comment.userId || '') + '">' + communityAvatar(comment) + '<div class="ai-community-comment-main">' + (pinned ? '<div class="ai-community-pinned">Pinned by post owner</div>' : '') + '<div class="ai-community-comment-head"><strong class="' + nameClass + '" data-community-profile="' + escapeHtml(comment.userId || '') + '">' + escapeHtml(comment.authorName || 'Member') + '</strong>' + planMark + '<span class="ai-community-comment-time">' + timeAgo(comment.createdAt) + (comment.editedAt ? ' · Edited' : '') + '</span>' + menu + '</div><p class="ai-community-comment-text">' + escapeHtml(comment.body || '') + '</p><div class="ai-community-comment-tools">' + reactions + '</div>' + children + '</div></article>';
    };

    readerFixStyle.textContent += '.ai-community-reader-article{grid-column:1;grid-row:1 / span 2;min-width:0;padding:28px;border:1px solid rgba(150,195,250,.24);border-radius:16px;background:linear-gradient(180deg,rgba(18,30,49,.98),rgba(9,16,28,.99));box-shadow:0 18px 45px rgba(0,0,0,.28)}.ai-community-owner{display:flex;align-items:center;gap:10px;margin:0 0 20px}.ai-community-owner-avatar{display:grid;place-items:center;width:42px;height:42px;overflow:hidden;padding:0;border:0;border-radius:50%;background:linear-gradient(135deg,#6faeff,#f59b69);color:#07111e;font:900 13px system-ui;cursor:pointer}.ai-community-owner-avatar img{width:100%;height:100%;object-fit:cover}.ai-community-owner-copy{display:grid;gap:3px;min-width:0}.ai-community-owner-copy small{margin:0!important;color:#91a4be}.ai-community-owner-copy .rblx-shell-chat-name-text{font-size:14px}.ai-community-reader-article h2{margin:0;padding:0 0 20px;color:#f4f8ff;font-size:32px;border-bottom:1px solid rgba(150,195,250,.2)}.ai-community-reader-article .ai-community-reader-body{min-height:0;margin:0;padding:22px 0 0;border:0;border-radius:0;background:transparent;white-space:pre-wrap}.ai-community-reader-actions{grid-column:2;grid-row:1}.ai-community-reader-comments{grid-column:2;grid-row:2;display:flex;flex-direction:column;min-height:680px}.ai-community-reader-form{margin-top:auto}@media(max-width:860px){.ai-community-reader-article{padding:20px}.ai-community-reader-article .ai-community-reader-body{min-height:0}.ai-community-reader-comments{min-height:440px}}';

    readerFixStyle.textContent += '.ai-community-reader-card{height:min(760px,calc(100vh - 48px));max-height:calc(100vh - 48px);overflow:hidden;grid-template-rows:auto minmax(0,1fr);align-items:stretch}.ai-community-reader-article{height:100%;min-height:0;display:flex;flex-direction:column}.ai-community-reader-article .ai-community-reader-body{flex:1;min-height:0;overflow:auto}.ai-community-reader-actions{grid-row:1;margin:0 0 12px}.ai-community-reader-comments{grid-row:2;min-height:0;height:100%;overflow:auto}.ai-community-reader-form{padding-top:14px}.ai-community-card-menu:not([open])>div,.ai-community-reader-menu:not([open])>div,.ai-community-comment-menu:not([open])>div{display:none!important}.ai-community-card-menu[open]>div,.ai-community-reader-menu[open]>div,.ai-community-comment-menu[open]>div{display:grid!important}@media(max-width:860px){.ai-community-reader-card{height:auto;max-height:none;overflow:visible}.ai-community-reader-article .ai-community-reader-body{max-height:48vh}.ai-community-reader-comments{height:auto;min-height:440px;overflow:visible}}';

    openCommunityPost = function (id) {
      var post = state.communityPosts.find(function (entry) { return String(entry.id) === String(id); });
      if (!post) return;
      state.activeCommunityPost = post;
      var roots = (post.comments || []).filter(function (comment) { return !comment.parentId; }).sort(function (left, right) { return String(right.id) === String(post.pinnedCommentId) ? 1 : String(left.id) === String(post.pinnedCommentId) ? -1 : new Date(left.createdAt) - new Date(right.createdAt); });
      var comments = roots.map(function (comment) { return communityCommentMarkup(comment, post, 0); }).join('') || '<div class="ai-community-reader-comment">No comments yet.</div>';
      var plan = String(post.authorPlan || '').toLowerCase();
      var ownerMark = plan === 'pro' ? '<span class="rblx-shell-chat-plus-mark is-pro">&#128736;</span>' : (plan === 'plus' ? '<span class="rblx-shell-chat-plus-mark">+</span>' : '');
      var ownerNameClass = 'rblx-shell-chat-name-text' + (plan === 'pro' ? ' is-pro' : (plan === 'plus' ? ' is-plus' : ''));
      var ownerName = String(post.authorName || 'RBLXTools');
      var ownerAvatar = String(post.authorAvatarUrl || '');
      var ownerImage = /^(?:https?:|\/|data:image\/)/i.test(ownerAvatar) ? '<img src="' + escapeHtml(ownerAvatar) + '" alt="" loading="eager" decoding="sync" />' : escapeHtml(initials(ownerName));
      var owner = '<div class="ai-community-owner"><button class="ai-community-owner-avatar" type="button" data-community-profile="' + escapeHtml(post.authorId || '') + '">' + ownerImage + '</button><div class="ai-community-owner-copy"><button class="rblx-shell-chat-name-button" type="button" data-community-profile="' + escapeHtml(post.authorId || '') + '">' + ownerMark + '<span class="' + ownerNameClass + '">' + escapeHtml(ownerName) + '</span></button><small>Posted ' + escapeHtml(timeAgo(post.createdAt || post.created_at)) + '</small></div></div>';
      var postMenu = communityPostMenu(post, true);
      var postStatus = communityStatusMarkup(post);
      var feedbackStars = communityFeedbackStars(post);
      var commentCount = postCommentCount(post);
      var viewer = state.communityViewer || currentCommunityUser();
      var viewerName = String(viewer.name || viewer.display_name || viewer.displayName || viewer.username || 'You');
      var viewerAvatar = String(viewer.avatarUrl || '');
      var viewerAvatarMarkup = /^(?:https?:|\/|data:image\/)/i.test(viewerAvatar) ? '<img src="' + escapeHtml(viewerAvatar) + '" alt="" loading="eager" decoding="sync" />' : escapeHtml(initials(viewerName));
      var composer = '<form class="ai-community-reader-form" id="aiCommunityCommentForm"><div class="ai-community-reader-form-entry"><button class="ai-community-reader-form-avatar" type="button" data-community-profile="' + escapeHtml(viewer.id || viewer.userId || '') + '">' + viewerAvatarMarkup + '</button><input id="aiCommunityComment" type="text" maxlength="600" autocomplete="off" placeholder="Add a comment..." /></div><input id="aiCommunityCommentParent" type="hidden" /><div class="ai-community-reader-form-bar"><button type="button" data-community-comment-cancel="true">Cancel</button><button type="submit">Comment</button></div></form>';
      document.getElementById('aiCommunityReaderCard').innerHTML = '<button class="ai-community-reader-close" type="button" data-close-community-reader="true">&times;</button><article class="ai-community-reader-article">' + postMenu + '<small>' + escapeHtml(communityLabels[post.category] || 'Community') + '</small>' + postStatus + owner + '<h2>' + escapeHtml(post.title || 'Community post') + '</h2>' + feedbackStars + '<div class="ai-community-reader-body">' + escapeHtml(post.body || post.content || '') + '</div></article><div class="ai-community-reader-actions"><button class="ai-community-action like' + (post.liked ? ' is-active' : '') + '" type="button" data-community-like="' + escapeHtml(post.id) + '" aria-label="Like this post"><span class="community-heart">' + (post.liked ? '&#9829;' : '&#9825;') + '</span><b>' + postLikeCount(post) + '</b></button><button class="ai-community-action share" type="button" data-community-share="true" aria-label="Share this post" title="Share"><span>&#8599;</span></button></div><section class="ai-community-reader-comments" id="aiCommunityComments"><h3>Comments <span class="ai-community-comment-count">' + commentCount + ' ' + (commentCount === 1 ? 'comment' : 'comments') + '</span></h3>' + composer + comments + '</section>';
      var articlePanel = document.querySelector('.ai-community-reader-article');
      var actionPanel = document.querySelector('.ai-community-reader-actions');
      if (articlePanel && actionPanel) articlePanel.appendChild(actionPanel);
      normalizeCommunityMenus(document.getElementById('aiCommunityReaderCard'));
      document.getElementById('aiCommunityReader').hidden = false;
      startCommunityPostPolling(id);
    };

    readerFixStyle.textContent += '.ai-community-action.like.is-active{border-color:#ff6f91!important;background:linear-gradient(135deg,rgba(221,57,98,.48),rgba(91,24,51,.82))!important;color:#ffe7ed!important;box-shadow:0 0 0 2px rgba(255,102,140,.2),0 10px 24px rgba(191,39,78,.2)!important}.ai-community-comment-tools button.is-active[data-vote="like"]{border-color:#ff6687!important;background:rgba(218,59,94,.22)!important;color:#ff9ab0!important}.ai-community-comment-tools button.is-active[data-vote="dislike"]{border-color:#8badff!important;background:rgba(91,139,255,.2)!important;color:#c9d9ff!important}.ai-community-reader-form{display:block!important;min-height:0!important;margin:4px 0 16px!important;padding:0!important;background:transparent!important;border:0!important;box-shadow:none!important}.ai-community-reader-form-entry{display:flex!important;align-items:center!important;gap:10px!important;padding:0!important}.ai-community-reader-form textarea{height:38px!important;min-height:38px!important;padding:7px 0!important;line-height:24px!important;overflow:hidden!important;border:0!important;border-bottom:1px solid rgba(192,210,230,.35)!important;background:transparent!important;box-shadow:none!important}.ai-community-reader-form-bar{margin-left:41px!important;padding:8px 0 0!important;background:transparent!important;border:0!important}.ai-community-comment-avatar,.ai-community-owner-avatar,.ai-community-reader-form-avatar{background:#263447!important}.ai-community-comment-avatar img,.ai-community-owner-avatar img,.ai-community-reader-form-avatar img{display:block!important;width:100%!important;height:100%!important;object-fit:cover!important;object-position:center!important}.ai-community-comment-menu,.ai-community-reader-menu,.ai-community-card-menu{isolation:isolate}.ai-community-comment-menu[open]>div,.ai-community-reader-menu[open]>div,.ai-community-card-menu[open]>div{display:grid!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important}';

    readerFixStyle.textContent += '.ai-community-reader-form{margin:0 0 16px!important;border:1px solid rgba(147,187,235,.25);border-radius:12px;overflow:hidden;background:#151f2e}.ai-community-reader-form textarea{width:100%;border:0!important;border-radius:0!important;background:transparent!important}.ai-community-reader-form-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:7px 9px 7px 13px;border-top:1px solid rgba(147,187,235,.18);background:rgba(8,15,27,.5);color:#8fa5c0;font:800 10px system-ui}.ai-community-reader-form button{margin:0!important}.ai-community-thread{display:grid;gap:0}';

    readerFixStyle.textContent += '.ai-community-reader-form{display:grid!important;grid-template-rows:auto 44px;flex:0 0 auto!important;min-height:104px;margin:0 0 18px!important;padding:0!important;border:0!important;border-radius:0!important;overflow:visible!important;background:transparent!important}.ai-community-reader-form-entry{display:flex;align-items:flex-start;gap:11px;padding:8px 0 10px}.ai-community-reader-form-avatar{display:grid;place-items:center;flex:0 0 auto;width:31px!important;height:31px!important;overflow:hidden;padding:0!important;border:0!important;border-radius:50%!important;background:linear-gradient(135deg,#82b9ff,#f0a476)!important;color:#07111e!important;font:900 10px system-ui!important}.ai-community-reader-form-avatar img{width:100%;height:100%;object-fit:cover}.ai-community-reader-form textarea{display:block;width:100%;min-height:54px!important;padding:5px 0!important;border:0!important;border-bottom:1px solid rgba(147,187,235,.3)!important;border-radius:0!important;background:transparent!important;resize:none}.ai-community-reader-form textarea:focus{border-bottom-color:#8bc7ff!important}.ai-community-reader-form-bar{display:flex;align-items:center;justify-content:flex-end;gap:8px;min-height:44px;padding:6px 0;border:0!important;background:transparent!important}.ai-community-reader-form button{min-height:32px!important;margin:0!important;padding:0 14px!important;border-radius:999px!important}.ai-community-reader-form button[data-community-comment-cancel]{background:transparent!important;color:#b8c8db!important}.ai-community-reader-comments h3{flex:0 0 auto}.ai-community-thread{flex:0 0 auto}.ai-community-reader-close{position:absolute!important;z-index:80!important;top:12px!important;right:12px!important}.ai-community-reader-article .ai-community-reader-actions{display:flex;grid-column:auto;grid-row:auto;align-self:flex-end;margin:16px 0 0;padding:10px 12px;border:1px solid rgba(150,195,250,.24);border-radius:12px;background:rgba(9,18,31,.88);box-shadow:0 12px 28px rgba(0,0,0,.24)}.ai-community-card .ai-community-card-menu{position:absolute;top:10px;right:10px;z-index:20;margin:0}.ai-community-card .ai-community-card-menu summary{display:grid;place-items:center;width:28px;height:28px;border:1px solid rgba(135,178,230,.3);border-radius:8px;background:rgba(13,24,40,.9);font-size:18px;line-height:1;cursor:pointer}.ai-community-card .ai-community-card-menu div{top:32px;z-index:30}.ai-community-reader-article{position:relative}.ai-community-reader-menu{position:absolute;z-index:30;top:16px;right:16px}.ai-community-reader-menu summary{display:grid;place-items:center;width:30px;height:30px;list-style:none;border:1px solid rgba(135,178,230,.3);border-radius:8px;background:#1b2a3e;color:#dceaff;font-size:20px;line-height:1;cursor:pointer}.ai-community-reader-menu summary::-webkit-details-marker{display:none}.ai-community-reader-menu div{position:absolute;right:0;top:36px;z-index:40;display:grid;min-width:120px;padding:5px;border:1px solid rgba(180,210,248,.25);border-radius:9px;background:#172235;box-shadow:0 12px 26px rgba(0,0,0,.4)}.ai-community-reader-menu button{padding:8px;border:0;background:transparent;color:#e7effb;text-align:left;font:800 11px system-ui;cursor:pointer}.ai-community-reader-menu button:hover{background:#293b54}.ai-community-reader-menu button[data-community-reader-manage="delete"]{color:#ffabbc}';
    readerFixStyle.textContent += '.ai-community-create{display:flex;align-items:center;justify-content:space-between;gap:16px;max-width:1800px;margin:-12px auto 22px;padding:14px 16px;border:1px solid rgba(135,174,228,.2);border-radius:13px;background:linear-gradient(135deg,rgba(19,32,51,.94),rgba(12,20,33,.94));box-shadow:0 14px 30px rgba(0,0,0,.16)}.ai-community-create>div:first-child{display:grid;gap:3px}.ai-community-create strong{color:#edf5ff;font-size:13px}.ai-community-create span{color:#94a7c0;font-size:11px}.ai-community-create>button,.ai-community-create form button[type="submit"]{min-height:34px;padding:0 14px;border:0;border-radius:9px;background:#89c7ff;color:#08111e;font:900 11px system-ui;cursor:pointer}.ai-community-create form{display:grid;grid-template-columns:150px minmax(160px,1fr) minmax(260px,2fr) auto;gap:9px;width:100%;align-items:center}.ai-community-create form label{display:grid;gap:4px;color:#9fb4cf;font-size:10px;font-weight:900;text-transform:uppercase}.ai-community-create select,.ai-community-create input,.ai-community-create textarea{width:100%;min-height:36px;padding:8px 10px;border:1px solid rgba(147,187,235,.25);border-radius:8px;background:#0c1522;color:#edf5ff;font:12px system-ui}.ai-community-create textarea{min-height:70px;resize:vertical}.ai-community-create form>div{display:flex;gap:7px;justify-content:flex-end}.ai-community-create form button[type="button"]{min-height:34px;padding:0 12px;border:1px solid rgba(147,187,235,.25);border-radius:8px;background:transparent;color:#c8d8ec;font:800 11px system-ui;cursor:pointer}@media(max-width:860px){.ai-community-create{align-items:stretch;flex-direction:column}.ai-community-create form{grid-template-columns:1fr}.ai-community-create form>div{justify-content:flex-end}}';
    readerFixStyle.textContent += '.ai-community-reader-form{display:block!important;min-height:0!important;margin:4px 0 16px!important;padding:0!important;background:transparent!important;border:0!important;border-radius:0!important;box-shadow:none!important}.ai-community-reader-form-entry{display:flex!important;align-items:center!important;gap:10px!important;padding:0!important}.ai-community-reader-form-avatar{display:grid!important;place-items:center!important;flex:0 0 31px!important;width:31px!important;height:31px!important;overflow:hidden!important;padding:0!important;border:0!important;border-radius:50%!important;background:#263447!important;color:#edf5ff!important}.ai-community-reader-form textarea{display:block!important;height:38px!important;min-height:38px!important;margin:0!important;padding:7px 0!important;line-height:24px!important;overflow:hidden!important;border:0!important;border-bottom:1px solid rgba(192,210,230,.35)!important;border-radius:0!important;background:transparent!important;box-shadow:none!important;resize:none!important}.ai-community-reader-form-bar{display:flex!important;align-items:center!important;justify-content:flex-end!important;gap:8px!important;min-height:40px!important;margin-left:41px!important;padding:8px 0 0!important;background:transparent!important;border:0!important}.ai-community-reader-form button{min-height:32px!important;margin:0!important;padding:0 14px!important;border-radius:999px!important}.ai-community-reader-form button[data-community-comment-cancel]{background:transparent!important;color:#b8c8db!important}.ai-community-comment-avatar,.ai-community-owner-avatar{background:#263447!important}.ai-community-comment-avatar img,.ai-community-owner-avatar img,.ai-community-reader-form-avatar img{display:block!important;width:100%!important;height:100%!important;object-fit:cover!important;object-position:center!important}.ai-community-comment-menu[open]>div,.ai-community-reader-menu[open]>div,.ai-community-card-menu[open]>div{display:grid!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important}';
    function normalizeCommunityMenus(root) {
      (root || document).querySelectorAll('.ai-community-card-menu summary').forEach(function (summary) {
        if (summary.dataset.communityMenuNormalized) return;
        var trigger = document.createElement('button');
        trigger.type = 'button'; trigger.className = 'ai-community-menu-trigger'; trigger.dataset.communityMenuToggle = ''; trigger.setAttribute('aria-label', 'Post settings'); trigger.innerHTML = '&#8942;';
        summary.dataset.communityMenuNormalized = 'true'; summary.replaceWith(trigger);
      });
    }

    readerFixStyle.textContent += '.ai-community-menu-trigger{display:grid!important;place-items:center!important;width:30px!important;height:30px!important;padding:0!important;border:1px solid rgba(135,178,230,.3)!important;border-radius:8px!important;background:#1b2a3e!important;color:#dceaff!important;font-size:20px!important;line-height:1!important;cursor:pointer!important}.ai-community-card-menu .ai-community-menu-trigger{width:28px!important;height:28px!important;background:rgba(13,24,40,.9)!important;font-size:18px!important}.ai-community-comment-menu .ai-community-menu-trigger{width:24px!important;height:24px!important;border:0!important;background:transparent!important;color:#b5c2d5!important;font-size:18px!important}.ai-community-comment-menu>div[hidden],.ai-community-reader-menu>div[hidden],.ai-community-card-menu>div[hidden]{display:none!important}.ai-community-comment-menu>div:not([hidden]),.ai-community-reader-menu>div:not([hidden]),.ai-community-card-menu>div:not([hidden]){display:grid!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important}.ai-community-reader-form{display:block!important;width:100%!important;min-height:0!important;margin:8px 0 14px!important;padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;box-shadow:none!important;overflow:visible!important}.ai-community-reader-form-entry{display:flex!important;align-items:center!important;gap:12px!important;width:100%!important;padding:0!important}.ai-community-reader-form-avatar{position:relative!important;display:block!important;flex:0 0 38px!important;width:38px!important;height:38px!important;min-width:38px!important;overflow:hidden!important;border-radius:50%!important}.ai-community-reader-form-avatar img{position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;object-fit:cover!important;object-position:center!important;transform:none!important}.ai-community-reader-form #aiCommunityComment{display:block!important;flex:1 1 auto!important;width:1px!important;height:38px!important;min-height:38px!important;margin:0!important;padding:0 0 2px!important;border:0!important;border-bottom:1px solid rgba(210,220,232,.45)!important;border-radius:0!important;outline:0!important;background:transparent!important;box-shadow:none!important;color:#edf5ff!important;font:600 13px/36px system-ui!important}.ai-community-reader-form #aiCommunityComment:focus{border-bottom-color:#eff6ff!important}.ai-community-reader-form #aiCommunityComment::placeholder{color:#aab5c4!important;opacity:1!important}.ai-community-reader-form-bar{display:flex!important;justify-content:flex-end!important;align-items:center!important;gap:10px!important;min-height:42px!important;margin:0 0 0 50px!important;padding:8px 0 0!important;border:0!important;background:transparent!important}.ai-community-reader-form-bar button{justify-self:auto!important;min-width:76px!important;height:34px!important;min-height:34px!important;margin:0!important;padding:0 15px!important;border:0!important;border-radius:999px!important;background:#f4f5f7!important;color:#111820!important;font:800 12px system-ui!important}.ai-community-reader-form-bar button[data-community-comment-cancel]{min-width:68px!important;background:#34363a!important;color:#f4f5f7!important}.ai-community-card-menu{position:absolute!important;top:20px!important;right:20px!important;z-index:30!important;margin:0!important}.ai-community-card-menu>div{position:absolute!important;top:36px!important;right:0!important;z-index:40!important;min-width:150px!important;padding:8px!important;border:1px solid rgba(180,210,248,.3)!important;border-radius:11px!important;background:#172235!important;box-shadow:0 14px 30px rgba(0,0,0,.45)!important}.ai-community-card-menu>div button{padding:9px!important;font-size:12px!important}.ai-community-card-menu>div button[data-community-post-manage="delete"]{color:#ff9aac!important}.ai-community-status{display:inline-flex;align-items:center;width:max-content;min-height:22px;margin:9px 0 0;padding:0 8px;border:1px solid;border-radius:999px;font:900 9px/20px system-ui;letter-spacing:.06em;text-transform:uppercase}.ai-community-status.is-open{border-color:rgba(147,187,235,.36);color:#a7bfdc;background:rgba(71,95,125,.16)}.ai-community-status.is-resolved{border-color:rgba(90,225,148,.65);color:#9cf0bf;background:rgba(52,184,107,.16);box-shadow:0 0 18px rgba(51,213,110,.15)}.ai-community-status.is-known{border-color:rgba(255,202,82,.72);color:#ffdc87;background:rgba(222,166,38,.15);box-shadow:0 0 18px rgba(255,196,52,.14)}.ai-community-card.is-status-resolved{border-color:rgba(79,216,136,.48)!important;box-shadow:0 0 24px rgba(53,201,108,.12)}.ai-community-card.is-status-known{border-color:rgba(250,194,66,.55)!important;box-shadow:0 0 24px rgba(244,185,44,.12)}.ai-community-reader-article>.ai-community-status{margin:0 0 14px}.ai-community-feedback-stars{display:flex;gap:2px;margin:7px 0 9px;color:#4e6078;font-size:18px;line-height:1}.ai-community-feedback-stars .is-filled{color:#ffcc64;text-shadow:0 0 12px rgba(255,190,66,.28)}';

    document.addEventListener('click', function (event) {
      var trigger = event.target.closest('[data-community-menu-toggle],.ai-community-card-menu summary,.ai-community-reader-menu summary,.ai-community-comment-menu summary');
      if (!trigger) return;
      event.preventDefault();
      event.stopPropagation();
      var menu = trigger.closest('.ai-community-card-menu,.ai-community-reader-menu,.ai-community-comment-menu');
      document.querySelectorAll('.ai-community-card-menu[open],.ai-community-reader-menu[open],.ai-community-comment-menu[open]').forEach(function (entry) { if (entry !== menu) { entry.removeAttribute('open'); var otherPanel = entry.querySelector(':scope > div'); if (otherPanel) { otherPanel.hidden = true; otherPanel.style.display = 'none'; } } });
      var willOpen = !menu.hasAttribute('open');
      menu.toggleAttribute('open', willOpen);
      var panel = menu.querySelector(':scope > div');
      if (panel) { panel.hidden = !willOpen; panel.style.display = willOpen ? 'grid' : 'none'; }
    }, true);

    document.addEventListener('click', function (event) {
      if (event.target.closest('.ai-community-card-menu,.ai-community-reader-menu,.ai-community-comment-menu')) return;
      document.querySelectorAll('.ai-community-card-menu[open],.ai-community-reader-menu[open],.ai-community-comment-menu[open]').forEach(function (menu) {
        menu.removeAttribute('open');
        var panel = menu.querySelector(':scope > div');
        if (panel) { panel.hidden = true; panel.style.display = 'none'; }
      });
    }, true);

    document.addEventListener('click', function (event) {
      var profileTarget = event.target.closest('[data-community-profile]');
      if (!profileTarget) return;
      var profileId = String(profileTarget.dataset.communityProfile || '');
      if (!profileId) return;
      event.preventDefault();
      event.stopPropagation();
      if (window.RBLXToolsMembers) return window.RBLXToolsMembers.open(profileId);
      request('/api/community-members/' + encodeURIComponent(profileId)).then(function (payload) {
        var member = payload.member || {};
        if (!window.RBLXToolsProfile || typeof window.RBLXToolsProfile.open !== 'function') throw new Error('The live profile card is not ready yet.');
        window.RBLXToolsProfile.open({
          userId: String(member.id || profileId),
          displayName: String(member.name || 'Member'),
          avatarUrl: String(member.avatarUrl || ''),
          plan: String(member.plan || 'free'),
          bio: String(member.bio || '')
        }, profileTarget);
      }).catch(function (error) { notify(error.message || 'Could not open this profile.'); });
    }, true);

    document.addEventListener('mouseover', function (event) {
      var profileTarget = event.target.closest && event.target.closest('[data-community-profile]');
      if (!profileTarget || profileTarget.contains(event.relatedTarget)) return;
      var profileId = String(profileTarget.dataset.communityProfile || '');
      if (!profileId || !window.RBLXToolsProfile || typeof window.RBLXToolsProfile.preview !== 'function') return;
      profileTarget.dataset.communityProfileHover = 'true';
      var avatar = profileTarget.querySelector && profileTarget.querySelector('img');
      var profile = { userId: profileId, displayName: String(profileTarget.dataset.communityProfileName || profileTarget.getAttribute('aria-label') || profileTarget.textContent || 'Member').replace(/^Open profile for\s*/i, '').trim() || 'Member', avatarUrl: avatar ? String(avatar.currentSrc || avatar.src || '') : '', plan: 'free' };
      window.RBLXToolsProfile.preview(profile, event);
      if (typeof window.RBLXToolsProfile.preload === 'function') window.RBLXToolsProfile.preload(profile);
    }, true);

    document.addEventListener('mouseout', function (event) {
      var profileTarget = event.target.closest && event.target.closest('[data-community-profile]');
      if (profileTarget && !profileTarget.contains(event.relatedTarget) && window.RBLXToolsProfile) { delete profileTarget.dataset.communityProfileHover; window.RBLXToolsProfile.hidePreview(); }
    }, true);

    document.addEventListener('click', function (event) {
      var likeButton = event.target.closest('[data-community-card-like]');
      if (!likeButton) return;
      var post = state.communityPosts.find(function (entry) { return String(entry.id) === String(likeButton.dataset.communityCardLike); });
      if (!post || post.savingLike) return;
      event.preventDefault();
      event.stopPropagation();
      var previousLiked = Boolean(post.liked);
      var previousLikes = postLikeCount(post);
      post.savingLike = true;
      post.liked = !previousLiked;
      post.likes = Math.max(0, previousLikes + (post.liked ? 1 : -1));
      if (post.liked) heartBurst(likeButton);
      render();
      request('/api/community-posts/' + encodeURIComponent(post.id) + '/likes', 'POST').then(function (payload) {
        post.liked = Boolean(payload.liked);
        post.likes = Number(payload.likes || 0);
        post.savingLike = false;
        render();
      }).catch(function (error) {
        post.liked = previousLiked;
        post.likes = previousLikes;
        post.savingLike = false;
        render();
        notify(error.message || 'Could not save this like.');
      });
    }, true);

    document.addEventListener('click', function (event) {
      if (!event.target.closest('[data-community-comment-cancel]')) return;
      event.preventDefault();
      var input = document.getElementById('aiCommunityComment');
      if (input) {
        input.value = '';
        input.placeholder = 'Add a comment...';
      }
      var parent = document.getElementById('aiCommunityCommentParent');
      if (parent) parent.value = '';
    }, true);

    document.addEventListener('click', function (event) {
      var editButton = event.target.closest('[data-community-comment-action="edit"]');
      if (!editButton || !state.activeCommunityPost) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      var commentNode = editButton.closest('.ai-community-comment');
      var textNode = commentNode && commentNode.querySelector('.ai-community-comment-text');
      if (!commentNode || !textNode || commentNode.querySelector('.ai-community-inline-edit')) return;
      var originalText = textNode.textContent || '';
      textNode.outerHTML = '<form class="ai-community-inline-edit" data-comment-id="' + escapeHtml(editButton.dataset.commentId || '') + '"><input type="text" maxlength="600" value="' + escapeHtml(originalText) + '" aria-label="Edit comment" /><div><button type="button" data-community-inline-edit-cancel="true">Cancel</button><button type="submit">Save</button></div></form>';
      var input = commentNode.querySelector('.ai-community-inline-edit input');
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    }, true);

    document.addEventListener('click', function (event) {
      var cancel = event.target.closest('[data-community-inline-edit-cancel]');
      if (!cancel || !state.activeCommunityPost) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openCommunityPost(state.activeCommunityPost.id);
    }, true);

    document.addEventListener('submit', function (event) {
      var form = event.target.closest('.ai-community-inline-edit');
      if (!form || !state.activeCommunityPost) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      var input = form.querySelector('input');
      var body = String(input && input.value || '').trim();
      if (!body) return notify('Write a comment before saving.');
      var postId = String(state.activeCommunityPost.id);
      var commentId = String(form.dataset.commentId || '');
      var save = form.querySelector('button[type="submit"]');
      if (save) save.disabled = true;
      request('/api/community-posts/' + encodeURIComponent(postId) + '/comments/' + encodeURIComponent(commentId), 'POST', { action: 'edit', body: body }).then(function (payload) {
        if (payload.post) state.communityPosts = state.communityPosts.map(function (post) { return String(post.id) === String(payload.post.id) ? payload.post : post; });
        openCommunityPost(postId);
      }).catch(function (error) {
        if (save) save.disabled = false;
        notify(error.message || 'Could not save this comment.');
      });
    }, true);
    readerFixStyle.textContent += '.ai-community-create[hidden],.ai-community-composer[hidden]{display:none!important}.ai-community-create{display:flex;justify-content:flex-end;margin:-8px auto 20px;padding:0;border:0;background:transparent;box-shadow:none}.ai-community-create>button{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:0 14px;border:1px solid rgba(144,196,255,.42);border-radius:999px;background:rgba(24,49,78,.8);color:#e8f4ff;font:900 12px system-ui;cursor:pointer;transition:.18s ease}.ai-community-create>button:hover{border-color:#8fc9ff;background:#21466e;transform:translateY(-1px)}.ai-community-create>button span{color:#8fc9ff;font-size:17px;line-height:1}.ai-community-composer{position:fixed;z-index:10240;inset:0;display:grid;place-items:center;padding:20px;background:rgba(3,7,13,.72);backdrop-filter:blur(8px)}.ai-community-composer-card{width:min(620px,100%);overflow:hidden;border:1px solid rgba(145,190,245,.26);border-radius:18px;background:#0f1722;box-shadow:0 28px 85px rgba(0,0,0,.58)}.ai-community-composer-head{display:flex;align-items:center;justify-content:space-between;min-height:52px;padding:0 17px;border-bottom:1px solid rgba(255,255,255,.08)}.ai-community-composer-head strong{font-size:15px;color:#eff6ff}.ai-community-composer-head button{width:30px;height:30px;border:0;border-radius:50%;background:transparent;color:#dce9f7;font-size:24px;line-height:1;cursor:pointer}.ai-community-composer-head button:hover{background:#202d3f}.ai-community-composer form{display:grid;gap:14px;padding:18px}.ai-community-composer-context{display:flex;align-items:center;gap:10px}.ai-community-composer-avatar{display:grid;place-items:center;width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,#82b9ff,#f0a476);color:#07111e;font:950 13px system-ui}.ai-community-composer-context label{display:grid;gap:4px;color:#91a8c5;font-size:10px;font-weight:900;letter-spacing:.07em;text-transform:uppercase}.ai-community-composer select{min-height:30px;padding:0 26px 0 10px;border:1px solid rgba(142,191,248,.34);border-radius:999px;background:#101e2d;color:#a9d4ff;font:800 11px system-ui}.ai-community-composer input,.ai-community-composer textarea{width:100%;border:0;background:transparent;color:#edf5ff;font:inherit;outline:0}.ai-community-composer input{padding:0 4px;font-size:17px;font-weight:800}.ai-community-composer textarea{min-height:170px;padding:0 4px;resize:vertical;font-size:20px;line-height:1.45}.ai-community-composer input::placeholder,.ai-community-composer textarea::placeholder{color:#6e7e95}.ai-community-composer-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:12px;border-top:1px solid rgba(255,255,255,.09)}.ai-community-composer-foot span{color:#8dbef0;font-size:11px;font-weight:800}.ai-community-composer-foot div{display:flex;gap:8px}.ai-community-composer-foot button{min-height:36px;padding:0 15px;border:0;border-radius:999px;background:#89c7ff;color:#08111e;font:900 12px system-ui;cursor:pointer}.ai-community-composer-foot button[type="button"]{background:transparent;color:#c5d4e7}.ai-community-composer-foot button:disabled{opacity:.45;cursor:not-allowed}@media(max-width:600px){.ai-community-composer{align-items:end;padding:0}.ai-community-composer-card{border-radius:18px 18px 0 0}.ai-community-composer textarea{min-height:140px}}';
    readerFixStyle.textContent += '.ai-community-category-name{display:inline-flex;align-items:center;min-height:30px;padding:0 10px;border:1px solid rgba(142,191,248,.24);border-radius:999px;color:#a9d4ff;font:800 11px/30px system-ui}.ai-community-composer-context #aiCommunityRatingWrap[hidden]{display:none!important}.ai-community-stars{display:flex;gap:2px}.ai-community-stars button{width:27px;height:30px;padding:0;border:0;background:transparent;color:#4e6078;font-size:23px;line-height:1;cursor:pointer;transition:transform .14s ease,color .14s ease}.ai-community-stars button:hover,.ai-community-stars button.is-active{color:#ffcc64;text-shadow:0 0 12px rgba(255,190,66,.28)}.ai-community-stars button:hover{transform:translateY(-2px)}.ai-community-composer-foot{justify-content:flex-end}.ai-community-composer-foot>span{display:none}.ai-community-inline-edit{display:block;margin:6px 0 8px}.ai-community-inline-edit input{display:block;width:100%;height:36px;margin:0;padding:0 0 2px;border:0;border-bottom:1px solid rgba(210,220,232,.48);border-radius:0;outline:0;background:transparent;color:#edf5ff;font:600 13px/34px system-ui}.ai-community-inline-edit input:focus{border-bottom-color:#eff6ff}.ai-community-inline-edit div{display:flex;justify-content:flex-end;gap:8px}.ai-community-inline-edit button{min-width:64px;height:30px;padding:0 12px!important;border:0!important;border-radius:999px!important;background:#f3f5f8!important;color:#111820!important;font:800 11px system-ui!important}.ai-community-inline-edit button[data-community-inline-edit-cancel]{background:#34363a!important;color:#f4f5f7!important}';
    document.getElementById('aiCommunityReader').addEventListener('click', function (event) {
      var postManage = event.target.closest('[data-community-reader-manage]');
      var postLike = event.target.closest('[data-community-like]');
      var commentReaction = event.target.closest('[data-community-comment-action="react"]');
      if (!postManage && !postLike && !commentReaction) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!state.activeCommunityPost) return;

      if (postManage) {
        var action = String(postManage.dataset.communityReaderManage || '');
        var managedPost = state.activeCommunityPost;
        var managementPayload = { action: action };
        if (action === 'edit') {
          var title = window.prompt('Post title', managedPost.title || '');
          if (title === null) return;
          var body = window.prompt('Post content', managedPost.body || managedPost.content || '');
          if (body === null) return;
          managementPayload.title = title;
          managementPayload.body = body;
        }
        if (action === 'delete' && !window.confirm('Delete this post? This cannot be undone.')) return;
        request('/api/community-posts/' + encodeURIComponent(managedPost.id) + '/manage', 'POST', managementPayload).then(function (payload) {
          if (payload.deleted) {
            closeCommunityReader();
            notify('Community post deleted.', 'success');
            loadCommunityPosts();
            return;
          }
          if (payload.post) state.communityPosts = state.communityPosts.map(function (entry) { return String(entry.id) === String(payload.post.id) ? payload.post : entry; });
          openCommunityPost(managedPost.id);
          render();
          if (action === 'edit') notify('Community post updated.', 'success');
        }).catch(function (error) { notify(error.message || 'Could not update this post.'); });
        return;
      }

      if (postLike) {
        var post = state.communityPosts.find(function (entry) { return String(entry.id) === String(postLike.dataset.communityLike); });
        if (!post || post.savingLike) return;
        var previousLiked = Boolean(post.liked);
        var previousLikes = postLikeCount(post);
        post.savingLike = true;
        post.liked = !previousLiked;
        post.likes = Math.max(0, previousLikes + (post.liked ? 1 : -1));
        if (post.liked) heartBurst(postLike);
        openCommunityPost(post.id);
        request('/api/community-posts/' + encodeURIComponent(post.id) + '/likes', 'POST').then(function (payload) {
          post.liked = Boolean(payload.liked);
          post.likes = Number(payload.likes || 0);
          post.savingLike = false;
          openCommunityPost(post.id);
        }).catch(function (error) {
          post.liked = previousLiked;
          post.likes = previousLikes;
          post.savingLike = false;
          notify(error.message || 'Could not save this like.');
          openCommunityPost(post.id);
        });
        return;
      }

      var postId = String(state.activeCommunityPost.id);
      var commentId = String(commentReaction.dataset.commentId || '');
      var vote = String(commentReaction.dataset.vote || '');
      if (!commentId || (vote !== 'like' && vote !== 'dislike')) return;
      var reactionPost = state.activeCommunityPost;
      var reactionComment = (reactionPost.comments || []).find(function (comment) { return String(comment.id) === commentId; });
      if (!reactionComment || reactionComment.savingReaction) return;
      var previousReaction = String(reactionComment.viewerReaction || '');
      var previousCommentLikes = Number(reactionComment.likes || 0);
      var previousCommentDislikes = Number(reactionComment.dislikes || 0);
      reactionComment.savingReaction = true;
      reactionComment.viewerReaction = previousReaction === vote ? '' : vote;
      if (previousReaction === 'like') reactionComment.likes = Math.max(0, previousCommentLikes - 1);
      if (previousReaction === 'dislike') reactionComment.dislikes = Math.max(0, previousCommentDislikes - 1);
      if (reactionComment.viewerReaction === 'like') reactionComment.likes = Number(reactionComment.likes || 0) + 1;
      if (reactionComment.viewerReaction === 'dislike') reactionComment.dislikes = Number(reactionComment.dislikes || 0) + 1;
      if (reactionComment.viewerReaction === 'like') heartBurst(commentReaction);
      openCommunityPost(postId);
      request('/api/community-posts/' + encodeURIComponent(postId) + '/comments/' + encodeURIComponent(commentId), 'POST', { action: 'react', vote: vote }).then(function (payload) {
        if (payload.post) state.communityPosts = state.communityPosts.map(function (entry) { return String(entry.id) === String(payload.post.id) ? payload.post : entry; });
        openCommunityPost(postId);
      }).catch(function (error) {
        reactionComment.viewerReaction = previousReaction;
        reactionComment.likes = previousCommentLikes;
        reactionComment.dislikes = previousCommentDislikes;
        reactionComment.savingReaction = false;
        openCommunityPost(postId);
        notify(error.message || 'Could not save this reaction.');
      });
    }, true);
  }, 0);
  var authToken = function () { try { return window.RBLXToolsAuth?.getSessionToken?.() || sessionStorage.getItem('rblxtools_active_session_token') || localStorage.getItem('rblxtools_auth_token') || ''; } catch (_error) { return ''; } };
  var escapeHtml = function (value) { var node = document.createElement('span'); node.textContent = String(value == null ? '' : value); return node.innerHTML; };
  var request = function (url, method, body, signal) { var token = authToken(); var headers = { 'Accept': 'application/json' }; if (body) headers['Content-Type'] = 'application/json'; if (token) { headers.Authorization = 'Bearer ' + token; headers['X-RBLXTools-Session'] = token; } return fetch(url, { method: method || 'GET', credentials: 'include', cache: 'no-store', headers: headers, signal: signal, body: body ? JSON.stringify(body) : undefined }).then(function (response) { return response.json().catch(function () { return {}; }).then(function (payload) { if (!response.ok) { if (payload.websiteBlacklisted) location.replace('/banned'); var error = new Error(payload.error || ('Request failed (' + response.status + ').')); error.status = response.status; throw error; } return payload; }); }); };
  // Community actions already have inline state changes. Do not revive the retired
  // floating notification frame at the bottom of the page.
  var notify = function (message, type) {
    if (!message) return;
    if (window.RBLXToolsToast) return window.RBLXToolsToast.show(message, type || "error");
    var toast = document.getElementById('aiAssetsCommunityToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'aiAssetsCommunityToast';
      toast.className = 'rblx-site-toast';
      toast.dataset.rblxShellOverlay = 'true';
      document.body.appendChild(toast);
    }
    toast.textContent = String(message);
    toast.classList.toggle('is-error', type !== 'success');
    toast.setAttribute('role', type === 'success' ? 'status' : 'alert');
    toast.classList.add('is-visible');
    clearTimeout(notify.timer);
    notify.timer = setTimeout(function () { toast.classList.remove('is-visible'); }, 5000);
  };
  var heartBurst = function (button) { if (!button) return; var rect = button.getBoundingClientRect(), heart = document.createElement('span'); heart.className = 'ai-community-heart-burst'; heart.innerHTML = '&#9829;'; heart.style.left = (rect.left + rect.width / 2) + 'px'; heart.style.top = (rect.top + rect.height / 2) + 'px'; document.body.appendChild(heart); button.classList.add('is-hearting'); setTimeout(function () { button.classList.remove('is-hearting'); }, 450); setTimeout(function () { heart.remove(); }, 800); };
  var reactionCache = function () { try { return JSON.parse(localStorage.getItem('rblxtools_community_reactions') || '{}') || {}; } catch (_error) { return {}; } };
  var saveReaction = function (key, value) { try { var cache = reactionCache(); cache[key] = value; localStorage.setItem('rblxtools_community_reactions', JSON.stringify(cache)); } catch (_error) {} };
  var timeAgo = function (value) { var seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000)); if (!Number.isFinite(seconds) || seconds < 60) return 'just now'; if (seconds < 3600) return Math.floor(seconds / 60) + 'm ago'; if (seconds < 86400) return Math.floor(seconds / 3600) + 'h ago'; return Math.floor(seconds / 86400) + 'd ago'; };
  var initials = function (name) { return String(name || 'Creator').split(/\s+/).filter(Boolean).map(function (part) { return part.charAt(0); }).join('').slice(0, 2).toUpperCase(); };

  var style = document.createElement('style');
  style.textContent = '\n'
    + 'body{background:#07090d!important}.community-page{width:100%;max-width:none;margin:0;padding:0 0 100px}.ai-assets-hub{position:relative;min-height:100vh;padding:34px clamp(18px,3vw,54px) 62px;background:radial-gradient(circle at 12% 0,rgba(65,111,185,.18),transparent 30%),radial-gradient(circle at 86% 12%,rgba(255,121,78,.12),transparent 26%),#080a0e;color:#eff5ff}.ai-assets-hub:before{content:"";position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(rgba(255,255,255,.018) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.018) 1px,transparent 1px);background-size:42px 42px;mask-image:linear-gradient(#000,transparent 72%)}'
    + '.ai-assets-top{position:relative;z-index:1;display:flex;justify-content:space-between;gap:20px;align-items:flex-end;margin:0 auto 25px;max-width:1800px}.ai-assets-eyebrow{margin:0 0 8px;color:#9ecaff;font-size:11px;font-weight:900;letter-spacing:.15em;text-transform:uppercase}.ai-assets-title{margin:0;font-family:Georgia,"Times New Roman",serif;font-size:clamp(36px,5vw,72px);font-weight:400;letter-spacing:-.055em;line-height:.9}.ai-assets-title em{color:#9ce75b;font-style:normal}.ai-assets-copy{max-width:520px;margin:14px 0 0;color:#a8b7cc;font-size:14px;line-height:1.6}.ai-assets-toolbar{display:flex;flex-wrap:wrap;gap:9px;align-items:center}.ai-assets-search,.ai-assets-filter{height:42px;border:1px solid rgba(163,195,241,.22);border-radius:11px;background:rgba(14,20,30,.78);color:#eef5ff;padding:0 13px;font:700 12px/1 system-ui,sans-serif}.ai-assets-search{width:min(260px,72vw)}.ai-assets-filter{cursor:pointer}.ai-assets-grid{position:relative;z-index:1;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;max-width:1800px;margin:0 auto}.ai-asset-card{position:relative;min-width:0;overflow:hidden;border:1px solid rgba(255,255,255,.08);border-radius:14px;background:#11151c;box-shadow:0 15px 32px rgba(0,0,0,.2);cursor:pointer;transition:transform .2s ease,border-color .2s ease,box-shadow .2s ease}.ai-asset-card:hover{z-index:2;transform:translateY(-5px);border-color:rgba(159,230,93,.5);box-shadow:0 24px 50px rgba(0,0,0,.42)}.ai-asset-art{display:block;width:100%;aspect-ratio:1.08;object-fit:contain;object-position:center;background:radial-gradient(circle at 50% 30%,#2a3a50,#10141b 70%);transition:transform .4s ease}.ai-asset-card:hover .ai-asset-art{transform:scale(1.035)}.ai-asset-fallback{display:grid;place-items:center;width:100%;aspect-ratio:1.08;background:radial-gradient(circle at 50% 35%,#2d4260,#10141b 70%);color:#c3dcff;font:900 26px system-ui}.ai-asset-overlay{position:absolute;inset:auto 0 0;padding:45px 11px 10px;background:linear-gradient(transparent,rgba(5,7,10,.93) 50%)}.ai-asset-name{display:block;overflow:hidden;color:#fff;font-size:13px;font-weight:900;text-overflow:ellipsis;white-space:nowrap}.ai-asset-creator{display:flex;align-items:center;gap:6px;margin-top:6px;color:#c2ccdb;font-size:11px;font-weight:700}.ai-asset-avatar{display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:linear-gradient(135deg,#f78f5e,#7bb6ff);color:#06101c;font-size:8px;font-weight:900}.ai-asset-stats{display:flex;gap:10px;margin-top:8px;color:#9caabe;font-size:10px;font-weight:800}.ai-asset-tip{position:absolute;top:9px;left:9px;padding:5px 7px;border-radius:999px;background:rgba(13,38,29,.9);border:1px solid rgba(140,239,110,.35);color:#b9fa89;font-size:9px;font-weight:900}.ai-assets-empty{grid-column:1/-1;padding:60px 20px;border:1px dashed rgba(153,188,239,.27);border-radius:16px;color:#aab8c9;text-align:center}.ai-assets-modal{position:fixed;z-index:10050;inset:0;display:grid;grid-template-columns:minmax(0,1.9fr) minmax(330px,.8fr);background:#090c11}.ai-assets-modal[hidden]{display:none}.ai-model-stage{position:relative;min-height:100vh;background:radial-gradient(circle at 50% 36%,#263850,#0b0d12 65%)}.ai-model-canvas{position:absolute;inset:0}.ai-model-canvas canvas{display:block;width:100%;height:100%;touch-action:none}.ai-model-back{position:absolute;z-index:2;top:18px;left:18px;display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 13px;border:1px solid rgba(255,255,255,.14);border-radius:10px;background:rgba(7,10,15,.76);color:#fff;font:800 12px system-ui;cursor:pointer}.ai-model-help{position:absolute;z-index:2;left:18px;bottom:18px;padding:9px 11px;border-radius:9px;background:rgba(7,10,15,.7);color:#bdc9d9;font-size:11px;font-weight:700}.ai-post-panel{position:relative}.ai-model-loader{text-align:center;position:absolute;inset:0;display:grid;place-items:center;color:#d5e5ff;font-size:13px;font-weight:900;letter-spacing:.08em;text-transform:uppercase}.ai-post-panel{overflow:auto;padding:22px;background:linear-gradient(180deg,#121721,#0c1017);color:#eff4ff}.ai-post-creator{display:flex;align-items:center;gap:10px}.ai-post-avatar{display:grid;place-items:center;width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,#f49a63,#65a9e9);color:#09111d;font-size:13px;font-weight:900}.ai-post-creator strong{display:block;font-size:13px}.ai-post-creator span{display:block;margin-top:3px;color:#99a8bd;font-size:11px}.ai-follow{margin-left:auto;height:34px;padding:0 12px;border:1px solid rgba(160,239,94,.5);border-radius:9px;background:rgba(133,226,78,.15);color:#cfff9e;font:900 11px system-ui;cursor:pointer}.ai-post-title{margin:24px 0 7px;font-family:Georgia,"Times New Roman",serif;font-size:clamp(28px,3vw,42px);font-weight:400;letter-spacing:-.045em}.ai-post-meta{color:#91a1b7;font-size:12px;font-weight:700}.ai-post-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:20px 0}.ai-post-button{min-height:39px;border:1px solid rgba(162,188,222,.2);border-radius:10px;background:#19212e;color:#edf5ff;font:800 11px system-ui;cursor:pointer}.ai-post-button:hover,.ai-post-button.is-active{border-color:rgba(164,239,95,.55);background:#243625;color:#d7ffae}.ai-post-button.tip{background:linear-gradient(135deg,#274016,#638c26);border-color:#92d848;color:#f2ffdc}.ai-post-tip-summary{margin:-9px 0 18px;color:#b9ef88;font-size:11px;font-weight:800}.ai-comments{border-top:1px solid rgba(255,255,255,.09);padding-top:18px}.ai-comments h3{margin:0 0 11px;font-size:14px}.ai-comment{padding:11px 0;border-top:1px solid rgba(255,255,255,.07)}.ai-comment:first-of-type{border-top:0}.ai-comment strong{font-size:11px}.ai-comment time{margin-left:7px;color:#8997aa;font-size:10px}.ai-comment p{margin:6px 0 0;color:#cbd5e3;font-size:12px;line-height:1.5}.ai-comment-form{display:grid;gap:8px;margin-top:14px}.ai-comment-form textarea{min-height:74px;resize:vertical;border:1px solid rgba(162,188,222,.22);border-radius:10px;background:#151c27;color:#f2f6ff;padding:10px;font:12px system-ui}.ai-comment-form button{justify-self:end;min-height:34px;padding:0 12px;border:0;border-radius:8px;background:#9ce75b;color:#11200c;font:900 11px system-ui;cursor:pointer}.ai-assets-notice{position:fixed;z-index:10100;left:50%;bottom:24px;transform:translate(-50%,20px);max-width:calc(100vw - 30px);padding:11px 14px;border:1px solid rgba(163,238,101,.4);border-radius:10px;background:#16231a;color:#dbffc1;font-size:12px;font-weight:800;opacity:0;pointer-events:none;transition:.2s ease}.ai-assets-notice.is-visible{transform:translate(-50%,0);opacity:1}@media(max-width:900px){.ai-assets-top{align-items:flex-start;flex-direction:column}.ai-assets-modal{grid-template-columns:1fr;grid-template-rows:minmax(52vh,1fr) auto}.ai-model-stage{min-height:52vh}.ai-post-panel{max-height:48vh}.ai-assets-hub{padding:24px 14px 44px}.ai-assets-grid{grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:8px}}\n';
  document.head.appendChild(style);
  style.textContent += '.ai-asset-avatar,.ai-post-avatar{overflow:hidden}.ai-asset-avatar img,.ai-post-avatar img{display:block;width:100%;height:100%;object-fit:cover}.ai-post-rating{display:flex;gap:2px;margin:8px 0;color:#536174;font-size:19px}.ai-post-rating button{padding:0;border:0;background:transparent;color:inherit;cursor:pointer;font-size:inherit}.ai-post-rating .is-active{color:#ffcc64;text-shadow:0 0 12px rgba(255,190,66,.3)}';
  var flatStyle = document.createElement('style');
  flatStyle.textContent = 'body{background:#0b111d!important}.community-page{background:#0b111d}.community-shell,.community-admin-composer,.community-layout{display:none!important}.ai-assets-hub{min-height:0;background:#0b111d;padding-top:26px}.ai-assets-hub:before{display:none}.ai-assets-tabs{display:flex;gap:6px;overflow:auto;max-width:1800px;margin:0 auto 26px;padding-bottom:2px}.ai-assets-tab{flex:0 0 auto;min-height:34px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:#8f9db1;font:800 11px system-ui;cursor:pointer}.ai-assets-tab:hover{color:#e9f2ff;background:#151e2b}.ai-assets-tab.is-active{background:#1f3047;color:#d7ebff;box-shadow:inset 0 -2px #8cc5ff}.ai-community-feed{display:grid;gap:10px;max-width:1180px;margin:0 auto}.ai-community-post{padding:18px;border:1px solid rgba(135,174,228,.18);border-radius:12px;background:#111a28}.ai-community-post small{color:#87a5c9;font-size:10px;font-weight:900;letter-spacing:.1em;text-transform:uppercase}.ai-community-post h2{margin:7px 0;color:#f2f7ff;font-size:21px}.ai-community-post p{margin:0;color:#b7c5d8;font-size:13px;line-height:1.65;white-space:pre-wrap}.ai-community-empty{padding:50px 20px;color:#9daec5;text-align:center}.ai-assets-hub.is-community-tab .ai-assets-title{font-size:clamp(30px,4vw,54px)}.ai-assets-hub.is-community-tab .ai-assets-copy{display:none}';
  document.head.appendChild(flatStyle);
  var readerStyle = document.createElement('style');
  readerStyle.textContent = '.ai-community-strip{display:flex;gap:12px;max-width:1800px;margin:0 auto;overflow-x:auto;padding:2px 1px 18px}.ai-community-topic{flex:0 0 min(310px,80vw);min-height:184px;padding:18px;border:1px solid rgba(135,174,228,.2);border-radius:13px;background:#111a28;color:#edf4ff;text-align:left;cursor:pointer;transition:.18s ease}.ai-community-topic:hover{transform:translateY(-3px);border-color:rgba(151,207,255,.55);background:#162237}.ai-community-topic small{color:#8db7e9;font-size:10px;font-weight:900;letter-spacing:.1em;text-transform:uppercase}.ai-community-topic h2{margin:10px 0 8px;font-size:18px}.ai-community-topic p{display:-webkit-box;overflow:hidden;margin:0;color:#aebed3;font-size:12px;line-height:1.55;-webkit-line-clamp:3;-webkit-box-orient:vertical}.ai-community-topic-footer{display:flex;gap:10px;margin-top:16px;color:#8ea1bb;font-size:11px;font-weight:800}.ai-community-reader{position:fixed;z-index:10110;inset:0;display:grid;place-items:center;padding:20px;background:rgba(4,8,14,.78);backdrop-filter:blur(9px)}.ai-community-reader[hidden]{display:none}.ai-community-reader-card{position:relative;width:min(760px,100%);max-height:min(760px,calc(100vh - 40px));overflow:auto;padding:28px;border:1px solid rgba(150,195,250,.26);border-radius:18px;background:#101926;box-shadow:0 30px 90px rgba(0,0,0,.5)}.ai-community-reader-close{position:absolute;top:14px;right:14px;width:32px;height:32px;border:0;border-radius:8px;background:#1d2a3d;color:#eaf3ff;font-size:20px;cursor:pointer}.ai-community-reader-card small{color:#93c0f5;font-size:10px;font-weight:900;letter-spacing:.1em;text-transform:uppercase}.ai-community-reader-card h2{margin:10px 38px 14px 0;color:#f4f8ff;font-size:32px}.ai-community-reader-body{color:#bdcbdd;font-size:14px;line-height:1.7;white-space:pre-wrap}.ai-community-reader-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin-top:26px;padding-top:16px;border-top:1px solid rgba(255,255,255,.1)}.ai-community-action{display:flex;align-items:center;justify-content:center;gap:7px;min-height:48px;padding:0 11px;border:1px solid rgba(147,187,235,.2);border-radius:11px;background:#162338;color:#e9f4ff;font:800 11px system-ui;cursor:pointer;transition:.18s ease}.ai-community-action:hover{transform:translateY(-1px);border-color:rgba(185,221,255,.55);filter:brightness(1.08)}.ai-community-action b{font-size:14px}.ai-community-action span{font-size:16px}.ai-community-action.like{color:#dbe9ff;background:linear-gradient(135deg,rgba(67,105,151,.3),rgba(25,45,72,.65))}.ai-community-action.like .community-heart{color:#c8dbf7;font-size:19px}.ai-community-action.like.is-active{border-color:#ff7f9f;background:linear-gradient(135deg,rgba(202,54,92,.42),rgba(80,23,44,.72));box-shadow:0 0 0 2px rgba(255,102,140,.14)}.ai-community-action.like.is-active .community-heart{color:#ff4e78;text-shadow:0 0 12px rgba(255,78,120,.55)}.ai-community-action.share{color:#b8f5d0;background:linear-gradient(135deg,rgba(46,151,94,.28),rgba(19,62,43,.65))}.ai-community-reader-comments{margin-top:20px;scroll-margin-top:18px}.ai-community-reader-comments h3{margin:0 0 8px;color:#edf5ff;font-size:15px}.ai-community-comment-count{margin-left:5px;color:#8fa5c0;font-size:11px;font-weight:800}.ai-community-reader-comment{padding:11px 0;border-top:1px solid rgba(255,255,255,.07);color:#bac8da;font-size:12px;line-height:1.5}.ai-community-comment-name{display:flex;align-items:center;gap:7px}.ai-community-plan-badge{display:inline-flex;align-items:center;min-height:18px;padding:0 7px;border-radius:999px;font-size:9px;font-weight:950;letter-spacing:.04em;text-transform:uppercase}.ai-community-plan-badge.plus{background:linear-gradient(135deg,#1f6b9d,#4cb4e8);color:#e8f8ff}.ai-community-plan-badge.pro{background:linear-gradient(110deg,#f0bc55,#ff6d97,#8b72ff,#f0bc55);background-size:240% 100%;color:#17100f;animation:aiCommunityProBadge 3s linear infinite}.ai-community-reader-form{display:grid;gap:8px;margin-top:12px}.ai-community-reader-form textarea{min-height:65px;padding:9px;border:1px solid rgba(147,187,235,.25);border-radius:9px;background:#151f2e;color:#eef5ff;font:12px system-ui}.ai-community-reader-form button{justify-self:end;min-height:34px;padding:0 11px;border:0;border-radius:8px;background:#8bc8ff;color:#08111e;font:900 11px system-ui;cursor:pointer}@keyframes aiCommunityProBadge{to{background-position:240% 0}}@media(max-width:520px){.ai-community-reader-actions{grid-template-columns:1fr}.ai-community-reader-card{padding:22px 18px}.ai-community-reader-card h2{font-size:25px}}';
  document.head.appendChild(readerStyle);
  readerStyle.textContent += '.ai-community-reader-actions{display:flex;justify-content:flex-start}.ai-community-action{min-height:38px;padding:0 15px;border-radius:999px}.ai-community-comment{display:flex;gap:10px;padding:13px 0}.ai-community-comment.is-reply{margin-left:34px;padding-left:12px;border-left:1px solid rgba(151,187,231,.2)}.ai-community-comment-avatar{display:grid;place-items:center;flex:0 0 31px;width:31px;height:31px;overflow:hidden;border:0;border-radius:50%;background:linear-gradient(135deg,#6faeff,#f59b69);color:#07111e;font-size:10px;font-style:normal;font-weight:950;cursor:pointer}.ai-community-comment-avatar img{width:100%;height:100%;object-fit:cover}.ai-community-comment-main{min-width:0;flex:1}.ai-community-comment-head{display:flex;align-items:center;gap:6px}.ai-community-comment-head strong{cursor:pointer}.ai-community-comment-time{color:#7f90a9;font-size:10px}.ai-community-comment-text{margin:4px 0 0;color:#d3ddeb;white-space:pre-wrap}.ai-community-comment-tools{display:flex;align-items:center;gap:13px;margin-top:7px}.ai-community-comment-tools button{border:0;background:transparent;color:#aebed3;padding:0;font:800 11px system-ui;cursor:pointer}.ai-community-comment-tools button.is-active{color:#8fc9ff}.ai-community-comment-heart{color:#ff6589!important}.ai-community-comment-menu{position:relative;margin-left:auto}.ai-community-comment-menu summary{list-style:none;cursor:pointer;color:#b5c2d5;font-size:18px;line-height:1}.ai-community-comment-menu summary::-webkit-details-marker{display:none}.ai-community-comment-menu-menu{position:absolute;z-index:2;right:0;top:22px;display:grid;min-width:114px;padding:5px;border:1px solid rgba(180,210,248,.22);border-radius:9px;background:#1a2637;box-shadow:0 12px 28px rgba(0,0,0,.4)}.ai-community-comment-menu-menu button{padding:8px;border:0;background:transparent;color:#e7effb;text-align:left;font:800 11px system-ui;cursor:pointer}.ai-community-comment-menu-menu button:hover{background:#283a52}.ai-community-pinned{margin:0 0 4px;color:#9ed0ff;font-size:10px;font-weight:900}.ai-community-profile-card{position:fixed;z-index:10120;left:50%;top:50%;width:min(310px,calc(100vw - 32px));padding:20px;border:1px solid rgba(162,202,250,.32);border-radius:15px;background:#111b29;box-shadow:0 24px 70px rgba(0,0,0,.5);color:#ecf5ff;transform:translate(-50%,-50%)}.ai-community-profile-card button{float:right;border:0;background:transparent;color:#c6d5e8;font-size:19px;cursor:pointer}.ai-community-profile-card h3{margin:4px 0 5px}.ai-community-profile-card p{margin:0;color:#9cadc4;font-size:12px}';
  readerStyle.textContent += '.ai-community-card{position:relative;flex:0 0 min(310px,80vw)}.ai-community-card .ai-community-topic{width:100%;min-height:154px}.ai-community-card-heart{display:inline-flex;align-items:center;gap:5px;border:0;background:transparent;color:#9aaec8;font:900 12px system-ui;cursor:pointer}.ai-community-card-heart.is-active{color:#ff567d}.ai-community-card-menu{position:relative;margin-left:auto}.ai-community-card-menu summary{cursor:pointer;list-style:none;color:#9bb1cc;font-weight:900}.ai-community-card-menu summary::-webkit-details-marker{display:none}.ai-community-card-menu div{position:absolute;z-index:4;right:0;display:grid;min-width:105px;padding:5px;border:1px solid rgba(180,210,248,.25);border-radius:8px;background:#172235;box-shadow:0 12px 26px rgba(0,0,0,.4)}.ai-community-card-menu button{border:0;background:transparent;padding:7px;color:#e7effb;text-align:left;font:800 10px system-ui;cursor:pointer}.ai-community-card-menu button:hover{background:#293b54}';
  readerStyle.textContent += '.ai-community-reader-card{width:min(1240px,calc(100vw - 40px));max-height:calc(100vh - 40px);display:grid;grid-template-columns:minmax(0,1fr) minmax(310px,.52fr);column-gap:32px}.ai-community-reader-card>small,.ai-community-reader-card>h2,.ai-community-reader-card>.ai-community-reader-body{grid-column:1}.ai-community-reader-actions{grid-column:2;grid-row:1 / span 3;align-self:end;margin:0;padding:0;border:0}.ai-community-reader-comments{grid-column:2;grid-row:4;align-self:start;max-height:calc(100vh - 210px);overflow:auto;margin:16px -8px 0 0;padding:16px 8px 0 0;border-top:1px solid rgba(255,255,255,.1)}.ai-community-comment-tools{gap:7px}.ai-community-comment-tools button{display:inline-flex;align-items:center;justify-content:center;min-height:28px;padding:0 9px;border:1px solid rgba(135,178,230,.24);border-radius:999px;background:#16263b;color:#d9e9ff;font:900 11px system-ui;transition:transform .16s ease,border-color .16s ease}.ai-community-comment-tools button:hover{transform:translateY(-1px);border-color:#8fc9ff}.ai-community-comment-tools button.is-active{border-color:#ff6687;background:rgba(218,59,94,.18);color:#ff8ca5}.ai-community-card .ai-community-topic{min-height:174px}.ai-community-topic-footer{padding:3px 6px 0}.ai-community-card-heart{min-height:30px;padding:0 8px;border:1px solid rgba(135,178,230,.24);border-radius:999px}.ai-community-card-heart.is-active{border-color:#ff6687;background:rgba(218,59,94,.15)}.ai-community-heart-burst{position:fixed;z-index:10200;pointer-events:none;color:#ff5e82;font-size:26px;animation:aiCommunityHeartBurst .75s ease-out forwards}.is-hearting{animation:aiCommunityHeartPop .45s ease}@keyframes aiCommunityHeartBurst{0%{opacity:1;transform:translate(-50%,-50%) scale(.35)}100%{opacity:0;transform:translate(-50%,-105px) scale(1.45)}}@keyframes aiCommunityHeartPop{50%{transform:scale(1.14)}}@media(max-width:860px){.ai-community-reader-card{display:block;width:min(760px,100%)}.ai-community-reader-actions{margin-top:22px}.ai-community-reader-comments{max-height:none;margin-top:20px;padding-top:16px}.ai-community-reader-card>small,.ai-community-reader-card>h2,.ai-community-reader-card>.ai-community-reader-body{display:block}}';
  readerStyle.textContent += '.ai-community-reader{align-items:start;overflow:auto;padding:32px}.ai-community-reader-card{position:relative;overflow:visible;padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;row-gap:0}.ai-community-reader-card::before{content:"";grid-column:1;grid-row:1 / span 5;margin:0;border:1px solid rgba(150,195,250,.24);border-radius:18px;background:#101926;box-shadow:0 30px 90px rgba(0,0,0,.45)}.ai-community-reader-card>small,.ai-community-reader-card>h2,.ai-community-reader-card>.ai-community-reader-body{position:relative;z-index:1;margin-left:28px;margin-right:28px}.ai-community-reader-card>small{margin-top:30px}.ai-community-reader-card>.ai-community-reader-body{min-height:440px;margin-bottom:30px}.ai-community-reader-actions{position:relative;z-index:1;display:flex;gap:8px;align-self:start;padding:15px;border:1px solid rgba(150,195,250,.24);border-radius:15px;background:#101926;box-shadow:0 18px 45px rgba(0,0,0,.32)}.ai-community-reader-comments{position:relative;z-index:1;margin:12px 0 0;padding:18px;border:1px solid rgba(150,195,250,.24);border-radius:15px;background:#101926;box-shadow:0 18px 45px rgba(0,0,0,.32)}.ai-assets-modal{gap:14px;padding:14px;background:#080b10}.ai-model-stage,.ai-post-panel{border:1px solid rgba(150,195,250,.18);border-radius:16px}.ai-post-panel{background:#101926}.ai-post-creator,.ai-post-actions,.ai-comments{padding:14px;border:1px solid rgba(150,195,250,.16);border-radius:13px;background:#0d1623}.ai-post-actions{margin:16px 0}.ai-comments{border-top:1px solid rgba(150,195,250,.16)}@media(max-width:860px){.ai-community-reader{padding:14px}.ai-community-reader-card::before{display:none}.ai-community-reader-card>small,.ai-community-reader-card>h2,.ai-community-reader-card>.ai-community-reader-body{margin-left:0;margin-right:0}.ai-community-reader-card>.ai-community-reader-body{min-height:0;padding:22px;border:1px solid rgba(150,195,250,.24);border-radius:15px;background:#101926}.ai-community-reader-actions{margin-top:12px}.ai-assets-modal{gap:8px;padding:8px}.ai-model-stage,.ai-post-panel{border-radius:12px}}';
  readerStyle.textContent += '.ai-community-reader{place-items:center;align-items:center}.ai-community-reader-card{grid-template-rows:auto auto minmax(420px,1fr);align-items:start}.ai-community-reader-card::before{grid-column:1;grid-row:1 / span 3}.ai-community-reader-card>small{grid-column:1;grid-row:1;margin-top:30px}.ai-community-reader-card>h2{grid-column:1;grid-row:2}.ai-community-reader-card>.ai-community-reader-body{grid-column:1;grid-row:3;min-height:0}.ai-community-reader-actions{grid-column:2;grid-row:1;align-self:start}.ai-community-reader-comments{grid-column:2;grid-row:2 / span 2;align-self:stretch;max-height:calc(100vh - 160px)}.ai-community-comment-tools button[data-vote="like"].is-active{border-color:#ff6687;background:rgba(218,59,94,.2);color:#ff91a8;box-shadow:0 0 0 2px rgba(255,84,121,.12)}.ai-community-comment-tools button[data-vote="dislike"].is-active{border-color:#a794ff;background:rgba(117,90,208,.2);color:#d3c9ff;box-shadow:0 0 0 2px rgba(142,112,255,.12)}@media(max-width:860px){.ai-community-reader{align-items:start}.ai-community-reader-card{grid-template-rows:auto}.ai-community-reader-card>small,.ai-community-reader-card>h2,.ai-community-reader-card>.ai-community-reader-body{grid-row:auto}.ai-community-reader-comments{max-height:none}}';
  readerStyle.textContent += '.ai-community-reader{overflow:hidden}.ai-community-reader-card{isolation:isolate;height:min(760px,calc(100vh - 64px));max-height:calc(100vh - 64px);grid-template-rows:auto auto minmax(0,1fr)}.ai-community-reader-card::before{z-index:0;background:linear-gradient(145deg,#111d2d,#0c1420)!important;border-color:rgba(115,171,235,.42)!important;box-shadow:0 25px 65px rgba(0,0,0,.55)!important}.ai-community-reader-card>.ai-community-reader-body{height:100%;overflow:auto;padding-right:12px;scrollbar-color:#526b8c transparent}.ai-community-reader-comments{height:calc(100% - 76px);max-height:none;min-height:0}.ai-community-card{overflow:hidden;border:1px solid rgba(135,174,228,.2);border-radius:13px;background:#111a28}.ai-community-card .ai-community-topic{min-height:196px;border:0;border-radius:0;background:transparent}.ai-community-card .ai-community-topic:hover{background:#162237}.ai-community-card .ai-community-topic-footer{min-height:46px;margin:0;padding:8px 13px 12px;border-top:1px solid rgba(135,174,228,.14);align-items:center}.ai-community-card-menu{margin-left:auto}@media(max-width:860px){.ai-community-reader{overflow:auto}.ai-community-reader-card{height:auto;max-height:none}.ai-community-reader-card>.ai-community-reader-body{height:auto;overflow:visible}.ai-community-reader-comments{height:auto;min-height:0}}';
  readerStyle.textContent += '.ai-assets-title em{color:#7eb8ff}.ai-asset-card:hover{border-color:rgba(126,184,255,.52)}.ai-asset-tip{border-color:rgba(126,184,255,.34);background:rgba(20,42,72,.92);color:#c9e2ff}.ai-assets-modal{z-index:10050;inset:0;place-content:center;grid-template-columns:minmax(0,1.2fr) minmax(325px,.68fr);width:100%;padding:clamp(12px,3vw,34px);background:rgba(4,8,15,.86);backdrop-filter:blur(10px)}.ai-model-stage{min-height:0;height:min(650px,calc(100vh - 68px));border:1px solid rgba(120,172,236,.3);border-radius:18px 0 0 18px;background:radial-gradient(circle at 50% 38%,#243a59 0%,#0b1422 63%,#090f1a 100%)}.ai-post-panel{height:min(650px,calc(100vh - 68px));padding:20px;overflow:auto;border:1px solid rgba(120,172,236,.3);border-left:0;border-radius:0 18px 18px 0;background:linear-gradient(180deg,#121d2f,#0d1625);box-shadow:0 24px 70px rgba(0,0,0,.42)}.ai-post-creator,.ai-post-actions,.ai-comments{border-color:rgba(121,171,233,.2);background:rgba(8,17,30,.62)}.ai-post-title{margin:18px 0 5px;font-family:inherit;font-size:24px;font-weight:850;letter-spacing:-.025em}.ai-post-details{margin:0;color:#91a6c1;font-size:11px;font-weight:800;line-height:1.55}.ai-post-rating{margin:12px 0}.ai-post-actions{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0;padding:10px}.ai-post-button{display:inline-flex;align-items:center;justify-content:center;min-height:36px;padding:0 11px;border-color:rgba(121,171,233,.25);background:#172741;color:#e7f1ff}.ai-post-button:hover{border-color:rgba(144,194,255,.65);background:#203657}.ai-post-button.is-active{border-color:#ff6388;background:rgba(202,54,92,.23);color:#ff91ab;box-shadow:0 0 0 2px rgba(255,96,133,.11)}.ai-post-button.tip{background:#1d3151;border-color:rgba(126,184,255,.42);color:#d7eaff}.ai-post-button.download{background:linear-gradient(135deg,#3176c4,#5b9ce5);border-color:#76b6ff;color:#f7fbff}.ai-post-tip-summary{color:#9eb7d8}.ai-comments{padding:14px}.ai-asset-comment{display:flex;gap:9px;padding:12px 0;border-top:1px solid rgba(121,171,233,.14)}.ai-asset-comment:first-child{border-top:0}.ai-asset-comment-avatar{display:grid;place-items:center;flex:0 0 30px;width:30px;height:30px;overflow:hidden;border:0;border-radius:50%;background:linear-gradient(135deg,#79b8ff,#f39d72);color:#0b1421;font-size:10px;font-weight:900}.ai-asset-comment-avatar img{width:100%;height:100%;object-fit:cover}.ai-asset-comment-main{min-width:0;flex:1}.ai-asset-comment-head{display:flex;align-items:center;gap:6px}.ai-asset-comment-head strong{font-size:11px}.ai-asset-comment-head time{color:#8194ae;font-size:10px}.ai-asset-comment-main p{margin:5px 0 0;color:#d3dfed;font-size:12px;line-height:1.5;white-space:pre-wrap}.ai-asset-comment-tools{display:flex;gap:8px;margin-top:8px}.ai-asset-comment-tools button{min-height:26px;padding:0 8px;border:1px solid rgba(121,171,233,.22);border-radius:999px;background:#14243c;color:#b9cbe0;font:800 10px system-ui;cursor:pointer}.ai-asset-comment-tools button.is-active{border-color:#ff6687;background:rgba(218,59,94,.18);color:#ff91a8}.ai-comment-form{grid-template-columns:1fr auto;align-items:end}.ai-comment-form textarea{min-height:48px;border:0;border-bottom:1px solid rgba(151,190,235,.5);border-radius:0;background:transparent}.ai-comment-form textarea:focus{outline:0;border-color:#8fc9ff}.ai-comment-form button{min-height:36px;border-radius:999px;background:#edf4ff;color:#142033}.ai-community-heart-burst{position:fixed;z-index:10200;pointer-events:none;color:#ff5e82;font-size:26px;animation:aiCommunityHeartBurst .75s ease-out forwards}.ai-post-button.is-hearting{animation:aiCommunityHeartPop .45s ease}@media(max-width:860px){.ai-assets-modal{place-content:start;grid-template-columns:1fr;overflow:auto;padding:12px}.ai-model-stage{height:min(48vh,440px);border-radius:15px 15px 0 0}.ai-post-panel{height:auto;max-height:none;border-top:0;border-left:1px solid rgba(120,172,236,.3);border-radius:0 0 15px 15px}.ai-comment-form{grid-template-columns:1fr}.ai-comment-form button{justify-self:end}}';

  readerStyle.textContent += '.ai-post-rating{align-items:center;gap:3px;color:#fff}.ai-post-rating button{font-size:23px;line-height:1;transition:transform .14s ease,color .14s ease}.ai-post-rating button:hover,.ai-post-rating button.is-preview{color:#ffcc64;transform:translateY(-2px) scale(1.12);text-shadow:0 0 12px rgba(255,190,66,.34)}.ai-post-rating button.is-average{color:#dcae4b}.ai-post-rating small{display:inline-flex;align-items:center;min-width:46px;height:24px;margin-left:8px;color:#fff;font-size:13px;font-weight:850;line-height:1}.ai-post-actions .ai-post-button:first-child{min-width:58px;padding-inline:14px;gap:7px}.ai-post-actions .ai-post-button:first-child b{min-width:13px;text-align:center}.ai-assets-comments{margin-top:18px;padding:16px 0 0;border-top:1px solid rgba(121,171,233,.2)}.ai-assets-comments h3{margin:0 0 15px;color:#f3f7ff;font-size:15px}.ai-assets-comment-count{margin-left:5px;color:#9eb4d0;font-size:11px}.ai-assets-comment-compose{display:grid;grid-template-columns:36px minmax(0,1fr);gap:10px;padding:0 0 16px}.ai-assets-comment-compose textarea{width:100%;min-height:39px;padding:7px 0;border:0;border-bottom:1px solid rgba(177,205,239,.5);outline:0;resize:vertical;background:transparent;color:#f4f8ff;font:700 12px system-ui}.ai-assets-comment-compose textarea:focus{border-color:#dceaff}.ai-assets-comment-submit-row{display:flex;justify-content:flex-end;gap:9px;margin-top:10px}.ai-assets-comment-submit-row button{min-height:34px;padding:0 13px;border:0;border-radius:999px;font:900 11px system-ui;cursor:pointer}.ai-assets-comment-cancel{background:#3a3b40;color:#f5f5f5}.ai-assets-comment-submit{background:#f4f6fb;color:#141925}.ai-assets-comment{display:flex;gap:10px;padding:13px 0;border-top:1px solid rgba(121,171,233,.14)}.ai-assets-comment.is-reply{margin-left:34px;padding-left:12px;border-left:1px solid rgba(151,187,231,.2)}.ai-assets-comment-avatar{flex:0 0 35px;width:35px;height:35px}.ai-assets-comment-head{gap:6px}.ai-assets-comment-head strong{color:#f4f8ff;font-size:12px}.ai-assets-comment-head time{color:#8fa1bb;font-size:10px}.ai-assets-comment-main p{margin-top:5px}.ai-assets-comment-tools{gap:7px}.ai-assets-comment-tools button{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;padding:0 9px;border:1px solid rgba(135,178,230,.24);border-radius:999px;background:#16263b;color:#d9e9ff;font:900 11px system-ui;cursor:pointer}.ai-assets-comment-tools button[data-vote="like"].is-active{border-color:#ff6687;background:rgba(218,59,94,.18);color:#ff8ca5}.ai-assets-comment-menu{position:relative;margin-left:auto}.ai-assets-comment-menu-panel{position:absolute;z-index:5;right:0;top:31px;display:grid;min-width:110px;padding:5px;border:1px solid rgba(180,210,248,.25);border-radius:9px;background:#172235;box-shadow:0 12px 26px rgba(0,0,0,.42)}.ai-assets-comment-menu-panel[hidden]{display:none}.ai-assets-comment-menu-panel button{padding:8px;border:0;background:transparent;color:#e7effb;text-align:left;font:800 11px system-ui;cursor:pointer}.ai-assets-comment-menu-panel button:hover{background:#293b54}.ai-assets-tip-modal{position:fixed;z-index:10250;inset:0;display:grid;place-items:center;padding:20px;background:rgba(3,7,14,.68);backdrop-filter:blur(7px)}.ai-assets-tip-modal[hidden]{display:none}.ai-assets-tip-card{width:min(390px,100%);padding:22px;border:1px solid rgba(126,184,255,.38);border-radius:17px;background:linear-gradient(145deg,#172844,#0d1728);box-shadow:0 28px 75px rgba(0,0,0,.58);color:#eff6ff}.ai-assets-tip-card h3{margin:0;color:#f5f9ff;font-size:18px}.ai-assets-tip-card p{margin:7px 0 16px;color:#aabdd4;font-size:12px;line-height:1.55}.ai-assets-tip-card input{width:100%;height:45px;border:1px solid rgba(145,190,246,.46);border-radius:10px;background:#0b1422;color:#f4f8ff;padding:0 12px;font:800 15px system-ui}.ai-assets-tip-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:16px}.ai-assets-tip-actions button{min-height:36px;padding:0 14px;border:0;border-radius:999px;font:900 11px system-ui;cursor:pointer}.ai-assets-tip-cancel{background:#303742;color:#f2f5fa}.ai-assets-tip-send{background:linear-gradient(135deg,#4c91dc,#77b5f3);color:#071220}.ai-asset-card{min-height:270px}.ai-asset-art,.ai-asset-fallback{aspect-ratio:.92}.ai-asset-card-controls{position:absolute;z-index:3;top:9px;right:9px;left:9px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}.ai-asset-card-like,.ai-asset-card-stat{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:28px;padding:0 5px;border:1px solid rgba(135,178,230,.28);border-radius:999px;background:rgba(11,20,35,.8);color:#d9e9ff;font:900 10px system-ui;white-space:nowrap}.ai-asset-card-like{cursor:pointer}.ai-asset-card-like.is-active{border-color:#ff6687;background:rgba(218,59,94,.26);color:#ff9ab0}.ai-asset-card-stat{color:#dce9fa}.ai-asset-card-stat:nth-child(2){color:#ffd068}.ai-asset-card-stat:nth-child(4){color:#b8c9e0}';
  readerStyle.textContent += '.ai-asset-card-controls{grid-template-columns:repeat(2,minmax(0,1fr));right:auto;width:118px}.ai-asset-card-open{position:absolute;z-index:2;inset:0;width:100%;height:100%;margin:0;padding:0;border:0;background:transparent;cursor:pointer}.ai-asset-overlay{z-index:2;pointer-events:none}.ai-asset-card-bottom{display:flex;align-items:center;justify-content:space-between;gap:8px}.ai-asset-card-views{color:#c4d5e9;font-size:10px;font-weight:850;white-space:nowrap}.ai-assets-comments.ai-community-reader-comments{margin-top:18px;padding:0;border:0;background:transparent;box-shadow:none}.ai-assets-comment-form.ai-community-reader-form{display:block!important;width:100%!important;min-height:0!important;margin:8px 0 14px!important;padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;box-shadow:none!important;overflow:visible!important}.ai-assets-comment-form .ai-community-reader-form-entry{display:flex!important;align-items:center!important;gap:12px!important;width:100%!important;padding:0!important}.ai-assets-comment-form .ai-community-reader-form-avatar{position:relative!important;display:block!important;flex:0 0 38px!important;width:38px!important;height:38px!important;min-width:38px!important;overflow:hidden!important;padding:0!important;border:0!important;border-radius:50%!important;background:#263447!important}.ai-assets-comment-form .ai-community-reader-form-avatar img{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;object-fit:cover!important}.ai-assets-comment-form #aiAssetsComment{display:block!important;flex:1 1 auto!important;width:1px!important;height:38px!important;min-height:38px!important;margin:0!important;padding:0 0 2px!important;border:0!important;border-bottom:1px solid rgba(210,220,232,.45)!important;border-radius:0!important;outline:0!important;background:transparent!important;box-shadow:none!important;color:#edf5ff!important;font:600 13px/36px system-ui!important}.ai-assets-comment-form #aiAssetsComment:focus{border-bottom-color:#eff6ff!important}.ai-assets-comment-form #aiAssetsComment::placeholder{color:#aab5c4!important;opacity:1!important}.ai-assets-comment-form .ai-community-reader-form-bar{display:flex!important;justify-content:flex-end!important;align-items:center!important;gap:10px!important;min-height:42px!important;margin:0 0 0 50px!important;padding:8px 0 0!important;border:0!important;background:transparent!important}.ai-assets-comment-form .ai-community-reader-form-bar button{min-width:76px!important;height:34px!important;min-height:34px!important;margin:0!important;padding:0 15px!important;border:0!important;border-radius:999px!important;background:#f4f5f7!important;color:#111820!important;font:800 12px system-ui!important}.ai-assets-comment-form .ai-community-reader-form-bar button[data-cancel-asset-comment]{min-width:68px!important;background:#34363a!important;color:#f4f5f7!important}.ai-assets-tip-leaderboard{margin:0 0 16px;padding:12px;border:1px solid rgba(126,184,255,.2);border-radius:12px;background:rgba(8,18,32,.55)}.ai-assets-tip-leaderboard h3{margin:0 0 9px;color:#f2f7ff;font-size:12px}.ai-assets-tip-leaderboard ol{display:grid;gap:6px;margin:0;padding:0;list-style:none}.ai-assets-tip-leaderboard li{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:7px;align-items:center;color:#c9d9ec;font-size:11px;font-weight:750}.ai-assets-tip-rank{color:#ffcf6b;font-weight:950}.ai-assets-tip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ai-assets-tip-amount{color:#8fc5ff;font-weight:900}';
  readerStyle.textContent += '.community-page,.ai-assets-hub{min-height:calc(100vh + 120px)}.ai-post-rating{display:flex;align-items:center}.ai-post-view-count{margin-left:auto;color:#b9cce3;font-size:11px;font-weight:850;white-space:nowrap}.ai-post-actions .ai-post-button:first-child{font-size:16px}.ai-post-actions .ai-post-button:first-child b{font-size:11px}.ai-assets-comments h3{padding-left:2px;overflow:visible}.ai-assets-comment{border-top:0}.ai-assets-comment-head{display:flex;align-items:center;width:100%}.ai-assets-comment-menu{margin-left:auto}.ai-assets-comment-replies-toggle{margin:8px 0 0 34px}.ai-assets-comment-replies-toggle button{padding:0;border:0;background:transparent;color:#91c6ff;font:850 11px system-ui;cursor:pointer}.ai-assets-comment-replies-toggle button:hover{color:#d8edff;text-decoration:underline}.ai-assets-comment-replies{position:relative;margin:9px 0 0 34px;padding-left:22px}.ai-assets-comment-replies::before{content:"";position:absolute;top:0;bottom:17px;left:0;border-left:1px solid rgba(151,187,231,.32)}.ai-assets-comment.is-reply{position:relative;margin-left:0;padding-left:0;border-left:0}.ai-assets-comment.is-reply::before{content:"";position:absolute;top:17px;left:-23px;width:16px;height:16px;border-left:1px solid rgba(151,187,231,.32);border-bottom:1px solid rgba(151,187,231,.32);border-bottom-left-radius:12px}.ai-assets-comment-reply-target{margin-right:5px;color:#82bdff;font-weight:850}';
  // Keep an opened UGC above the header, sidebars, and page content. It is a
  // centered dialog, not another section rendered below the Community page.
  readerStyle.textContent += '.ai-assets-modal{position:fixed!important;z-index:2147483000!important;inset:0!important;display:grid!important;box-sizing:border-box!important;grid-template-columns:minmax(0,760px) minmax(320px,430px)!important;grid-template-rows:minmax(0,650px)!important;place-content:center!important;width:auto!important;height:auto!important;padding:clamp(12px,3vw,34px)!important;background:rgba(3,7,14,.78)!important;backdrop-filter:blur(10px)}.ai-assets-modal[hidden]{display:none!important}.ai-assets-tip-modal{z-index:2147483600!important}.ai-model-stage{width:100%!important;height:min(650px,calc(100vh - 68px))!important;min-height:0!important;border-radius:18px 0 0 18px!important}.ai-post-panel{width:100%!important;height:min(650px,calc(100vh - 68px))!important;box-sizing:border-box!important;border-radius:0 18px 18px 0!important}@media(max-width:1240px){.ai-assets-modal{grid-template-columns:minmax(0,1.2fr) minmax(320px,.7fr)!important}}@media(max-width:860px){.ai-assets-modal{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(300px,48vh) auto!important;place-content:start!important;overflow:auto!important;padding:10px!important}.ai-model-stage{height:min(48vh,440px)!important;border-radius:15px 15px 0 0!important}.ai-post-panel{height:auto!important;max-height:none!important;border-radius:0 0 15px 15px!important}}';
  readerStyle.textContent += '.ai-post-button.danger{border-color:rgba(255,110,110,.5)!important;background:linear-gradient(135deg,rgba(159,42,42,.46),rgba(78,20,28,.8))!important;color:#ffd7d7!important}.ai-post-button.danger:hover{border-color:rgba(255,150,150,.82)!important;background:linear-gradient(135deg,rgba(188,50,50,.6),rgba(102,26,36,.9))!important}.ai-asset-card-delete{position:absolute;z-index:4;top:9px;right:9px;display:inline-flex;align-items:center;justify-content:center;min-height:28px;padding:0 9px;border:1px solid rgba(255,110,110,.5);border-radius:999px;background:rgba(104,25,35,.88);color:#ffd7d7;font:900 10px system-ui;cursor:pointer}.ai-asset-card-delete:hover{border-color:rgba(255,150,150,.86);background:rgba(144,34,46,.94)}.ai-asset-card.has-admin-action .ai-asset-card-controls{right:auto;width:118px}';
  readerStyle.textContent += '.ai-asset-admin-menu{position:relative;z-index:8;margin-left:8px}.ai-asset-admin-menu summary{display:grid;width:32px;height:32px;place-items:center;border:1px solid rgba(130,177,235,.34);border-radius:9px;background:#152943;color:#e8f3ff;font:900 21px/1 system-ui;cursor:pointer;list-style:none}.ai-asset-admin-menu summary::-webkit-details-marker{display:none}.ai-asset-admin-menu>div{position:absolute;z-index:10;top:38px;right:0;display:none;min-width:166px;padding:6px;border:1px solid rgba(130,177,235,.34);border-radius:10px;background:#13243b;box-shadow:0 16px 34px rgba(0,0,0,.45)}.ai-asset-admin-menu[open]>div{display:block}.ai-asset-admin-menu button{width:100%;padding:9px;border:0;border-radius:7px;background:transparent;color:#ffd1d9;text-align:left;font:800 11px system-ui;cursor:pointer}.ai-asset-admin-menu button:hover{background:rgba(204,69,91,.18)}.ai-asset-post-admin-menu{margin-left:4px}.ai-asset-card-admin-menu{position:absolute;top:8px;right:8px;margin:0}.ai-asset-card-admin-menu summary{width:28px;height:28px;border-radius:999px;font-size:18px}.ai-asset-card-admin-menu>div{top:34px;right:0}.ai-asset-card.has-admin-action .ai-asset-card-controls{right:auto;width:118px}';
  readerStyle.textContent += '@media(max-width:820px){body.rblx-mobile-shell.rblx-community-page .rblx-shell{grid-template-columns:minmax(0,1fr)!important;width:100%!important;max-width:100%!important;overflow-x:clip!important}body.rblx-mobile-shell.rblx-community-page .rblx-shell-body,body.rblx-mobile-shell.rblx-community-page .rblx-shell-center,body.rblx-mobile-shell.rblx-community-page .rblx-shell-page,body.rblx-mobile-shell.rblx-community-page .community-page{width:100%!important;max-width:100%!important;min-width:0!important;box-sizing:border-box!important}body.rblx-mobile-shell.rblx-community-page .community-page{padding:0 0 104px!important}body.rblx-mobile-shell.rblx-community-page .ai-assets-hub{width:100%!important;max-width:100%!important;min-width:0!important;min-height:calc(100dvh - 76px);padding:18px 12px 42px!important;background:radial-gradient(circle at 12% 0,rgba(65,111,185,.18),transparent 30%),#0b111d!important}body.rblx-mobile-shell.rblx-community-page .ai-assets-top{display:grid;min-width:0;gap:14px;margin-bottom:14px}body.rblx-mobile-shell.rblx-community-page .ai-assets-eyebrow{margin-bottom:6px;font-size:10px}body.rblx-mobile-shell.rblx-community-page .ai-assets-title{font-size:clamp(37px,12vw,52px);line-height:.9}body.rblx-mobile-shell.rblx-community-page .ai-assets-copy{max-width:36ch;margin-top:10px;font-size:13px;line-height:1.5}body.rblx-mobile-shell.rblx-community-page .ai-assets-toolbar{width:100%}body.rblx-mobile-shell.rblx-community-page .ai-assets-filter{width:100%;height:44px}body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs{position:relative;width:calc(100% + 8px);margin:0 -4px 16px;padding:2px 4px 10px;gap:7px;scroll-snap-type:x proximity;-webkit-overflow-scrolling:touch}body.rblx-mobile-shell.rblx-community-page .ai-assets-tab{min-height:38px;padding:0 13px;scroll-snap-align:start;font-size:11px}body.rblx-mobile-shell.rblx-community-page .ai-assets-grid{width:100%;max-width:100%;min-width:0;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}body.rblx-mobile-shell.rblx-community-page .ai-asset-card{border-radius:12px;min-width:0;min-height:0}body.rblx-mobile-shell.rblx-community-page .ai-asset-card-controls{width:106px;gap:4px}body.rblx-mobile-shell.rblx-community-page .ai-asset-card-like,body.rblx-mobile-shell.rblx-community-page .ai-asset-card-stat{min-height:25px;font-size:9px}body.rblx-mobile-shell.rblx-community-page .ai-asset-overlay{padding:38px 8px 8px}body.rblx-mobile-shell.rblx-community-page .ai-asset-creator{overflow:hidden;font-size:10px;white-space:nowrap;text-overflow:ellipsis}body.rblx-mobile-shell.rblx-community-page .ai-community-create{margin:0 0 13px}body.rblx-mobile-shell.rblx-community-page .ai-community-create button{width:100%;min-height:43px}body.rblx-mobile-shell.rblx-community-page .ai-community-strip{width:calc(100% + 4px);margin:0 -2px;padding:2px 2px 16px;gap:10px;scroll-snap-type:x proximity}body.rblx-mobile-shell.rblx-community-page .ai-community-topic{flex-basis:min(84vw,330px);min-height:166px;padding:15px;scroll-snap-align:start}body.rblx-mobile-shell.rblx-community-page .ai-community-topic h2{font-size:17px}body.rblx-mobile-shell.rblx-community-page .ai-community-topic-footer{margin-top:10px}body.rblx-mobile-shell.rblx-community-page .ai-community-reader{padding:8px}body.rblx-mobile-shell.rblx-community-page .ai-community-reader-card{width:100%;padding:16px 14px;border-radius:15px}body.rblx-mobile-shell.rblx-community-page .ai-community-reader-card h2{font-size:24px}body.rblx-mobile-shell.rblx-community-page .ai-community-reader-actions{grid-template-columns:1fr 1fr;gap:7px}body.rblx-mobile-shell.rblx-community-page .ai-community-reader-comments{padding:14px}}@media(max-width:360px){body.rblx-mobile-shell.rblx-community-page .ai-assets-grid{grid-template-columns:1fr}body.rblx-mobile-shell.rblx-community-page .ai-community-reader-actions{grid-template-columns:1fr}}';
  readerStyle.textContent += '.ai-assets-tabs-wrap{position:relative;z-index:2;max-width:1800px;margin:0 auto}.ai-assets-tabs-scroll{display:none}@media(max-width:820px){body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs-wrap{width:calc(100% + 8px);margin:0 -4px 16px}body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs{width:100%;margin:0;padding:2px 42px 10px}body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs-scroll{position:absolute;z-index:3;top:50%;display:grid;width:31px;height:31px;padding:0;place-items:center;border:1px solid rgba(122,184,255,.55);border-radius:50%;background:#1b3552;color:#eff7ff;box-shadow:0 7px 18px rgba(0,0,0,.32);font:900 26px/1 system-ui;transform:translateY(-58%);cursor:pointer}body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs-scroll-prev{left:5px}body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs-scroll-next{right:5px}}';
  readerStyle.textContent += '@media(max-width:820px){body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs{overflow-x:scroll!important;scrollbar-width:thin!important;scrollbar-color:#78b8ff rgba(103,143,196,.3)!important;padding:2px 4px 13px!important}body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs::-webkit-scrollbar{display:block!important;height:6px!important}body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs::-webkit-scrollbar-track{border-radius:999px;background:rgba(103,143,196,.3)}body.rblx-mobile-shell.rblx-community-page .ai-assets-tabs::-webkit-scrollbar-thumb{border-radius:999px;background:linear-gradient(90deg,#5f9ce7,#8ecbff)}}';
  readerStyle.textContent += '.ai-asset-model-preview{display:grid;place-items:center;width:100%;aspect-ratio:.92;overflow:hidden;background:radial-gradient(circle at 50% 35%,#263b58,#0b121e 72%)}.ai-asset-model-preview canvas{display:block;width:100%!important;height:100%!important;touch-action:none}.ai-asset-model-preview.is-unavailable{color:#b7d3fa;font-size:42px;font-weight:300}.ai-asset-model-preview.is-unavailable span{filter:drop-shadow(0 4px 14px rgba(111,173,255,.42))}';
  readerStyle.textContent += '.ai-asset-post-admin-menu{position:relative;z-index:40;margin-left:8px}.ai-asset-post-admin-menu .ai-asset-admin-trigger{display:grid!important;box-sizing:border-box!important;width:40px!important;height:40px!important;min-height:40px!important;padding:0!important;place-items:center;border:1px solid rgba(130,177,235,.48)!important;border-radius:10px!important;background:#152943!important;color:#e8f3ff!important;font:900 23px/1 system-ui!important;cursor:pointer}.ai-asset-post-admin-menu .ai-asset-admin-trigger:hover,.ai-asset-post-admin-menu.is-open .ai-asset-admin-trigger{border-color:#8ecbff!important;background:#203c60!important}.ai-asset-post-admin-menu .ai-asset-admin-panel{position:absolute;z-index:50;top:46px;right:0;display:none;min-width:180px;padding:6px;border:1px solid rgba(130,177,235,.42);border-radius:10px;background:#13243b;box-shadow:0 16px 34px rgba(0,0,0,.55)}.ai-asset-post-admin-menu.is-open .ai-asset-admin-panel{display:block!important}.ai-asset-post-admin-menu .ai-asset-admin-panel button{width:100%;padding:10px;border:0;border-radius:7px;background:transparent;color:#ffd1d9;text-align:left;font:800 11px system-ui;cursor:pointer}.ai-asset-post-admin-menu .ai-asset-admin-panel button:hover{background:rgba(204,69,91,.18)}.ai-post-creator .ai-post-profile-link{position:relative;z-index:2;display:block;border:0!important;background:transparent!important;box-shadow:none!important;appearance:none!important;color:inherit!important;text-align:left;font:inherit;text-decoration:none!important;cursor:pointer}.ai-post-creator .ai-post-profile-avatar{flex:0 0 42px;width:42px;height:42px;padding:0!important;border-radius:50%}.ai-post-creator .ai-post-profile-copy{min-width:0;padding:0!important}.ai-post-creator .ai-post-profile-link:hover strong{color:#a9d8ff;text-decoration:underline;text-underline-offset:3px}.ai-post-creator .ai-post-profile-link:focus-visible{outline:2px solid #8ecbff;outline-offset:3px;border-radius:7px}.ai-assets-modal-ad-rail{display:none}.ai-assets-modal-ad-rail[hidden]{display:none!important}@media(min-width:1200px) and (min-height:620px){.ai-assets-modal-ad-rail:not([hidden]){position:fixed!important;z-index:2147483646!important;top:50vh!important;display:flex!important;width:160px!important;min-height:626px;flex-direction:column;align-items:center;transform:translateY(-50%)!important}.ai-assets-modal-ad-rail.is-left{left:max(12px,calc(50vw - 790px))!important}.ai-assets-modal-ad-rail.is-right{right:max(12px,calc(50vw - 790px))!important}.ai-assets-modal-ad-rail>span{padding:5px 0 3px;color:#94aabd;font-size:9px;font-weight:800;letter-spacing:.1em;text-transform:uppercase}.ai-assets-modal-ad-rail iframe{display:block;width:160px;height:600px;border:0;border-radius:8px;background:#0a111d}}';
  readerStyle.textContent += '.ai-asset-card-open{z-index:1!important}.ai-asset-overlay{z-index:4!important}.ai-asset-profile-link{position:relative!important;z-index:12!important;pointer-events:auto!important;border:0!important;background:transparent!important;color:inherit!important;text-align:left;text-decoration:none!important;cursor:pointer}.ai-asset-profile-link:hover{color:#d8ecff!important}.ai-asset-card-admin-menu{position:absolute!important;z-index:14!important;top:8px!important;right:8px!important;margin:0!important}.ai-asset-card-admin-menu .ai-asset-card-menu-trigger{display:grid!important;place-items:center!important;width:34px!important;height:34px!important;min-height:34px!important;padding:0!important;border:1px solid rgba(130,177,235,.42)!important;border-radius:9px!important;background:#152943!important;color:#e8f3ff!important;font:900 21px/1 system-ui!important;cursor:pointer!important}.ai-asset-card-admin-menu .ai-asset-card-menu-panel{position:absolute!important;z-index:20!important;top:40px!important;right:0!important;display:none!important;min-width:170px!important;padding:6px!important;border:1px solid rgba(130,177,235,.42)!important;border-radius:10px!important;background:#13243b!important;box-shadow:0 16px 34px rgba(0,0,0,.55)!important}.ai-asset-card-admin-menu.is-open .ai-asset-card-menu-panel{display:block!important}.ai-asset-card-admin-menu .ai-asset-card-menu-panel button{width:100%!important;padding:10px!important;border:0!important;border-radius:7px!important;background:transparent!important;color:#ffd1d9!important;text-align:left!important;font:800 11px system-ui!important;cursor:pointer!important}.ai-asset-card-admin-menu .ai-asset-card-menu-panel button:hover{background:rgba(204,69,91,.18)!important}.ai-asset-post-admin-menu .ai-asset-admin-trigger{width:34px!important;height:34px!important;min-height:34px!important;font-size:21px!important}';
  // This must stay separate from the large generated reader stylesheet. A missing
  // closing media brace in that sheet previously made the card controls inert on
  // desktop, even though the HTML and event handlers had already loaded.
  var assetControlsStyle = document.createElement('style');
  assetControlsStyle.textContent = '.ai-asset-card-open{z-index:1!important}.ai-asset-overlay{z-index:4!important;pointer-events:auto!important}.ai-asset-profile-link{position:relative!important;z-index:30!important;display:flex!important;align-items:center!important;pointer-events:auto!important;border:0!important;background:transparent!important;color:inherit!important;text-decoration:none!important;cursor:pointer!important}.ai-asset-card-admin-menu{position:absolute!important;z-index:40!important;top:8px!important;right:8px!important;margin:0!important;pointer-events:auto!important}.ai-asset-card-menu-trigger,.ai-asset-post-admin-menu .ai-asset-admin-trigger{display:grid!important;box-sizing:border-box!important;width:36px!important;height:36px!important;min-height:36px!important;padding:0!important;place-items:center!important;border:1px solid rgba(130,177,235,.48)!important;border-radius:10px!important;background:#152943!important;color:#e8f3ff!important;font:900 22px/1 system-ui!important;cursor:pointer!important}.ai-asset-card-menu-panel,.ai-asset-post-admin-menu .ai-asset-admin-panel{position:absolute!important;z-index:50!important;top:42px!important;right:0!important;min-width:176px!important;padding:6px!important;border:1px solid rgba(130,177,235,.42)!important;border-radius:10px!important;background:#13243b!important;box-shadow:0 16px 34px rgba(0,0,0,.55)!important}.ai-asset-card-menu-panel[hidden],.ai-asset-post-admin-menu .ai-asset-admin-panel[hidden]{display:none!important}.ai-asset-card-menu-panel button,.ai-asset-post-admin-menu .ai-asset-admin-panel button{width:100%!important;padding:10px!important;border:0!important;border-radius:7px!important;background:transparent!important;color:#ffd1d9!important;text-align:left!important;font:800 11px system-ui!important;cursor:pointer!important}.ai-asset-card-menu-panel button:hover,.ai-asset-post-admin-menu .ai-asset-admin-panel button:hover{background:rgba(204,69,91,.18)!important}';
  assetControlsStyle.textContent += '.ai-assets-tip-modal{position:fixed!important;z-index:2147483600!important;inset:0!important;display:grid!important;place-items:center!important;background:rgba(2,5,12,.86)!important;backdrop-filter:blur(22px) saturate(.72)!important}.ai-assets-tip-modal[hidden]{display:none!important}.ai-assets-community-toast{position:fixed;z-index:2147483647;right:24px;bottom:24px;max-width:min(390px,calc(100vw - 48px));padding:13px 16px;border:1px solid rgba(126,184,255,.55);border-radius:12px;background:#152943;color:#eff6ff;box-shadow:0 18px 44px rgba(0,0,0,.52);font:800 12px system-ui;opacity:0;pointer-events:none;transform:translateY(12px);transition:opacity .2s ease,transform .2s ease}.ai-assets-community-toast.is-visible{opacity:1;transform:translateY(0)}.ai-assets-tip-profile{display:flex;min-width:0;align-items:center;gap:7px;color:inherit;text-decoration:none}.ai-assets-tip-profile:hover .ai-assets-tip-name{color:#a8d7ff;text-decoration:underline}.ai-assets-tip-avatar{width:24px;height:24px;flex:0 0 24px;border-radius:50%;overflow:hidden}.ai-assets-tip-avatar img{width:100%;height:100%;object-fit:cover}';
  document.head.appendChild(assetControlsStyle);
  // Keep Community overlays outside the shell scroll area and center them in the viewport.
  var overlayStyle = document.createElement('style');
  overlayStyle.textContent = [
    ':is(#aiCommunityReader,#aiCommunityComposer,#aiAssetsModal,#aiAssetsTipModal){position:fixed!important;inset:0!important;box-sizing:border-box;overflow:auto;overscroll-behavior:contain;background:rgba(3,7,14,.72)!important;-webkit-backdrop-filter:blur(10px)!important;backdrop-filter:blur(10px)!important}',
    ':is(#aiCommunityReader,#aiCommunityComposer,#aiAssetsModal,#aiAssetsTipModal,#aiCommunityProfileCard)[hidden]{display:none!important}',
    ':is(#aiCommunityReader,#aiCommunityComposer,#aiAssetsTipModal):not([hidden]){display:grid!important;place-items:center!important;grid-template:minmax(0,1fr)/minmax(0,1fr);padding:clamp(12px,3vw,24px)!important}',
    ':is(#aiCommunityReader,#aiCommunityComposer,#aiAssetsTipModal)>:is(.ai-community-reader-card,.ai-community-composer-card,.ai-assets-tip-card){box-sizing:border-box;min-height:0;max-height:100%;overflow:auto;overscroll-behavior:contain}',
    '#aiCommunityComposer .ai-community-composer-card{border-radius:18px}',
    '#aiAssetsModal{place-content:safe center center!important}'
  ].join('');
  document.head.appendChild(overlayStyle);
  gallery.className = 'ai-assets-hub';
  page.insertBefore(gallery, page.firstChild);
  gallery.innerHTML = '<div class="ai-assets-top"><div><p class="ai-assets-eyebrow">RBLXTools Community</p><h1 class="ai-assets-title">AI <em>Assets</em></h1><p class="ai-assets-copy">Every completed generation joins the community gallery. Explore creator work in 3D, follow the artists you like, leave a reaction, or send a token tip.</p></div><div class="ai-assets-toolbar"><select class="ai-assets-filter" id="aiAssetsSort"><option value="new">Newest</option><option value="popular">Most liked</option></select></div></div><div class="ai-assets-grid" id="aiAssetsGrid"></div>';
  gallery.insertAdjacentHTML('afterbegin', '<nav class="ai-assets-tabs" aria-label="Community sections"><button class="ai-assets-tab is-active" type="button" data-community-tab="assets">AI UGC</button><button class="ai-assets-tab" type="button" data-community-tab="game-assets">AI Game Assets</button><button class="ai-assets-tab" type="button" data-community-tab="announcement">Announcements</button><button class="ai-assets-tab" type="button" data-community-tab="changelog">Changelog</button><button class="ai-assets-tab" type="button" data-community-tab="known-issue">Known Issues</button><button class="ai-assets-tab" type="button" data-community-tab="bug-report">Bug Reports</button><button class="ai-assets-tab" type="button" data-community-tab="feedback">Feedback</button><button class="ai-assets-tab" type="button" data-community-tab="q-and-a">Q&amp;A</button></nav>');
  document.querySelector('.ai-assets-tabs').insertAdjacentHTML('afterend', '<section class="ai-community-create" id="aiCommunityCreate" hidden><button type="button" data-open-community-create="true"><span>+</span> Create post</button></section>');
  document.body.insertAdjacentHTML('beforeend', '<section class="ai-assets-modal" id="aiAssetsModal" data-rblx-shell-overlay="true" role="dialog" aria-modal="true" aria-label="AI asset" hidden><div class="ai-model-stage"><button class="ai-model-back" id="aiAssetsClose" type="button">&#8592; Back to gallery</button><div class="ai-model-canvas" id="aiAssetsCanvas"><div class="ai-model-loader" role="status">Loading 3D preview</div></div><div class="ai-model-help">Drag to rotate &middot; scroll to zoom</div></div><aside class="ai-post-panel" id="aiAssetsPostPanel"></aside></section><section class="ai-assets-tip-modal" id="aiAssetsTipModal" data-rblx-shell-overlay="true" role="dialog" aria-modal="true" aria-label="Tip tokens" hidden><form class="ai-assets-tip-card" id="aiAssetsTipForm"><h3>Tip this creator</h3><p>Send AI tokens directly to support this generation.</p><input id="aiAssetsTipAmount" type="number" min="1" max="5000" value="10" inputmode="numeric" required /><div class="ai-assets-tip-actions"><button class="ai-assets-tip-cancel" type="button" data-close-ai-tip="true">Cancel</button><button class="ai-assets-tip-send" type="submit">Send tip</button></div></form></section><section class="ai-community-composer" id="aiCommunityComposer" data-rblx-shell-overlay="true" role="dialog" aria-modal="true" aria-label="Create community post" hidden><div class="ai-community-composer-card"><header class="ai-community-composer-head"><strong>Create post</strong><button type="button" aria-label="Close" data-close-community-create="true">&times;</button></header><form id="aiCommunityCreateForm"><div class="ai-community-composer-context"><span class="ai-community-composer-avatar" id="aiCommunityComposerAvatar">R</span><input id="aiCommunityCreateCategory" type="hidden" /><span class="ai-community-category-name" id="aiCommunityCategoryName"></span><label id="aiCommunityRatingWrap" hidden>Rating<div class="ai-community-stars" id="aiCommunityStars"><button type="button" data-community-rating="1" aria-label="Rate 1 out of 5">&#9733;</button><button type="button" data-community-rating="2" aria-label="Rate 2 out of 5">&#9733;</button><button type="button" data-community-rating="3" aria-label="Rate 3 out of 5">&#9733;</button><button type="button" data-community-rating="4" aria-label="Rate 4 out of 5">&#9733;</button><button type="button" data-community-rating="5" aria-label="Rate 5 out of 5">&#9733;</button></div></label></div><input id="aiCommunityCreateTitle" maxlength="140" placeholder="Add a title" required /><textarea id="aiCommunityCreateBody" maxlength="6000" placeholder="What’s happening?" required></textarea><footer class="ai-community-composer-foot"><div><button type="button" data-close-community-create="true">Cancel</button><button type="submit">Post</button></div></footer></form></div></section>');
  document.body.insertAdjacentHTML('beforeend', '<section class="ai-community-reader" id="aiCommunityReader" data-rblx-shell-overlay="true" role="dialog" aria-modal="true" aria-label="Community post" hidden><article class="ai-community-reader-card" id="aiCommunityReaderCard"></article></section><section class="ai-community-profile-card" id="aiCommunityProfileCard" data-rblx-shell-overlay="true" hidden></section>');

  var aiAssetsModal = document.getElementById('aiAssetsModal');

  function assetAvatar(className, name, avatarUrl) {
    return '<i class="' + className + '">' + (/^(?:https?:|\/|data:image\/)/i.test(String(avatarUrl || '')) ? '<img src="' + escapeHtml(avatarUrl) + '" alt="" />' : initials(name)) + '</i>';
  }

  function starRow(item) {
    var rating = Number(item.rating || 0);
    var selected = Number(item.viewerRating || 0);
    return '<div class="ai-post-rating" aria-label="' + (rating ? rating + ' out of 5 stars' : 'No ratings yet') + '">' + [1,2,3,4,5].map(function (value) { return '<button type="button" data-rating="' + value + '" class="' + (value <= selected ? 'is-active' : (value <= rating ? 'is-average' : '')) + '" aria-label="Rate ' + value + ' stars">&#9733;</button>'; }).join('') + (rating ? '<small>' + rating.toFixed(1) + ' (' + Number(item.ratingCount || 0) + ')</small>' : '') + '<span class="ai-post-view-count">' + Number(item.views || 0) + ' views</span></div>';
  }

  function versionCount(group) { return state.items.filter(function (item) { return item.versionGroup === group; }).length; }

  function card(item, index) {
    var canManage = Boolean(state.communityCanCreateAll || state.communityViewer?.canManageAll);
    var creator = item.creatorId ? '<a class="ai-asset-creator ai-asset-profile-link" style="position:relative;z-index:30;display:flex;align-items:center;pointer-events:auto!important;cursor:pointer" href="/members/' + encodeURIComponent(item.creatorId) + '" data-asset-member-profile="true" data-asset-member-profile-id="' + escapeHtml(item.creatorId) + '" data-asset-member-profile-name="' + escapeHtml(item.creatorName || 'Member') + '" data-asset-member-profile-avatar="' + escapeHtml(item.creatorAvatarUrl || '') + '">' + assetAvatar('ai-asset-avatar', item.creatorName, item.creatorAvatarUrl) + ' ' + escapeHtml(item.creatorName) + '</a>' : '<div class="ai-asset-creator">' + assetAvatar('ai-asset-avatar', item.creatorName, item.creatorAvatarUrl) + ' ' + escapeHtml(item.creatorName) + '</div>';
    return '<article class="ai-asset-card' + (canManage ? ' has-admin-action' : '') + '" data-open-asset="' + escapeHtml(item.id) + '">'
      + (item.thumbnailUrl ? '<img class="ai-asset-art" src="' + escapeHtml(item.thumbnailUrl) + '" alt="" loading="' + (index < 8 ? "eager" : "lazy") + '" decoding="async" />' : '<div class="ai-asset-fallback" aria-label="3D asset preview unavailable">AI</div>')
      + (item.versionGroup ? '<span class="ai-asset-version-tag">Regenerated · ' + versionCount(item.versionGroup) + ' versions</span>' : '')
      + '<a class="ai-asset-card-open" href="/community#asset-' + escapeHtml(item.id) + '" data-asset-card-open="' + escapeHtml(item.id) + '" aria-label="Open 3D asset"></a>'
      + '<div class="ai-asset-card-controls"><button class="ai-asset-card-like' + (item.viewerVote === 'like' ? ' is-active' : '') + '" type="button" data-asset-card-like="' + escapeHtml(item.id) + '" aria-label="Like this asset" aria-pressed="' + String(item.viewerVote === 'like') + '">&#9829; <b>' + Number(item.likes || 0) + '</b></button><span class="ai-asset-card-stat">&#9733; ' + (Number(item.rating || 0) ? Number(item.rating).toFixed(1) : '-') + '</span></div>' + (canManage ? '<div class="ai-asset-admin-menu ai-asset-card-admin-menu"><button type="button" class="ai-asset-card-menu-trigger" data-asset-card-menu-toggle aria-expanded="false" aria-label="Post settings">&#8942;</button><div class="ai-asset-card-menu-panel" hidden><button type="button" data-delete-asset="' + escapeHtml(item.id) + '">Delete from Community</button></div></div>' : '') + '<div class="ai-asset-overlay"><div class="ai-asset-card-bottom">' + creator + '<span class="ai-asset-card-views">' + Number(item.views || 0) + ' Views</span></div></div></article>';
  }

  function bindAssetCoverFallbacks(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.ai-asset-art'), function (image) {
      image.addEventListener('error', function () {
        var cardNode = image.closest('[data-open-asset]');
        if (!cardNode) return;
        renderStaticAssetCover(cardNode, cardNode.dataset.openAsset, image);
      }, { once: true });
    });
  }

  // Signed Meshy thumbnail URLs eventually expire. When that happens, make one
  // centered still image from the saved GLB instead of leaving a blank card or
  // running an animated model viewer in the gallery.
  var libraries;
  function ensureViewerLibraries() {
    if (window.THREE && THREE.GLTFLoader && THREE.OrbitControls) return Promise.resolve();
    if (libraries) return libraries;
    function script(src) {
      return new Promise(function(resolve,reject) {
        var tag = document.createElement('script');
        tag.onload = resolve;
        tag.onerror = function(){ reject(new Error('3D preview is unavailable.')); };
        tag.src = src;
        document.head.appendChild(tag);
      });
    }
    libraries = (window.THREE ? Promise.resolve() : script('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'))
      .then(function(){ return Promise.all([
        script('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js'),
        script('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js')
      ]); }).catch(function(error){ libraries = null; throw error; });
    return libraries;
  }
  function renderStaticAssetCover(cardNode, assetId, image) {
    if (!window.THREE || !THREE.GLTFLoader) {
      ensureViewerLibraries().then(function(){
        if (image.isConnected && window.THREE && THREE.GLTFLoader) renderStaticAssetCover(cardNode, assetId, image);
      }).catch(function(){ image.alt='Preview unavailable'; });
      return;
    }
    var stage = document.createElement('div');
    stage.className = 'ai-asset-model-preview';
    stage.setAttribute('aria-label', 'Loading asset cover');
    image.replaceWith(stage);
    var showFallback = function () {
      if (!document.body.contains(stage)) return;
      var fallback = document.createElement('div');
      fallback.className = 'ai-asset-fallback';
      fallback.setAttribute('aria-label', 'Asset cover unavailable');
      fallback.textContent = 'UGC';
      stage.replaceWith(fallback);
    };
    if (!window.THREE || !THREE.GLTFLoader) { showFallback(); return; }
    fetch('/api/ugc/community/' + encodeURIComponent(assetId) + '/model', { credentials: 'include' })
      .then(function (response) { if (!response.ok) throw new Error('Could not load the asset model.'); return response.arrayBuffer(); })
      .then(function (buffer) { var loader = new THREE.GLTFLoader(); return new Promise(function (resolve, reject) { loader.parse(buffer, '', resolve, reject); }); })
      .then(function (gltf) {
        if (!document.body.contains(stage)) return;
        var width = Math.max(160, stage.clientWidth), height = Math.max(160, stage.clientHeight);
        var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(width, height, false);
        renderer.outputEncoding = THREE.sRGBEncoding;
        var scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xeaf3ff, 0x0a121e, 1.55));
        var key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(3, 4, 5); scene.add(key);
        var rim = new THREE.DirectionalLight(0x79b5ff, 1.15); rim.position.set(-4, 2, -3); scene.add(rim);
        var content = new THREE.Group(); content.add(gltf.scene);
        var box = new THREE.Box3().setFromObject(content), center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
        var maxDimension = Math.max(size.x, size.y, size.z) || 1;
        content.position.sub(center); content.scale.setScalar(2.35 / maxDimension); content.rotation.y = -.35;
        scene.add(content);
        var camera = new THREE.PerspectiveCamera(34, width / height, .01, 1000);
        camera.position.set(0, .08, 4.2); camera.lookAt(0, 0, 0);
        renderer.render(scene, camera);
        var still = new Image(); still.className = 'ai-asset-art'; still.alt = ''; still.src = renderer.domElement.toDataURL('image/png');
        renderer.dispose();
        if (document.body.contains(stage)) stage.replaceWith(still);
      })
      .catch(showFallback);
  }

  function bindAssetCardOpeners(root) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-open-asset]'), function (cardNode) {
      cardNode.addEventListener('click', function (event) {
        // The transparent card link is the topmost element on touch devices.
        // Open directly instead of relying on a hashchange event, which does
        // not fire when the current URL already has this asset hash.
        if (event.target.closest('a, button, input, select, textarea, label, details, summary')) return;
        event.preventDefault();
        event.stopPropagation();
        openAssetFromCard(cardNode.getAttribute('data-open-asset'));
      });
    });
  }

  function bindAssetCardCreatorProfiles(root) {
    if (!root) return;
    root.querySelectorAll('[data-asset-member-profile]').forEach(function (profileLink) {
      if (profileLink.dataset.assetMemberProfileBound === 'true') return;
      profileLink.dataset.assetMemberProfileBound = 'true';
      profileLink.addEventListener('mouseenter', function (event) {
        if (!window.RBLXToolsProfile || typeof window.RBLXToolsProfile.preview !== 'function') return;
        window.RBLXToolsProfile.preview({
          userId: profileLink.dataset.assetMemberProfileId || '',
          displayName: profileLink.dataset.assetMemberProfileName || 'Member',
          avatarUrl: profileLink.dataset.assetMemberProfileAvatar || '',
          plan: 'free'
        }, event);
      });
      profileLink.addEventListener('mouseleave', function () {
        if (window.RBLXToolsProfile) window.RBLXToolsProfile.hidePreview();
      });
    });
  }

  function render() {
    var sort = document.getElementById('aiAssetsSort')?.value;
    var grid = document.getElementById('aiAssetsGrid');
    if (!assetCatalogLoaded) {
      grid.innerHTML = assetCatalogError
        ? '<div class="ai-assets-empty" role="status">Could not load AI assets. <button type="button" data-retry-assets>Try again</button></div>'
        : '<div class="ai-assets-empty" role="status">Loading AI assets…</div>';
      return;
    }
    var items = state.items.filter(function (item) { return assetTab(item) === state.currentTab && (!item.versionGroup || item.versionGroup === String(item.id)); });
    items.sort(function (a, b) { if (sort === 'popular') return Number(b.likes) - Number(a.likes); return new Date(b.createdAt) - new Date(a.createdAt); });
    grid.innerHTML = items.length ? items.map(card).join('') : '<div class="ai-assets-empty">No AI assets are available yet.</div>';
    bindAssetCoverFallbacks(grid);
    bindAssetCardOpeners(grid);
    bindAssetCardCreatorProfiles(grid);
  }

  function destroyViewer() { if (!state.viewer) return; state.viewer.active = false; window.removeEventListener('resize', state.viewer.resize); state.viewer.controls.dispose(); state.viewer.renderer.dispose(); state.viewer.renderer.forceContextLoss?.(); state.viewer.container.replaceChildren(); state.viewer = null; }
  var assetPreviewRequest;
  function loadViewer(id, signal) {
    destroyViewer(); var container = document.getElementById('aiAssetsCanvas'); container.innerHTML = '<div class="ai-model-loader" role="status">Loading 3D preview</div>';
    if (!window.THREE || !THREE.GLTFLoader || !THREE.OrbitControls) {
      ensureViewerLibraries().then(function(){
        if (signal.aborted) return;
        if (!window.THREE || !THREE.GLTFLoader || !THREE.OrbitControls) throw Error('3D preview unavailable');
        loadViewer(id,signal);
      }).catch(function(){ if (!signal.aborted) container.textContent = '3D preview is unavailable.'; });
      return;
    }
    fetch('/api/ugc/community/' + encodeURIComponent(id) + '/model', { credentials: 'include', signal: signal }).then(function (response) { if (!response.ok) throw new Error('Could not load this 3D preview.'); return response.arrayBuffer(); }).then(function (buffer) {
      var loader = new THREE.GLTFLoader(); return new Promise(function (resolve, reject) { loader.parse(buffer, '', resolve, reject); });
    }).then(function (gltf) {
      if (signal.aborted) return;
      var width = Math.max(320, container.clientWidth), height = Math.max(320, container.clientHeight); container.replaceChildren();
      var scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, width / height, .01, 1000), renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(width, height, false); renderer.outputEncoding = THREE.sRGBEncoding; container.appendChild(renderer.domElement);
      var hemi = new THREE.HemisphereLight(0xcbe5ff, 0x10141b, 1), key = new THREE.DirectionalLight(0xffffff, 1.45), fill = new THREE.DirectionalLight(0x7aabff, .7); key.position.set(4, 5, 4); fill.position.set(-4, 2, -3); scene.add(hemi, key, fill);
      var root = gltf.scene, box = new THREE.Box3().setFromObject(root), center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()), maxDim = Math.max(size.x, size.y, size.z) || 1; root.position.sub(center); root.scale.multiplyScalar(2.5 / maxDim); scene.add(root);
      var controls = new THREE.OrbitControls(camera, renderer.domElement); camera.position.set(0, .25, 4); controls.enableDamping = true; controls.enablePan = false; controls.minDistance = 1.2; controls.maxDistance = 8; controls.update();
      var resize = function () { if (!state.viewer) return; var w = Math.max(320, container.clientWidth), h = Math.max(320, container.clientHeight); camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); };
      var viewer = state.viewer = { active: true, renderer: renderer, controls: controls, container: container, resize: resize }; window.addEventListener('resize', resize); (function animate() { if (!viewer.active) return; controls.update(); renderer.render(scene, camera); requestAnimationFrame(animate); })();
    }).catch(function (error) { if (signal.aborted) return; container.innerHTML = '<div class="ai-model-loader">' + escapeHtml(error.message) + '</div>'; });
  }

  function assetCommentMarkup(comment, item, depth) {
    var avatar = String(comment.avatarUrl || '');
    var author = String(comment.authorName || 'Member');
    var image = /^(?:https?:|\/|data:image\/)/i.test(avatar) ? '<img src="' + escapeHtml(avatar) + '" alt="" />' : escapeHtml(initials(author));
    var isLiked = comment.viewerReaction === 'like';
    var viewer = state.communityViewer || currentCommunityUser();
    var ownsComment = String(viewer.id || viewer.userId || '') === String(comment.userId || '');
    var ownsPost = String(viewer.id || viewer.userId || '') === String(item.creator.id || '');
    var menu = (ownsComment || ownsPost) ? '<div class="ai-assets-comment-menu"><button class="ai-community-menu-trigger" type="button" data-asset-comment-menu="' + escapeHtml(comment.id) + '" aria-label="Comment settings">&#8942;</button><div class="ai-assets-comment-menu-panel" data-asset-comment-panel="' + escapeHtml(comment.id) + '" hidden>' + (ownsComment ? '<button type="button" data-asset-comment-action="edit" data-comment-id="' + escapeHtml(comment.id) + '">Edit comment</button>' : '') + '<button type="button" data-asset-comment-action="delete" data-comment-id="' + escapeHtml(comment.id) + '">Delete comment</button>' + (ownsPost ? '<button type="button" data-asset-comment-action="pin" data-comment-id="' + escapeHtml(comment.id) + '">' + (String(item.pinnedCommentId || '') === String(comment.id) ? 'Unpin comment' : 'Pin comment') + '</button>' : '') + '</div></div>' : '';
    var canReply = !depth;
    var rootCommentId = depth ? String(comment.parentId || '') : String(comment.id);
    var replyEntries = canReply ? (item.comments || []).filter(function (entry) { return String(entry.parentId || '') === String(comment.id); }) : [];
    var replies = replyEntries.map(function (entry) { return assetCommentMarkup(entry, item, 1); }).join('');
    var replyAction = '<button type="button" data-asset-comment-reply="' + escapeHtml(rootCommentId) + '" data-asset-comment-reply-to="' + escapeHtml(comment.id) + '" data-asset-comment-reply-name="' + escapeHtml(author) + '">Reply</button>';
    var replyTarget = depth && comment.replyToName ? '<span class="ai-assets-comment-reply-target">@' + escapeHtml(comment.replyToName) + '</span>' : '';
    return '<article class="ai-assets-comment' + ((depth || 0) ? ' is-reply' : '') + '" data-live-author="' + escapeHtml(comment.userId || '') + '"><span class="ai-asset-comment-avatar ai-assets-comment-avatar">' + image + '</span><div class="ai-asset-comment-main"><div class="ai-assets-comment-head"><strong>' + escapeHtml(author) + '</strong><time>' + timeAgo(comment.createdAt) + (comment.editedAt ? ' · Edited' : '') + '</time>' + menu + '</div><p>' + replyTarget + escapeHtml(comment.body || '') + '</p><div class="ai-assets-comment-tools"><button class="' + (isLiked ? 'is-active' : '') + '" type="button" data-asset-comment-action="react" data-comment-id="' + escapeHtml(comment.id) + '" data-vote="like"><span>&#10084;</span><span>' + Number(comment.likes || 0) + '</span></button><button class="' + (comment.viewerReaction === 'dislike' ? 'is-active' : '') + '" type="button" data-asset-comment-action="react" data-comment-id="' + escapeHtml(comment.id) + '" data-vote="dislike"><span>&#215;</span><span>' + Number(comment.dislikes || 0) + '</span></button>' + replyAction + '</div>' + (replies ? '<div class="ai-assets-comment-replies-toggle"><button type="button" data-asset-comment-toggle="' + escapeHtml(comment.id) + '" data-reply-count="' + replyEntries.length + '">Show more replies (' + replyEntries.length + ')</button></div><div class="ai-assets-comment-replies" data-asset-comment-replies="' + escapeHtml(comment.id) + '" hidden>' + replies + '</div>' : '') + '</div></article>';
  }

  function tipLeaderboardMarkup(item) {
    var leaders = Array.isArray(item.tipLeaderboard) ? item.tipLeaderboard : [];
    var rows = leaders.length ? leaders.map(function (leader, index) {
      var avatar = assetAvatar('ai-assets-tip-avatar', leader.name || 'Member', leader.avatarUrl || '');
      var profile = leader.userId ? '<a class="ai-assets-tip-profile" href="/members/' + encodeURIComponent(leader.userId) + '" data-asset-member-profile="true" data-asset-member-profile-id="' + escapeHtml(leader.userId) + '" data-asset-member-profile-name="' + escapeHtml(leader.name || 'Member') + '" data-asset-member-profile-avatar="' + escapeHtml(leader.avatarUrl || '') + '">' + avatar + '<span class="ai-assets-tip-name">' + escapeHtml(leader.name || 'Member') + '</span></a>' : '<span class="ai-assets-tip-profile">' + avatar + '<span class="ai-assets-tip-name">' + escapeHtml(leader.name || 'Member') + '</span></span>';
      return '<li><span class="ai-assets-tip-rank">#' + (index + 1) + '</span>' + profile + '<span class="ai-assets-tip-amount">' + Number(leader.amount || 0) + ' tokens</span></li>';
    }).join('') : '<li><span class="ai-assets-tip-rank">✦</span><span class="ai-assets-tip-name">Be the first to support this creator</span><span class="ai-assets-tip-amount">0 tokens</span></li>';
    return '<section class="ai-assets-tip-leaderboard"><h3>Top Supporters</h3><ol>' + rows + '</ol></section>';
  }

  function postPanel(item) {
    var roots = (item.comments || []).filter(function (comment) { return !comment.parentId; });
    var comments = roots.map(function (comment) { return assetCommentMarkup(comment, item, 0); }).join('') || '<p class="ai-comment">No comments yet. Start the conversation.</p>';
    var canManage = Boolean(state.communityCanCreateAll || state.communityViewer?.canManageAll);
    var adminActions = canManage ? '<div class="ai-asset-admin-menu ai-asset-post-admin-menu"><button type="button" class="ai-asset-admin-trigger" data-asset-post-menu-toggle aria-expanded="false" aria-label="Post settings">&#8942;</button><div class="ai-asset-admin-panel" hidden><button type="button" data-delete-asset="true">Delete from Community</button></div></div>' : '';
    var creatorId = String(item.creator && item.creator.id || '');
    var viewerId = String(item.viewerId || state.communityViewer?.id || '');
    var tipButton = creatorId && viewerId && creatorId === viewerId
      ? ''
      : '<button class="ai-post-button tip" data-tip="true">&#10022; Tip tokens</button>';
    var creatorProfile = creatorId ? ' href="/members/' + encodeURIComponent(creatorId) + '" data-asset-member-profile="true" data-asset-member-profile-id="' + escapeHtml(creatorId) + '" data-asset-member-profile-name="' + escapeHtml(item.creator.name) + '" data-asset-member-profile-avatar="' + escapeHtml(item.creator.avatarUrl || '') + '"' : '';
    var creatorAvatar = creatorId ? '<a class="ai-post-profile-link ai-post-profile-avatar"' + creatorProfile + ' aria-label="Open ' + escapeHtml(item.creator.name) + '\'s profile">' + assetAvatar('ai-post-avatar', item.creator.name, item.creator.avatarUrl) + '</a>' : assetAvatar('ai-post-avatar', item.creator.name, item.creator.avatarUrl);
    var creatorCopy = creatorId ? '<a class="ai-post-profile-link ai-post-profile-copy"' + creatorProfile + '><strong>' + escapeHtml(item.creator.name) + '</strong></a>' : '<div><strong>' + escapeHtml(item.creator.name) + '</strong></div>';
    var price = Math.max(0, Number(item.salePriceCents || 0)) / 100;
    var assetAction = item.forSale
      ? '<button class="ai-post-button download" type="button" data-asset-purchase="true">Purchase · $' + price.toFixed(2) + '</button>'
      : (item.allowDownloads ? '<a class="ai-post-button download" href="/api/ugc/community/' + encodeURIComponent(item.id) + '/download" download>Download GLB</a>' : '');
    return '<div class="ai-post-creator">' + creatorAvatar + creatorCopy + '<button class="ai-follow" data-follow="' + escapeHtml(item.creator.id) + '">' + (item.creator.isFollowing ? 'Following' : 'Follow') + '</button>' + adminActions + '</div>'
      + starRow(item) + '<div class="ai-post-actions"><button class="ai-post-button ' + (item.viewerVote === 'like' ? 'is-active' : '') + '" data-vote="like" aria-label="Like this model" aria-pressed="' + String(item.viewerVote === 'like') + '">&#9829; <b>' + Number(item.likes || 0) + '</b></button><button class="ai-post-button ' + (item.viewerVote === 'dislike' ? 'is-active' : '') + '" data-vote="dislike" aria-label="Dislike this model" aria-pressed="' + String(item.viewerVote === 'dislike') + '">&#128078; <b>' + Number(item.dislikes || 0) + '</b></button><button class="ai-post-button" data-share="true" aria-label="Share this model" title="Share">&#8599;</button>' + tipButton + assetAction + '</div>'
      + tipLeaderboardMarkup(item) + '<section class="ai-assets-comments ai-community-reader-comments"><h3>Comments <span class="ai-assets-comment-count">' + Number(item.commentCount || 0) + ' ' + (Number(item.commentCount || 0) === 1 ? 'comment' : 'comments') + '</span></h3><form class="ai-assets-comment-form ai-community-reader-form" id="aiAssetsCommentForm"><div class="ai-community-reader-form-entry"><button class="ai-community-reader-form-avatar" type="button">' + (/^(?:https?:|\/|data:image\/)/i.test(String((state.communityViewer || currentCommunityUser()).avatarUrl || '')) ? '<img src="' + escapeHtml((state.communityViewer || currentCommunityUser()).avatarUrl) + '" alt="" />' : escapeHtml(initials((state.communityViewer || currentCommunityUser()).name || (state.communityViewer || currentCommunityUser()).display_name || 'You'))) + '</button><input id="aiAssetsComment" type="text" maxlength="600" autocomplete="off" placeholder="Add a comment..." /></div><input id="aiAssetsCommentParent" type="hidden" /><input id="aiAssetsCommentReplyTo" type="hidden" /><input id="aiAssetsCommentReplyName" type="hidden" /><div class="ai-community-reader-form-bar"><button type="button" data-cancel-asset-comment="true">Cancel</button><button type="submit">Comment</button></div></form><div id="aiAssetsComments">' + comments + '</div></section>';
  }

  // The post-panel delegation below is the single settings-menu controller.
  // Keeping a second listener here caused one click to open and immediately close it.
  function bindAssetPostMenu() {}

  function bindAssetPostCreatorProfile() {
    var host = document.getElementById('aiAssetsPostPanel');
    if (!host) return;
    host.querySelectorAll('[data-asset-member-profile]').forEach(function (profileLink) {
      if (window.RBLXToolsProfile && typeof window.RBLXToolsProfile.preload === 'function') window.RBLXToolsProfile.preload({ userId: profileLink.dataset.assetMemberProfileId || '', displayName: profileLink.dataset.assetMemberProfileName || 'Member', avatarUrl: profileLink.dataset.assetMemberProfileAvatar || '', plan: 'free' });
      if (profileLink.dataset.assetMemberProfileBound === 'true') return;
      profileLink.dataset.assetMemberProfileBound = 'true';
      profileLink.addEventListener('mouseenter', function (event) {
        if (!window.RBLXToolsProfile || typeof window.RBLXToolsProfile.preview !== 'function') return;
        window.RBLXToolsProfile.preview({
          userId: profileLink.dataset.assetMemberProfileId || '',
          displayName: profileLink.dataset.assetMemberProfileName || 'Member',
          avatarUrl: profileLink.dataset.assetMemberProfileAvatar || '',
          plan: 'free'
        }, event);
      });
      profileLink.addEventListener('mouseleave', function () {
        if (window.RBLXToolsProfile) window.RBLXToolsProfile.hidePreview();
      });
    });
  }

  function open(id) {
    var modal = document.getElementById('aiAssetsModal');
    modal.hidden = false;
    modal.style.display = 'grid';
    document.body.style.overflow = 'hidden';
    if (assetPreviewRequest) assetPreviewRequest.abort();
    assetPreviewRequest = new AbortController();
    var signal = assetPreviewRequest.signal;
    var panel = document.getElementById('aiAssetsPostPanel');
    state.active = null;
    panel.innerHTML = '<div class="ai-model-loader" role="status">Loading asset details</div>';
    var selected = state.items.find(function (item) { return item.id === id; });
    var versions = selected?.versionGroup ? state.items.filter(function (item) { return item.versionGroup === selected.versionGroup; }).sort(function (a,b) { return Date.parse(a.createdAt) - Date.parse(b.createdAt); }) : null;
    window.RBLXBatchViewer?.(modal.querySelector('.ai-model-stage'), selected, state.items, function (next) {
      state.openedHashAsset = next.id;
      history.replaceState(null, '', location.pathname + location.search + '#asset-' + encodeURIComponent(next.id));
      open(next.id);
    }, versions);
    panel.scrollTop = 0;
    loadViewer(id, signal);
    var assetUrl = '/api/ugc/community/' + encodeURIComponent(id);
    request(assetUrl).then(function (payload) {
      if (signal.aborted) return;
      var item = state.active = payload.item;
      var pending = pendingAssetFeedback.get(String(id));
      if (pending) Object.assign(item, projectAssetFeedback(pending));
      panel.innerHTML = postPanel(item);
      bindAssetPostMenu();
      bindAssetPostCreatorProfile();
      request(assetUrl + '/view', 'POST').then(function () {
        item.views = Number(item.views || 0) + 1;
      }).catch(function () {});
    }).catch(function (error) {
      if (signal.aborted) return;
      panel.innerHTML = '<div class="ai-model-loader">' + escapeHtml(error.message || 'Could not load asset details.') + '</div>';
      notify(error.message);
    });
  }
  function close() { if (assetPreviewRequest) assetPreviewRequest.abort(); var modal = document.getElementById('aiAssetsModal'); modal.hidden = true; modal.style.display = ''; document.body.style.overflow = ''; destroyViewer(); state.active = null; state.openedHashAsset = ''; if (location.hash.indexOf('#asset-') === 0 && history.replaceState) history.replaceState(null, '', location.pathname + location.search); }
  function load() {
    if (assetCatalogRequest) return assetCatalogRequest;
    var initial = window.rblxInitialAssets;
    delete window.rblxInitialAssets;
    assetCatalogError = false;
    if (isAssetTab(state.currentTab)) render();
    assetCatalogRequest = Promise.resolve(initial).catch(function () { return null; }).then(function (payload) {
      return Array.isArray(payload?.items) ? payload : request('/api/ugc/community', 'GET', null, window.AbortSignal?.timeout?.(12000));
    }).then(function (payload) {
      if (!Array.isArray(payload?.items)) throw new Error('Invalid asset listing');
      state.communityViewer = payload.viewer || null;
      state.communityCanCreateAll = Boolean(state.communityViewer?.canManageAll || payload.canManageAll);
      state.items = payload.items;
      state.items.forEach(function (item) {
        if (state.communityCanCreateAll) item.viewerCanManage = true;
        var pending = pendingAssetFeedback.get(String(item.id));
        if (pending) Object.assign(item, projectAssetFeedback(pending));
      });
      assetCatalogLoaded = true;
      if (isAssetTab(state.currentTab)) render();
      openAssetFromHash();
    }).catch(function () {
      assetCatalogError = true;
      if (isAssetTab(state.currentTab)) render();
    }).finally(function () { assetCatalogRequest = null; });
    return assetCatalogRequest;
  }
  function openAssetFromHash() {
    var match = String(location.hash || '').match(/^#asset-(.+)$/);
    if (!match || state.openedHashAsset === match[1]) return;
    var item = state.items.find(function (entry) { return String(entry.id) === match[1]; });
    if (!item) return;
    if (state.currentTab !== assetTab(item)) selectCommunityTab(assetTab(item));
    state.openedHashAsset = match[1];
    open(match[1]);
  }
  function openAssetFromCard(id) {
    id = String(id || '');
    if (!id || !state.items.some(function (item) { return String(item.id) === id; })) return;
    state.openedHashAsset = id;
    var nextUrl = location.pathname + location.search + '#asset-' + encodeURIComponent(id);
    if (location.hash !== '#asset-' + encodeURIComponent(id) && history.pushState) history.pushState(null, '', nextUrl);
    open(id);
  }
  window.addEventListener('hashchange', openAssetFromHash);

  var renderAssets = render; var communityTabStorageKey = 'rblxtools_community_active_tab'; var savedCommunityTab = ''; try { savedCommunityTab = String(localStorage.getItem(communityTabStorageKey) || ''); } catch (_error) {} state.currentTab = /^#asset-/.test(String(location.hash || '')) ? 'assets' : (['assets', 'game-assets', 'announcement', 'changelog', 'known-issue', 'bug-report', 'feedback', 'q-and-a'].indexOf(savedCommunityTab) !== -1 ? savedCommunityTab : 'assets'); state.communityPosts = [];
  var communityLabels = { announcement: 'Announcements', changelog: 'Changelog', 'known-issue': 'Known Issues', 'bug-report': 'Bug Reports', feedback: 'Feedback', 'q-and-a': 'Q&A' };
  function postLikeCount(post) { return Number(post.likes || post.likeCount || (Array.isArray(post.likedBy) ? post.likedBy.length : 0) || 0); }
  function postCommentCount(post) { return Array.isArray(post.comments) ? post.comments.length : Number(post.commentCount || 0); }
  function isAssetTab(tab) { return tab === 'assets' || tab === 'game-assets'; }
  function assetTab(item) { return item.assetType === 'game' ? 'game-assets' : 'assets'; }
  function setCommunityHeading(tab) { var title = document.querySelector('.ai-assets-title'), copy = document.querySelector('.ai-assets-copy'); if (!title || !copy) return; if (isAssetTab(tab)) { title.textContent = tab === 'game-assets' ? 'AI Game Assets' : 'AI UGC'; copy.textContent = tab === 'game-assets' ? 'Explore AI-generated models for Roblox experiences.' : 'Explore AI-generated Roblox avatar items.'; return; } title.textContent = communityLabels[tab] || 'Community'; copy.textContent = 'RBLXTools community updates and member conversations.'; }
  setCommunityHeading(state.currentTab);
  function renderCommunityPosts() { var tab = state.currentTab; var posts = state.communityPosts.filter(function (post) { return String(post.category || '') === tab || (tab === 'known-issue' && post.knownIssue); }); if (tab === 'bug-report' && state.communityFilter && state.communityFilter !== 'all') posts = posts.filter(function (post) { return String(post.status || 'open') === state.communityFilter; }); if (tab === 'feedback' && state.communityFilter && state.communityFilter !== 'all') posts = posts.filter(function (post) { return Number(post.rating || 0) === Number(state.communityFilter); }); setCommunityHeading(tab); document.getElementById('aiAssetsGrid').className = 'ai-community-strip' + (tab === 'bug-report' ? ' is-bug-reports' : ''); document.getElementById('aiAssetsGrid').innerHTML = posts.length ? posts.map(function (post) { var menu = post.viewerCanManage ? '<details class="ai-community-card-menu"><summary>&#8942;</summary><div><button data-community-post-manage="pin" data-post-id="' + escapeHtml(post.id) + '">' + (post.pinned ? 'Unpin post' : 'Pin post') + '</button><button data-community-post-manage="edit" data-post-id="' + escapeHtml(post.id) + '">Edit post</button><button data-community-post-manage="delete" data-post-id="' + escapeHtml(post.id) + '">Delete post</button></div></details>' : ''; return '<article class="ai-community-card"><button class="ai-community-topic" type="button" data-open-community-post="' + escapeHtml(post.id) + '"><small>' + escapeHtml(communityLabels[post.category] || 'Community') + ' &middot; ' + timeAgo(post.createdAt || post.created_at) + '</small><h2>' + escapeHtml(post.title || 'Community post') + '</h2><p>' + escapeHtml(post.body || post.content || '') + '</p></button><div class="ai-community-topic-footer"><button class="ai-community-card-heart' + (post.liked ? ' is-active' : '') + '" type="button" data-community-card-like="' + escapeHtml(post.id) + '">' + (post.liked ? '&#9829;' : '&#9825;') + ' <b>' + postLikeCount(post) + '</b></button><span>' + postCommentCount(post) + ' comments</span>' + menu + '</div></article>'; }).join('') : '<div class="ai-community-empty">No posts in this section yet.</div>'; }
  function updateCommunityRating(value) { state.communityRating = Number(value || 5); document.querySelectorAll('[data-community-rating]').forEach(function (star) { star.classList.toggle('is-active', Number(star.dataset.communityRating) <= state.communityRating); }); }
  function canCreateInCurrentCommunityTab() { return Boolean(!isAssetTab(state.currentTab) && state.communityViewer && (state.communityCanCreateAll || ['bug-report', 'feedback', 'q-and-a'].indexOf(state.currentTab) !== -1)); }
  function updateCommunityCreateVisibility() { document.getElementById('aiCommunityCreate').hidden = !canCreateInCurrentCommunityTab(); }
  function setCommunityCreateOptions() { var category = document.getElementById('aiCommunityCreateCategory'); if (!category) return; var selected = state.currentTab; category.value = selected; document.getElementById('aiCommunityCategoryName').textContent = communityLabels[selected] || 'Community'; document.getElementById('aiCommunityRatingWrap').hidden = selected !== 'feedback'; updateCommunityRating(5); }
  function setCommunityToolbar() { var toolbar = document.querySelector('.ai-assets-toolbar'); if (isAssetTab(state.currentTab)) { toolbar.hidden = false; toolbar.innerHTML = '<select class="ai-assets-filter" id="aiAssetsSort"><option value="new">Newest</option><option value="popular">Most liked</option></select>'; return; } toolbar.hidden = state.currentTab !== 'bug-report' && state.currentTab !== 'feedback'; if (state.currentTab === 'bug-report') toolbar.innerHTML = '<select class="ai-assets-filter" id="aiCommunityFilter"><option value="all">All reports</option><option value="open">Not resolved</option><option value="resolved">Resolved</option></select>'; if (state.currentTab === 'feedback') toolbar.innerHTML = '<select class="ai-assets-filter" id="aiCommunityFilter"><option value="all">All ratings</option><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select>'; var filter = document.getElementById('aiCommunityFilter'); if (filter) filter.value = state.communityFilter || 'all'; }
  render = function () {
    if (isAssetTab(state.currentTab)) {
      setCommunityHeading(state.currentTab);
      document.getElementById('aiAssetsGrid').className = 'ai-assets-grid';
      renderAssets();
    } else renderCommunityPosts();
  };
  function loadCommunityPosts() { return request('/api/community-posts').then(function (payload) { var cache = reactionCache(); state.communityPosts = (Array.isArray(payload.posts) ? payload.posts : []).map(function (post) { if (Object.prototype.hasOwnProperty.call(cache, 'post:' + post.id)) post.liked = cache['post:' + post.id] === 'like'; (post.comments || []).forEach(function (comment) { var key = 'comment:' + post.id + ':' + comment.id; if (Object.prototype.hasOwnProperty.call(cache, key)) comment.viewerReaction = cache[key]; }); return post; }); render(); openCommunityHashTarget(); return true; }).catch(function (error) { if (!isAssetTab(state.currentTab)) document.getElementById('aiAssetsGrid').innerHTML = '<div class="ai-community-empty">' + escapeHtml(error.message) + '</div>'; return false; }); }
  function communityPlanBadge(plan) { plan = String(plan || '').toLowerCase(); if (plan === 'pro') return '<span class="rblx-shell-chat-plus-mark is-pro">&#128736;</span>'; if (plan === 'plus') return '<span class="rblx-shell-chat-plus-mark">+</span>'; return ''; }
  function communityAvatar(comment) { var url = String(comment.avatarUrl || ''); return '<button class="ai-community-comment-avatar" type="button" data-community-profile="' + escapeHtml(comment.userId || '') + '">' + (/^(?:https?:\/\/|\/(?!\/))/i.test(url) ? '<img src="' + escapeHtml(url) + '" alt="" />' : escapeHtml(initials(comment.authorName || 'Member'))) + '</button>'; }
  function communityCommentMarkup(comment, post, depth) { var isOwner = String(post.viewerId || '') === String(comment.userId || ''); var isPostOwner = String(post.authorId || '') === String(post.viewerId || ''); var canManage = isOwner || isPostOwner; var pinned = String(post.pinnedCommentId || '') === String(comment.id || ''); var reactions = '<button class="' + (comment.viewerReaction === 'like' ? 'is-active' : '') + '" data-community-comment-action="react" data-comment-id="' + escapeHtml(comment.id) + '" data-vote="like">&#9825; ' + Number(comment.likes || 0) + '</button><button class="' + (comment.viewerReaction === 'dislike' ? 'is-active' : '') + '" data-community-comment-action="react" data-comment-id="' + escapeHtml(comment.id) + '" data-vote="dislike">&#128078; ' + Number(comment.dislikes || 0) + '</button><button data-community-reply="' + escapeHtml(comment.id) + '">Reply</button>' + (comment.hearted ? '<span class="ai-community-comment-heart">&#9829; Creator</span>' : ''); var menu = canManage || isPostOwner ? '<details class="ai-community-comment-menu"><summary>&#8942;</summary><div class="ai-community-comment-menu-menu">' + (isOwner ? '<button data-community-comment-action="edit" data-comment-id="' + escapeHtml(comment.id) + '">Edit</button>' : '') + (canManage ? '<button data-community-comment-action="delete" data-comment-id="' + escapeHtml(comment.id) + '">Delete</button>' : '') + (isPostOwner ? '<button data-community-comment-action="heart" aria-pressed="' + String(Boolean(comment.hearted)) + '" data-comment-id="' + escapeHtml(comment.id) + '">' + (comment.hearted ? 'Unheart' : 'Heart') + '</button><button data-community-comment-action="pin" data-comment-id="' + escapeHtml(comment.id) + '">' + (pinned ? 'Unpin' : 'Pin') + '</button>' : '') + '</div></details>' : ''; var children = (post.comments || []).filter(function (entry) { return String(entry.parentId || '') === String(comment.id); }).map(function (entry) { return communityCommentMarkup(entry, post, (depth || 0) + 1); }).join(''); var nameClass = String(comment.plan || '').toLowerCase() === 'pro' ? ' rblx-shell-chat-name-text is-pro' : String(comment.plan || '').toLowerCase() === 'plus' ? ' rblx-shell-chat-name-text is-plus' : ''; return '<article class="ai-community-comment' + ((depth || 0) ? ' is-reply' : '') + '" data-live-author="' + escapeHtml(comment.userId || '') + '">' + communityAvatar(comment) + '<div class="ai-community-comment-main">' + (pinned ? '<div class="ai-community-pinned">Pinned by post owner</div>' : '') + '<div class="ai-community-comment-head"><strong class="ai-community-comment-user' + nameClass + '" data-community-profile="' + escapeHtml(comment.userId || '') + '">' + escapeHtml(comment.authorName || 'Member') + '</strong>' + communityPlanBadge(comment.plan) + '<span class="ai-community-comment-time">' + timeAgo(comment.createdAt) + (comment.editedAt ? ' · edited' : '') + '</span>' + menu + '</div><p class="ai-community-comment-text">' + escapeHtml(comment.body || '') + '</p><div class="ai-community-comment-tools">' + reactions + '</div>' + children + '</div></article>'; }
  function currentCommunityUser() { try { var user = JSON.parse(localStorage.getItem('rblxtools_auth_user') || '{}') || {}; var profile = JSON.parse(localStorage.getItem('rblxtools_profile_overview:' + (user.id || user.userId || '')) || localStorage.getItem('rblxtools_profile_overview') || '{}') || {}; user.display_name = profile.displayName || user.display_name || user.displayName; user.avatarUrl = profile.avatarUrl || user.avatarUrl || ''; return user; } catch (_error) { return {}; } }
  function startCommunityPostPolling(id) { clearInterval(state.communityPollTimer); state.communityPollTimer = setInterval(function () { if (!state.activeCommunityPost || String(state.activeCommunityPost.id) !== String(id)) return; loadCommunityPosts().then(function (loaded) { if (loaded && state.activeCommunityPost) openCommunityPost(id); }); }, 7000); }
  function openCommunityPost(id) { var post = state.communityPosts.find(function (entry) { return String(entry.id) === String(id); }); if (!post) return; state.activeCommunityPost = post; var roots = (post.comments || []).filter(function (comment) { return !comment.parentId; }).sort(function (left, right) { return String(right.id) === String(post.pinnedCommentId) ? 1 : String(left.id) === String(post.pinnedCommentId) ? -1 : new Date(left.createdAt) - new Date(right.createdAt); }); var comments = roots.map(function (comment) { return communityCommentMarkup(comment, post, 0); }).join('') || '<div class="ai-community-reader-comment">No comments yet.</div>'; var commentCount = postCommentCount(post); document.getElementById('aiCommunityReaderCard').innerHTML = '<button class="ai-community-reader-close" type="button" data-close-community-reader="true">&times;</button><small>' + escapeHtml(communityLabels[post.category] || 'Community') + ' &middot; ' + timeAgo(post.createdAt || post.created_at) + '</small><h2>' + escapeHtml(post.title || 'Community post') + '</h2><div class="ai-community-reader-body">' + escapeHtml(post.body || post.content || '') + '</div><div class="ai-community-reader-actions"><button class="ai-community-action like' + (post.liked ? ' is-active' : '') + '" type="button" data-community-like="' + escapeHtml(post.id) + '"><span class="community-heart">' + (post.liked ? '&#9829;' : '&#9825;') + '</span><b>' + postLikeCount(post) + '</b> Like</button><button class="ai-community-action share" type="button" data-community-share="true" aria-label="Share this post" title="Share"><span>&#8599;</span></button></div><div class="ai-community-reader-comments" id="aiCommunityComments"><h3>Comments <span class="ai-community-comment-count">' + commentCount + ' ' + (commentCount === 1 ? 'comment' : 'comments') + '</span></h3>' + comments + '<form class="ai-community-reader-form" id="aiCommunityCommentForm"><textarea id="aiCommunityComment" maxlength="600" placeholder="Write a comment..."></textarea><input id="aiCommunityCommentParent" type="hidden" /><button type="submit">Post comment</button></form></div>'; document.getElementById('aiCommunityReader').hidden = false; startCommunityPostPolling(id); }
  function closeCommunityReader() { clearInterval(state.communityPollTimer); document.getElementById('aiCommunityReader').hidden = true; state.activeCommunityPost = null; }
  function openCommunityHashTarget() { var match = String(location.hash || '').match(/^#post-(.+)$/); if (!match || state.openedHashPost === match[1]) return; var post = state.communityPosts.find(function (entry) { return String(entry.id) === match[1]; }); if (!post) return; state.openedHashPost = match[1]; state.currentTab = post.category; try { localStorage.setItem(communityTabStorageKey, state.currentTab); } catch (_error) {} document.querySelectorAll('[data-community-tab]').forEach(function (button) { button.classList.toggle('is-active', button.dataset.communityTab === state.currentTab); }); setCommunityToolbar(); setCommunityCreateOptions(); updateCommunityCreateVisibility(); gallery.classList.add('is-community-tab'); render(); openCommunityPost(post.id); }
  function showCommunityLoad(task) {
    if (window.RBLXToolsPageReady) window.RBLXToolsPageReady.until(task);
    else (window.RBLXToolsPendingPages ||= []).push(task);
  }
  function trackAnnouncement() {
    if (state.currentTab === 'announcement') window.RBLXToolsQuestActivity?.('announcement_view');
  }
  function selectCommunityTab(tab) {
    state.currentTab = tab;
    state.communityFilter = 'all';
    document.querySelectorAll('[data-community-tab]').forEach(function (button) {
      button.classList.toggle('is-active', button.dataset.communityTab === tab);
    });
    setCommunityToolbar();
    setCommunityCreateOptions();
    updateCommunityCreateVisibility();
    gallery.classList.toggle('is-community-tab', !isAssetTab(tab));
    render();
  }
  document.querySelector('.ai-assets-tabs').addEventListener('click', function (event) {
    var button = event.target.closest('[data-community-tab]');
    if (!button) return;
    if (state.currentTab === button.dataset.communityTab) {
      if (isAssetTab(state.currentTab) && !assetCatalogLoaded) showCommunityLoad(load());
      return;
    }
    selectCommunityTab(button.dataset.communityTab);
    try { localStorage.setItem(communityTabStorageKey, state.currentTab); } catch (_error) {}
    trackAnnouncement();
    if (!isAssetTab(state.currentTab)) showCommunityLoad(loadCommunityPosts());
    else if (!assetCatalogLoaded) showCommunityLoad(load());
  });
  document.getElementById('aiAssetsGrid').addEventListener('click', function (event) {
    if (event.target.closest('[data-retry-assets]')) showCommunityLoad(load());
  });
  document.getElementById('aiCommunityCreate').addEventListener('click', function (event) { if (!event.target.closest('[data-open-community-create]')) return; setCommunityCreateOptions(); var viewer = state.communityViewer || currentCommunityUser(); document.getElementById('aiCommunityComposerAvatar').textContent = initials(viewer.name || viewer.display_name || viewer.displayName || viewer.username || 'RBLXTools'); document.getElementById('aiCommunityComposer').hidden = false; document.getElementById('aiCommunityCreateTitle').focus(); });
  document.getElementById('aiCommunityComposer').addEventListener('click', function (event) { if (event.target === this || event.target.closest('[data-close-community-create]')) { this.hidden = true; document.getElementById('aiCommunityCreateForm').reset(); } });
  document.getElementById('aiCommunityStars').addEventListener('mouseover', function (event) { var star = event.target.closest('[data-community-rating]'); if (star) document.querySelectorAll('[data-community-rating]').forEach(function (entry) { entry.classList.toggle('is-active', Number(entry.dataset.communityRating) <= Number(star.dataset.communityRating)); }); }); document.getElementById('aiCommunityStars').addEventListener('mouseleave', function () { updateCommunityRating(state.communityRating || 5); }); document.getElementById('aiCommunityStars').addEventListener('click', function (event) { var star = event.target.closest('[data-community-rating]'); if (star) updateCommunityRating(star.dataset.communityRating); });
  document.getElementById('aiCommunityComposer').addEventListener('submit', function (event) { if (event.target.id !== 'aiCommunityCreateForm') return; event.preventDefault(); var title = String(document.getElementById('aiCommunityCreateTitle').value || '').trim(); var body = String(document.getElementById('aiCommunityCreateBody').value || '').trim(); if (!title || !body) return notify('Add a title and post text first.'); var submit = event.target.querySelector('button[type="submit"]'); var viewer = state.communityViewer || currentCommunityUser(); var category = document.getElementById('aiCommunityCreateCategory').value; submit.disabled = true; request('/api/community-posts', 'POST', { title: title, body: body, category: category, rating: category === 'feedback' ? state.communityRating || 5 : undefined, avatarUrl: viewer.avatarUrl || '' }).then(function () { event.target.reset(); document.getElementById('aiCommunityComposer').hidden = true; return loadCommunityPosts(); }).then(function () { notify('Community post published.', 'success'); }).catch(function (error) { notify(error.message || 'Could not publish this post.'); }).finally(function () { submit.disabled = false; }); });
  document.querySelector('.ai-assets-toolbar').addEventListener('change', function (event) { if (event.target.id === 'aiAssetsSort') render(); if (event.target.id === 'aiCommunityFilter') { state.communityFilter = event.target.value; renderCommunityPosts(); } });
  document.getElementById('aiAssetsGrid').addEventListener('click', function (event) { var cardOpen = event.target.closest('[data-asset-card-open]'); if (cardOpen || event.target.closest('[data-asset-member-profile]')) return; var cardNode = event.target.closest('[data-open-asset]'); if (cardNode) { location.hash = 'asset-' + encodeURIComponent(cardNode.getAttribute('data-open-asset')); return; } var likeNode = event.target.closest('[data-community-card-like]'); if (likeNode) return request('/api/community-posts/' + encodeURIComponent(likeNode.dataset.communityCardLike) + '/likes', 'POST').then(function () { return loadCommunityPosts(); }).catch(function (error) { notify(error.message); }); var manageNode = event.target.closest('[data-community-post-manage]'); if (manageNode) { var action = manageNode.dataset.communityPostManage; var post = state.communityPosts.find(function (entry) { return String(entry.id) === String(manageNode.dataset.postId); }); var payload = { action: action }; if (action === 'edit') { payload.title = prompt('Post title:', post.title); if (payload.title == null) return; payload.body = prompt('Post text:', post.body); if (payload.body == null) return; } return request('/api/community-posts/' + encodeURIComponent(manageNode.dataset.postId) + '/manage', 'POST', payload).then(function () { if (action === 'edit') notify('Community post updated.', 'success'); if (action === 'delete') notify('Community post deleted.', 'success'); return loadCommunityPosts(); }).catch(function (error) { notify(error.message); }); } var postNode = event.target.closest('[data-open-community-post]'); if (postNode) openCommunityPost(postNode.getAttribute('data-open-community-post')); }); document.getElementById('aiAssetsClose').addEventListener('click', close);
  document.getElementById('aiAssetsTipAmount').max = '5000';
  document.getElementById('aiAssetsGrid').addEventListener('mouseover', function (event) {
    var profileLink = event.target.closest('[data-asset-member-profile]');
    if (!profileLink || profileLink.contains(event.relatedTarget)) return;
    if (!window.RBLXToolsProfile || typeof window.RBLXToolsProfile.preview !== 'function') return;
    window.RBLXToolsProfile.preview({
      userId: profileLink.dataset.assetMemberProfileId || '',
      displayName: profileLink.dataset.assetMemberProfileName || 'Member',
      avatarUrl: profileLink.dataset.assetMemberProfileAvatar || '',
      plan: 'free'
    }, event);
  }, true);
  document.getElementById('aiAssetsGrid').addEventListener('mouseout', function (event) {
    var profileLink = event.target.closest('[data-asset-member-profile]');
    if (profileLink && !profileLink.contains(event.relatedTarget) && window.RBLXToolsProfile) window.RBLXToolsProfile.hidePreview();
  }, true);
  document.getElementById('aiAssetsGrid').addEventListener('click', function (event) {
    var trigger = event.target.closest('[data-asset-card-menu-toggle]');
    if (!trigger) return;
    event.preventDefault();
    event.stopPropagation();
    var menu = trigger.closest('.ai-asset-card-admin-menu');
    var panel = menu && menu.querySelector('.ai-asset-card-menu-panel');
    if (!menu || !panel) return;
    var willOpen = !menu.classList.contains('is-open');
    document.querySelectorAll('.ai-asset-card-admin-menu.is-open').forEach(function (entry) {
      entry.classList.remove('is-open');
      var otherPanel = entry.querySelector('.ai-asset-card-menu-panel');
      var otherTrigger = entry.querySelector('[data-asset-card-menu-toggle]');
      if (otherPanel) { otherPanel.hidden = true; otherPanel.style.display = 'none'; }
      if (otherTrigger) otherTrigger.setAttribute('aria-expanded', 'false');
    });
    menu.classList.toggle('is-open', willOpen);
    panel.hidden = !willOpen;
    panel.style.display = willOpen ? 'block' : 'none';
    trigger.setAttribute('aria-expanded', String(willOpen));
  }, true);
  document.getElementById('aiAssetsGrid').addEventListener('click', function (event) {
    var button = event.target.closest('[data-asset-card-like]');
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    var item = state.items.find(function (entry) { return String(entry.id) === String(button.dataset.assetCardLike); });
    if (item) updateAssetFeedback(item, { vote: 'like' }, button);
  }, true);
  document.getElementById('aiAssetsGrid').addEventListener('click', function (event) {
    var button = event.target.closest('[data-delete-asset]');
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    var item = state.items.find(function (entry) { return String(entry.id) === String(button.dataset.deleteAsset); });
    var canManage = Boolean(state.communityCanCreateAll || state.communityViewer?.canManageAll);
    if (!item || !canManage) return notify('Only admins can delete AI community assets.');
    if (!window.confirm('Delete this AI asset from the community page? This is admin-only.')) return;
    request('/api/ugc/community/' + encodeURIComponent(item.id), 'DELETE').then(function () { notify('AI asset deleted from Community.', 'success'); return load(); }).catch(function (error) { notify(error.message); });
  }, true);
  document.getElementById('aiAssetsPostPanel').addEventListener('mouseover', function (event) { var star = event.target.closest('[data-rating]'); if (!star) return; document.querySelectorAll('#aiAssetsPostPanel [data-rating]').forEach(function (entry) { entry.classList.toggle('is-preview', Number(entry.dataset.rating) <= Number(star.dataset.rating)); }); });
  document.getElementById('aiAssetsPostPanel').addEventListener('mouseout', function (event) { if (!event.target.closest('.ai-post-rating')) return; document.querySelectorAll('#aiAssetsPostPanel [data-rating]').forEach(function (entry) { entry.classList.remove('is-preview'); }); });
  document.getElementById('aiCommunityReader').addEventListener('click', function (event) { if (event.target === this || event.target.closest('[data-close-community-reader]')) return closeCommunityReader(); var target = event.target.closest('[data-community-like],[data-community-share]'); if (!target || !state.activeCommunityPost) return; if (target.dataset.communityLike) { var postId = target.dataset.communityLike; var post = state.communityPosts.find(function (entry) { return String(entry.id) === String(postId); }); if (!post || post.savingLike) return; var previousLiked = Boolean(post.liked); var previousLikes = postLikeCount(post); post.savingLike = true; post.liked = !previousLiked; post.likes = Math.max(0, previousLikes + (post.liked ? 1 : -1)); openCommunityPost(postId); request('/api/community-posts/' + encodeURIComponent(postId) + '/likes', 'POST').then(function (payload) { post.liked = Boolean(payload.liked); post.likes = Number(payload.likes || 0); post.savingLike = false; openCommunityPost(postId); }).catch(function (error) { post.liked = previousLiked; post.likes = previousLikes; post.savingLike = false; openCommunityPost(postId); notify(error.message); }); } if (target.dataset.communityShare) { var url = location.origin + location.pathname + '#post-' + state.activeCommunityPost.id; (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { notify('Post link copied.', 'success'); }).catch(function () { prompt('Copy this post link:', url); }); } });
  document.getElementById('aiCommunityReader').addEventListener('click', function (event) { var target = event.target.closest('[data-community-profile],[data-community-reply],[data-community-comment-action]'); if (!target || !state.activeCommunityPost) return; if (target.dataset.communityProfile) { var profileId = target.dataset.communityProfile; if (!profileId) return; return request('/api/community-members/' + encodeURIComponent(profileId)).then(function (payload) { var member = payload.member; document.getElementById('aiCommunityProfileCard').innerHTML = '<button type="button" data-close-community-profile="true">&times;</button><h3>' + escapeHtml(member.name) + '</h3>' + communityPlanBadge(member.plan) + '<p>Member since ' + escapeHtml(member.joinedAt ? new Date(member.joinedAt).toLocaleDateString() : 'recently') + '</p>'; document.getElementById('aiCommunityProfileCard').hidden = false; }).catch(function (error) { notify(error.message); }); } if (target.dataset.communityReply) { document.getElementById('aiCommunityCommentParent').value = target.dataset.communityReply; var input = document.getElementById('aiCommunityComment'); input.placeholder = 'Reply to this comment...'; input.focus(); return; } if (target.dataset.communityCommentAction) { var action = target.dataset.communityCommentAction; var body = action === 'edit' ? prompt('Edit your comment:', '') : ''; if (action === 'edit' && body == null) return; return request('/api/community-posts/' + encodeURIComponent(state.activeCommunityPost.id) + '/comments/' + encodeURIComponent(target.dataset.commentId), 'POST', { action: action, vote: target.dataset.vote, body: body }).then(function (payload) { state.communityPosts = state.communityPosts.map(function (post) { return String(post.id) === String(payload.post.id) ? payload.post : post; }); openCommunityPost(payload.post.id); }).catch(function (error) { notify(error.message); }); } });
  document.getElementById('aiCommunityProfileCard').addEventListener('click', function (event) { if (event.target === this || event.target.closest('[data-close-community-profile]')) this.hidden = true; });
  document.getElementById('aiCommunityReader').addEventListener('submit', function (event) { if (event.target.id !== 'aiCommunityCommentForm' || !state.activeCommunityPost) return; event.preventDefault(); var input = document.getElementById('aiCommunityComment'); var body = String(input.value || '').trim(); if (!body) return notify('Write a comment before posting.'); var postId = state.activeCommunityPost.id; var post = state.communityPosts.find(function (entry) { return String(entry.id) === String(postId); }); if (!post) return; var viewer = state.communityViewer || currentCommunityUser(); var parentId = document.getElementById('aiCommunityCommentParent').value; var pendingId = 'pending-' + Date.now(); var optimisticComment = { id: pendingId, userId: viewer.id || viewer.userId || '', authorName: viewer.name || viewer.display_name || viewer.displayName || viewer.username || viewer.email?.split('@')[0] || 'You', plan: viewer.plan || 'free', avatarUrl: viewer.avatarUrl || '', parentId: parentId, reactions: {}, body: body, createdAt: new Date().toISOString() }; post.comments = Array.isArray(post.comments) ? post.comments : []; post.comments.push(optimisticComment); input.value = ''; document.getElementById('aiCommunityCommentParent').value = ''; openCommunityPost(postId); request('/api/community-posts/' + encodeURIComponent(postId) + '/comments', 'POST', { body: body, parentId: parentId, avatarUrl: viewer.avatarUrl || '' }).then(function (payload) { var commentIndex = post.comments.findIndex(function (comment) { return comment.id === pendingId; }); if (commentIndex !== -1) post.comments[commentIndex] = payload.comment; openCommunityPost(postId); notify('Comment posted.', 'success'); }).catch(function (error) { post.comments = post.comments.filter(function (comment) { return comment.id !== pendingId; }); openCommunityPost(postId); notify(error.message); }); });
  function redrawActiveAsset() { if (state.active) { document.getElementById('aiAssetsPostPanel').innerHTML = postPanel(state.active); bindAssetPostMenu(); bindAssetPostCreatorProfile(); } }

  function applyAssetFeedback(assetId, values) {
    var item = state.items.find(function (entry) { return String(entry.id) === assetId; });
    if (item) Object.assign(item, values);
    if (state.active && String(state.active.id) === assetId) Object.assign(state.active, values);
    document.querySelectorAll('[data-asset-card-like]').forEach(function (button) {
      if (String(button.dataset.assetCardLike) !== assetId) return;
      var selected = values.viewerVote === 'like';
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-pressed', String(selected));
      if (button.querySelector('b')) button.querySelector('b').textContent = Number(values.likes || 0);
      var star = button.parentElement.querySelector('.ai-asset-card-stat');
      if (star) star.textContent = '★ ' + (Number(values.rating) ? Number(values.rating).toFixed(1) : '-');
    });
    if (state.active && String(state.active.id) === assetId) {
      var panel = document.getElementById('aiAssetsPostPanel');
      panel.querySelectorAll('.ai-post-actions [data-vote]').forEach(function (button) {
        var vote = button.dataset.vote;
        button.classList.toggle('is-active', values.viewerVote === vote);
        button.setAttribute('aria-pressed', String(values.viewerVote === vote));
        button.querySelector('b').textContent = vote === 'like' ? values.likes : values.dislikes;
      });
      var rating = panel.querySelector('.ai-post-rating');
      if (rating) rating.outerHTML = starRow(state.active);
    }
  }

  function projectAssetFeedback(entry) {
    var previous = entry.confirmed;
    var vote = entry.vote;
    var rating = entry.rating;
    var ratingCount = previous.ratingCount + Number(Boolean(rating) && !previous.viewerRating);
    return {
      viewerVote: vote,
      likes: Math.max(0, previous.likes - Number(previous.viewerVote === 'like') + Number(vote === 'like')),
      dislikes: Math.max(0, previous.dislikes - Number(previous.viewerVote === 'dislike') + Number(vote === 'dislike')),
      viewerRating: rating,
      rating: previous.viewerRating === rating ? previous.rating : Math.round((previous.rating * previous.ratingCount - previous.viewerRating + rating) / Math.max(1, ratingCount) * 10) / 10,
      ratingCount: ratingCount
    };
  }

  async function updateAssetFeedback(asset, action, button) {
    var assetId = String(asset.id);
    var entry = pendingAssetFeedback.get(assetId);
    var alreadySaving = Boolean(entry);
    if (!entry) {
      entry = { vote: String(asset.viewerVote || ''), rating: Number(asset.viewerRating || 0), confirmed: {
        viewerVote: String(asset.viewerVote || ''), likes: Number(asset.likes || 0), dislikes: Number(asset.dislikes || 0),
        viewerRating: Number(asset.viewerRating || 0), rating: Number(asset.rating || 0), ratingCount: Number(asset.ratingCount || 0)
      } };
      pendingAssetFeedback.set(assetId, entry);
    }
    if (action.vote) {
      entry.vote = entry.vote === action.vote ? '' : action.vote;
      if (entry.vote === 'like') heartBurst(button);
    } else {
      entry.rating = Number(action.rating);
    }
    applyAssetFeedback(assetId, projectAssetFeedback(entry));
    if (alreadySaving) return;

    try {
      while (entry.vote !== entry.confirmed.viewerVote || entry.rating !== entry.confirmed.viewerRating) {
        var body = {};
        if (entry.vote !== entry.confirmed.viewerVote) {
          body.vote = entry.vote || entry.confirmed.viewerVote;
          body.selected = Boolean(entry.vote);
        }
        if (entry.rating !== entry.confirmed.viewerRating) body.rating = entry.rating;
        var result = await request('/api/ugc/community/' + encodeURIComponent(assetId) + '/feedback', 'POST', body);
        entry.confirmed = {
          viewerVote: String(result.viewerVote ?? result.vote ?? ''),
          likes: Number(result.likes), dislikes: Number(result.dislikes),
          viewerRating: Number(result.viewerRating ?? result.rating ?? 0),
          rating: Number(result.averageRating), ratingCount: Number(result.ratingCount)
        };
        if ((body.vote && entry.confirmed.viewerVote !== (body.selected ? body.vote : '')) || (body.rating && entry.confirmed.viewerRating !== body.rating)) {
          throw new Error('The server did not confirm your reaction. Please try again.');
        }
        applyAssetFeedback(assetId, projectAssetFeedback(entry));
      }
    } catch (error) {
      applyAssetFeedback(assetId, entry.confirmed);
      if (error.status === 401 && window.RBLXToolsAuth?.open) window.RBLXToolsAuth.open({ message: 'Sign up or log in to react to Community creations.' });
      notify(error.message || 'Could not save your reaction.');
    } finally {
      pendingAssetFeedback.delete(assetId);
    }
  }
  function syncActiveAssetCard() { state.items = state.items.map(function (item) { return String(item.id) === String(state.active.id) ? Object.assign(item, { likes: state.active.likes, rating: state.active.rating, ratingCount: state.active.ratingCount, commentCount: state.active.commentCount, viewerVote: state.active.viewerVote, viewerRating: state.active.viewerRating }) : item; }); render(); }
  document.getElementById('aiAssetsPostPanel').addEventListener('click', function (event) {
    var trigger = event.target.closest('[data-asset-post-menu-toggle]');
    if (!trigger) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    var menu = trigger.closest('.ai-asset-post-admin-menu');
    var panel = menu && menu.querySelector('.ai-asset-admin-panel');
    if (!menu || !panel) return;
    var willOpen = !menu.classList.contains('is-open');
    document.querySelectorAll('.ai-asset-post-admin-menu.is-open').forEach(function (entry) {
      entry.classList.remove('is-open');
      var otherPanel = entry.querySelector('.ai-asset-admin-panel');
      var otherTrigger = entry.querySelector('[data-asset-post-menu-toggle]');
      if (otherPanel) { otherPanel.hidden = true; otherPanel.style.display = 'none'; }
      if (otherTrigger) otherTrigger.setAttribute('aria-expanded', 'false');
    });
    menu.classList.toggle('is-open', willOpen);
    panel.hidden = !willOpen;
    panel.style.display = willOpen ? 'block' : 'none';
    trigger.setAttribute('aria-expanded', String(willOpen));
  }, true);
  document.getElementById('aiAssetsPostPanel').addEventListener('click', function (event) {
    if (!state.active) return;
    var target = event.target.closest('[data-vote],[data-rating],[data-follow],[data-share],[data-tip],[data-asset-purchase],[data-delete-asset],[data-asset-post-menu-toggle],[data-asset-comment-action],[data-asset-comment-reply],[data-asset-comment-menu],[data-asset-comment-toggle],[data-cancel-asset-comment]');
    if (!target) return;
    if (target.dataset.assetPostMenuToggle !== undefined) {
      var menu = target.closest('.ai-asset-post-admin-menu');
      var panel = menu && menu.querySelector('.ai-asset-admin-panel');
      if (!panel) return;
      var willOpen = !menu.classList.contains('is-open');
      document.querySelectorAll('.ai-asset-post-admin-menu').forEach(function (entry) { entry.classList.remove('is-open'); });
      document.querySelectorAll('[data-asset-post-menu-toggle]').forEach(function (entry) { entry.setAttribute('aria-expanded', 'false'); });
      panel.hidden = !willOpen;
      panel.style.display = willOpen ? 'block' : 'none';
      menu.classList.toggle('is-open', willOpen);
      target.setAttribute('aria-expanded', String(willOpen));
      return;
    }
    if (target.dataset.deleteAsset) {
      if (!Boolean(state.communityCanCreateAll || state.communityViewer?.canManageAll)) return notify('Only admins can delete AI community assets.');
      if (!window.confirm('Delete this AI asset from the community page? This is admin-only.')) return;
      return request('/api/ugc/community/' + encodeURIComponent(state.active.id), 'DELETE').then(function () { notify('AI asset deleted from Community.', 'success'); close(); return load(); }).catch(function (error) { notify(error.message); });
    }
    if (target.dataset.assetCommentMenu) {
      document.querySelectorAll('[data-asset-comment-panel]').forEach(function (panel) { panel.hidden = panel.dataset.assetCommentPanel !== target.dataset.assetCommentMenu || !panel.hidden; });
      return;
    }
    if (target.dataset.assetCommentToggle) {
      var replies = document.querySelector('[data-asset-comment-replies="' + target.dataset.assetCommentToggle + '"]');
      if (!replies) return;
      replies.hidden = !replies.hidden;
      target.textContent = replies.hidden ? 'Show more replies (' + target.dataset.replyCount + ')' : 'Show less replies';
      return;
    }
    if (target.dataset.cancelAssetComment) {
      document.getElementById('aiAssetsComment').value = '';
      document.getElementById('aiAssetsCommentParent').value = '';
      document.getElementById('aiAssetsCommentReplyTo').value = '';
      document.getElementById('aiAssetsCommentReplyName').value = '';
      document.getElementById('aiAssetsComment').placeholder = 'Add a comment...';
      return;
    }
    if (target.dataset.assetCommentReply) {
      document.getElementById('aiAssetsCommentParent').value = target.dataset.assetCommentReply;
      document.getElementById('aiAssetsCommentReplyTo').value = target.dataset.assetCommentReplyTo || '';
      document.getElementById('aiAssetsCommentReplyName').value = target.dataset.assetCommentReplyName || '';
      document.getElementById('aiAssetsComment').placeholder = 'Reply to this comment...';
      document.getElementById('aiAssetsComment').focus();
      return;
    }
    if (target.dataset.assetCommentAction === 'react') {
      var comment = (state.active.comments || []).find(function (entry) { return String(entry.id) === String(target.dataset.commentId); });
      if (!comment) return;
      var previousReaction = String(comment.viewerReaction || ''); var previousLikes = Number(comment.likes || 0); var previousDislikes = Number(comment.dislikes || 0);
      comment.viewerReaction = previousReaction === target.dataset.vote ? '' : target.dataset.vote;
      comment.likes = Math.max(0, previousLikes + (comment.viewerReaction === 'like' ? 1 : (previousReaction === 'like' ? -1 : 0)));
      comment.dislikes = Math.max(0, previousDislikes + (comment.viewerReaction === 'dislike' ? 1 : (previousReaction === 'dislike' ? -1 : 0)));
      if (comment.viewerReaction === 'like') heartBurst(target);
      redrawActiveAsset();
      request('/api/ugc/community/' + encodeURIComponent(state.active.id) + '/comments/' + encodeURIComponent(comment.id), 'POST', { action: 'react', vote: target.dataset.vote }).catch(function (error) { comment.viewerReaction = previousReaction; comment.likes = previousLikes; comment.dislikes = previousDislikes; redrawActiveAsset(); notify(error.message); });
      return;
    }
    if (target.dataset.assetCommentAction) {
      var commentId = target.dataset.commentId;
      var action = target.dataset.assetCommentAction;
      var body = action === 'edit' ? prompt('Edit your comment:', ((state.active.comments || []).find(function (comment) { return String(comment.id) === String(commentId); }) || {}).body || '') : '';
      if (action === 'edit' && body == null) return;
      if (action === 'delete' && !window.confirm('Delete this comment?')) return;
      request('/api/ugc/community/' + encodeURIComponent(state.active.id) + '/comments/' + encodeURIComponent(commentId), 'POST', { action: action, body: body }).then(function () { return request('/api/ugc/community/' + encodeURIComponent(state.active.id)); }).then(function (payload) { state.active = payload.item; redrawActiveAsset(); syncActiveAssetCard(); }).catch(function (error) { notify(error.message); });
      return;
    }
    if (target.dataset.vote || target.dataset.rating) {
      updateAssetFeedback(state.active, target.dataset.rating ? { rating: Number(target.dataset.rating) } : { vote: target.dataset.vote }, target);
      return;
    }
    if (target.dataset.follow) {
      var wasFollowing = Boolean(state.active.creator.isFollowing); var previousFollowers = Number(state.active.creator.followers || 0);
      state.active.creator.isFollowing = !wasFollowing; state.active.creator.followers = Math.max(0, previousFollowers + (state.active.creator.isFollowing ? 1 : -1)); redrawActiveAsset();
      request('/api/ugc/community/creators/' + encodeURIComponent(target.dataset.follow) + '/follow', 'POST').catch(function (error) { state.active.creator.isFollowing = wasFollowing; state.active.creator.followers = previousFollowers; redrawActiveAsset(); notify(error.message); });
      return;
    }
    if (target.dataset.share) { var url = location.origin + location.pathname + '#asset-' + state.active.id; (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { notify('Post link copied.', 'success'); }).catch(function () { prompt('Copy this post link:', url); }); return; }
    if (target.dataset.assetPurchase) { notify('Secure checkout is being connected. Downloads stay locked until payment is confirmed.', 'success'); return; }
    if (target.dataset.tip) { document.body.classList.add('ai-assets-tip-open'); document.getElementById('aiAssetsTipModal').hidden = false; document.getElementById('aiAssetsTipAmount').focus(); document.getElementById('aiAssetsTipAmount').select(); }
  });
  document.addEventListener('click', function (event) {
    if (!event.target.closest('.ai-assets-comment-menu')) document.querySelectorAll('[data-asset-comment-panel]').forEach(function (panel) { panel.hidden = true; });
    if (!event.target.closest('.ai-asset-post-admin-menu')) {
      document.querySelectorAll('.ai-asset-post-admin-menu').forEach(function (menu) { menu.classList.remove('is-open'); });
      document.querySelectorAll('[data-asset-post-menu-toggle]').forEach(function (button) { button.setAttribute('aria-expanded', 'false'); });
    }
  });
  document.getElementById('aiAssetsPostPanel').addEventListener('submit', function (event) {
    if (event.target.id !== 'aiAssetsCommentForm' || !state.active) return;
    event.preventDefault(); var input = document.getElementById('aiAssetsComment'); var body = String(input.value || '').trim(); if (!body) return notify('Write a comment before posting.');
    var viewer = state.communityViewer || currentCommunityUser(); var parentId = document.getElementById('aiAssetsCommentParent').value; var replyToId = document.getElementById('aiAssetsCommentReplyTo').value; var replyToName = document.getElementById('aiAssetsCommentReplyName').value; var pendingId = 'pending-' + Date.now(); var pendingComment = { id: pendingId, userId: viewer.id || viewer.userId || '', authorName: viewer.name || viewer.display_name || viewer.displayName || viewer.username || 'You', avatarUrl: viewer.avatarUrl || '', parentId: parentId, replyToId: replyToId, replyToName: replyToName, body: body, createdAt: new Date().toISOString(), likes: 0, viewerReaction: '' };
    state.active.comments = Array.isArray(state.active.comments) ? state.active.comments : []; state.active.comments.push(pendingComment); state.active.commentCount = Number(state.active.commentCount || 0) + 1; redrawActiveAsset(); syncActiveAssetCard();
    request('/api/ugc/community/' + encodeURIComponent(state.active.id) + '/comments', 'POST', { body: body, parentId: parentId, replyToId: replyToId, replyToName: replyToName, avatarUrl: viewer.avatarUrl || '' }).then(function (payload) { var index = state.active.comments.findIndex(function (comment) { return comment.id === pendingId; }); if (index !== -1) state.active.comments[index] = payload.comment; redrawActiveAsset(); load(); notify('Comment posted.', 'success'); }).catch(function (error) { state.active.comments = state.active.comments.filter(function (comment) { return comment.id !== pendingId; }); state.active.commentCount = Math.max(0, Number(state.active.commentCount || 0) - 1); redrawActiveAsset(); syncActiveAssetCard(); notify(error.message); });
  });
  document.getElementById('aiAssetsTipModal').addEventListener('click', function (event) { if (event.target === this || event.target.closest('[data-close-ai-tip]')) { this.hidden = true; document.body.classList.remove('ai-assets-tip-open'); } });
  document.getElementById('aiAssetsTipForm').addEventListener('submit', function (event) { event.preventDefault(); if (!state.active) return; var amount = Number(document.getElementById('aiAssetsTipAmount').value); if (!Number.isInteger(amount) || amount < 1 || amount > 5000) return notify('Choose a whole number from 1 to 5,000.'); var modal = document.getElementById('aiAssetsTipModal'); var submit = event.target.querySelector('button[type="submit"]'); var taskId = state.active.id; submit.disabled = true; submit.textContent = 'Sending...'; request('/api/ugc/community/' + encodeURIComponent(taskId) + '/tip', 'POST', { amount: amount }).then(function (payload) { return request('/api/ugc/community/' + encodeURIComponent(taskId)).then(function (assetPayload) { state.active = assetPayload.item; redrawActiveAsset(); bindAssetPostCreatorProfile(); syncActiveAssetCard(); modal.hidden = true; document.body.classList.remove('ai-assets-tip-open'); notify('Sent ' + payload.amount + ' AI tokens. The creator has been notified.', 'success'); return load(); }); }).catch(function (error) { notify(error.message || 'The tip could not be sent.'); }).finally(function () { submit.disabled = false; submit.textContent = 'Send tip'; }); });
  document.addEventListener('keydown', function (event) { if (event.key === 'Escape') close(); }); window.setTimeout(function () { document.querySelectorAll('[data-community-tab]').forEach(function (button) { button.classList.toggle('is-active', button.dataset.communityTab === state.currentTab); }); setCommunityToolbar(); setCommunityCreateOptions(); updateCommunityCreateVisibility(); gallery.classList.toggle('is-community-tab', !isAssetTab(state.currentTab)); trackAnnouncement(); if (isAssetTab(state.currentTab)) showCommunityLoad(load()); if (/^#post-/.test(location.hash) || !isAssetTab(state.currentTab)) showCommunityLoad(loadCommunityPosts()); }, 0);
}());
