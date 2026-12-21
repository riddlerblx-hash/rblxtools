"use strict";

const questCatalog = require("./daily-quests");
const QUEST_SCHEDULES = ["daily", "weekly", "monthly"];

// Canonical 365-day streak plan supplied by RBLXTools.  XP is intentionally
// stored as the approved curve rather than calculated in the browser.
const DAILY_STREAK_XP = "50,51,53,56,58,61,64,67,71,74,78,82,86,90,94,99,103,108,112,117,122,127,131,137,142,147,152,157,163,168,174,179,185,191,197,203,208,214,220,227,233,239,245,251,258,264,271,277,284,290,297,304,310,317,324,331,338,345,352,359,366,373,380,387,394,402,409,416,424,431,439,446,454,461,469,477,484,492,500,508,516,523,531,539,547,555,563,571,580,588,596,604,612,621,629,637,646,654,662,671,679,688,696,705,713,722,731,739,748,757,766,774,783,792,801,810,819,828,837,846,855,864,873,882,891,900,910,919,928,937,947,956,965,975,984,994,1003,1012,1022,1031,1041,1051,1060,1070,1079,1089,1099,1109,1118,1128,1138,1148,1157,1167,1177,1187,1197,1207,1217,1227,1237,1247,1257,1267,1277,1287,1297,1307,1318,1328,1338,1348,1359,1369,1379,1389,1400,1410,1421,1431,1441,1452,1462,1473,1483,1494,1504,1515,1525,1536,1547,1557,1568,1579,1589,1600,1611,1622,1632,1643,1654,1665,1676,1687,1697,1708,1719,1730,1741,1752,1763,1774,1785,1796,1807,1819,1830,1841,1852,1863,1874,1885,1897,1908,1919,1930,1942,1953,1964,1976,1987,1998,2010,2021,2033,2044,2056,2067,2079,2090,2102,2113,2125,2136,2148,2160,2171,2183,2194,2206,2218,2230,2241,2253,2265,2277,2288,2300,2312,2324,2336,2348,2360,2371,2383,2395,2407,2419,2431,2443,2455,2467,2479,2491,2503,2516,2528,2540,2552,2564,2576,2588,2601,2613,2625,2637,2650,2662,2674,2686,2699,2711,2724,2736,2748,2761,2773,2786,2798,2810,2823,2835,2848,2860,2873,2885,2898,2911,2923,2936,2948,2961,2974,2986,2999,3012,3024,3037,3050,3063,3075,3088,3101,3114,3126,3139,3152,3165,3178,3191,3204,3217,3229,3242,3255,3268,3281,3294,3307,3320,3333,3346,3359,3372,3386,3399,3412,3425,3438,3451,3464,3478,3491,3504,3517,3530,3544,3557,3570,3583,3597,3610,3623,3637,3650".split(",").map(Number);
const DAILY_STREAK_BONUSES = "1p2,4p50,7l3,9c10,11p50,14t50,18c10,21l3,24p50,25p50,27c10,28t50,30r7,33p126,35p50,36c10,39p50,42t50,45l15,49p50,53p50,54c10,56t75,57p189,60r10,63c10,66p50,67p50,70t75,72c10,75l20,77p50,81c10,84t75,87p50,90r14,91p50,93p252,95p50,98t75,100c15,105p50,109p50,112t75,117p315,119p50,120r20,123p50,126t75,130c15,133p50,137p50,140t100,147p50,150r30,151p50,153p378,154t100,160c15,161p50,165p50,168t100,175p50,177p504,179p50,180r30,182t100,189p50,193p50,196t100,200c15,203p50,207p618,210r60,213t100,217p50,221p50,224t100,231p50,235p50,237p631,238t100,240r40,245p50,249p50,252t100,259p50,263p50,266t100,267p757,270r30,273p50,277p50,280c20,283t100,287p50,291p50,294t100,297p883,300r50,301p50,305p50,308t100,315p50,319p50,320c20,322t100,327p1009,329p50,330r30,333p50,336t100,343p50,347p50,350c25,353t100,357p50,362p1788,363t100,364p50,365r365";
const DAILY_STREAK_BONUS_BY_DAY = DAILY_STREAK_BONUSES.split(",").reduce((all, token) => {
  const match = token.match(/^(\d+)([plrtc])(\d+)$/);
  if (match) all[Number(match[1])] = { type: match[2], amount: Number(match[3]) };
  return all;
}, {});

