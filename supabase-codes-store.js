const VALID_STATUS = new Set(["working", "expired", "unknown"]);
const VALID_VERIFICATION = new Set(["verified", "community_confirmed", "likely_working", "unconfirmed", "unknown"]);

function clean(value, max = 500) {
  return String(value || "").replace(/[<>]/g, "").trim().slice(0, max);
}

function slugify(value) {
  return clean(value, 140).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function normalizedCode(value) {
  return clean(value, 160).toUpperCase();
}

function iso(value) {
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function toGame(row) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    robloxUniverseId: row.roblox_universe_id || null,
    robloxPlaceId: row.roblox_place_id || null,
    robloxUrl: row.roblox_url || null,
    iconUrl: row.icon_url || null,
    description: row.description || "",
    redemptionInstructions: row.redemption_instructions || "",
    instructionImageUrls: Array.isArray(row.instruction_image_urls) ? row.instruction_image_urls : [],
    authorUserId: row.author_user_id || null,
    authorName: row.author_name || "RBLXTools Staff",
    pinnedGameCodeCommentId: row.pinned_game_code_comment_id || null,
    codesEnabled: row.codes_enabled !== false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toCode(row) {
  return {
    id: row.id,
    gameId: row.game_id,
    code: row.code,
    normalizedCode: row.normalized_code,
    reward: row.reward || "",
    status: row.status,
    verificationStatus: row.verification_status,
    source: row.source || "",
    sourceUrl: row.source_url || "",
    addedAt: row.added_at,
    verifiedAt: row.verified_at,
    expiredAt: row.expired_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function publicGame(game, codeRows, viewRows = []) {
  const gameCodes = codeRows.filter((code) => code.gameId === game.id && code.status === "working");
  const totalVotes = gameCodes.reduce((total, code) => total + Number(code.totalVotes || 0), 0);
  const successfulVotes = gameCodes.reduce((total, code) => total + Number(code.successVotes || 0), 0);
  return {
    id: game.id,
    name: game.name,
    slug: game.slug,
    robloxUniverseId: game.robloxUniverseId,
    robloxPlaceId: game.robloxPlaceId,
    robloxUrl: game.robloxUrl,
    icon: game.iconUrl,
    description: game.description,
    redemptionInstructions: game.redemptionInstructions,
    instructionImageUrls: game.instructionImageUrls,
    authorUserId: game.authorUserId,
    authorName: game.authorName,
    viewCount: viewRows.filter((view) => view.gameId === game.id).length,
    workingCodeCount: gameCodes.length,
    codeSuccessRate: totalVotes ? Math.round((successfulVotes / totalVotes) * 100) : null,
    codeVoteCount: totalVotes,
    lastUpdated: game.updatedAt,
  };
}

function buildInFilter(column, values) {
  return `${column}=${encodeURIComponent(`in.(${values.join(",")})`)}`;
}

function createSupabaseCodesStore({ request, isConfigured, fallback }) {
  const providerInfo = () => ({
    id: fallback.provider.id,
    enabled: fallback.provider.enabled,
    reason: fallback.provider.reason || null,
  });

  async function useDatabase(databaseAction, fallbackAction) {
    if (!isConfigured()) return fallbackAction();
    try {
      return await databaseAction();
    } catch (error) {
      // A database outage must not make existing public guides disappear.
      console.error("Codes Supabase request failed; using local fallback:", error.message);
      return fallbackAction();
    }
  }

  async function readAllRows(path) {
    const rows = [];
    const pageSize = 1000;
    for (let offset = 0; offset < 100000; offset += pageSize) {
      const separator = path.includes("?") ? "&" : "?";
      const page = await request(`${path}${separator}offset=${offset}&limit=${pageSize}`);
      const items = Array.isArray(page) ? page : [];
      rows.push(...items);
      if (items.length < pageSize) break;
    }
    return rows;
  }

  async function loadDirectoryMetrics(games, viewFilter = "") {
    const chunks = [];
    for (let index = 0; index < games.length; index += 20) chunks.push(games.slice(index, index + 20).map((game) => game.id));
    const batches = await Promise.all(chunks.map(async (ids) => {
      const filter = buildInFilter("game_id", ids);
      const [codeRows, viewRows] = await Promise.all([
        readAllRows(`/rest/v1/game_codes?${filter}&status=eq.working&select=id,game_id,status&order=game_id.asc`),
        readAllRows(`/rest/v1/game_code_page_views?${filter}&select=game_id${viewFilter}&order=game_id.asc,created_at.asc`),
      ]);
      return { codeRows, viewRows };
    }));
    const metrics = batches.reduce((metrics, batch) => {
      metrics.codes.push(...(Array.isArray(batch.codeRows) ? batch.codeRows : []).map((row) => ({ id: row.id, gameId: row.game_id, status: row.status })));
      metrics.views.push(...(Array.isArray(batch.viewRows) ? batch.viewRows : []).map((row) => ({ gameId: row.game_id })));
      return metrics;
    }, { codes: [], views: [] });
    const voteChunks = [];
    for (let index = 0; index < metrics.codes.length; index += 100) voteChunks.push(metrics.codes.slice(index, index + 100).map((code) => code.id));
    const voteBatches = await Promise.all(voteChunks.map((ids) => readAllRows(`/rest/v1/game_code_votes?${buildInFilter("game_code_id", ids)}&select=game_code_id,worked&order=game_code_id.asc`)));
    const voteTotals = new Map();
    voteBatches.flat().forEach((vote) => {
      const summary = voteTotals.get(String(vote.game_code_id)) || { successVotes: 0, totalVotes: 0 };
      summary.totalVotes += 1;
      if (vote.worked) summary.successVotes += 1;
      voteTotals.set(String(vote.game_code_id), summary);
    });
    metrics.codes.forEach((code) => Object.assign(code, voteTotals.get(String(code.id)) || { successVotes: 0, totalVotes: 0 }));
    return metrics;
  }

  async function listFromDatabase({ search = "", limit = 20, page = 1 } = {}) {
    const query = clean(search, 100).toLowerCase();
    const size = Math.max(1, Math.min(Number(limit) || 20, 100));
    const current = Math.max(1, Number(page) || 1);
    const filters = ["codes_enabled=is.true"];
    if (query) filters.push(`or=${encodeURIComponent(`(name.ilike.*${query}*,slug.ilike.*${query}*)`)}`);
    // Keep directory order based on publication time.  `updated_at` still drives
    // the visible "Updated" date, but ordinary edits must not jump a post to top.
    const rows = await request(`/rest/v1/games?${filters.join("&")}&select=*&order=created_at.desc`);
    const games = (Array.isArray(rows) ? rows : []).map(toGame);
    const pageGames = games.slice((current - 1) * size, current * size);
    // Fetch the metrics for the full published set before slicing.  This keeps
    // directory cards, search results, and ranked cards on the exact same
    // counts as their guide pages instead of relying on stale per-card data.
    const metrics = await loadDirectoryMetrics(games);
    return { games: pageGames.map((game) => publicGame(game, metrics.codes, metrics.views)), page: current, limit: size, total: games.length, provider: providerInfo() };
  }

  function currentWeekStart() {
    const now = new Date();
    now.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
    now.setUTCHours(0, 0, 0, 0);
    return now.toISOString().slice(0, 10);
  }

  async function listRankedFromDatabase({ period = "popular", limit = 8 } = {}) {
    const size = Math.max(1, Math.min(Number(limit) || 8, 24));
    const games = (await request("/rest/v1/games?codes_enabled=is.true&select=*&order=created_at.desc")).map(toGame);
    const metrics = await loadDirectoryMetrics(games, period === "weekly" ? `&week_start=eq.${currentWeekStart()}` : "");
    const views = metrics.views;
    const counts = new Map();
    views.forEach((view) => counts.set(String(view.gameId), (counts.get(String(view.gameId)) || 0) + 1));
    const codes = metrics.codes;
    return {
      games: games.filter((game) => (counts.get(String(game.id)) || 0) > 0)
        .sort((left, right) => (counts.get(String(right.id)) || 0) - (counts.get(String(left.id)) || 0) || String(right.createdAt).localeCompare(String(left.createdAt)))
        .slice(0, size).map((game) => publicGame(game, codes, views)),
      period,
      weekStart: period === "weekly" ? currentWeekStart() : null,
      provider: providerInfo(),
    };
  }

  async function getPublishedGame(slug) {
    const rows = await request(`/rest/v1/games?slug=eq.${encodeURIComponent(slugify(slug))}&codes_enabled=is.true&select=*&limit=1`);
    return Array.isArray(rows) && rows[0] ? toGame(rows[0]) : null;
  }

  async function getFromDatabase(slug, viewerUserId = "") {
    const game = await getPublishedGame(slug);
    if (!game) return null;
    // New batches belong at the top. `added_at` is assigned in reverse
    // millisecond order by the posting form, preserving first-entered-first
    // within the same batch without pushing new codes to the bottom.
    const gameFilter = "game_id=eq." + encodeURIComponent(game.id);
    const [codeData, ratingRows, viewRows, commentData] = await Promise.all([
      (async () => {
        const rowsForCodes = await request(`/rest/v1/game_codes?game_id=eq.${encodeURIComponent(game.id)}&select=*&order=added_at.desc,created_at.desc`);
        const codes = (Array.isArray(rowsForCodes) ? rowsForCodes : []).map(toCode);
        const codeIds = codes.map((code) => code.id);
        const [voteRows, expiryReportRows] = await Promise.all([
          codeIds.length
            ? request(`/rest/v1/game_code_votes?${buildInFilter("game_code_id", codeIds)}&select=game_code_id,worked,voter_user_id`)
            : [],
          codeIds.length && viewerUserId
            ? request(`/rest/v1/game_code_expiry_reports?${buildInFilter("game_code_id", codeIds)}&reporter_user_id=eq.${encodeURIComponent(viewerUserId)}&select=game_code_id`)
            : [],
        ]);
        return { codes, voteRows, expiryReportRows };
      })(),
      request("/rest/v1/game_ratings?" + gameFilter + "&select=score,voter_user_id"),
      readAllRows("/rest/v1/game_code_page_views?" + gameFilter + "&select=id"),
      (async () => {
        const commentRows = await request("/rest/v1/game_code_comments?" + gameFilter + "&select=id,author_user_id,author_name,author_avatar_url,body,parent_comment_id,created_at,updated_at&order=created_at.asc&limit=400");
        const commentIds = (Array.isArray(commentRows) ? commentRows : []).map((comment) => comment.id);
        const commentReactionRows = commentIds.length
          ? await request("/rest/v1/game_code_comment_reactions?" + buildInFilter("comment_id", commentIds) + "&select=comment_id,voter_user_id,reaction")
          : [];
        return { commentRows, commentReactionRows };
      })(),
    ]);
    const { codes, voteRows, expiryReportRows } = codeData;
    const { commentRows, commentReactionRows } = commentData;
    const voteSummary = new Map();
    (Array.isArray(voteRows) ? voteRows : []).forEach((vote) => {
      const summary = voteSummary.get(vote.game_code_id) || { successVotes: 0, failureVotes: 0 };
      if (vote.worked) summary.successVotes += 1;
      else summary.failureVotes += 1;
      voteSummary.set(vote.game_code_id, summary);
    });
    codes.forEach((code) => {
      const summary = voteSummary.get(code.id) || { successVotes: 0, failureVotes: 0 };
      code.successVotes = summary.successVotes;
      code.failureVotes = summary.failureVotes;
      code.totalVotes = summary.successVotes + summary.failureVotes;
      code.successRate = code.totalVotes ? Math.round((summary.successVotes / code.totalVotes) * 100) : null;
      const viewerVote = viewerUserId ? (Array.isArray(voteRows) ? voteRows : []).find((vote) => String(vote.game_code_id) === String(code.id) && String(vote.voter_user_id) === String(viewerUserId)) : null;
      code.viewerWorked = viewerVote ? Boolean(viewerVote.worked) : null;
      code.viewerReportedExpired = viewerUserId && (Array.isArray(expiryReportRows) ? expiryReportRows : []).some((report) => String(report.game_code_id) === String(code.id));
    });
    const ratingCount = Array.isArray(ratingRows) ? ratingRows.length : 0;
    const ratingTotal = (Array.isArray(ratingRows) ? ratingRows : []).reduce((total, rating) => total + Number(rating.score || 0), 0);
    const guideGame = publicGame(game, codes);
    guideGame.viewCount = Array.isArray(viewRows) ? viewRows.length : 0;
    return {
      game: guideGame,
      workingCodes: codes.filter((code) => code.status === "working"),
      expiredCodes: codes.filter((code) => code.status === "expired"),
      lastUpdated: game.updatedAt,
      comments: (Array.isArray(commentRows) ? commentRows : []).map((comment) => {
        const reactions = (Array.isArray(commentReactionRows) ? commentReactionRows : []).filter((reaction) => String(reaction.comment_id) === String(comment.id));
        const viewerReaction = viewerUserId ? reactions.find((reaction) => String(reaction.voter_user_id) === String(viewerUserId))?.reaction || null : null;
        return {
          id: comment.id, userId: comment.author_user_id, authorName: comment.author_name || "Member", avatarUrl: comment.author_avatar_url || "", body: comment.body,
          parentId: comment.parent_comment_id || null, createdAt: comment.created_at, updatedAt: comment.updated_at || comment.created_at,
          hearts: reactions.filter((reaction) => reaction.reaction === "heart").length,
          xes: reactions.filter((reaction) => reaction.reaction === "x").length,
          viewerReaction, pinned: String(game.pinnedGameCodeCommentId || "") === String(comment.id),
        };
      }),
      communityRating: { average: ratingCount ? Math.round((ratingTotal / ratingCount) * 10) / 10 : null, count: ratingCount, viewerScore: viewerUserId ? Number((ratingRows || []).find((rating) => String(rating.voter_user_id) === String(viewerUserId))?.score || 0) : 0 },
      attribution: fallback.provider.attribution || null,
    };
  }

  async function upsertGame(input) {
    const requestedSlug = slugify(input.slug || input.name);
    const name = clean(input.name, 140);
    if (!requestedSlug || !name) throw new Error("A game name or slug is required.");
    const universeId = clean(input.robloxUniverseId, 60) || null;
    let slug = requestedSlug;
    if (universeId) {
      const matches = await request(`/rest/v1/games?roblox_universe_id=eq.${encodeURIComponent(universeId)}&select=slug&limit=1`);
      if (Array.isArray(matches) && matches[0]?.slug) slug = matches[0].slug;
    }
    const gamePayload = {
      name,
      slug,
      roblox_universe_id: universeId,
      roblox_place_id: clean(input.robloxPlaceId, 60) || null,
      roblox_url: clean(input.robloxUrl, 500) || null,
      icon_url: clean(input.iconUrl, 500) || null,
      description: clean(input.description, 600),
      redemption_instructions: clean(input.redemptionInstructions, 4000),
      instruction_image_urls: Array.isArray(input.instructionImageUrls) ? input.instructionImageUrls.map((url) => clean(url, 500)).filter(Boolean).slice(0, 6) : [],
      codes_enabled: input.codesEnabled !== false,
      updated_at: new Date().toISOString(),
    };
    if (clean(input.authorName, 80)) {
      gamePayload.author_user_id = clean(input.authorUserId, 80) || null;
      gamePayload.author_name = clean(input.authorName, 80);
    }
    const rows = await request("/rest/v1/games?on_conflict=slug", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(gamePayload),
    });
    return toGame(Array.isArray(rows) ? rows[0] : {});
  }

  async function upsertCode(gameId, input) {
    const code = clean(input.code, 160);
    const codeKey = normalizedCode(code);
    if (!codeKey) throw new Error("Code is required.");
    const status = VALID_STATUS.has(input.status) ? input.status : "unknown";
    const rows = await request("/rest/v1/game_codes?on_conflict=game_id,normalized_code", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({
        game_id: gameId,
        code,
        normalized_code: codeKey,
        reward: clean(input.reward, 300),
        status,
        verification_status: VALID_VERIFICATION.has(input.verificationStatus) ? input.verificationStatus : "unknown",
        source: clean(input.source, 100),
        source_url: clean(input.sourceUrl, 500),
        added_at: iso(input.addedAt),
        verified_at: input.verifiedAt ? iso(input.verifiedAt) : null,
        expired_at: status === "expired" ? iso(input.expiredAt) : null,
        updated_at: new Date().toISOString(),
      }),
    });
    await request(`/rest/v1/games?id=eq.${encodeURIComponent(gameId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ updated_at: new Date().toISOString() }),
    });
    return toCode(Array.isArray(rows) ? rows[0] : {});
  }

  async function deleteGame(slug) {
    const rows = await request(`/rest/v1/games?slug=eq.${encodeURIComponent(slugify(slug))}&select=*&limit=1`);
    if (!Array.isArray(rows) || !rows[0]) return null;
    const game = toGame(rows[0]);
    await request(`/rest/v1/games?id=eq.${encodeURIComponent(game.id)}`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    });
    return game;
  }

  async function updateCodeStatus(gameId, codeId, status) {
    if (!VALID_STATUS.has(status)) throw new Error("Invalid code status.");
    const codeRows = await request(`/rest/v1/game_codes?id=eq.${encodeURIComponent(codeId)}&game_id=eq.${encodeURIComponent(gameId)}&select=*&limit=1`);
    if (!Array.isArray(codeRows) || !codeRows[0]) return null;
    const now = new Date().toISOString();
    const rows = await request(`/rest/v1/game_codes?id=eq.${encodeURIComponent(codeId)}&game_id=eq.${encodeURIComponent(gameId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status, expired_at: status === "expired" ? now : null, updated_at: now }),
    });
    await request(`/rest/v1/games?id=eq.${encodeURIComponent(gameId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ updated_at: now }),
    });
    return toCode(Array.isArray(rows) ? rows[0] : codeRows[0]);
  }

  async function deleteCode(gameId, codeId) {
    const rows = await request(`/rest/v1/game_codes?id=eq.${encodeURIComponent(codeId)}&game_id=eq.${encodeURIComponent(gameId)}&select=*&limit=1`);
    if (!Array.isArray(rows) || !rows[0]) return null;
    await request(`/rest/v1/game_codes?id=eq.${encodeURIComponent(codeId)}&game_id=eq.${encodeURIComponent(gameId)}`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    });
    await request(`/rest/v1/games?id=eq.${encodeURIComponent(gameId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ updated_at: new Date().toISOString() }),
    });
    return toCode(rows[0]);
  }

  async function reportCodeExpired(gameId, codeId, user) {
    const codeRows = await request(`/rest/v1/game_codes?id=eq.${encodeURIComponent(codeId)}&game_id=eq.${encodeURIComponent(gameId)}&select=id&limit=1`);
    if (!Array.isArray(codeRows) || !codeRows[0]) throw new Error("Code not found for this game.");
    const rows = await request("/rest/v1/game_code_expiry_reports?on_conflict=game_code_id,reporter_user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({ game_code_id: codeId, reporter_user_id: user.id, reporter_name: clean(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80) }),
    });
    const report = Array.isArray(rows) ? rows[0] : null;
    return { reported: true, id: report?.id || null };
  }

  async function submitCodeSubmission(gameId, input, user) {
    const code = clean(input.code, 160);
    if (!code) throw new Error("A code is required.");
    const rows = await request("/rest/v1/game_code_submissions", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        game_id: gameId,
        code,
        reward: clean(input.reward, 300),
        source_url: clean(input.sourceUrl, 500),
        submitter_user_id: user.id,
        submitter_name: clean(user.username || user.display_name || user.email?.split("@")[0] || "Member", 80),
      }),
    });
    return Array.isArray(rows) ? rows[0] : null;
  }

  async function submitGameRequest(input, user) {
    const robloxGameUrl = clean(input.robloxGameUrl, 500);
    if (!/^https?:\/\/(?:www\.)?roblox\.com\//i.test(robloxGameUrl)) throw new Error("Enter a valid Roblox game link.");
    const rows = await request("/rest/v1/game_code_game_requests", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        roblox_game_url: robloxGameUrl,
        additional_codes: clean(input.additionalCodes, 2000),
        requester_user_id: user.id,
        requester_name: clean(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80),
      }),
    });
    return Array.isArray(rows) ? rows[0] : null;
  }

  async function voteForCode(gameId, codeId, userId, worked) {
    const codeRows = await request(`/rest/v1/game_codes?id=eq.${encodeURIComponent(codeId)}&game_id=eq.${encodeURIComponent(gameId)}&select=id&limit=1`);
    if (!Array.isArray(codeRows) || !codeRows[0]) throw new Error("Code not found for this game.");
    await request("/rest/v1/game_code_votes?on_conflict=game_code_id,voter_user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ game_code_id: codeId, voter_user_id: userId, worked: Boolean(worked), updated_at: new Date().toISOString() }),
    });
    const votes = await request(`/rest/v1/game_code_votes?game_code_id=eq.${encodeURIComponent(codeId)}&select=worked`);
    const summary = (Array.isArray(votes) ? votes : []).reduce((result, vote) => {
      if (vote.worked) result.successVotes += 1;
      else result.failureVotes += 1;
      return result;
    }, { successVotes: 0, failureVotes: 0 });
    summary.totalVotes = summary.successVotes + summary.failureVotes;
    summary.successRate = summary.totalVotes ? Math.round((summary.successVotes / summary.totalVotes) * 100) : null;
    return summary;
  }

  async function listSubmissions(status = "pending") {
    const safeStatus = ["pending", "approved", "rejected"].includes(status) ? status : "pending";
    const rows = await request(`/rest/v1/game_code_submissions?status=eq.${safeStatus}&select=*&order=created_at.desc&limit=200`);
    return Array.isArray(rows) ? rows : [];
  }

  async function listGameRequests(status = "pending") {
    const safeStatus = ["pending", "reviewed", "rejected"].includes(status) ? status : "pending";
    const rows = await request(`/rest/v1/game_code_game_requests?status=eq.${safeStatus}&select=*&order=created_at.desc&limit=200`);
    return Array.isArray(rows) ? rows : [];
  }

  async function reviewGameRequest(id, decision, adminUserId) {
    const status = decision === "reviewed" ? "reviewed" : "rejected";
    const rows = await request(`/rest/v1/game_code_game_requests?id=eq.${encodeURIComponent(id)}&status=eq.pending&select=id&limit=1`);
    if (!Array.isArray(rows) || !rows[0]) throw new Error("Game request is no longer pending.");
    await request(`/rest/v1/game_code_game_requests?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status, reviewed_by_user_id: adminUserId, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
    });
    return { status };
  }

  async function listExpiryReports() {
    const rows = await request("/rest/v1/game_code_expiry_reports?select=id,created_at,reporter_name,reporter_user_id,status,review_note,game_code_id,game_codes(code,games(name,slug))&order=created_at.desc&limit=200");
    return (Array.isArray(rows) ? rows : []).map((report) => ({
      id: report.id,
      createdAt: report.created_at,
      reporterName: report.reporter_name || report.reporter_user_id,
      reporterUserId: report.reporter_user_id,
      status: report.status || "pending",
      reviewNote: report.review_note || "",
      gameCodeId: report.game_code_id,
      code: report.game_codes?.code || "Unknown code",
      gameName: report.game_codes?.games?.name || "Unknown post",
      gameSlug: report.game_codes?.games?.slug || "",
    }));
  }

  async function recordView(gameId, visitorKey) {
    if (!/^[0-9a-f-]{36}$/i.test(String(visitorKey || ""))) throw new Error("Invalid viewer.");
    await request("/rest/v1/game_code_page_views?on_conflict=game_id,visitor_key,week_start", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ game_id: gameId, visitor_key: visitorKey, week_start: currentWeekStart() }),
    });
    const rows = await request(`/rest/v1/game_code_page_views?game_id=eq.${encodeURIComponent(gameId)}&select=id`);
    return { viewCount: Array.isArray(rows) ? rows.length : 0 };
  }

  async function addComment(gameId, user, body, parentCommentId = "") {
    const message = clean(body, 1000);
    if (!message) throw new Error("Write a comment first.");
    const parentId = clean(parentCommentId, 80) || null;
    if (parentId) {
      const parent = await request(`/rest/v1/game_code_comments?id=eq.${encodeURIComponent(parentId)}&game_id=eq.${encodeURIComponent(gameId)}&select=id&limit=1`);
      if (!Array.isArray(parent) || !parent[0]) throw new Error("That comment is no longer available.");
    }
    const rows = await request("/rest/v1/game_code_comments", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ game_id: gameId, author_user_id: user.id, author_name: clean(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80), author_avatar_url: clean(user.avatarUrl, 2000), body: message, parent_comment_id: parentId }),
    });
    const comment = Array.isArray(rows) ? rows[0] : {};
    return { id: comment.id, userId: comment.author_user_id, authorName: comment.author_name, avatarUrl: comment.author_avatar_url || "", body: comment.body, parentId: comment.parent_comment_id || null, createdAt: comment.created_at, updatedAt: comment.updated_at || comment.created_at, hearts: 0, xes: 0, viewerReaction: null, pinned: false };
  }

  async function findComment(gameId, commentId) {
    const rows = await request(`/rest/v1/game_code_comments?id=eq.${encodeURIComponent(commentId)}&game_id=eq.${encodeURIComponent(gameId)}&select=*&limit=1`);
    return Array.isArray(rows) ? rows[0] || null : null;
  }

  async function updateComment(gameId, commentId, user, body, isAdmin) {
    const comment = await findComment(gameId, commentId);
    if (!comment) throw Object.assign(new Error("Comment not found."), { statusCode: 404 });
    if (!isAdmin && String(comment.author_user_id) !== String(user.id)) throw Object.assign(new Error("You can edit only your own comments."), { statusCode: 403 });
    const message = clean(body, 1000);
    if (!message) throw new Error("Write a comment first.");
    await request(`/rest/v1/game_code_comments?id=eq.${encodeURIComponent(commentId)}&game_id=eq.${encodeURIComponent(gameId)}`, {
      method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ body: message, updated_at: new Date().toISOString() }),
    });
    return { updated: true };
  }

  async function deleteComment(gameId, commentId, user, isAdmin) {
    const comment = await findComment(gameId, commentId);
    if (!comment) throw Object.assign(new Error("Comment not found."), { statusCode: 404 });
    if (!isAdmin && String(comment.author_user_id) !== String(user.id)) throw Object.assign(new Error("You can delete only your own comments."), { statusCode: 403 });
    await request(`/rest/v1/game_code_comments?id=eq.${encodeURIComponent(commentId)}&game_id=eq.${encodeURIComponent(gameId)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
    return { deleted: true };
  }

  async function reactToComment(gameId, commentId, userId, reaction) {
    if (!["heart", "x"].includes(reaction)) throw new Error("Invalid comment reaction.");
    const comment = await findComment(gameId, commentId);
    if (!comment) throw Object.assign(new Error("Comment not found."), { statusCode: 404 });
    const existing = await request(`/rest/v1/game_code_comment_reactions?comment_id=eq.${encodeURIComponent(commentId)}&voter_user_id=eq.${encodeURIComponent(userId)}&select=id,reaction&limit=1`);
    if (Array.isArray(existing) && existing[0]?.reaction === reaction) {
      await request(`/rest/v1/game_code_comment_reactions?id=eq.${encodeURIComponent(existing[0].id)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
    } else {
      await request("/rest/v1/game_code_comment_reactions?on_conflict=comment_id,voter_user_id", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ comment_id: commentId, voter_user_id: userId, reaction, updated_at: new Date().toISOString() }),
      });
    }
    return { updated: true };
  }

  async function pinComment(gameId, commentId, isAdmin) {
    if (!isAdmin) throw Object.assign(new Error("Only admins can pin comments."), { statusCode: 403 });
    const comment = await findComment(gameId, commentId);
    if (!comment) throw Object.assign(new Error("Comment not found."), { statusCode: 404 });
    const gameRows = await request(`/rest/v1/games?id=eq.${encodeURIComponent(gameId)}&select=pinned_game_code_comment_id&limit=1`);
    const pinnedId = String(gameRows?.[0]?.pinned_game_code_comment_id || "");
    await request(`/rest/v1/games?id=eq.${encodeURIComponent(gameId)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ pinned_game_code_comment_id: pinnedId === String(commentId) ? null : commentId, updated_at: new Date().toISOString() }) });
    return { pinned: pinnedId !== String(commentId) };
  }

  async function reviewSubmission(id, decision, adminUserId, note = "") {
    const status = decision === "approved" ? "approved" : "rejected";
    const rows = await request(`/rest/v1/game_code_submissions?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
    const submission = Array.isArray(rows) ? rows[0] : null;
    if (!submission) throw new Error("Submission not found.");
    if (submission.status !== "pending") throw new Error("This submission has already been reviewed.");
    let code = null;
    if (status === "approved") {
      code = await upsertCode(submission.game_id, {
        code: submission.code,
        reward: submission.reward,
        status: "working",
        verificationStatus: "unconfirmed",
        source: "Community submission by @" + clean(submission.submitter_name || "Member", 80).replace(/^@+/, ""),
        sourceUrl: submission.source_url,
      });
    }
    await request(`/rest/v1/game_code_submissions?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status, reviewed_by_user_id: adminUserId, reviewed_at: new Date().toISOString(), review_note: clean(note, 500), updated_at: new Date().toISOString() }),
    });
    return { status, code, submission };
  }

  async function reviewExpiryReport(id, decision, adminUserId, note = "") {
    const status = decision === "approved" ? "approved" : "rejected";
    const rows = await request(`/rest/v1/game_code_expiry_reports?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
    const report = Array.isArray(rows) ? rows[0] : null;
    if (!report) throw new Error("Expiry report not found.");
    if ((report.status || "pending") !== "pending") throw new Error("This expiry report has already been reviewed.");
    if (status === "approved") {
      const codes = await request(`/rest/v1/game_codes?id=eq.${encodeURIComponent(report.game_code_id)}&select=game_id&limit=1`);
      if (!Array.isArray(codes) || !codes[0]) throw new Error("The reported code no longer exists.");
      await updateCodeStatus(codes[0].game_id, report.game_code_id, "expired");
    }
    await request(`/rest/v1/game_code_expiry_reports?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ status, reviewed_by_user_id: adminUserId, reviewed_at: new Date().toISOString(), review_note: clean(note, 500) }),
    });
    return { status, report };
  }

  async function rateGame(gameId, userId, score) {
    const existing = await request(`/rest/v1/game_ratings?game_id=eq.${encodeURIComponent(gameId)}&voter_user_id=eq.${encodeURIComponent(userId)}&select=id&limit=1`);
    if (Array.isArray(existing) && existing[0]) throw Object.assign(new Error("You have already rated this code guide."), { statusCode: 409 });
    await request("/rest/v1/game_ratings", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ game_id: gameId, voter_user_id: userId, score }),
    });
    const ratings = await request(`/rest/v1/game_ratings?game_id=eq.${encodeURIComponent(gameId)}&select=score`);
    const count = Array.isArray(ratings) ? ratings.length : 0;
    const total = (Array.isArray(ratings) ? ratings : []).reduce((sum, rating) => sum + Number(rating.score || 0), 0);
    return { average: count ? Math.round((total / count) * 10) / 10 : null, count };
  }

  return {
    provider: fallback.provider,
    list(input) { return useDatabase(() => listFromDatabase(input), () => fallback.list(input)); },
    listRanked(input) { return useDatabase(() => listRankedFromDatabase(input), () => ({ games: [], period: input?.period || "popular", provider: providerInfo() })); },
    getGameSummary(slug) {
      return useDatabase(async () => {
        const game = await getPublishedGame(slug);
        return game ? publicGame(game, []) : null;
      }, () => fallback.getGame(slug)?.game || null);
    },
    getGame(slug, viewerUserId) { return useDatabase(() => getFromDatabase(slug, viewerUserId), () => fallback.getGame(slug)); },
    upsertGame(input) { return useDatabase(() => upsertGame(input), () => fallback.upsertGame(input)); },
    deleteGame(slug) { return useDatabase(() => deleteGame(slug), () => fallback.deleteGame(slug)); },
    upsertCode(gameId, input) { return useDatabase(() => upsertCode(gameId, input), () => fallback.upsertCode(gameId, input)); },
    updateCodeStatus(gameId, codeId, status) { return useDatabase(() => updateCodeStatus(gameId, codeId, status), () => fallback.updateCodeStatus(gameId, codeId, status)); },
    deleteCode(gameId, codeId) { return useDatabase(() => deleteCode(gameId, codeId), () => fallback.deleteCode(gameId, codeId)); },
    submitCodeSubmission(gameId, input, user) {
      if (!isConfigured()) throw new Error("Code submissions are not configured yet.");
      return submitCodeSubmission(gameId, input, user);
    },
    submitGameRequest(input, user) {
      if (!isConfigured()) throw new Error("Game requests are not configured yet.");
      return submitGameRequest(input, user);
    },
    voteForCode(gameId, codeId, userId, worked) {
      if (!isConfigured()) throw new Error("Code voting is not configured yet.");
      return voteForCode(gameId, codeId, userId, worked);
    },
    reportCodeExpired(gameId, codeId, user) {
      if (!isConfigured()) throw new Error("Code expiry reports are not configured yet.");
      return reportCodeExpired(gameId, codeId, user);
    },
    listSubmissions(status) {
      if (!isConfigured()) throw new Error("Code submissions are not configured yet.");
      return listSubmissions(status);
    },
    listGameRequests(status) {
      if (!isConfigured()) throw new Error("Game requests are not configured yet.");
      return listGameRequests(status);
    },
    reviewGameRequest(id, decision, adminUserId) {
      if (!isConfigured()) throw new Error("Game requests are not configured yet.");
      return reviewGameRequest(id, decision, adminUserId);
    },
    listExpiryReports() {
      if (!isConfigured()) throw new Error("Code expiry reports are not configured yet.");
      return listExpiryReports();
    },
    recordView(gameId, visitorKey) {
      if (!isConfigured()) return Promise.resolve({ viewCount: 0 });
      return recordView(gameId, visitorKey);
    },
    addComment(gameId, user, body, parentCommentId) {
      if (!isConfigured()) throw new Error("Code comments are not configured yet.");
      return addComment(gameId, user, body, parentCommentId);
    },
    updateComment(gameId, commentId, user, body, isAdmin) { if (!isConfigured()) throw new Error("Code comments are not configured yet."); return updateComment(gameId, commentId, user, body, isAdmin); },
    deleteComment(gameId, commentId, user, isAdmin) { if (!isConfigured()) throw new Error("Code comments are not configured yet."); return deleteComment(gameId, commentId, user, isAdmin); },
    reactToComment(gameId, commentId, userId, reaction) { if (!isConfigured()) throw new Error("Code comments are not configured yet."); return reactToComment(gameId, commentId, userId, reaction); },
    pinComment(gameId, commentId, isAdmin) { if (!isConfigured()) throw new Error("Code comments are not configured yet."); return pinComment(gameId, commentId, isAdmin); },
    reviewSubmission(id, decision, adminUserId, note) {
      if (!isConfigured()) throw new Error("Code submissions are not configured yet.");
      return reviewSubmission(id, decision, adminUserId, note);
    },
    reviewExpiryReport(id, decision, adminUserId, note) {
      if (!isConfigured()) throw new Error("Code expiry reports are not configured yet.");
      return reviewExpiryReport(id, decision, adminUserId, note);
    },
    rateGame(gameId, userId, score) {
      if (!isConfigured()) throw new Error("Code ratings are not configured yet.");
      return rateGame(gameId, userId, score);
    },
    sync() { return fallback.sync(); },
  };
}

module.exports = { createSupabaseCodesStore };