// The rewards economy deliberately lives on the server.  Browsers only ever
// receive a projection of this state; they cannot submit XP, levels, or cash.
function createRewardsEngine({ readJsonFile, writeJsonFile, statePath, randomUUID, now = () => new Date(), timeZone = "America/Chicago" }) {
  const DEFAULT_CONFIG = {
    pendingCashbackDays: 14,
    xp: {
      dailyLogin: 5,
      eligibleToolUse: 2,
      aiGeneration: 2,
      purchasePerDollar: 50,
      referralSignup: 250,
      referralFirstPurchase: 500,
      streak30: 300,
    },
    limits: { eligibleToolUsesPerDay: 100, aiGenerationsPerDay: 0 },
    ranks: [
      { key: "builder", level: 1, name: "Builder", requiredXp: 0, cashbackPercent: 0, tone: "basic" },
      { key: "creator", level: 2, name: "Creator", requiredXp: 10000, cashbackPercent: 2, tone: "blue" },
      { key: "architect", level: 3, name: "Architect", requiredXp: 50000, cashbackPercent: 4, tone: "purple" },
      { key: "tycoon", level: 4, name: "Tycoon", requiredXp: 150000, cashbackPercent: 6, tone: "red" },
      { key: "visionary", level: 5, name: "Visionary", requiredXp: 500000, cashbackPercent: 8, tone: "gold" },
      { key: "legend", level: 6, name: "Legend", requiredXp: 1500000, cashbackPercent: 10, tone: "emerald" },
    ],
    cashbackTiers: [
      { key: "bronze", name: "Bronze", requiredXp: 0, cashbackPercent: 0, tone: "bronze" },
      { key: "silver", name: "Silver", requiredXp: 10000, cashbackPercent: 2, tone: "silver" },
      { key: "gold", name: "Gold", requiredXp: 50000, cashbackPercent: 4, tone: "gold" },
      { key: "platinum", name: "Platinum", requiredXp: 150000, cashbackPercent: 6, tone: "platinum" },
      { key: "diamond", name: "Diamond", requiredXp: 500000, cashbackPercent: 8, tone: "diamond" },
      { key: "emerald", name: "Emerald", requiredXp: 1500000, cashbackPercent: 10, tone: "emerald" },
      { key: "obsidian", name: "Obsidian", requiredXp: 3000000, cashbackPercent: 11, tone: "obsidian" },
    ],
    quests: { ...questCatalog, global: [], milestones: [] },
    products: { default: { cashbackEligible: true, cashbackMultiplier: 1, purchaseXpMultiplier: 1 } },
  };

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const iso = () => now().toISOString();
  // Streaks are calendar-day rewards, not rolling 24-hour timers. Use the
  // site's configured calendar so a member can claim again at local midnight.
  const dayFormatter = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const utcDay = (date = now()) => {
    const parts = dayFormatter.formatToParts(date).reduce((all, part) => {
      if (part.type !== "literal") all[part.type] = part.value;
      return all;
    }, {});
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const getState = () => {
    const raw = readJsonFile(statePath, {});
    const savedConfig = raw.config && typeof raw.config === "object" ? raw.config : {};
    const defaults = clone(DEFAULT_CONFIG);
    return {
      version: 1,
      config: {
        ...defaults,
        ...savedConfig,
        xp: { ...defaults.xp, ...(savedConfig.xp || {}), purchasePerDollar: defaults.xp.purchasePerDollar },
        // Apply the current XP limits to existing rewards state. Zero means unlimited.
        limits: {
          ...defaults.limits,
          ...(savedConfig.limits || {}),
          eligibleToolUsesPerDay: defaults.limits.eligibleToolUsesPerDay,
          aiGenerationsPerDay: defaults.limits.aiGenerationsPerDay,
        },
        // Rank labels are product copy, so do not preserve obsolete labels from
        // an older runtime state after a deployment changes the rank track.
        ranks: defaults.ranks,
        // Quest catalog ships with the application; keep it current when a
        // previous runtime snapshot contains an older generated catalog.
        quests: defaults.quests,
        products: { ...defaults.products, ...(savedConfig.products || {}) },
      },
      members: raw.members && typeof raw.members === "object" ? raw.members : {},
      xpLedger: Array.isArray(raw.xpLedger) ? raw.xpLedger : [],
      cashbackLedger: Array.isArray(raw.cashbackLedger) ? raw.cashbackLedger : [],
    };
  };
  const saveState = (state) => writeJsonFile(statePath, {
    ...state,
    xpLedger: state.xpLedger.slice(-100000),
    cashbackLedger: state.cashbackLedger.slice(-100000),
  });
  const memberFor = (state, userId) => {
    const id = String(userId || "");
    if (!state.members[id]) state.members[id] = { lifetimeXp: 0, currentStreak: 0, longestStreak: 0, lastQualifyingActivityDate: null, lastDailyRewardDate: null, completedQuestKeys: [], createdAt: iso(), updatedAt: iso() };
    return state.members[id];
  };
  const rankFor = (config, lifetimeXp) => config.ranks.slice().sort((a, b) => b.requiredXp - a.requiredXp).find((rank) => lifetimeXp >= rank.requiredXp) || config.ranks[0];
  const cashbackTierFor = (config, lifetimeXp) => {
    const tiers = Array.isArray(config.cashbackTiers) && config.cashbackTiers.length ? config.cashbackTiers : config.ranks;
    return tiers.slice().sort((a, b) => b.requiredXp - a.requiredXp).find((tier) => lifetimeXp >= tier.requiredXp) || tiers[0];
  };
  const eventCount = (state, userId, action, predicate = () => true) => state.xpLedger.filter((entry) => entry.userId === String(userId) && entry.action === action && entry.amount >= 0 && predicate(entry)).length;

  function award(state, { userId, sourceKey, action, title, amount, note = "", metadata = {} }) {
    const value = Math.max(0, Math.round(Number(amount) || 0));
    if (!userId || !sourceKey || !action || value <= 0) return { awarded: false, entry: null };
    const existing = state.xpLedger.find((entry) => entry.sourceKey === String(sourceKey));
    if (existing) return { awarded: false, entry: existing };
    const member = memberFor(state, userId);
    const entry = { id: randomUUID(), userId: String(userId), sourceKey: String(sourceKey), action, title, amount: value, note, metadata, createdAt: iso() };
    state.xpLedger.push(entry);
    member.lifetimeXp += value;
    member.updatedAt = entry.createdAt;
    return { awarded: true, entry };
  }

  const dayMs = 86400000;
  const dayKey = (epoch) => new Date(epoch).toISOString().slice(0, 10);
  let cachedQuestPeriods;

  function localMidnight(day) {
    const nominal = Date.parse(day);
    let low = (nominal - dayMs) / 1000;
    let high = (nominal + dayMs) / 1000;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (utcDay(new Date(middle * 1000)) < day) low = middle;
      else high = middle;
    }
    return new Date(high * 1000).toISOString();
  }

  function questPeriods() {
    const today = utcDay();
    if (cachedQuestPeriods?.daily.start === today) return cachedQuestPeriods;
    const epoch = Date.parse(today);
    const date = new Date(epoch);
    const monday = epoch - ((date.getUTCDay() + 6) % 7) * dayMs;
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    const period = (start, next, index) => ({ start: dayKey(start), resetAt: localMidnight(dayKey(next)), index });
    cachedQuestPeriods = {
      daily: period(epoch, epoch + dayMs, Math.floor(epoch / dayMs)),
      weekly: period(monday, monday + 7 * dayMs, Math.floor(monday / (7 * dayMs))),
      monthly: period(Date.UTC(year, month), Date.UTC(year, month + 1), year * 12 + month),
    };
    return cachedQuestPeriods;
  }

  function questProgress(state, userId, plan, periods) {
    const events = new Map();
    const member = memberFor(state, userId);
    // Recover old awards before the rolling XP ledger eventually drops them.
    const completed = new Set(member.completedQuestKeys || []);
    const awardedNow = member.questAwardWindows ||= {};
    const earliestStart = periods.weekly.start < periods.monthly.start ? periods.weekly.start : periods.monthly.start;
    for (const entry of state.xpLedger) {
      if (entry.userId === String(userId) && entry.action === "quest_reward") {
        const key = entry.metadata?.questKey;
        if (key) {
          completed.add(key);
          if (entry.metadata.window > (awardedNow[key] || "")) awardedNow[key] = entry.metadata.window;
        }
      }
      const day = entry.metadata?.questDay;
      if (entry.userId !== String(userId) || !day || day < earliestStart || day > periods.daily.start) continue;
      if (!events.has(entry.action)) events.set(entry.action, []);
      events.get(entry.action).push(entry.metadata);
    }
    member.completedQuestKeys = [...completed];
    const paid = plan === "plus" || plan === "pro";
    return Object.fromEntries(QUEST_SCHEDULES.map((kind) => {
      const period = periods[kind];
      const pool = state.config.quests[kind].filter((quest) => !quest.plan || paid);
      // Preserve the period's three slots, including the two prerequisites for A Daily Dose.
      // At rotation, walk the full catalog and skip everything this member already earned.
      const startIndex = pool.length ? (period.index * 3) % pool.length : 0;
      const available = pool.slice(startIndex).concat(pool.slice(0,startIndex))
        .filter((quest) => !completed.has(quest.key) || awardedNow[quest.key] === period.start);
      const lineup = available.filter((quest) => quest.action !== "daily_complete" || available.length >= 3).slice(0,3);
      const progress = lineup.filter((quest) => quest.action !== "daily_complete").map((quest) => {
        const matches = (events.get(quest.action) || []).filter((metadata) => metadata.questDay >= period.start && Object.entries(quest.match || {}).every(([key, value]) => Array.isArray(value) ? value.includes(metadata[key]) : metadata[key] === value));
        const count = quest.distinct ? new Set(matches.map((metadata) => metadata[quest.distinct]).filter(Boolean)).size : matches.length;
        return { ...quest, progress: Math.min(quest.target, count) };
      });
      const finalQuest = lineup.find((quest) => quest.action === "daily_complete");
      if (finalQuest) progress.push({ ...finalQuest, target: progress.length, progress: progress.filter((quest) => quest.progress >= quest.target).length });
      return [kind, progress];
    }));
  }

  function questSourceKey(kind, quest, period, userId) {
    return ["quest", kind, quest.key, period.start, userId].join(":");
  }

  function completeQuests(state, userId, plan, periods = questPeriods(), progress = questProgress(state, userId, plan, periods)) {
    if (!plan) return;
    for (const kind of QUEST_SCHEDULES) {
      for (const quest of progress[kind]) {
        if (quest.progress < quest.target) continue;
        const member = memberFor(state, userId);
        if (member.completedQuestKeys.includes(quest.key)) continue;
        const window = periods[kind].start;
        const result = award(state, { userId, sourceKey: questSourceKey(kind, quest, periods[kind], userId), action: "quest_reward", title: quest.title + " completed", amount: quest.xp, note: kind + " quest", metadata: { questKey: quest.key, kind, window } });
        if (result.awarded) {
          member.completedQuestKeys.push(quest.key);
          member.questAwardWindows[quest.key] = window;
        }
      }
    }
  }

  function recordActivity({ userId, sourceKey, action, title, amount, note = "", metadata = {}, limitKey = "", xpMultiplier = 1 }) {
    const state = getState();
    const config = state.config;
    const limit = limitKey ? Math.max(0, Number(config.limits?.[limitKey]) || 0) : 0;
    if (limit > 0) {
      const day = utcDay();
      const used = eventCount(state, userId, action, (entry) => {
        const createdAt = new Date(entry.createdAt);
        return Number.isFinite(createdAt.getTime()) && utcDay(createdAt) === day;
      });
      if (used >= limit) return { awarded: false, limited: true, overview: buildOverviewFromState(state, userId) };
    }
    const baseXp = Math.max(0, Number(amount) || 0);
    const multiplier = xpMultiplier === 2 ? 2 : xpMultiplier === 1.5 ? 1.5 : 1;
    const adjustedXp = Math.round(baseXp * multiplier);
    const result = award(state, { userId, sourceKey, action, title, amount: adjustedXp, note: multiplier > 1 ? `${note}${note ? " · " : ""}${baseXp} XP × ${multiplier}` : note, metadata: { ...metadata, baseXp, xpMultiplier: multiplier } });
    saveState(state);
    return { ...result, overview: buildOverviewFromState(state, userId) };
  }

  function trackActivity({ userId, sourceKey, action, title, note = "", metadata = {}, questPlan }) {
    if (!userId || !sourceKey || !action) return { tracked: false, overview: null };
    const state = getState();
    if (questPlan) {
      const questDay = utcDay();
      sourceKey = questDay + ":" + sourceKey;
      metadata = { ...metadata, questDay };
      // No daily quest needs more than five uses of any individual tool.
      if (action === "tool_use" && eventCount(state, userId, action, (entry) => entry.metadata?.questDay === questDay && entry.metadata?.tool === metadata.tool) >= 5) return { tracked: false, overview: null };
    }
    if (state.xpLedger.some((entry) => entry.sourceKey === String(sourceKey))) return { tracked: false, overview: questPlan ? null : buildOverviewFromState(state, userId) };
    const member = memberFor(state, userId);
    state.xpLedger.push({ id: randomUUID(), userId: String(userId), sourceKey: String(sourceKey), action, title: title || action, amount: 0, note, metadata, createdAt: iso() });
    member.updatedAt = iso();
    if (questPlan) completeQuests(state, userId, questPlan);
    saveState(state);
    return { tracked: true, overview: questPlan ? null : buildOverviewFromState(state, userId) };
  }

  function getDailyReward(member, membershipMultiplier = 1) {
    const day = Math.max(1, Math.min(365, Number(member.currentStreak || 1)));
    const bonus = DAILY_STREAK_BONUS_BY_DAY[day] || null;
    const multiplier = membershipMultiplier === 2 ? 2 : membershipMultiplier === 1.5 ? 1.5 : 1;
    return {
      day,
      xp: Math.round((DAILY_STREAK_XP[day - 1] || 0) * multiplier),
      baseXp: DAILY_STREAK_XP[day - 1] || 0,
      multiplier,
      bonus: bonus ? { ...bonus, amount: (bonus.type === "p" || bonus.type === "t") ? Math.round(bonus.amount * multiplier) : bonus.amount } : null,
    };
  }

  function normalizeDailyStreak(member) {
    const today = utcDay();
    const yesterday = utcDay(new Date(now().getTime() - 86400000));
    const lastClaim = String(member.lastDailyRewardDate || "");

    // Before a first claim, background page visits must never create a streak.
    // This also repairs members who were advanced by the legacy login tracker.
    if (!lastClaim) {
      // Do not repeatedly erase a member's saved loss record: it is used by
      // the restore-streak checkout and makes a lost streak explainable.
      member.currentStreak = 0;
      member.lastQualifyingActivityDate = null;
      return { today, yesterday };
    }

    // A streak only continues when the prior reward was claimed yesterday.
    if (lastClaim !== today && lastClaim !== yesterday) {
      if (!member.streakLostAt || member.streakLossSourceDate !== lastClaim) {
        member.lostStreak = Math.max(0, Number(member.currentStreak) || 0);
        member.streakLostAt = iso();
        member.streakLossSourceDate = lastClaim;
      }
      member.currentStreak = 0;
      member.lastQualifyingActivityDate = null;
    }
    return { today, yesterday };
  }

  function getDailyStreak(userId, membershipMultiplier = 1) {
    const state = getState();
    const member = memberFor(state, userId);
    const { today } = normalizeDailyStreak(member);
    const claimedToday = member.lastDailyRewardDate === today;
    // Keep the full current 14-day page visible. Before a member claims
    // today, the highlighted reward is the next day; after claiming, it is
    // the day just earned, with every earlier day still shown as completed.
    const activeDay = claimedToday
      ? Math.max(1, Number(member.currentStreak) || 1)
      : Math.max(1, (Number(member.currentStreak) || 0) + 1);
    const reward = getDailyReward({ currentStreak: activeDay }, membershipMultiplier);
    saveState(state);
    // The visible board is a fixed 14-day page, rather than a rolling window.
    // A claimed final card remains on screen through the rest of that day;
    // the next page begins only when the member returns to claim its next day.
    const pageStartDay = Math.floor((activeDay - 1) / 14) * 14 + 1;
    const pageClaimedCount = Math.max(0, Math.min(14, (Number(member.currentStreak) || 0) - pageStartDay + 1));
    const window = Array.from({ length: 14 }, (_, index) => {
      const calendarDay = ((pageStartDay - 1 + index) % 365) + 1;
      const baseXp = DAILY_STREAK_XP[calendarDay - 1] || 0;
      const rawBonus = DAILY_STREAK_BONUS_BY_DAY[calendarDay] || null;
      return { day: calendarDay, claimed: index < pageClaimedCount, xp: Math.round(baseXp * reward.multiplier), baseXp, bonus: rawBonus ? { ...rawBonus, amount: (rawBonus.type === "p" || rawBonus.type === "t") ? Math.round(rawBonus.amount * reward.multiplier) : rawBonus.amount } : null };
    });
    const lostDays = Math.max(0, Number(member.lostStreak) || 0);
    const restorePriceCents = lostDays < 30 ? 49 : lostDays < 180 ? 99 : 199;
    return { ...reward, restorePriceCents, window, pageStartDay, pageEndDay: pageStartDay + 13, activeDay, claimedDays: window.filter((item) => item.claimed).map((item) => item.day), currentStreak: member.currentStreak || 0, longestStreak: member.longestStreak || 0, streakLost: Boolean(member.lostStreak && member.streakLostAt), lostStreak: Math.max(0, Number(member.lostStreak) || 0), streakLostAt: member.streakLostAt || null, freeRestoreAvailable: !member.freeStreakRestoreUsed, showStreakLossReminder: member.showStreakLossReminder !== false, available: !claimedToday, claimedToday };
  }

  function claimDailyStreak(userId, membershipMultiplier = 1) {
    const state = getState();
    const member = memberFor(state, userId);
    const { today, yesterday } = normalizeDailyStreak(member);
    if (member.lastDailyRewardDate === today) {
      const error = new Error("Today’s streak reward has already been claimed."); error.statusCode = 409; throw error;
    }
    member.currentStreak = member.lastDailyRewardDate === yesterday ? Math.max(0, Number(member.currentStreak) || 0) + 1 : 1;
    member.lostStreak = 0;
    member.streakLostAt = null;
    member.streakLossSourceDate = null;
    member.longestStreak = Math.max(Number(member.longestStreak) || 0, member.currentStreak);
    member.lastQualifyingActivityDate = today;
    const reward = getDailyReward(member, membershipMultiplier);
    const xp = award(state, { userId, sourceKey: `daily-streak:${userId}:${today}`, action: "daily_streak", title: `Day ${reward.day} daily streak`, amount: reward.xp, note: `${reward.multiplier}x membership reward multiplier`, metadata: { day: reward.day, baseXp: reward.baseXp, multiplier: reward.multiplier } });
    if (!xp.awarded) {
      const error = new Error("Today’s streak reward has already been claimed."); error.statusCode = 409; throw error;
    }
    member.lastDailyRewardDate = today;
    saveState(state);
    return { ...reward, overview: buildOverviewFromState(state, userId) };
  }

  function restoreDailyStreak(userId, sourceId, { free = false, lostAt, lostStreak } = {}) {
    const state = getState();
    const member = memberFor(state, userId);
    const restores = member.streakRestoreSources || [];
    if (restores.includes(String(sourceId)) || member.lastStreakRestoreSourceId === String(sourceId)) return getDailyStreak(userId);
    const previous = Math.max(0, Number(member.lostStreak) || 0);
    if (!previous || (lostAt && member.streakLostAt !== lostAt) || (lostStreak && previous !== Number(lostStreak))) {
      throw Object.assign(new Error("This restore no longer matches your lost streak."), { statusCode: 409 });
    }
    if (free && member.freeStreakRestoreUsed) throw Object.assign(new Error("Your free restore has already been used."), { statusCode: 409 });
    if (free) member.freeStreakRestoreUsed = true;
    member.streakRestoreSources = [...restores, String(sourceId)];
    member.currentStreak = previous;
    member.lastDailyRewardDate = utcDay(new Date(now().getTime() - 86400000));
    member.lastQualifyingActivityDate = member.lastDailyRewardDate;
    member.lostStreak = 0;
    member.streakLostAt = null;
    member.streakLossSourceDate = null;
    member.lastStreakRestoreSourceId = String(sourceId || randomUUID());
    member.updatedAt = iso();
    saveState(state);
    return getDailyStreak(userId);
  }

  function setStreakLossReminder(userId, enabled) {
    const state = getState();
    memberFor(state, userId).showStreakLossReminder = enabled;
    saveState(state);
    return enabled;
  }

  function restartDailyStreak(userId) {
    const state = getState();
    const member = memberFor(state, userId);
    member.currentStreak = 0;
    member.lastDailyRewardDate = "";
    member.lastQualifyingActivityDate = null;
    member.lostStreak = 0;
    member.streakLostAt = null;
    member.streakLossSourceDate = null;
    member.updatedAt = iso();
    saveState(state);
    return getDailyStreak(userId);
  }

  function recordPurchase({ userId, sourceId, productType = "default", title, externalPaidCents, paymentIntentId = "", metadata = {}, xpMultiplier = 1 }) {
    const state = getState();
    const config = state.config;
    const cents = Math.max(0, Math.round(Number(externalPaidCents) || 0));
    if (!userId || !sourceId || !cents) return { awarded: false, cashback: null };
    const product = { ...config.products.default, ...(config.products[productType] || {}) };
    const baseXp = Math.floor((cents / 100) * Number(config.xp.purchasePerDollar || 0) * Math.max(0, Number(product.purchaseXpMultiplier ?? 1)));
    const xpBoost = xpMultiplier === 2 ? 2 : xpMultiplier === 1.5 ? 1.5 : 1;
    const xp = Math.round(baseXp * xpBoost);
    const xpResult = award(state, { userId, sourceKey: `purchase-xp:${sourceId}`, action: "purchase", title: `${title} purchase`, amount: xp, note: xpBoost > 1 ? `Verified external payment · ${baseXp} XP × ${xpBoost}` : "Verified external payment", metadata: { sourceId, externalPaidCents: cents, productType, baseXp, xpMultiplier: xpBoost } });
    const cashbackTier = cashbackTierFor(config, memberFor(state, userId).lifetimeXp);
    const rate = Math.max(0, Number(cashbackTier.cashbackPercent || 0)) / 100;
    const multiplier = product.cashbackEligible === false ? 0 : Math.max(0, Number(product.cashbackMultiplier ?? 1));
    const cashbackCents = Math.floor(cents * rate * multiplier + 1e-8);
    let cashback = state.cashbackLedger.find((entry) => entry.sourceId === String(sourceId));
    if (!cashback && cashbackCents > 0) {
      cashback = { id: randomUUID(), userId: String(userId), sourceId: String(sourceId), paymentIntentId: String(paymentIntentId || ""), productType, title: `${cashbackTier.cashbackPercent}% rake back — ${title}`, externalPaidCents: cents, cashbackCents, ratePercent: cashbackTier.cashbackPercent, multiplier, status: "pending", createdAt: iso(), availableAt: new Date(now().getTime() + Math.max(0, Number(config.pendingCashbackDays) || 0) * 86400000).toISOString(), metadata };
      state.cashbackLedger.push(cashback);
    }
    saveState(state);
    return { awarded: xpResult.awarded, cashback, overview: buildOverviewFromState(state, userId) };
  }

  function markPurchaseReversed({ sourceId = "", paymentIntentId = "", reason = "Payment reversed" }) {
    const state = getState();
    const matching = state.cashbackLedger.filter((entry) => (sourceId && entry.sourceId === String(sourceId)) || (paymentIntentId && entry.paymentIntentId === String(paymentIntentId)));
    matching.forEach((entry) => { if (entry.status === "pending") { entry.status = "reversed"; entry.reversedAt = iso(); entry.reversalReason = reason; } });
    if (matching.length) saveState(state);
    return matching;
  }

  function buildOverviewFromState(state, userId, questPlan) {
    const config = state.config;
    const member = memberFor(state, userId);
    const rank = rankFor(config, member.lifetimeXp);
    const cashbackTier = cashbackTierFor(config, member.lifetimeXp);
    const ordered = config.ranks.slice().sort((a, b) => a.requiredXp - b.requiredXp);
    const currentIndex = ordered.findIndex((item) => item.key === rank.key);
    const nextRank = ordered[currentIndex + 1] || null;
    const periods = questPlan ? questPeriods() : null;
    const quests = { daily: [], weekly: [], monthly: [], global: [], milestones: [] };
    const questResetAt = {};
    if (periods) {
      const progress = questProgress(state, userId, questPlan, periods);
      const awarded = new Set(state.xpLedger.filter((entry) => entry.userId === String(userId) && entry.action === "quest_reward").map((entry) => entry.sourceKey));
      for (const kind of QUEST_SCHEDULES) {
        questResetAt[kind] = periods[kind].resetAt;
        quests[kind] = progress[kind].map((quest) => ({ ...quest, completed: member.questAwardWindows?.[quest.key] === periods[kind].start || awarded.has(questSourceKey(kind, quest, periods[kind], userId)) }));
      }
    }
    const cashbacks = state.cashbackLedger.filter((entry) => entry.userId === String(userId));
    return {
      rank, ranks: ordered, cashbackTier, cashbackTiers: (Array.isArray(config.cashbackTiers) && config.cashbackTiers.length ? config.cashbackTiers : config.ranks).slice().sort((a, b) => a.requiredXp - b.requiredXp), lifetimeXp: member.lifetimeXp, currentStreak: member.currentStreak, longestStreak: member.longestStreak, lastQualifyingActivityDate: member.lastQualifyingActivityDate,
      nextRank, xpToNextRank: nextRank ? Math.max(0, nextRank.requiredXp - member.lifetimeXp) : 0,
      quests, questResetAt,
      cashback: { pendingCents: cashbacks.filter((entry) => entry.status === "pending").reduce((sum, entry) => sum + entry.cashbackCents, 0), availableCents: cashbacks.filter((entry) => entry.status === "available").reduce((sum, entry) => sum + entry.cashbackCents, 0), lifetimeCents: cashbacks.filter((entry) => entry.status !== "reversed").reduce((sum, entry) => sum + entry.cashbackCents, 0), ledger: cashbacks.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 50) },
      xpLedger: state.xpLedger.filter((entry) => entry.userId === String(userId)).slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 75),
    };
  }

  async function releaseMatureCashback(creditCashback) {
    const state = getState();
    const due = state.cashbackLedger.filter((entry) => entry.status === "pending" && Date.parse(entry.availableAt) <= now().getTime());
    for (const entry of due) {
      const result = await creditCashback(entry);
      if (result?.credited || result?.alreadyCredited) { entry.status = "available"; entry.creditedAt = iso(); }
    }
    if (due.length) saveState(state);
  }

  // Reading rewards is intentionally side-effect free. The account page polls
  // this endpoint, so completing quests here would grant XP from refreshes.
  const getMemberSummary = (userId) => {
    const state = getState();
    const member = state.members[String(userId || "")] || { lifetimeXp: 0 };
    const lifetimeXp = Math.max(0, Number(member.lifetimeXp) || 0);
    const rank = rankFor(state.config, lifetimeXp);
    return { lifetimeXp, currentStreak: Math.max(0, Number(member.currentStreak) || 0), longestStreak: Math.max(0, Number(member.longestStreak) || 0), level: Math.max(1, Number(rank?.level) || 1), rank };
  };
  const getTopMemberSummaries = (limit = 50) => {
    const state = getState();
    return Object.keys(state.members || {}).map((userId) => {
      const member = state.members[userId] || {};
      const lifetimeXp = Math.max(0, Number(member.lifetimeXp) || 0);
      const rank = rankFor(state.config, lifetimeXp);
      const toolUses = state.xpLedger.filter((entry) => String(entry.userId) === String(userId) && ["eligible_tool_use", "ai_generation"].includes(entry.action) && Number(entry.amount || 0) >= 0).length;
      const moneySpentCents = state.xpLedger.filter((entry) => String(entry.userId) === String(userId) && entry.action === "purchase").reduce((total, entry) => total + Math.max(0, Number(entry.metadata?.externalPaidCents) || 0), 0);
      return { userId: String(userId), lifetimeXp, currentStreak: Math.max(0, Number(member.currentStreak) || 0), longestStreak: Math.max(0, Number(member.longestStreak) || 0), toolUses, moneySpentCents, level: Math.max(1, Number(rank?.level) || 1), rank };
    }).filter((member) => member.lifetimeXp > 0 || member.currentStreak > 0 || member.longestStreak > 0 || member.toolUses > 0 || member.moneySpentCents > 0).sort((a, b) => b.lifetimeXp - a.lifetimeXp).slice(0, Math.max(1, Number(limit) || 50));
  };

  const resetMember = (userId) => { const state = getState(); const id = String(userId || ""); const previous = state.members[id]; delete state.members[id]; if (previous) Object.assign(memberFor(state, id), { freeStreakRestoreUsed: previous.freeStreakRestoreUsed, showStreakLossReminder: previous.showStreakLossReminder, streakRestoreSources: previous.streakRestoreSources, lastStreakRestoreSourceId: previous.lastStreakRestoreSourceId }); state.xpLedger = state.xpLedger.filter((entry) => String(entry.userId || "") !== id); state.cashbackLedger = state.cashbackLedger.filter((entry) => String(entry.userId || "") !== id); saveState(state); return getMemberSummary(id); };
  return { defaultConfig: clone(DEFAULT_CONFIG), getOverview: (userId, questPlan = "free") => { const state = getState(); completeQuests(state, userId, questPlan); const result = buildOverviewFromState(state, userId, questPlan); saveState(state); return result; }, getMemberSummary, getTopMemberSummaries, getDailyStreak, claimDailyStreak, restoreDailyStreak, setStreakLossReminder, restartDailyStreak, recordActivity, trackActivity, recordPurchase, markPurchaseReversed, releaseMatureCashback, resetMember, getConfig: () => getState().config, setConfig: (config) => { const state = getState(); state.config = config; saveState(state); return state.config; } };
}

module.exports = { createRewardsEngine };
