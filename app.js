// The VPS `.env` file is the deployment source of truth, not stale PM2 values.
const dotenv = require("dotenv");
dotenv.config({ path: require("path").join(__dirname, ".env"), override: true });
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const { createServer } = require("http");
const {
  randomUUID,
  randomBytes,
  createHmac,
  createHash,
  timingSafeEqual,
  scryptSync,
} = require("crypto");
const { mkdtemp, mkdir, writeFile, rm } = require("fs/promises");
const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");
const { tmpdir } = require("os");
const { Server } = require("socket.io");
const obj2gltf = require("obj2gltf");
let draco3d = null;
let stripeClient = null;
let openaiClient = null;
let sharpLib = null;
let openaiUploadHelpers = null;

const fetch = (...args) =>
  import("node-fetch").then(({ default: fetch }) => fetch(...args));
const { installSiteOpsFeature } = require("./site-ops-feature");
const { createCodesPlatform } = require("./codes-platform");
const { createSupabaseCodesStore } = require("./supabase-codes-store");
const { createRewardsEngine } = require("./rewards-engine");
const {
  createDiscordLinkCode,
  getDiscordLinkByAppUserId,
  getDiscordLinkByUserId,
  unlinkDiscordAccount,
} = require("./discord-tools-links");
const {
  assertDiscordBotEntitlementStoreWritable,
  claimDiscordServer,
  consumeDiscordServerUse,
  createServerClaimCode,
  expireDiscordBotLicense,
  getAccountOverviewPreference,
  getBotDashboard,
  getDiscordServerAccess,
  getDiscordServerCommandPolicy,
  getDiscordServerUsageSummary,
  getUnlimitedSubscription,
  getPurchasedUses,
  grantComplimentaryUnlimited,
  grantComplimentaryUses,
  grantAdminDiscordBotLicense,
  grantPurchasedUses,
  grantDiscordBotLicense,
  isUnlimitedActive,
  listDiscordBotLicenses,
  setAccountOverviewPreference,
  setUnlimitedSubscription,
  updateServerSettings,
  PAID_BOT_COMMAND_PLANS,
  getDiscordCommandRequiredPlan,
  meetsDiscordCommandPlan,
  setServerCommandEnabled,
  updateServerControls,
  syncDiscordServerChannels,
  setDiscordServerUsageCounter,
  resetMemberDailyUse,
  unclaimServer,
  verifyDiscordBotLicense,
} = require("./discord-bot-entitlements");

const app = express();
app.set("trust proxy", 1);
app.use(enforceWebsiteAccess);
app.use(applyPublicPrivacyResponse);
app.get(["/ai-ugc-studio", "/ai-ugc-studio.html", "/ai-ugc", "/ai-ugc.html"], (req, res) => {
  return res.redirect(302, "/ugc-ai" + (req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""));
});
app.get(["/ugc-ai", "/ugc-ai.html"], (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.sendFile(path.join(__dirname, "ugc-ai.html"));
});
app.get(["/ai-thumbnail-studio", "/ai-thumbnail-studio.html"], (req, res) => {
  return res.redirect(302, "/ai-media" + (req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""));
});
app.get(["/ai-media", "/ai-media.html"], (_req, res) => {
  // AI Media is the renamed public URL for the existing thumbnail studio.
  // Serve the same application directly so the new URL stays in the address bar.
  res.setHeader("Cache-Control", "no-store");
  return res.sendFile(path.join(__dirname, "ai-media", "index.html"));
});
app.get(["/ai-clothing-templates", "/ai-clothing-templates.html"], (req, res) => {
  return res.redirect(302, "/ai-clothing-studio" + (req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""));
});
app.get(["/thumbnail-ai", "/thumbnail-ai.html"], (req, res) => {
  return res.redirect(302, "/ai-media" + (req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : ""));
});
const httpServer = createServer(app);
const AUTH_COOKIE_NAME = "rblxtools_auth_token";
const RENEWAL_NOTICE_COOKIE_NAME = "rblxtools_renewal_notice";
const ROBLOSECURITY = process.env.ROBLOSECURITY;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;
const AUTH_USERS_TABLE = process.env.AUTH_USERS_TABLE || "member_accounts";
const AI_TOKEN_PURCHASES_TABLE = process.env.AI_TOKEN_PURCHASES_TABLE || "ai_token_purchases";
// LiteSpeed serves the site directory read-only. Keep small application state outside it.
// A prior lsnode instance can leave the shared folder owned by another service
// account after a restart. Probe it on startup and use a process-user scoped
// fallback only when the configured location is no longer writable.
function resolveWritableStateDirectory() {
  const configured = String(process.env.RBLXTOOLS_STATE_DIR || path.join(tmpdir(), "rblxtools-state")).trim();
  const candidates = [configured];
  const uid = typeof process.getuid === "function" ? process.getuid() : "runtime";
  const fallback = path.join(tmpdir(), `rblxtools-state-${uid}`);
  if (fallback !== configured) candidates.push(fallback);

  for (const directory of candidates) {
    try {
      fs.mkdirSync(directory, { recursive: true });
      const probePath = path.join(directory, `.rblxtools-write-probe-${process.pid}`);
      fs.writeFileSync(probePath, "ok", { encoding: "utf8", flag: "w" });
      fs.unlinkSync(probePath);
      return directory;
    } catch (error) {
      console.warn(`[state] ${directory} is not writable: ${error.message}`);
    }
  }

  // Preserve the original path in the final error so the server fails loudly
  // instead of silently accepting daily claims that cannot be saved.
  throw new Error(`RBLXTools state storage is not writable: ${configured}`);
}
const RBLXTOOLS_STATE_DIR = resolveWritableStateDirectory();
const MEMBER_REWARDS_PATH = path.join(RBLXTOOLS_STATE_DIR, "member-rewards.json");
const REWARDS_LEVELING_PATH = path.join(RBLXTOOLS_STATE_DIR, "rewards-leveling.json");
const REFERRAL_PROGRAM_PATH = path.join(RBLXTOOLS_STATE_DIR, "referral-program.json");
const GLOBAL_BOUNTY_PATH = path.join(RBLXTOOLS_STATE_DIR, "global-bounty.json");
const TOOL_ACTIVITY_FEED_PATH = path.join(RBLXTOOLS_STATE_DIR, "tool-activity-feed.json");
const TOOL_ACTIVITY_PREVIEW_DIR = path.join(RBLXTOOLS_STATE_DIR, "tool-activity-previews");
const TOOL_RUNTIME_ERROR_PATH = path.join(RBLXTOOLS_STATE_DIR, "tool-runtime-errors.json");
const REFERRAL_COMMISSION_RATE = 0.05;
const REFERRAL_PENDING_MS = 14 * 24 * 60 * 60 * 1000;
const REFERRAL_MINIMUM_PAYOUT_CENTS = 1000;
const AI_THUMBNAIL_HISTORY_TABLE = process.env.AI_THUMBNAIL_HISTORY_TABLE || "ai_thumbnail_history";
const ACCOUNT_TRANSACTIONS_TABLE = process.env.ACCOUNT_TRANSACTIONS_TABLE || "account_transactions";
const AI_THUMBNAIL_HISTORY_PATH = path.join(__dirname, "ai-thumbnail-history.json");
const MODERATION_ACTIONS_TABLE = process.env.MODERATION_ACTIONS_TABLE || "member_moderation_actions";
const DEVICE_LINKS_TABLE = process.env.DEVICE_LINKS_TABLE || "member_device_links";
const AUTH_JWT_SECRET = String(process.env.AUTH_JWT_SECRET || "");
const STRIPE_SECRET_KEY = String(process.env.STRIPE_SECRET_KEY || "");
const STRIPE_PUBLISHABLE_KEY = String(
  process.env.STRIPE_PUBLISHABLE_KEY ||
    process.env.STRIPE_PUBLISHABLE ||
    process.env.STRIPE_PUBLIC_KEY ||
    process.env.STRIPE_PUBLIC ||
    process.env.STRIPE_PK ||
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ||
    process.env.VITE_STRIPE_PUBLISHABLE_KEY ||
    ""
).trim();
const STRIPE_PRICE_ID = String(process.env.STRIPE_PRICE_ID || "");
const STRIPE_AFFILIATE_COUPON_ID = String(process.env.STRIPE_AFFILIATE_COUPON_ID || "iljKaXjU").trim();
const STRIPE_PRO_PRODUCT_ID = String(process.env.STRIPE_PRO_PRODUCT_ID || "prod_V9rw4G9vIzpnZb").trim();
const STRIPE_PRO_ANNUAL_PRICE_ID = String(process.env.STRIPE_PRO_ANNUAL_PRICE_ID || "price_1UGQLgGrZOEMBkuul0sUArQ9").trim();
const STRIPE_DISCORD_BOT_UNLIMITED_MONTHLY_PRICE_ID = String(process.env.STRIPE_DISCORD_BOT_UNLIMITED_MONTHLY_PRICE_ID || "price_1UB5KVGrZOEMBkuuQa6uAinu").trim();
const STRIPE_DISCORD_BOT_UNLIMITED_ANNUAL_PRICE_ID = "price_1UB5XiGrZOEMBkuuO9ptA9mB";
const STRIPE_DISCORD_BOT_UNLIMITED_PRICE_IDS = new Set([STRIPE_DISCORD_BOT_UNLIMITED_MONTHLY_PRICE_ID, STRIPE_DISCORD_BOT_UNLIMITED_ANNUAL_PRICE_ID].filter(Boolean));
const STRIPE_WEBHOOK_SECRET = String(process.env.STRIPE_WEBHOOK_SECRET || "");
// Stripe webhooks remain the source of truth. This small per-process window
// prevents every header/page refresh from doing a full Stripe subscription scan.
const STRIPE_MEMBERSHIP_REFRESH_WINDOW_MS = 60 * 1000;
const STRIPE_MEMBERSHIP_REFRESH_TIMEOUT_MS = 4500;
const stripeMembershipRefreshes = new Map();
const APP_BASE_URL = String(process.env.APP_BASE_URL || "https://www.rblxtools.net");
const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || "").trim();
function parseAdminAllowlistFrom(environment, ...environmentNames) {
  return new Set(environmentNames.flatMap((environmentName) => {
    const rawValue = String(environment?.[environmentName] || "").trim();
    if (!rawValue) return [];

    // Commas are the documented format. New lines and semicolons make an
    // edited .env equally safe, while a JSON array is convenient for managed
    // hosting panels. dotenv has already removed ordinary surrounding quotes.
    try {
      const parsed = JSON.parse(rawValue);
      if (Array.isArray(parsed)) return parsed;
    } catch (_error) {}
    return rawValue.split(/[;,\r\n]+/);
  }).map((value) => String(value || "").trim()).filter(Boolean));
}

function buildAdminAccessConfig(environment) {
  const generic = [...parseAdminAllowlistFrom(environment, "ADMIN_ALLOWLIST", "ADMIN_USERS")];
  return {
    userIds: new Set([...parseAdminAllowlistFrom(environment, "ADMIN_USER_IDS", "ADMIN_IDS"), ...generic.filter((value) => !String(value).includes("@"))]
      .map((value) => value.toLowerCase())),
    userEmails: new Set([...parseAdminAllowlistFrom(environment, "ADMIN_USER_EMAILS", "ADMIN_EMAILS", "ADMIN_USER_EMAIL", "ADMIN_EMAIL"), ...generic.filter((value) => String(value).includes("@"))]
      .map((value) => value.toLowerCase())),
    // Usernames are accepted only through their own explicit variable, never
    // by guessing that an ambiguous generic value is a username.
    usernames: new Set([...parseAdminAllowlistFrom(environment, "ADMIN_USERNAMES", "ADMIN_USER_NAMES")]
      .map((value) => value.toLowerCase())),
  };
}

function getRuntimeAdminAccessConfig() {
  const envPath = path.join(__dirname, ".env");
  try {
    return buildAdminAccessConfig(dotenv.parse(fs.readFileSync(envPath)));
  } catch (_error) {
    // Local development may intentionally use process environment variables
    // without a .env file. Production uses the file above as the sole source.
    return buildAdminAccessConfig(process.env);
  }
}
const DEFAULT_COMPLIMENTARY_PLUS_DAYS = 14;
const MAX_COMPLIMENTARY_PLUS_DAYS = 3650;
const REWARD_POINT_AWARDS = Object.freeze({ working_code: 20, expired_code_report: 3 });
const GIFT_CARD_VALUES = Object.freeze([5, 10, 25, 50, 100]);
const GIFT_CARD_BASE_POINTS = Object.freeze({ "Roblox Gift Card": 5500, "Amazon Gift Card": 6000, "Xbox Gift Card": 6000, "Microsoft Store Gift Card": 6000, "PlayStation Gift Card": 6000, "Steam Gift Card": 6000, "Apple Gift Card": 6000, "Google Play Gift Card": 6000 });
const OWNER_STRIPE_PIN = "0212";
const DISCORD_SUPPORT_WEBHOOK_URL = String(process.env.DISCORD_SUPPORT_WEBHOOK_URL || process.env.SUPPORT_DISCORD_WEBHOOK_URL || "").trim();
const SUPPORT_BOT_ENDPOINT = String(process.env.SUPPORT_BOT_ENDPOINT || "").trim();
const SUPPORT_BOT_SECRET = String(process.env.SUPPORT_BOT_SECRET || "").trim();
const DISCORD_TOOLS_SERVICE_SECRET = String(process.env.DISCORD_TOOLS_SERVICE_SECRET || "").trim();
const DISCORD_TOOLS_BOT_CLIENT_ID = String(process.env.RBLXTOOLS_TOOLS_DISCORD_CLIENT_ID || "").trim();
// Customer-server licenses must never be required in the public RBLXTools
// Discord server. Keep this separate from all deploy environment variables.
const OFFICIAL_DISCORD_GUILD_ID = "1273360593318838382";
const SUPPORT_STAFF_MENTION = String(process.env.SUPPORT_STAFF_MENTION || "").trim();
const OPENAI_API_KEY = String(process.env.OPENAI_API_KEY || "").trim();
// Keep the Meshy credential exclusively on the server. Never send it to a browser.
const MESHY_API_KEY = String(process.env.MESHY_API_KEY || "").trim();
const MESHY_API_BASE_URL = "https://api.meshy.ai/openapi";
const UGC_SOURCE_IMAGE_TTL_MS = 60 * 60 * 1000;
const ugcSourceImages = new Map();
// Keep member-owned generations outside the deploy checkout. A git update must
// never be able to replace the history file or the stored GLB files.
const RBLXTOOLS_RUNTIME_DATA_DIR = process.env.RBLXTOOLS_RUNTIME_DATA_DIR || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "ai-ugc");
const AI_UGC_HISTORY_PATH = process.env.AI_UGC_HISTORY_PATH || path.join(RBLXTOOLS_RUNTIME_DATA_DIR, "ai-ugc-history.json");
const AI_UGC_MODEL_DIR = process.env.AI_UGC_MODEL_DIR || path.join(RBLXTOOLS_RUNTIME_DATA_DIR, "ai-ugc-models");
const AI_UGC_COVER_DIR = process.env.AI_UGC_COVER_DIR || path.join(RBLXTOOLS_RUNTIME_DATA_DIR, "ai-ugc-covers");
const LEGACY_AI_UGC_HISTORY_PATH = path.join(__dirname, "ai-ugc-history.json");
const LEGACY_RUNTIME_AI_UGC_HISTORY_PATH = path.join(__dirname, ".rblxtools-runtime", "ai-ugc-history.json");
const LEGACY_RUNTIME_AI_UGC_MODEL_DIR = path.join(__dirname, ".rblxtools-runtime", "ai-ugc-models");
const AI_UGC_COMMUNITY_PATH = process.env.AI_UGC_COMMUNITY_PATH || path.join(RBLXTOOLS_RUNTIME_DATA_DIR, "ai-ugc-community.json");
const LEGACY_AI_UGC_COMMUNITY_FEEDBACK_PATH = path.join(__dirname, "ai-ugc-community-feedback.json");
const COMMUNITY_POSTS_PATH = process.env.COMMUNITY_POSTS_PATH || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "community-posts.json");
const LEGACY_COMMUNITY_POSTS_PATH = path.join(__dirname, "community-posts.json");
const COMMUNITY_NOTIFICATIONS_PATH = process.env.COMMUNITY_NOTIFICATIONS_PATH || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "community-notifications.json");
const COMMUNITY_PROFILES_PATH = process.env.COMMUNITY_PROFILES_PATH || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "community-profiles.json");
const MEMBER_PROFILE_COMMENTS_PATH = process.env.MEMBER_PROFILE_COMMENTS_PATH || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "member-profile-comments.json");
const MEMBER_PROFILE_REACTIONS_PATH = process.env.MEMBER_PROFILE_REACTIONS_PATH || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "member-profile-reactions.json");
const AI_TOKEN_PURCHASE_BONUSES_PATH = process.env.AI_TOKEN_PURCHASE_BONUSES_PATH || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "ai-token-purchase-bonuses.json");
const COMMUNITY_AVATAR_DIR = process.env.COMMUNITY_AVATAR_DIR || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "community-avatars");
const CODE_GUIDE_COVER_DIR = process.env.CODE_GUIDE_COVER_DIR || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "code-guide-covers");
const RBLXTOOLS_CODES_DATA_PATH = process.env.RBLXTOOLS_CODES_DATA_PATH || path.join(process.platform === "win32" ? __dirname : "/var/lib/rblxtools", "codes.json");
const fileCodesPlatform = createCodesPlatform({ dataPath: RBLXTOOLS_CODES_DATA_PATH });
const codesPlatform = createSupabaseCodesStore({
  fallback: fileCodesPlatform,
  request: supabaseRequest,
  isConfigured: () => Boolean(SUPABASE_URL && SUPABASE_KEY),
});
// Preview tasks are short-lived. Keep the paid generation settings here so a
// refinement cannot be requested for a different account or without textures.
const ugcGenerationCharges = new Map();
const ugcSubmissionLocks = new Set();
const ugcCommunityTipLocks = new Set();
const MAX_SUPPORT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_CHAT_TIMEOUT_SECONDS = 3650 * 24 * 60 * 60;
const AI_CLOTHING_OUTPUT_WIDTH = 585;
const AI_CLOTHING_OUTPUT_HEIGHT = 559;
const AI_CLOTHING_MODEL = "gpt-image-2";
const AI_CLOTHING_GENERATION_SIZE = "832x800";
const AI_THUMBNAIL_OUTPUT_WIDTH = 1280;
const AI_THUMBNAIL_OUTPUT_HEIGHT = 720;
const AI_THUMBNAIL_GENERATION_SIZE = "1536x1024";
const MAX_AI_THUMBNAIL_REFERENCE_IMAGES = 3;
const MAX_AI_THUMBNAIL_REFERENCE_BYTES = 2 * 1024 * 1024;
const MAX_AI_CLOTHING_REFERENCE_IMAGES = 3;
const AI_TOKEN_DEFAULT_BALANCE = 0;
const AI_THUMBNAIL_TOKEN_COST = 10;
const AI_THUMBNAIL_FREE_REFERENCES = 3;
const AI_THUMBNAIL_PRO_REFERENCES = 6;
const PLUS_MONTHLY_AI_TOKEN_CREDITS = 30;
const PLUS_ANNUAL_AI_TOKEN_CREDITS = 1000;
const PRO_MONTHLY_AI_TOKEN_CREDITS = 200;
const PRO_ANNUAL_AI_TOKEN_CREDITS = 2400;
const AI_TOKEN_PACKAGES = [
  { key: "20", title: "200 Tokens", tokens: 200, bonusTokens: 200, priceCents: 379, currency: "usd", productId: String(process.env.STRIPE_AI_TOKENS_PRODUCT_20 || "prod_V9siwVVdZ6u716").trim(), priceId: String(process.env.STRIPE_AI_TOKENS_PRICE_20 || "price_1U9YwwGrZOEMBkuuGypX9VtO").trim() },
  { key: "45", title: "450 Tokens", tokens: 450, bonusTokens: 100, priceCents: 599, currency: "usd", productId: String(process.env.STRIPE_AI_TOKENS_PRODUCT_45 || "prod_V9Y889mVAR74WR").trim() },
  { key: "130", title: "1,300 Tokens", tokens: 1300, bonusTokens: 100, priceCents: 1449, currency: "usd", productId: String(process.env.STRIPE_AI_TOKENS_PRODUCT_130 || "prod_V9YGsNXs9IXcrX").trim() },
  { key: "245", title: "2,450 Tokens", tokens: 2450, bonusTokens: 100, priceCents: 2499, currency: "usd", productId: String(process.env.STRIPE_AI_TOKENS_PRODUCT_245 || "prod_V9YK5x1FI50wj2").trim() },
  { key: "500", title: "5,000 Tokens", tokens: 5000, priceCents: 4799, currency: "usd", productId: String(process.env.STRIPE_AI_TOKENS_PRODUCT_500 || "prod_V9shFwrlWrEAqI").trim(), priceId: String(process.env.STRIPE_AI_TOKENS_PRICE_500 || "price_1U9YvtGrZOEMBkuuETfZlZaG").trim() },
];
const AI_SLEEVE_REFERENCE_PATHS = {
  long: path.join(__dirname, "assets", "ai-rig", "Long Sleeve Reference.png"),
  short: path.join(__dirname, "assets", "ai-rig", "Short Sleeve Reference.png"),
  sleeveless: path.join(__dirname, "assets", "ai-rig", "Sleeveless Reference.png"),
};
const AI_PANTS_REFERENCE_PATHS = {
  "30": path.join(__dirname, "assets", "ai-rig", "30%.png"),
  "80": path.join(__dirname, "assets", "ai-rig", "80%.png"),
  "100": path.join(__dirname, "assets", "ai-rig", "100%.png"),
};
const AUTH_JWT_TTL_DAYS = Math.max(
  1,
  Number.parseInt(process.env.AUTH_JWT_TTL_DAYS || "30", 10) || 30
);
const OPTIONAL_AUTH_USER_COLUMNS = new Set([
  "plus_active",
  "membership_source",
  "plus_days_total",
  "plus_expires_at",
  "plus_current_period_start_at",
  "plus_current_period_end_at",
  "stripe_days_total",
  "stripe_current_period_start_at",
  "stripe_current_period_end_at",
]);
const missingOptionalAuthUserColumns = new Set();
let dracoDecoderModulePromise = null;

try {
  draco3d = require("draco3d");
} catch (_error) {
  draco3d = null;
}

try {
  if (STRIPE_SECRET_KEY) {
    stripeClient = require("stripe")(STRIPE_SECRET_KEY);
  }
} catch (_error) {
  stripeClient = null;
}

function getOpenAIClient() {
  if (openaiClient) return openaiClient;
  const OpenAI = require("openai");
  openaiClient = new OpenAI({ apiKey: OPENAI_API_KEY });
  return openaiClient;
}

function assertMeshyConfigured() {
  if (!MESHY_API_KEY) {
    const error = new Error("AI UGC Studio is not configured. Add MESHY_API_KEY to the server environment.");
    error.statusCode = 503;
    throw error;
  }
}

function cleanMeshyTaskId(value) {
  const taskId = String(value || "").trim();
  if (!/^[a-zA-Z0-9-]{8,120}$/.test(taskId)) {
    const error = new Error("That Meshy task ID is not valid.");
    error.statusCode = 400;
    throw error;
  }
  return taskId;
}

function getUGCGenerationTokenCost({ assetType, inputMode, withTexture, multiView = false, textureResolution }) {
  const meshCredits = inputMode === "image" && assetType === "ugc" && !multiView ? 5 : 20;
  return meshCredits * 3 + (inputMode === "image" && withTexture ? getUGCTextureTokenCost(textureResolution) : 0);
}

function getUGCTextureAccessError(resolution, membership) {
  const plan = membership?.premiumActive ? String(membership.plan).toLowerCase() : "";
  if (resolution === "4k" && !["plus", "pro"].includes(plan)) return "4K textures require RBLXTools Plus or Pro.";
  if (resolution === "8k" && plan !== "pro") return "8K textures require RBLXTools Pro.";
  return null;
}

function getUGCTextureTokenCost(textureResolution) {
  return (textureResolution === "8k" ? 15 : 10) * 3;
}

async function restoreAITokens(userId, amount) {
  const latestUser = await getAuthUserById(userId).catch(() => null);
  return updateAuthUserFields(userId, {
    ai_token_balance: getAITokenBalance(latestUser) + Math.max(0, Number.parseInt(amount, 10) || 0),
  });
}

async function requestMeshy(pathname, options = {}) {
  assertMeshyConfigured();
  const response = await fetch(MESHY_API_BASE_URL + pathname, {
    method: options.method || "GET",
    headers: {
      Authorization: "Bearer " + MESHY_API_KEY,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(
      (payload && (payload.message || payload.error?.message || payload.error)) ||
      "The 3D generation service could not process this request."
    );
    error.statusCode = response.status === 401 || response.status === 403 ? 502 : response.status;
    throw error;
  }
  return payload || {};
}

function getLargestMeshTriangleCount(document) {
  let largestMeshTriangles = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    let meshTriangles = 0;
    for (const primitive of mesh.listPrimitives()) {
      const indices = primitive.getIndices();
      const positions = primitive.getAttribute("POSITION");
      const pointCount = indices ? indices.getCount() : positions ? positions.getCount() : 0;
      meshTriangles += Math.floor(pointCount / 3);
    }
    largestMeshTriangles = Math.max(largestMeshTriangles, meshTriangles);
  }
  return largestMeshTriangles;
}

async function prepareRobloxGLBDownload(glbBuffer, maxTriangles, maxTextureSize) {
  const { NodeIO } = require("@gltf-transform/core");
  const { EXTMeshoptCompression, KHRDracoMeshCompression } = require("@gltf-transform/extensions");
  const { simplify } = require("@gltf-transform/functions");
  const { MeshoptDecoder, MeshoptSimplifier } = require("meshoptimizer");
  const draco3d = require("draco3d");
  await MeshoptDecoder.ready;
  // Decode Meshy's compression extensions before writing a plain GLB. The
  // previous bare NodeIO left some older saved models with unsupported
  // compressed geometry, which caused the browser viewport to stay blank.
  const io = new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRDracoMeshCompression])
    .registerDependencies({
      "meshopt.decoder": MeshoptDecoder,
      "draco3d.decoder": await draco3d.createDecoderModule(),
    });
  const document = await io.readBinary(glbBuffer);
  let largestMeshTriangles = getLargestMeshTriangleCount(document);
  if (largestMeshTriangles > maxTriangles) {
    // Meshy can finish slightly above its requested target. Reduce the GLB here
    // so the exported file always meets the exact Roblox/slider triangle ceiling.
    for (let attempt = 0; largestMeshTriangles > maxTriangles && attempt < 3; attempt += 1) {
      const ratio = Math.max(0.01, Math.min(0.98, (maxTriangles / largestMeshTriangles) * 0.96));
      await document.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02 }));
      largestMeshTriangles = getLargestMeshTriangleCount(document);
    }
    if (largestMeshTriangles > maxTriangles) {
      const error = new Error(`This model could not be reduced below the ${maxTriangles.toLocaleString()} triangle limit.`);
      error.statusCode = 422;
      throw error;
    }
  }
  const sharp = getSharp();
  for (const texture of document.getRoot().listTextures()) {
    const image = texture.getImage();
    if (!image) continue;
    const metadata = await sharp(image).metadata();
    if ((metadata.width || 0) <= maxTextureSize && (metadata.height || 0) <= maxTextureSize) continue;
    const resized = await sharp(image)
      .resize({ width: maxTextureSize, height: maxTextureSize, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    texture.setImage(resized).setMimeType("image/png");
  }
  return { buffer: Buffer.from(await io.writeBinary(document)), largestMeshTriangles };
}

function isGLBBinary(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 12 && buffer.toString("utf8", 0, 4) === "glTF";
}

function assertGLBBinary(buffer, message = "The finished model was not a valid GLB file.") {
  if (isGLBBinary(buffer)) return;
  const error = new Error(message);
  error.statusCode = 502;
  throw error;
}

async function storeUGCSourceImage(dataUrl) {
  const match = String(dataUrl || "").trim().match(/^data:(image\/(?:png|jpeg));base64,([a-z0-9+/=]+)$/i);
  if (!match) {
    const error = new Error("Upload a PNG or JPG image.");
    error.statusCode = 400;
    throw error;
  }
  let buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 20 * 1024 * 1024) {
    const error = new Error("The UGC reference image must be 20 MB or smaller.");
    error.statusCode = 400;
    throw error;
  }
  const type = match[1].toLowerCase();
  const id = randomUUID();
  const expiresAt = Date.now() + UGC_SOURCE_IMAGE_TTL_MS;
  ugcSourceImages.set(id, { buffer, type, expiresAt });
  for (const [key, entry] of ugcSourceImages) {
    if (!entry || Number(entry.expiresAt || 0) <= Date.now()) ugcSourceImages.delete(key);
  }
  return `${APP_BASE_URL}/ai/ugc/source/${encodeURIComponent(id)}`;
}

function getOpenAIUploadHelpers() {
  if (openaiUploadHelpers) return openaiUploadHelpers;
  openaiUploadHelpers = require("openai/uploads");
  return openaiUploadHelpers;
}

function getSharp() {
  if (sharpLib) return sharpLib;
  sharpLib = require("sharp");
  return sharpLib;
}

function isAIClothingConfigured() {
  return Boolean(OPENAI_API_KEY);
}

function assertAIClothingConfigured() {
  if (!isAIClothingConfigured()) {
    const error = new Error("AI clothing generation is not configured yet.");
    error.statusCode = 500;
    throw error;
  }
}

function normalizeAIClothingGarmentType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (
    normalized === "pants" ||
    normalized === "full_outfit" ||
    normalized === "matching_shirts" ||
    normalized === "matching_pants" ||
    normalized === "matching_outfits"
  ) {
    return normalized;
  }
  return "shirt";
}

function normalizeAIClothingGender(value) {
  return String(value || "").trim().toLowerCase() === "female" ? "female" : "male";
}

function getAIBaseTemplateType(garmentType) {
  return normalizeAIClothingGarmentType(garmentType) === "pants" ? "pants" : "shirt";
}

function cleanAIClothingText(value, maxLength = 1200) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

async function buildAIClothingReferenceMask({ blankTemplateBuffer, referenceTemplateBuffer }) {
  const sharp = getSharp();
  const resizeOptions = {
    fit: "fill",
    kernel: "nearest",
  };
  const [blank, reference] = await Promise.all([
    sharp(blankTemplateBuffer)
      .resize(AI_CLOTHING_OUTPUT_WIDTH, AI_CLOTHING_OUTPUT_HEIGHT, resizeOptions)
      .ensureAlpha()
      .raw()
      .toBuffer(),
    sharp(referenceTemplateBuffer)
      .resize(AI_CLOTHING_OUTPUT_WIDTH, AI_CLOTHING_OUTPUT_HEIGHT, resizeOptions)
      .ensureAlpha()
      .raw()
      .toBuffer(),
  ]);
  const alpha = Buffer.alloc(AI_CLOTHING_OUTPUT_WIDTH * AI_CLOTHING_OUTPUT_HEIGHT);

  for (let pixel = 0; pixel < alpha.length; pixel += 1) {
    const offset = pixel * 4;
    const blankIsPanel = blank[offset] > 245 && blank[offset + 1] > 245 && blank[offset + 2] > 245;
    const referenceIsPink = reference[offset] > 220 && reference[offset + 1] < 120 && reference[offset + 2] > 180;
    alpha[pixel] = blankIsPanel && !referenceIsPink ? 255 : 0;
  }

  return alpha;
}

async function buildAIClothingCleanGuide({ referenceTemplateBuffer, mask }) {
  const width = AI_CLOTHING_OUTPUT_WIDTH;
  const height = AI_CLOTHING_OUTPUT_HEIGHT;
  const total = width * height;
  const referencePixels = await getSharp()(referenceTemplateBuffer)
    .resize(width, height, { fit: "fill", kernel: "nearest" })
    .ensureAlpha()
    .raw()
    .toBuffer();
  const guidePixels = Buffer.alloc(total * 4);
  const visited = new Uint8Array(total);

  const neighbours = (pixel, visit) => {
    const x = pixel % width;
    if (x > 0) visit(pixel - 1);
    if (x < width - 1) visit(pixel + 1);
    if (pixel >= width) visit(pixel - width);
    if (pixel < total - width) visit(pixel + width);
  };

  for (let start = 0; start < total; start += 1) {
    if (mask[start] !== 255 || visited[start]) continue;
    const component = [];
    const queue = [start];
    const colors = new Map();
    visited[start] = 1;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const pixel = queue[cursor];
      const offset = pixel * 4;
      component.push(pixel);
      const red = referencePixels[offset];
      const green = referencePixels[offset + 1];
      const blue = referencePixels[offset + 2];
      const isWhiteGuideMark = red > 235 && green > 235 && blue > 235;
      const isDarkGuideMark = red < 45 && green < 45 && blue < 45;
      if (!isWhiteGuideMark && !isDarkGuideMark) {
        const key = `${red},${green},${blue}`;
        colors.set(key, (colors.get(key) || 0) + 1);
      }
      neighbours(pixel, (next) => {
        if (mask[next] !== 255 || visited[next]) return;
        visited[next] = 1;
        queue.push(next);
      });
    }
    let selectedColor = "70,150,220";
    let selectedCount = -1;
    colors.forEach((count, color) => {
      if (count > selectedCount) {
        selectedColor = color;
        selectedCount = count;
      }
    });
    const [red, green, blue] = selectedColor.split(",").map(Number);
    component.forEach((pixel) => {
      const offset = pixel * 4;
      guidePixels[offset] = red;
      guidePixels[offset + 1] = green;
      guidePixels[offset + 2] = blue;
      guidePixels[offset + 3] = 255;
    });
  }

  return getSharp()(guidePixels, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();
}

function removeAIClothingWhiteArtifacts(pixels, mask, preserveWhite) {
  if (preserveWhite) return pixels;
  const width = AI_CLOTHING_OUTPUT_WIDTH;
  const height = AI_CLOTHING_OUTPUT_HEIGHT;
  const total = width * height;
  const white = new Uint8Array(total);
  const repair = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const neighbours = (pixel, visit) => {
    const x = pixel % width;
    if (x > 0) visit(pixel - 1);
    if (x < width - 1) visit(pixel + 1);
    if (pixel >= width) visit(pixel - width);
    if (pixel < total - width) visit(pixel + width);
  };

  for (let pixel = 0; pixel < total; pixel += 1) {
    const offset = pixel * 4;
    white[pixel] = mask[pixel] === 255
      && pixels[offset + 3] > 8
      && pixels[offset] > 238
      && pixels[offset + 1] > 238
      && pixels[offset + 2] > 238 ? 1 : 0;
  }

  for (let start = 0; start < total; start += 1) {
    if (!white[start] || visited[start]) continue;
    const component = [];
    const queue = [start];
    visited[start] = 1;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const pixel = queue[cursor];
      component.push(pixel);
      neighbours(pixel, (next) => {
        if (!white[next] || visited[next]) return;
        visited[next] = 1;
        queue.push(next);
      });
    }
    if (component.length >= 48) component.forEach((pixel) => { repair[pixel] = 1; });
  }

  if (!repair.some(Boolean)) return pixels;
  const source = new Int32Array(total);
  source.fill(-1);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  let fallback = -1;
  for (let pixel = 0; pixel < total; pixel += 1) {
    if (mask[pixel] !== 255 || white[pixel]) continue;
    source[pixel] = pixel;
    queue[tail++] = pixel;
    if (fallback < 0) fallback = pixel;
  }
  while (head < tail) {
    const pixel = queue[head++];
    neighbours(pixel, (next) => {
      if (mask[next] !== 255 || source[next] >= 0) return;
      source[next] = source[pixel];
      queue[tail++] = next;
    });
  }
  for (let pixel = 0; pixel < total; pixel += 1) {
    if (!repair[pixel]) continue;
    const nearest = source[pixel] >= 0 ? source[pixel] : fallback;
    if (nearest < 0) continue;
    const target = pixel * 4;
    const origin = nearest * 4;
    pixels[target] = pixels[origin];
    pixels[target + 1] = pixels[origin + 1];
    pixels[target + 2] = pixels[origin + 2];
  }
  return pixels;
}

function assertAIThumbnailConfigured() {
  if (!OPENAI_API_KEY) {
    const error = new Error("AI thumbnail generation is not configured yet.");
    error.statusCode = 500;
    throw error;
  }
}

function cleanAIThumbnailText(value, maxLength = 240) {
  return String(value || "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function parseAIReferenceImages(rawReferences, maxReferences = AI_THUMBNAIL_FREE_REFERENCES, namePrefix = "reference") {
  if (!Array.isArray(rawReferences)) return [];
  if (rawReferences.length > maxReferences) {
    const error = new Error(`Use up to ${maxReferences} reference images.`);
    error.statusCode = 400;
    throw error;
  }
  return rawReferences.map((rawReference, index) => {
    const dataUrl = String(rawReference || "").trim();
    const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i);
    if (!match) {
      const error = new Error(`Reference image ${index + 1} must be a PNG, JPG, or WebP image.`);
      error.statusCode = 400;
      throw error;
    }
    const buffer = Buffer.from(match[2], "base64");
    if (!buffer.length || buffer.length > MAX_AI_THUMBNAIL_REFERENCE_BYTES) {
      const error = new Error(`Each reference image must be ${MAX_AI_THUMBNAIL_REFERENCE_BYTES / (1024 * 1024)} MB or smaller.`);
      error.statusCode = 400;
      throw error;
    }
    const extension = match[1].toLowerCase() === "image/png" ? "png" : match[1].toLowerCase() === "image/webp" ? "webp" : "jpg";
    return { buffer, type: match[1].toLowerCase(), name: `${namePrefix}-${index + 1}.${extension}` };
  });
}

async function generateAIThumbnail(payload) {
  assertAIThumbnailConfigured();
  const prompt = cleanAIThumbnailText(payload.prompt, 2000);
  if (!prompt) {
    const error = new Error("Tell us what you want in the thumbnail first.");
    error.statusCode = 400;
    throw error;
  }
  const isPro = Boolean(payload.isPro);
  const references = parseAIReferenceImages(
    payload.references,
    isPro ? AI_THUMBNAIL_PRO_REFERENCES : AI_THUMBNAIL_FREE_REFERENCES,
    "thumbnail-reference"
  );
  const aspectRatio = isPro ? String(payload.aspectRatio || "16:9") : "16:9";
  const outputQuality = isPro ? String(payload.outputQuality || "standard") : "standard";
  const aspectConfig = {
    "16:9": { generationSize: "1536x1024", width: outputQuality === "1080p" ? 1920 : 1280, height: outputQuality === "1080p" ? 1080 : 720 },
    "1:1": { generationSize: "1024x1024", width: outputQuality === "1080p" ? 1080 : 1024, height: outputQuality === "1080p" ? 1080 : 1024 },
    "9:16": { generationSize: "1024x1536", width: outputQuality === "1080p" ? 1080 : 720, height: outputQuality === "1080p" ? 1920 : 1280 },
    "4:5": { generationSize: "1024x1536", width: outputQuality === "1080p" ? 1080 : 864, height: outputQuality === "1080p" ? 1350 : 1080 },
  }[aspectRatio] || null;
  if (!aspectConfig) {
    const error = new Error("Choose a supported thumbnail aspect ratio.");
    error.statusCode = 400;
    throw error;
  }
  let generation;
  if (references.length) {
    const { toFile } = getOpenAIUploadHelpers();
    const uploads = await Promise.all(references.map((reference) => toFile(
      Readable.from([reference.buffer]),
      reference.name,
      { type: reference.type }
    )));
    generation = await getOpenAIClient().images.edit({
      model: AI_CLOTHING_MODEL,
      image: uploads,
      prompt,
      size: aspectConfig.generationSize,
    });
  } else {
    generation = await getOpenAIClient().images.generate({
      model: AI_CLOTHING_MODEL,
      prompt,
      size: aspectConfig.generationSize,
    });
  }
  const generatedBase64 = generation?.data?.[0]?.b64_json || "";
  if (!generatedBase64) {
    const error = new Error("OpenAI did not return a thumbnail image.");
    error.statusCode = 502;
    throw error;
  }
  const sharp = getSharp();
  const outputBuffer = await sharp(Buffer.from(generatedBase64, "base64"))
    .resize(aspectConfig.width, aspectConfig.height, {
      fit: "cover",
      position: "centre",
    })
    .png()
    .toBuffer();
  return {
    outputBuffer,
    outputBase64: outputBuffer.toString("base64"),
    outputMime: "image/png",
    outputWidth: aspectConfig.width,
    outputHeight: aspectConfig.height,
    model: AI_CLOTHING_MODEL,
    promptPreview: prompt,
  };
}

function buildAIThumbnailHistoryRecord(row) {
  if (!row || typeof row !== "object") return null;
  return {
    id: String(row.id || ""),
    prompt: String(row.prompt || ""),
    references: Array.isArray(row.reference_images) ? row.reference_images : [],
    imageDataUrl: String(row.image_data_url || ""),
    downloadFileName: String(row.download_filename || "rblxtools-ai-thumbnail.png"),
    feedback: ["like", "dislike"].includes(String(row.feedback || "")) ? String(row.feedback) : "",
    createdAt: row.created_at || null,
  };
}

function pruneAIThumbnailHistory(items) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => item?.id)
    .sort((left, right) => Date.parse(String(right.createdAt || 0)) - Date.parse(String(left.createdAt || 0)))
    .slice(0, 50);
}

function readPersistentAIThumbnailHistory() {
  try {
    if (!fs.existsSync(AI_THUMBNAIL_HISTORY_PATH)) return { users: {} };
    const payload = JSON.parse(fs.readFileSync(AI_THUMBNAIL_HISTORY_PATH, "utf8"));
    const users = payload && typeof payload.users === "object" && payload.users ? payload.users : {};
    let changed = false;
    Object.keys(users).forEach((userId) => {
      const pruned = pruneAIThumbnailHistory(users[userId]);
      if (pruned.length !== (Array.isArray(users[userId]) ? users[userId].length : 0)) changed = true;
      users[userId] = pruned;
    });
    const result = { users };
    if (changed) fs.writeFileSync(AI_THUMBNAIL_HISTORY_PATH, JSON.stringify(result) + "\n", "utf8");
    return result;
  } catch (error) {
    console.error("[AI THUMBNAIL HISTORY] Could not read local backup:", error.message);
    return { users: {} };
  }
}

function writePersistentAIThumbnailHistory(payload) {
  try {
    fs.writeFileSync(AI_THUMBNAIL_HISTORY_PATH, JSON.stringify(payload) + "\n", "utf8");
  } catch (error) {
    console.error("[AI THUMBNAIL HISTORY] Could not write local backup:", error.message);
  }
}

function getPersistentAIThumbnailHistory(userId) {
  const payload = readPersistentAIThumbnailHistory();
  return pruneAIThumbnailHistory(payload.users[String(userId)] || []);
}

function savePersistentAIThumbnailHistory(userId, item) {
  if (!item?.id) return;
  const payload = readPersistentAIThumbnailHistory();
  const key = String(userId);
  const previous = Array.isArray(payload.users[key]) ? payload.users[key] : [];
  payload.users[key] = pruneAIThumbnailHistory([item, ...previous.filter((entry) => String(entry?.id) !== String(item.id))]);
  writePersistentAIThumbnailHistory(payload);
}

function updatePersistentAIThumbnailHistory(userId, historyId, updates) {
  const payload = readPersistentAIThumbnailHistory();
  const key = String(userId);
  const previous = Array.isArray(payload.users[key]) ? payload.users[key] : [];
  payload.users[key] = previous.map((item) => String(item?.id) === String(historyId) ? { ...item, ...updates } : item);
  writePersistentAIThumbnailHistory(payload);
}

function deletePersistentAIThumbnailHistory(userId, historyId) {
  const payload = readPersistentAIThumbnailHistory();
  const key = String(userId);
  payload.users[key] = (Array.isArray(payload.users[key]) ? payload.users[key] : [])
    .filter((item) => String(item?.id) !== String(historyId));
  writePersistentAIThumbnailHistory(payload);
}

async function saveAIThumbnailHistory(userId, payload) {
  const fallback = {
    id: `local-${randomUUID()}`,
    prompt: cleanAIThumbnailText(payload.prompt, 2000),
    references: Array.isArray(payload.references) ? payload.references : [],
    imageDataUrl: String(payload.imageDataUrl || ""),
    downloadFileName: cleanAIThumbnailText(payload.downloadFileName, 180) || "rblxtools-ai-thumbnail.png",
    feedback: "",
    createdAt: new Date().toISOString(),
  };
  let item = fallback;
  try {
    const rows = await supabaseRequest(buildTablePath(AI_THUMBNAIL_HISTORY_TABLE), {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        user_id: userId,
        prompt: fallback.prompt,
        reference_images: fallback.references,
        image_data_url: fallback.imageDataUrl,
        download_filename: fallback.downloadFileName,
      }),
    });
    const saved = Array.isArray(rows) ? buildAIThumbnailHistoryRecord(rows[0]) : null;
    if (saved) item = saved;
  } catch (error) {
    console.warn("Could not save AI thumbnail history to Supabase; using local backup:", error.message);
  }
  savePersistentAIThumbnailHistory(userId, item);
  return item;
}

function isSavedUGC(item) {
  return Boolean(item.storedGlb || !item.status || item.status === "SUCCEEDED");
}

function pruneAIUGCHistory(items) {
  const unique = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item?.id || ["FAILED", "CANCELED", "CANCELLED"].includes(item.status)) continue;
    const old = unique.get(String(item.id));
    if (!old || (!isSavedUGC(old) && isSavedUGC(item))) unique.set(String(item.id), item);
  }
  let saved = 0;
  let pending = 0;
  return [...unique.values()]
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
    .filter((item) => isSavedUGC(item) ? ++saved <= 18 : ++pending <= 18);
}

function visibleUGCHistory(items, limit) {
  return pruneAIUGCHistory(items).filter((item) => isSavedUGC(item) && !(item.hiddenThrough >= limit)).slice(0, limit);
}

function ensureAIUGCHistoryDirectory() {
  fs.mkdirSync(path.dirname(AI_UGC_HISTORY_PATH), { recursive: true });
  if (!fs.existsSync(AI_UGC_HISTORY_PATH)) {
    const legacyPath = [LEGACY_RUNTIME_AI_UGC_HISTORY_PATH, LEGACY_AI_UGC_HISTORY_PATH]
      .find((candidate) => candidate !== AI_UGC_HISTORY_PATH && fs.existsSync(candidate));
    if (legacyPath) fs.copyFileSync(legacyPath, AI_UGC_HISTORY_PATH);
  }
  if (!fs.existsSync(AI_UGC_HISTORY_PATH)) {
    try { fs.writeFileSync(AI_UGC_HISTORY_PATH, '{"users":{}}\n', { encoding: "utf8", flag: "wx" }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
}

// Initialize the persistent store during boot so a fresh VPS has a visible,
// writable history file before the first generation completes.
try { ensureAIUGCHistoryDirectory(); }
catch (error) { console.error("[AI UGC HISTORY] Could not initialize persistent store:", error.message); }

// One private experience response per member and task, independent of public votes.
function recordUGCExperience(responses, userId, item, updatedAt = null) {
  const feedback = ["like", "dislike"].includes(item?.feedback) ? item.feedback : "";
  const rating = Math.max(0, Math.min(5, Number.parseInt(item?.rating, 10) || 0));
  if (!item?.id || (!rating && !feedback)) return;
  const key = JSON.stringify([String(userId), String(item.id)]);
  if (!updatedAt && responses[key]) return;
  responses[key] = {
    id: String(item.id), creatorId: String(userId),
    creatorName: cleanText(item.creatorName || "RBLXTools member", 80),
    assetType: item.assetType === "game" ? "game" : "ugc",
    inputMode: item.taskType === "multi" ? "multi" : item.inputMode === "image" ? "image" : "text",
    createdAt: item.createdAt || null, updatedAt, feedback, rating
  };
}

function readPersistentAIUGCHistory({ archive = true } = {}) {
  try {
    ensureAIUGCHistoryDirectory();
    if (!fs.existsSync(AI_UGC_HISTORY_PATH)) return { users: {} };
    const payload = JSON.parse(fs.readFileSync(AI_UGC_HISTORY_PATH, "utf8"));
    const users = payload && typeof payload.users === "object" && payload.users ? payload.users : {};
    const experiences = payload.experiences || {};
    Object.keys(users).forEach((userId) => {
      // Capture older ratings before history limits or deletion remove the model.
      for (const item of Array.isArray(users[userId]) ? users[userId] : []) {
        recordUGCExperience(experiences, userId, item);
      }
      if (archive) archiveAIUGCCommunityAssets(userId, users[userId]);
      users[userId] = pruneAIUGCHistory(users[userId]);
    });
    return { users, experiences, removed: payload.removed || {} };
  } catch (error) {
    console.error("[AI UGC HISTORY] Could not read local backup:", error.message);
    return { users: {} };
  }
}

function writePersistentAIUGCHistory(payload) {
  ensureAIUGCHistoryDirectory();
  const tempPath = `${AI_UGC_HISTORY_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(payload) + "\n", "utf8");
  fs.renameSync(tempPath, AI_UGC_HISTORY_PATH);
}

function getPersistentAIUGCHistory(userId) {
  return pruneAIUGCHistory(readPersistentAIUGCHistory().users[String(userId)] || []);
}

function savePersistentAIUGCHistory(userId, item) {
  const payload = readPersistentAIUGCHistory();
  // A late poll, details save or feedback request must not restore a deleted model.
  if (payload.removed?.[JSON.stringify([String(userId), String(item.id)])]) {
    throw Object.assign(new Error("This generation was removed from saved history."), { statusCode: 410 });
  }
  const key = String(userId);
  const previous = Array.isArray(payload.users[key]) ? payload.users[key] : [];
  const existing = previous.find((entry) => String(entry?.id) === String(item.id));
  if (existing) {
    item.createdAt = existing.createdAt || item.createdAt;
    item.hiddenThrough = existing.hiddenThrough;
    item.generationFingerprint ||= existing.generationFingerprint;
    if (existing.batchId) {
      item.batchId = existing.batchId;
      item.batchIndex = existing.batchIndex;
    }
    item.feedback = existing.feedback || "";
    item.rating = Number(existing.rating || 0);
  }
  archiveAIUGCCommunityAsset(userId, item);
  payload.users[key] = pruneAIUGCHistory([item, ...previous.filter((entry) => String(entry?.id) !== String(item.id))]);
  writePersistentAIUGCHistory(payload);
}

function updatePersistentAIUGCHistory(userId, taskId, updates) {
  const payload = readPersistentAIUGCHistory();
  const key = String(userId);
  const previous = Array.isArray(payload.users[key]) ? payload.users[key] : [];
  payload.users[key] = previous.map((item) => String(item?.id) === String(taskId) ? { ...item, ...updates } : item);
  const updatedItem = payload.users[key].find((item) => String(item?.id) === String(taskId));
  if (updatedItem && (updates.feedback || updates.rating)) {
    recordUGCExperience(payload.experiences, userId, updatedItem, new Date().toISOString());
  }
  archiveAIUGCCommunityAsset(userId, updatedItem);
  writePersistentAIUGCHistory(payload);
}

function getStoredAIUGCModelPath(userId, taskId) {
  const safeUserId = String(userId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeTaskId = String(taskId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(AI_UGC_MODEL_DIR, safeUserId, `${safeTaskId}.glb`);
}

function getStoredAIUGCPreviewPath(userId, taskId) {
  const safeUserId = String(userId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeTaskId = String(taskId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  // v3 invalidates cached previews created before the current decode-and-write
  // path. Some of those files had a valid GLB header but unsupported compressed
  // geometry, so Three.js showed an empty viewport even though generation worked.
  return path.join(AI_UGC_MODEL_DIR, safeUserId, `${safeTaskId}.preview-v3.glb`);
}

function getStoredAIUGCCoverPath(userId, taskId) {
  const safeUserId = String(userId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeTaskId = String(taskId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(AI_UGC_COVER_DIR, safeUserId, `${safeTaskId}.cover`);
}

function inferAIUGCCoverMimeType(buffer, fallback = "") {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return "";
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp" && buffer.subarray(8, 12).toString("ascii").includes("avif")) return "image/avif";
  return /^image\//i.test(String(fallback || "")) ? String(fallback).split(";")[0].trim() : "";
}

function readStoredAIUGCCover(userId, taskId) {
  try {
    const filePath = getStoredAIUGCCoverPath(userId, taskId);
    const buffer = fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
    const contentType = inferAIUGCCoverMimeType(buffer);
    return contentType ? { buffer, contentType } : null;
  } catch (_error) { return null; }
}

function storeAIUGCCover(userId, taskId, buffer) {
  const contentType = inferAIUGCCoverMimeType(buffer);
  if (!contentType || !buffer.length || buffer.length > 12 * 1024 * 1024) return null;
  const filePath = getStoredAIUGCCoverPath(userId, taskId);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, buffer);
  fs.renameSync(tempPath, filePath);
  return { buffer, contentType };
}

async function fetchAIUGCCover(url) {
  if (!/^https?:\/\//i.test(String(url || ""))) return null;
  try {
    const response = await fetch(url, { headers: { Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8" } });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    const contentType = inferAIUGCCoverMimeType(buffer, response.headers.get("content-type") || "");
    return contentType && buffer.length <= 12 * 1024 * 1024 ? { buffer, contentType } : null;
  } catch (_error) { return null; }
}

function ensureAIUGCModelDirectory() {
  if (!fs.existsSync(AI_UGC_MODEL_DIR) && AI_UGC_MODEL_DIR !== LEGACY_RUNTIME_AI_UGC_MODEL_DIR && fs.existsSync(LEGACY_RUNTIME_AI_UGC_MODEL_DIR)) {
    fs.cpSync(LEGACY_RUNTIME_AI_UGC_MODEL_DIR, AI_UGC_MODEL_DIR, { recursive: true, force: false });
  }
  fs.mkdirSync(AI_UGC_MODEL_DIR, { recursive: true });
}

function readStoredAIUGCModel(userId, taskId) {
  try {
    ensureAIUGCModelDirectory();
    const filePath = getStoredAIUGCModelPath(userId, taskId);
    return fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
  } catch (_error) { return null; }
}

function readValidStoredAIUGCModel(userId, taskId) {
  const modelBuffer = readStoredAIUGCModel(userId, taskId);
  return isGLBBinary(modelBuffer) ? modelBuffer : null;
}

function readValidStoredAIUGCPreview(userId, taskId) {
  try {
    ensureAIUGCModelDirectory();
    const previewPath = getStoredAIUGCPreviewPath(userId, taskId);
    const previewBuffer = fs.existsSync(previewPath) ? fs.readFileSync(previewPath) : null;
    return isGLBBinary(previewBuffer) ? previewBuffer : null;
  } catch (_error) { return null; }
}

async function storeAIUGCModel(userId, taskId, modelUrl) {
  ensureAIUGCModelDirectory();
  const filePath = getStoredAIUGCModelPath(userId, taskId);
  if (fs.existsSync(filePath) && isGLBBinary(fs.readFileSync(filePath))) return true;
  if (!/^https:\/\//i.test(String(modelUrl || ""))) return false;
  const response = await fetch(modelUrl);
  if (!response.ok) throw new Error("Could not store the finished GLB.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > 100 * 1024 * 1024) throw new Error("The finished GLB is too large to store.");
  assertGLBBinary(buffer, "The 3D generation service returned a model file Roblox could not read.");
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, buffer);
  fs.renameSync(tempPath, filePath);
  return true;
}

function deletePersistentAIUGCHistory(userId, taskId, options = {}) {
  const payload = readPersistentAIUGCHistory();
  const key = String(userId);
  const previous = Array.isArray(payload.users[key]) ? payload.users[key] : [];
  if (!previous.some((item) => String(item.id) === String(taskId))) return;
  payload.removed[JSON.stringify([key, String(taskId)])] = true;
  // A deletion opens a slot instead of pulling an older overflow model into it.
  // Retain those older models for members who later increase their capacity.
  const limit = options.historyLimit || 18;
  const visible = visibleUGCHistory(previous, limit);
  if (visible.some((item) => item.id === taskId)) {
    for (const item of previous) {
      if (isSavedUGC(item) && !visible.includes(item)) item.hiddenThrough = Math.max(item.hiddenThrough || 0, limit);
    }
  }
  payload.users[key] = previous.filter((item) => String(item.id) !== String(taskId));
  writePersistentAIUGCHistory(payload);
  if (!options.keepStoredModel) {
    try { fs.rmSync(getStoredAIUGCModelPath(userId, taskId), { force: true }); } catch (_error) {}
    try { fs.rmSync(getStoredAIUGCPreviewPath(userId, taskId), { force: true }); } catch (_error) {}
  }
}

function getUGCTaskPath(taskType) {
  return taskType === "multi" ? "/v1/multi-image-to-3d/" : taskType === "image" ? "/v1/image-to-3d/" : "/v2/text-to-3d/";
}

function persistPendingAIUGCGeneration(user, settings) {
  savePersistentAIUGCHistory(user.id, {
    id: settings.taskId,
    generationFingerprint: settings.generationFingerprint || undefined,
    ...(settings.batchId ? { batchId: settings.batchId, batchIndex: settings.batchIndex, textureResolution: settings.textureResolution } : {}),
    title: cleanText(settings.prompt || (settings.inputMode === "image" ? "Image-to-model asset" : "Untitled UGC"), 90),
    description: "",
    assetType: settings.assetType,
    inputMode: settings.inputMode,
    taskType: settings.taskType,
    targetPolycount: settings.targetPolycount,
    textured: settings.withTexture,
    thumbnailUrl: "",
    status: "PENDING",
    feedback: "",
    rating: 0,
    createdAt: new Date().toISOString(),
  });
}

async function refreshPersistentAIUGCHistory(userId) {
  const items = getPersistentAIUGCHistory(userId);
  await Promise.all(items.filter((item) => item.status !== "FAILED" && (item.status !== "SUCCEEDED" || !item.storedGlb)).map(async (item) => {
    try {
      const task = await requestMeshy(getUGCTaskPath(item.taskType) + encodeURIComponent(item.id));
      const updates = {
        status: String(task.status || "PENDING"),
        thumbnailUrl: String(task.alpha_thumbnail_url || task.thumbnail_url || item.thumbnailUrl || ""),
      };
      if (updates.status === "SUCCEEDED") {
        updates.storedGlb = await storeAIUGCModel(userId, item.id, task.model_urls?.glb);
        updates.public = true;
      }
      updatePersistentAIUGCHistory(userId, item.id, updates);
    } catch (error) {
      console.warn("[AI UGC HISTORY] Could not refresh task", item.id, error.message);
    }
  }));
  return getPersistentAIUGCHistory(userId);
}

function ensureAIUGCCommunityStorage() {
  fs.mkdirSync(path.dirname(AI_UGC_COMMUNITY_PATH), { recursive: true });
  if (!fs.existsSync(AI_UGC_COMMUNITY_PATH) && fs.existsSync(LEGACY_AI_UGC_COMMUNITY_FEEDBACK_PATH)) {
    const legacyPosts = JSON.parse(fs.readFileSync(LEGACY_AI_UGC_COMMUNITY_FEEDBACK_PATH, "utf8"));
    fs.writeFileSync(AI_UGC_COMMUNITY_PATH, JSON.stringify({ posts: legacyPosts, follows: {} }) + "\n", { encoding: "utf8", flag: "wx" });
  }
  if (!fs.existsSync(AI_UGC_COMMUNITY_PATH)) {
    try { fs.writeFileSync(AI_UGC_COMMUNITY_PATH, '{"posts":{},"follows":{}}\n', { encoding: "utf8", flag: "wx" }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
}

function readAIUGCCommunityState() {
  try {
    ensureAIUGCCommunityStorage();
    const state = JSON.parse(fs.readFileSync(AI_UGC_COMMUNITY_PATH, "utf8"));
    return {
      posts: state?.posts && typeof state.posts === "object" ? state.posts : {},
      follows: state?.follows && typeof state.follows === "object" ? state.follows : {},
      assets: state?.assets && typeof state.assets === "object" ? state.assets : {},
      deletedAssets: state?.deletedAssets && typeof state.deletedAssets === "object" ? state.deletedAssets : {},
    };
  } catch (error) {
    console.error("[AI UGC COMMUNITY] Could not read community state:", error.message);
    return { posts: {}, follows: {}, assets: {}, deletedAssets: {} };
  }
}

function writeAIUGCCommunityState(payload) {
  ensureAIUGCCommunityStorage();
  const tempPath = `${AI_UGC_COMMUNITY_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(payload) + "\n", "utf8");
  fs.renameSync(tempPath, AI_UGC_COMMUNITY_PATH);
}

function getAIUGCCommunityPost(state, taskId) {
  const previous = state.posts[taskId] && typeof state.posts[taskId] === "object" ? state.posts[taskId] : {};
  const post = {
    votes: previous.votes && typeof previous.votes === "object" ? previous.votes : {},
    ratings: previous.ratings && typeof previous.ratings === "object" ? previous.ratings : {},
    views: previous.views && typeof previous.views === "object" ? previous.views : {},
    pinnedCommentId: String(previous.pinnedCommentId || ""),
    comments: (Array.isArray(previous.comments) ? previous.comments : []).slice(-100).map((comment) => ({
      id: String(comment?.id || randomUUID()), userId: String(comment?.userId || ""), parentId: String(comment?.parentId || ""),
      authorName: cleanText(comment?.authorName || "Member", 80), plan: String(comment?.plan || "free").toLowerCase(), avatarUrl: cleanText(comment?.avatarUrl || "", 500),
      body: cleanText(comment?.body || "", 600), createdAt: String(comment?.createdAt || new Date().toISOString()), editedAt: comment?.editedAt ? String(comment.editedAt) : null,
      reactions: comment?.reactions && typeof comment.reactions === "object" ? comment.reactions : {}, hearted: Boolean(comment?.hearted),
    })).filter((comment) => comment.body),
    tips: Array.isArray(previous.tips) ? previous.tips.slice(-100) : [],
  };
  state.posts[taskId] = post;
  return post;
}

function normalizeAIUGCCommunityAsset(userId, item) {
  if (!item || item.public !== true || !item.id) return null;
  const taskId = String(item.id);
  return {
    id: taskId,
    ...(item.batchId ? { batchId: item.batchId, batchIndex: item.batchIndex } : {}),
    title: cleanText(item.title || "Untitled UGC", 90),
    description: cleanText(item.description, 500),
    generationFingerprint: item.generationFingerprint || undefined,
    assetType: item.assetType === "game" ? "game" : "ugc",
    inputMode: item.inputMode === "image" ? "image" : "text",
    taskType: item.taskType === "multi" ? "multi" : item.taskType === "image" ? "image" : "text",
    targetPolycount: Number.parseInt(item.targetPolycount, 10) || 4000,
    textured: Boolean(item.textured),
    thumbnailUrl: cleanText(item.thumbnailUrl || "", 2000),
    storedGlb: Boolean(item.storedGlb),
    pbrSettings: item.pbrSettings && typeof item.pbrSettings === "object" ? item.pbrSettings : null,
    creatorId: String(item.creatorId || userId || ""),
    creatorName: cleanText(item.creatorName || "RBLXTools creator", 80),
    creatorAvatarUrl: cleanText(item.creatorAvatarUrl || "", 2000),
    public: true,
    allowPublicDownloads: Boolean(item.allowPublicDownloads),
    forSale: Boolean(item.forSale),
    salePriceCents: Math.max(0, Number.parseInt(item.salePriceCents, 10) || 0),
    creatorSharePercent: 90,
    platformSharePercent: 10,
    createdAt: String(item.createdAt || new Date().toISOString()),
    archivedAt: String(item.archivedAt || new Date().toISOString()),
  };
}

function archiveAIUGCCommunityAsset(userId, item) {
  const asset = normalizeAIUGCCommunityAsset(userId, item);
  if (!asset) return false;
  const state = readAIUGCCommunityState();
  if (state.deletedAssets[String(asset.id)]) return false;
  state.assets[String(asset.id)] = { ...(state.assets[String(asset.id)] || {}), ...asset };
  writeAIUGCCommunityState(state);
  return true;
}

function archiveAIUGCCommunityAssets(userId, items) {
  const assets = (Array.isArray(items) ? items : []).map((item) => normalizeAIUGCCommunityAsset(userId, item)).filter(Boolean);
  if (!assets.length) return;
  const state = readAIUGCCommunityState();
  assets.forEach((asset) => {
    if (!state.deletedAssets[String(asset.id)]) state.assets[String(asset.id)] = { ...(state.assets[String(asset.id)] || {}), ...asset };
  });
  writeAIUGCCommunityState(state);
}

// Reuse only public asset metadata. Check both atomic files on every lookup
// so edits and moderation invalidate the index across PM2 processes.
function indexCommunityAssetVersions(items) {
  const groups = new Map();
  const versions = new Map();
  for (const item of items) {
    if (!item.creatorId || item.batchId || item.forSale) continue;
    const title = cleanText(item.title, 90).toLowerCase();
    const description = cleanText(item.description, 500).toLowerCase();
    const match = item.generationFingerprint
      ? ["input", item.generationFingerprint]
      : (title && description ? ["details", title, description] : null);
    if (!match) continue;
    const key = JSON.stringify([item.creatorId, item.assetType, item.taskType || item.inputMode, ...match]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // The index already orders the gallery newest first.
    for (const item of group) versions.set(String(item.id), String(group[0].id));
  }
  return versions;
}

let publicAssetIndex;
function getPublicAssetIndex(communityState) {
  const stamp = [AI_UGC_HISTORY_PATH, AI_UGC_COMMUNITY_PATH].map((file) => {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    return stat ? [stat.ino, stat.mtimeMs, stat.size].join(":") : "-";
  }).join("/");
  if (publicAssetIndex?.stamp === stamp) return publicAssetIndex;
  const users = readPersistentAIUGCHistory({ archive: false }).users || {};
  const state = communityState || readAIUGCCommunityState();
  const deletedAssets = state.deletedAssets || {};
  const archivedAssets = Object.values(state.assets || {}).map((item) => ({ ...item, creatorId: item.creatorId || "" }));
  const historyAssets = Object.keys(users).flatMap((userId) => (Array.isArray(users[userId]) ? users[userId] : []).map((item) => ({ ...item, creatorId: userId })));
  const items = Object.values([...archivedAssets, ...historyAssets].reduce((assets, item) => {
    if (item?.id && !deletedAssets[String(item.id)]) assets[String(item.id)] = item;
    return assets;
  }, {}))
    .filter((item) => item.public === true)
    .sort((left, right) => Date.parse(right.createdAt || 0) - Date.parse(left.createdAt || 0));
  publicAssetIndex = { stamp, items, byId: new Map(items.map((item) => [String(item.id), item])), versions: indexCommunityAssetVersions(items) };
  return publicAssetIndex;
}

function getPublicAIUGCItems() {
  return getPublicAssetIndex().items;
}

const COMMUNITY_POST_CATEGORIES = new Set(["announcement", "changelog", "known-issue", "bug-report", "feedback", "q-and-a"]);
const COMMUNITY_MEMBER_POST_CATEGORIES = new Set(["bug-report", "feedback", "q-and-a"]);

function normalizeCommunityPostCategory(value) {
  const category = String(value || "").trim().toLowerCase();
  if (category === "bug-fix") return "changelog";
  return COMMUNITY_POST_CATEGORIES.has(category) ? category : "announcement";
}

function ensureCommunityPostsStorage() {
  fs.mkdirSync(path.dirname(COMMUNITY_POSTS_PATH), { recursive: true });
  if (!fs.existsSync(COMMUNITY_POSTS_PATH) && fs.existsSync(LEGACY_COMMUNITY_POSTS_PATH)) fs.copyFileSync(LEGACY_COMMUNITY_POSTS_PATH, COMMUNITY_POSTS_PATH);
  if (!fs.existsSync(COMMUNITY_POSTS_PATH)) {
    try { fs.writeFileSync(COMMUNITY_POSTS_PATH, "[]\n", { encoding: "utf8", flag: "wx" }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
}

function readCommunityPosts() {
  try {
    ensureCommunityPostsStorage(); const posts = JSON.parse(fs.readFileSync(COMMUNITY_POSTS_PATH, "utf8"));
    return (Array.isArray(posts) ? posts : []).filter((post) => post && post.id && post.title && post.body).map((post) => ({
      id: String(post.id), title: cleanText(post.title, 140), body: cleanText(post.body, 6000), category: normalizeCommunityPostCategory(post.category),
      createdAt: String(post.createdAt || post.publishedAt || new Date().toISOString()), publishedAt: String(post.publishedAt || post.createdAt || new Date().toISOString()),
      updatedAt: String(post.updatedAt || post.createdAt || new Date().toISOString()), authorName: cleanText(post.authorName || "RBLXTools", 80),
      authorId: cleanText(post.authorId || "", 120), authorAvatarUrl: cleanText(post.authorAvatarUrl || "", 500), pinned: Boolean(post.pinned), status: ["open", "resolved", "known"].includes(String(post.status || "open").toLowerCase()) ? String(post.status || "open").toLowerCase() : "open", rating: Math.max(0, Math.min(5, Number(post.rating || 0) || 0)), linkLabel: cleanText(post.linkLabel || "", 80), linkUrl: cleanText(post.linkUrl || "", 1000),
      likedBy: post.likedBy && typeof post.likedBy === "object" ? post.likedBy : {}, pinnedCommentId: String(post.pinnedCommentId || ""),
      comments: (Array.isArray(post.comments) ? post.comments : []).slice(-100).map((comment) => ({
        id: String(comment?.id || randomUUID()), userId: String(comment?.userId || ""), parentId: String(comment?.parentId || ""),
        authorName: cleanText(comment?.authorName || "Member", 80), plan: String(comment?.plan || "free").toLowerCase(), avatarUrl: cleanText(comment?.avatarUrl || "", 500),
        body: cleanText(comment?.body || comment?.content || "", 600), createdAt: String(comment?.createdAt || new Date().toISOString()), editedAt: comment?.editedAt ? String(comment.editedAt) : null,
        reactions: comment?.reactions && typeof comment.reactions === "object" ? comment.reactions : {}, hearted: Boolean(comment?.hearted),
      })).filter((comment) => comment.body),
    }));
  } catch (error) { console.error("[COMMUNITY] Could not read posts:", error.message); return []; }
}

function writeCommunityPosts(posts) {
  try {
    ensureCommunityPostsStorage(); const tempPath = `${COMMUNITY_POSTS_PATH}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(posts) + "\n", "utf8"); fs.renameSync(tempPath, COMMUNITY_POSTS_PATH);
  } catch (error) { console.error("[COMMUNITY] Could not save posts:", error.message); throw error; }
}

function readCommunityNotifications() {
  try {
    fs.mkdirSync(path.dirname(COMMUNITY_NOTIFICATIONS_PATH), { recursive: true });
    if (!fs.existsSync(COMMUNITY_NOTIFICATIONS_PATH)) fs.writeFileSync(COMMUNITY_NOTIFICATIONS_PATH, '{"users":{}}\n', { encoding: "utf8", flag: "wx" });
    const state = JSON.parse(fs.readFileSync(COMMUNITY_NOTIFICATIONS_PATH, "utf8"));
    return state && typeof state === "object" && state.users && typeof state.users === "object" ? state : { users: {} };
  } catch (error) { console.error("[COMMUNITY] Could not read notifications:", error.message); return { users: {} }; }
}

function writeCommunityNotifications(state) {
  try {
    fs.mkdirSync(path.dirname(COMMUNITY_NOTIFICATIONS_PATH), { recursive: true });
    const tempPath = `${COMMUNITY_NOTIFICATIONS_PATH}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify({ users: state.users || {} }) + "\n", "utf8");
    fs.renameSync(tempPath, COMMUNITY_NOTIFICATIONS_PATH);
  } catch (error) { console.error("[COMMUNITY] Could not save notifications:", error.message); }
}

function communityActorName(user) {
  if (!user) return "A member";
  const profiles = readCommunityProfiles();
  return getMemberPrivacy(user.id, profiles).anonymous ? "Anonymous" : getVerifiedMemberDisplayName(user, profiles[user.id]?.displayName);
}

function addCommunityNotification({ recipientId, actor, category, title, href }) {
  const userId = String(recipientId || "").trim();
  if (!userId || userId === String(actor?.id || "")) return;
  const state = readCommunityNotifications();
  const current = state.users[userId] && typeof state.users[userId] === "object" ? state.users[userId] : {};
  const items = Array.isArray(current.items) ? current.items : [];
  items.unshift({ id: randomUUID(), category: cleanText(category || "community", 40), title: cleanText(title || "New community activity", 240), href: cleanText(href || "./community", 500), createdAt: new Date().toISOString(), read: false });
  state.users[userId] = { items: items.slice(0, 100), updatedAt: new Date().toISOString() };
  writeCommunityNotifications(state);
  io?.sockets?.sockets?.forEach(socket => { if (String(socket.data?.currentUserId || "") === userId) socket.emit("community-notifications-updated", { userId }); });
}

function addSiteNotification({ recipientId, category = "reward", title, href = "./account-overview" }) {
  const userId = String(recipientId || "").trim();
  if (!userId) return;
  const state = readCommunityNotifications();
  const current = state.users[userId] && typeof state.users[userId] === "object" ? state.users[userId] : {};
  const items = Array.isArray(current.items) ? current.items : [];
  items.unshift({ id: randomUUID(), category: cleanText(category, 40), title: cleanText(title || "New RBLXTools reward", 240), href: cleanText(href, 500), createdAt: new Date().toISOString(), read: false });
  state.users[userId] = { items: items.slice(0, 100), updatedAt: new Date().toISOString() };
  writeCommunityNotifications(state);
  io?.sockets?.sockets?.forEach(socket => { if (String(socket.data?.currentUserId || "") === userId) socket.emit("community-notifications-updated", { userId }); });
}

const GLOBAL_BOUNTY_INTERVAL_MS = 30 * 60 * 1000;
const GLOBAL_BOUNTY_MAX_INTERVAL_MS = 60 * 60 * 1000;
const GLOBAL_BOUNTY_WINDOW_MS = 25 * 1000;
const GLOBAL_BOUNTY_REWARDS = Object.freeze([
  { kind: "points", amount: 100, label: "100 RBLX Points" },
  { kind: "tokens", amount: 2, label: "2 AI Tokens" },
  { kind: "tokens", amount: 5, label: "5 AI Tokens" },
  { kind: "tokens", amount: 10, label: "10 AI Tokens" },
  { kind: "tokens", amount: 25, label: "25 AI Tokens" },
  { kind: "xp", amount: 10, label: "10 XP" },
  { kind: "xp", amount: 20, label: "20 XP" },
  { kind: "xp", amount: 30, label: "30 XP" },
  { kind: "xp", amount: 40, label: "40 XP" },
  { kind: "xp", amount: 50, label: "50 XP" },
  { kind: "xp", amount: 100, label: "100 XP" },
]);

function readGlobalBounty() {
  const state = readJsonFile(GLOBAL_BOUNTY_PATH, { nextAt: Date.now() + nextGlobalBountyDelay(), active: null, adminBounties: [], latest: null });
  // Migrate the first version where an admin bounty occupied the scheduled slot.
  if (state.active?.source === "admin") { state.adminBounties = [...(Array.isArray(state.adminBounties) ? state.adminBounties : []), state.active]; state.active = null; }
  state.adminBounties = Array.isArray(state.adminBounties) ? state.adminBounties : [];
  return state;
}
function writeGlobalBounty(state) { writeJsonFile(GLOBAL_BOUNTY_PATH, state); }
function serializeGlobalBounty(state) {
  // A claimed bounty is history, never an active card. In particular, do not
  // serialize `latest`: it is retained only for server-side audit/notification
  // context and must not reappear for members after a refresh.
  const available = (bounty) => bounty && !bounty.claimedAt && bounty.status !== "claimed" && Date.parse(bounty.expiresAt) > Date.now();
  const active = available(state.active) ? state.active : null;
  const adminBounties = (state.adminBounties || []).filter(available);
  return publicIdentityProjection({ active, adminBounties, bounties: [...(active ? [active] : []), ...adminBounties], nextAt: state.nextAt || null, serverNow: new Date().toISOString() }, null, readCommunityProfiles());
}
function randomGlobalBountyReward(state) {
  const previous = `${state.lastAutomaticReward?.kind || ""}:${state.lastAutomaticReward?.amount || ""}`;
  const choices = GLOBAL_BOUNTY_REWARDS.filter((entry) => `${entry.kind}:${entry.amount}` !== previous);
  return choices[Math.floor(Math.random() * choices.length)] || GLOBAL_BOUNTY_REWARDS[0];
}
function nextGlobalBountyDelay() { return GLOBAL_BOUNTY_INTERVAL_MS + Math.floor(Math.random() * (GLOBAL_BOUNTY_MAX_INTERVAL_MS - GLOBAL_BOUNTY_INTERVAL_MS + 1)); }
function buildGlobalBounty(reward, now, durationMs, source = "automatic") {
  return { id: randomUUID(), reward, source, positionPercent: 12 + Math.floor(Math.random() * 58), createdAt: new Date(now).toISOString(), expiresAt: new Date(now + durationMs).toISOString() };
}
function ensureGlobalBounty() {
  const state = readGlobalBounty(); const now = Date.now();
  // Old/corrupt state must wait for a full interval instead of immediately
  // creating a new 25-second bounty on every request.
  if (!Number.isFinite(Number(state.nextAt)) || Number(state.nextAt) <= 0) state.nextAt = now + nextGlobalBountyDelay();
  if (state.active && (state.active.claimedAt || state.active.status === "claimed" || Date.parse(state.active.expiresAt) <= now)) state.active = null;
  state.adminBounties = state.adminBounties.filter((bounty) => !bounty?.claimedAt && bounty?.status !== "claimed" && Date.parse(bounty?.expiresAt) > now);
  if (!state.active && now >= Number(state.nextAt)) {
    const reward = randomGlobalBountyReward(state);
    state.active = buildGlobalBounty(reward, now, GLOBAL_BOUNTY_WINDOW_MS, "automatic");
    state.lastAutomaticReward = { kind: reward.kind, amount: reward.amount };
    state.nextAt = now + nextGlobalBountyDelay();
    writeGlobalBounty(state); io.emit("global-bounty-updated", serializeGlobalBounty(state));
  } else writeGlobalBounty(state);
  return state;
}

function readCommunityProfiles() {
  try {
    fs.mkdirSync(path.dirname(COMMUNITY_PROFILES_PATH), { recursive: true });
    if (!fs.existsSync(COMMUNITY_PROFILES_PATH)) fs.writeFileSync(COMMUNITY_PROFILES_PATH, "{}\n", { encoding: "utf8", flag: "wx" });
    const profiles = JSON.parse(fs.readFileSync(COMMUNITY_PROFILES_PATH, "utf8"));
    return profiles && typeof profiles === "object" ? profiles : {};
  } catch (error) { console.error("[COMMUNITY] Could not read profile avatars:", error.message); return {}; }
}

function writeCommunityProfiles(profiles) {
  fs.mkdirSync(path.dirname(COMMUNITY_PROFILES_PATH), { recursive: true });
  const tempPath = `${COMMUNITY_PROFILES_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(profiles) + "\n", "utf8");
  fs.renameSync(tempPath, COMMUNITY_PROFILES_PATH);
}

function readMemberProfileComments() {
  try {
    fs.mkdirSync(path.dirname(MEMBER_PROFILE_COMMENTS_PATH), { recursive: true });
    if (!fs.existsSync(MEMBER_PROFILE_COMMENTS_PATH)) fs.writeFileSync(MEMBER_PROFILE_COMMENTS_PATH, "{}\n", { encoding: "utf8", flag: "wx" });
    const comments = JSON.parse(fs.readFileSync(MEMBER_PROFILE_COMMENTS_PATH, "utf8"));
    return comments && typeof comments === "object" ? comments : {};
  } catch (error) { console.error("[MEMBERS] Could not read profile comments:", error.message); return {}; }
}

function writeMemberProfileComments(comments) {
  fs.mkdirSync(path.dirname(MEMBER_PROFILE_COMMENTS_PATH), { recursive: true });
  const tempPath = `${MEMBER_PROFILE_COMMENTS_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(comments) + "\n", "utf8");
  fs.renameSync(tempPath, MEMBER_PROFILE_COMMENTS_PATH);
}

// Reactions belong to the profile, not to a browser session. Keeping the
// viewer ids server-side means a like/dislike is one vote per account and is
// retained when a member returns on another device.
function readMemberProfileReactions() {
  try {
    fs.mkdirSync(path.dirname(MEMBER_PROFILE_REACTIONS_PATH), { recursive: true });
    if (!fs.existsSync(MEMBER_PROFILE_REACTIONS_PATH)) fs.writeFileSync(MEMBER_PROFILE_REACTIONS_PATH, "{}\n", { encoding: "utf8", flag: "wx" });
    const reactions = JSON.parse(fs.readFileSync(MEMBER_PROFILE_REACTIONS_PATH, "utf8"));
    return reactions && typeof reactions === "object" ? reactions : {};
  } catch (error) { console.error("[MEMBERS] Could not read profile reactions:", error.message); return {}; }
}

function writeMemberProfileReactions(reactions) {
  fs.mkdirSync(path.dirname(MEMBER_PROFILE_REACTIONS_PATH), { recursive: true });
  const tempPath = `${MEMBER_PROFILE_REACTIONS_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(reactions) + "\n", "utf8");
  fs.renameSync(tempPath, MEMBER_PROFILE_REACTIONS_PATH);
}

function saveCommunityAvatar(userId, rawAvatarUrl, { clearAvatar = false } = {}) {
  const avatarUrl = String(rawAvatarUrl || "").trim();
  const profiles = readCommunityProfiles();
  const id = String(userId || "");
  const current = profiles[id] && typeof profiles[id] === "object" ? profiles[id] : {};
  // An empty background sync must never erase a picture that was already
  // saved for the account. Explicit removal is the only destructive path.
  if (!avatarUrl) {
    if (clearAvatar) delete current.avatarUrl;
    profiles[id] = { ...current, updatedAt: new Date().toISOString() };
    writeCommunityProfiles(profiles);
    return cleanText(profiles[id].avatarUrl || "", 2000);
  }
  if (/^https?:\/\//i.test(avatarUrl)) {
    profiles[id] = { ...current, avatarUrl: cleanText(avatarUrl, 2000), updatedAt: new Date().toISOString() };
    writeCommunityProfiles(profiles);
    return profiles[id].avatarUrl;
  }
  const match = avatarUrl.match(/^data:image\/(png|jpeg|webp|gif);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) throw Object.assign(new Error("Choose a PNG, JPEG, WebP, or GIF profile picture."), { statusCode: 400 });
  const image = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (!image.length || image.length > 5 * 1024 * 1024) throw Object.assign(new Error("Profile pictures must be 5 MB or smaller."), { statusCode: 400 });
  const extension = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
  const fileName = `${id.replace(/[^a-zA-Z0-9_-]/g, "_")}.${extension}`;
  fs.mkdirSync(COMMUNITY_AVATAR_DIR, { recursive: true });
  fs.writeFileSync(path.join(COMMUNITY_AVATAR_DIR, fileName), image);
  const publicUrl = `/community-avatars/${encodeURIComponent(fileName)}?v=${Date.now()}`;
  profiles[id] = { ...current, avatarUrl: publicUrl, updatedAt: new Date().toISOString() };
  writeCommunityProfiles(profiles);
  return publicUrl;
}

async function saveCodeGuideImage(rawImage, label = "image") {
  const match = String(rawImage || "").match(/^data:image\/(png|jpeg|webp);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) throw Object.assign(new Error(`Upload a PNG, JPEG, or WebP ${label}.`), { statusCode: 400 });
  const image = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (!image.length || image.length > 5 * 1024 * 1024) {
    throw Object.assign(new Error(`${label[0].toUpperCase()}${label.slice(1)} must be 5 MB or smaller.`), { statusCode: 400 });
  }
  const extension = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
  const fileName = `${randomUUID()}.${extension}`;
  await mkdir(CODE_GUIDE_COVER_DIR, { recursive: true });
  await writeFile(path.join(CODE_GUIDE_COVER_DIR, fileName), image);
  return `/code-guide-covers/${fileName}`;
}

async function saveCodeGuideCover(rawImage) {
  return saveCodeGuideImage(rawImage, "cover image");
}

async function removeCodeGuideCover(iconUrl) {
  const publicPath = String(iconUrl || "");
  if (!publicPath.startsWith("/code-guide-covers/")) return;
  const fileName = path.basename(publicPath);
  if (!fileName || fileName !== publicPath.slice("/code-guide-covers/".length)) return;
  await rm(path.join(CODE_GUIDE_COVER_DIR, fileName), { force: true });
}

function buildPublicCommunityPost(post, viewer) {
  const viewerId = String(viewer?.id || "");
  const comments = post.comments.map((comment) => ({ ...comment, likes: Object.values(comment.reactions).filter((value) => value === "like").length, dislikes: Object.values(comment.reactions).filter((value) => value === "dislike").length, viewerReaction: viewerId ? String(comment.reactions[viewerId] || "") : "" }));
  const viewerIsAdmin = Boolean(viewer && isAdminUser(viewer));
  const viewerIsOwner = Boolean(viewerId && viewerId === String(post.authorId || ""));
  return { id: post.id, title: post.title, body: post.body, category: post.category, createdAt: post.createdAt, authorId: post.authorId, authorName: post.authorName, authorAvatarUrl: post.authorAvatarUrl, pinned: post.pinned, status: post.status, rating: post.rating, pinnedCommentId: post.pinnedCommentId, linkLabel: post.linkLabel, linkUrl: post.linkUrl, likes: Object.keys(post.likedBy).length, liked: Boolean(viewerId && post.likedBy[viewerId]), comments, commentCount: comments.length, viewerId, viewerIsOwner, viewerIsAdmin, viewerCanManage: viewerIsOwner || viewerIsAdmin };
}

function getCommunityAvatarUrl(user, profiles = readCommunityProfiles()) {
  const savedAvatar = profiles[String(user?.id || "")]?.avatarUrl;
  return cleanText(savedAvatar || user?.avatar_url || user?.avatarUrl || user?.user_metadata?.avatar_url || user?.user_metadata?.avatarUrl || user?.raw_user_meta_data?.avatar_url || user?.raw_user_meta_data?.avatarUrl || "", 2000);
}

function getVerifiedMemberDisplayName(user, savedName = "") {
  const metadata = user?.user_metadata || user?.raw_user_meta_data || user?.metadata || {};
  const candidates = [
    savedName,
    user?.display_name,
    user?.displayName,
    user?.username,
    user?.name,
    metadata?.display_name,
    metadata?.displayName,
    metadata?.username,
    metadata?.name,
    String(user?.email || "").split("@")[0],
  ];
  for (const candidate of candidates) {
    const name = cleanText(candidate || "", 80);
    if (name && !/^guest$/i.test(name)) return name;
  }
  return "Member";
}

const websiteBanChecks = new Map();

async function websiteBanForUser(user) {
  if (!user?.id || isAdminUser(user)) return null;
  const key = String(user.id);
  const existing = websiteBanChecks.get(key);
  if (existing && existing.expires > Date.now()) return existing.promise;
  if (websiteBanChecks.size > 5000) websiteBanChecks.clear();
  const query = buildTablePath(MODERATION_ACTIONS_TABLE, "?user_id=eq." + encodeURIComponent(key) + "&select=*");
  const promise = supabaseRequest(query, { timeoutMs: 5000 }).then(actions => (Array.isArray(actions) ? actions : []).find(action =>
    isModerationActionActive(action) && ["site_blacklist_account", "site_blacklist_device"].includes(getModerationActionType(action))
  ) || null).catch(error => { websiteBanChecks.delete(key); throw error; });
  websiteBanChecks.set(key, { expires: Date.now() + 10000, promise });
  return promise;
}

function sendWebsiteBanPage(res, reason) {
  const safeReason = String(reason || "Website access has been revoked by moderation.").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
  return res.status(403).type("html").send('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Account banned | RBLXTools</title><style>*{box-sizing:border-box}body{margin:0;background:#0a101d;color:#ecf3ff;font:16px system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:22px}main{width:min(600px,100%);border:1px solid #a94755;border-radius:24px;padding:36px;background:linear-gradient(150deg,#1b263a,#101724);box-shadow:0 24px 80px #0006}small{color:#ff8998;letter-spacing:.12em;font-weight:800}h1{font-size:clamp(32px,6vw,48px);margin:12px 0}p{line-height:1.6;color:#c5d0e1}strong{display:block;background:#101827;padding:18px;border-radius:12px;border:1px solid #54343e;white-space:pre-wrap;overflow-wrap:anywhere}</style><main><small>RBLXTOOLS · MODERATION</small><h1>Account banned</h1><p>Your access to RBLXTools has been revoked.</p><p>Reason provided by moderation</p><strong>' + safeReason + '</strong></main></html>');
}

async function enforceWebsiteAccess(req, res, next) {
  const pathname = String(req.path || "");
  if (pathname === "/auth/logout" || pathname === "/auth/login" || pathname === "/auth/signup" || pathname === "/auth/google" || req.method === "OPTIONS") return next();
  const html = (req.method === "GET" || req.method === "HEAD") && (pathname === "/banned" || req.headers["sec-fetch-dest"] === "document" || String(req.headers.accept || "").includes("text/html"));
  if (!html && req.method === "GET" && /\.(?:css|js|png|jpg|jpeg|webp|svg|ico|woff2?|mp4|glb)$/i.test(pathname)) return next();
  let claims;
  try { const token = getBearerToken(req); if (token) claims = verifyAuthToken(token); } catch (_error) {}
  if (!claims) return pathname === "/banned" ? res.redirect("/") : next();
  try {
    const identity = { id: claims.sub, email: claims.email };
    const ban = await websiteBanForUser(identity);
    if (!ban) return pathname === "/banned" ? res.redirect("/") : next();
    const actualUser = await getAuthUserById(claims.sub);
    if (isAdminUser(actualUser)) return pathname === "/banned" ? res.redirect("/") : next();
    const reason = getModerationReasonText(ban);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
    return html ? sendWebsiteBanPage(res, reason) : res.status(403).json({ error: reason || "Website access revoked.", websiteBlacklisted: true, banPage: "/banned" });
  } catch (error) { console.warn("Website access verification failed:", error.message); res.setHeader("Cache-Control", "private, no-store"); return res.status(503).send("Account access verification is temporarily unavailable. Please try again."); }
}

function getMemberPrivacy(userId, profiles = readCommunityProfiles()) {
  const record = profiles[String(userId || "")] || {};
  return { anonymous: record.anonymous === true, chatCosmeticsDisabled: record.chatCosmeticsDisabled === true };
}

function anonymousMemberAlias(userId) {
  return "anonymous-" + createHmac("sha256", AUTH_JWT_SECRET).update("public-member:" + String(userId)).digest("hex").slice(0, 24);
}

function publicIdentityProjection(value, viewer, profiles) {
  if (Array.isArray(value)) return value.map(item => publicIdentityProjection(item, viewer, profiles));
  if (!value || typeof value !== "object" || value instanceof Date || Buffer.isBuffer(value)) return value;
  const result = Object.create(null);
  for (const [key, child] of Object.entries(value)) {
    const keyIsAnonymous = getMemberPrivacy(key, profiles).anonymous;
    const safeKey = keyIsAnonymous && String(viewer?.id || "") !== key && !viewer?.admin ? anonymousMemberAlias(key) : key;
    result[safeKey] = publicIdentityProjection(child, viewer, profiles);
  }
  const idKeys = ["authorId", "authorUserId", "creatorId", "actorUserId", "submitterUserId", "userId", "id"];
  for (const key of idKeys) {
    const id = String(value[key] || "");
    if (!id || !profiles[id]) continue;
    const privacy = getMemberPrivacy(id, profiles);
    if (key === "userId" || key === "id") result.chatCosmeticsDisabled = privacy.chatCosmeticsDisabled;
    if (!privacy.anonymous) continue;
    const preserveId = viewer?.admin || String(viewer?.id || "") === id;
    if (!preserveId) result[key] = anonymousMemberAlias(id);
    result.anonymous = true;
    if (key === "creatorId") {
      result.creatorName = "Anonymous";
      result.creatorAvatarUrl = "";
    } else if (key === "actorUserId") {
      result.actorName = "Anonymous";
      result.actorAvatarUrl = "";
    } else if (key === "authorId" || key === "authorUserId") {
      result.authorName = "Anonymous";
      result.authorAvatarUrl = "";
      if ("authorPlan" in result) result.authorPlan = "free";
      if ("avatarUrl" in result) result.avatarUrl = "";
    } else {
      for (const field of ["name", "displayName", "username", "authorName", "senderName", "actorName", "creatorName"]) {
        if (field in result) result[field] = "Anonymous";
      }
      for (const field of ["avatarUrl", "authorAvatarUrl", "creatorAvatarUrl", "avatar", "bio", "badge", "email", "authorEmail"]) {
        if (field in result) result[field] = "";
      }
      if ("plan" in result) result.plan = "free";
      if ("isPlus" in result) result.isPlus = false;
      if ("favoriteTools" in result) result.favoriteTools = [];
      result.chatCosmeticsDisabled = true;
    }
  }
  for (const key of ["heartUserIds", "followerIds", "followingIds"]) {
    if (Array.isArray(value[key])) result[key] = value[key].map(id => getMemberPrivacy(id, profiles).anonymous && !viewer?.admin && String(viewer?.id || "") !== String(id) ? anonymousMemberAlias(id) : id);
  }
  return result;
}

function applyPublicPrivacyResponse(req, res, next) {
  const pathname = String(req.path || "");
  if (!new RegExp("^(?:/chat(?:/|$)|/api/(?:community-posts(?:/|$)|community-members(?:/|$)|members(?:/|$)|leaderboards$|ugc/community(?:/|$)|codes(?:/|$)|chat(?:/|$)|tool-activity(?:-feed|/|$)))").test(pathname)) return next();
  let viewer = null;
  try {
    const token = getBearerToken(req);
    if (token) { const claims = verifyAuthToken(token); viewer = { id: claims.sub, admin: isAdminUser({ id: claims.sub, email: claims.email }) }; }
  } catch (_error) {}
  const sendJson = res.json.bind(res);
  res.json = (payload) => {
    res.setHeader("Cache-Control", "private, no-store");
    return sendJson(publicIdentityProjection(payload, viewer, readCommunityProfiles()));
  };
  return next();
}

function projectChatHistory(messages) {
  const profiles = readCommunityProfiles();
  const byId = new Map(messages.map(message => [String(message.id), message]));
  return messages.map(message => {
    const projected = publicIdentityProjection(message, null, profiles);
    const reply = message.replyTo && byId.get(String(message.replyTo.id));
    if (reply && getMemberPrivacy(reply.userId, profiles).anonymous && projected.replyTo) {
      projected.replyTo.displayName = "Anonymous";
      projected.replyTo.username = "Anonymous";
    }
    return projected;
  });
}

function getCommunityProfileRecord(user) {
  const record = readCommunityProfiles()[String(user?.id || "")] || {};
  return {
    avatarUrl: getCommunityAvatarUrl(user),
    bio: cleanText(record.bio || "", 150),
    displayName: getVerifiedMemberDisplayName(user, record.displayName),
    ...getMemberPrivacy(user?.id, { [String(user?.id || "")]: record }),
  };
}

async function loadPublicAuthorProfiles(ids) {
  const requested = [...new Set(ids.map(String))];
  const aliases = Object.fromEntries(requested.filter(id => /^anonymous-[a-f0-9]{24}$/.test(id)).map(id => [id, { name: "Anonymous", avatarUrl: "", plan: "free", anonymous: true, chatCosmeticsDisabled: true, anonymousAlias: id }]));
  const valid = requested.filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id));
  if (!valid.length) return aliases;
  const rows = await supabaseRequest(buildAuthTablePath("?id=in.(" + valid.join(",") + ")&select=*"), { timeoutMs: 5000 });
  const saved = readCommunityProfiles();
  return { ...aliases, ...Object.fromEntries(rows.map((user) => {
    const membership = getEffectiveMembership(user);
    const plan = membership?.premiumActive && ["plus", "pro"].includes(membership.plan) ? membership.plan : "free";
    const privacy = getMemberPrivacy(user.id, saved);
    return [String(user.id), { name: privacy.anonymous ? "Anonymous" : getVerifiedMemberDisplayName(user, saved[user.id]?.displayName), avatarUrl: privacy.anonymous ? "" : getCommunityAvatarUrl(user, saved), plan: privacy.anonymous ? "free" : plan, ...privacy, ...(privacy.anonymous ? { anonymousAlias: anonymousMemberAlias(user.id) } : {}) }];
  })) };
}

function applyPublicCommentProfiles(comments, profiles) {
  return comments.map((comment) => {
    const author = profiles[String(comment.userId)];
    return author ? { ...comment, authorName: author.name, avatarUrl: author.avatarUrl, plan: author.plan, anonymous: author.anonymous, chatCosmeticsDisabled: author.chatCosmeticsDisabled } : comment;
  });
}

app.get("/api/public-author-profiles", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const ids = String(req.query.ids || "").split(",").slice(0, 50);
    return res.json({ profiles: await loadPublicAuthorProfiles(ids) });
  } catch (_error) {
    return res.status(503).json({ error: "Author profiles are temporarily unavailable." });
  }
});

async function enrichCommunityPostIdentity(post, viewer) {
  const publicPost = buildPublicCommunityPost(post, viewer);
  const userIds = [...new Set([publicPost.authorId, ...publicPost.comments.map((comment) => comment.userId)].filter(Boolean).map(String))];
  const profiles = await loadPublicAuthorProfiles(userIds).catch(() => ({}));
  const author = profiles[String(publicPost.authorId || "")];
  return {
    ...publicPost,
    authorName: author?.name || publicPost.authorName,
    authorAvatarUrl: author ? author.avatarUrl : publicPost.authorAvatarUrl || "",
    authorPlan: author?.plan || "free",
    comments: publicPost.comments.map((comment) => {
      const profile = profiles[String(comment.userId || "")];
      return { ...comment, authorName: profile?.name || comment.authorName, avatarUrl: profile ? profile.avatarUrl : comment.avatarUrl || "", plan: profile?.plan || comment.plan || "free" };
    }),
  };
}

function buildAIClothingPrompt(input = {}) {
  const garmentType = normalizeAIClothingGarmentType(input.garmentType || input.templateKey);
  const gender = normalizeAIClothingGender(input.gender);
  const optionLabel = {
    shirt: "Shirts",
    pants: "Pants",
    full_outfit: "Full Outfit",
    matching_outfits: "Matching Outfit",
  }[garmentType];
  const includesTop = garmentType !== "pants";
  const includesPants = garmentType !== "shirt";
  const style = cleanAIClothingText(input.styleDirection, 160);
  const palette = cleanAIClothingText(input.colorPalette, 200);
  const vibe = cleanAIClothingText(input.audience, 200);
  const footwear = cleanAIClothingText(input.footwear, 120);
  const userPrompt = cleanAIClothingText(input.userPrompt || input.prompt, 1200);
  const negativePrompt = cleanAIClothingText(input.negativePrompt, 700);
  const styleName = cleanAIClothingText(input.styleName, 60);
  const requestedSleeveLength = String(input.resolvedSleeveLength || input.sleeveLength || "").trim().toLowerCase();
  const requestedPantsLength = String(input.resolvedPantsLength || input.pantsLength || "").trim();
  const resolvedSleeveLength = includesTop && ["long", "short", "sleeveless"].includes(requestedSleeveLength)
    ? requestedSleeveLength
    : "long";
  const resolvedPantsLength = includesPants && ["30", "80", "100"].includes(requestedPantsLength)
    ? requestedPantsLength
    : "100";
  return {
    garmentType,
    gender,
    templateKey: garmentType,
    templateLabel: optionLabel,
    templateInstruction: includesTop && includesPants
      ? "Create coordinated shirt and pants textures that read as one complete outfit."
      : (includesTop ? "Create a wearable shirt texture with a cohesive torso and sleeves." : "Create a wearable pants texture with cohesive lower-body panels."),
    sleeveLength: resolvedSleeveLength,
    pantsLength: resolvedPantsLength,
    style,
    palette,
    vibe,
    footwear,
    userPrompt,
    negativePrompt,
    styleName,
    promptPreview: [
      "Create a wearable Roblox clothing texture for the supplied Roblox character UV template.",
      `Clothing option: ${optionLabel}.`,
      `Gender styling: ${gender}.`,
      includesTop && includesPants
        ? "Generate a coordinated shirt texture and pants texture for one complete Roblox outfit."
        : (includesTop ? "Generate one wearable Roblox shirt texture." : "Generate one wearable Roblox pants texture."),
      "The pink #FF30F8 guide markers are transparency-only zones: leave them completely empty.",
      `Design brief: ${userPrompt || "Create a polished, high-detail Roblox clothing design with readable front, back, sleeve, and leg zones."}.`,
      style ? `Art direction: ${style}.` : "",
      palette ? `Color palette: ${palette}.` : "",
      vibe ? `Target vibe: ${vibe}.` : "",
      footwear ? `Shoes / socks: ${footwear}.` : "",
      negativePrompt ? `Preferred exclusions: ${negativePrompt}.` : "",
    ].filter(Boolean).join(" "),
  };
}

function buildAIClothingVariantPrompt(basePrompt, variant = {}) {
  const templateType = variant.templateType === "pants" ? "pants" : "shirt";
  const isTop = templateType === "shirt";
  return [
    "Create a clean wearable Roblox clothing texture on the supplied Roblox character UV template.",
    `Return only a wearable clothing texture at exactly ${AI_CLOTHING_OUTPUT_WIDTH} x ${AI_CLOTHING_OUTPUT_HEIGHT} pixels.`,
    `The working image may be generated at ${AI_CLOTHING_GENERATION_SIZE}, but the final design must map cleanly back into the supplied panel layout size.`,
    `Input image 1 is the selected ${isTop ? `${basePrompt.sleeveLength}-sleeve` : `${basePrompt.pantsLength}% lower-body`} reference. Study it pixel-for-pixel and build the completed 585 x 559 Roblox texture from its exact panel coverage. Every pink #FF30F8 guide zone is a strict no-material area.`,
    `Clothing option: ${basePrompt.templateLabel}.`,
    `Gender styling: ${basePrompt.gender}.`,
    basePrompt.templateInstruction,
    isTop
      ? "Follow the selected sleeve reference exactly for every torso and arm panel. The reference's garment boundary is final: fill only its shirt and sleeve islands, and leave its wrist, hand, and every pink or unmarked arm area completely transparent so the Roblox rig remains visible below the cuffs."
      : "Follow the selected lower-body reference exactly and leave all non-pants areas empty.",
    "Pink #FF30F8 is not a color to render. Keep every transparent or pink-marked zone fully transparent, with no fabric, material, graphics, shadows, cuffs, or accessories.",
    "Use the selected reference only to study garment coverage and transparency. Do not copy its guide colors, labels, or markings into the clothing design.",
    "DO NOT overflow artwork across a UV island boundary. Keep the canvas outside mapped panels transparent and keep each garment panel filled only with its intended clothing artwork.",
    "Do not leave white seams, white blocks, white spots, blank patches, guide letters, or direction labels anywhere in the generated garment zones unless the user explicitly asks for them.",
    "Make this a catalog-ready Roblox texture with readable panels and a cohesive front and back.",
    `Design brief: ${basePrompt.userPrompt || "Create a polished, high-detail Roblox clothing design with readable front, back, sleeve, and leg zones."}.`,
    basePrompt.style ? `Art direction: ${basePrompt.style}.` : "",
    basePrompt.palette ? `Color palette: ${basePrompt.palette}.` : "",
    basePrompt.vibe ? `Target vibe: ${basePrompt.vibe}.` : "",
    basePrompt.footwear ? `Shoes / socks: ${basePrompt.footwear}. Apply this only to lower-leg and ankle regions.` : "",
    basePrompt.styleName ? `Preset style tag: ${basePrompt.styleName}.` : "",
    basePrompt.negativePrompt ? `Preferred exclusions: ${basePrompt.negativePrompt}.` : "",
  ].filter(Boolean).join(" ");
}

function buildAIClothingGenerationPlan(basePrompt) {
  if (basePrompt.garmentType === "shirt") {
    return [{ key: "shirt", label: "Shirt", templateType: "shirt" }];
  }
  if (basePrompt.garmentType === "pants") {
    return [{ key: "pants", label: "Pants", templateType: "pants" }];
  }
  return [
    { key: "shirt", label: "Matching Shirt", templateType: "shirt" },
    { key: "pants", label: "Matching Pants", templateType: "pants" },
  ];
}

async function generateAIClothingImage({ templateType, enhancedPrompt, sleeveLength, pantsLength, references = [], preserveWhite = false }) {
  assertAIClothingConfigured();
  const promptText = cleanAIClothingText(enhancedPrompt, 6000);
  if (!promptText) {
    const error = new Error("A clothing prompt is required before generation.");
    error.statusCode = 400;
    throw error;
  }

  const normalizedTemplateType = templateType === "pants" ? "pants" : "shirt";
  const resolvedSleeveReferenceKey =
    normalizedTemplateType === "shirt"
      ? (sleeveLength === "short" || sleeveLength === "sleeveless" ? sleeveLength : "long")
      : "";
  const resolvedPantsReferenceKey =
    normalizedTemplateType === "pants"
      ? (pantsLength === "30" || pantsLength === "80" ? pantsLength : "100")
      : "";
  const referenceTemplatePath = normalizedTemplateType === "shirt"
    ? AI_SLEEVE_REFERENCE_PATHS[resolvedSleeveReferenceKey]
    : AI_PANTS_REFERENCE_PATHS[resolvedPantsReferenceKey];
  const blankTemplateName = "Blank Template.png";
  const blankTemplatePath = path.join(__dirname, "assets", "ai-rig", blankTemplateName);
  const { toFile } = getOpenAIUploadHelpers();
  await Promise.all([
    fs.promises.access(blankTemplatePath, fs.constants.R_OK),
    fs.promises.access(referenceTemplatePath, fs.constants.R_OK),
  ]);
  const sharp = getSharp();
  const [blankTemplateBuffer, referenceTemplateBuffer] = await Promise.all([
    fs.promises.readFile(blankTemplatePath),
    fs.promises.readFile(referenceTemplatePath),
  ]);
  const referenceMask = await buildAIClothingReferenceMask({
    blankTemplateBuffer,
    referenceTemplateBuffer,
  });
  const sleeveGuideUpload = await toFile(Readable.from([referenceTemplateBuffer]), path.basename(referenceTemplatePath), {
    type: "image/png",
  });
  const userReferenceUploads = await Promise.all(references.map((reference) => toFile(
    Readable.from([reference.buffer]),
    reference.name,
    { type: reference.type }
  )));

  const generation = await getOpenAIClient().images.edit({
    model: AI_CLOTHING_MODEL,
    image: [sleeveGuideUpload].concat(userReferenceUploads),
    prompt: `${promptText} Study input image 1, ${path.basename(referenceTemplatePath)}, pixel-for-pixel as the selected coverage and wrist-clearance reference, then build the completed Roblox ${normalizedTemplateType} texture from that exact map at 585 x 559 pixels.${normalizedTemplateType === "shirt" && resolvedSleeveReferenceKey === "long" ? " Long Sleeve Reference.png is mandatory for this long-sleeve request." : ""}${userReferenceUploads.length ? " The remaining input images are user style references only: use their colors, motifs, materials, and overall aesthetic, but never copy their shape or layout over the Roblox UV guide." : ""} Pink #FF30F8 in the selected reference means no material: keep those matching zones fully transparent with no fabric, material, graphics, shadows, cuffs, or accessories. Do not copy reference guide colors, labels, or markings into the output. Do not create white seams, white blocks, white spots, blank patches, guide letters, or direction labels in garment zones unless the user explicitly requests them. Return only the completed 585 x 559 Roblox texture based on the selected reference.`,
    size: AI_CLOTHING_GENERATION_SIZE,
  });

  const generatedBase64 = generation && generation.data && generation.data[0] && generation.data[0].b64_json
    ? generation.data[0].b64_json
    : "";

  if (!generatedBase64) {
    const error = new Error("OpenAI did not return an image for this clothing request.");
    error.statusCode = 502;
    throw error;
  }

  const generatedBuffer = Buffer.from(generatedBase64, "base64");
  const generatedPixels = await sharp(generatedBuffer)
    .ensureAlpha()
    .resize(AI_CLOTHING_OUTPUT_WIDTH, AI_CLOTHING_OUTPUT_HEIGHT, {
      fit: "fill",
      // Avoid blending transparent source pixels into UV island edges.
      kernel: "nearest",
    })
    .raw()
    .toBuffer();
  const finalPixels = removeAIClothingWhiteArtifacts(generatedPixels, referenceMask, preserveWhite);
  for (let pixel = 0; pixel < referenceMask.length; pixel += 1) {
    finalPixels[pixel * 4 + 3] = referenceMask[pixel];
  }
  const finalArtBuffer = await sharp(finalPixels, {
    raw: {
      width: AI_CLOTHING_OUTPUT_WIDTH,
      height: AI_CLOTHING_OUTPUT_HEIGHT,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
  return {
    outputBuffer: finalArtBuffer,
    outputMime: "image/png",
    outputBase64: finalArtBuffer.toString("base64"),
    outputWidth: AI_CLOTHING_OUTPUT_WIDTH,
    outputHeight: AI_CLOTHING_OUTPUT_HEIGHT,
    sourceGenerationSize: AI_CLOTHING_GENERATION_SIZE,
    model: AI_CLOTHING_MODEL,
    templateType: normalizedTemplateType,
  };
}

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const corsOptions = {
  origin(origin, callback) {
    if (
      !origin ||
      origin === "null" ||
      allowedOrigins.length === 0 ||
      allowedOrigins.includes("*") ||
      allowedOrigins.includes(origin)
    ) {
      callback(null, true);
      return;
    }

    callback(new Error(`Origin not allowed: ${origin}`));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-RBLX-Display-Name", "X-RBLX-Username", "X-RBLX-User-Email"]
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

app.post("/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    assertStripeWebhookConfigured();

    const signature = req.headers["stripe-signature"];
    const event = stripeClient.webhooks.constructEvent(
      req.body,
      signature,
      STRIPE_WEBHOOK_SECRET
    );

    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;
        if (session.metadata?.purchaseType === "daily_streak_restore" && session.payment_status === "paid") {
          try { applyPaidStreakRestore(session); }
          catch (error) {
            if (error.statusCode !== 409) throw error;
            console.warn("Paid streak restore no longer matches its streak:", session.id);
          }
        }

        if (
          isCompletedOneTimeCheckout(session) &&
          session.metadata?.aiTokenQuantity
        ) {
          await grantAITokensFromStripeCheckout(session);
        }

        if (session.mode === "payment" && session.payment_status === "paid" && session.metadata?.productType === "discord_bot_uses") {
          await grantPurchasedUses(session);
        }

        if (session.metadata?.productType === "discord_bot_license") {
          await fulfillDiscordBotLicenseCheckout(session);
        }

        if (session.mode === "subscription" && session.metadata && session.metadata.appUserId) {
          const customerId =
            typeof session.customer === "string"
              ? session.customer
              : session.customer && session.customer.id
                ? session.customer.id
                : null;

          if (customerId) {
            await updateAuthUserFields(session.metadata.appUserId, {
              stripe_customer_id: customerId,
            });
          }

        }

        if (session.payment_status === "paid") {
          await recordStripeCheckoutPurchase(session);
          await recordVerifiedRewardsPurchase(session);
          await updateReferralCheckoutStatus(session, "confirmed");
          await recordReferralCommissionFromCheckout(session);
        }
        break;
      }

      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        if (session.metadata?.purchaseType === "daily_streak_restore" && session.payment_status === "paid") {
          try { applyPaidStreakRestore(session); }
          catch (error) {
            if (error.statusCode !== 409) throw error;
            console.warn("Paid streak restore no longer matches its streak:", session.id);
          }
        }
        if (session.metadata?.productType === "discord_bot_license") {
          await fulfillDiscordBotLicenseCheckout(session);
          await recordStripeCheckoutPurchase(session);
        }
        await recordVerifiedRewardsPurchase(session);
        await updateReferralCheckoutStatus(session, "confirmed");
        await recordReferralCommissionFromCheckout(session);
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object;
        rewardsEngine.markPurchaseReversed({ paymentIntentId: typeof charge?.payment_intent === "string" ? charge.payment_intent : String(charge?.payment_intent?.id || ""), reason: "Stripe payment refunded" });
        break;
      }

      case "charge.dispute.created": {
        const dispute = event.data.object;
        rewardsEngine.markPurchaseReversed({ paymentIntentId: typeof dispute?.payment_intent === "string" ? dispute.payment_intent : String(dispute?.payment_intent?.id || ""), reason: "Stripe payment disputed" });
        break;
      }

      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        await updateReferralCheckoutStatus(event.data.object, "cancelled");
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const subscription = event.data.object;
        if (isDiscordBotUnlimitedSubscription(subscription)) {
          await setUnlimitedSubscription(subscription);
        } else if (!isDiscordBotLicenseSubscription(subscription)) {
          await syncSubscriptionStateFromStripeSubscription(subscription);
        }
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object;
        if (isDiscordBotLicenseSubscription(getInvoiceSubscriptionDetails(invoice))) {
          await fulfillDiscordBotLicenseInvoice(invoice);
          break;
        }
        if (isDiscordBotUnlimitedInvoice(invoice)) {
          break;
        }
        const customerId =
          typeof invoice.customer === "string"
            ? invoice.customer
            : invoice.customer && invoice.customer.id
              ? invoice.customer.id
              : null;

        if (customerId) {
          const synced = await syncLatestStripeSubscriptionForCustomer(customerId);
          if (!synced) {
            await setBillingAccessForCustomer(customerId, buildMembershipStorageFields({
              premiumActive: true,
              plan: "plus",
              stripeSubscriptionStatus: "active",
              membershipSource: "stripe",
            }));
          }
        }
        if (!await recordMembershipUpgradeInvoice(invoice)) await grantMembershipTokensFromStripeInvoice(invoice);
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object;
        if (isDiscordBotUnlimitedInvoice(invoice) || isDiscordBotLicenseSubscription(getInvoiceSubscriptionDetails(invoice))) {
          break;
        }
        const customerId =
          typeof invoice.customer === "string"
            ? invoice.customer
            : invoice.customer && invoice.customer.id
              ? invoice.customer.id
              : null;

        if (customerId) {
          const synced = await syncLatestStripeSubscriptionForCustomer(customerId);
          if (!synced) {
            await setBillingAccessForCustomer(customerId, buildMembershipStorageFields({
              premiumActive: false,
              plan: "free",
              stripeSubscriptionStatus: "past_due",
              membershipSource: "stripe",
            }));
          }
        }
        break;
      }

      default:
        break;
    }

    return res.json({ received: true });
  } catch (error) {
    console.error("POST /stripe/webhook failed:", error.message);
    return res.status(error.statusCode || 400).send(`Webhook Error: ${error.message}`);
  }
});
app.use(cookieParser());
app.use(express.json({ limit: "120mb" }));

const io = new Server(httpServer, {
  cors: corsOptions,
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000
  }
});

function getTodayDate() {
  return new Date().toISOString().split("T")[0];
}

async function supabaseRequest(path, options = {}) {
  const { timeoutMs = 15000, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 15000));
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}${path}`, {
      ...fetchOptions,
      signal: controller.signal,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        "Content-Type": "application/json",
        ...(fetchOptions.headers || {}),
      },
    });
  } catch (error) {
    if (controller.signal.aborted) throw new Error("Supabase request timed out.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase error: ${text}`);
  }

  if (res.status === 204) {
    return null;
  }

  const text = await res.text();

  if (!text.trim()) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`Supabase returned invalid JSON: ${error.message}`);
  }
}

async function createPendingPointTransaction({ userId, sourceType, sourceId, title, points }) {
  return supabaseRequest("/rest/v1/reward_point_transactions", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({
      user_id: userId, source_type: sourceType, source_id: sourceId, title,
      points_delta: Math.max(0, Number(points) || 0), status: "pending",
    }),
  });
}

function emitAccountTransactionUpdate(userId) {
  if (!userId || !io?.sockets?.sockets) return;
  io.sockets.sockets.forEach((socket) => {
    if (String(socket?.data?.currentUserId || "") === String(userId)) socket.emit("account-transactions-updated");
  });
}

// This is a display/audit ledger. It is deliberately separate from balances so
// a temporary ledger outage never prevents a paid AI job from completing.
async function recordAccountTransaction({ userId, category, sourceType, sourceId, title, amountDelta, unit, status = "accepted", note = "" }) {
  if (!userId || !category || !sourceType || !title || !unit) return null;
  try {
    const rows = await supabaseRequest("/rest/v1/account_transactions", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({
        user_id: userId, category, source_type: sourceType,
        source_id: String(sourceId || randomUUID()), title: cleanText(title, 160),
        amount_delta: Number(amountDelta) || 0, unit: cleanText(unit, 20),
        status, note: cleanText(note, 500),
      }),
    });
    emitAccountTransactionUpdate(userId);
    return Array.isArray(rows) ? rows[0] : rows;
  } catch (error) {
    // The migration may not have been applied yet. Keep core account actions safe.
    console.warn("Could not record account transaction:", error.message);
    return null;
  }
}

async function awardRewardPoints({ userId, sourceType, sourceId, title, points, adminUserId, note = "" }) {
  const pointAmount = Math.max(0, Number(points) || 0);
  if (!userId || !sourceId || pointAmount <= 0) {
    throw new Error("A valid member, source action, and positive point amount are required for a reward.");
  }
  const memberBefore = await getAuthUserById(userId);
  if (!memberBefore) throw new Error("The member who submitted this action no longer exists.");
  const balanceBefore = Math.max(0, Number(memberBefore.reward_points) || 0);
  const rows = await supabaseRequest("/rest/v1/rpc/award_reward_points", {
    method: "POST",
    body: JSON.stringify({
      p_user_id: userId, p_source_type: sourceType, p_source_id: sourceId,
      p_title: title, p_points: pointAmount,
      p_admin_user_id: adminUserId, p_note: cleanText(note, 500),
    }),
  });
  const transaction = Array.isArray(rows) ? rows[0] : rows;
  if (!transaction || transaction.status !== "approved" || Number(transaction.points_delta) !== pointAmount) {
    throw new Error("The reward ledger did not confirm this point award.");
  }
  // Read the canonical membership record again before reporting success. This
  // prevents a public action from looking approved while its contributor was
  // not actually credited, and keeps every plan type on the same reward path.
  const memberAfter = await getAuthUserById(userId);
  const balanceAfter = Math.max(0, Number(memberAfter?.reward_points) || 0);
  if (balanceAfter < balanceBefore + pointAmount) {
    throw new Error("The reward ledger did not update the member point balance.");
  }
  emitAccountTransactionUpdate(userId);
  return { transaction, rewardPoints: balanceAfter };
}

let rewardReconciliationInFlight = false;

// Approval and points should never drift apart. This small server-side repair
// pass covers actions approved during a brief database/schema interruption and
// also repairs older approvals that predate the rewards feature. It only calls
// the atomic award function when the source has no approved ledger entry.
async function reconcileApprovedRewardPoints() {
  if (rewardReconciliationInFlight || !SUPABASE_URL || !SUPABASE_KEY) return;
  rewardReconciliationInFlight = true;
  try {
    const [submissionRows, reportRows] = await Promise.all([
      supabaseRequest("/rest/v1/game_code_submissions?status=eq.approved&select=id,submitter_user_id,reviewed_by_user_id,review_note&order=reviewed_at.desc&limit=250").catch((error) => {
        console.error("Could not read approved code submissions for reward reconciliation:", error.message);
        return [];
      }),
      supabaseRequest("/rest/v1/game_code_expiry_reports?status=eq.approved&select=id,reporter_user_id,reviewed_by_user_id,review_note&order=reviewed_at.desc&limit=250").catch((error) => {
        console.error("Could not read approved expiry reports for reward reconciliation:", error.message);
        return [];
      }),
    ]);
    const actions = [
      ...(Array.isArray(submissionRows) ? submissionRows : []).map((row) => ({
        userId: row.submitter_user_id, sourceType: "working_code", sourceId: row.id,
        title: "Working code approved", points: REWARD_POINT_AWARDS.working_code,
        adminUserId: row.reviewed_by_user_id, note: row.review_note || "",
      })),
      ...(Array.isArray(reportRows) ? reportRows : []).map((row) => ({
        userId: row.reporter_user_id, sourceType: "expired_code_report", sourceId: row.id,
        title: "Inactive code report approved", points: REWARD_POINT_AWARDS.expired_code_report,
        adminUserId: row.reviewed_by_user_id, note: row.review_note || "",
      })),
    ];
    for (const action of actions) {
      if (!action.userId || !action.sourceId) continue;
      let entries;
      try {
        entries = await supabaseRequest(`/rest/v1/reward_point_transactions?source_type=eq.${encodeURIComponent(action.sourceType)}&source_id=eq.${encodeURIComponent(action.sourceId)}&select=status&limit=1`);
      } catch (error) {
        console.error(`Could not read ${action.sourceType} reward ${action.sourceId}:`, error.message);
        continue;
      }
      if (Array.isArray(entries) && entries.some((entry) => entry.status === "approved")) continue;
      try {
        await awardRewardPoints(action);
        console.info(`Reconciled ${action.points} RBLX Points for approved ${action.sourceType}: ${action.sourceId}`);
      } catch (error) {
        console.error(`Could not reconcile ${action.sourceType} reward ${action.sourceId}:`, error.message);
      }
    }
  } finally {
    rewardReconciliationInFlight = false;
  }
}

const rewardReconciliationTimer = setInterval(() => { void reconcileApprovedRewardPoints(); }, 20_000);
if (typeof rewardReconciliationTimer.unref === "function") rewardReconciliationTimer.unref();
setTimeout(() => { void reconcileApprovedRewardPoints(); }, 2_000);

// Do this before changing the underlying code action. A successful approval
// must always have an available, atomic points ledger behind it.
async function assertRewardPointsReady() {
  try {
    const ready = await supabaseRequest("/rest/v1/rpc/reward_points_ready", { method: "POST", body: "{}" });
    if (ready !== true) throw new Error("Reward points storage is not ready.");
  } catch (error) {
    const setupError = new Error("RBLX Points are not configured yet. Run the current supabase-reward-points.sql in Supabase before approving this action.");
    setupError.statusCode = 503;
    setupError.cause = error;
    throw setupError;
  }
}

async function rejectPendingPointTransaction(sourceType, sourceId, adminUserId, note = "") {
  return supabaseRequest(`/rest/v1/reward_point_transactions?source_type=eq.${encodeURIComponent(sourceType)}&source_id=eq.${encodeURIComponent(sourceId)}&status=eq.pending`, {
    method: "PATCH", headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ status: "rejected", reviewed_by_user_id: adminUserId, reviewed_at: new Date().toISOString(), note: cleanText(note, 500), updated_at: new Date().toISOString() }),
  });
}

function publishCodesUpdate() {
  // Code-post visitors receive this event and re-fetch their open guide without
  // a page reload. No account or moderation data is included in the broadcast.
  io.emit("codes-updated", { updatedAt: new Date().toISOString() });
}

function isAuthStorageConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY && AUTH_JWT_SECRET);
}

function assertAuthStorageConfigured() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    const error = new Error("Supabase auth storage is not configured.");
    error.statusCode = 500;
    throw error;
  }

  if (!AUTH_JWT_SECRET) {
    const error = new Error("AUTH_JWT_SECRET is missing.");
    error.statusCode = 500;
    throw error;
  }
}

function getSanitizedAppBaseUrl() {
  const sanitizedBase = APP_BASE_URL.endsWith("/")
    ? APP_BASE_URL.slice(0, -1)
    : APP_BASE_URL;
  return sanitizedBase;
}

function isGoogleAuthConfigured() {
  return Boolean(GOOGLE_CLIENT_ID);
}

function buildGoogleAuthConfig() {
  return {
    enabled: isGoogleAuthConfigured(),
    clientId: GOOGLE_CLIENT_ID || null,
  };
}

function getSafePortalReturnUrl() {
  return `${getSanitizedAppBaseUrl()}/account`;
}

function getSafePurchaseSuccessUrl() {
  return `${getSanitizedAppBaseUrl()}/purchase-success?session_id={CHECKOUT_SESSION_ID}`;
}

function getSafeCheckoutSuccessUrl() {
  return getSafePurchaseSuccessUrl();
}

function getSafeCheckoutCancelUrl() {
  return `${getSafePortalReturnUrl()}?checkout=cancelled`;
}

function getSafeAiTokenStoreSuccessUrl() {
  return getSafePurchaseSuccessUrl();
}

function getSafeAiTokenStoreCancelUrl() {
  return `${getSanitizedAppBaseUrl()}/ai-tokens?checkout=cancelled`;
}

function getSafeDiscordBotStoreSuccessUrl() {
  return getSafePurchaseSuccessUrl();
}

function getSafeDiscordBotStoreCancelUrl() {
  return `${getSanitizedAppBaseUrl()}/discord-bot?checkout=cancelled`;
}

function wantsEmbeddedCheckout(req) {
  return req.body?.embedded === true || String(req.body?.checkoutMode || "").toLowerCase() === "embedded";
}

function buildCheckoutReturnOptions(req, successUrl, cancelUrl) {
  if (!wantsEmbeddedCheckout(req)) {
    return {
      success_url: successUrl,
      cancel_url: cancelUrl,
    };
  }
  return {
    ui_mode: "embedded",
    return_url: successUrl,
    // Always leave the embedded surface after a completed card payment too.
    // Without this, Stripe can keep card payments on its inline confirmation
    // state and never reach our purchase-success experience.
    redirect_on_completion: "always",
  };
}

async function loadStripeCheckoutPromotion(promotionCode) {
  const reference = promotionCode?.promotion?.coupon || promotionCode?.coupon;
  const couponId = typeof reference === "string" ? reference : reference?.id;
  const coupon = couponId ? await stripeClient.coupons.retrieve(couponId, { expand: ["applies_to", "currency_options"] }) : null;
  return { promotionCode, coupon };
}

function isActiveCheckoutPromotion({ promotionCode, coupon }) {
  const now = Date.now() / 1000;
  return Boolean(promotionCode?.active && coupon?.valid &&
    (!promotionCode.expires_at || promotionCode.expires_at > now) &&
    (!coupon.redeem_by || coupon.redeem_by > now) &&
    (promotionCode.max_redemptions == null || promotionCode.times_redeemed < promotionCode.max_redemptions) &&
    (coupon.max_redemptions == null || coupon.times_redeemed < coupon.max_redemptions));
}

function getCheckoutPromotionDiscount({ promotionCode, coupon }, user, purchase) {
  if (!isActiveCheckoutPromotion({ promotionCode, coupon })) return 0;
  const restrictedUser = coupon.metadata?.appUserId || promotionCode.metadata?.appUserId;
  if (restrictedUser && String(restrictedUser) !== String(user.id)) return 0;
  if (promotionCode.customer && promotionCode.customer !== purchase.customer) return 0;
  const requiredPrice = promotionCode.metadata?.checkoutPriceId;
  if (requiredPrice && requiredPrice !== purchase.priceId) return 0;
  const products = coupon.applies_to?.products || [];
  if (products.length && !products.includes(purchase.product)) return 0;
  const restrictions = promotionCode.restrictions || {};
  if (restrictions.first_time_transaction && purchase.hasPriorTransaction) return 0;
  const minimum = restrictions.currency_options?.[purchase.currency]?.minimum_amount ??
    (restrictions.minimum_amount_currency === purchase.currency ? restrictions.minimum_amount : null);
  if ((restrictions.minimum_amount != null && minimum == null) || (minimum != null && purchase.amount < minimum)) return 0;
  if (coupon.percent_off) return Math.round(purchase.amount * coupon.percent_off / 100);
  const amountOff = coupon.currency_options?.[purchase.currency]?.amount_off ??
    (coupon.currency === purchase.currency ? coupon.amount_off : 0);
  return Math.max(0, Math.min(purchase.amount, Number(amountOff) || 0));
}

async function getStripePromotionOptions(req, priceId, user, baseAmountCents, customerId, productId) {
  const code = normalizeCouponCode(req.body?.promotionCode);
  if (!code) return {};
  if (DISCORD_BOT_LICENSE_OFFERS.some((offer) => offer.code === code)) {
    throw Object.assign(new Error("This promotion code is only available through its Discord Bot license plan."), { statusCode: 400 });
  }
  const customer = customerId || "";
  const matches = await stripeClient.promotionCodes.list({ code, active: true, limit: 100 });
  const candidates = matches.data.filter((entry) => normalizeCouponCode(entry.code) === code);
  const match = candidates.find((entry) => customer && entry.customer === customer) || candidates.find((entry) => !entry.customer);
  if (!match) throw Object.assign(new Error("This promotion code is unavailable for this account."), { statusCode: 400 });
  const promotion = await loadStripeCheckoutPromotion(match);
  if (DISCORD_BOT_LICENSE_OFFERS.some((offer) => offer.couponId === promotion.coupon?.id)) {
    throw Object.assign(new Error("This coupon is only available through its Discord Bot license offer."), { statusCode: 400 });
  }
  const price = priceId ? await stripeClient.prices.retrieve(priceId) : null;
  const purchase = {
    amount: price?.unit_amount ?? baseAmountCents ?? 0,
    currency: price?.currency || "usd",
    product: (typeof price?.product === "string" ? price.product : price?.product?.id) || productId,
    priceId,
    customer,
  };
  const discountAmount = getCheckoutPromotionDiscount(promotion, user, purchase);
  if (!discountAmount) throw Object.assign(new Error("This promotion code cannot be used with this purchase."), { statusCode: 400 });
  const options = { discounts: [{ promotion_code: match.id }] };
  Object.defineProperty(options, "promotion", { value: { code, discountAmount, couponId: promotion.coupon.id } });
  return options;
}

function getStripeCheckoutPurchaseTitle(session) {
  const metadata = session?.metadata || {};
  const plan = String(metadata.plan || "").trim().toLowerCase();
  const interval = String(metadata.billingInterval || metadata.billingPeriod || "").trim().toLowerCase();
  if (plan === "plus" || plan === "pro") return `RBLXTools ${plan === "pro" ? "Pro" : "Plus"}${interval ? ` (${interval})` : ""}`;
  if (metadata.productType === "discord_bot_uses") return `RBLXTools Discord Bot — ${Number(metadata.discordBotUses || 0).toLocaleString("en-US")} uses`;
  if (metadata.productType === "discord_bot_unlimited") return `RBLXTools Discord Bot Unlimited${interval ? ` (${interval})` : ""}`;
  if (metadata.aiTokenQuantity) return `${Number(metadata.aiTokenQuantity || 0).toLocaleString("en-US")} AI tokens`;
  if (metadata.productName) return cleanText(metadata.productName, 160);
  return session?.mode === "subscription" ? "RBLXTools subscription" : "RBLXTools purchase";
}

async function recordStripeCheckoutPurchase(session) {
  const userId = String(session?.metadata?.appUserId || session?.client_reference_id || "").trim();
  const sessionId = String(session?.id || "").trim();
  if (!userId || !sessionId || String(session?.payment_status || "").toLowerCase() !== "paid") return null;
  try {
    const existing = await supabaseRequest(`/rest/v1/account_transactions?user_id=eq.${encodeURIComponent(userId)}&source_type=eq.stripe_checkout_payment&source_id=eq.${encodeURIComponent(sessionId)}&select=id&limit=1`);
    if (Array.isArray(existing) && existing.length) return existing[0];
  } catch (_error) {
    // The normal ledger writer below remains the fallback if the optional
    // display table has not been migrated yet.
  }
  return recordAccountTransaction({
    userId, category: "purchases", sourceType: "stripe_checkout_payment", sourceId: sessionId,
    title: getStripeCheckoutPurchaseTitle(session), amountDelta: -Math.abs(Number(session?.amount_total || 0)),
    unit: "usd_cents", status: "confirmed", note: "Paid securely with Stripe",
  });
}

// Stripe is the source of truth for both XP and cashback.  Never accept an
// amount, rank, or percentage from a checkout page/browser.
async function recordVerifiedRewardsPurchase(session) {
  const userId = String(session?.metadata?.appUserId || session?.client_reference_id || "").trim();
  const sourceId = String(session?.id || "").trim();
  const paidCents = Math.max(0, Number(session?.amount_total || 0));
  if (!userId || !sourceId || !paidCents) return null;
  const metadata = session?.metadata || {};
  const productType = String(metadata.productType || (metadata.aiTokenQuantity ? "ai_tokens" : session?.mode === "subscription" ? "membership" : "default")).trim() || "default";
  const paymentIntentId = typeof session?.payment_intent === "string" ? session.payment_intent : String(session?.payment_intent?.id || "");
  // Purchase XP uses the membership that was active when checkout began—not
  // the new plan being purchased. A first Plus purchase therefore earns the
  // normal 50 XP per $1; existing Plus and Pro members earn their own boost.
  const savedMultiplier = Number(metadata.priorXpMultiplier);
  const purchaseXpMultiplier = savedMultiplier === 2 ? 2 : savedMultiplier === 1.5 ? 1.5 : 1;
  return rewardsEngine.recordPurchase({
    userId, sourceId, productType,
    title: getStripeCheckoutPurchaseTitle(session),
    externalPaidCents: paidCents,
    paymentIntentId,
    metadata: { stripeSessionId: sourceId, currency: String(session?.currency || "usd").toLowerCase() },
    xpMultiplier: purchaseXpMultiplier,
  });
}

async function getStripeAffiliateDiscountOptions(req, user, priceId, baseAmountCents) {
  const code = normalizeReferralCode(req.body?.referralCode);
  if (!code || !STRIPE_AFFILIATE_COUPON_ID) return {};
  const referral = findReferralByCode(readReferralProgram(), code);
  if (!referral || String(referral.userId || "") === String(user?.id || "")) return {};
  if (referral.customCode === code) {
    const referrer = await getAuthUserById(referral.userId).catch(() => null);
    const membership = referrer ? await resolveMembershipSnapshot(referrer).catch(() => null) : null;
    if (!membership?.premiumActive || !["plus", "pro"].includes(String(membership.plan || "").toLowerCase())) return {};
  }

  const coupon = await stripeClient.coupons.retrieve(STRIPE_AFFILIATE_COUPON_ID);
  if (!coupon?.valid) return {};

  let priceAmount = Math.max(0, Number(baseAmountCents) || 0);
  let priceCurrency = "usd";
  let product = null;
  if (priceId) {
    const price = await stripeClient.prices.retrieve(priceId);
    priceAmount = Math.max(0, Number(price?.unit_amount) || 0);
    priceCurrency = String(price?.currency || "usd").toLowerCase();
    product = typeof price?.product === "string" ? price.product : price?.product?.id;
  }
  const allowedProducts = Array.isArray(coupon.applies_to?.products) ? coupon.applies_to.products : [];
  if (allowedProducts.length && (!product || !allowedProducts.includes(product))) return {};
  const amountOff = Math.max(0, Number(coupon.amount_off ?? coupon.currency_options?.[priceCurrency]?.amount_off ?? 0) || 0);
  const discountAmount = coupon.percent_off
    ? Math.round(priceAmount * (Number(coupon.percent_off) / 100))
    : Math.min(priceAmount, amountOff);
  if (!discountAmount) return {};

  const options = { discounts: [{ coupon: coupon.id }] };
  Object.defineProperty(options, "promotion", {
    value: { code: "Affiliate discount", discountAmount, couponId: coupon.id, couponAmountOff: amountOff, couponPercentOff: coupon.percent_off ?? null, checkoutPriceId: priceId || null, checkoutProductId: product, checkoutPriceAmount: priceAmount, checkoutCurrency: priceCurrency, affiliate: true },
    enumerable: false,
  });
  return options;
}

async function getStripeCheckoutDiscountOptions(req, user, priceId, baseAmountCents, customerId) {
  if (normalizeCouponCode(req.body?.promotionCode)) return getStripePromotionOptions(req, priceId, user, baseAmountCents, customerId);
  if (req.body?.skipAutomaticDiscount === true) return {};
  return getStripeAffiliateDiscountOptions(req, user, priceId, baseAmountCents);
}

function assertStripePromotionDiscount(req, checkoutSession) {
  if (!normalizeCouponCode(req.body?.promotionCode)) return;
  if (Number(checkoutSession?.total_details?.amount_discount || 0) > 0) return;
  const error = new Error("This promotion code is not valid for this purchase.");
  error.statusCode = 400;
  throw error;
}

function assertStripePortalConfigured() {
  if (!STRIPE_SECRET_KEY || !stripeClient) {
    const error = new Error("Stripe customer portal is not configured.");
    error.statusCode = 500;
    throw error;
  }
}

function assertStripeCheckoutConfigured() {
  assertStripePortalConfigured();

  if (!STRIPE_PRICE_ID) {
    const error = new Error("Stripe checkout is not configured.");
    error.statusCode = 500;
    throw error;
  }
}

function assertStripeEmbeddedCheckoutConfigured() {
  assertStripePortalConfigured();
  if (!STRIPE_PUBLISHABLE_KEY) {
    const error = new Error("Stripe embedded checkout is missing the publishable key.");
    error.statusCode = 500;
    throw error;
  }
}

function assertDiscordBotUnlimitedCheckoutConfigured() {
  assertStripePortalConfigured();
  if (!STRIPE_DISCORD_BOT_UNLIMITED_PRICE_IDS.size) {
    const error = new Error("The Discord Bot Unlimited Stripe price is not configured yet.");
    error.statusCode = 503;
    throw error;
  }
}

function assertStripeWebhookConfigured() {
  assertStripePortalConfigured();

  if (!STRIPE_WEBHOOK_SECRET) {
    const error = new Error("Stripe webhook is not configured.");
    error.statusCode = 500;
    throw error;
  }
}

function isPremiumStatus(status) {
  return ["active", "trialing"].includes(String(status || "").toLowerCase());
}

function getPlanForSubscriptionStatus(status) {
  return isPremiumStatus(status) ? "plus" : "free";
}

function normalizeMembershipPlan(value) {
  return String(value || "").trim().toLowerCase() === "pro" ? "pro" : "plus";
}

function isProMember(user) {
  return String(user?.plan || "").trim().toLowerCase() === "pro";
}

function isPlusPlan(plan) {
  return String(plan || "").trim().toLowerCase() === "plus";
}

function getAIThumbnailHistoryLimit(membership) {
  return String(membership?.plan || "").toLowerCase() === "pro" ? 30 : membership?.premiumActive ? 10 : 3;
}

function getAIUGCHistoryLimit(membership) {
  if (!membership?.premiumActive) return 3;
  return String(membership.plan || "").toLowerCase() === "pro" ? 18 : 8;
}

function getAITokenGenerationCost(cost, membership) {
  const baseCost = Math.max(1, Number.parseInt(cost, 10) || 1);
  const plan = String(membership?.plan || "").toLowerCase();
  const isPro = Boolean(membership?.premiumActive) && plan === "pro";
  const isPlus = Boolean(membership?.premiumActive) && plan === "plus";
  if (isPro) return Math.max(1, Math.ceil(baseCost * 0.8));
  if (isPlus) return Math.max(1, Math.ceil(baseCost * 0.9));
  return baseCost;
}

function getStripeSubscriptionPlan(subscription) {
  const metadataPlan = String(subscription?.metadata?.plan || "").trim().toLowerCase();
  const items = Array.isArray(subscription?.items?.data) ? subscription.items.data : [];
  const hasProProduct = items.some((item) => {
    const product = item?.price?.product;
    const productId = typeof product === "string" ? product : product?.id;
    return Boolean(STRIPE_PRO_PRODUCT_ID && productId === STRIPE_PRO_PRODUCT_ID);
  });
  return metadataPlan === "pro" || hasProProduct ? "pro" : "plus";
}

function getAITokenBalance(user) {
  const parsed = Number.parseInt(user?.ai_token_balance, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : AI_TOKEN_DEFAULT_BALANCE;
}

async function ensureSufficientAITokens(userId, cost, errorMessage = "No AI tokens available.") {
  const normalizedCost = Math.max(1, Number.parseInt(cost, 10) || 1);
  const user = await getAuthUserById(userId);
  if (!user) {
    const error = new Error("User not found.");
    error.statusCode = 401;
    throw error;
  }
  const balance = getAITokenBalance(user);
  if (balance < normalizedCost) {
    const error = new Error(errorMessage);
    error.statusCode = 402;
    error.aiTokens = balance;
    throw error;
  }
  return balance;
}

function getAITokenPackage(packageKey) {
  return AI_TOKEN_PACKAGES.find((item) => item.key === String(packageKey || "").trim()) || null;
}

function readJsonFile(filePath, fallbackValue) {
  try {
    if (!fs.existsSync(filePath)) return fallbackValue;
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : fallbackValue;
  } catch (_error) {
    return fallbackValue;
  }
}

function writeJsonFile(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = filePath + ".tmp";
  fs.writeFileSync(tempPath, JSON.stringify(value, null, 2) + "\n", "utf8");
  fs.renameSync(tempPath, filePath);
}

const PUBLIC_TOOL_RETRY_MESSAGE = "We couldn't fetch that Roblox asset right now. Please try again shortly.";

function redactToolRuntimeMessage(value) {
  return String(value || "Unknown tool error")
    .replace(/\.ROBLOSECURITY\s*=\s*[^\s;,]+/gi, ".ROBLOSECURITY=[redacted]")
    .replace(/ROBLOSECURITY\s+cookie/gi, "server authentication")
    .slice(0, 500);
}

function recordToolRuntimeError(req, { tool, assetId, error, status }) {
  try {
    const state = readJsonFile(TOOL_RUNTIME_ERROR_PATH, { entries: [] });
    const entries = Array.isArray(state.entries) ? state.entries : [];
    entries.push({
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      tool: cleanText(tool, 80) || "unknown-tool",
      assetId: String(assetId || "").replace(/\D/g, "").slice(0, 30),
      route: cleanText(req?.originalUrl || req?.path || "", 240),
      method: cleanText(req?.method || "GET", 12),
      status: Number(status) || 500,
      message: redactToolRuntimeMessage(error?.message || error),
      robloxCredentialConfigured: Boolean(ROBLOSECURITY),
    });
    writeJsonFile(TOOL_RUNTIME_ERROR_PATH, { entries: entries.slice(-150) });
  } catch (loggingError) {
    console.error("Could not record tool runtime error:", loggingError.message);
  }
}

function sendToolRuntimeError(req, res, { tool, assetId, error, status = 502 }) {
  recordToolRuntimeError(req, { tool, assetId, error, status });
  return res.status(status).json({ error: PUBLIC_TOOL_RETRY_MESSAGE });
}

function savePublicToolActivityPreview(dataUrl, activityId) {
  const match = String(dataUrl || "").match(/^data:image\/(png|jpe?g|webp);base64,([a-z0-9+/=]+)$/i);
  if (!match) return "";
  const buffer = Buffer.from(match[2], "base64");
  // Public activity cards use a deliberately small, display-only preview.
  if (!buffer.length || buffer.length > 500 * 1024) return "";
  const mime = detectImageMime("", buffer);
  const extension = mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "";
  if (!extension) return "";
  fs.mkdirSync(TOOL_ACTIVITY_PREVIEW_DIR, { recursive: true });
  fs.writeFileSync(path.join(TOOL_ACTIVITY_PREVIEW_DIR, `${activityId}.${extension}`), buffer);
  return `/tool-activity-previews/${activityId}.${extension}`;
}

function readPublicToolActivityFeed() {
  const state = readJsonFile(TOOL_ACTIVITY_FEED_PATH, { activities: [] });
  const oldestAllowed = Date.now() - (14 * 24 * 60 * 60 * 1000);
  return (Array.isArray(state.activities) ? state.activities : [])
    .filter((entry) => entry && typeof entry === "object" && Number(entry.createdAt) >= oldestAllowed)
    .slice(-80);
}

async function recordPublicToolActivity({ toolKey, user, fallbackName, assetId, preview }) {
  const label = allowedToolActivityLabels[toolKey];
  if (!label) return null;

  const requestedId = String(assetId || "").replace(/\D/g, "").slice(0, 30);
  const allowedKinds = new Set(["clothing", "background", "ugc", "media", "audio", "animation"]);
  const requestedKind = String(preview?.kind || "").toLowerCase();
  const kind = allowedKinds.has(requestedKind) ? requestedKind : toolKey === "template-downloader" ? "clothing" : toolKey === "background-changer" ? "background" : toolKey === "animation-spoofer" ? "animation" : toolKey === "audio-downloader" ? "audio" : toolKey === "ugc-downloader" ? "ugc" : "media";
  const requestedImageUrl = String(preview?.imageUrl || "").trim();
  let imageUrl = isAllowedRobloxMediaUrl(requestedImageUrl) ? requestedImageUrl : "";
  if (!imageUrl && requestedId && kind !== "clothing" && kind !== "background") {
    imageUrl = await getRobloxAssetThumbnailUrl(requestedId) || "";
  }

  const actorName = user ? getActionTargetLabel(user) : cleanText(fallbackName, displayNameLength) || "Guest";
  const entryId = randomUUID();
  if (!imageUrl && kind === "background") imageUrl = savePublicToolActivityPreview(preview?.imageDataUrl, entryId);
  const entry = {
    id: entryId,
    tool: toolKey,
    label,
    actorName,
    actorUserId: user ? String(user.id || "") : "",
    assetId: requestedId,
    preview: {
      kind,
      imageUrl,
      label: cleanText(preview?.label, 100),
    },
    createdAt: Date.now(),
  };
  const activities = readPublicToolActivityFeed();
  const duplicate = activities.slice().reverse().find((existing) => (
    existing?.tool === toolKey &&
    String(existing?.assetId || "") === requestedId &&
    String(existing?.actorName || "") === actorName &&
    Date.now() - Number(existing?.createdAt || 0) < 20_000
  ));
  if (duplicate) return duplicate;
  activities.push(entry);
  writeJsonFile(TOOL_ACTIVITY_FEED_PATH, { activities: activities.slice(-80) });
  return entry;
}

function readReferralProgram() {
  const state = readJsonFile(REFERRAL_PROGRAM_PATH, { referrals: [], attributions: [], commissions: [], payoutRequests: [], referralSessions: [], referralOptOuts: [], wheelTickets: [], wheelSpins: [] });
  return {
    referrals: Array.isArray(state.referrals) ? state.referrals : [],
    attributions: Array.isArray(state.attributions) ? state.attributions : [],
    registrationCodes: Array.isArray(state.registrationCodes) ? state.registrationCodes : [],
    commissions: Array.isArray(state.commissions) ? state.commissions : [],
    payoutRequests: Array.isArray(state.payoutRequests) ? state.payoutRequests : [],
    referralSessions: Array.isArray(state.referralSessions) ? state.referralSessions : [],
    referralOptOuts: Array.isArray(state.referralOptOuts) ? state.referralOptOuts : [],
    wheelTickets: Array.isArray(state.wheelTickets) ? state.wheelTickets : [],
    wheelSpins: Array.isArray(state.wheelSpins) ? state.wheelSpins : [],
  };
}

// Rewards state is server-owned and stored outside the deploy checkout.  The
// only value that reaches the member cash balance is released through the
// service-only Supabase RPC in releaseMatureRewardsCashback below.
const rewardsEngine = createRewardsEngine({
  readJsonFile,
  writeJsonFile,
  statePath: REWARDS_LEVELING_PATH,
  randomUUID,
  timeZone: String(process.env.REWARDS_TIME_ZONE || "America/Chicago").trim() || "America/Chicago",
});
app.get("/global-shell.js", (_req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  return res.sendFile(path.join(__dirname, "global-shell.js"));
});

async function creditMatureRewardsCashback(entry) {
  try {
    const rows = await supabaseRequest("/rest/v1/rpc/credit_rewards_cashback", {
      method: "POST",
      body: JSON.stringify({ p_user_id: entry.userId, p_cashback_id: entry.id, p_cash_cents: entry.cashbackCents }),
    });
    const result = Array.isArray(rows) ? rows[0] : rows;
    if (!result || !Number.isFinite(Number(result.rblxtools_cash_cents))) throw new Error("Cashback credit was not confirmed.");
    await recordAccountTransaction({ userId: entry.userId, category: "cashback", sourceType: "rewards_cashback", sourceId: entry.id, title: entry.title, amountDelta: entry.cashbackCents, unit: "usd_cents", status: "confirmed", note: "Verified purchase cashback released after the holding period." });
    return { credited: Boolean(result.credited), alreadyCredited: !Boolean(result.credited) };
  } catch (error) {
    console.warn("Could not release rewards cashback:", error.message);
    return { credited: false };
  }
}

setTimeout(() => { rewardsEngine.releaseMatureCashback(creditMatureRewardsCashback).catch((error) => console.warn("Could not start cashback release:", error.message)); }, 20000).unref();
setInterval(() => { rewardsEngine.releaseMatureCashback(creditMatureRewardsCashback).catch((error) => console.warn("Could not run cashback release:", error.message)); }, 60 * 60 * 1000).unref();

// The timer creates one short, server-owned claim window every thirty minutes.
// Reads and claims also call ensureGlobalBounty so the schedule recovers cleanly
// after a server restart without requiring a browser to remain open.
setInterval(() => { try { ensureGlobalBounty(); } catch (error) { console.warn("Could not refresh global bounty:", error.message); } }, 15000).unref();

function writeReferralProgram(state) {
  writeJsonFile(REFERRAL_PROGRAM_PATH, {
    referrals: (state.referrals || []).slice(-10000),
    attributions: (state.attributions || []).slice(-25000),
    registrationCodes: state.registrationCodes || [],
    commissions: (state.commissions || []).slice(-25000),
    payoutRequests: (state.payoutRequests || []).slice(-10000),
    referralSessions: (state.referralSessions || []).slice(-25000),
    referralOptOuts: (state.referralOptOuts || []).slice(-10000),
    wheelTickets: (state.wheelTickets || []).slice(-50000),
    wheelSpins: (state.wheelSpins || []).slice(-50000),
  });
}

function normalizeReferralCode(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
}

function findReferralByCode(state, code) {
  return (state?.referrals || []).find((entry) => entry.code === code || entry.customCode === code) || null;
}

// Account registration claims are separate from purchase commission records.
function getRegistrationReferral(user, state = readReferralProgram()) {
  const userId = String(user.id);
  const claim = state.registrationCodes.find(entry => String(entry.userId) === userId);
  const created = Date.parse(user.created_at);
  const expires = created + 30 * 86400000;
  const optedOut = claim && state.referralOptOuts.some(entry =>
    String(entry.buyerUserId) === userId && String(entry.referrerUserId) === String(claim.referrerUserId));
  const owner = claim && state.referrals.find(entry => String(entry.userId) === String(claim.referrerUserId));
  return {
    code: claim?.code || "",
    activeCode: owner && !optedOut ? (findReferralByCode(state, claim.code)?.userId === owner.userId ? claim.code : owner.code) : "",
    eligible: !claim && Number.isFinite(expires) && Date.now() < expires,
    expiresAt: Number.isFinite(expires) ? new Date(expires).toISOString() : null,
  };
}

async function validateRegistrationReferral(value, userId = "") {
  if (!String(value || "").trim()) return null;
  const details = await validateWheelReferralCode(readReferralProgram(), userId, value);
  if (!details) {
    const error = new Error("Enter a valid affiliate code from another creator.");
    error.statusCode = 400;
    throw error;
  }
  return details;
}

function saveRegistrationReferral(user, details) {
  const state = readReferralProgram();
  if (!getRegistrationReferral(user, state).eligible) {
    const error = new Error("Affiliate codes can be added once, within 30 days of signing up.");
    error.statusCode = 409;
    throw error;
  }
  const referral = state.referrals.find(entry => String(entry.userId) === String(details.referral.userId));
  if (!referral || String(referral.userId) === String(user.id)) {
    const error = new Error("That affiliate code is no longer available.");
    error.statusCode = 400;
    throw error;
  }
  state.registrationCodes.push({ userId: String(user.id), referrerUserId: String(referral.userId), code: details.code, createdAt: new Date().toISOString() });
  writeReferralProgram(state);
  return getRegistrationReferral(user, state);
}

// Wheel odds are deliberately selected in two steps: first the rarity, then
// a uniformly random reward within that rarity. This keeps the published odds
// stable even when a reward group contains a different number of prizes.
const WHEEL_RARITIES = Object.freeze([
  { key: "common", label: "Common", probability: 31, color: "#91a7c5" },
  { key: "uncommon", label: "Uncommon", probability: 30, color: "#6ee5c1" },
  { key: "rare", label: "Rare", probability: 20, color: "#63a8ff" },
  { key: "epic", label: "Epic", probability: 10, color: "#bf7dff" },
  { key: "legendary", label: "Legendary", probability: 5, color: "#ffbf58" },
  { key: "mythic", label: "Mythic", probability: 3, color: "#ff69a7" },
  { key: "jackpot", label: "Jackpot", probability: 1, color: "#ff596d" },
]);
const WHEEL_RARITY_BY_KEY = Object.freeze(Object.fromEntries(WHEEL_RARITIES.map((rarity) => [rarity.key, rarity])));

function wheelPrize(rarity, id, label, kind, value, extra = {}) {
  const definition = WHEEL_RARITY_BY_KEY[rarity];
  return Object.freeze({ id: `${rarity}-${id}`, rarity, rarityLabel: definition.label, label, kind, color: definition.color, ...value, ...extra });
}

function wheelRewardList(rarity, values) {
  return values.map(([id, label, kind, value, extra]) => wheelPrize(rarity, id, label, kind, value, extra));
}

const WHEEL_OF_FORTUNE_PRIZES = Object.freeze([
  ...wheelRewardList("common", [
    ["coupon-10", "10% off coupon", "coupon", { percentOff: 10 }], ["plus-1", "1 day of Plus", "membership", { plan: "plus", days: 1 }], ["pro-1", "1 day of Pro", "membership", { plan: "pro", days: 1 }], ["bot-1", "1 day Discord Bot license", "discord_license", { days: 1 }], ["xp-50", "50 XP", "xp", { amount: 50 }], ["xp-100", "100 XP", "xp", { amount: 100 }], ["xp-250", "250 XP", "xp", { amount: 250 }], ["points-50", "50 RBLX Points", "points", { amount: 50 }], ["points-100", "100 RBLX Points", "points", { amount: 100 }], ["tokens-25", "25 AI Tokens", "tokens", { amount: 25 }], ["tokens-50", "50 AI Tokens", "tokens", { amount: 50 }],
  ]),
  ...wheelRewardList("uncommon", [
    ["coupon-15", "15% off coupon", "coupon", { percentOff: 15 }], ["plus-3", "3 days of Plus", "membership", { plan: "plus", days: 3 }], ["pro-3", "3 days of Pro", "membership", { plan: "pro", days: 3 }], ["bot-3", "3 day Discord Bot license", "discord_license", { days: 3 }], ["xp-250", "250 XP", "xp", { amount: 250 }], ["xp-350", "350 XP", "xp", { amount: 350 }], ["xp-500", "500 XP", "xp", { amount: 500 }], ["points-50", "50 RBLX Points", "points", { amount: 50 }], ["points-100", "100 RBLX Points", "points", { amount: 100 }], ["points-250", "250 RBLX Points", "points", { amount: 250 }], ["tokens-50", "50 AI Tokens", "tokens", { amount: 50 }], ["tokens-100", "100 AI Tokens", "tokens", { amount: 100 }], ["tokens-200", "200 AI Tokens", "tokens", { amount: 200 }],
  ]),
  ...wheelRewardList("rare", [
    ["coupon-20", "20% off coupon", "coupon", { percentOff: 20 }], ["plus-7", "7 days of Plus", "membership", { plan: "plus", days: 7 }], ["pro-7", "7 days of Pro", "membership", { plan: "pro", days: 7 }], ["bot-7", "7 day Discord Bot license", "discord_license", { days: 7 }], ["xp-500", "500 XP", "xp", { amount: 500 }], ["xp-1000", "1,000 XP", "xp", { amount: 1000 }], ["xp-2000", "2,000 XP", "xp", { amount: 2000 }], ["xp-3000", "3,000 XP", "xp", { amount: 3000 }], ["points-125", "125 RBLX Points", "points", { amount: 125 }], ["points-250", "250 RBLX Points", "points", { amount: 250 }], ["points-500", "500 RBLX Points", "points", { amount: 500 }], ["tokens-125", "125 AI Tokens", "tokens", { amount: 125 }], ["tokens-175", "175 AI Tokens", "tokens", { amount: 175 }], ["tokens-250", "250 AI Tokens", "tokens", { amount: 250 }],
  ]),
  ...wheelRewardList("epic", [
    ["coupon-25", "25% off coupon", "coupon", { percentOff: 25 }], ["plus-14", "14 days of Plus", "membership", { plan: "plus", days: 14 }], ["pro-14", "14 days of Pro", "membership", { plan: "pro", days: 14 }], ["bot-14", "14 day Discord Bot license", "discord_license", { days: 14 }], ["xp-3000", "3,000 XP", "xp", { amount: 3000 }], ["xp-4000", "4,000 XP", "xp", { amount: 4000 }], ["xp-5000", "5,000 XP", "xp", { amount: 5000 }], ["points-500", "500 RBLX Points", "points", { amount: 500 }], ["points-750", "750 RBLX Points", "points", { amount: 750 }], ["points-1000", "1,000 RBLX Points", "points", { amount: 1000 }], ["tokens-250", "250 AI Tokens", "tokens", { amount: 250 }], ["tokens-375", "375 AI Tokens", "tokens", { amount: 375 }], ["tokens-500", "500 AI Tokens", "tokens", { amount: 500 }],
  ]),
  ...wheelRewardList("legendary", [
    ["coupon-50", "50% off coupon", "coupon", { percentOff: 50 }], ["plus-31", "31 days of Plus", "membership", { plan: "plus", days: 31 }], ["pro-31", "31 days of Pro", "membership", { plan: "pro", days: 31 }], ["bot-31", "31 day Discord Bot license", "discord_license", { days: 31 }], ["xp-5000", "5,000 XP", "xp", { amount: 5000 }], ["xp-7500", "7,500 XP", "xp", { amount: 7500 }], ["xp-10000", "10,000 XP", "xp", { amount: 10000 }], ["points-1000", "1,000 RBLX Points", "points", { amount: 1000 }], ["points-1250", "1,250 RBLX Points", "points", { amount: 1250 }], ["points-1500", "1,500 RBLX Points", "points", { amount: 1500 }], ["tokens-500", "500 AI Tokens", "tokens", { amount: 500 }], ["tokens-750", "750 AI Tokens", "tokens", { amount: 750 }], ["tokens-1000", "1,000 AI Tokens", "tokens", { amount: 1000 }],
  ]),
  ...wheelRewardList("mythic", [
    ["coupon-75", "75% off coupon", "coupon", { percentOff: 75 }], ["plus-60", "60 days of Plus", "membership", { plan: "plus", days: 60 }], ["pro-60", "60 days of Pro", "membership", { plan: "pro", days: 60 }], ["bot-60", "60 day Discord Bot license", "discord_license", { days: 60 }], ["xp-10000", "10,000 XP", "xp", { amount: 10000 }], ["xp-25000", "25,000 XP", "xp", { amount: 25000 }], ["xp-50000", "50,000 XP", "xp", { amount: 50000 }], ["points-1500", "1,500 RBLX Points", "points", { amount: 1500 }], ["points-2500", "2,500 RBLX Points", "points", { amount: 2500 }], ["points-5000", "5,000 RBLX Points", "points", { amount: 5000 }], ["tokens-1500", "1,500 AI Tokens", "tokens", { amount: 1500 }], ["tokens-2000", "2,000 AI Tokens", "tokens", { amount: 2000 }], ["tokens-2500", "2,500 AI Tokens", "tokens", { amount: 2500 }],
  ]),
  ...wheelRewardList("jackpot", [
    ["coupon-100", "100% off coupon", "coupon", { percentOff: 100 }, { jackpotProbability: .01 }], ["xp-100000", "100,000 XP", "xp", { amount: 100000 }, { jackpotProbability: .45 }], ["xp-250000", "250,000 XP", "xp", { amount: 250000 }, { jackpotProbability: .15 }], ["xp-500000", "500,000 XP", "xp", { amount: 500000 }, { jackpotProbability: .10 }], ["xp-1500000", "1,500,000 XP", "xp", { amount: 1500000 }, { jackpotProbability: .01 }], ["points-12500", "12,500 RBLX Points", "points", { amount: 12500 }, { jackpotProbability: .10 }], ["points-25000", "25,000 RBLX Points", "points", { amount: 25000 }, { jackpotProbability: .05 }], ["tokens-5000", "5,000 AI Tokens", "tokens", { amount: 5000 }, { jackpotProbability: .09 }], ["bot-365", "365 day Discord Bot license", "discord_license", { days: 365 }, { jackpotProbability: .02 }], ["plus-365", "365 days of Plus", "membership", { plan: "plus", days: 365 }, { jackpotProbability: .01 }], ["pro-365", "365 days of Pro", "membership", { plan: "pro", days: 365 }, { jackpotProbability: .01 }],
  ]),
]);

function getWheelPrizeProbability(prize) {
  const rarity = WHEEL_RARITY_BY_KEY[prize.rarity];
  if (!rarity) return 0;
  const rarityPrizes = WHEEL_OF_FORTUNE_PRIZES.filter((item) => item.rarity === prize.rarity);
  const probabilityWithinRarity = prize.rarity === "jackpot"
    ? Number(prize.jackpotProbability || 0)
    : (rarityPrizes.length ? 1 / rarityPrizes.length : 0);
  return Number((Number(rarity.probability || 0) * probabilityWithinRarity).toFixed(4));
}

function getPublishedWheelPrizes() {
  return WHEEL_OF_FORTUNE_PRIZES.map((prize) => ({ ...prize, probability: getWheelPrizeProbability(prize) }));
}

function getWheelPrizeById(prizeId) {
  return WHEEL_OF_FORTUNE_PRIZES.find((prize) => prize.id === String(prizeId || "")) || null;
}

function isWheelPrizeAvailable(prize) {
  // A coupon cannot be granted unless Stripe is available.  Keeping an
  // unavailable prize out of the draw means a wheel spin never fails after a
  // ticket has already been consumed.
  return prize.kind !== "coupon" || Boolean(stripeClient);
}

function chooseWheelPrize() {
  const roll = randomBytes(4).readUInt32BE(0) / 0x100000000 * 100;
  let cursor = 0;
  let selected = WHEEL_RARITIES[WHEEL_RARITIES.length - 1];
  for (const rarity of WHEEL_RARITIES) {
    cursor += rarity.probability;
    if (roll < cursor) { selected = rarity; break; }
  }
  const rewards = WHEEL_OF_FORTUNE_PRIZES.filter((prize) => prize.rarity === selected.key && isWheelPrizeAvailable(prize));
  if (!rewards.length) throw new Error("No Wheel of Fortune rewards are currently available.");
  if (selected.key !== "jackpot") return rewards[randomBytes(4).readUInt32BE(0) % rewards.length];
  const jackpotWeight = rewards.reduce((total, prize) => total + Number(prize.jackpotProbability || 0), 0);
  const jackpotRoll = (randomBytes(4).readUInt32BE(0) / 0x100000000) * jackpotWeight;
  cursor = 0;
  for (const prize of rewards) {
    cursor += Number(prize.jackpotProbability || 0);
    if (jackpotRoll < cursor) return prize;
  }
  return rewards[0];
}

function getAvailableWheelTickets(state, userId) {
  return (state.wheelTickets || []).filter((ticket) => String(ticket.userId || "") === String(userId || "") && !ticket.spentAt && ticket.status !== "spinning");
}

async function validateWheelReferralCode(state, userId, value) {
  // Accept either the short code or the complete referral URL.  The wheel is
  // frequently opened directly from a creator's link, and pasting that link
  // into the add-spin dialog should behave exactly like entering its code.
  let rawValue = String(value || "").trim();
  try {
    const referralUrl = new URL(rawValue);
    rawValue = referralUrl.searchParams.get("ref") || referralUrl.searchParams.get("promo") || referralUrl.searchParams.get("code") || rawValue;
  } catch (_error) {
    const match = rawValue.match(/[?&](?:ref|promo|code)=([^&#\s]+)/i);
    if (match) rawValue = decodeURIComponent(match[1]);
  }
  const code = normalizeReferralCode(rawValue);
  const referral = findReferralByCode(state, code);
  if (!code || !referral || String(referral.userId || "") === String(userId || "")) return null;
  if (referral.customCode === code) {
    const referrer = await getAuthUserById(referral.userId).catch(() => null);
    const membership = referrer ? await resolveMembershipSnapshot(referrer).catch(() => null) : null;
    if (!membership?.premiumActive || !["plus", "pro"].includes(String(membership.plan || "").toLowerCase())) return null;
  }
  return { code, referral };
}

function issueWheelReferralTicket(state, userId, code, referral) {
  const memberId = String(userId || "");
  // Referral spins are intentionally limited to one per member, so swapping
  // codes cannot be used to farm the reward pool.
  if ((state.wheelTickets || []).some((ticket) => String(ticket.userId || "") === memberId && ticket.sourceType === "affiliate")) return null;
  const ticket = { id: randomUUID(), userId: memberId, sourceType: "affiliate", referralCode: code, referrerUserId: String(referral.userId || ""), createdAt: new Date().toISOString(), spentAt: null, status: "available" };
  state.wheelTickets.push(ticket);
  return ticket;
}

async function createWheelCoupon(user, prize, spinId) {
  if (!stripeClient) throw new Error("Wheel coupons are unavailable until Stripe is configured.");
  const percentOff = Math.max(1, Math.min(100, Math.round(Number(prize.percentOff) || 0)));
  const expiresAt = Math.floor((Date.now() + 7 * 86400000) / 1000);
  const coupon = await stripeClient.coupons.create({
    percent_off: percentOff, duration: "once", max_redemptions: 1, redeem_by: expiresAt,
    name: `Wheel reward — ${percentOff}% off`, metadata: { type: "wheel_of_fortune", appUserId: String(user.id), spinId: String(spinId), eligiblePurchases: "all_non_renewal" },
  }, { idempotencyKey: `wheel-coupon-${spinId}` });
  const code = `WHEEL${randomBytes(5).toString("hex").toUpperCase()}`;
  const promotion = await stripeClient.promotionCodes.create({ coupon: coupon.id, code, max_redemptions: 1, expires_at: expiresAt });
  return { code: promotion.code, expiresAt: new Date(expiresAt * 1000).toISOString() };
}

async function awardWheelPrize(user, prize, spinId) {
  if (prize.kind === "tokens") {
    const updated = await updateAuthUserFields(user.id, { ai_token_balance: getAITokenBalance(user) + Number(prize.amount || 0) });
    if (!updated) throw new Error("Could not add AI tokens to this account.");
    await recordAccountTransaction({ userId: user.id, category: "ai_tokens", sourceType: "wheel_of_fortune", sourceId: spinId, title: "Wheel of Fortune reward", amountDelta: Number(prize.amount || 0), unit: "tokens", status: "accepted", note: prize.label });
    return { label: prize.label };
  }
  if (prize.kind === "points") {
    const updated = await updateAuthUserFields(user.id, { reward_points: Math.max(0, Number(user.reward_points) || 0) + Number(prize.amount || 0) });
    if (!updated) throw new Error("Could not add RBLX Points to this account.");
    await recordAccountTransaction({ userId: user.id, category: "points", sourceType: "wheel_of_fortune", sourceId: spinId, title: "Wheel of Fortune reward", amountDelta: Number(prize.amount || 0), unit: "points", status: "accepted", note: prize.label });
    return { label: prize.label };
  }
  if (prize.kind === "xp") {
    rewardsEngine.recordActivity({ userId: user.id, sourceKey: `wheel-of-fortune:${spinId}`, action: "wheel_of_fortune", title: "Wheel of Fortune reward", amount: Number(prize.amount || 0), note: prize.label });
    await recordAccountTransaction({ userId: user.id, category: "xp", sourceType: "wheel_of_fortune", sourceId: spinId, title: "Wheel of Fortune reward", amountDelta: Number(prize.amount || 0), unit: "xp", status: "accepted", note: prize.label });
    return { label: prize.label };
  }
  if (prize.kind === "membership") {
    const grant = prize.plan === "pro"
      ? await grantComplimentaryProToUser(user.id, Number(prize.days || 0), "complimentary")
      : await grantComplimentaryPlusToUser(user.id, Number(prize.days || 0), "complimentary");
    const listPriceCents = (prize.plan === "pro" ? 500 : 100) * Math.max(1, Math.ceil(Number(prize.days || 0) / 31));
    await recordAccountTransaction({ userId: user.id, category: "purchases", sourceType: "wheel_of_fortune", sourceId: spinId, title: `Wheel reward — ${prize.label}`, amountDelta: 0, unit: "usd_cents", status: "accepted", note: `${prize.label}; expires ${grant.expiresAt.slice(0, 10)} [wheel-list-price:${listPriceCents}]` });
    return { label: prize.label, expiresAt: grant.expiresAt };
  }
  if (prize.kind === "discord_license") {
    const license = await grantAdminDiscordBotLicense({ appUserId: user.id, plan: "wheel", days: Number(prize.days || 0), issuedBy: `wheel:${spinId}` });
    await recordAccountTransaction({ userId: user.id, category: "discord_bot", sourceType: "wheel_of_fortune", sourceId: spinId, title: "Wheel of Fortune reward", amountDelta: Number(prize.days || 0), unit: "days", status: "accepted", note: `${prize.label}; expires ${license.expiresAt.slice(0, 10)}` });
    return { label: prize.label, expiresAt: license.expiresAt, licenseCode: license.code };
  }
  if (prize.kind === "coupon") {
    const coupon = await createWheelCoupon(user, prize, spinId);
    await recordAccountTransaction({ userId: user.id, category: "coupon", sourceType: "wheel_of_fortune", sourceId: spinId, title: "Wheel of Fortune reward", amountDelta: Number(prize.percentOff || 0), unit: "percent", status: "accepted", note: `${prize.label}; code ${coupon.code}; expires ${coupon.expiresAt.slice(0, 10)}` });
    return { label: prize.label, couponCode: coupon.code, expiresAt: coupon.expiresAt };
  }
  throw new Error("This Wheel of Fortune reward is not configured.");
}

function getOrCreateReferral(state, userId) {
  const normalizedUserId = String(userId || "").trim();
  let referral = state.referrals.find((entry) => String(entry.userId || "") === normalizedUserId);
  if (referral) return referral;
  let code = "";
  do { code = "RBLX" + randomBytes(4).toString("hex").toUpperCase(); }
  while (state.referrals.some((entry) => entry.code === code));
  referral = { id: randomUUID(), userId: normalizedUserId, code, createdAt: new Date().toISOString() };
  state.referrals.push(referral);
  return referral;
}

async function releaseMatureReferralCommissions(targetUserId = "") {
  const state = readReferralProgram();
  const now = Date.now();
  const target = String(targetUserId || "");
  let changed = false;
  for (const commission of state.commissions) {
    if (commission.status !== "pending" || !commission.availableAt || Date.parse(commission.availableAt) > now) continue;
    if (target && String(commission.referrerUserId || "") !== target) continue;
    try {
      const rows = await supabaseRequest("/rest/v1/rpc/credit_affiliate_cash", {
        method: "POST",
        body: JSON.stringify({ p_user_id: commission.referrerUserId, p_commission_id: commission.id, p_cash_cents: Math.max(0, Number(commission.amountCents) || 0) }),
      });
      const result = Array.isArray(rows) ? rows[0] : rows;
      if (!result || !Number.isFinite(Number(result.rblxtools_cash_cents))) throw new Error("Affiliate cash credit was not confirmed.");
      commission.status = "credited";
      commission.creditedAt = new Date().toISOString();
      changed = true;
      await supabaseRequest(`/rest/v1/account_transactions?source_type=eq.affiliate_commission&source_id=eq.${encodeURIComponent(commission.id)}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ title: "Affiliate commission added to RBLXTools Cash", status: "confirmed", note: "14-day holding period completed; credited to RBLXTools Cash.", reviewed_at: commission.creditedAt }),
      }).catch((error) => console.warn("Could not update affiliate cash transaction:", error.message));
      emitAccountTransactionUpdate(commission.referrerUserId);
    } catch (error) {
      console.warn(`Could not credit affiliate commission ${commission.id}:`, error.message);
    }
  }
  if (changed) writeReferralProgram(state);
  return changed;
}

async function getReferralDashboard(userId) {
  await releaseMatureReferralCommissions(userId);
  const state = readReferralProgram();
  const hadReferral = state.referrals.some((entry) => String(entry.userId || "") === String(userId || ""));
  const referral = getOrCreateReferral(state, userId);
  if (!hadReferral) writeReferralProgram(state);
  const commissions = state.commissions.filter((entry) => String(entry.referrerUserId || "") === String(userId || ""));
  const sum = (status) => commissions.filter((entry) => entry.status === status).reduce((total, entry) => total + Math.max(0, Number(entry.amountCents) || 0), 0);
  const referrerUserId = String(userId || "");
  const participants = new Map();
  state.attributions.filter((entry) => String(entry.referrerUserId || "") === referrerUserId).forEach((entry) => {
    participants.set(String(entry.buyerUserId || ""), { userId: String(entry.buyerUserId || ""), status: "confirmed", createdAt: entry.createdAt || null });
  });
  state.referralSessions.filter((entry) => String(entry.referrerUserId || "") === referrerUserId).forEach((entry) => {
    const key = String(entry.buyerUserId || "");
    const current = participants.get(key);
    if (!current || Date.parse(entry.updatedAt || entry.createdAt || 0) >= Date.parse(current.updatedAt || current.createdAt || 0)) participants.set(key, { userId: key, status: entry.status || "pending", createdAt: entry.createdAt || null, updatedAt: entry.updatedAt || null });
  });
  state.referralOptOuts.filter((entry) => String(entry.referrerUserId || "") === referrerUserId).forEach((entry) => {
    participants.set(String(entry.buyerUserId || ""), { userId: String(entry.buyerUserId || ""), status: "opted_out", createdAt: entry.createdAt || null, updatedAt: entry.updatedAt || entry.createdAt || null });
  });
  const linkUsers = (await Promise.all(Array.from(participants.values()).filter((entry) => entry.userId).map(async (entry) => {
    const member = await getAuthUserById(entry.userId).catch(() => null);
    return { name: member ? communityActorName(member) : "RBLXTools member", username: member ? (getMemberPrivacy(member.id).anonymous ? "Anonymous" : cleanText(member.username || member.display_name || member.email?.split("@")[0] || "member", 32).replace(/^@+/, "")) : "member", status: entry.status, createdAt: entry.createdAt, updatedAt: entry.updatedAt };
  }))).sort((a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0));
  const referrals = linkUsers.filter((entry) => entry.status === "confirmed").length;
  return {
    code: referral.code,
    link: getSanitizedAppBaseUrl() + "/?ref=" + encodeURIComponent(referral.customCode || referral.code),
    customCode: referral.customCode || "",
    commissionRate: REFERRAL_COMMISSION_RATE * 100,
    referredMembers: referrals,
    peopleUsingLink: linkUsers.filter((entry) => entry.status !== "opted_out").length,
    optedOutMembers: linkUsers.filter((entry) => entry.status === "opted_out").length,
    linkUsers: linkUsers.slice(0, 50),
    pendingCents: sum("pending"),
    creditedCents: sum("credited"),
    requestedCents: sum("requested"),
    paidCents: sum("paid"),
    minimumPayoutCents: REFERRAL_MINIMUM_PAYOUT_CENTS,
    payoutRequests: state.payoutRequests.filter((entry) => String(entry.userId || "") === String(userId || "")).slice(-8).reverse(),
  };
}

setTimeout(() => { releaseMatureReferralCommissions().catch((error) => console.warn("Could not start affiliate cash release:", error.message)); }, 15000).unref();
setInterval(() => { releaseMatureReferralCommissions().catch((error) => console.warn("Could not run affiliate cash release:", error.message)); }, 60 * 60 * 1000).unref();

function getReferralCheckoutDetails(session) {
  const code = normalizeReferralCode(session?.metadata?.referralCode);
  const buyerUserId = String(session?.metadata?.appUserId || session?.client_reference_id || "").trim();
  const checkoutSessionId = String(session?.id || "").trim();
  if (!code || !buyerUserId || !checkoutSessionId) return null;
  const state = readReferralProgram();
  const referral = findReferralByCode(state, code);
  if (!referral || String(referral.userId || "") === buyerUserId) return null;
  return { state, referral, code, buyerUserId, checkoutSessionId, amountCents: Math.max(0, Number(session?.amount_total) || 0), currency: String(session?.currency || "usd").toLowerCase() };
}

async function recordReferralCheckoutStarted(session) {
  const details = getReferralCheckoutDetails(session);
  if (!details) return null;
  const { state, referral, code, buyerUserId, checkoutSessionId, amountCents, currency } = details;
  if (state.referralSessions.some((entry) => String(entry.checkoutSessionId || "") === checkoutSessionId)) return null;
  const now = new Date().toISOString();
  const entry = { id: randomUUID(), checkoutSessionId, buyerUserId, referrerUserId: referral.userId, code, amountCents, commissionCents: Math.round(amountCents * REFERRAL_COMMISSION_RATE), currency, status: "pending", createdAt: now, updatedAt: now };
  state.referralSessions.push(entry);
  state.referralOptOuts = state.referralOptOuts.filter((item) => !(String(item.buyerUserId || "") === buyerUserId && String(item.referrerUserId || "") === String(referral.userId || "")));
  writeReferralProgram(state);
  await recordAccountTransaction({ userId: referral.userId, category: "affiliate", sourceType: "affiliate_payment", sourceId: checkoutSessionId, title: "Affiliate payment pending", amountDelta: entry.commissionCents, unit: "usd_cents", status: "pending", note: "Waiting for the customer to complete Stripe checkout" });
  return entry;
}

async function updateReferralCheckoutStatus(session, status) {
  const details = getReferralCheckoutDetails(session);
  if (!details) return null;
  const { state, referral, buyerUserId, checkoutSessionId } = details;
  let entry = state.referralSessions.find((item) => String(item.checkoutSessionId || "") === checkoutSessionId);
  if (!entry) {
    await recordReferralCheckoutStarted(session);
    return updateReferralCheckoutStatus(session, status);
  }
  entry.status = status;
  entry.updatedAt = new Date().toISOString();
  writeReferralProgram(state);
  const title = status === "confirmed" ? "Affiliate payment confirmed" : "Affiliate payment cancelled";
  const note = status === "confirmed" ? "Stripe confirmed this payment. Commission is held for 14 days." : "The Stripe checkout was cancelled or expired.";
  try {
    await supabaseRequest(`/rest/v1/account_transactions?source_type=eq.affiliate_payment&source_id=eq.${encodeURIComponent(checkoutSessionId)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ title, status, note, reviewed_at: entry.updatedAt }) });
    emitAccountTransactionUpdate(referral.userId);
  } catch (error) { console.warn("Could not update affiliate payment transaction:", error.message); }
  return { ...entry, buyerUserId };
}

function recordReferralOptOut(userId, referralCode) {
  const code = normalizeReferralCode(referralCode);
  const buyerUserId = String(userId || "").trim();
  if (!code || !buyerUserId) return null;
  const state = readReferralProgram();
  const referral = findReferralByCode(state, code);
  if (!referral || String(referral.userId || "") === buyerUserId) return null;
  const existing = state.referralOptOuts.find((entry) => String(entry.buyerUserId || "") === buyerUserId && String(entry.referrerUserId || "") === String(referral.userId || ""));
  if (existing) existing.updatedAt = new Date().toISOString();
  else state.referralOptOuts.push({ id: randomUUID(), buyerUserId, referrerUserId: referral.userId, code, createdAt: new Date().toISOString() });
  writeReferralProgram(state);
  return referral;
}

function recordReferralCommissionFromCheckout(session) {
  const code = normalizeReferralCode(session?.metadata?.referralCode);
  const buyerUserId = String(session?.metadata?.appUserId || session?.client_reference_id || "").trim();
  const checkoutSessionId = String(session?.id || "").trim();
  const amountCents = Math.max(0, Number(session?.amount_total) || 0);
  if (!code || !buyerUserId || !checkoutSessionId || !amountCents) return null;
  const state = readReferralProgram();
  if (state.commissions.some((entry) => String(entry.checkoutSessionId || "") === checkoutSessionId)) return null;
  if (state.attributions.some((entry) => String(entry.buyerUserId || "") === buyerUserId)) return null;
  const referral = findReferralByCode(state, code);
  if (!referral || String(referral.userId || "") === buyerUserId) return null;
  const now = Date.now();
  const commission = {
    id: randomUUID(), checkoutSessionId, buyerUserId, referrerUserId: referral.userId, code,
    amountCents: Math.round(amountCents * REFERRAL_COMMISSION_RATE), currency: String(session?.currency || "usd").toLowerCase(),
    status: "pending", createdAt: new Date(now).toISOString(), availableAt: new Date(now + REFERRAL_PENDING_MS).toISOString(),
  };
  state.attributions.push({ id: randomUUID(), buyerUserId, referrerUserId: referral.userId, code, createdAt: commission.createdAt });
  state.commissions.push(commission);
  writeReferralProgram(state);
  rewardsEngine.recordActivity({ userId: referral.userId, sourceKey: `referral-first-purchase:${buyerUserId}`, action: "referral_first_purchase", title: "Referred member's first purchase", amount: rewardsEngine.getConfig().xp.referralFirstPurchase, note: "Verified first qualifying purchase", metadata: { buyerUserId, checkoutSessionId } });
  recordAccountTransaction({ userId: referral.userId, category: "affiliate", sourceType: "affiliate_commission", sourceId: commission.id, title: "Affiliate commission earned", amountDelta: commission.amountCents, unit: "usd_cents", status: "pending", note: "Available after the 14-day holding period" });
  return commission;
}

function readMemberRewards() {
  const state = readJsonFile(MEMBER_REWARDS_PATH, { rewards: [] });
  return { rewards: Array.isArray(state.rewards) ? state.rewards : [] };
}

function writeMemberRewards(state) {
  writeJsonFile(MEMBER_REWARDS_PATH, { rewards: (Array.isArray(state?.rewards) ? state.rewards : []).slice(-5000) });
}

function buildMemberReward(reward, now = Date.now()) {
  return {
    id: String(reward.id || ""),
    title: String(reward.title || "A RBLXTools reward is waiting"),
    note: String(reward.note || ""),
    rewardType: String(reward.rewardType || "plus"),
    amount: Math.max(0, Number(reward.amount) || 0),
    presentation: reward.presentation === "robux_checkout" ? "robux_checkout" : "gift",
    productName: String(reward.productName || reward.title || "RBLXTools purchase"),
    availableAt: reward.availableAt || null,
    claimDelayMs: Math.max(0, Date.parse(reward.availableAt || "") - now),
  };
}

function createMemberReward({ userId, title, note, rewardType, amount, adminUser, presentation, productName }) {
  const state = readMemberRewards();
  const reward = {
    id: randomUUID(), userId: String(userId || ""),
    title: cleanText(title, 100) || "You've received a RBLXTools reward!",
    note: cleanText(note, 500), rewardType: rewardType === "pro" ? "pro" : rewardType === "tokens" ? "tokens" : "plus",
    amount: Math.max(0, Number(amount) || 0), createdAt: new Date().toISOString(),
    presentation: presentation === "robux_checkout" ? "robux_checkout" : "gift",
    productName: cleanText(productName, 100) || cleanText(title, 100) || "RBLXTools purchase",
    availableAt: null, claimedAt: null, adminUserId: String(adminUser?.id || ""),
  };
  state.rewards.push(reward);
  writeMemberRewards(state);
  return buildMemberReward(reward);
}

function getPendingMemberRewards(userId) {
  const state = readMemberRewards();
  const now = Date.now(); let changed = false;
  const rewards = state.rewards.filter((reward) => String(reward.userId || "") === String(userId || "") && !reward.claimedAt).map((reward) => {
    // Correct rewards created by the earlier client-clock timer implementation.
    if (!reward.availableAt || Date.parse(reward.availableAt) > now + 10000) { reward.availableAt = new Date(now + 5000).toISOString(); changed = true; }
    return buildMemberReward(reward, now);
  });
  if (changed) writeMemberRewards(state);
  return rewards;
}

function claimMemberReward(userId, rewardId) {
  const state = readMemberRewards();
  const reward = state.rewards.find((item) => String(item.id || "") === String(rewardId || "") && String(item.userId || "") === String(userId || ""));
  if (!reward || reward.claimedAt) { const error = new Error("That reward is no longer available."); error.statusCode = 404; throw error; }
  if (!reward.availableAt || Date.parse(reward.availableAt) > Date.now()) { const error = new Error("Please take a moment to read your reward note first."); error.statusCode = 429; throw error; }
  reward.claimedAt = new Date().toISOString(); writeMemberRewards(state); return buildMemberReward(reward);
}

function getPublicAITokenPackages() {
  return AI_TOKEN_PACKAGES.map((item) => ({
    key: item.key,
    title: item.title || "",
    description: item.description || "AI generation credits",
    tokens: item.tokens,
    bonusTokens: Math.max(0, Number(item.bonusTokens) || 0),
    priceCents: item.priceCents,
    currency: item.currency || "usd",
    configured: Boolean(item.productId),
    available: true,
    unavailableReason: "",
  }));
}

function getActiveAITokenPurchaseBonus(userId) {
  const now = Date.now();
  const stored = readJsonFile(AI_TOKEN_PURCHASE_BONUSES_PATH, { sessions: {} });
  const sessions = stored.sessions && typeof stored.sessions === "object" ? stored.sessions : {};
  let migrated = false;
  // Earlier purchases used the next calendar boundary. Upgrade those records
  // once so this month never counts as an expiry month.
  Object.values(sessions).forEach((entry) => {
    if (entry?.expiryVersion === 2 || !entry?.grantedAt) return;
    const granted = new Date(entry.grantedAt);
    if (Number.isNaN(granted.getTime())) return;
    entry.expiresAt = new Date(Date.UTC(granted.getUTCFullYear(), granted.getUTCMonth() + 2, 1)).toISOString();
    entry.expiryVersion = 2;
    migrated = true;
  });
  if (migrated) writeJsonFile(AI_TOKEN_PURCHASE_BONUSES_PATH, stored);
  const active = Object.values(sessions).filter((entry) => String(entry?.userId || "") === String(userId || "") && Date.parse(entry?.expiresAt || "") > now);
  return {
    amount: active.reduce((sum, entry) => sum + Math.max(0, Number(entry?.remaining ?? entry?.amount) || 0), 0),
    expiresAt: active.map((entry) => entry.expiresAt).sort()[0] || null,
  };
}

async function resolveAITokenPackagePrice(packageDefinition) {
  const configuredPriceId = String(packageDefinition?.priceId || "").trim();
  if (configuredPriceId) {
    const configuredPrice = await stripeClient.prices.retrieve(configuredPriceId);
    if (!configuredPrice?.active) {
      const error = new Error("This AI token Stripe price is inactive. Activate the price before accepting purchases.");
      error.statusCode = 503;
      throw error;
    }
    const configuredProductId = getStripePriceProductId(configuredPrice);
    if (packageDefinition.productId && configuredProductId && configuredProductId !== packageDefinition.productId) {
      const error = new Error("This AI token Stripe price does not belong to the configured product.");
      error.statusCode = 503;
      throw error;
    }
    if (configuredProductId) {
      const configuredProduct = await stripeClient.products.retrieve(configuredProductId);
      if (!configuredProduct?.active) {
        const error = new Error("This AI token Stripe product is inactive. Activate the product before accepting purchases.");
        error.statusCode = 503;
        throw error;
      }
    }
    return configuredPriceId;
  }

  const product = await stripeClient.products.retrieve(packageDefinition.productId);
  if (!product?.active) {
    const error = new Error("This AI token product is inactive in Stripe. Activate it before accepting purchases.");
    error.statusCode = 503;
    throw error;
  }

  let priceId = typeof product?.default_price === "string"
    ? product.default_price
    : String(product?.default_price?.id || "").trim();

  if (priceId) {
    const defaultPrice = await stripeClient.prices.retrieve(priceId);
    if (!defaultPrice?.active) priceId = "";
  }

  if (!priceId) {
    const prices = await stripeClient.prices.list({
      product: packageDefinition.productId,
      active: true,
      limit: 1,
    });
    priceId = String(prices?.data?.[0]?.id || "").trim();
  }

  if (!priceId) {
    const error = new Error("This AI token product does not have an active Stripe price.");
    error.statusCode = 503;
    throw error;
  }

  return priceId;
}

function normalizeBillingInterval(value) {
  return String(value || "").trim().toLowerCase() === "year" ? "year" : "month";
}

function serializeMembershipPrice(price, plan) {
  return price && price.id ? {
    id: String(price.id),
    unitAmount: Number(price.unit_amount || 0),
    currency: String(price.currency || "usd"),
    interval: String(price.recurring?.interval || "month"),
    aiCredits: getMembershipTokenCredits(plan, price.recurring?.interval),
  } : null;
}

async function getRecurringProductPrices(productId) {
  if (!productId) {
    const error = new Error("This membership product is not configured yet.");
    error.statusCode = 503;
    throw error;
  }
  const prices = await stripeClient.prices.list({
    product: productId,
    active: true,
    type: "recurring",
    limit: 100,
  });
  return Array.isArray(prices?.data) ? prices.data.filter((item) => item?.recurring) : [];
}

async function resolveRecurringProductPrice(productId, billingInterval) {
  const interval = normalizeBillingInterval(billingInterval);
  const prices = await getRecurringProductPrices(productId);
  const price = prices.find((item) => item?.recurring?.interval === interval);
  if (!price?.id) {
    const error = new Error("This membership product needs an active " + interval + " Stripe price.");
    error.statusCode = 503;
    throw error;
  }
  return String(price.id);
}

async function resolvePlusRecurringPrice(billingInterval) {
  const interval = normalizeBillingInterval(billingInterval);
  if (interval === "month") return STRIPE_PRICE_ID;
  const monthlyPrice = await stripeClient.prices.retrieve(STRIPE_PRICE_ID);
  const product = monthlyPrice?.product;
  const productId = typeof product === "string" ? product : String(product?.id || "").trim();
  return resolveRecurringProductPrice(productId, interval);
}

async function resolveProRecurringPrice(billingInterval) {
  const interval = normalizeBillingInterval(billingInterval);
  if (interval === "year" && STRIPE_PRO_ANNUAL_PRICE_ID) return STRIPE_PRO_ANNUAL_PRICE_ID;
  return resolveRecurringProductPrice(STRIPE_PRO_PRODUCT_ID, interval);
}

function extractMissingSupabaseColumnName(error) {
  const message = String(error && error.message || "");
  const match = message.match(/column\s+"([^"]+)"/i);
  return match && match[1] ? String(match[1]).trim() : "";
}

function filterOptionalAuthColumns(fields) {
  if (!fields || typeof fields !== "object") {
    return fields;
  }

  const next = {};
  Object.keys(fields).forEach((key) => {
    if (missingOptionalAuthUserColumns.has(key)) {
      return;
    }
    next[key] = fields[key];
  });
  return next;
}

function base64UrlEncode(value) {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(value) {
  const normalized = String(value || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, "base64").toString("utf8");
}

function createAuthToken(user) {
  const membership = getEffectiveMembership(user);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    email: user.email,
    plan: membership.plan,
    premium: membership.premiumActive,
    iat: nowSeconds,
    exp: nowSeconds + AUTH_JWT_TTL_DAYS * 24 * 60 * 60,
  };

  const header = {
    alg: "HS256",
    typ: "JWT",
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = createHmac("sha256", AUTH_JWT_SECRET)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

function verifyAuthToken(token) {
  const parts = String(token || "").split(".");

  if (parts.length !== 3) {
    const error = new Error("Invalid token format.");
    error.statusCode = 401;
    throw error;
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const expectedSignature = createHmac("sha256", AUTH_JWT_SECRET)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  const providedSignatureBuffer = Buffer.from(encodedSignature);
  const expectedSignatureBuffer = Buffer.from(expectedSignature);

  if (
    providedSignatureBuffer.length !== expectedSignatureBuffer.length ||
    !timingSafeEqual(providedSignatureBuffer, expectedSignatureBuffer)
  ) {
    const error = new Error("Invalid token signature.");
    error.statusCode = 401;
    throw error;
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch (_error) {
    const error = new Error("Token payload is invalid.");
    error.statusCode = 401;
    throw error;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < nowSeconds) {
    const error = new Error("Token has expired.");
    error.statusCode = 401;
    throw error;
  }

  return payload;
}

function getAuthCookieSecureFlag(req) {
  if (process.env.NODE_ENV === "production") return true;
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  if (forwardedProto.includes("https")) return true;
  return Boolean(req.secure);
}

function getAuthCookieDomain(req) {
  const host = String(req.headers?.host || "").split(":")[0].trim().toLowerCase();
  if (host === "rblxtools.net" || host.endsWith(".rblxtools.net")) {
    return ".rblxtools.net";
  }
  return undefined;
}

function getAuthCookieBaseOptions(req) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: getAuthCookieSecureFlag(req),
    path: "/",
  };
}

function getAuthCookieOptions(req) {
  const domain = getAuthCookieDomain(req);
  const options = getAuthCookieBaseOptions(req);
  if (domain) options.domain = domain;
  return options;
}

function setAuthCookie(req, res, token) {
  res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieBaseOptions(req));
  // Do not carry one account's UI notice into a new sign-in. /auth/me writes
  // a fresh, short-lived server snapshot after it verifies the new account.
  res.clearCookie(RENEWAL_NOTICE_COOKIE_NAME, { ...getAuthCookieOptions(req), httpOnly: false });
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...getAuthCookieOptions(req),
    maxAge: 1000 * 60 * 60 * 24 * 30,
  });
}

function clearAuthCookie(req, res) {
  res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieBaseOptions(req));
  res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions(req));
  res.clearCookie(RENEWAL_NOTICE_COOKIE_NAME, { ...getAuthCookieOptions(req), httpOnly: false });
}

function setRenewalNoticeCookie(req, res, user) {
  const snapshot = {
    id: String(user?.id || ""),
    plan: String(user?.plan || "free"),
    premiumActive: Boolean(user?.premiumActive),
    plusExpiresAt: user?.plusExpiresAt || null,
    currentPeriodEndAt: user?.currentPeriodEndAt || null,
    issuedAt: Date.now(),
  };
  const value = Buffer.from(JSON.stringify(snapshot)).toString("base64url");
  res.cookie(RENEWAL_NOTICE_COOKIE_NAME, value, {
    ...getAuthCookieOptions(req),
    httpOnly: false,
    maxAge: 2 * 60 * 1000,
  });
}

function getBearerToken(req) {
  const parsedCookies = parseCookieHeader(req.headers?.cookie);
  // LiteSpeed can omit the standard Authorization header for certain proxied
  // tool routes. The browser sends this same signed token in a dedicated
  // header for those requests, so prefer it over an older cookie snapshot.
  const toolSessionToken = String(req.get?.("X-RBLXTools-Session") || req.headers?.["x-rblxtools-session"] || "").trim();
  if (toolSessionToken) return toolSessionToken;
  const cookieToken = String(req.cookies?.[AUTH_COOKIE_NAME] || parsedCookies?.[AUTH_COOKIE_NAME] || "").trim();
  if (cookieToken) return cookieToken;
  const header = String(req.headers.authorization || "");
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}
function parseCookieHeader(cookieHeader) {
  const source = String(cookieHeader || "").trim();
  if (!source) return {};
  return source.split(";").reduce((acc, entry) => {
    const separatorIndex = entry.indexOf("=");
    if (separatorIndex < 0) return acc;
    const key = entry.slice(0, separatorIndex).trim();
    if (!key) return acc;
    const value = entry.slice(separatorIndex + 1).trim();
    acc[key] = decodeURIComponent(value);
    return acc;
  }, {});
}

function getSocketBearerToken(socket, payload) {
  const payloadToken = cleanText(
    payload?.authToken ||
    payload?.token ||
    payload?.bearerToken,
    4096
  );
  if (payloadToken) return payloadToken;

  const authToken = cleanText(
    socket?.handshake?.auth?.authToken ||
    socket?.handshake?.auth?.token ||
    socket?.handshake?.auth?.bearerToken,
    4096
  );
  if (authToken) return authToken;

  const header = String(socket?.handshake?.headers?.authorization || "");
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (match) return cleanText(match[1], 4096);

  const cookies = parseCookieHeader(socket?.handshake?.headers?.cookie);
  return cleanText(cookies?.[AUTH_COOKIE_NAME], 4096);
}

function getRequestActivityHeader(req, headerName, maxLength) {
  const rawValue = req && req.headers ? req.headers[headerName] : "";
  return cleanText(rawValue, maxLength);
}

function getRequestActivityParam(req, paramName, maxLength) {
  const rawValue = req && req.query ? req.query[paramName] : "";
  return cleanText(rawValue, maxLength);
}

function getRequestActivityEmailName(req) {
  const headerValue = cleanText(
    req?.headers?.["x-rblx-user-email"] || req?.headers?.["x-user-email"] || "",
    120
  );
  return headerValue ? String(headerValue).split("@")[0].trim() : "";
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function validateAuthEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateAuthPassword(password) {
  return typeof password === "string" && password.length >= 8 && password.length <= 72;
}

function getRequestDeviceId(req) {
  return cleanText(
    (req && req.headers && (req.headers["x-rblx-device-id"] || req.headers["x-device-id"])) || "",
    120
  );
}

function getPayloadDeviceId(payload) {
  return cleanText(
    payload?.deviceId ||
    payload?.browserId ||
    payload?.clientId,
    120
  );
}

function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }

  const [, salt, expectedHash] = parts;
  const actualHash = scryptSync(password, salt, 64).toString("hex");
  const expectedBuffer = Buffer.from(expectedHash, "hex");
  const actualBuffer = Buffer.from(actualHash, "hex");

  if (expectedBuffer.length !== actualBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, actualBuffer);
}

function parseComplimentaryStatus(value) {
  const raw = String(value || "").trim();
  if (!raw.toLowerCase().startsWith("complimentary_until:")) {
    return null;
  }

  const body = raw.slice("complimentary_until:".length).trim();
  const segments = body
    .split("|")
    .map((segment) => String(segment || "").trim())
    .filter(Boolean);
  const expiresAt = segments[0] || "";
  const expiresDate = expiresAt ? new Date(expiresAt) : null;
  if (!expiresDate || Number.isNaN(expiresDate.getTime())) {
    return null;
  }

  let totalDays = null;
  for (const segment of segments.slice(1)) {
    const dividerIndex = segment.indexOf(":");
    if (dividerIndex === -1) {
      continue;
    }

    const key = segment.slice(0, dividerIndex).trim().toLowerCase();
    const valueText = segment.slice(dividerIndex + 1).trim();
    if (key === "total_days" || key === "granted_days") {
      const parsed = Number.parseInt(valueText, 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        totalDays = parsed;
      }
    }
  }

  return {
    raw,
    expiresAt,
    expiresDate,
    active: expiresDate.getTime() > Date.now(),
    totalDays,
  };
}

function getEffectiveMembership(row) {
  const complimentaryMembership = getStoredComplimentaryMembership(row);
  const storedStripeMembership = getStoredStripeMembership(row);
  return buildCombinedMembershipSnapshot(storedStripeMembership, complimentaryMembership, row);
}

function buildPublicUser(row) {
  const displayName = getVerifiedMemberDisplayName(row, readCommunityProfiles()[row.id]?.displayName);
  const membership = getEffectiveMembership(row);
  const admin = isAdminUser(row);
  const rewards = rewardsEngine.getMemberSummary(row.id);
  return {
    id: row.id,
    publicAlias: anonymousMemberAlias(row.id),
    email: row.email,
    displayName,
    username: displayName,
    isAdmin: admin,
    plan: membership.plan,
    premiumActive: membership.premiumActive,
    plusActive: membership.plan === "plus",
    proActive: membership.plan === "pro",
    stripeCustomerId: row.stripe_customer_id || null,
    stripeSubscriptionStatus: membership.stripeSubscriptionStatus,
    complimentaryExpiresAt: membership.complimentaryExpiresAt,
    complimentaryActive: membership.complimentaryActive,
    membershipSource: membership.membershipSource,
    plusDaysTotal: membership.plusDaysTotal,
    plusDaysLeft: membership.plusDaysLeft,
    plusExpiresAt: membership.plusExpiresAt,
    aiTokens: getAITokenBalance(row),
    rewardPoints: Math.max(0, Number(row.reward_points) || 0),
    ...(rewards ? { rewardsRank: rewards.rank, lifetimeXp: rewards.lifetimeXp } : {}),
    currentPeriodStartAt: membership.currentPeriodStartAt,
    currentPeriodEndAt: membership.currentPeriodEndAt,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function getIsoFromUnixSeconds(value) {
  const unix = Number(value);
  if (!Number.isFinite(unix) || unix <= 0) {
    return null;
  }

  return new Date(unix * 1000).toISOString();
}

function getDaysBetween(startIso, endIso) {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) {
    return null;
  }

  const diff = end.getTime() - start.getTime();
  if (diff <= 0) {
    return 0;
  }

  return Math.ceil(diff / 86400000);
}

function getDaysLeftUntil(endIso) {
  return endIso ? Math.max(0, getDaysBetween(new Date().toISOString(), endIso) || 0) : 0;
}

function getLaterIsoDate(leftIso, rightIso) {
  const left = parseIsoDate(leftIso);
  const right = parseIsoDate(rightIso);
  if (!left && !right) return null;
  if (!left) return right.toISOString();
  if (!right) return left.toISOString();
  return left.getTime() >= right.getTime() ? left.toISOString() : right.toISOString();
}

function buildMembershipBreakdownEntry(options = {}) {
  const totalRaw = Number.parseInt(String(options.totalDays ?? ""), 10);
  const totalDays = Number.isFinite(totalRaw) ? Math.max(0, totalRaw) : null;
  const expiresAt = parseIsoDate(options.expiresAt)?.toISOString() || null;
  const currentPeriodStartAt = parseIsoDate(options.currentPeriodStartAt)?.toISOString() || null;
  const currentPeriodEndAt = parseIsoDate(options.currentPeriodEndAt)?.toISOString() || null;
  const daysLeft = options.daysLeft != null
    ? Math.max(0, Number(options.daysLeft) || 0)
    : getDaysLeftUntil(expiresAt || currentPeriodEndAt || null);
  const active = typeof options.active === "boolean"
    ? options.active
    : (daysLeft > 0 || Boolean(options.status && isPremiumStatus(options.status)));

  return {
    active,
    totalDays,
    daysLeft,
    expiresAt,
    currentPeriodStartAt,
    currentPeriodEndAt,
    status: options.status || null,
  };
}

function getStoredStripeMembership(row) {
  if (!row || typeof row !== "object") {
    return null;
  }

  const rawStatus = String(row.stripe_subscription_status || "").trim();
  if (!rawStatus || parseComplimentaryStatus(rawStatus)) {
    return null;
  }

  const normalizedStatus = rawStatus.toLowerCase();
  const currentPeriodStartAt = parseIsoDate(row.stripe_current_period_start_at)?.toISOString() || null;
  const currentPeriodEndAt = parseIsoDate(row.stripe_current_period_end_at)?.toISOString() || null;
  const stripePeriodEnded = Boolean(currentPeriodEndAt && parseIsoDate(currentPeriodEndAt).getTime() <= Date.now());
  const stripeDaysTotalRaw = Number.parseInt(String(row.stripe_days_total ?? ""), 10);
  const stripeDaysTotal = Number.isFinite(stripeDaysTotalRaw) ? Math.max(0, stripeDaysTotalRaw) : null;
  return buildMembershipBreakdownEntry({
    active: isPremiumStatus(normalizedStatus) && !stripePeriodEnded,
    totalDays: stripeDaysTotal,
    daysLeft: currentPeriodEndAt ? undefined : 0,
    expiresAt: currentPeriodEndAt,
    currentPeriodStartAt,
    currentPeriodEndAt,
    status: normalizedStatus,
  });
}

function getStoredComplimentaryMembership(row) {
  if (!row || typeof row !== "object") {
    return null;
  }

  const oldComplimentary = parseComplimentaryStatus(row.stripe_subscription_status);
  const plusExpiresAt = parseIsoDate(row.plus_expires_at)?.toISOString() || oldComplimentary?.expiresAt || null;
  const currentPeriodStartAt = parseIsoDate(row.plus_current_period_start_at)?.toISOString() || null;
  const currentPeriodEndAt = parseIsoDate(row.plus_current_period_end_at)?.toISOString() || oldComplimentary?.expiresAt || null;
  const plusDaysTotalRaw = Number.parseInt(String(row.plus_days_total ?? ""), 10);
  const plusDaysTotal = Number.isFinite(plusDaysTotalRaw)
    ? Math.max(0, plusDaysTotalRaw)
    : (Number.isFinite(oldComplimentary?.totalDays) ? oldComplimentary.totalDays : null);

  if (!plusExpiresAt && !currentPeriodEndAt && plusDaysTotal == null && !oldComplimentary) {
    return null;
  }

  return buildMembershipBreakdownEntry({
    active: oldComplimentary ? oldComplimentary.active : undefined,
    totalDays: plusDaysTotal,
    daysLeft: plusExpiresAt || currentPeriodEndAt ? undefined : 0,
    expiresAt: plusExpiresAt,
    currentPeriodStartAt,
    currentPeriodEndAt,
    status: "complimentary",
  });
}

function buildCombinedMembershipSnapshot(stripeMembership, complimentaryMembership, row) {
  const stripe = stripeMembership || buildMembershipBreakdownEntry({ active: false, totalDays: null, daysLeft: 0, status: row?.stripe_subscription_status || null });
  const complimentary = complimentaryMembership || buildMembershipBreakdownEntry({ active: false, totalDays: null, daysLeft: 0, status: "complimentary" });
  const resolvedPlan = normalizeMembershipPlan(row?.plan);
  const storedSource = String(row?.membership_source || "").toLowerCase();
  const timedGrantSource = storedSource.includes("complimentary grant") ? "complimentary" : "robux purchase";
  const isComplimentaryPro = resolvedPlan === "pro" && (storedSource.includes("complimentary pro") || storedSource.includes("complimentary grant pro") || storedSource.includes("robux purchase pro"));
  const hasStripeData = Boolean(stripe.status || stripe.currentPeriodEndAt || stripe.currentPeriodStartAt || stripe.totalDays != null);
  const hasComplimentaryData = Boolean(
    complimentary.totalDays != null ||
    complimentary.expiresAt ||
    complimentary.currentPeriodEndAt ||
    complimentary.currentPeriodStartAt
  );
  const durationMembership = resolvedPlan === "pro"
    ? (isComplimentaryPro ? complimentary : stripe)
    : null;
  const stripeTotal = stripe.totalDays != null ? stripe.totalDays : 0;
  const complimentaryTotal = complimentary.totalDays != null ? complimentary.totalDays : 0;
  const stripeLeft = stripe.daysLeft != null ? stripe.daysLeft : 0;
  const complimentaryLeft = complimentary.daysLeft != null ? complimentary.daysLeft : 0;
  const plusDaysTotal = durationMembership
    ? durationMembership.totalDays
    : (stripe.totalDays == null && complimentary.totalDays == null ? null : stripeTotal + complimentaryTotal);
  const plusDaysLeft = durationMembership
    ? (durationMembership.daysLeft != null ? durationMembership.daysLeft : 0)
    : stripeLeft + complimentaryLeft;
  const manualPlusFallback = Boolean(
    !hasStripeData &&
    !hasComplimentaryData &&
    (row?.premium_active === true || ["plus", "pro"].includes(String(row?.plan || "").toLowerCase()))
  );
  const premiumActive = Boolean(stripe.active || complimentary.active || plusDaysLeft > 0 || manualPlusFallback);
  const membershipSource = resolvedPlan === "pro"
    ? (isComplimentaryPro ? timedGrantSource : "stripe")
    : hasStripeData && hasComplimentaryData
    ? "stripe + " + timedGrantSource
    : hasStripeData
      ? "stripe"
      : hasComplimentaryData
      ? timedGrantSource
        : "none";
  const combinedExpiresAt = durationMembership
    ? (durationMembership.expiresAt || durationMembership.currentPeriodEndAt || null)
    : plusDaysLeft > 0
    ? new Date(Date.now() + (plusDaysLeft * 86400000)).toISOString()
    : getLaterIsoDate(stripe.expiresAt || stripe.currentPeriodEndAt, complimentary.expiresAt || complimentary.currentPeriodEndAt);

  return {
    premiumActive,
    plan: premiumActive ? resolvedPlan : "free",
    stripeSubscriptionStatus: stripe.status || row?.stripe_subscription_status || null,
    complimentaryExpiresAt: complimentary.expiresAt || complimentary.currentPeriodEndAt || null,
    complimentaryActive: Boolean(complimentary.active),
    membershipSource,
    plusDaysTotal,
    plusDaysLeft,
    plusExpiresAt: combinedExpiresAt,
    currentPeriodStartAt: stripe.currentPeriodStartAt || complimentary.currentPeriodStartAt || null,
    currentPeriodEndAt: stripe.currentPeriodEndAt || complimentary.currentPeriodEndAt || null,
    membershipBreakdown: {
      stripe: {
        active: Boolean(stripe.active),
        status: stripe.status || row?.stripe_subscription_status || null,
        totalDays: stripe.totalDays,
        daysLeft: stripe.daysLeft != null ? stripe.daysLeft : 0,
        expiresAt: stripe.expiresAt || stripe.currentPeriodEndAt || null,
        currentPeriodStartAt: stripe.currentPeriodStartAt || null,
        currentPeriodEndAt: stripe.currentPeriodEndAt || null,
      },
      complimentary: {
        active: Boolean(complimentary.active),
        status: "complimentary",
        totalDays: complimentary.totalDays,
        daysLeft: complimentary.daysLeft != null ? complimentary.daysLeft : 0,
        expiresAt: complimentary.expiresAt || complimentary.currentPeriodEndAt || null,
        currentPeriodStartAt: complimentary.currentPeriodStartAt || null,
        currentPeriodEndAt: complimentary.currentPeriodEndAt || null,
      },
    },
  };
}

async function getLiveStripeMembership(row) {
  if (!stripeClient || !row?.stripe_customer_id) {
    return null;
  }

  try {
    const membership = await getBestStripeMembershipForCustomer(row.stripe_customer_id);
    if (!membership) {
      return null;
    }
    await persistStripeMembershipSnapshotIfNeeded(row, membership);
    return membership;
  } catch (error) {
    console.warn("Could not load live Stripe membership:", error.message);
    return null;
  }
}

function normalizeSupportCategory(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "website_bug") return "website_bug";
  if (normalized === "live_chat_issue") return "live_chat_issue";
  if (normalized === "membership_issue") return "membership_issue";
  if (normalized === "billing_issue") return "billing_issue";
  if (normalized === "user_report") return "user_report";
  if (normalized === "other") return "other";
  return "";
}

function getSupportCategoryLabel(category) {
  switch (normalizeSupportCategory(category)) {
    case "website_bug":
      return "Website Bugs";
    case "live_chat_issue":
      return "Live Chat Related Issues";
    case "membership_issue":
      return "Membership Related Issues";
    case "billing_issue":
      return "Billing / Purchase Issues";
    case "user_report":
      return "Report A Member";
    case "other":
      return "Other Reason";
    default:
      return "Support Report";
  }
}

function sanitizeSupportFileName(value) {
  const safe = cleanText(value || "attachment", 120).replace(/[^a-zA-Z0-9._()\- ]+/g, "_");
  return safe || "attachment";
}

function parseSupportAttachment(rawAttachment) {
  if (!rawAttachment || typeof rawAttachment !== "object") {
    return null;
  }

  const dataUrl = String(rawAttachment.dataUrl || "").trim();
  if (!dataUrl) {
    return null;
  }

  const match = dataUrl.match(/^data:([^;,]+)?;base64,(.+)$/i);
  if (!match || !match[2]) {
    const error = new Error("Attachment data was invalid.");
    error.statusCode = 400;
    throw error;
  }

  let buffer = null;
  try {
    buffer = Buffer.from(match[2], "base64");
  } catch (_error) {
    const error = new Error("Attachment could not be decoded.");
    error.statusCode = 400;
    throw error;
  }

  if (!buffer || !buffer.length) {
    return null;
  }

  if (buffer.length > MAX_SUPPORT_ATTACHMENT_BYTES) {
    const error = new Error("Attachments must be 5 MB or smaller.");
    error.statusCode = 400;
    throw error;
  }

  return {
    name: sanitizeSupportFileName(rawAttachment.name || "attachment"),
    type: cleanText(rawAttachment.type || match[1] || "application/octet-stream", 100) || "application/octet-stream",
    size: buffer.length,
    buffer,
    base64: buffer.toString("base64"),
  };
}

function extractMentionIds(value, pattern) {
  const text = String(value || "");
  const matches = [];
  let match = null;
  const regex = new RegExp(pattern, "g");
  while ((match = regex.exec(text))) {
    if (match[1]) {
      matches.push(match[1]);
    }
  }
  return Array.from(new Set(matches));
}

function buildSupportDiscordPayload(report) {
  const roleMentions = extractMentionIds(SUPPORT_STAFF_MENTION, "<@&(\\d+)>");
  const userMentions = extractMentionIds(SUPPORT_STAFF_MENTION, "<@(\\d+)>");
  const content = SUPPORT_STAFF_MENTION || "";
  const attachmentText = report.attachment
    ? `${report.attachment.name} (${Math.max(1, Math.round(report.attachment.size / 1024))} KB)`
    : "None";

  return {
    content,
    allowed_mentions: {
      parse: ["roles", "users"],
      roles: roleMentions,
      users: userMentions,
    },
    embeds: [
      {
        title: `New Support Report: ${report.categoryLabel}`,
        color: 0xff5f5f,
        description: report.details.slice(0, 3500),
        fields: [
          { name: "Reporter User ID", value: report.reporterUserId || "Unknown", inline: true },
          { name: "Reporter Email", value: report.reporterEmail || "Unknown", inline: true },
          { name: "Reporter Name", value: report.reporterDisplayName || "Unknown", inline: true },
          { name: "Reported User ID", value: report.reportedUserId || "Not provided", inline: true },
          { name: "Page", value: report.pageUrl || "Unknown", inline: false },
          { name: "Attachment", value: attachmentText, inline: false }
        ],
        footer: {
          text: `Submitted ${report.submittedAt}`
        }
      }
    ]
  };
}

async function sendSupportReportToBot(report, endpoint = SUPPORT_BOT_ENDPOINT) {
  if (!endpoint) {
    return null;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(SUPPORT_BOT_SECRET ? { "X-Support-Secret": SUPPORT_BOT_SECRET } : {}),
    },
    body: JSON.stringify({
      type: "support-report",
      category: report.category,
      categoryLabel: report.categoryLabel,
      details: report.details,
      reporter: {
        userId: report.reporterUserId,
        email: report.reporterEmail,
        discordUsername: report.reporterDiscordUsername,
        displayName: report.reporterDisplayName,
        username: report.reporterUsername || "",
      },
      reportedUserId: report.reportedUserId || null,
      pageUrl: report.pageUrl || "",
      submittedAt: report.submittedAt,
      userAgent: report.userAgent || "",
      attachment: report.attachment
        ? {
            name: report.attachment.name,
            type: report.attachment.type,
            size: report.attachment.size,
            base64: report.attachment.base64,
          }
        : null,
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || "The support bot endpoint rejected the report.");
  }

  return { destination: "bot" };
}

async function sendSupportReportToWebhook(report) {
  if (!DISCORD_SUPPORT_WEBHOOK_URL) {
    return null;
  }

  const payload = buildSupportDiscordPayload(report);

  if (report.attachment && typeof FormData !== "undefined" && typeof Blob !== "undefined") {
    const formData = new FormData();
    formData.append("payload_json", JSON.stringify(payload));
    formData.append(
      "file0",
      new Blob([report.attachment.buffer], { type: report.attachment.type || "application/octet-stream" }),
      report.attachment.name
    );

    const response = await fetch(DISCORD_SUPPORT_WEBHOOK_URL, {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(text || "Discord webhook rejected the support report.");
    }

    return { destination: "discord-webhook" };
  }

  const response = await fetch(DISCORD_SUPPORT_WEBHOOK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(text || "Discord webhook rejected the support report.");
  }

  return { destination: "discord-webhook" };
}

async function deliverWebsiteBugReport(req, user, { title, body, tool, attachment = null }) {
  const reason = cleanText(req.body?.reason || "Website bug", 100);
  const item = cleanText(req.body?.itemUrl, 500);
  const report = {
    category: "website_bug",
    categoryLabel: tool ? "Tool bug · " + tool : "Website bug report",
    details: [title, "Reason: " + reason, item ? "Roblox asset: " + item : "", body].filter(Boolean).join("\n\n"),
    reporterUserId: user ? String(user.id) : "guest-" + randomUUID(),
    reporterEmail: user?.email || (validateAuthEmail(normalizeEmail(req.body?.contactEmail)) ? normalizeEmail(req.body.contactEmail) : ""),
    reporterDiscordUsername: "",
    reporterDisplayName: user ? getVerifiedMemberDisplayName(user, readCommunityProfiles()[user.id]?.displayName) : "Guest Reporter",
    reporterUsername: user ? cleanText(user.username || getVerifiedMemberDisplayName(user), 80) : "",
    reportedUserId: "",
    pageUrl: cleanText(req.body?.pageUrl || req.get("referer") || "", 300),
    submittedAt: new Date().toISOString(),
    userAgent: cleanText(req.headers["user-agent"], 240),
    attachment,
  };
  const endpoint = SUPPORT_BOT_ENDPOINT || "http://127.0.0.1:" + (Number(process.env.SUPPORT_BOT_PORT) || 3051) + "/support-report";
  try { await sendSupportReportToBot(report, endpoint); }
  catch (error) { console.error("Website bug support ticket failed:", error.message); const failure = new Error("Support is temporarily unavailable. Please try submitting your report again."); failure.statusCode = 503; throw failure; }
  return report;
}

async function deliverSupportReport(report) {
  if (SUPPORT_BOT_ENDPOINT) {
    return sendSupportReportToBot(report);
  }
  if (DISCORD_SUPPORT_WEBHOOK_URL) {
    return sendSupportReportToWebhook(report);
  }
  const error = new Error("Support reporting is not configured yet. Add SUPPORT_BOT_ENDPOINT or DISCORD_SUPPORT_WEBHOOK_URL.");
  error.statusCode = 500;
  throw error;
}

async function getBestStripeMembershipForCustomer(customerId, debug = null) {
  const subscriptionMembership = await getStripeMembershipFromSubscriptions(customerId);
  if (debug) {
    debug.subscriptionCandidate = subscriptionMembership
      ? {
          totalDays: subscriptionMembership.totalDays ?? null,
          currentPeriodStartAt: subscriptionMembership.currentPeriodStartAt || null,
          currentPeriodEndAt: subscriptionMembership.currentPeriodEndAt || null,
          status: subscriptionMembership.status || null,
        }
      : null;
  }
  if (subscriptionMembership && (subscriptionMembership.currentPeriodEndAt || subscriptionMembership.totalDays != null)) {
    console.log("[stripe-sync] subscription snapshot selected", {
      customerId,
      totalDays: subscriptionMembership.totalDays,
      currentPeriodStartAt: subscriptionMembership.currentPeriodStartAt,
      currentPeriodEndAt: subscriptionMembership.currentPeriodEndAt,
      status: subscriptionMembership.status || null,
    });
    if (debug) {
      debug.selectedSource = "subscription";
    }
    return subscriptionMembership;
  }

  const invoiceMembership = await getStripeMembershipFromInvoices(customerId);
  if (debug) {
    debug.invoiceCandidate = invoiceMembership
      ? {
          totalDays: invoiceMembership.totalDays ?? null,
          currentPeriodStartAt: invoiceMembership.currentPeriodStartAt || null,
          currentPeriodEndAt: invoiceMembership.currentPeriodEndAt || null,
          status: invoiceMembership.status || null,
        }
      : null;
  }
  if (invoiceMembership) {
    console.log("[stripe-sync] invoice-history snapshot selected", {
      customerId,
      totalDays: invoiceMembership.totalDays,
      currentPeriodStartAt: invoiceMembership.currentPeriodStartAt,
      currentPeriodEndAt: invoiceMembership.currentPeriodEndAt,
      status: invoiceMembership.status || null,
    });
    if (debug) {
      debug.selectedSource = "invoice";
    }
    return invoiceMembership;
  }

  if (debug) {
    debug.selectedSource = subscriptionMembership ? "subscription_incomplete" : "none";
  }
  console.log("[stripe-sync] no usable Stripe membership snapshot found", { customerId });
  return subscriptionMembership;
}

async function getStripeMembershipFromSubscriptions(customerId) {
  if (!stripeClient || !customerId) {
    return null;
  }

  const subscriptions = await stripeClient.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 10,
  });

  const items = Array.isArray(subscriptions?.data) ? subscriptions.data : [];
  if (!items.length) {
    return null;
  }

  const rankedItems = items.filter(Boolean).filter((subscription) => !isDiscordBotUnlimitedSubscription(subscription) && !isDiscordBotLicenseSubscription(subscription)).sort(rankStripeSubscription);
  const subscription = rankedItems[0];
  if (!subscription) {
    return null;
  }

  const status = String(subscription.status || "").toLowerCase();
  const currentPeriodStartAt = getIsoFromUnixSeconds(subscription.current_period_start);
  const currentPeriodEndAt = getIsoFromUnixSeconds(subscription.current_period_end);
  const plusDaysLeft = getDaysLeftUntil(currentPeriodEndAt);

  return buildMembershipBreakdownEntry({
    active: isPremiumStatus(status) && (!currentPeriodEndAt || plusDaysLeft > 0),
    totalDays: getDaysBetween(currentPeriodStartAt, currentPeriodEndAt),
    daysLeft: plusDaysLeft,
    expiresAt: currentPeriodEndAt,
    currentPeriodStartAt,
    currentPeriodEndAt,
    status: status || null,
  });
}

async function getStripeMembershipFromInvoices(customerId) {
  if (!stripeClient || !customerId) {
    return null;
  }

  const invoices = await stripeClient.invoices.list({
    customer: customerId,
    limit: 25,
  });

  const items = Array.isArray(invoices?.data) ? invoices.data.filter(Boolean) : [];
  if (!items.length) {
    return null;
  }

  const paidInvoices = items
    .filter((invoice) => {
      const paid = invoice?.paid === true || String(invoice?.status || "").toLowerCase() === "paid";
      return paid && !isDiscordBotUnlimitedInvoice(invoice) && !isDiscordBotLicenseSubscription(getInvoiceSubscriptionDetails(invoice));
    })
    .sort((left, right) => {
      const leftTime = Number(left?.status_transitions?.paid_at || left?.created || 0);
      const rightTime = Number(right?.status_transitions?.paid_at || right?.created || 0);
      return rightTime - leftTime;
    });

  const invoice = paidInvoices[0];
  if (!invoice) {
    return null;
  }

  const lines = Array.isArray(invoice?.lines?.data) ? invoice.lines.data : [];
  const subscriptionLine = lines.find((line) => String(line?.type || "").toLowerCase() === "subscription") || lines[0];
  if (!subscriptionLine) {
    return null;
  }

  const periodStartAt = getIsoFromUnixSeconds(subscriptionLine?.period?.start);
  const periodEndAt = getIsoFromUnixSeconds(subscriptionLine?.period?.end);
  const paidAtIso = getIsoFromUnixSeconds(invoice?.status_transitions?.paid_at || invoice?.created);
  const plusDaysLeft = getDaysLeftUntil(periodEndAt);
  const active = Boolean(periodEndAt && plusDaysLeft > 0);

  return buildMembershipBreakdownEntry({
    active,
    totalDays: getDaysBetween(periodStartAt, periodEndAt),
    daysLeft: plusDaysLeft,
    expiresAt: periodEndAt,
    currentPeriodStartAt: periodStartAt || paidAtIso,
    currentPeriodEndAt: periodEndAt,
    status: active ? "active" : "paid_history",
  });
}

async function persistStripeMembershipSnapshotIfNeeded(row, membership, debug = null) {
  if (!row?.id || !membership) {
    return;
  }

  const currentTotalRaw = Number.parseInt(String(row.stripe_days_total ?? ""), 10);
  const currentTotal = Number.isFinite(currentTotalRaw) ? Math.max(0, currentTotalRaw) : null;
  const currentStart = parseIsoDate(row.stripe_current_period_start_at)?.toISOString() || null;
  const currentEnd = parseIsoDate(row.stripe_current_period_end_at)?.toISOString() || null;
  const nextTotal = membership.totalDays != null ? Math.max(0, Number(membership.totalDays) || 0) : null;
  const nextStart = membership.currentPeriodStartAt || null;
  const nextEnd = membership.currentPeriodEndAt || null;

  if (currentTotal === nextTotal && currentStart === nextStart && currentEnd === nextEnd) {
    console.log("[stripe-sync] stripe snapshot already current", {
      userId: row.id,
      customerId: row.stripe_customer_id || null,
      stripeDaysTotal: currentTotal,
      stripeCurrentPeriodStartAt: currentStart,
      stripeCurrentPeriodEndAt: currentEnd,
    });
    if (debug) {
      debug.persistResult = "already_current";
      debug.persistPayload = {
        stripeDaysTotal: currentTotal,
        stripeCurrentPeriodStartAt: currentStart,
        stripeCurrentPeriodEndAt: currentEnd,
      };
    }
    return;
  }

  try {
    const updatedUser = await updateAuthUserFields(row.id, buildStripeMembershipStorageFields({
      stripeDaysTotal: nextTotal,
      stripeCurrentPeriodStartAt: nextStart,
      stripeCurrentPeriodEndAt: nextEnd,
    }));
    console.log("[stripe-sync] persisted Stripe snapshot", {
      userId: row.id,
      customerId: row.stripe_customer_id || null,
      stripeDaysTotal: nextTotal,
      stripeCurrentPeriodStartAt: nextStart,
      stripeCurrentPeriodEndAt: nextEnd,
      updateReturnedUser: Boolean(updatedUser),
    });
    if (debug) {
      debug.persistResult = Boolean(updatedUser) ? "updated" : "no_row_returned";
      debug.persistPayload = {
        stripeDaysTotal: nextTotal,
        stripeCurrentPeriodStartAt: nextStart,
        stripeCurrentPeriodEndAt: nextEnd,
      };
    }
  } catch (error) {
    console.warn("Could not persist Stripe membership snapshot:", error.message);
    if (debug) {
      debug.persistResult = "error";
      debug.persistError = error.message;
    }
  }
}

async function resolveMembershipSnapshot(row) {
  const complimentaryMembership = getStoredComplimentaryMembership(row);
  const liveStripeMembership = await getLiveStripeMembership(row);
  return buildCombinedMembershipSnapshot(liveStripeMembership, complimentaryMembership, row);
}

async function buildResolvedPublicUser(row) {
  if (!row) {
    return null;
  }

  const membership = await resolveMembershipSnapshot(row);
  const displayName = getVerifiedMemberDisplayName(row, readCommunityProfiles()[row.id]?.displayName);
  const admin = isAdminUser(row);
  const rewards = rewardsEngine.getMemberSummary(row.id);
  return {
    id: row.id,
    publicAlias: anonymousMemberAlias(row.id),
    email: row.email,
    displayName,
    username: displayName,
    isAdmin: admin,
    plan: membership.plan,
    premiumActive: membership.premiumActive,
    plusActive: membership.plan === "plus",
    proActive: membership.plan === "pro",
    stripeCustomerId: row.stripe_customer_id || null,
    stripeSubscriptionStatus: membership.stripeSubscriptionStatus,
    complimentaryExpiresAt: membership.complimentaryExpiresAt,
    complimentaryActive: membership.complimentaryActive,
    membershipSource: membership.membershipSource,
    plusDaysTotal: membership.plusDaysTotal,
    plusDaysLeft: membership.plusDaysLeft,
    plusExpiresAt: membership.plusExpiresAt,
    aiTokens: getAITokenBalance(row),
    rewardPoints: Math.max(0, Number(row.reward_points) || 0),
    ...(rewards ? { rewardsRank: rewards.rank, lifetimeXp: rewards.lifetimeXp } : {}),
    currentPeriodStartAt: membership.currentPeriodStartAt,
    currentPeriodEndAt: membership.currentPeriodEndAt,
    membershipBreakdown: membership.membershipBreakdown,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function buildAuthTablePath(query = "") {
  return `/rest/v1/${AUTH_USERS_TABLE}${query}`;
}

function parseIsoDate(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isModerationActionActive(action) {
  if (!action || action.active === false) {
    return false;
  }

  const expiresAt = parseIsoDate(action.expires_at || action.expiresAt);
  if (!expiresAt) {
    return true;
  }

  return expiresAt.getTime() > Date.now();
}

function getModerationReasonText(action) {
  return cleanText(action?.reason || action?.note || "", 280);
}

function getModerationActionType(action) {
  return cleanText(action?.action_type || action?.type, 80).toLowerCase();
}

function buildTablePath(tableName, query = "") {
  return `/rest/v1/${tableName}${query}`;
}

async function getAuthUserByEmail(email) {
  const normalizedEmail = normalizeEmail(email);
  const rows = await supabaseRequest(
    buildAuthTablePath(`?email=eq.${encodeURIComponent(normalizedEmail)}&select=*`)
  );

  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function getAuthUserById(userId) {
  const normalizedId = String(userId || "").trim();
  // Community posts created before sign-in may carry a guest-* author id.
  // The auth table is UUID-backed, so never send those values to PostgREST.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalizedId)) {
    return null;
  }
  const rows = await supabaseRequest(
    buildAuthTablePath(`?id=eq.${encodeURIComponent(normalizedId)}&select=*`)
  );

  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function createAuthUser(email, password, displayName = "", affiliate = null) {
  const normalizedEmail = normalizeEmail(email);
  const nowIso = new Date().toISOString();
  const payload = filterOptionalAuthColumns({
    id: randomUUID(),
    email: normalizedEmail,
    password_hash: hashPassword(password),
    plan: "free",
    premium_active: false,
    plus_active: false,
    stripe_customer_id: null,
    stripe_subscription_status: null,
    membership_source: "none",
    plus_days_total: null,
    plus_expires_at: null,
    plus_current_period_start_at: null,
    plus_current_period_end_at: null,
    stripe_days_total: null,
    stripe_current_period_start_at: null,
    stripe_current_period_end_at: null,
    ai_token_balance: AI_TOKEN_DEFAULT_BALANCE,
    created_at: nowIso,
    updated_at: nowIso,
  });

  // Reserve the welcome ticket before inserting the account. Both signup
  // methods use this path, and retries with an existing account do not.
  const wheelState = readReferralProgram();
  wheelState.wheelTickets.push({
    id: randomUUID(), userId: payload.id, sourceType: "signup",
    createdAt: nowIso, spentAt: null, status: "available",
  });
  writeReferralProgram(wheelState);

  let rows;
  let insertPayload = payload;
  while (true) {
    try {
      rows = await supabaseRequest(buildAuthTablePath(), {
        method: "POST",
        headers: {
          Prefer: "return=representation",
        },
        body: JSON.stringify(insertPayload),
      });
      break;
    } catch (error) {
      const missingColumn = extractMissingSupabaseColumnName(error);
      if (!missingColumn || !OPTIONAL_AUTH_USER_COLUMNS.has(missingColumn) || !Object.prototype.hasOwnProperty.call(insertPayload, missingColumn)) {
        throw error;
      }

      missingOptionalAuthUserColumns.add(missingColumn);
      insertPayload = filterOptionalAuthColumns(insertPayload);
    }
  }
  const createdUser = (Array.isArray(rows) ? rows[0] : rows) || payload;
  if (displayName) {
    const profiles = readCommunityProfiles();
    profiles[createdUser.id] = { ...(profiles[createdUser.id] || {}), displayName };
    writeCommunityProfiles(profiles);
  }
  if (affiliate) saveRegistrationReferral(createdUser, affiliate);
  return createdUser;
}

async function tryPersistGoogleIdentity(userId, googleProfile) {
  if (!googleProfile || !userId) {
    return null;
  }

  try {
    return await updateAuthUserFields(userId, {
      google_id: googleProfile.googleId || null,
      auth_provider: "google",
      google_picture_url: googleProfile.picture || null,
      google_email_verified: Boolean(googleProfile.emailVerified),
    });
  } catch (error) {
    console.warn("Could not persist Google identity fields:", error.message);
    return null;
  }
}

async function updateAuthUserLoginStamp(userId) {
  const nowIso = new Date().toISOString();
  await supabaseRequest(buildAuthTablePath(`?id=eq.${encodeURIComponent(userId)}`), {
    method: "PATCH",
    body: JSON.stringify({
      updated_at: nowIso,
      last_login_at: nowIso,
    }),
  });
}

async function updateAuthUserFields(userId, fields) {
  const payload = filterOptionalAuthColumns({
    ...fields,
    updated_at: new Date().toISOString(),
  });

  let rows;
  let updatePayload = payload;
  while (true) {
    try {
      rows = await supabaseRequest(buildAuthTablePath(`?id=eq.${encodeURIComponent(userId)}`), {
        method: "PATCH",
        headers: {
          Prefer: "return=representation",
        },
        body: JSON.stringify(updatePayload),
      });
      break;
    } catch (error) {
      const missingColumn = extractMissingSupabaseColumnName(error);
      if (!missingColumn || !OPTIONAL_AUTH_USER_COLUMNS.has(missingColumn) || !Object.prototype.hasOwnProperty.call(updatePayload, missingColumn)) {
        throw error;
      }

      missingOptionalAuthUserColumns.add(missingColumn);
      updatePayload = filterOptionalAuthColumns(updatePayload);
    }
  }
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function debitAITokens(userId, cost, transaction = {}) {
  const normalizedCost = Math.max(1, Number.parseInt(cost, 10) || 1);

  // The balance predicate prevents two overlapping requests from spending the same token.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const user = await getAuthUserById(userId);
    if (!user) {
      const error = new Error("User not found.");
      error.statusCode = 401;
      throw error;
    }

    const balance = getAITokenBalance(user);
    if (user.ai_token_balance == null || user.ai_token_balance === "") {
      await supabaseRequest(
        buildAuthTablePath(`?id=eq.${encodeURIComponent(userId)}&ai_token_balance=is.null`),
        {
          method: "PATCH",
          body: JSON.stringify({ ai_token_balance: AI_TOKEN_DEFAULT_BALANCE }),
        }
      );
      continue;
    }
    if (balance < normalizedCost) {
      const error = new Error("No AI tokens available. Add tokens before creating another thumbnail.");
      error.statusCode = 402;
      error.aiTokens = balance;
      throw error;
    }

    const rows = await supabaseRequest(
      buildAuthTablePath(`?id=eq.${encodeURIComponent(userId)}&ai_token_balance=eq.${balance}`),
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          ai_token_balance: balance - normalizedCost,
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (Array.isArray(rows) && rows[0]) {
      await recordAccountTransaction({
        userId, category: "ai_tokens", sourceType: transaction.sourceType || "ai_token_spend",
        sourceId: transaction.sourceId || randomUUID(), title: transaction.title || "AI tool usage",
        amountDelta: -normalizedCost, unit: "tokens", status: "accepted", note: transaction.note || "",
      });
      return getAITokenBalance(rows[0]);
    }
  }

  const error = new Error("Your AI token balance changed. Please try again.");
  error.statusCode = 409;
  throw error;
}

async function grantAITokensFromStripeCheckout(session) {
  const userId = String(session?.metadata?.appUserId || "").trim();
  const tokens = Number.parseInt(session?.metadata?.aiTokenQuantity, 10);
  const packageKey = String(session?.metadata?.aiTokenPackage || "").trim();
  const packageDefinition = getAITokenPackage(packageKey);
  const sessionId = String(session?.id || "").trim();

  if (!userId || !sessionId || !packageDefinition || packageDefinition.tokens !== tokens) {
    throw new Error("AI token checkout metadata is invalid.");
  }

  const rows = await supabaseRequest("/rest/v1/rpc/grant_ai_token_purchase", {
    method: "POST",
    body: JSON.stringify({
      p_session_id: sessionId,
      p_user_id: userId,
      p_tokens: tokens,
    }),
  });
  const balance = Number.parseInt(rows, 10) || 0;
  await recordAccountTransaction({ userId, category: "ai_tokens", sourceType: "ai_token_purchase", sourceId: sessionId, title: `Purchased ${tokens.toLocaleString("en-US")} AI tokens`, amountDelta: tokens, unit: "tokens", status: "accepted", note: "Stripe checkout" });
  const bonusTokens = Math.max(0, Number(packageDefinition.bonusTokens) || 0);
  if (!bonusTokens) return balance;
  const bonuses = readJsonFile(AI_TOKEN_PURCHASE_BONUSES_PATH, { sessions: {} });
  // Both Stripe's webhook and the success page can confirm a checkout. The
  // session id makes the bonus idempotent, just like the base-token RPC.
  if (bonuses.sessions?.[sessionId]) return balance;
  const user = await getAuthUserById(userId);
  if (!user) throw new Error("Could not find the token purchaser.");
  const updated = await updateAuthUserFields(userId, { ai_token_balance: getAITokenBalance(user) + bonusTokens });
  if (!updated) throw new Error("Could not apply the AI token purchase bonus.");
  // A purchase made during the current month remains available through the
  // end of next month. This starts the first expiry at October 31 for a
  // September purchase, then continues at every month-end thereafter.
  const expiresAt = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 2, 1)).toISOString();
  bonuses.sessions = bonuses.sessions && typeof bonuses.sessions === "object" ? bonuses.sessions : {};
  bonuses.sessions[sessionId] = { userId, amount: bonusTokens, remaining: bonusTokens, expiresAt, grantedAt: new Date().toISOString(), expiryVersion: 2 };
  writeJsonFile(AI_TOKEN_PURCHASE_BONUSES_PATH, bonuses);
  await recordAccountTransaction({ userId, category: "ai_tokens", sourceType: "ai_token_purchase_bonus", sourceId: `${sessionId}:bonus`, title: `Purchase bonus: ${bonusTokens.toLocaleString("en-US")} AI tokens`, amountDelta: bonusTokens, unit: "tokens", status: "accepted", note: `Expires ${expiresAt.slice(0, 10)}` });
  return getAITokenBalance(updated);
}

function getStripePriceProductId(price) {
  const product = price?.product;
  return typeof product === "string" ? product : String(product?.id || "").trim();
}

function getStripePriceId(price) {
  return String(typeof price === "string" ? price : price?.id || "").trim();
}

function isDiscordBotLicenseSubscription(subscription) {
  return subscription?.metadata?.productType === "discord_bot_license";
}

function getInvoiceSubscriptionDetails(invoice) {
  return invoice?.parent?.subscription_details || invoice?.subscription_details;
}

function isDiscordBotUnlimitedSubscription(subscription) {
  if (String(subscription?.metadata?.discordBotUnlimited || "").toLowerCase() === "true") {
    return true;
  }
  const items = Array.isArray(subscription?.items?.data) ? subscription.items.data : [];
  return items.some((item) => STRIPE_DISCORD_BOT_UNLIMITED_PRICE_IDS.has(getStripePriceId(item?.price)));
}

function isDiscordBotUnlimitedInvoice(invoice) {
  const metadata = Object.assign(
    {},
    invoice?.metadata || {},
    invoice?.subscription_details?.metadata || {},
    invoice?.parent?.subscription_details?.metadata || {}
  );
  if (String(metadata.discordBotUnlimited || "").toLowerCase() === "true" || String(metadata.productType || "").toLowerCase() === "discord_bot_unlimited") {
    return true;
  }
  const lines = Array.isArray(invoice?.lines?.data) ? invoice.lines.data : [];
  return lines.some((line) => STRIPE_DISCORD_BOT_UNLIMITED_PRICE_IDS.has(getStripePriceId(line?.price)));
}

function getMembershipInvoiceBillingInterval(invoice, subscription) {
  const lines = Array.isArray(invoice?.lines?.data) ? invoice.lines.data : [];
  const recurringLine = lines.find((line) => line?.price?.recurring?.interval);
  const invoiceInterval = String(recurringLine?.price?.recurring?.interval || "").trim().toLowerCase();
  if (invoiceInterval === "year") return "year";

  const subscriptionItems = Array.isArray(subscription?.items?.data) ? subscription.items.data : [];
  const yearlySubscriptionItem = subscriptionItems.find((item) => String(item?.price?.recurring?.interval || "").trim().toLowerCase() === "year");
  return yearlySubscriptionItem ? "year" : "month";
}

function getMembershipTokenCredits(plan, billingInterval) {
  if (plan === "pro") {
    return billingInterval === "year" ? PRO_ANNUAL_AI_TOKEN_CREDITS : PRO_MONTHLY_AI_TOKEN_CREDITS;
  }
  return billingInterval === "year" ? PLUS_ANNUAL_AI_TOKEN_CREDITS : PLUS_MONTHLY_AI_TOKEN_CREDITS;
}

async function grantMembershipTokensFromStripeInvoice(invoice) {
  const invoiceId = String(invoice?.id || "").trim();
  const customerId = typeof invoice?.customer === "string"
    ? invoice.customer
    : String(invoice?.customer?.id || "").trim();
  if (!invoiceId || !customerId || !stripeClient) return null;
  const billingReason = String(invoice?.billing_reason || "").trim().toLowerCase();
  if (billingReason && billingReason !== "subscription_create" && billingReason !== "subscription_cycle") {
    return null;
  }

  let subscription = null;
  const subscriptionId = typeof invoice?.subscription === "string"
    ? invoice.subscription
    : String(invoice?.subscription?.id || invoice?.parent?.subscription_details?.subscription || "").trim();
  if (subscriptionId) {
    subscription = await stripeClient.subscriptions.retrieve(subscriptionId, {
      expand: ["items.data.price.product"],
    }).catch(() => null);
  }
  if (!subscription) return null;

  const plan = getStripeSubscriptionPlan(subscription);
  if (plan !== "plus" && plan !== "pro") {
    return null;
  }

  let user = await getAuthUserByStripeCustomerId(customerId);
  if (!user && subscription?.metadata?.appUserId) {
    user = await getAuthUserById(subscription.metadata.appUserId);
  }
  if (!user) return null;

  const billingInterval = getMembershipInvoiceBillingInterval(invoice, subscription);
  const tokenCredits = getMembershipTokenCredits(plan, billingInterval);

  const rows = await supabaseRequest("/rest/v1/rpc/grant_ai_token_purchase", {
    method: "POST",
    body: JSON.stringify({
      // Invoice IDs are stable, so Stripe webhook retries cannot award the same billing period twice.
      p_session_id: "membership-" + plan + "-" + billingInterval + ":" + invoiceId,
      p_user_id: user.id,
      p_tokens: tokenCredits,
    }),
  });

  const balance = Number.parseInt(rows, 10) || 0;
  await recordAccountTransaction({ userId: user.id, category: "ai_tokens", sourceType: "membership_token_credit", sourceId: "membership-" + plan + "-" + billingInterval + ":" + invoiceId, title: `${plan === "pro" ? "Pro" : "Plus"} membership AI token credit`, amountDelta: tokenCredits, unit: "tokens", status: "accepted", note: `${billingInterval} membership renewal` });
  return balance;
}

async function getDeviceLinksForUser(userId) {
  const normalizedUserId = String(userId || "").trim();
  if (!normalizedUserId) {
    return [];
  }

  const rows = await supabaseRequest(
    buildTablePath(
      DEVICE_LINKS_TABLE,
      `?user_id=eq.${encodeURIComponent(normalizedUserId)}&select=*`
    )
  ).catch(() => []);

  return Array.isArray(rows) ? rows : [];
}

async function getDeviceLinksForDevice(deviceId) {
  const normalizedDeviceId = String(deviceId || "").trim();
  if (!normalizedDeviceId) {
    return [];
  }

  const rows = await supabaseRequest(
    buildTablePath(
      DEVICE_LINKS_TABLE,
      `?device_id=eq.${encodeURIComponent(normalizedDeviceId)}&select=*`
    )
  ).catch(() => []);

  return Array.isArray(rows) ? rows : [];
}

async function linkDeviceToUser(user, deviceId) {
  const normalizedUserId = String(user?.id || "").trim();
  const normalizedEmail = normalizeEmail(user?.email);
  const normalizedDeviceId = String(deviceId || "").trim();

  if (!normalizedUserId || !normalizedDeviceId) {
    return null;
  }

  const existingLinks = await getDeviceLinksForDevice(normalizedDeviceId);
  const existingLink = existingLinks.find((row) => String(row.user_id || "").trim() === normalizedUserId) || null;
  const nowIso = new Date().toISOString();

  if (existingLink) {
    const rows = await supabaseRequest(
      buildTablePath(DEVICE_LINKS_TABLE, `?id=eq.${encodeURIComponent(existingLink.id)}`),
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          user_email: normalizedEmail || null,
          last_seen_at: nowIso,
          updated_at: nowIso,
        }),
      }
    ).catch(() => []);

    return Array.isArray(rows) && rows[0] ? rows[0] : existingLink;
  }

  const rows = await supabaseRequest(buildTablePath(DEVICE_LINKS_TABLE), {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      id: randomUUID(),
      user_id: normalizedUserId,
      user_email: normalizedEmail || null,
      device_id: normalizedDeviceId,
      created_at: nowIso,
      updated_at: nowIso,
      last_seen_at: nowIso,
    }),
  }).catch(() => []);

  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function getModerationActionsByUser(user) {
  const normalizedUserId = String(user?.id || "").trim();
  const normalizedEmail = normalizeEmail(user?.email);
  let rows = [];

  if (normalizedUserId) {
    rows = rows.concat(
      await supabaseRequest(
        buildTablePath(MODERATION_ACTIONS_TABLE, `?user_id=eq.${encodeURIComponent(normalizedUserId)}&select=*`)
      ).catch(() => [])
    );
  }

  if (normalizedEmail) {
    rows = rows.concat(
      await supabaseRequest(
        buildTablePath(MODERATION_ACTIONS_TABLE, `?user_email=eq.${encodeURIComponent(normalizedEmail)}&select=*`)
      ).catch(() => [])
    );
  }

  const seenIds = new Set();
  return rows.filter((row) => {
    const id = String(row?.id || "");
    if (!id || seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });
}

async function getModerationActionsByDevice(deviceId) {
  const normalizedDeviceId = String(deviceId || "").trim();
  if (!normalizedDeviceId) {
    return [];
  }

  const rows = await supabaseRequest(
    buildTablePath(MODERATION_ACTIONS_TABLE, `?device_id=eq.${encodeURIComponent(normalizedDeviceId)}&select=*`)
  ).catch(() => []);

  return Array.isArray(rows) ? rows : [];
}

async function deactivateModerationAction(actionId) {
  const normalizedActionId = String(actionId || "").trim();
  if (!normalizedActionId) {
    return null;
  }

  const rows = await supabaseRequest(
    buildTablePath(MODERATION_ACTIONS_TABLE, `?id=eq.${encodeURIComponent(normalizedActionId)}`),
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        active: false,
        updated_at: new Date().toISOString(),
      }),
    }
  ).catch(() => []);

  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function summarizeModerationForTarget(user, deviceId = "") {
  // Admins must always retain access to the control surface, including chat.
  // This prevents a stale account-level action from locking the site owner out.
  if (isAdminUser(user)) {
    return {
      websiteBlacklisted: false,
      websiteBlacklistReason: "",
      chatBanned: false,
      chatBanReason: "",
      chatTimeoutUntil: null,
      chatTimeoutReason: "",
      activeActions: [],
    };
  }

  const userActions = user ? await getModerationActionsByUser(user) : [];
  const deviceActions = deviceId ? await getModerationActionsByDevice(deviceId) : [];
  const actions = userActions.concat(deviceActions);
  const activeActions = [];

  for (const action of actions) {
    if (isModerationActionActive(action)) {
      activeActions.push(action);
      continue;
    }

    if (action?.active !== false && action?.id) {
      await deactivateModerationAction(action.id).catch(() => null);
    }
  }

  let websiteBlacklisted = false;
  let websiteBlacklistReason = "";
  let chatBanned = false;
  let chatBanReason = "";
  let chatTimeoutUntil = null;
  let chatTimeoutReason = "";

  activeActions.forEach((action) => {
    const type = getModerationActionType(action);
    const reason = getModerationReasonText(action);
    const expiresAt = parseIsoDate(action.expires_at || action.expiresAt);

    if (type === "site_blacklist_account" || type === "site_blacklist_device") {
      websiteBlacklisted = true;
      if (!websiteBlacklistReason && reason) websiteBlacklistReason = reason;
    }

    if (type === "chat_ban") {
      chatBanned = true;
      if (!chatBanReason && reason) chatBanReason = reason;
    }

    if (type === "chat_timeout" && expiresAt) {
      if (!chatTimeoutUntil || expiresAt.getTime() > new Date(chatTimeoutUntil).getTime()) {
        chatTimeoutUntil = expiresAt.toISOString();
        chatTimeoutReason = reason;
      }
    }
  });

  return {
    websiteBlacklisted,
    websiteBlacklistReason,
    chatBanned,
    chatBanReason,
    chatTimeoutUntil,
    chatTimeoutReason,
    activeActions: activeActions.map((action) => ({
      id: action.id,
      type: getModerationActionType(action),
      reason: getModerationReasonText(action),
      expiresAt: action.expires_at || null,
      deviceId: action.device_id || null,
      createdAt: action.created_at || null,
    })),
  };
}

async function createModerationAction(action) {
  const nowIso = new Date().toISOString();
  const payload = {
    id: randomUUID(),
    user_id: action.userId || null,
    user_email: action.userEmail || null,
    device_id: action.deviceId || null,
    action_type: action.actionType,
    reason: action.reason || null,
    note: action.note || null,
    active: true,
    expires_at: action.expiresAt || null,
    admin_user_id: action.adminUserId || null,
    admin_email: action.adminEmail || null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const rows = await supabaseRequest(buildTablePath(MODERATION_ACTIONS_TABLE), {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(payload),
  });

  return Array.isArray(rows) && rows[0] ? rows[0] : payload;
}

async function clearModerationActionsForTarget(actionType, user, options = {}) {
  const normalizedType = String(actionType || "").trim().toLowerCase();
  const includeDevices = Boolean(options.includeDevices);
  const deviceRows = includeDevices && user?.id ? await getDeviceLinksForUser(user.id) : [];
  const linkedDeviceIds = deviceRows
    .map((row) => String(row.device_id || "").trim())
    .filter(Boolean);

  const allActions = (await getModerationActionsByUser(user)).concat(
    ...(await Promise.all(linkedDeviceIds.map((deviceId) => getModerationActionsByDevice(deviceId))))
  );

  const seen = new Set();
  const matchingActions = allActions.filter((action) => {
    const id = String(action?.id || "");
    if (!id || seen.has(id)) return false;
    seen.add(id);
    const type = getModerationActionType(action);
    if (type !== normalizedType) return false;
    if (action.active === false) return false;
    return true;
  });

  await Promise.all(matchingActions.map((action) => deactivateModerationAction(action.id).catch(() => null)));
  return matchingActions.length;
}

async function deleteAuthUser(userId) {
  const rows = await supabaseRequest(buildAuthTablePath(`?id=eq.${encodeURIComponent(userId)}`), {
    method: "DELETE",
    headers: {
      Prefer: "return=representation",
    },
  });

  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function cancelStripeCustomerSubscriptions(customerId) {
  if (!stripeClient || !customerId) {
    return;
  }

  const subscriptions = await stripeClient.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 100,
  });

  const items = Array.isArray(subscriptions?.data) ? subscriptions.data : [];
  for (const subscription of items) {
    const status = String(subscription?.status || "").toLowerCase();
    if (["canceled", "incomplete_expired"].includes(status)) {
      continue;
    }

    try {
      await stripeClient.subscriptions.cancel(subscription.id);
    } catch (error) {
      console.warn(`Could not cancel subscription ${subscription.id}:`, error.message);
    }
  }

  try {
    await stripeClient.customers.del(customerId);
  } catch (error) {
    console.warn(`Could not delete Stripe customer ${customerId}:`, error.message);
  }
}

async function getAuthUserByStripeCustomerId(customerId) {
  const normalizedCustomerId = String(customerId || "").trim();
  if (!normalizedCustomerId) {
    return null;
  }

  const rows = await supabaseRequest(
    buildAuthTablePath(
      `?stripe_customer_id=eq.${encodeURIComponent(normalizedCustomerId)}&select=*`
    )
  );

  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function getAuthUsersWithStripeCustomerIds() {
  const rows = await supabaseRequest(
    buildAuthTablePath(`?stripe_customer_id=not.is.null&select=*`)
  ).catch(() => []);

  return Array.isArray(rows)
    ? rows.filter((row) => String(row?.stripe_customer_id || "").trim())
    : [];
}

async function getOrCreateStripeCustomerForUser(user) {
  if (user.stripe_customer_id) {
    return user.stripe_customer_id;
  }

  const customer = await stripeClient.customers.create({
    email: user.email,
    metadata: { appUserId: user.id },
  }, { idempotencyKey: "rblxtools-customer:" + user.id });

  await updateAuthUserFields(user.id, {
    stripe_customer_id: customer.id,
  });

  return customer.id;
}

async function getStripeCheckoutCustomerParams(user) {
  if (String(STRIPE_SECRET_KEY || "").startsWith("sk_test_")) {
    const email = String(user?.email || "").trim();
    return email ? { customer_email: email } : {};
  }

  return { customer: await getOrCreateStripeCustomerForUser(user) };
}

function buildMembershipStorageFields(snapshot = {}) {
  const plan = snapshot.plan || (snapshot.premiumActive ? "plus" : "free");
  return {
    premium_active: Boolean(snapshot.premiumActive),
    plus_active: isPlusPlan(plan),
    plan,
    stripe_subscription_status: snapshot.stripeSubscriptionStatus || null,
    membership_source: snapshot.membershipSource || (snapshot.premiumActive ? "account" : "none"),
    plus_days_total: snapshot.plusDaysTotal != null ? Math.max(0, Number(snapshot.plusDaysTotal) || 0) : null,
    plus_expires_at: snapshot.plusExpiresAt || null,
    plus_current_period_start_at: snapshot.currentPeriodStartAt || null,
    plus_current_period_end_at: snapshot.currentPeriodEndAt || null,
    stripe_days_total: snapshot.stripeDaysTotal != null ? Math.max(0, Number(snapshot.stripeDaysTotal) || 0) : null,
    stripe_current_period_start_at: snapshot.stripeCurrentPeriodStartAt || null,
    stripe_current_period_end_at: snapshot.stripeCurrentPeriodEndAt || null,
  };
}

function buildStripeMembershipStorageFields(snapshot = {}) {
  return filterOptionalAuthColumns({
    stripe_days_total: snapshot.stripeDaysTotal != null ? Math.max(0, Number(snapshot.stripeDaysTotal) || 0) : null,
    stripe_current_period_start_at: snapshot.stripeCurrentPeriodStartAt || null,
    stripe_current_period_end_at: snapshot.stripeCurrentPeriodEndAt || null,
  });
}

async function syncSubscriptionStateForUser(userId, customerId, subscriptionStatus, membershipFields = {}) {
    const currentUser = await getAuthUserById(userId);
    const complimentaryMembership = getStoredComplimentaryMembership(currentUser);
  const storedMembershipSource = String(currentUser?.membership_source || "").toLowerCase();
  const timedGrantSource = storedMembershipSource.includes("complimentary grant") ? "complimentary" : "robux purchase";
  const hasComplimentaryData = Boolean(
    complimentaryMembership &&
    (complimentaryMembership.totalDays != null ||
      complimentaryMembership.expiresAt ||
      complimentaryMembership.currentPeriodEndAt)
  );
  const stripeActive = isPremiumStatus(subscriptionStatus);
  const premiumActive = stripeActive || Boolean(complimentaryMembership && complimentaryMembership.active);
  // Pro is the higher tier, so a Plus sync must never demote an existing Pro account.
  const keepExistingPro = isProMember(currentUser) && normalizeMembershipPlan(membershipFields.plan) !== "pro";
  const resolvedPlan = premiumActive ? (keepExistingPro ? "pro" : normalizeMembershipPlan(membershipFields.plan)) : "free";
    const membershipSource = stripeActive && hasComplimentaryData
      ? "stripe + " + timedGrantSource
      : stripeActive
        ? "stripe"
        : hasComplimentaryData
          ? timedGrantSource
          : "none";
    const hasStripeSnapshotData = membershipFields &&
      (membershipFields.stripeDaysTotal != null ||
        membershipFields.stripeCurrentPeriodStartAt ||
        membershipFields.stripeCurrentPeriodEndAt);
    return updateAuthUserFields(userId, {
      stripe_customer_id: customerId || null,
      premium_active: premiumActive,
      plus_active: isPlusPlan(resolvedPlan),
      plan: resolvedPlan,
      stripe_subscription_status: subscriptionStatus || null,
      membership_source: resolvedPlan === "pro" ? "stripe" : membershipSource,
      ...(resolvedPlan === "pro" ? {
        plus_days_total: null,
        plus_expires_at: null,
        plus_current_period_start_at: null,
        plus_current_period_end_at: null,
      } : {}),
      ...(hasStripeSnapshotData ? buildStripeMembershipStorageFields(membershipFields) : {}),
    });
  }

function buildStripeMembershipFieldsFromSubscription(subscription) {
  const currentPeriodStartAt = getIsoFromUnixSeconds(subscription?.current_period_start);
  const currentPeriodEndAt = getIsoFromUnixSeconds(subscription?.current_period_end);
  return {
    plan: getStripeSubscriptionPlan(subscription),
    stripeDaysTotal: getDaysBetween(currentPeriodStartAt, currentPeriodEndAt),
    stripeCurrentPeriodStartAt: currentPeriodStartAt,
    stripeCurrentPeriodEndAt: currentPeriodEndAt,
  };
}

function rankStripeSubscription(left, right) {
  const leftStatus = String(left?.status || "").toLowerCase();
  const rightStatus = String(right?.status || "").toLowerCase();
  const leftRank = isPremiumStatus(leftStatus) ? (getStripeSubscriptionPlan(left) === "pro" ? 4 : 3) : leftStatus === "past_due" ? 2 : 1;
  const rightRank = isPremiumStatus(rightStatus) ? (getStripeSubscriptionPlan(right) === "pro" ? 4 : 3) : rightStatus === "past_due" ? 2 : 1;
  if (leftRank !== rightRank) {
    return rightRank - leftRank;
  }

  return Number(right?.created || 0) - Number(left?.created || 0);
}

async function syncLatestStripeSubscriptionForCustomer(customerId, debug = null) {
  if (!stripeClient || !customerId) {
    if (debug) {
      debug.subscriptionSyncResult = "skipped_no_client_or_customer";
    }
    return null;
  }

  const subscriptions = await stripeClient.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 10,
  });

  const items = Array.isArray(subscriptions?.data) ? subscriptions.data.filter(Boolean).filter((subscription) => !isDiscordBotUnlimitedSubscription(subscription) && !isDiscordBotLicenseSubscription(subscription)) : [];
  if (!items.length) {
    if (debug) {
      debug.subscriptionSyncResult = "no_subscriptions";
    }
    return null;
  }

  const subscription = items.sort(rankStripeSubscription)[0];
  if (!subscription) {
    if (debug) {
      debug.subscriptionSyncResult = "no_ranked_subscription";
    }
    return null;
  }

  const result = await syncSubscriptionStateFromStripeSubscription(subscription);
  if (debug) {
    debug.subscriptionSyncResult = result ? "updated" : "no_user_matched";
    debug.subscriptionStatus = subscription.status || null;
    debug.subscriptionPeriodStartAt = getIsoFromUnixSeconds(subscription.current_period_start);
    debug.subscriptionPeriodEndAt = getIsoFromUnixSeconds(subscription.current_period_end);
  }
  return result;
}

async function getPrimaryStripeSubscriptionForCustomer(customerId, options = {}) {
  if (!stripeClient || !customerId) {
    return null;
  }
  const includeCanceled = Boolean(options.includeCanceled);
  const subscriptions = await stripeClient.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 25,
  });
  const items = Array.isArray(subscriptions?.data) ? subscriptions.data.filter(Boolean).filter((subscription) => !isDiscordBotUnlimitedSubscription(subscription) && !isDiscordBotLicenseSubscription(subscription)) : [];
  const permittedStatuses = options.retentionEligible
    ? ["active", "trialing", "past_due"]
    : null;
  const filtered = includeCanceled
    ? items
    : items.filter((subscription) => {
        const status = String(subscription?.status || "").toLowerCase();
        return permittedStatuses ? permittedStatuses.includes(status) : isPremiumStatus(status);
      });
  if (!filtered.length) {
    return null;
  }
  return filtered.sort(rankStripeSubscription)[0] || null;
}

async function syncStripeSubscriptionObject(subscription) {
  if (!subscription) {
    return null;
  }
  return syncSubscriptionStateFromStripeSubscription(subscription);
}

async function performStripeAdminAction(targetUser, action, payload = {}) {
  if (!targetUser?.stripe_customer_id) {
    const error = new Error("This member does not have a Stripe customer attached.");
    error.statusCode = 400;
    throw error;
  }
  if (action === "add_days") {
    const subscription = await getPrimaryStripeSubscriptionForCustomer(targetUser.stripe_customer_id, {
      includeCanceled: false,
    });
    if (!subscription) {
      const error = new Error("No active Stripe subscription was found for this member.");
      error.statusCode = 404;
      throw error;
    }
    const requestedDays = Number.parseInt(String(payload.days || "0"), 10);
    const days = Number.isFinite(requestedDays) ? Math.max(1, Math.min(requestedDays, 365)) : 0;
    if (!days) {
      const error = new Error("Add at least 1 day for the Stripe extension.");
      error.statusCode = 400;
      throw error;
    }
    const baseEndUnix = Number(subscription.current_period_end || 0);
    const baseEnd = baseEndUnix > 0 ? baseEndUnix : Math.floor(Date.now() / 1000);
    const extendedTrialEnd = baseEnd + (days * 86400);
    try {
      stripeResult = await stripeClient.subscriptions.update(subscription.id, {
        trial_end: extendedTrialEnd,
        proration_behavior: "none",
      });
    } catch (_error) {
      const wrapped = new Error("Stripe did not allow a direct subscription day extension for this member. Use complimentary days for make-good time if needed.");
      wrapped.statusCode = 400;
      throw wrapped;
    }
    await syncStripeSubscriptionObject(stripeResult);
  } else if (action === "remove_plus") {
    const subscriptions = await stripeClient.subscriptions.list({
      customer: targetUser.stripe_customer_id,
      status: "all",
      limit: 100,
    });
    const items = Array.isArray(subscriptions?.data) ? subscriptions.data.filter(Boolean) : [];
    const activeSubscriptions = items.filter((subscription) => {
      const status = String(subscription?.status || "").toLowerCase();
      return !["canceled", "incomplete_expired"].includes(status);
    });
    for (const subscription of activeSubscriptions) {
      await stripeClient.subscriptions.cancel(subscription.id);
    }
    await updateAuthUserFields(targetUser.id, {
      premium_active: false,
      plus_active: false,
      plan: "free",
      stripe_subscription_status: "canceled",
      membership_source: "none",
      stripe_customer_id: null,
      stripe_days_total: null,
      stripe_current_period_start_at: null,
      stripe_current_period_end_at: null,
    });
  } else {
    const error = new Error("That Stripe action is not supported.");
    error.statusCode = 400;
    throw error;
  }

  const refreshed = await getAuthUserById(targetUser.id);
  return refreshed || targetUser;
}

async function refreshStripeMembershipForUserIfNeeded(user) {
    if (!user?.stripe_customer_id) {
      return user;
    }

    const refreshKey = String(user.id || user.stripe_customer_id);
    const recentRefresh = stripeMembershipRefreshes.get(refreshKey);
    if (recentRefresh && Date.now() - recentRefresh.startedAt < STRIPE_MEMBERSHIP_REFRESH_WINDOW_MS) {
      return user;
    }
  
    const debug = {
      customerId: user.stripe_customer_id,
      userId: user.id,
    };

    const refresh = (async () => {
      const bestMembership = await getBestStripeMembershipForCustomer(user.stripe_customer_id, debug);
      if (bestMembership) {
        await persistStripeMembershipSnapshotIfNeeded(user, bestMembership, debug);
      }
      await syncLatestStripeSubscriptionForCustomer(user.stripe_customer_id, debug);
      console.log("[stripe-sync] refreshed Stripe membership for user", {
        userId: user.id,
        customerId: user.stripe_customer_id,
        bestMembershipFound: Boolean(bestMembership),
        bestMembershipTotalDays: bestMembership?.totalDays ?? null,
        bestMembershipCurrentPeriodEndAt: bestMembership?.currentPeriodEndAt || null,
      });
      const refreshedUser = await getAuthUserById(user.id);
      if (refreshedUser) refreshedUser.__stripeSyncDebug = debug;
      return refreshedUser || user;
    })();
    stripeMembershipRefreshes.set(refreshKey, { startedAt: Date.now(), refresh });

    let timeoutId;
    try {
      const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("Stripe membership refresh timed out.")), STRIPE_MEMBERSHIP_REFRESH_TIMEOUT_MS);
      });
      return await Promise.race([refresh, timeout]);
    } catch (error) {
      console.warn("Could not refresh Stripe membership for user:", error.message);
      debug.error = error.message;
      user.__stripeSyncDebug = debug;
      return user;
    } finally {
      // The refresh may continue in the background after the short response
      // deadline. Keep its timestamp so repeated page loads do not pile up.
      // Clear only the local timer, never the refresh itself.
      if (typeof timeoutId !== "undefined") clearTimeout(timeoutId);
    }
  }

async function syncSubscriptionStateFromStripeSubscription(subscription) {
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer && subscription.customer.id
        ? subscription.customer.id
        : "";

  if (!customerId) {
    return null;
  }

  let user = await getAuthUserByStripeCustomerId(customerId);

  if (!user && subscription.metadata && subscription.metadata.appUserId) {
    user = await getAuthUserById(subscription.metadata.appUserId);
  }

  if (!user) {
    return null;
  }

  if (String(subscription.status || "").toLowerCase() === "canceled") {
    const complimentaryMembership = getStoredComplimentaryMembership(user);
    return updateAuthUserFields(user.id, {
      stripe_customer_id: customerId,
      premium_active: Boolean(complimentaryMembership && complimentaryMembership.active),
      plus_active: Boolean(complimentaryMembership && complimentaryMembership.active && !isProMember(user)),
      plan: complimentaryMembership && complimentaryMembership.active ? (isProMember(user) ? "pro" : "plus") : "free",
      stripe_subscription_status: subscription.status || null,
      membership_source: complimentaryMembership ? ((String(user.membership_source || "").toLowerCase().includes("complimentary grant") ? "complimentary grant" : "robux purchase") + (isProMember(user) ? " pro" : "")) : "none",
      ...buildStripeMembershipStorageFields({
        stripeDaysTotal: null,
        stripeCurrentPeriodStartAt: null,
        stripeCurrentPeriodEndAt: null,
      }),
    });
  }

  return syncSubscriptionStateForUser(
    user.id,
    customerId,
    subscription.status || null,
    buildStripeMembershipFieldsFromSubscription(subscription)
  );
}

async function setBillingAccessForCustomer(customerId, updates) {
  const user = await getAuthUserByStripeCustomerId(customerId);
  if (!user) {
    return null;
  }

  return updateAuthUserFields(user.id, {
    stripe_customer_id: customerId,
    ...updates,
  });
}

async function requireAuthenticatedUser(req) {
  assertAuthStorageConfigured();

  const token = getBearerToken(req);
  if (!token) {
    const error = new Error("Missing bearer token.");
    error.statusCode = 401;
    throw error;
  }

  const payload = verifyAuthToken(token);
  const user = await getAuthUserById(payload.sub);

  if (!user) {
    const error = new Error("User not found.");
    error.statusCode = 401;
    throw error;
  }

  return user;
}

async function getDiscordToolsProMember(req) {
  const suppliedSecret = String(req.get("X-RBLXTools-Tools-Secret") || "").trim();
  const discordUserId = String(req.get("X-RBLXTools-Discord-User-Id") || "").trim();
  const guildId = String(req.get("X-RBLXTools-Discord-Guild-Id") || "").trim();
  if (!suppliedSecret && !discordUserId) return null;

  if (!DISCORD_TOOLS_SERVICE_SECRET || !suppliedSecret || !/^\d+$/.test(discordUserId)) {
    const error = new Error("Invalid Discord tools request.");
    error.statusCode = 401;
    throw error;
  }

  const expected = Buffer.from(DISCORD_TOOLS_SERVICE_SECRET);
  const supplied = Buffer.from(suppliedSecret);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    const error = new Error("Invalid Discord tools request.");
    error.statusCode = 401;
    throw error;
  }

  if (guildId) {
    // The official RBLXTools server has account-level allowances handled by
    // the tools bot, rather than a customer-server license requirement.
    if (OFFICIAL_DISCORD_GUILD_ID && guildId === OFFICIAL_DISCORD_GUILD_ID) {
      const link = await getDiscordLinkByUserId(discordUserId);
      return link?.appUserId ? await getAuthUserById(link.appUserId) : null;
    }
    const serverAccess = await getDiscordServerAccess(guildId);
    if (!serverAccess.allowed) {
      const error = new Error(serverAccess.reason || "This Discord server cannot use RBLXTools Bot yet.");
      error.statusCode = 403;
      throw error;
    }
    const owner = await getAuthUserById(serverAccess.appUserId);
    if (!owner) {
      const error = new Error("The RBLXTools account that owns this Discord server is unavailable.");
      error.statusCode = 403;
      throw error;
    }
    return owner;
  }

  const link = await getDiscordLinkByUserId(discordUserId);
  const user = link ? await getAuthUserById(link.appUserId) : null;
  const membership = user ? await resolveMembershipSnapshot(user) : null;
  if (!user || !membership?.premiumActive || String(user.plan || "").toLowerCase() !== "pro") {
    const error = new Error("This Discord tool requires a linked, active RBLXTools Pro account.");
    error.statusCode = 403;
    throw error;
  }

  return user;
}

function requireDiscordToolsServiceSecret(req) {
  const suppliedSecret = String(req.get("X-RBLXTools-Tools-Secret") || "").trim();
  if (!DISCORD_TOOLS_SERVICE_SECRET || !suppliedSecret) {
    const error = new Error("Invalid Discord tools request.");
    error.statusCode = 401;
    throw error;
  }
  const expected = Buffer.from(DISCORD_TOOLS_SERVICE_SECRET);
  const supplied = Buffer.from(suppliedSecret);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    const error = new Error("Invalid Discord tools request.");
    error.statusCode = 401;
    throw error;
  }
}

async function requireDiscordToolsServiceIdentity(req) {
  requireDiscordToolsServiceSecret(req);
  const discordUserId = String(req.get("X-RBLXTools-Discord-User-Id") || "").trim();
  if (!/^\d+$/.test(discordUserId)) {
    const error = new Error("Invalid Discord tools request.");
    error.statusCode = 401;
    throw error;
  }
  const link = await getDiscordLinkByUserId(discordUserId);
  if (!link?.appUserId) {
    const error = new Error("Link your Discord account in RBLXTools before claiming a server.");
    error.statusCode = 403;
    throw error;
  }
  return { discordUserId, appUserId: String(link.appUserId) };
}

async function requireDiscordPaidCommandAccess(req, command) {
  requireDiscordToolsServiceSecret(req);
  const requiredPlan = getDiscordCommandRequiredPlan(command);
  const discordUserId = String(req.get("X-RBLXTools-Discord-User-Id") || "").trim();
  const guildId = String(req.get("X-RBLXTools-Discord-Guild-Id") || "").trim();
  if (!requiredPlan || !/^\d+$/.test(discordUserId) || !/^\d+$/.test(guildId)) {
    throw Object.assign(new Error("Invalid Discord tools request."), { statusCode: 401 });
  }
  const access = await getDiscordServerAccess(guildId);
  if (!access.allowed && guildId !== OFFICIAL_DISCORD_GUILD_ID) {
    throw Object.assign(new Error(access.reason || "Verify an active Discord Bot license in this server first."), { statusCode: 403 });
  }
  if (access.allowed && access.server?.sharedPaidCommands?.includes(command)) {
    const owner = await getAuthUserById(access.appUserId);
    if (owner && meetsDiscordCommandPlan(await resolveMembershipSnapshot(owner), requiredPlan)) return owner;
  }
  const link = await getDiscordLinkByUserId(discordUserId);
  const member = link?.appUserId ? await getAuthUserById(link.appUserId) : null;
  if (!member) {
    throw Object.assign(new Error("Link your Discord account to RBLXTools in Account Settings, then try again: <https://www.rblxtools.net/account-settings>"), { statusCode: 403 });
  }
  if (meetsDiscordCommandPlan(await resolveMembershipSnapshot(member), requiredPlan)) return member;
  const planLabel = requiredPlan === "pro" ? "Pro" : "Plus or Pro";
  throw Object.assign(new Error("This command requires an active RBLXTools " + planLabel + " subscription: <https://www.rblxtools.net/subscriptions>"), { statusCode: 403 });
}

async function requireActivePlusUser(req) {
  if (req.get("X-RBLXTools-Tools-Secret") || req.get("X-RBLXTools-Discord-User-Id")) {
    return requireDiscordPaidCommandAccess(req, "animations");
  }

  const user = await requireAuthenticatedUser(req);
  const membership = await resolveMembershipSnapshot(user);
  if (!membership.premiumActive) {
    const error = new Error("This tool requires an active RBLXTools Plus subscription.");
    error.statusCode = 403;
    throw error;
  }
  return user;
}

async function requireToolAccount(req, res, next) {
  const discordMember = await getDiscordToolsProMember(req).catch(() => null);
  req.toolAccount = discordMember || await tryGetAuthenticatedUser(req);
  return next();
}

async function tryGetAuthenticatedUser(req) {
  try {
    const token = getBearerToken(req);
    if (!token) {
      return null;
    }

    const payload = verifyAuthToken(token);
    const user = await getAuthUserById(payload.sub);
    return user || null;
  } catch (_error) {
    return null;
  }
}

async function verifyGoogleIdToken(idToken) {
  if (!isGoogleAuthConfigured()) {
    const error = new Error("Google sign-in is not configured.");
    error.statusCode = 500;
    throw error;
  }

  const token = String(idToken || "").trim();
  if (!token) {
    const error = new Error("Google credential is required.");
    error.statusCode = 400;
    throw error;
  }

  let response;
  try {
    response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });
  } catch (_error) {
    const error = new Error("Could not verify Google sign-in.");
    error.statusCode = 502;
    throw error;
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (_error) {
    payload = null;
  }

  if (!response.ok || !payload) {
    const error = new Error("Google sign-in could not be verified.");
    error.statusCode = 401;
    throw error;
  }

  const validIssuer = payload.iss === "accounts.google.com" || payload.iss === "https://accounts.google.com";
  if (!validIssuer) {
    const error = new Error("Google sign-in issuer is invalid.");
    error.statusCode = 401;
    throw error;
  }

  if (String(payload.aud || "").trim() !== GOOGLE_CLIENT_ID) {
    const error = new Error("Google sign-in is for the wrong app.");
    error.statusCode = 401;
    throw error;
  }

  const email = normalizeEmail(payload.email);
  if (!validateAuthEmail(email)) {
    const error = new Error("Google account email is invalid.");
    error.statusCode = 400;
    throw error;
  }

  const emailVerified = String(payload.email_verified || "").toLowerCase() === "true";
  if (!emailVerified) {
    const error = new Error("Your Google email must be verified before signing in.");
    error.statusCode = 401;
    throw error;
  }

  return {
    googleId: String(payload.sub || "").trim(),
    email,
    emailVerified,
    name: String(payload.name || payload.given_name || "").trim() || null,
    picture: String(payload.picture || "").trim() || null,
  };
}

async function getAuthenticatedSocketUser(socket, payload) {
  assertAuthStorageConfigured();

  const token = getSocketBearerToken(socket, payload);

  if (!token) {
    return null;
  }

  try {
    const decoded = verifyAuthToken(token);
    if (!decoded?.sub) {
      return null;
    }

    return await getAuthUserById(decoded.sub);
  } catch (_error) {
    return null;
  }
}

async function buildChatMemberProfile(payload, authenticatedUserOverride = null) {
  const sanitizedProfile = sanitizeChatMemberProfile(payload);
  const authenticatedUser = authenticatedUserOverride || await getAuthenticatedSocketUser(null, payload);

  if (!authenticatedUser) {
    return sanitizedProfile;
  }

  const membership = getEffectiveMembership(authenticatedUser);
  const sharedProfile = getCommunityProfileRecord(authenticatedUser);
  const fallbackName = String(authenticatedUser.email || "")
    .split("@")[0]
    .trim();

  return {
    ...sanitizedProfile,
    userId: authenticatedUser.id,
    displayName: sharedProfile.displayName || fallbackName || "Member",
    username: cleanText(authenticatedUser.username || sharedProfile.displayName || fallbackName, usernameLength),
    avatarUrl: sharedProfile.avatarUrl,
    bio: cleanText(sharedProfile.bio, chatBioLength),
    isPlus: membership.premiumActive,
    isGuest: false,
    plan: membership.plan,
  };
}

function syncChatMemberProfile(currentProfile, payload) {
  return sanitizeChatMemberProfile({
    displayName: payload?.displayName || payload?.name || currentProfile?.displayName,
    username: payload?.username || currentProfile?.username,
    userId: payload?.userId || currentProfile?.userId,
    avatarUrl: payload?.avatarUrl || currentProfile?.avatarUrl,
    bio: payload?.bio || currentProfile?.bio,
    isPlus: typeof payload?.isPlus === "boolean" ? payload.isPlus : currentProfile?.isPlus,
    isGuest: typeof payload?.isGuest === "boolean" ? payload.isGuest : currentProfile?.isGuest,
    plan: payload?.plan || currentProfile?.plan,
    favoriteTools: Array.isArray(payload?.favoriteTools)
      ? payload.favoriteTools
      : currentProfile?.favoriteTools,
  });
}

function isAdminUser(user) {
  if (!user || typeof user !== "object") {
    return false;
  }

  const adminAccess = getRuntimeAdminAccessConfig();
  const userId = String(user.id || "").trim();
  const userEmail = String(user.email || "").trim().toLowerCase();
  const username = String(user.username || "").trim().toLowerCase();

  return (
    (userId && adminAccess.userIds.has(userId)) ||
    (userEmail && adminAccess.userEmails.has(userEmail)) ||
    (username && adminAccess.usernames.has(username))
  );
}

function applyDashboardAdminAccess(dashboard, user) {
  if (!dashboard || !isAdminUser(user)) {
    return dashboard;
  }

  // Admins can configure and preview dashboard drafts without linking or claiming a server.
  dashboard.adminAccess = true;
  if (!dashboard.access) {
    dashboard.access = true;
    dashboard.mode = "admin";
  }
  return dashboard;
}

async function requireAdminUser(req) {
    const user = await requireAuthenticatedUser(req);
  const adminAccess = getRuntimeAdminAccessConfig();

  if (!adminAccess.userIds.size && !adminAccess.userEmails.size && !adminAccess.usernames.size) {
    const error = new Error("Admin allowlist is not configured.");
    error.statusCode = 500;
    throw error;
  }

  if (!isAdminUser(user)) {
    const error = new Error("This account is not allowed to use the admin panel.");
    error.statusCode = 403;
    throw error;
  }

    return user;
  }
  
  function requireOwnerStripePin(req) {
    const submittedPin = String(req.body?.ownerPin || "").trim();
    if (!submittedPin) {
      const error = new Error("Owner pin is required for Stripe Plus actions.");
      error.statusCode = 400;
      throw error;
    }
    if (submittedPin !== OWNER_STRIPE_PIN) {
      const error = new Error("Owner pin is not correct.");
      error.statusCode = 403;
      throw error;
    }
  }

async function getAuthUserByIdentifier(identifier) {
  const raw = String(identifier || "").trim();
  if (!raw) {
    return null;
  }

  if (raw.includes("@")) {
    return getAuthUserByEmail(raw);
  }

  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(raw)) {
    return null;
  }

  return getAuthUserById(raw);
}

function normalizeMembershipGrantSource(value) {
  return String(value || "robux").trim().toLowerCase() === "complimentary" ? "complimentary" : "robux";
}

async function grantComplimentaryPlusToUser(userId, days, grantSource) {
  const targetUser = await getAuthUserByIdentifier(userId);
  if (!targetUser) {
    const error = new Error("No member account was found for that Plus grant.");
    error.statusCode = 404;
    throw error;
  }

  const safeDays = Number.isFinite(days)
    ? Math.max(1, Math.min(days, MAX_COMPLIMENTARY_PLUS_DAYS))
    : DEFAULT_COMPLIMENTARY_PLUS_DAYS;
  const existingComplimentary = getStoredComplimentaryMembership(targetUser);
  const existingExpiry = parseIsoDate(existingComplimentary?.expiresAt || existingComplimentary?.currentPeriodEndAt);
  const extensionBaseMs = existingExpiry && existingExpiry.getTime() > Date.now()
    ? existingExpiry.getTime()
    : Date.now();
  const expiresAt = new Date(extensionBaseMs + safeDays * 24 * 60 * 60 * 1000).toISOString();
  const totalDays = Math.max(
    0,
    Number.isFinite(existingComplimentary?.totalDays) ? existingComplimentary.totalDays : 0
  ) + safeDays;
  const currentPeriodStartAt = new Date().toISOString();
  const hasStripeAccess = isPremiumStatus(targetUser.stripe_subscription_status);
  const sourceLabel = normalizeMembershipGrantSource(grantSource) === "complimentary" ? "complimentary grant" : "robux purchase";

  const updatedUser = await updateAuthUserFields(targetUser.id, {
    premium_active: true,
    plus_active: !isProMember(targetUser),
    plan: isProMember(targetUser) ? "pro" : "plus",
    membership_source: isProMember(targetUser) ? sourceLabel + " pro" : (hasStripeAccess ? "stripe + " + sourceLabel : sourceLabel),
    plus_days_total: totalDays,
    plus_expires_at: expiresAt,
    plus_current_period_start_at: currentPeriodStartAt,
    plus_current_period_end_at: expiresAt,
  });
  if (!updatedUser) {
    const error = new Error("Could not save the Plus access grant.");
    error.statusCode = 500;
    throw error;
  }

  return {
    user: updatedUser,
    days: safeDays,
    expiresAt,
    totalDays,
  };
}

async function grantComplimentaryProToUser(userId, days, grantSource) {
  const targetUser = await getAuthUserByIdentifier(userId);
  if (!targetUser) {
    const error = new Error("No member account was found for that Pro grant.");
    error.statusCode = 404;
    throw error;
  }
  const safeDays = Number.isFinite(days) ? Math.max(1, Math.min(days, MAX_COMPLIMENTARY_PLUS_DAYS)) : DEFAULT_COMPLIMENTARY_PLUS_DAYS;
  // Complimentary wheel rewards must never cancel or rewrite a paid Stripe
  // subscription. The stored grant remains a separate time entitlement.
  const existingComplimentary = getStoredComplimentaryMembership(targetUser);
  const existingExpiry = parseIsoDate(existingComplimentary?.expiresAt || existingComplimentary?.currentPeriodEndAt);
  const extensionBaseMs = existingExpiry && existingExpiry.getTime() > Date.now() ? existingExpiry.getTime() : Date.now();
  const expiresAt = new Date(extensionBaseMs + safeDays * 24 * 60 * 60 * 1000).toISOString();
  const totalDays = safeDays;
  const hasStripeAccess = isPremiumStatus(targetUser.stripe_subscription_status);
  const paidPlan = isProMember(targetUser) ? "pro" : "plus";
  const updatedUser = await updateAuthUserFields(targetUser.id, {
    premium_active: true,
    plus_active: hasStripeAccess ? paidPlan === "plus" : false,
    plan: hasStripeAccess ? paidPlan : "pro",
    membership_source: hasStripeAccess ? "stripe + complimentary grant" : (normalizeMembershipGrantSource(grantSource) === "complimentary" ? "complimentary grant" : "robux purchase") + " pro",
    plus_days_total: totalDays,
    plus_expires_at: expiresAt,
    plus_current_period_start_at: new Date().toISOString(),
    plus_current_period_end_at: expiresAt,
  });
  if (!updatedUser) {
    const error = new Error("Could not save the Pro access grant.");
    error.statusCode = 500;
    throw error;
  }
  return { user: updatedUser, days: safeDays, expiresAt, totalDays };
}

async function grantAITokensToUser(userId, amount) {
  const targetUser = await getAuthUserByIdentifier(userId);
  if (!targetUser) {
    const error = new Error("No member account was found for that token grant.");
    error.statusCode = 404;
    throw error;
  }
  const safeAmount = Math.max(1, Math.min(Number.parseInt(amount, 10) || 0, 100000));
  const updatedUser = await updateAuthUserFields(targetUser.id, {
    ai_token_balance: getAITokenBalance(targetUser) + safeAmount,
  });
  if (!updatedUser) {
    const error = new Error("Could not save the AI token grant.");
    error.statusCode = 500;
    throw error;
  }
  await recordAccountTransaction({ userId: targetUser.id, category: "ai_tokens", sourceType: "ai_token_admin_grant", sourceId: randomUUID(), title: "AI token grant", amountDelta: safeAmount, unit: "tokens", status: "accepted", note: "Granted by staff" });
  return { user: updatedUser, amount: safeAmount };
}

async function grantDailyStreakBenefit(userId, reward) {
  const bonus = reward?.bonus;
  if (!bonus || !bonus.type || !Number(bonus.amount)) return null;
  const sourceId = `daily-streak:${userId}:${reward.day}:${bonus.type}`;
  const amount = Math.max(1, Math.round(Number(bonus.amount) || 0));
  if (bonus.type === "p") {
    const user = await getAuthUserById(userId);
    if (!user) throw new Error("Could not find the member for this daily reward.");
    const updated = await updateAuthUserFields(user.id, { reward_points: Math.max(0, Number(user.reward_points) || 0) + amount });
    if (!updated) throw new Error("Could not apply the daily points reward.");
    await recordAccountTransaction({ userId: user.id, category: "points", sourceType: "daily_streak", sourceId, title: `Day ${reward.day} daily streak points`, amountDelta: amount, unit: "points", status: "accepted", note: "Daily streak reward" });
    return `${amount.toLocaleString("en-US")} RBLX Points`;
  }
  if (bonus.type === "t") {
    const user = await getAuthUserById(userId);
    if (!user) throw new Error("Could not find the member for this daily reward.");
    const updated = await updateAuthUserFields(user.id, { ai_token_balance: getAITokenBalance(user) + amount });
    if (!updated) throw new Error("Could not apply the daily AI token reward.");
    await recordAccountTransaction({ userId: user.id, category: "ai_tokens", sourceType: "daily_streak", sourceId, title: `Day ${reward.day} daily streak AI tokens`, amountDelta: amount, unit: "tokens", status: "accepted", note: "Daily streak reward" });
    return `${amount.toLocaleString("en-US")} AI Tokens`;
  }
  if (bonus.type === "l") {
    await grantComplimentaryPlusToUser(userId, amount, "complimentary");
    return `${amount} day${amount === 1 ? "" : "s"} of Plus`;
  }
  if (bonus.type === "r") {
    await grantComplimentaryProToUser(userId, amount, "complimentary");
    return `${amount} day${amount === 1 ? "" : "s"} of Pro`;
  }
  // Coupon rewards remain an entitlement until the checkout coupon system has
  // a per-member code issuer; do not pretend a discount was applied.
  if (bonus.type === "c") return `${amount}% AI-token coupon entitlement`;
  return null;
}

async function removePlusFromUser(userId) {
  const targetUser = await getAuthUserByIdentifier(userId);
  if (!targetUser) {
    const error = new Error("No member account was found for that Plus removal.");
    error.statusCode = 404;
    throw error;
  }

  const hasStripeAccess = isPremiumStatus(targetUser.stripe_subscription_status);
  const updatedUser = await updateAuthUserFields(targetUser.id, {
    premium_active: hasStripeAccess,
    plus_active: hasStripeAccess && !isProMember(targetUser),
    plan: hasStripeAccess ? "plus" : "free",
    membership_source: hasStripeAccess ? "stripe" : "none",
    plus_days_total: null,
    plus_expires_at: null,
    plus_current_period_start_at: null,
    plus_current_period_end_at: null,
  });
  if (!updatedUser) {
    const error = new Error("Could not save the Plus removal.");
    error.statusCode = 500;
    throw error;
  }

  return updatedUser;
}

async function removeComplimentaryMembershipDays(userId, plan, days) {
  const targetUser = await getAuthUserByIdentifier(userId);
  if (!targetUser) {
    const error = new Error("No member account was found for this membership adjustment.");
    error.statusCode = 404;
    throw error;
  }

  const requestedPlan = normalizeMembershipPlan(plan);
  if (requestedPlan !== "plus" && requestedPlan !== "pro") {
    const error = new Error("Choose either Plus or Pro for this membership adjustment.");
    error.statusCode = 400;
    throw error;
  }
  if (normalizeMembershipPlan(targetUser.plan) !== requestedPlan) {
    const error = new Error("This member does not currently have timed " + (requestedPlan === "pro" ? "Pro" : "Plus") + " access to remove.");
    error.statusCode = 409;
    throw error;
  }

  const complimentary = getStoredComplimentaryMembership(targetUser);
  const expiry = parseIsoDate(complimentary?.expiresAt || complimentary?.currentPeriodEndAt);
  const now = Date.now();
  if (!expiry || expiry.getTime() <= now) {
    const error = new Error("This member has no active timed access to remove.");
    error.statusCode = 409;
    throw error;
  }

  const safeDays = Math.max(1, Math.min(Number.parseInt(days, 10) || 0, MAX_COMPLIMENTARY_PLUS_DAYS));
  const dayMs = 24 * 60 * 60 * 1000;
  const remainingDays = Math.ceil((expiry.getTime() - now) / dayMs);
  const removedDays = Math.min(safeDays, remainingDays);
  const nextExpiryMs = expiry.getTime() - removedDays * dayMs;
  const hasStripeAccess = isPremiumStatus(targetUser.stripe_subscription_status);
  const grantEndsNow = nextExpiryMs <= now;
  const nextTotalDays = Math.max(0, (Number(complimentary?.totalDays) || remainingDays) - removedDays);

  const updatedUser = await updateAuthUserFields(targetUser.id, grantEndsNow
    ? {
        premium_active: hasStripeAccess,
        plus_active: hasStripeAccess,
        plan: hasStripeAccess ? "plus" : "free",
        membership_source: hasStripeAccess ? "stripe" : "none",
        plus_days_total: null,
        plus_expires_at: null,
        plus_current_period_start_at: null,
        plus_current_period_end_at: null,
      }
    : {
        plus_days_total: nextTotalDays,
        plus_expires_at: new Date(nextExpiryMs).toISOString(),
        plus_current_period_end_at: new Date(nextExpiryMs).toISOString(),
      });
  if (!updatedUser) {
    const error = new Error("Could not save the membership day adjustment.");
    error.statusCode = 500;
    throw error;
  }

  return {
    user: updatedUser,
    removedDays,
    remainingDays: Math.max(0, remainingDays - removedDays),
    expiresAt: grantEndsNow ? null : new Date(nextExpiryMs).toISOString(),
  };
}

function normalizeCouponCode(value) {
  return String(value || "").trim().toUpperCase();
}

async function getPromotionCodeByCode(code) {
  assertStripePortalConfigured();

  const normalizedCode = normalizeCouponCode(code);
  if (!normalizedCode) {
    const error = new Error("Coupon code is required.");
    error.statusCode = 400;
    throw error;
  }

  const promotionCodes = await stripeClient.promotionCodes.list({
    code: normalizedCode,
    active: true,
    limit: 1,
    expand: ["data.coupon"],
  });

  return Array.isArray(promotionCodes?.data) && promotionCodes.data[0]
    ? promotionCodes.data[0]
    : null;
}

function buildCouponStatusPayload(promotionCode) {
  if (!promotionCode) {
    return null;
  }

  const coupon = promotionCode.coupon || {};
  const promoMaxRedemptions = Number.isFinite(promotionCode.max_redemptions)
    ? promotionCode.max_redemptions
    : null;
  const couponMaxRedemptions = Number.isFinite(coupon.max_redemptions)
    ? coupon.max_redemptions
    : null;
  const maxRedemptions = promoMaxRedemptions ?? couponMaxRedemptions;
  const timesRedeemed = Number.isFinite(promotionCode.times_redeemed)
    ? promotionCode.times_redeemed
    : 0;
  const remainingUses = maxRedemptions === null
    ? null
    : Math.max(0, maxRedemptions - timesRedeemed);
  const expiresAtUnix = Number.isFinite(promotionCode.expires_at)
    ? promotionCode.expires_at
    : Number.isFinite(coupon.redeem_by)
      ? coupon.redeem_by
      : null;

  return {
    ok: true,
    code: promotionCode.code || null,
    active: Boolean(promotionCode.active),
    remainingUses,
    usesLeft: remainingUses,
    maxRedemptions,
    timesRedeemed,
    expiresAt: expiresAtUnix ? new Date(expiresAtUnix * 1000).toISOString() : null,
    expiresAtUnix,
    coupon: {
      id: coupon.id || null,
      name: coupon.name || null,
      percentOff: Number.isFinite(coupon.percent_off) ? coupon.percent_off : null,
      amountOff: Number.isFinite(coupon.amount_off) ? coupon.amount_off : null,
      duration: coupon.duration || null,
      remainingUses,
      maxRedemptions,
      timesRedeemed,
      redeemBy: Number.isFinite(coupon.redeem_by)
        ? new Date(coupon.redeem_by * 1000).toISOString()
        : null,
    },
  };
}

async function getUsageCounts() {
  try {
    const today = getTodayDate();
    const rows = await supabaseRequest("/rest/v1/usage_counter?id=eq.1&select=*");

    if (!rows.length) {
      return { today: 0, total: 0 };
    }

    const row = rows[0];
    const total = Number(row.total) || 0;

    if (row.updated_date !== today) {
      await supabaseRequest("/rest/v1/usage_counter?id=eq.1", {
        method: "PATCH",
        body: JSON.stringify({
          today: 0,
          updated_date: today,
        }),
      });

      return { today: 0, total };
    }

    return {
      today: Number(row.today) || 0,
      total,
    };
  } catch (error) {
    console.error("getUsageCounts failed:", error.message);
    return { today: 0, total: 0 };
  }
}

async function getDailyUsage() {
  const counts = await getUsageCounts();
  return counts.today;
}

async function incrementUsageCounts() {
  const today = getTodayDate();
  const counts = await getUsageCounts();
  const nextToday = counts.today + 1;
  const nextTotal = counts.total + 1;

  await supabaseRequest("/rest/v1/usage_counter?id=eq.1", {
    method: "PATCH",
    body: JSON.stringify({
      today: nextToday,
      total: nextTotal,
      updated_date: today,
    }),
  });

  return {
    today: nextToday,
    total: nextTotal,
  };
}

async function safeIncrementDailyUsage() {
  try {
    await incrementUsageCounts();
  } catch (error) {
    console.error("Usage counter failed:", error.message);
  }
}

/* ✅ NOTIFICATION / LOG SYSTEM */
function extractTemplateId(text) {
  const source = String(text || "");
  // Roblox serializes classic templates in several equivalent ways. Older
  // assets usually contain a www.roblox.com/asset URL, while newer ones often
  // use rbxassetid:// or a string property. Keep this scoped to the template
  // property so an unrelated asset reference cannot be mistaken for the shirt.
  const propertyPatterns = [
    /<Content\s+name=["'](?:ShirtTemplate|PantsTemplate)["'][\s\S]*?<url>([\s\S]*?)<\/url>/i,
    /<string\s+name=["'](?:ShirtTemplate|PantsTemplate)["']>([\s\S]*?)<\/string>/i,
    /["'](?:ShirtTemplate|PantsTemplate)["']\s*[:=]\s*["']([^"']+)["']/i,
  ];

  for (const pattern of propertyPatterns) {
    const match = source.match(pattern);
    const id = extractAssetIdFromUrl(match && match[1]);
    if (id) return id;
  }

  // Preserve compatibility with the legacy XML wrapper if Roblox omits the
  // property name but returns only one template-style asset URL.
  const fallback = source.match(/<url>([^<]*(?:rbxassetid:\/\/|asset\/?\?id=)[^<]*)<\/url>/i);
  const fallbackId = extractAssetIdFromUrl(fallback && fallback[1]);
  if (fallbackId) return fallbackId;

  return null;
}

function extractTextureId(text) {
  const patterns = [
    /<Content name="TextureId">[\s\S]*?<url>([\s\S]*?)<\/url>[\s\S]*?<\/Content>/i,
    /<Content name="ColorMap">[\s\S]*?<url>([\s\S]*?)<\/url>[\s\S]*?<\/Content>/i,
    /<Content name="Texture">[\s\S]*?<url>([\s\S]*?)<\/url>[\s\S]*?<\/Content>/i,
    /<string name="TextureID">([\s\S]*?)<\/string>/i,
    /<string name="TextureId">([\s\S]*?)<\/string>/i,
    /<string name="ColorMap">([\s\S]*?)<\/string>/i,
    /TextureId[\s\S]{0,500}?(?:rbxassetid:\/\/|asset\/\?id=)(\d+)/i,
    /ColorMap[\s\S]{0,500}?(?:rbxassetid:\/\/|asset\/\?id=)(\d+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;

    const id = extractAssetIdFromUrl(match[1] || match[0]);
    if (id) return id;
  }

  return null;
}

function extractReferencedAssetIds(text) {
  const ids = new Set();
  const patterns = [
    /rbxassetid:\/\/(\d+)/gi,
    /asset\/\?id=(\d+)/gi,
    /[?&]id=(\d+)/gi,
    /<url>(\d+)<\/url>/gi,
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const candidate = match[1];
      if (candidate) ids.add(candidate);
    }
  }

  const directTextureId = extractTextureId(text);
  if (directTextureId) ids.add(directTextureId);

  const directMeshId = extractMeshId(text);
  if (directMeshId) ids.add(directMeshId);

  return Array.from(ids);
}

function collectCreatorStoreDetailIds(payload) {
  const ids = new Set();
  const candidatePaths = [
    "id",
    "assetId",
    "asset.id",
    "item.id",
    "item.assetId",
    "model.id",
    "model.assetId",
    "sourceAssetId",
    "rootAssetId",
    "asset.rootAssetId",
    "asset.sourceAssetId",
    "item.rootAssetId",
    "item.sourceAssetId",
    "item.modelId",
    "asset.modelId",
    "underlyingAssetId",
    "asset.underlyingAssetId",
    "item.underlyingAssetId",
  ];

  function readPath(source, path) {
    const parts = path.split(".");
    let value = source;
    for (const part of parts) {
      if (!value || typeof value !== "object" || !(part in value)) {
        return undefined;
      }
      value = value[part];
    }
    return value;
  }

  function maybeAdd(value) {
    if (typeof value === "string" && /^[0-9]+$/.test(value)) ids.add(value);
    if (typeof value === "number" && Number.isFinite(value)) ids.add(String(value));
  }

  for (const path of candidatePaths) {
    maybeAdd(readPath(payload, path));
  }

  try {
    const serialized = JSON.stringify(payload || {});
    for (const id of extractReferencedAssetIds(serialized)) {
      ids.add(String(id));
    }
  } catch (_error) {}

  return Array.from(ids);
}

function extractMeshIds(text) {
  const ids = new Set();
  const patterns = [
    /<Content name="MeshId">[\s\S]*?<url>([\s\S]*?)<\/url>[\s\S]*?<\/Content>/gi,
    /<string name="MeshId">([\s\S]*?)<\/string>/gi,
    /MeshId[\s\S]{0,500}?(?:rbxassetid:\/\/|asset\/\?id=)(\d+)/gi,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const id = extractAssetIdFromUrl(match[1] || match[0]) || match[1];
      if (id && /^[0-9]+$/.test(String(id))) ids.add(String(id));
    }
  }
  return Array.from(ids);
}

function extractMeshId(text) {
  const contentMeshMatch = text.match(
    /<Content name="MeshId">[\s\S]*?<url>([\s\S]*?)<\/url>[\s\S]*?<\/Content>/i
  );

  if (contentMeshMatch) {
    const id = extractAssetIdFromUrl(contentMeshMatch[1]);
    if (id) return id;
  }

  const meshIdPropertyMatch = text.match(
    /<string name="MeshId">([\s\S]*?)<\/string>/i
  );

  if (meshIdPropertyMatch) {
    const id = extractAssetIdFromUrl(meshIdPropertyMatch[1]);
    if (id) return id;
  }

  const nearbyMeshMatch = text.match(
    /MeshId[\s\S]{0,500}?(?:rbxassetid:\/\/|asset\/\?id=)(\d+)/i
  );

  if (nearbyMeshMatch) return nearbyMeshMatch[1];

  return null;
}

function extractAssetIdFromUrl(value) {
  const text = String(value || "");
  const match = text.match(/(?:rbxassetid:\/\/|asset\/\?id=|[?&]id=)(\d+)/i);
  return match ? match[1] : null;
}

function extractPlayableAnimationId(text) {
  const source = String(text || "");
  const patterns = [
    /<url>(\d+)<\/url>/i,
    /rbxassetid:\/\/(\d+)/i,
    /asset\/\?id=(\d+)/i,
    /[?&]id=(\d+)/i,
  ];

  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match) return match[1];
  }

  return null;
}

function getClassicClothingType(text) {
  const source = String(text || "");
  // The property containing the texture is more reliable than the wrapper
  // class returned by Roblox's asset serializer.
  if (/<Content\s+name=["']PantsTemplate["']>/i.test(source)) return "pants";
  if (/<Content\s+name=["']ShirtTemplate["']>/i.test(source)) return "shirt";
  if (/<string\s+name=["']PantsTemplate["']>/i.test(source)) return "pants";
  if (/<string\s+name=["']ShirtTemplate["']>/i.test(source)) return "shirt";
  if (/<Item\s+class=["']Pants["']/i.test(source)) return "pants";
  if (/<Item\s+class=["']Shirt["']/i.test(source)) return "shirt";
  return "unknown";
}

function looksLikeClassicClothingAsset(text) {
  const source = String(text || "");
  return /<Item\s+class=["'](?:Shirt|Pants)["']/i.test(source)
    || /(?:ShirtTemplate|PantsTemplate)/i.test(source);
}

function isAuthRequiredResponse(text) {
  return /Authentication required to access Asset/i.test(text);
}

function detectImageMime(contentType, buffer) {
  if (contentType && contentType.startsWith("image/")) return contentType;

  if (!buffer || buffer.length < 4) return null;

  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return "image/gif";
  }

  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

function guessRobloxAssetFileExtension(contentType, buffer) {
  const normalizedType = String(contentType || "").toLowerCase();
  const textStart = buffer.subarray(0, Math.min(buffer.length, 128)).toString("utf8").trimStart();
  const asciiStart = buffer.subarray(0, Math.min(buffer.length, 32)).toString("ascii");

  if (normalizedType.includes("xml") || textStart.startsWith("<roblox")) {
    return "rbxmx";
  }

  if (normalizedType.includes("json") || textStart.startsWith("{")) {
    return "json";
  }

  if (asciiStart.startsWith("version ")) {
    return "mesh";
  }

  return "rbxm";
}

function describeAnimationAsset(buffer) {
  const textStart = buffer.subarray(0, Math.min(buffer.length, 2048)).toString("utf8");

  if (/KeyframeSequence/i.test(textStart)) {
    return "Keyframe Sequence";
  }

  if (/Animation/i.test(textStart)) {
    return "Animation Asset";
  }

  return "Animation Ready";
}

function detectAudioMime(contentType, buffer) {
  const normalizedType = String(contentType || "").toLowerCase();
  if (normalizedType.startsWith("audio/")) return normalizedType;

  if (!buffer || buffer.length < 4) return null;

  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x41 &&
    buffer[10] === 0x56 &&
    buffer[11] === 0x45
  ) {
    return "audio/wav";
  }

  if (
    buffer[0] === 0x49 &&
    buffer[1] === 0x44 &&
    buffer[2] === 0x33
  ) {
    return "audio/mpeg";
  }

  if (
    buffer[0] === 0xff &&
    (buffer[1] & 0xe0) === 0xe0
  ) {
    return "audio/mpeg";
  }

  if (
    buffer[0] === 0x4f &&
    buffer[1] === 0x67 &&
    buffer[2] === 0x67 &&
    buffer[3] === 0x53
  ) {
    return "audio/ogg";
  }

  if (
    buffer.length >= 12 &&
    buffer[4] === 0x66 &&
    buffer[5] === 0x74 &&
    buffer[6] === 0x79 &&
    buffer[7] === 0x70
  ) {
    return "audio/mp4";
  }

  return null;
}

function audioExtensionFromMime(mime) {
  const normalized = String(mime || "").toLowerCase();
  if (normalized.includes("mpeg") || normalized.includes("mp3")) return "mp3";
  if (normalized.includes("ogg")) return "ogg";
  if (normalized.includes("wav")) return "wav";
  if (normalized.includes("mp4") || normalized.includes("aac")) return "m4a";
  return "audio";
}

function extractRobloxAssetIdFromInput(value) {
  const text = String(value || "").trim();
  if (!text) return "";

  if (/^[0-9]+$/.test(text)) {
    return text;
  }

  const urlMatch = text.match(
    /(?:\/(?:library|audio|catalog|store\/asset)\/|[?&]id=|rbxassetid:\/\/)(\d+)/i
  );
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  const fallbackMatch = text.match(/(\d{4,})/);
  return fallbackMatch?.[1] || "";
}

function buildRelativeAudioRouteUrl(req, assetId, extraParams = {}) {
  const routePath = req.path === "/audio" ? "/audio" : "/api/audio";
  const params = new URLSearchParams();
  params.set("id", assetId);

  Object.entries(extraParams).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      params.set(key, String(value));
    }
  });

  return routePath + "?" + params.toString();
}

async function fetchJson(url, options = {}) {
  const headers = {
    "User-Agent": "roblox-template-api/1.0",
  };

  if (options.includeCookie && ROBLOSECURITY) {
    headers.Cookie = `.ROBLOSECURITY=${ROBLOSECURITY}`;
  }

  const response = await fetch(url, {
    redirect: "follow",
    headers,
  });

  if (!response.ok) {
    return null;
  }

  try {
    return await response.json();
  } catch (_error) {
    return null;
  }
}

function normalizeRobloxMediaKind(value) {
  const normalized = String(value || "").trim().toLowerCase();

  if (!normalized || normalized === "auto") return "";
  if (["game", "games", "place", "places", "experience", "experiences"].includes(normalized)) return "game";
  if (["badge", "badges"].includes(normalized)) return "badge";
  if (["gamepass", "game-pass", "game_pass", "pass", "gamepasses", "game-passes"].includes(normalized)) return "gamepass";
  if (["group", "groups", "community", "communities"].includes(normalized)) return "group";
  if (["asset", "assets", "catalog", "library"].includes(normalized)) return "asset";
  if (["bundle", "bundles"].includes(normalized)) return "bundle";
  if (["outfit", "outfits"].includes(normalized)) return "outfit";
  if (["user", "users", "avatar", "headshot", "profile"].includes(normalized)) return "user";
  if (["developerproduct", "developer-product", "developer_product", "product", "products"].includes(normalized)) return "developerproduct";

  return "";
}

function tryParseAbsoluteUrl(value) {
  try {
    return new URL(String(value || "").trim());
  } catch (_error) {
    return null;
  }
}

function extractRobloxMediaId(value) {
  const parsedUrl = tryParseAbsoluteUrl(value);
  const fallbackText = String(value || "").trim();
  const queryId = parsedUrl?.searchParams?.get("id");

  if (queryId && /^[0-9]+$/.test(queryId)) {
    return {
      id: queryId,
      input: fallbackText,
    };
  }

  const pathName = String(parsedUrl?.pathname || fallbackText).toLowerCase();
  const matchers = [
    /\/games\/(\d+)/i,
    /\/badges\/(\d+)/i,
    /\/developer-products\/(\d+)/i,
    /\/game-pass(?:es)?\/(\d+)/i,
    /\/(?:communities|groups)\/(\d+)/i,
    /\/(?:catalog|library|store\/asset)\/(\d+)/i,
    /\/bundles\/(\d+)/i,
    /\/outfits\/(\d+)/i,
    /\/users\/(\d+)/i,
  ];

  for (const matcher of matchers) {
    const match = pathName.match(matcher);
    if (match?.[1]) {
      return {
        id: match[1],
        input: fallbackText,
      };
    }
  }

  const firstLongId = fallbackText.match(/(\d{4,})/);
  if (firstLongId?.[1]) {
    return {
      id: firstLongId[1],
      input: fallbackText,
    };
  }

  return {
    id: "",
    input: fallbackText,
  };
}

function normalizeRobloxMediaInput(rawInput, rawKind) {
  const cleanInput = String(rawInput || "").trim();
  const explicitKind = normalizeRobloxMediaKind(rawKind);

  if (/^[0-9]+$/.test(cleanInput)) {
    return {
      id: cleanInput,
      kind: explicitKind,
      input: cleanInput,
    };
  }

  const inferred = extractRobloxMediaId(cleanInput);
  return {
    id: inferred.id,
    kind: explicitKind,
    input: cleanInput,
  };
}

function buildMediaDownloadUrl(req, queryParams = {}) {
  const params = new URLSearchParams();

  Object.entries(queryParams).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      params.set(key, String(value));
    }
  });

  params.set("download", "1");
  return "/media?" + params.toString();
}

function createMediaItem(req, baseQuery, item) {
  const mediaKey = cleanText(item.mediaKey || item.label || item.kind || "media", 120)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  return {
    kind: item.kind,
    label: item.label,
    imageUrl: item.imageUrl,
    sourceUrl: item.sourceUrl || "",
    width: item.width || null,
    height: item.height || null,
    fileName: item.fileName || "",
    mediaKey,
    downloadUrl: buildMediaDownloadUrl(req, {
      ...baseQuery,
      mediaKey,
    }),
  };
}

function flattenMediaResults(results = []) {
  return results.flatMap((result) =>
    Array.isArray(result.items)
      ? result.items.map((item) => ({
          ...item,
          resultKind: result.kind,
          resultTitle: result.title,
          resultId: result.id,
        }))
      : []
  );
}

function selectMediaItemForDownload(results, mediaKey) {
  const allItems = flattenMediaResults(results);
  if (!allItems.length) return null;

  if (!mediaKey) {
    return allItems[0];
  }

  return allItems.find((item) => item.mediaKey === mediaKey) || null;
}

function getSafeMediaFileName(value, fallback) {
  const baseName = sanitizeBaseFileName(value || fallback, fallback);
  return baseName || fallback;
}

function inferImageExtensionFromUrl(url, mime) {
  const mimeExtension = imageExtensionFromMime(mime);
  if (mimeExtension && mimeExtension !== "png") {
    return mimeExtension;
  }

  const match = String(url || "").match(/\.([a-z0-9]{3,4})(?:[?#]|$)/i);
  if (match?.[1]) {
    return match[1].toLowerCase();
  }

  return mimeExtension || "png";
}

function isAllowedRobloxMediaUrl(value) {
  const parsedUrl = tryParseAbsoluteUrl(value);
  if (!parsedUrl) return false;

  const hostname = String(parsedUrl.hostname || "").toLowerCase();
  return (
    hostname.endsWith(".roblox.com") ||
    hostname === "roblox.com" ||
    hostname.endsWith(".rbxcdn.com") ||
    hostname === "rbxcdn.com"
  );
}

async function resolvePlaceUniverseId(placeId) {
  const payload = await fetchJson(
    "https://games.roblox.com/v1/games/multiget-place-details?placeIds=" + encodeURIComponent(placeId),
    { includeCookie: true }
  );

  const details = Array.isArray(payload) ? payload[0] : Array.isArray(payload?.data) ? payload.data[0] : null;
  if (!details?.universeId) {
    return null;
  }

  return {
    universeId: String(details.universeId),
    placeId: String(details.placeId || placeId),
    name: cleanText(details.name || details.universeName || "Game", 120) || "Game",
  };
}

async function resolveGameMedia(req, placeId, options = {}) {
  const maxThumbnails = Math.max(1, Math.min(10, Number.parseInt(options.maxThumbnails || "10", 10) || 10));
  const placeDetails = await resolvePlaceUniverseId(placeId);
  if (!placeDetails) {
    return null;
  }

  const iconPayload = await fetchJson(
    "https://thumbnails.roblox.com/v1/games/icons?universeIds=" +
      encodeURIComponent(placeDetails.universeId) +
      "&returnPolicy=PlaceHolder&size=512x512&format=Png&isCircular=false"
  );
  const iconUrl = iconPayload?.data?.[0]?.imageUrl || "";

  const thumbnailPayload = await fetchJson(
    "https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=" +
      encodeURIComponent(placeDetails.universeId) +
      "&countPerUniverse=" +
      encodeURIComponent(maxThumbnails) +
      "&defaults=true&size=768x432&format=Png&isCircular=false"
  );
  const thumbnailItems = Array.isArray(thumbnailPayload?.data?.[0]?.thumbnails)
    ? thumbnailPayload.data[0].thumbnails
    : [];

  const items = [];
  const baseQuery = {
    id: placeId,
    kind: "game",
    maxThumbnails,
  };

  if (iconUrl) {
    items.push(
      createMediaItem(req, baseQuery, {
        kind: "game-icon",
        label: "Game Icon",
        imageUrl: iconUrl,
        fileName: `game-icon-${placeId}.png`,
      })
    );
  }

  thumbnailItems
    .filter((thumbnail) => thumbnail?.imageUrl)
    .forEach((thumbnail, index) => {
      items.push(
        createMediaItem(req, baseQuery, {
          kind: "game-thumbnail",
          label: `Game Thumbnail ${index + 1}`,
          imageUrl: thumbnail.imageUrl,
          fileName: `game-thumbnail-${placeId}-${index + 1}.png`,
        })
      );
    });

  if (!items.length) {
    return null;
  }

  return {
    kind: "game",
    id: placeId,
    title: placeDetails.name,
    items,
  };
}

async function resolveSimpleThumbnailResult(req, id, kind, title, endpoint, queryKey, itemLabel, filePrefix) {
  return resolveSizedThumbnailResult(
    req,
    id,
    kind,
    title,
    endpoint,
    queryKey,
    itemLabel,
    filePrefix,
    "512x512"
  );
}

async function resolveSizedThumbnailResult(
  req,
  id,
  kind,
  title,
  endpoint,
  queryKey,
  itemLabel,
  filePrefix,
  size
) {
  const payload = await fetchJson(
    endpoint +
      "?" +
      queryKey +
      "=" +
      encodeURIComponent(id) +
      "&returnPolicy=PlaceHolder&size=" +
      encodeURIComponent(size) +
      "&format=Png&isCircular=false"
  );
  const imageUrl = payload?.data?.[0]?.imageUrl || "";
  if (!imageUrl) {
    return null;
  }

  return {
    kind,
    id,
    title,
    items: [
      createMediaItem(req, { id, kind }, {
        kind,
        label: itemLabel,
        imageUrl,
        fileName: `${filePrefix}-${id}.png`,
      }),
    ],
  };
}

async function resolveBadgeMedia(req, badgeId) {
  return resolveSizedThumbnailResult(
    req,
    badgeId,
    "badge",
    "Badge",
    "https://thumbnails.roblox.com/v1/badges/icons",
    "badgeIds",
    "Badge Icon",
    "badge-icon",
    "150x150"
  );
}

async function resolveGamePassMedia(req, gamePassId) {
  return resolveSizedThumbnailResult(
    req,
    gamePassId,
    "gamepass",
    "Game Pass",
    "https://thumbnails.roblox.com/v1/game-passes",
    "gamePassIds",
    "Game Pass Icon",
    "gamepass-icon",
    "150x150"
  );
}

async function resolveGroupMedia(req, groupId) {
  return resolveSizedThumbnailResult(
    req,
    groupId,
    "group",
    "Group",
    "https://thumbnails.roblox.com/v1/groups/icons",
    "groupIds",
    "Group Icon",
    "group-icon",
    "150x150"
  );
}

async function resolveAssetMedia(req, assetId) {
  return resolveSimpleThumbnailResult(
    req,
    assetId,
    "asset",
    "Asset",
    "https://thumbnails.roblox.com/v1/assets",
    "assetIds",
    "Asset Thumbnail",
    "asset-thumbnail"
  );
}

async function resolveBundleMedia(req, bundleId) {
  return resolveSizedThumbnailResult(
    req,
    bundleId,
    "bundle",
    "Bundle",
    "https://thumbnails.roblox.com/v1/bundles/thumbnails",
    "bundleIds",
    "Bundle Thumbnail",
    "bundle-thumbnail",
    "420x420"
  );
}

async function resolveOutfitMedia(req, outfitId) {
  return resolveSizedThumbnailResult(
    req,
    outfitId,
    "outfit",
    "Outfit",
    "https://thumbnails.roblox.com/v1/users/outfits",
    "userOutfitIds",
    "Outfit Thumbnail",
    "outfit-thumbnail",
    "420x420"
  );
}

async function resolveDeveloperProductMedia(req, productId) {
  return resolveSizedThumbnailResult(
    req,
    productId,
    "developerproduct",
    "Developer Product",
    "https://thumbnails.roblox.com/v1/developer-products/icons",
    "developerProductIds",
    "Developer Product Icon",
    "developer-product-icon",
    "150x150"
  );
}

async function resolveUserMedia(req, userId) {
  const payload = await fetchJson(
    "https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=" +
      encodeURIComponent(userId) +
      "&size=720x720&format=Png&isCircular=false"
  );
  const imageUrl = payload?.data?.[0]?.imageUrl || "";
  if (!imageUrl) {
    return null;
  }

  return {
    kind: "user",
    id: userId,
    title: "User",
    items: [
      createMediaItem(req, { id: userId, kind: "user" }, {
        kind: "user",
        label: "Avatar Headshot",
        imageUrl,
        fileName: `user-headshot-${userId}.png`,
      }),
    ],
  };
}

async function resolveRobloxMedia(req, id, kind, options = {}) {
  const normalizedKind = normalizeRobloxMediaKind(kind);
  const resolvers = {
    game: () => resolveGameMedia(req, id, options),
    badge: () => resolveBadgeMedia(req, id),
    developerproduct: () => resolveDeveloperProductMedia(req, id),
    gamepass: () => resolveGamePassMedia(req, id),
    group: () => resolveGroupMedia(req, id),
    asset: () => resolveAssetMedia(req, id),
    bundle: () => resolveBundleMedia(req, id),
    outfit: () => resolveOutfitMedia(req, id),
    user: () => resolveUserMedia(req, id),
  };

  if (!normalizedKind) {
    return [];
  }

  const result = await resolvers[normalizedKind]?.();
  return result ? [result] : [];
}

async function getRobloxAssetThumbnailUrl(assetId) {
  try {
    const url =
      "https://thumbnails.roblox.com/v1/assets?assetIds=" +
      encodeURIComponent(assetId) +
      "&returnPolicy=PlaceHolder&size=420x420&format=Png&isCircular=false";

    const response = await fetch(url, {
      headers: {
        "User-Agent": "roblox-template-api/1.0",
      },
    });

    if (!response.ok) {
      return null;
    }

    const payload = await response.json();
    const imageUrl = payload?.data?.[0]?.imageUrl;
    return imageUrl || null;
  } catch (_error) {
    return null;
  }
}

async function getRobloxClassicClothingType(assetId) {
  try {
    const response = await fetch(
      `https://economy.roblox.com/v2/assets/${encodeURIComponent(String(assetId || ""))}/details`,
      { headers: { "User-Agent": "roblox-template-api/1.0", Accept: "application/json" } }
    );
    if (!response.ok) return "unknown";

    const asset = await response.json();
    if (Number(asset?.AssetTypeId) === 11) return "shirt";
    if (Number(asset?.AssetTypeId) === 12) return "pants";
  } catch (_error) {}

  return "unknown";
}

async function fetchRobloxCatalogThumbnail(assetId) {
  const imageUrl = await getRobloxAssetThumbnailUrl(assetId);
  if (!imageUrl) return null;

  try {
    const response = await fetch(imageUrl, {
      redirect: "follow",
      headers: { "User-Agent": "roblox-template-api/1.0", Accept: "image/avif,image/webp,image/png,image/*,*/*" },
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    const mime = detectImageMime(response.headers.get("content-type") || "", buffer);
    return response.ok && mime ? { buffer, mime } : null;
  } catch (_error) {
    return null;
  }
}

function buildRelativeAnimationDownloadUrl(req, assetId) {
  const routePath = req.path === "/animation" ? "/animation" : "/api/animation";
  const params = new URLSearchParams();
  params.set("id", assetId);
  params.set("download", "1");

  const requestedDisplayName = getRequestActivityHeader(req, "x-rblx-activity-displayname", 80);
  const requestedUsername = getRequestActivityHeader(req, "x-rblx-activity-username", 80);
  const requestedAvatarUrl = getRequestActivityHeader(req, "x-rblx-activity-avatarurl", 500);
  const requestedPlan = getRequestActivityHeader(req, "x-rblx-activity-plan", 20);
  const requestedUserId = getRequestActivityHeader(req, "x-rblx-activity-userid", 120);
  const requestedIsPlus = String(req?.headers?.["x-rblx-activity-isplus"] || "").trim().toLowerCase() === "true";

  if (requestedDisplayName) params.set("activityDisplayName", requestedDisplayName);
  if (requestedUsername) params.set("activityUsername", requestedUsername);
  if (requestedAvatarUrl) params.set("activityAvatarUrl", requestedAvatarUrl);
  if (requestedPlan) params.set("activityPlan", requestedPlan);
  if (requestedUserId) params.set("activityUserId", requestedUserId);
  if (requestedIsPlus) params.set("activityIsPlus", "true");

  return routePath + "?" + params.toString();
}

async function fetchBuffer(url) {
  const publicHeaders = {
    "User-Agent": "roblox-template-api/1.0",
    "Accept": "*/*",
  };
  // Most catalog assets are public. Fetch them without any server credential
  // first so an expired/invalid staff cookie can never block normal visitors.
  // Private assets get one server-side authenticated fallback below.
  const headerSets = [publicHeaders];
  if (ROBLOSECURITY) headerSets.push({ ...publicHeaders, Cookie: `.ROBLOSECURITY=${ROBLOSECURITY}` });

  // Roblox's asset delivery service can briefly return a 429/5xx response or
  // reset a connection. Every non-AI downloader goes through this helper, so
  // retry those temporary failures here instead of surfacing a vague server
  // error in each individual tool.
  let lastError = null;
  for (let headerIndex = 0; headerIndex < headerSets.length; headerIndex += 1) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(url, {
          redirect: "follow",
          headers: headerSets[headerIndex],
        });
        const buffer = Buffer.from(await response.arrayBuffer());
        const authRequired = response.status === 401 || response.status === 403 || isAuthRequiredResponse(buffer.toString("utf8"));

        if (authRequired && headerIndex < headerSets.length - 1) {
          lastError = new Error(`Roblox asset delivery requested server authentication (${response.status}).`);
          break;
        }

        if ((response.status === 429 || response.status >= 500) && attempt < 2) {
          lastError = new Error(`Roblox asset delivery temporarily returned ${response.status}.`);
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
          continue;
        }

        return { response, buffer };
      } catch (error) {
        lastError = error;
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        }
      }
    }
  }

  const failure = new Error("Roblox asset delivery is temporarily unavailable. Please try again in a moment.");
  failure.cause = lastError;
  throw failure;
}

async function resolveImageAssetFromRobloxAsset(startId, options = {}) {
  const maxDepth = Number.isFinite(options.maxDepth) ? options.maxDepth : 4;
  const visited = new Set();
  const queue = [{ id: startId, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift();

    if (!current?.id || visited.has(current.id) || current.depth > maxDepth) {
      continue;
    }

    visited.add(current.id);

    const assetFetch = await fetchBuffer(`https://assetdelivery.roblox.com/v1/asset/?id=${current.id}`);
    const assetType = assetFetch.response.headers.get("content-type") || "";
    const imageMime = detectImageMime(assetType, assetFetch.buffer);

    if (imageMime) {
      return {
        assetId: current.id,
        mime: imageMime,
        buffer: assetFetch.buffer,
        response: assetFetch.response,
      };
    }

    const assetText = assetFetch.buffer.toString("utf8");

    if (isAuthRequiredResponse(assetText)) {
      const authError = new Error("Roblox asset delivery requires server authentication.");
      authError.code = 403;
      throw authError;
    }

    const referencedIds = extractReferencedAssetIds(assetText);

    for (const nextId of referencedIds) {
      if (!visited.has(nextId)) {
        queue.push({ id: nextId, depth: current.depth + 1 });
      }
    }
  }

  return null;
}

async function resolveAllMeshAssetsFromRobloxAsset(startId, options = {}) {
  const maxDepth = Number.isFinite(options.maxDepth) ? options.maxDepth : 5;
  const visited = new Set();
  const queue = [{ id: startId, depth: 0 }];
  const meshAssets = [];
  const seenMeshIds = new Set();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current?.id || visited.has(current.id) || current.depth > maxDepth) continue;
    visited.add(current.id);

    const assetFetch = await fetchBuffer(`https://assetdelivery.roblox.com/v1/asset/?id=${current.id}`);
    const directVersion = assetFetch.buffer.subarray(0, 16).toString("ascii");
    if (directVersion.startsWith("version ")) {
      if (!seenMeshIds.has(String(current.id))) {
        meshAssets.push({ assetId: String(current.id), buffer: assetFetch.buffer, response: assetFetch.response });
        seenMeshIds.add(String(current.id));
      }
      continue;
    }

    const assetText = assetFetch.buffer.toString("utf8");
    if (isAuthRequiredResponse(assetText)) {
      const authError = new Error("Roblox asset delivery requires server authentication.");
      authError.code = 403;
      throw authError;
    }

    for (const meshId of extractMeshIds(assetText)) {
      if (!visited.has(meshId)) queue.unshift({ id: meshId, depth: current.depth + 1 });
    }

    for (const nextId of extractReferencedAssetIds(assetText)) {
      if (!visited.has(nextId)) queue.push({ id: nextId, depth: current.depth + 1 });
    }
  }

  return meshAssets;
}

async function resolveMeshAssetFromRobloxAsset(startId, options = {}) {
  const maxDepth = Number.isFinite(options.maxDepth) ? options.maxDepth : 5;
  const visited = new Set();
  const queue = [{ id: startId, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift();

    if (!current?.id || visited.has(current.id) || current.depth > maxDepth) {
      continue;
    }

    visited.add(current.id);

    const assetFetch = await fetchBuffer(`https://assetdelivery.roblox.com/v1/asset/?id=${current.id}`);
    const directVersion = assetFetch.buffer.subarray(0, 16).toString("ascii");

    if (directVersion.startsWith("version ")) {
      return {
        assetId: current.id,
        buffer: assetFetch.buffer,
        response: assetFetch.response,
      };
    }

    const assetText = assetFetch.buffer.toString("utf8");

    if (isAuthRequiredResponse(assetText)) {
      const authError = new Error("Roblox asset delivery requires server authentication.");
      authError.code = 403;
      throw authError;
    }

    const directMeshId = extractMeshId(assetText);
    if (directMeshId && !visited.has(directMeshId)) {
      queue.unshift({ id: directMeshId, depth: current.depth + 1 });
    }

    const referencedIds = extractReferencedAssetIds(assetText);

    for (const nextId of referencedIds) {
      if (!visited.has(nextId)) {
        queue.push({ id: nextId, depth: current.depth + 1 });
      }
    }
  }

  return null;
}

function imageExtensionFromMime(mime) {
  const normalized = String(mime || "").toLowerCase();
  if (normalized.includes("png")) return "png";
  if (normalized.includes("jpeg") || normalized.includes("jpg")) return "jpg";
  if (normalized.includes("webp")) return "webp";
  if (normalized.includes("gif")) return "gif";
  if (normalized.includes("bmp")) return "bmp";
  return "png";
}

function sanitizeBaseFileName(value, fallback = "baked-model") {
  const cleaned = String(value || "")
    .trim()
    .replace(/\.[^.]+$/i, "")
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);

  return cleaned || fallback;
}

function buildBakedMaterialFile(textureFileName) {
  return [
    "newmtl BakedMaterial",
    "Ka 1.000000 1.000000 1.000000",
    "Kd 1.000000 1.000000 1.000000",
    "Ks 0.000000 0.000000 0.000000",
    "d 1.0",
    "illum 2",
    "map_Kd " + textureFileName,
  ].join("\n");
}

function buildBakedObjText(objText, mtlFileName) {
  const cleaned = String(objText || "")
    .replace(/^mtllib\s+.*$/gm, "")
    .replace(/^usemtl\s+.*$/gm, "")
    .trim();

  return [
    "mtllib " + mtlFileName,
    "usemtl BakedMaterial",
    cleaned,
    "",
  ].join("\n");
}

function remapObjFaceToken(token, vertexOffset, uvOffset, normalOffset) {
  const parts = String(token || "").split("/");
  const vertexIndex = parts[0] ? String(Number(parts[0]) + vertexOffset) : "";
  const uvIndex = parts.length > 1 && parts[1] ? String(Number(parts[1]) + uvOffset) : "";
  const normalIndex = parts.length > 2 && parts[2] ? String(Number(parts[2]) + normalOffset) : "";
  if (parts.length === 1) return vertexIndex;
  if (parts.length === 2) return `${vertexIndex}/${uvIndex}`;
  return `${vertexIndex}/${uvIndex}/${normalIndex}`;
}

function mergeObjTexts(objEntries) {
  let vertexOffset = 0;
  let uvOffset = 0;
  let normalOffset = 0;
  const output = ["# Exported by RBLX Tools", "o rblxtools_multi_mesh"];

  for (let index = 0; index < objEntries.length; index += 1) {
    const entry = objEntries[index];
    const lines = String(entry?.objText || "").split(/\r?\n/);
    let entryVertices = 0;
    let entryUvs = 0;
    let entryNormals = 0;
    output.push(`g mesh_${index + 1}_${entry?.meshId || "part"}`);
    for (const rawLine of lines) {
      const line = String(rawLine || "").trim();
      if (!line || line.startsWith("#") || line.startsWith("mtllib ") || line.startsWith("usemtl ")) continue;
      if (line.startsWith("o ") || line.startsWith("g ")) continue;
      if (line.startsWith("v ")) { output.push(line); entryVertices += 1; continue; }
      if (line.startsWith("vt ")) { output.push(line); entryUvs += 1; continue; }
      if (line.startsWith("vn ")) { output.push(line); entryNormals += 1; continue; }
      if (line.startsWith("f ")) {
        const tokens = line.slice(2).trim().split(/\s+/).filter(Boolean);
        output.push("f " + tokens.map((token) => remapObjFaceToken(token, vertexOffset, uvOffset, normalOffset)).join(" "));
      }
    }
    vertexOffset += entryVertices;
    uvOffset += entryUvs;
    normalOffset += entryNormals;
  }

  output.push("");
  return output.join("\n");
}

async function parseRobloxMeshToObj(buffer, sourceId) {
  const versionEnd = buffer.indexOf(0x0a);

  if (versionEnd < 0) {
    throw new Error("Mesh version header was not found");
  }

  const version = buffer.subarray(0, versionEnd).toString("ascii").trim();

  if (version === "version 1.00" || version === "version 1.01") {
    return parseAsciiRobloxMesh(buffer, version, sourceId);
  }

  if (version === "version 2.00") {
    return parseBinaryRobloxMeshV2(buffer, version, versionEnd + 1, sourceId);
  }

  if (version === "version 3.00" || version === "version 3.01") {
    return parseBinaryRobloxMeshV3(buffer, version, versionEnd + 1, sourceId);
  }

  if (version === "version 4.00" || version === "version 4.01" || version === "version 5.00") {
    return parseBinaryRobloxMeshV4OrV5(buffer, version, versionEnd + 1, sourceId);
  }

  if (version === "version 6.00" || version === "version 7.00") {
    return parseChunkedRobloxMesh(buffer, version, versionEnd + 1, sourceId);
  }

  throw new Error(`Unsupported Roblox mesh format: ${version}`);
}

function parseAsciiRobloxMesh(buffer, version, sourceId) {
  const text = buffer.toString("utf8");
  const lines = text.split(/\r?\n/);
  const faceCount = Number.parseInt(lines[1], 10);

  if (!Number.isFinite(faceCount) || faceCount <= 0) {
    throw new Error("Invalid ASCII mesh face count");
  }

  const vectorMatches = text.matchAll(/\[([^\]]+)\]/g);
  const vectors = Array.from(vectorMatches, (match) =>
    match[1].split(",").map((value) => Number.parseFloat(value.trim()))
  );

  if (vectors.length < faceCount * 9) {
    throw new Error("ASCII mesh data is incomplete");
  }

  const vertices = [];
  const normals = [];
  const uvs = [];
  const faces = [];
  const scale = version === "version 1.00" ? 0.5 : 1;

  for (let faceIndex = 0; faceIndex < faceCount; faceIndex += 1) {
    const face = [];

    for (let corner = 0; corner < 3; corner += 1) {
      const base = faceIndex * 9 + corner * 3;
      const position = vectors[base];
      const normal = vectors[base + 1];
      const uv = vectors[base + 2];

      vertices.push([position[0] * scale, position[1] * scale, position[2] * scale]);
      normals.push([normal[0], normal[1], normal[2]]);
      uvs.push([uv[0], 1 - uv[1]]);
      face.push(vertices.length);
    }

    faces.push(face);
  }

  return buildObj({ vertices, normals, uvs, faces, sourceId });
}

function parseBinaryRobloxMeshV2(buffer, version, offset, sourceId) {
  if (offset + 12 > buffer.length) {
    throw new Error("Binary mesh header is incomplete");
  }

  const headerSize = buffer.readUInt16LE(offset);
  const vertexSize = buffer.readUInt8(offset + 2);
  const faceSize = buffer.readUInt8(offset + 3);
  const vertexCount = buffer.readUInt32LE(offset + 4);
  const faceCount = buffer.readUInt32LE(offset + 8);

  if (
    headerSize < 12 ||
    vertexSize < 32 ||
    faceSize < 6 ||
    vertexCount <= 0 ||
    faceCount <= 0 ||
    vertexCount > 1000000 ||
    faceCount > 1000000
  ) {
    throw new Error("Binary mesh header values are invalid");
  }

  return parseVertexFaceBlock({
    buffer,
    version,
    sourceId,
    vertexOffset: offset + headerSize,
    vertexSize,
    vertexCount,
    faceSize,
    faceCount,
  });
}

function parseBinaryRobloxMeshV3(buffer, version, offset, sourceId) {
  if (offset + 16 > buffer.length) {
    throw new Error("Binary mesh v3 header is incomplete");
  }

  const headerSize = buffer.readUInt16LE(offset);
  const vertexSize = buffer.readUInt8(offset + 2);
  const faceSize = buffer.readUInt8(offset + 3);
  const lodOffsetSize = buffer.readUInt16LE(offset + 4);
  const lodOffsetCount = buffer.readUInt16LE(offset + 6);
  const vertexCount = buffer.readUInt32LE(offset + 8);
  const totalFaceCount = buffer.readUInt32LE(offset + 12);

  if (
    headerSize < 16 ||
    vertexSize < 32 ||
    faceSize < 6 ||
    lodOffsetSize !== 4 ||
    vertexCount <= 0 ||
    totalFaceCount <= 0
  ) {
    throw new Error("Binary mesh v3 header values are invalid");
  }

  const vertexOffset = offset + headerSize;
  const faceOffset = vertexOffset + vertexCount * vertexSize;
  const lodOffset = faceOffset + totalFaceCount * faceSize;
  const lodOffsets = readLodOffsets(buffer, lodOffset, lodOffsetCount);
  const faceCount = getMainLodFaceCount(totalFaceCount, lodOffsets);

  return parseVertexFaceBlock({
    buffer,
    version,
    sourceId,
    vertexOffset,
    vertexSize,
    vertexCount,
    faceSize,
    faceCount,
  });
}

function parseBinaryRobloxMeshV4OrV5(buffer, version, offset, sourceId) {
  const minHeaderSize = version === "version 5.00" ? 32 : 24;

  if (offset + minHeaderSize > buffer.length) {
    throw new Error("Binary mesh v4/v5 header is incomplete");
  }

  const headerSize = buffer.readUInt16LE(offset);
  const vertexCount = buffer.readUInt32LE(offset + 4);
  const totalFaceCount = buffer.readUInt32LE(offset + 8);
  const lodOffsetCount = buffer.readUInt16LE(offset + 12);
  const boneCount = buffer.readUInt16LE(offset + 14);

  if (
    headerSize < minHeaderSize ||
    vertexCount <= 0 ||
    totalFaceCount <= 0 ||
    vertexCount > 1000000 ||
    totalFaceCount > 1000000
  ) {
    throw new Error("Binary mesh v4/v5 header values are invalid");
  }

  const vertexSize = 40;
  const faceSize = 12;
  const vertexOffset = offset + headerSize;
  const skinningSize = boneCount > 0 ? vertexCount * 8 : 0;
  const faceOffset = vertexOffset + vertexCount * vertexSize + skinningSize;
  const lodOffset = faceOffset + totalFaceCount * faceSize;
  const lodOffsets = readLodOffsets(buffer, lodOffset, lodOffsetCount);
  const faceCount = getMainLodFaceCount(totalFaceCount, lodOffsets);

  return parseVertexFaceBlock({
    buffer,
    version,
    sourceId,
    vertexOffset,
    vertexSize,
    vertexCount,
    faceSize,
    faceCount,
  });
}

async function parseChunkedRobloxMesh(buffer, version, offset, sourceId) {
  let cursor = offset;

  while (cursor + 16 <= buffer.length) {
    const chunkType = buffer.subarray(cursor, cursor + 8).toString("ascii").replace(/\0/g, "");
    const chunkVersion = buffer.readUInt32LE(cursor + 8);
    const chunkSize = buffer.readUInt32LE(cursor + 12);
    const chunkOffset = cursor + 16;
    const nextChunk = chunkOffset + chunkSize;

    if (chunkSize < 0 || nextChunk > buffer.length) {
      throw new Error("Chunked mesh data is incomplete");
    }

    if (chunkType === "COREMESH") {
      return parseCoreMeshChunk(buffer, version, chunkVersion, chunkOffset, chunkSize, sourceId);
    }

    cursor = nextChunk;
  }

  throw new Error("COREMESH chunk was not found");
}

async function parseCoreMeshChunk(buffer, version, chunkVersion, offset, chunkSize, sourceId) {
  if (chunkSize < 8) {
    throw new Error("COREMESH chunk is too small");
  }

  if (chunkVersion === 2) {
    return decodeDracoCoreMesh(buffer, version, offset, chunkSize, sourceId);
  }

  const vertexCount = buffer.readUInt32LE(offset);
  const vertexSize = 40;
  const faceSize = 12;
  const vertexOffset = offset + 4;
  const faceCountOffset = vertexOffset + vertexCount * vertexSize;

  if (faceCountOffset + 4 > offset + chunkSize) {
    throw new Error("COREMESH vertex data is incomplete");
  }

  const faceCount = buffer.readUInt32LE(faceCountOffset);

  return parseVertexFaceBlock({
    buffer,
    version: `${version} COREMESH v${chunkVersion}`,
    sourceId,
    vertexOffset,
    vertexSize,
    vertexCount,
    faceOffset: faceCountOffset + 4,
    faceSize,
    faceCount,
  });
}

async function getDracoDecoderModule() {
  if (!draco3d) {
    throw new Error("Draco decoder is not installed. Run npm install draco3d.");
  }

  if (!dracoDecoderModulePromise) {
    dracoDecoderModulePromise = draco3d.createDecoderModule({});
  }

  return dracoDecoderModulePromise;
}

async function decodeDracoCoreMesh(buffer, version, offset, chunkSize, sourceId) {
  if (chunkSize < 4) {
    throw new Error("Draco COREMESH chunk is too small");
  }

  const dracoSize = buffer.readUInt32LE(offset);
  const dracoOffset = offset + 4;

  if (dracoSize <= 0 || dracoOffset + dracoSize > offset + chunkSize) {
    throw new Error("Draco bitstream is incomplete");
  }

  const decoderModule = await getDracoDecoderModule();
  const decoder = new decoderModule.Decoder();
  const decoderBuffer = new decoderModule.DecoderBuffer();
  const dracoBytes = buffer.subarray(dracoOffset, dracoOffset + dracoSize);

  decoderBuffer.Init(new Int8Array(dracoBytes), dracoBytes.length);

  const geometryType = decoder.GetEncodedGeometryType(decoderBuffer);

  if (geometryType !== decoderModule.TRIANGULAR_MESH) {
    decoderModule.destroy(decoderBuffer);
    decoderModule.destroy(decoder);
    throw new Error("Draco stream is not a triangular mesh");
  }

  const mesh = new decoderModule.Mesh();
  const status = decoder.DecodeBufferToMesh(decoderBuffer, mesh);

  if (!status.ok() || mesh.ptr === 0) {
    const message = status.error_msg ? status.error_msg() : "Unknown Draco decode error";
    decoderModule.destroy(mesh);
    decoderModule.destroy(decoderBuffer);
    decoderModule.destroy(decoder);
    throw new Error(`Draco decode failed: ${message}`);
  }

  try {
    const vertices = readDracoFloatAttribute(decoderModule, decoder, mesh, 0, 3);
    const normals = readDracoFloatAttribute(decoderModule, decoder, mesh, 1, 3, vertices.length);
    const uvs = readDracoFloatAttribute(decoderModule, decoder, mesh, 2, 2, vertices.length, true);
    const faces = readDracoFaces(decoderModule, decoder, mesh);

    return buildObj({
      vertices,
      normals,
      uvs,
      faces,
      sourceId,
      version: `${version} Draco`,
    });
  } finally {
    decoderModule.destroy(mesh);
    decoderModule.destroy(decoderBuffer);
    decoderModule.destroy(decoder);
  }
}

function readDracoFloatAttribute(
  decoderModule,
  decoder,
  mesh,
  uniqueId,
  components,
  fallbackCount = 0,
  flipV = false
) {
  const attribute = decoder.GetAttributeByUniqueId(mesh, uniqueId);

  if (!attribute || attribute.ptr === 0) {
    return Array.from({ length: fallbackCount }, () =>
      components === 2 ? [0, 0] : [0, 0, 0]
    );
  }

  const values = new decoderModule.DracoFloat32Array();
  decoder.GetAttributeFloatForAllPoints(mesh, attribute, values);

  const output = [];
  const pointCount = mesh.num_points();

  for (let point = 0; point < pointCount; point += 1) {
    const item = [];

    for (let component = 0; component < components; component += 1) {
      let value = values.GetValue(point * components + component);
      if (flipV && component === 1) value = 1 - value;
      item.push(value);
    }

    output.push(item);
  }

  decoderModule.destroy(values);
  return output;
}

function readDracoFaces(decoderModule, decoder, mesh) {
  const faces = [];
  const face = new decoderModule.DracoInt32Array();

  for (let index = 0; index < mesh.num_faces(); index += 1) {
    decoder.GetFaceFromMesh(mesh, index, face);
    faces.push([
      face.GetValue(0) + 1,
      face.GetValue(1) + 1,
      face.GetValue(2) + 1,
    ]);
  }

  decoderModule.destroy(face);
  return faces;
}

function readLodOffsets(buffer, offset, count) {
  const offsets = [];

  for (let index = 0; index < count; index += 1) {
    const cursor = offset + index * 4;
    if (cursor + 4 > buffer.length) break;
    offsets.push(buffer.readUInt32LE(cursor));
  }

  return offsets;
}

function getMainLodFaceCount(totalFaceCount, lodOffsets) {
  if (lodOffsets.length > 1 && lodOffsets[1] > 0 && lodOffsets[1] <= totalFaceCount) {
    return lodOffsets[1];
  }

  return totalFaceCount;
}

function parseVertexFaceBlock({
  buffer,
  version,
  sourceId,
  vertexOffset,
  vertexSize,
  vertexCount,
  faceOffset,
  faceSize,
  faceCount,
}) {
  const resolvedFaceOffset = faceOffset || vertexOffset + vertexCount * vertexSize;
  const faceBytes = faceCount * faceSize;

  if (resolvedFaceOffset + faceBytes > buffer.length) {
    throw new Error("Binary mesh data is incomplete");
  }

  const vertices = [];
  const normals = [];
  const uvs = [];
  const faces = [];

  for (let index = 0; index < vertexCount; index += 1) {
    const base = vertexOffset + index * vertexSize;

    vertices.push([
      buffer.readFloatLE(base),
      buffer.readFloatLE(base + 4),
      buffer.readFloatLE(base + 8),
    ]);

    normals.push([
      buffer.readFloatLE(base + 12),
      buffer.readFloatLE(base + 16),
      buffer.readFloatLE(base + 20),
    ]);

    uvs.push([
      buffer.readFloatLE(base + 24),
      1 - buffer.readFloatLE(base + 28),
    ]);
  }

  for (let index = 0; index < faceCount; index += 1) {
    const base = resolvedFaceOffset + index * faceSize;

    if (faceSize >= 12) {
      faces.push([
        buffer.readUInt32LE(base) + 1,
        buffer.readUInt32LE(base + 4) + 1,
        buffer.readUInt32LE(base + 8) + 1,
      ]);
    } else {
      faces.push([
        buffer.readUInt16LE(base) + 1,
        buffer.readUInt16LE(base + 2) + 1,
        buffer.readUInt16LE(base + 4) + 1,
      ]);
    }
  }

  return buildObj({ vertices, normals, uvs, faces, sourceId, version });
}

function buildObj({ vertices, normals, uvs, faces, sourceId, version }) {
  const lines = [
    `# Exported by RBLX Tools`,
    `# Roblox source asset: ${sourceId}`,
  ];

  if (version) {
    lines.push(`# Roblox mesh format: ${version}`);
  }

  lines.push("o rblxtools_ugc_mesh");

  for (const vertex of vertices) {
    lines.push(`v ${formatObjNumber(vertex[0])} ${formatObjNumber(vertex[1])} ${formatObjNumber(vertex[2])}`);
  }

  for (const uv of uvs) {
    lines.push(`vt ${formatObjNumber(uv[0])} ${formatObjNumber(uv[1])}`);
  }

  for (const normal of normals) {
    lines.push(`vn ${formatObjNumber(normal[0])} ${formatObjNumber(normal[1])} ${formatObjNumber(normal[2])}`);
  }

  for (const face of faces) {
    lines.push(`f ${face.map((index) => `${index}/${index}/${index}`).join(" ")}`);
  }

  return `${lines.join("\n")}\n`;
}

function formatObjNumber(value) {
  if (!Number.isFinite(value)) return "0";
  return Number.parseFloat(value.toFixed(6)).toString();
}

function describeAssetBuffer(buffer) {
  const firstText = buffer.subarray(0, Math.min(buffer.length, 96)).toString("utf8");
  const ascii = buffer.subarray(0, Math.min(buffer.length, 32)).toString("ascii");

  return {
    bytes: buffer.length,
    asciiStart: ascii.replace(/[^\x20-\x7E]/g, "."),
    looksLikeMesh: ascii.startsWith("version "),
    looksLikeXml: firstText.trimStart().startsWith("<"),
    looksLikeJson: firstText.trimStart().startsWith("{"),
    looksLikeBinaryModel: ascii.startsWith("<roblox!") || ascii.includes("rbxm"),
  };
}

app.get("/api", async (_req, res) => {
  const counts = await getUsageCounts();

  res.json({
    status: "API Running",
    templatesGeneratedToday: counts.today,
    templatesGeneratedTotal: counts.total,
    usageEndpoint: "/usage",
    audioEndpoint: "/audio?id=ROBLOX_AUDIO_ID",
    mediaEndpoint: "/media?id=ROBLOX_ID_OR_URL",
    templateEndpoint: "/template?id=ROBLOX_ID",
    ugcObjEndpoint: "/ugc-obj?id=ROBLOX_UGC_ID",
    ugcTextureEndpoint: "/ugc-texture?id=ROBLOX_UGC_ID",
    authSignupEndpoint: "/auth/signup",
    authLoginEndpoint: "/auth/login",
    authGoogleEndpoint: "/auth/google",
    authGoogleConfigEndpoint: "/auth/google/config",
    authMeEndpoint: "/auth/me",
    authCheckoutEndpoint: "/auth/create-checkout-session",
    authPortalEndpoint: "/auth/create-portal-session",
    stripeWebhookEndpoint: "/stripe/webhook",
  });
});

app.get("/usage", async (_req, res) => {
  const counts = await getUsageCounts();
  res.json({
    today: counts.today,
    total: counts.total,
  });
});

app.get("/debug/auth-status", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    roblosecurityPresent: Boolean(ROBLOSECURITY),
    roblosecurityLength: ROBLOSECURITY ? ROBLOSECURITY.length : 0,
    allowedOriginsConfigured: allowedOrigins.length,
  });
});

app.get("/auth/google/config", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    ...buildGoogleAuthConfig(),
  });
});

function sendStripeCheckoutConfig(_req, res) {
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    publishableKey: STRIPE_PUBLISHABLE_KEY || null,
    embeddedCheckoutEnabled: Boolean(STRIPE_PUBLISHABLE_KEY && stripeClient),
  });
}

app.get("/auth/stripe/config", sendStripeCheckoutConfig);
app.get("/stripe/config", sendStripeCheckoutConfig);

// Safe deployment check for checkout support. It intentionally exposes no key material.
app.get("/auth/stripe/diagnostic", (_req, res) => {
  const keyPrefix = STRIPE_SECRET_KEY.startsWith("sk_")
    ? "sk"
    : STRIPE_SECRET_KEY.startsWith("rk_")
      ? "rk"
      : STRIPE_SECRET_KEY
        ? "invalid"
        : "missing";
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    deploymentMarker: "stripe-diagnostic-20260911",
    stripeSecretKeyFormat: keyPrefix,
    stripeClientConfigured: Boolean(stripeClient),
  });
});

function buildCheckoutSessionResponse(checkoutSession, promotion) {
  const discount = Number(checkoutSession.total_details?.amount_discount || 0);
  return {
    ok: true,
    url: checkoutSession.url,
    clientSecret: checkoutSession.client_secret || null,
    publishableKey: STRIPE_PUBLISHABLE_KEY || null,
    uiMode: checkoutSession.ui_mode || null,
    sessionId: checkoutSession.id,
    amountSubtotal: checkoutSession.amount_subtotal ?? null,
    amountTotal: checkoutSession.amount_total ?? null,
    amountDiscount: discount,
    appliedPromotion: discount > 0 ? { code: promotion?.code || "Automatic discount", affiliate: Boolean(promotion?.affiliate) } : null,
    embeddedCheckoutEnabled: Boolean(STRIPE_PUBLISHABLE_KEY && stripeClient),
  };
}

app.get("/referrals/me", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const referral = await getReferralDashboard(user.id);
    const refreshedUser = await getAuthUserById(user.id).catch(() => user);
    const rblxtoolsCashCents = Math.max(0, Number(refreshedUser?.rblxtools_cash_cents) || 0);
    return res.json({ ok: true, referral: { ...referral, rblxtoolsCashCents, totalBalanceCents: rblxtoolsCashCents } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load referral details." });
  }
});

app.get("/referrals/registration", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ ok: true, registration: getRegistrationReferral(user) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load your affiliate code." });
  }
});

app.post("/referrals/registration", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    if (!getRegistrationReferral(user).eligible) return res.status(409).json({ error: "Affiliate codes can be added once, within 30 days of signing up." });
    const details = await validateRegistrationReferral(req.body?.code, user.id);
    if (!details) return res.status(400).json({ error: "Enter an affiliate code." });
    return res.json({ ok: true, registration: saveRegistrationReferral(user, details) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save your affiliate code." });
  }
});

app.get("/referrals/lookup", async (req, res) => {
  try {
    const code = normalizeReferralCode(req.query?.code);
    if (!code) return res.json({ ok: true, valid: false });
    const state = readReferralProgram();
    const referral = findReferralByCode(state, code);
    if (!referral) return res.json({ ok: true, valid: false, code });
    const referrer = await getAuthUserById(referral.userId).catch(() => null);
    return res.json({
      ok: true,
      valid: true,
      code,
      commissionRate: REFERRAL_COMMISSION_RATE * 100,
      referrerName: referrer ? communityActorName(referrer) : "a RBLXTools creator",
      referrerUsername: referrer ? (getMemberPrivacy(referrer.id).anonymous ? "Anonymous" : cleanText(referrer.username || referrer.display_name || referrer.email?.split("@")[0] || "creator", 32).replace(/^@+/, "")) : "creator",
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load affiliate details." });
  }
});

app.post("/referrals/opt-out", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    recordReferralOptOut(user.id, req.body?.referralCode);
    return res.json({ ok: true });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not remove the affiliate referral." });
  }
});

app.post("/referrals/custom-code", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const membership = getEffectiveMembership(user);
    if (!membership?.premiumActive || !["plus", "pro"].includes(String(membership.plan || "").toLowerCase())) {
      return res.status(403).json({ error: "An active Plus or Pro subscription is required for a custom affiliate code." });
    }
    const code = String(req.body?.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) return res.status(400).json({ error: "Use 4–12 letters or numbers for your custom affiliate code." });
    const state = readReferralProgram();
    const referral = getOrCreateReferral(state, user.id);
    const owner = findReferralByCode(state, code);
    if (owner && String(owner.userId || "") !== String(user.id)) return res.status(409).json({ error: "That affiliate code is already in use." });
    referral.customCode = code;
    writeReferralProgram(state);
    return res.json({ ok: true, referral: await getReferralDashboard(user.id) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save your custom affiliate code." });
  }
});

app.get("/api/global-bounty", (_req, res) => {
  const state = ensureGlobalBounty();
  return res.json({ ok: true, ...serializeGlobalBounty(state) });
});

app.post("/admin/global-bounty", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const kind = String(req.body?.kind || "").toLowerCase();
    const amount = Number.parseInt(String(req.body?.amount || ""), 10);
    const reward = GLOBAL_BOUNTY_REWARDS.find((entry) => entry.kind === kind && entry.amount === amount);
    if (!reward) return res.status(400).json({ error: "Choose one of the allowed global bounty rewards." });
    const seconds = Math.max(5, Math.min(Number.parseInt(String(req.body?.expiresSeconds || 25), 10) || 25, 60));
    const state = ensureGlobalBounty();
    const now = Date.now();
    const bounty = { ...buildGlobalBounty(reward, now, seconds * 1000, "admin"), createdBy: { userId: String(adminUser.id), name: communityActorName(adminUser) } };
    state.adminBounties.push(bounty);
    writeGlobalBounty(state);
    await createModerationAction({ actionType: "global_bounty_started", note: `${reward.label} · ${seconds}s`, adminUserId: adminUser.id, adminEmail: adminUser.email });
    const payload = serializeGlobalBounty(state);
    io.emit("global-bounty-updated", payload);
    return res.json({ ok: true, message: `Global bounty spawned: ${reward.label}.`, bounty, ...payload });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not spawn the global bounty." }); }
});

app.post("/api/global-bounty/:bountyId/claim", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const state = ensureGlobalBounty();
    const active = [state.active, ...(state.adminBounties || [])].find((bounty) => String(bounty?.id || "") === String(req.params.bountyId));
    if (!active || String(active.id) !== String(req.params.bountyId) || Date.parse(active.expiresAt) <= Date.now()) {
      return res.status(409).json({ error: "This bounty has already expired or been claimed." });
    }
    // Reserve synchronously before awaiting the account credit. This prevents
    // two near-simultaneous clicks from both receiving the global reward.
    active.claimedAt = new Date().toISOString();
    active.claimedBy = { userId: String(user.id), name: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "A member", 80) };
    active.status = "claiming";
    if (String(state.active?.id || "") === String(active.id)) state.active = null;
    else state.adminBounties = state.adminBounties.filter((bounty) => String(bounty?.id || "") !== String(active.id));
    state.latest = { ...active };
    writeGlobalBounty(state);
    let award;
    try { award = await awardWheelPrize(user, active.reward, `global-bounty:${active.id}`); }
    catch (awardError) {
      if (active.source === "admin") state.adminBounties.push({ ...active, status: "available", claimedAt: null, claimedBy: null });
      else state.active = { ...active, status: "available", claimedAt: null, claimedBy: null };
      state.latest = null;
      writeGlobalBounty(state);
      throw awardError;
    }
    state.latest.status = "claimed";
    writeGlobalBounty(state);
    addSiteNotification({ recipientId: user.id, category: "bounty", title: `Global bounty claimed: ${active.reward.label}.`, href: "./account-overview?tab=rewards" });
    const payload = serializeGlobalBounty(state);
    io.emit("global-bounty-updated", payload);
    return res.json({ ok: true, reward: award, bounty: state.latest, ...payload });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not claim this bounty." });
  }
});

app.get("/api/wheel-of-fortune", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const state = readReferralProgram();
    const tickets = getAvailableWheelTickets(state, user.id);
    const recentSpins = (state.wheelSpins || []).filter((spin) => String(spin.userId || "") === String(user.id)).slice(-8).reverse();
    return res.json({ ok: true, tickets: tickets.length, adminUnlimitedSpins: isAdminUser(user), rarities: WHEEL_RARITIES, prizes: getPublishedWheelPrizes(), recentSpins });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load Wheel of Fortune." });
  }
});

app.post("/api/wheel-of-fortune/redeem", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const state = readReferralProgram();
    const details = await validateWheelReferralCode(state, user.id, req.body?.code);
    if (!details) return res.status(400).json({ error: "Enter a valid referral code from another creator." });
    const ticket = issueWheelReferralTicket(state, user.id, details.code, details.referral);
    if (!ticket) return res.status(409).json({ error: "This account has already received its referral spin ticket." });
    writeReferralProgram(state);
    addSiteNotification({ recipientId: user.id, category: "wheel", title: "You received a Wheel of Fortune spin ticket.", href: "./wheel-of-fortune" });
    return res.json({ ok: true, tickets: getAvailableWheelTickets(state, user.id).length, ticket });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not redeem that referral code." });
  }
});

app.post("/api/wheel-of-fortune/spin", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const state = readReferralProgram();
    const isAdmin = isAdminUser(user);
    const ticket = getAvailableWheelTickets(state, user.id)[0];
    if (!ticket && !isAdmin) return res.status(409).json({ error: "You need a spin ticket before you can spin." });
    const prize = chooseWheelPrize();
    const spin = { id: randomUUID(), userId: String(user.id), ticketId: ticket ? ticket.id : null, prizeId: prize.id, createdAt: new Date().toISOString(), status: "spinning", adminUnlimitedSpin: isAdmin };
    if (ticket) { ticket.status = "spinning"; ticket.spentAt = spin.createdAt; ticket.prizeId = prize.id; }
    state.wheelSpins.push(spin);
    writeReferralProgram(state);
    function persistSpinResult() {
      // Other signups and spins can write to the store while the award is pending.
      const latest = readReferralProgram();
      const savedSpin = latest.wheelSpins.find((entry) => entry.id === spin.id);
      if (savedSpin) Object.assign(savedSpin, spin);
      const savedTicket = ticket && latest.wheelTickets.find((entry) => entry.id === ticket.id);
      if (savedTicket) {
        Object.assign(savedTicket, ticket);
        if (!ticket.prizeId) delete savedTicket.prizeId;
      }
      writeReferralProgram(latest);
      return latest;
    }
    let updatedState;
    try {
      const award = await awardWheelPrize(user, prize, spin.id);
      if (ticket) ticket.status = "claimed";
      spin.status = "claimed";
      spin.claimedAt = new Date().toISOString();
      spin.award = award;
      updatedState = persistSpinResult();
      trackDailyQuest(user, "wheel_spin", spin.id);
      addSiteNotification({ recipientId: user.id, category: "wheel", title: `Wheel of Fortune reward unlocked: ${prize.label}.`, href: "./account-overview?tab=rewards" });
    } catch (awardError) {
      if (ticket) { ticket.status = "available"; ticket.spentAt = null; delete ticket.prizeId; }
      spin.status = "failed";
      persistSpinResult();
      throw awardError;
    }
    return res.json({ ok: true, tickets: getAvailableWheelTickets(updatedState, user.id).length, prize, spin });
  } catch (error) {
    console.error("Wheel of Fortune spin failed:", error);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not complete this spin." });
  }
});

app.post("/admin/reset-member-data", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetUser = await getAuthUserByIdentifier(req.body?.userId || req.body?.target);
    const scope = String(req.body?.scope || "").trim().toLowerCase();
    const confirmation = String(req.body?.confirmation || "").trim();
    const note = cleanText(req.body?.note, 500);
    const allowedScopes = new Set(["ai_tokens", "points", "rewards", "wheel", "complimentary_membership", "full"]);
    if (!targetUser) return res.status(404).json({ error: "No member account was found." });
    if (!allowedScopes.has(scope)) return res.status(400).json({ error: "Choose a valid reset scope." });
    if (confirmation !== String(targetUser.email || targetUser.id)) return res.status(400).json({ error: "Type the member email (or ID when no email exists) to confirm this reset." });
    if (!note) return res.status(400).json({ error: "A staff note is required for a reset." });
    if (String(targetUser.id) === String(adminUser.id)) return res.status(400).json({ error: "You cannot reset the account currently administering the site." });
    const full = scope === "full";
    const fields = {};
    if (full || scope === "ai_tokens") fields.ai_token_balance = 0;
    if (full || scope === "points") fields.reward_points = 0;
    if (full || scope === "complimentary_membership") Object.assign(fields, { plus_days_total: 0, plus_expires_at: null, plus_current_period_start_at: null, plus_current_period_end_at: null });
    let updatedUser = targetUser;
    if (Object.keys(fields).length) updatedUser = await updateAuthUserFields(targetUser.id, fields) || targetUser;
    if (full || scope === "rewards") rewardsEngine.resetMember(targetUser.id);
    if (full || scope === "wheel") { const state = readReferralProgram(); state.wheelTickets = state.wheelTickets.filter((entry) => String(entry.userId || "") !== String(targetUser.id)); state.wheelSpins = state.wheelSpins.filter((entry) => String(entry.userId || "") !== String(targetUser.id)); writeReferralProgram(state); }
    await createModerationAction({ userId: targetUser.id, userEmail: targetUser.email, actionType: "member_data_reset", reason: scope, note, adminUserId: adminUser.id, adminEmail: adminUser.email });
    return res.json({ ok: true, message: "Reset completed for " + scope.replace(/_/g, " ") + ".", member: await buildResolvedPublicUser(updatedUser) });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not reset member data." }); }
});

app.post("/referrals/request-payout", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    return res.status(410).json({ error: "Affiliate commissions are now credited directly to RBLXTools Cash after the 14-day hold. Use the RBLXTools Cash withdrawal flow instead." });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not request a payout." });
  }
});

app.post("/auth/signup", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  try {
    assertAuthStorageConfigured();

    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || "");
    const displayName = cleanText(req.body?.displayName, 80);
    if (!displayName || /^guest$/i.test(displayName)) return res.status(400).json({ error: "Enter a display name (other than Guest)." });
    if (password !== String(req.body?.confirmPassword || "")) return res.status(400).json({ error: "Passwords do not match." });

    if (!validateAuthEmail(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }

    if (!validateAuthPassword(password)) {
      return res.status(400).json({
        error: "Password must be between 8 and 72 characters.",
      });
    }

    const existingUser = await getAuthUserByEmail(email);
    if (existingUser) {
      // Lets a safe browser retry finish a signup whose first response was lost during a server restart.
      if (verifyPassword(password, existingUser.password_hash)) {
        await updateAuthUserLoginStamp(existingUser.id);
        const freshUser = (await getAuthUserById(existingUser.id)) || existingUser;
        const token = createAuthToken(freshUser);
        setAuthCookie(req, res, token);
        const ban = await websiteBanForUser(freshUser);
        if (ban) return res.status(403).json({ error: getModerationReasonText(ban), websiteBlacklisted: true, banPage: "/banned" });
        return res.json({
          ok: true,
          token,
          user: buildPublicUser(freshUser),
          recoveredSignup: true,
        });
      }
      return res.status(409).json({ error: "An account already exists for that email." });
    }

    const affiliate = await validateRegistrationReferral(req.body?.affiliateCode);
    const createdUser = await createAuthUser(email, password, displayName, affiliate);
    const token = createAuthToken(createdUser);
    setAuthCookie(req, res, token);

    return res.status(201).json({
      ok: true,
      token,
      user: buildPublicUser(createdUser),
    });
  } catch (error) {
    console.error("POST /auth/signup failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not create that account.",
    });
  }
});

app.post("/auth/login", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  try {
    assertAuthStorageConfigured();

    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || "");

    if (!validateAuthEmail(email) || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const user = await getAuthUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }

    await updateAuthUserLoginStamp(user.id);
    const freshUser = (await getAuthUserById(user.id)) || user;
    const token = createAuthToken(freshUser);
    setAuthCookie(req, res, token);
    const ban = await websiteBanForUser(freshUser);
    if (ban) return res.status(403).json({ error: getModerationReasonText(ban), websiteBlacklisted: true, banPage: "/banned" });
    trackDailyQuest(freshUser, "quest_login", "session");

    return res.json({
      ok: true,
      token,
      user: buildPublicUser(freshUser),
    });
  } catch (error) {
    console.error("POST /auth/login failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not log in.",
    });
  }
});

app.post("/auth/google", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  try {
    assertAuthStorageConfigured();

    const googleProfile = await verifyGoogleIdToken(req.body?.idToken);
    let user = await getAuthUserByEmail(googleProfile.email);

    if (!user) {
      const generatedPassword = randomBytes(24).toString("hex");
      const affiliate = await validateRegistrationReferral(req.body?.affiliateCode);
      const displayName = cleanText(req.body?.displayName, 80);
      if (/^guest$/i.test(displayName)) return res.status(400).json({ error: "Enter a display name other than Guest." });
      user = await createAuthUser(googleProfile.email, generatedPassword, displayName, affiliate);
    }

    const persistedGoogleUser = await tryPersistGoogleIdentity(user.id, googleProfile);
    if (persistedGoogleUser) {
      user = persistedGoogleUser;
    }

    await updateAuthUserLoginStamp(user.id);
    const freshUser = (await getAuthUserById(user.id)) || user;
    const token = createAuthToken(freshUser);
    setAuthCookie(req, res, token);
    const ban = await websiteBanForUser(freshUser);
    if (ban) return res.status(403).json({ error: getModerationReasonText(ban), websiteBlacklisted: true, banPage: "/banned" });

    return res.json({
      ok: true,
      token,
      user: buildPublicUser(freshUser),
      authProvider: "google",
    });
  } catch (error) {
    console.error("POST /auth/google failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not sign in with Google.",
    });
  }
});

app.post("/auth/logout", async (req, res) => {
  clearAuthCookie(req, res);
  return res.json({ ok: true });
});

app.get("/auth/me", async (req, res) => {
  // Identity, membership, and admin access are per-account state. Never let a
  // browser, proxy, or LiteSpeed cache replay a previous user's privileges.
  res.setHeader("Cache-Control", "no-store, private, max-age=0, must-revalidate");
  res.setHeader("Surrogate-Control", "no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Cookie, Authorization");
  try {
    const user = await requireAuthenticatedUser(req);
    const freshUser = await refreshStripeMembershipForUserIfNeeded(user);
    const resolvedUser = freshUser || user;
    // One idempotent event per UTC day. Refreshing the page cannot extend a
    // streak or earn additional XP.
    const membership = await resolveMembershipSnapshot(resolvedUser);
    trackDailyQuest(resolvedUser, "quest_login", "session");
    rewardsEngine.recordActivity({ userId: resolvedUser.id, sourceKey: `daily-login:${resolvedUser.id}:${getTodayDate()}`, action: "daily_login", title: "Daily activity", amount: rewardsEngine.getConfig().xp.dailyLogin, note: "Authenticated account activity", xpMultiplier: getPaidXpMultiplier(membership) });
    const deviceId = getRequestDeviceId(req);
    if (deviceId) {
      await linkDeviceToUser(resolvedUser, deviceId).catch(() => null);
    }
    const [moderation, rawBotDashboard, discordLink, publicUser] = await Promise.all([
      summarizeModerationForTarget(resolvedUser, deviceId),
      getBotDashboard(resolvedUser.id),
      getDiscordLinkByAppUserId(resolvedUser.id),
      buildResolvedPublicUser(resolvedUser),
    ]);
    const botDashboard = applyDashboardAdminAccess(rawBotDashboard, resolvedUser);
    botDashboard.discordLinked = Boolean(discordLink);
    const botInviteUrl = /^\d+$/.test(DISCORD_TOOLS_BOT_CLIENT_ID)
      ? `https://discord.com/oauth2/authorize?client_id=${DISCORD_TOOLS_BOT_CLIENT_ID}&scope=bot%20applications.commands&permissions=35856`
      : null;
    setRenewalNoticeCookie(req, res, publicUser);
    return res.json({
      ok: true,
      chatToken: createAuthToken(resolvedUser),
      user: publicUser,
      moderation,
      botDashboard,
      botInviteUrl,
    });
  } catch (error) {
    // An older guest request can finish after sign-in. Only explicit logout clears the cookie.
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not load the current user.",
    });
  }
});

app.get("/auth/ai-token-bonus", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=300");
    const user = await requireAuthenticatedUser(req);
    const membership = await resolveMembershipSnapshot(user);
    const bonus = getActiveAITokenPurchaseBonus(user.id);
    const total = Math.max(0, Number(getAITokenBalance(user)) || 0);
    // Balances were historically stored as one number. For the header we
    // allocate that live balance into understandable buckets, with expiring
    // bonus credits preserved first and the current membership allowance next.
    const planAllowance = membership?.premiumActive ? getMembershipTokenCredits(String(membership.plan || "plus").toLowerCase() === "pro" ? "pro" : "plus", "month") : 0;
    const planTokens = Math.min(Math.max(0, total - Math.max(0, Number(bonus.amount) || 0)), planAllowance);
    const topUpTokens = Math.max(0, total - Math.max(0, Number(bonus.amount) || 0) - planTokens);
    return res.json({ ok: true, bonus, breakdown: { total, planTokens, topUpTokens, bonusTokens: Math.min(total, Math.max(0, Number(bonus.amount) || 0)), plan: membership?.premiumActive ? String(membership.plan || "plus").toLowerCase() : "free" } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load token bonus details." });
  }
});

app.get("/chat/sync", (req, res) => {
  const room = cleanText(req.query?.room || defaultChatRoom, 40) || defaultChatRoom;
  const history = recentMessages.get(room) || [];
  const onlineCount = getUsers(room).length;
  return res.json({
    ok: true,
    history: projectChatHistory(history),
    onlineCount,
    serverNow: new Date().toISOString(),
  });
});

app.post("/chat/message", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const deviceId = getRequestDeviceId(req);
    const moderation = await summarizeModerationForTarget(user, deviceId);
    if (moderation.websiteBlacklisted || moderation.chatBanned || moderation.chatTimeoutUntil) {
      return res.status(403).json({ error: moderation.chatBanReason || moderation.chatTimeoutReason || moderation.websiteBlacklistReason || "Chat is unavailable for this account.", moderation });
    }

    const text = cleanText(req.body?.text, maxMessageLength);
    if (!text) return res.status(400).json({ error: "Enter a message first." });

    const room = cleanText(req.body?.room || defaultChatRoom, 40) || defaultChatRoom;
    if (text.toLowerCase() === "/clear") {
      if (!isAdminUser(user)) return res.status(403).json({ error: "Only admins can clear live chat." });
      clearRoomMessages(room);
      return res.json({ ok: true, cleared: true, history: [] });
    }
    const profile = await buildChatMemberProfile(req.body || {}, user);
    const message = createChatRoomMessage(profile, { text, replyTo: req.body?.replyTo });
    if (room === defaultChatRoom) trackDailyQuest(user, "global_chat", message.id, { plus: /\bplus\b/i.test(text) });
    pushRoomMessage(room, message);
    return res.json({ ok: true, message: projectChatHistory(recentMessages.get(room) || []).at(-1) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not send the chat message." });
  }
});

app.post("/chat/react", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const deviceId = getRequestDeviceId(req);
    const moderation = await summarizeModerationForTarget(user, deviceId);
    if (moderation.websiteBlacklisted || moderation.chatBanned || moderation.chatTimeoutUntil) {
      return res.status(403).json({ error: moderation.chatBanReason || moderation.chatTimeoutReason || moderation.websiteBlacklistReason || "Chat is unavailable for this account." });
    }

    const room = cleanText(req.body?.room || defaultChatRoom, 40) || defaultChatRoom;
    const messageId = cleanText(req.body?.messageId, 120);
    const history = recentMessages.get(room) || [];
    const message = history.find((entry) => String(entry?.id || "") === messageId);
    if (!message || message.system) return res.status(404).json({ error: "That message is no longer available." });

    const userId = String(user.id || "").trim();
    const hearts = Array.isArray(message.heartUserIds) ? message.heartUserIds.map(String) : [];
    message.heartUserIds = hearts.includes(userId) ? hearts.filter((value) => value !== userId) : hearts.concat(userId).slice(-500);
    persistRoomHistory(room);
    io.to(room).emit("chat-history", projectChatHistory(recentMessages.get(room) || []));
    return res.json({ ok: true, history: projectChatHistory(recentMessages.get(room) || []) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not update the reaction." });
  }
});

app.get("/auth/device-status", async (req, res) => {
  try {
    const deviceId = getRequestDeviceId(req);
    const moderation = await summarizeModerationForTarget(null, deviceId);
    return res.json({
      ok: true,
      deviceId: deviceId || null,
      moderation,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not load device moderation status.",
    });
  }
});

app.get("/auth/premium-status", async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private, max-age=0, must-revalidate");
  res.setHeader("Surrogate-Control", "no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  res.setHeader("Vary", "Cookie, Authorization");
  try {
    const user = await requireAuthenticatedUser(req);
    const membership = await resolveMembershipSnapshot(user);
    return res.json({
      ok: true,
      premiumActive: membership.premiumActive,
      plan: membership.plan,
      plusActive: membership.plan === "plus",
      proActive: membership.plan === "pro",
      stripeSubscriptionStatus: membership.stripeSubscriptionStatus,
      complimentaryExpiresAt: membership.complimentaryExpiresAt,
      membershipSource: membership.membershipSource,
      plusDaysTotal: membership.plusDaysTotal,
      plusDaysLeft: membership.plusDaysLeft,
      plusExpiresAt: membership.plusExpiresAt,
      currentPeriodStartAt: membership.currentPeriodStartAt,
      currentPeriodEndAt: membership.currentPeriodEndAt,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not load premium status.",
    });
  }
});

// This is intentionally separate from the cached shell snapshot. The renewal
// notice polls it so each member's expiry message reflects their current
// Stripe/complimentary membership data, not a prior page load.
app.get("/auth/renewal-notice", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store, private, max-age=0, must-revalidate");
    const user = await requireAuthenticatedUser(req);
    const refreshedUser = await refreshStripeMembershipForUserIfNeeded(user);
    const membership = await resolveMembershipSnapshot(refreshedUser || user);
    return res.json({
      ok: true,
      plan: membership.plan,
      premiumActive: Boolean(membership.premiumActive),
      plusExpiresAt: membership.plusExpiresAt || null,
      currentPeriodEndAt: membership.currentPeriodEndAt || null,
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not refresh renewal information." });
  }
});

app.post("/support/report", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const category = normalizeSupportCategory(req.body?.category);
    const reporterUserId = String(user.id);
    const reportedUserId = cleanText(req.body?.reportedUserId, 80);
    const reporterDiscordUsername = cleanText(req.body?.reporterDiscordUsername, 120);
    const reporterEmailInput = cleanText(req.body?.reporterEmail, 160);
    const details = cleanText(req.body?.details, 1800);
    const pageUrl = cleanText(req.body?.pageUrl, 300);
    const reporterDisplayName = getVerifiedMemberDisplayName(user, readCommunityProfiles()[user.id]?.displayName);

    if (!category) {
      return res.status(400).json({ error: "Choose a support report reason." });
    }
    if (!reporterUserId) {
      return res.status(400).json({ error: "Your user ID is required." });
    }
    if (String(user.id) !== reporterUserId) {
      return res.status(400).json({ error: "Use your own account user ID when sending a report." });
    }
    if (category === "user_report" && !reportedUserId) {
      return res.status(400).json({ error: "A reported user ID is required for member reports." });
    }
    if (!details) {
      return res.status(400).json({ error: "Add a short explanation before sending the report." });
    }
    if (!reporterDiscordUsername && !reporterEmailInput && !user.email) {
      return res.status(400).json({ error: "Add a Discord username or email so we can contact you back." });
    }

    const attachment = parseSupportAttachment(req.body?.attachment);
    const report = {
      category,
      categoryLabel: getSupportCategoryLabel(category),
      details,
      reporterUserId: String(user.id),
      reporterEmail: user.email || reporterEmailInput || "",
      reporterUsername: user.username || reporterDisplayName,
      reporterDiscordUsername: reporterDiscordUsername || "",
      reporterDisplayName: reporterDisplayName || user.email || "Member",
      reportedUserId: reportedUserId || "",
      pageUrl: pageUrl || "",
      submittedAt: new Date().toISOString(),
      userAgent: cleanText(req.headers["user-agent"] || "", 240),
      attachment,
    };

    const delivery = await deliverSupportReport(report);

    return res.json({
      ok: true,
      message: "Support report sent successfully.",
      destination: delivery && delivery.destination ? delivery.destination : "unknown",
    });
  } catch (error) {
    console.error("POST /support/report failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not send the support report.",
    });
  }
});

app.post("/ai/generate-clothing", async (req, res) => {
  try {
    const user = await requireAdminUser(req);
    const references = parseAIReferenceImages(
      req.body?.references,
      MAX_AI_CLOTHING_REFERENCE_IMAGES,
      "clothing-reference"
    );
    const promptPayload = {
      templateKey: req.body?.templateKey,
      garmentType: req.body?.garmentType,
      gender: req.body?.gender,
      sleeveLength: req.body?.sleeveLength,
      resolvedSleeveLength: req.body?.resolvedSleeveLength,
      pantsLength: req.body?.pantsLength,
      resolvedPantsLength: req.body?.resolvedPantsLength,
      styleDirection: req.body?.styleDirection,
      colorPalette: req.body?.colorPalette,
      audience: req.body?.audience,
      footwear: req.body?.footwear,
      userPrompt: req.body?.userPrompt,
      negativePrompt: req.body?.negativePrompt,
      styleName: req.body?.styleName,
    };

    const built = buildAIClothingPrompt(promptPayload);
    const generationPlan = buildAIClothingGenerationPlan(built);
    const preserveWhite = /\bwhite\b/i.test(`${built.userPrompt || ""} ${built.palette || ""}`);
    const timestamp = Date.now();
    const outputs = [];
    for (let index = 0; index < generationPlan.length; index += 1) {
      const variant = generationPlan[index];
      const enhancedPrompt = buildAIClothingVariantPrompt(built, variant);
      const result = await generateAIClothingImage({
        templateType: variant.templateType,
        enhancedPrompt,
        sleeveLength: built.sleeveLength,
        pantsLength: built.pantsLength,
        references,
        preserveWhite,
      });
      outputs.push({
        key: variant.key,
        label: variant.label,
        templateType: result.templateType,
        model: result.model,
        sourceGenerationSize: result.sourceGenerationSize,
        outputWidth: result.outputWidth,
        outputHeight: result.outputHeight,
        imageDataUrl: `data:${result.outputMime};base64,${result.outputBase64}`,
        downloadFileName: `rblxtools-ai-${variant.key}-${timestamp}-${index + 1}.png`,
      });
    }
    const primary = outputs[0];
    if (primary) trackDailyQuest(user, "tool_use", "ai-clothing-studio:" + primary.downloadFileName, { tool: "ai-clothing-studio" });

    return res.json({
      ok: true,
      garmentType: built.garmentType,
      sleeveLength: built.sleeveLength,
      pantsLength: built.pantsLength,
      templateType: primary ? primary.templateType : getAIBaseTemplateType(built.garmentType),
      enhancedPrompt: built.promptPreview,
      promptPreview: built.promptPreview,
      model: primary ? primary.model : AI_CLOTHING_MODEL,
      sourceGenerationSize: primary ? primary.sourceGenerationSize : AI_CLOTHING_GENERATION_SIZE,
      outputWidth: primary ? primary.outputWidth : AI_CLOTHING_OUTPUT_WIDTH,
      outputHeight: primary ? primary.outputHeight : AI_CLOTHING_OUTPUT_HEIGHT,
      imageDataUrl: primary ? primary.imageDataUrl : "",
      downloadFileName: primary ? primary.downloadFileName : `rblxtools-ai-${built.garmentType}-${timestamp}.png`,
      outputs,
    });
  } catch (error) {
    console.error("POST /ai/generate-clothing failed:", error);
    return res.status(error.statusCode || 500).json({
      error: error.message || "AI clothing generation failed.",
    });
  }
});

// Meshy proxy. Task URLs are short-lived Meshy signed URLs and the provider key
// never leaves this process.
app.post("/ai/ugc/preview", async (req, res) => {
  let user;
  let tokenCost = 0;
  let tokensDebited = false;
  try {
    user = await requireAuthenticatedUser(req);
    if (ugcSubmissionLocks.has(user.id)) return res.status(409).json({ error: "A UGC request is already being submitted. Please wait." });
    ugcSubmissionLocks.add(user.id);
    const inputMode = String(req.body?.inputMode || "text") === "image" ? "image" : "text";
    const prompt = cleanText(req.body?.prompt, 800);
    const sourceImages = inputMode === "image"
      ? [req.body?.imageDataUrl, ...(Array.isArray(req.body?.multiViewImageDataUrls) ? req.body.multiViewImageDataUrls : [])].filter(Boolean).slice(0, 4)
      : [];
    const sourceImageUrls = sourceImages.map(dataUrl => storeUGCSourceImage(dataUrl));
    const resolvedSourceImageUrls = await Promise.all(sourceImageUrls);
    const useMultiView = inputMode === "image" && Boolean(req.body?.multiView) && resolvedSourceImageUrls.length > 1;
    if (inputMode === "image" && !resolvedSourceImageUrls.length) return res.status(400).json({ error: "Add a reference image before creating an image-to-model asset." });
    if (inputMode === "text" && !prompt) return res.status(400).json({ error: "Describe the asset before creating a text-to-model asset." });
    const assetType = String(req.body?.assetType || "ugc") === "game" ? "game" : "ugc";
    const isUgcAsset = assetType === "ugc";
    const withTexture = Boolean(req.body?.withTexture);
    const membership = await resolveMembershipSnapshot(user);
    const isPro = membership?.premiumActive && String(membership?.plan || "").toLowerCase() === "pro";
    const modelType = isUgcAsset ? "smart-topology" : "standard";
    const minTriangles = isUgcAsset ? 300 : 50;
    const maxTriangles = isUgcAsset ? 4000 : 15000;
    const targetPolycount = Math.max(minTriangles, Math.min(maxTriangles, Number.parseInt(req.body?.targetPolycount, 10) || maxTriangles));
    const textureResolution = withTexture && ["4k", "8k"].includes(req.body?.textureResolution) ? req.body.textureResolution : "2k";
    const enablePbr = withTexture && Boolean(req.body?.enablePbr);
    if (textureResolution === "8k" && isUgcAsset) return res.status(400).json({ error: "8K source textures are available for Game Assets." });
    const accessError = getUGCTextureAccessError(textureResolution, membership);
    if (accessError) return res.status(403).json({ error: accessError });
    if (enablePbr && !isPro) return res.status(403).json({ error: "PBR textures require RBLXTools Pro." });
    tokenCost = getAITokenGenerationCost(getUGCGenerationTokenCost({ assetType, inputMode, withTexture, multiView: useMultiView, textureResolution }), membership);
    await ensureSufficientAITokens(user.id, tokenCost, "No AI tokens available. Add tokens before creating another UGC model.");
    const task = inputMode === "image"
      ? await requestMeshy(useMultiView ? "/v1/multi-image-to-3d" : "/v1/image-to-3d", { method: "POST", body: useMultiView
        ? { image_urls: resolvedSourceImageUrls, ai_model: "latest", should_texture: withTexture, ...(withTexture ? { texture_model: "meshy-7" } : {}), should_remesh: !isUgcAsset, target_polycount: targetPolycount, texture_resolution: textureResolution, enable_pbr: enablePbr, target_formats: ["glb"], alpha_thumbnail: true, moderation: true }
        : { image_url: resolvedSourceImageUrls[0], model_type: modelType, ai_model: isUgcAsset ? "meshy-t2" : "latest", should_texture: withTexture, ...(withTexture ? { texture_model: "meshy-7" } : {}), should_remesh: !isUgcAsset, target_polycount: targetPolycount, texture_resolution: textureResolution, enable_pbr: enablePbr, target_formats: ["glb"], alpha_thumbnail: true } })
      : await requestMeshy("/v2/text-to-3d", { method: "POST", body: { mode: "preview", prompt, model_type: modelType, ai_model: "latest", should_remesh: modelType === "standard", target_polycount: targetPolycount, target_formats: ["glb"], alpha_thumbnail: true, moderation: true } });
    const taskId = task.result || task.id;
    const taskType = useMultiView ? "multi" : inputMode;
    const aiTokens = await debitAITokens(user.id, tokenCost, { sourceType: "ai_ugc_preview", sourceId: taskId, title: "AI UGC Studio generation", note: `${assetType} ${taskType} generation` });
    tokensDebited = true;
    const fingerprint = createHash("sha256");
    if (inputMode === "text") fingerprint.update(prompt.toLowerCase());
    else for (const image of sourceImages.slice(0, useMultiView ? 4 : 1)) fingerprint.update(createHash("sha256").update(String(image)).digest());
    const generationFingerprint = fingerprint.digest("hex");
    ugcGenerationCharges.set(taskId, { userId: user.id, assetType, inputMode, taskType, prompt, generationFingerprint, targetPolycount, withTexture, enablePbr, textureResolution, tokenCost, textureTokenCost: withTexture && inputMode === "text" ? getAITokenGenerationCost(getUGCTextureTokenCost(textureResolution), membership) : 0, expiresAt: Date.now() + UGC_SOURCE_IMAGE_TTL_MS });
    if (inputMode !== "text" || !withTexture) {
      persistPendingAIUGCGeneration(user, { taskId, assetType, inputMode, taskType, prompt, generationFingerprint, targetPolycount, withTexture });
    }
    return res.json({ ok: true, taskId, taskType, assetType, targetPolycount, textureResolution, withTexture, tokenCost, aiTokens, historyLimit: getAIUGCHistoryLimit(membership), isPro });
  } catch (error) {
    if (user && tokensDebited) await restoreAITokens(user.id, tokenCost).catch(() => null);
    console.error("POST /ai/ugc/preview failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not start the UGC preview." });
  } finally {
    if (user) ugcSubmissionLocks.delete(user.id);
  }
});

// Batch Images to 3D is a convenience workflow: every source image creates an
// independent Image-to-3D task. It is deliberately separate from multi-view,
// where several images describe different angles of one single object.
app.post("/ai/ugc/batch", async (req, res) => {
  let user;
  let tokenCost = 0;
  let tokensDebited = false;
  try {
    user = await requireAuthenticatedUser(req);
    if (ugcSubmissionLocks.has(user.id)) return res.status(409).json({ error: "A UGC request is already being submitted. Please wait." });
    ugcSubmissionLocks.add(user.id);
    const imageDataUrls = Array.isArray(req.body?.imageDataUrls) ? req.body.imageDataUrls.filter(Boolean).slice(0, 10) : [];
    if (!imageDataUrls.length) return res.status(400).json({ error: "Add at least one separate reference image for the batch." });
    const resolvedSourceImageUrls = await Promise.all(imageDataUrls.map((dataUrl) => storeUGCSourceImage(dataUrl)));
    const assetType = String(req.body?.assetType || "ugc") === "game" ? "game" : "ugc";
    const isUgcAsset = assetType === "ugc";
    const withTexture = Boolean(req.body?.withTexture);
    const membership = await resolveMembershipSnapshot(user);
    const isPro = membership?.premiumActive && String(membership?.plan || "").toLowerCase() === "pro";
    const minTriangles = isUgcAsset ? 300 : 50;
    const maxTriangles = isUgcAsset ? 4000 : 15000;
    const targetPolycount = Math.max(minTriangles, Math.min(maxTriangles, Number.parseInt(req.body?.targetPolycount, 10) || maxTriangles));
    const textureResolution = withTexture && ["4k", "8k"].includes(req.body?.textureResolution) ? req.body.textureResolution : "2k";
    const enablePbr = withTexture && Boolean(req.body?.enablePbr);
    if (textureResolution === "8k" && isUgcAsset) return res.status(400).json({ error: "8K source textures are available for Game Assets." });
    const accessError = getUGCTextureAccessError(textureResolution, membership);
    if (accessError) return res.status(403).json({ error: accessError });
    if (enablePbr && !isPro) return res.status(403).json({ error: "PBR textures require RBLXTools Pro." });
    const costPerImage = getAITokenGenerationCost(getUGCGenerationTokenCost({ assetType, inputMode: "image", withTexture, textureResolution }), membership);
    await ensureSufficientAITokens(user.id, costPerImage * resolvedSourceImageUrls.length, "No AI tokens available. Add tokens before creating another UGC batch.");
    const modelType = isUgcAsset ? "smart-topology" : "standard";
    const attempts = await Promise.allSettled(resolvedSourceImageUrls.map((imageUrl) => requestMeshy("/v1/image-to-3d", {
      method: "POST",
      body: { image_url: imageUrl, model_type: modelType, ai_model: isUgcAsset ? "meshy-t2" : "latest", should_texture: withTexture, ...(withTexture ? { texture_model: "meshy-7" } : {}), should_remesh: !isUgcAsset, target_polycount: targetPolycount, texture_resolution: textureResolution, enable_pbr: enablePbr, target_formats: ["glb"], alpha_thumbnail: true },
    })));
    const acceptedTasks = attempts.flatMap((attempt, sourceIndex) => {
      if (attempt.status !== "fulfilled") return [];
      const taskId = attempt.value?.result || attempt.value?.id;
      return taskId ? [{ taskId, sourceIndex }] : [];
    });
    if (!acceptedTasks.length) throw new Error("None of the batch images could be submitted.");
    tokenCost = costPerImage * acceptedTasks.length;
    const aiTokens = await debitAITokens(user.id, tokenCost, { sourceType: "ai_ugc_batch", sourceId: acceptedTasks.map((task) => task.taskId).join(","), title: "AI UGC Studio batch generation", note: `${acceptedTasks.length} image${acceptedTasks.length === 1 ? "" : "s"}` });
    tokensDebited = true;
    const batchId = randomUUID();
    const labels = Array.isArray(req.body?.labels) ? req.body.labels : [];
    const tasks = acceptedTasks.map(({ taskId, sourceIndex }) => {
      ugcGenerationCharges.set(taskId, { userId: user.id, assetType, inputMode: "image", taskType: "image", prompt: "", targetPolycount, withTexture, enablePbr, textureResolution, tokenCost: costPerImage, textureTokenCost: 0, expiresAt: Date.now() + UGC_SOURCE_IMAGE_TTL_MS });
      persistPendingAIUGCGeneration(user, { taskId, batchId, batchIndex: sourceIndex, textureResolution, assetType, inputMode: "image", taskType: "image", prompt: cleanText(labels[sourceIndex] || "Batch asset " + (sourceIndex + 1), 90), targetPolycount, withTexture });
      return { taskId, taskType: "image", sourceIndex, batchId };
    });
    return res.json({ ok: true, tasks, assetType, targetPolycount, textureResolution, withTexture, tokenCost, aiTokens, historyLimit: getAIUGCHistoryLimit(membership), isPro });
  } catch (error) {
    if (user && tokensDebited) await restoreAITokens(user.id, tokenCost).catch(() => null);
    console.error("POST /ai/ugc/batch failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not start the image batch." });
  } finally {
    if (user) ugcSubmissionLocks.delete(user.id);
  }
});

app.post("/ai/ugc/refine", async (req, res) => {
  let user;
  let tokensDebited = false;
  let textureTokenCost = 0;
  try {
    user = await requireAuthenticatedUser(req);
    if (ugcSubmissionLocks.has(user.id)) return res.status(409).json({ error: "A UGC request is already being submitted. Please wait." });
    ugcSubmissionLocks.add(user.id);
    const previewTaskId = cleanMeshyTaskId(req.body?.previewTaskId);
    const charge = ugcGenerationCharges.get(previewTaskId);
    if (!charge || charge.userId !== user.id || !charge.withTexture || charge.inputMode !== "text") {
      return res.status(409).json({ error: "This preview is not eligible for a texture pass. Start a new textured generation." });
    }
    const textureResolution = charge.textureResolution || "2k";
    const membership = await resolveMembershipSnapshot(user);
    const isPro = membership?.premiumActive && String(membership?.plan || "").toLowerCase() === "pro";
    const enablePbr = Boolean(req.body?.enablePbr);
    const accessError = getUGCTextureAccessError(textureResolution, membership);
    if (accessError) return res.status(403).json({ error: accessError });
    if (enablePbr && !isPro) return res.status(403).json({ error: "PBR textures require RBLXTools Pro." });
    textureTokenCost = Math.max(1, Number(charge.textureTokenCost) || getAITokenGenerationCost(getUGCTextureTokenCost(textureResolution), membership));
    await ensureSufficientAITokens(user.id, textureTokenCost, "No AI tokens available. Add tokens before starting the texture pass.");
    const task = await requestMeshy("/v2/text-to-3d", {
      method: "POST",
      body: { mode: "refine", ai_model: "meshy-7", preview_task_id: previewTaskId, enable_pbr: enablePbr, texture_resolution: textureResolution, target_formats: ["glb"], alpha_thumbnail: true },
    });
    const taskId = task.result || task.id;
    const aiTokens = await debitAITokens(user.id, textureTokenCost, { sourceType: "ai_ugc_texture", sourceId: taskId, title: "AI UGC Studio texture pass", note: "Texture refinement" });
    tokensDebited = true;
    ugcGenerationCharges.set(taskId, { ...charge, isRefine: true, enablePbr, textureResolution, expiresAt: Date.now() + UGC_SOURCE_IMAGE_TTL_MS });
    persistPendingAIUGCGeneration(user, { taskId, assetType: charge.assetType, inputMode: "text", taskType: "text", prompt: charge.prompt, generationFingerprint: charge.generationFingerprint, targetPolycount: charge.targetPolycount, withTexture: true });
    return res.json({ ok: true, taskId, aiTokens, tokenCost: textureTokenCost });
  } catch (error) {
    if (user && tokensDebited) await restoreAITokens(user.id, textureTokenCost).catch(() => null);
    console.error("POST /ai/ugc/refine failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not start texture generation." });
  } finally {
    if (user) ugcSubmissionLocks.delete(user.id);
  }
});

app.get("/ai/ugc/tasks/:taskId", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const requestedType = String(req.query.type || "text");
    const taskType = ["image", "multi"].includes(requestedType) ? requestedType : "text";
    const taskPath = taskType === "multi" ? "/v1/multi-image-to-3d/" : taskType === "image" ? "/v1/image-to-3d/" : "/v2/text-to-3d/";
    const task = await requestMeshy(taskPath + encodeURIComponent(taskId));
    if (task.status === "SUCCEEDED") {
      const existing = getPersistentAIUGCHistory(user.id).find((item) => String(item.id) === taskId);
      const charge = ugcGenerationCharges.get(taskId);
      // A textured text workflow has an intermediate preview. Save only its
      // follow-up refinement, but save every completed final task server-side.
      const isTexturePreview = Boolean(charge?.withTexture && charge?.inputMode === "text" && !charge?.isRefine);
      if (!isTexturePreview && existing && (!charge || charge.userId === user.id)) {
        const membership = await resolveMembershipSnapshot(user);
        let storedGlb = Boolean(readStoredAIUGCModel(user.id, taskId));
        if (!storedGlb && task.model_urls?.glb) storedGlb = await storeAIUGCModel(user.id, taskId, task.model_urls.glb);
        if (!storedGlb) throw new Error("Could not archive the completed GLB.");
        const item = {
          ...existing,
          id: taskId,
          generationFingerprint: existing?.generationFingerprint || charge?.generationFingerprint,
          title: existing?.title || cleanText(charge?.prompt || task.prompt || (taskType === "text" ? "Untitled UGC" : "Image-to-model asset"), 90),
          assetType: existing?.assetType || charge?.assetType || (String(req.query.assetType || "") === "game" ? "game" : "ugc"),
          inputMode: existing?.inputMode || charge?.inputMode || (taskType === "text" ? "text" : "image"),
          taskType: existing?.taskType || charge?.taskType || taskType,
          targetPolycount: existing?.targetPolycount || charge?.targetPolycount || 4000,
          textured: existing?.textured ?? Boolean(charge?.withTexture),
          textureResolution: charge?.textureResolution || existing?.textureResolution || "2k",
          thumbnailUrl: String(task.alpha_thumbnail_url || task.thumbnail_url || existing?.thumbnailUrl || ""),
          storedGlb,
          feedback: String(existing?.feedback || ""),
          rating: Number(existing?.rating || 0),
          creatorName: existing?.creatorName || cleanText(user.display_name || user.username || user.email?.split("@")[0] || "RBLXTools creator", 80),
          creatorAvatarUrl: existing?.creatorAvatarUrl || getCommunityAvatarUrl(user),
          public: true,
          allowPublicDownloads: Boolean(existing?.allowPublicDownloads),
          createdAt: existing?.createdAt || new Date().toISOString(),
          status: "SUCCEEDED",
        };
        savePersistentAIUGCHistory(user.id, item);
        rewardsEngine.recordActivity({ userId: user.id, sourceKey: `ai-generation:ugc:${taskId}`, action: "ai_generation", title: "AI UGC Studio", amount: rewardsEngine.getConfig().xp.aiGeneration, note: "Completed AI UGC generation", metadata: { taskId, studio: "ugc" }, limitKey: "aiGenerationsPerDay", xpMultiplier: getPaidXpMultiplier(membership) });
        trackDailyQuest(user, "tool_use", "ugc-ai:" + taskId, { tool: "ugc-ai" });
        rewardsEngine.trackActivity({ userId: user.id, sourceKey: `ai-ugc-generation:${taskId}`, action: "ai_ugc_generation", title: "AI UGC generation", note: "Completed in AI UGC Studio", metadata: { taskId } });
      }
    }
    return res.json({ ok: true, task: { id: task.id, status: task.status, progress: Number(task.progress || 0), prompt: task.prompt || "", thumbnailUrl: task.alpha_thumbnail_url || task.thumbnail_url || "", modelUrls: task.model_urls || {}, textureUrls: Array.isArray(task.texture_urls) ? task.texture_urls : [], consumedCredits: task.consumed_credits, error: task.task_error && task.task_error.message ? task.task_error.message : "" } });
  } catch (error) {
    console.error("GET /ai/ugc/tasks failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the UGC task." });
  }
});

app.get("/ai/ugc/history", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const historyLimit = getAIUGCHistoryLimit(await resolveMembershipSnapshot(user));
    const items = req.query.savedOnly === "1"
      ? getPersistentAIUGCHistory(user.id)
      : await refreshPersistentAIUGCHistory(user.id);
    res.set("Cache-Control", "private, no-store");
    const pending = items.some((item) => !isSavedUGC(item) && Date.now() - Date.parse(item.createdAt) < 3600000);
    return res.json({ ok: true, items: visibleUGCHistory(items, historyLimit), historyLimit, pending });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load UGC history." });
  }
});

// Meshy thumbnail links are short-lived and can reject direct browser loads.
// Serve the saved-generation cover through this authenticated route instead.
app.get("/ai/ugc/history/:taskId/cover", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = getPersistentAIUGCHistory(user.id).find((entry) => String(entry.id) === taskId);
    if (!item) return res.status(404).json({ error: "This saved generation is unavailable." });
    const loadCover = async (url) => {
      if (!/^https?:\/\//i.test(String(url || ""))) return null;
      const response = await fetch(url, { headers: { Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8" } });
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      const contentType = inferAIUGCCoverMimeType(buffer, response.headers.get("content-type") || "");
      return contentType && buffer.length <= 12 * 1024 * 1024 ? { buffer, contentType } : null;
    };
    let coverResponse = readStoredAIUGCCover(user.id, taskId) || await loadCover(String(item.thumbnailUrl || "").trim());
    if (!coverResponse) {
      const taskType = item.taskType === "multi" ? "multi" : item.inputMode === "image" ? "image" : "text";
      const task = await requestMeshy(getUGCTaskPath(taskType) + encodeURIComponent(taskId));
      const refreshedUrl = String(task.alpha_thumbnail_url || task.thumbnail_url || "").trim();
      if (refreshedUrl) {
        updatePersistentAIUGCHistory(user.id, taskId, { thumbnailUrl: refreshedUrl });
        coverResponse = await loadCover(refreshedUrl);
      }
    }
    if (!coverResponse) throw new Error("The generation cover is unavailable.");
    if (!readStoredAIUGCCover(user.id, taskId)) coverResponse = storeAIUGCCover(user.id, taskId, coverResponse.buffer) || coverResponse;
    res.setHeader("Cache-Control", "private, max-age=600");
    res.type(coverResponse.contentType);
    return res.send(coverResponse.buffer);
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the generation cover." });
  }
});

app.post("/ai/ugc/history", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.body?.taskId);
    const charge = ugcGenerationCharges.get(taskId);
    if (charge && charge.userId !== user.id) return res.status(403).json({ error: "This UGC generation belongs to another account." });
    const requestedType = String(req.body?.taskType || "text");
    const taskType = charge ? (charge.taskType === "multi" ? "multi" : charge.inputMode === "image" ? "image" : "text") : (["image", "multi"].includes(requestedType) ? requestedType : "text");
    const taskPath = taskType === "multi" ? "/v1/multi-image-to-3d/" : taskType === "image" ? "/v1/image-to-3d/" : "/v2/text-to-3d/";
    const task = await requestMeshy(taskPath + encodeURIComponent(taskId));
    if (task.status !== "SUCCEEDED") return res.status(409).json({ error: "Finish the generation before saving it." });
    const storedGlb = await storeAIUGCModel(user.id, taskId, task.model_urls?.glb);
    const membership = await resolveMembershipSnapshot(user);
    const isPro = membership?.premiumActive && String(membership?.plan || "").toLowerCase() === "pro";
    const existingItem = getPersistentAIUGCHistory(user.id).find((entry) => String(entry.id) === taskId);
    const requestedPbrSettings = req.body?.pbrSettings && typeof req.body.pbrSettings === "object" ? req.body.pbrSettings : null;
    const pbrSettings = isPro && requestedPbrSettings ? {
      metalness: Math.max(0, Math.min(1, Number(requestedPbrSettings.metalness) || 0)),
      roughness: Math.max(0, Math.min(1, Number(requestedPbrSettings.roughness) || 0.58)),
      intensity: Math.max(0, Math.min(2, Number(requestedPbrSettings.intensity) || 1)),
      bloom: Boolean(requestedPbrSettings.bloom),
      bloomStrength: Math.max(0, Math.min(2, Number(requestedPbrSettings.bloomStrength) || 0)),
    } : existingItem?.pbrSettings || null;
    const forSale = Boolean(req.body?.forSale);
    const requestedSalePrice = Number(req.body?.salePrice);
    const salePriceCents = forSale ? Math.round(requestedSalePrice * 100) : 0;
    if (forSale && (!Number.isFinite(salePriceCents) || salePriceCents < 100 || salePriceCents > 1000000)) {
      return res.status(400).json({ error: "Set a marketplace price from $1.00 to $10,000.00." });
    }
    const item = {
      id: taskId,
      title: cleanText(req.body?.title || charge?.prompt || (taskType === "image" ? "Image-to-model asset" : "Untitled UGC"), 90),
      description: cleanText(req.body?.description || existingItem?.description || "", 500),
      generationFingerprint: existingItem?.generationFingerprint || charge?.generationFingerprint,
      assetType: charge?.assetType || (String(req.body?.assetType || "ugc") === "game" ? "game" : "ugc"),
      inputMode: charge?.inputMode || (taskType === "text" ? "text" : "image"),
      taskType,
      targetPolycount: charge?.targetPolycount || Number.parseInt(req.body?.targetPolycount, 10) || 4000,
      textured: charge ? charge.withTexture : Boolean(req.body?.textured),
      textureResolution: charge?.textureResolution || existingItem?.textureResolution || "2k",
      thumbnailUrl: String(task.alpha_thumbnail_url || task.thumbnail_url || ""),
      storedGlb,
      feedback: String(existingItem?.feedback || ""),
      rating: Number(existingItem?.rating || 0),
      pbrSettings,
      creatorName: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "RBLXTools creator", 80),
      // Completed generations are automatically discoverable in AI Assets.
      // Download access remains separately controlled by allowPublicDownloads.
      public: true,
      // A listing is either paid or free—never both. Paid files are guarded by
      // the purchase check on the Community download endpoint.
      allowPublicDownloads: !forSale && Boolean(req.body?.allowPublicDownloads),
      // Sales are deliberately recorded as listing data first. Money movement is
      // added only once the creator completes verified payout onboarding.
      forSale,
      salePriceCents,
      creatorSharePercent: 90,
      platformSharePercent: 10,
      status: "SUCCEEDED",
      createdAt: existingItem?.createdAt || new Date().toISOString(),
    };
    // Capture the provider's 2D thumbnail while its signed URL is fresh. This
    // gives saved-generation cards a permanent local cover instead of relying
    // on an expiring Meshy URL later.
    const cover = await fetchAIUGCCover(item.thumbnailUrl);
    if (cover) storeAIUGCCover(user.id, taskId, cover.buffer);
    savePersistentAIUGCHistory(user.id, item);
    const historyLimit = getAIUGCHistoryLimit(membership);
    return res.json({ ok: true, item, historyLimit });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save UGC history." });
  }
});

app.delete("/ai/ugc/history/:taskId", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = getPersistentAIUGCHistory(user.id).find((entry) => String(entry.id) === taskId);
    // A personal-history delete must never remove a published Community AI Asset.
    // Archive its complete record first, then remove only the owner's history entry.
    archiveAIUGCCommunityAsset(user.id, item);
    const historyLimit = getAIUGCHistoryLimit(await resolveMembershipSnapshot(user));
    deletePersistentAIUGCHistory(user.id, taskId, { keepStoredModel: true, historyLimit });
    return res.json({ ok: true, taskId });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not delete this saved generation." });
  }
});

async function getOptionalCommunityUser(req) {
  try { return await requireAuthenticatedUser(req); }
  catch (_error) { return null; }
}

async function requireCommunityAdmin(req, res, next) {
  try {
    await requireAdminUser(req);
    return next();
  } catch (error) {
    return res.status(error.statusCode === 401 ? 401 : 403).json({ error: "Community is currently limited to administrators." });
  }
}

app.get(["/community", "/community.html"], (_req, res) => {
  // The Community shell includes responsive UI; never let a stale HTML snapshot hide a new mobile layout.
  res.setHeader("Cache-Control", "no-store, private, max-age=0, must-revalidate");
  res.setHeader("Surrogate-Control", "no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  return res.sendFile(path.join(STATIC_ROOT, "community.html"));
});

app.get("/api/community-access", requireCommunityAdmin, (_req, res) => res.json({ ok: true }));

app.get("/api/community-session", async (req, res) => {
  const user = await getOptionalCommunityUser(req);
  if (!user) return res.json({ ok: true, authenticated: false, viewer: null });
  const membership = await resolveMembershipSnapshot(user);
  return res.json({
    ok: true, authenticated: true,
    viewer: {
      id: String(user.id),
      name: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80),
      avatarUrl: getCommunityAvatarUrl(user), bio: getCommunityProfileRecord(user).bio, plan: String(membership?.plan || "free").toLowerCase(),
      canManageAll: isAdminUser(user),
    },
  });
});

app.get("/api/account/privacy", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ ok: true, privacy: getMemberPrivacy(user.id) });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message }); }
});

app.post("/api/account/privacy", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const profiles = readCommunityProfiles();
    const record = profiles[String(user.id)] || {};
    for (const key of ["anonymous", "chatCosmeticsDisabled"]) {
      if (typeof req.body?.[key] === "boolean") record[key] = req.body[key];
    }
    profiles[String(user.id)] = record;
    writeCommunityProfiles(profiles);
    leaderboardCache = null;
    leaderboardCacheExpiresAt = 0;
    io.emit("public-privacy-updated");
    for (const [room, messages] of recentMessages.entries()) io.to(room).emit("chat-history", projectChatHistory(messages));
    return res.json({ ok: true, privacy: getMemberPrivacy(user.id, profiles) });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message }); }
});

app.get("/api/community-profile", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    return res.json({ ok: true, profile: { ...getCommunityProfileRecord(user), createdAt: user.created_at || null } });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not load this profile." }); }
});

app.post("/api/community-profile", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const profiles = readCommunityProfiles();
    const current = profiles[String(user.id)] && typeof profiles[String(user.id)] === "object" ? profiles[String(user.id)] : {};
    const hasAvatar = Object.prototype.hasOwnProperty.call(body, "avatarUrl");
    const avatarUrl = hasAvatar ? saveCommunityAvatar(user.id, body.avatarUrl, { clearAvatar: body.clearAvatar === true }) : cleanText(current.avatarUrl || "", 2000);
    const next = readCommunityProfiles();
    const record = next[String(user.id)] && typeof next[String(user.id)] === "object" ? next[String(user.id)] : {};
    if (body.clearProfile === true) { record.bio = ""; record.displayName = ""; }
    else {
      if (Object.prototype.hasOwnProperty.call(body, "bio") && String(body.bio || "").trim()) record.bio = cleanText(body.bio, 150);
      if (Object.prototype.hasOwnProperty.call(body, "displayName") && String(body.displayName || "").trim()) record.displayName = cleanText(body.displayName, 80);
    }
    record.updatedAt = new Date().toISOString(); next[String(user.id)] = record; writeCommunityProfiles(next);
    io.emit("public-author-updated", getMemberPrivacy(user.id).anonymous ? anonymousMemberAlias(user.id) : String(user.id));
    return res.json({ ok: true, profile: { ...getCommunityProfileRecord(user), createdAt: user.created_at || null }, avatarUrl: avatarUrl || getCommunityAvatarUrl(user) });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not save this profile picture." }); }
});

app.get("/api/community-notifications", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const userState = readCommunityNotifications().users[String(user.id)] || {};
    const items = (Array.isArray(userState.items) ? userState.items : []).slice(0, 100).map((item) => ({
      id: String(item.id || ""), category: cleanText(item.category || "community", 40), title: cleanText(item.title || "New community activity", 240),
      href: cleanText(item.href || "./community", 500), createdAt: String(item.createdAt || ""), read: Boolean(item.read),
    }));
    return res.json({ ok: true, items, unreadCount: items.filter((item) => !item.read).length });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not load notifications." }); }
});

app.post("/api/community-notifications/read", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req); const userId = String(user.id);
    const state = readCommunityNotifications(); const current = state.users[userId] && typeof state.users[userId] === "object" ? state.users[userId] : { items: [] };
    const notificationId = cleanText(req.body?.postId || "", 120); const markAll = Boolean(req.body?.all);
    if (!markAll && !notificationId) return res.status(400).json({ error: "Choose a notification." });
    current.items = (Array.isArray(current.items) ? current.items : []).map((item) => ({ ...item, read: markAll || String(item.id) === notificationId ? true : Boolean(item.read) }));
    state.users[userId] = { ...current, updatedAt: new Date().toISOString() }; writeCommunityNotifications(state);
    return res.json({ ok: true });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not mark notifications as read." }); }
});

app.get("/api/community-posts", async (req, res) => {
  const viewer = await getOptionalCommunityUser(req);
  const posts = readCommunityPosts().sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  return res.json({ ok: true, canCreateAll: Boolean(viewer && isAdminUser(viewer)), posts: await Promise.all(posts.map((post) => enrichCommunityPostIdentity(post, viewer))) });
});

app.post("/api/community-posts", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const title = cleanText(req.body?.title, 140);
    const body = cleanText(req.body?.body, 6000);
    const category = normalizeCommunityPostCategory(req.body?.category);
    if (!isAdminUser(user) && !COMMUNITY_MEMBER_POST_CATEGORIES.has(category)) return res.status(403).json({ error: "Members can post only in Bug Reports, Feedback, and Q&A." });
    if (!title || !body) return res.status(400).json({ error: "A title and post text are required." });
    if (category === "bug-report") await deliverWebsiteBugReport(req, user, { title, body });
    const rating = category === "feedback" ? Math.max(1, Math.min(5, Number(req.body?.rating || 5) || 5)) : 0;
    const post = {
      id: randomUUID(), title, body, category, status: category === "bug-report" ? "open" : "open", rating,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      authorId: String(user.id), authorName: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80),
      authorAvatarUrl: getCommunityAvatarUrl(user), pinned: false, likedBy: {}, pinnedCommentId: "", comments: [],
    };
    const posts = readCommunityPosts(); posts.push(post); writeCommunityPosts(posts);
    rewardsEngine.trackActivity({ userId: user.id, sourceKey: `community-post:${post.id}`, action: category === "feedback" ? "community_feedback" : "community_post", title: category === "feedback" ? "Community feedback" : "Community post", note: "Published in the RBLXTools community", metadata: { postId: post.id, category } });
    return res.status(201).json({ ok: true, post: await enrichCommunityPostIdentity(post, user) });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not create this post." }); }
});

app.post("/api/community-posts/bug-reports", async (req, res) => {
  try {
    const user = await getOptionalCommunityUser(req);
    const tool = cleanText(req.body?.tool || "", 80);
    const title = cleanText(req.body?.title || (tool ? `${tool} report` : "Tool report"), 140);
    const body = cleanText(req.body?.body, 6000);

    if (!title || !body) {
      return res.status(400).json({ error: "A title and report details are required." });
    }

    const attachment = parseSupportAttachment(req.body?.attachment);
    if (attachment && attachment.type === "application/octet-stream" && /\.txt$/i.test(attachment.name)) attachment.type = "text/plain";
    if (attachment && !/^(?:image\/(?:png|jpeg|gif|webp)|text\/plain)$/i.test(attachment.type)) return res.status(400).json({ error: "Choose a PNG, JPG, GIF, WEBP, or text attachment." });
    const delivery = await deliverWebsiteBugReport(req, user, { title, body, tool, attachment });
    const publicBody = [body, req.body?.reason ? "Reason: " + cleanText(req.body.reason, 100) : "", req.body?.itemUrl ? "Roblox asset: " + cleanText(req.body.itemUrl, 500) : ""].filter(Boolean).join("\n\n");
    const post = {
      id: randomUUID(),
      title,
      body: publicBody,
      category: "bug-report",
      status: "open",
      rating: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      authorId: delivery.reporterUserId,
      authorName: user ? cleanText(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80) : "Guest Reporter",
      authorAvatarUrl: user ? getCommunityAvatarUrl(user) : "",
      pinned: false,
      likedBy: {},
      pinnedCommentId: "",
      comments: [],
    };

    const posts = readCommunityPosts();
    posts.push(post);
    writeCommunityPosts(posts);

    return res.status(201).json({ ok: true, post: await enrichCommunityPostIdentity(post, user) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not submit this bug report." });
  }
});

app.post("/api/community-posts/:postId/likes", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req); const postId = String(req.params.postId || "").trim(); const posts = readCommunityPosts();
    const post = posts.find((entry) => entry.id === postId); if (!post) return res.status(404).json({ error: "That community post was not found." });
    if (post.likedBy[String(user.id)]) delete post.likedBy[String(user.id)]; else post.likedBy[String(user.id)] = new Date().toISOString(); writeCommunityPosts(posts);
    const liked = Boolean(post.likedBy[String(user.id)]);
    if (liked) addCommunityNotification({ recipientId: post.authorId, actor: user, category: "like", title: `${communityActorName(user)} liked your post.`, href: `./community#post-${encodeURIComponent(post.id)}` });
    if (liked) rewardsEngine.trackActivity({ userId: user.id, sourceKey: `community-like:${post.id}:${user.id}`, action: "community_like", title: "Community post liked", note: "Supported a community post", metadata: { postId: post.id } });
    return res.json({ ok: true, liked, likes: Object.keys(post.likedBy).length });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this like." }); }
});

app.post("/api/community-posts/:postId/manage", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req); const posts = readCommunityPosts(); const post = posts.find((entry) => entry.id === String(req.params.postId || ""));
    if (!post) return res.status(404).json({ error: "That community post was not found." });
    const isAdmin = isAdminUser(user); const isOwner = String(post.authorId || "") === String(user.id);
    if (!isOwner && !isAdmin) return res.status(403).json({ error: "Only the post owner or an administrator can manage this post." });
    const action = String(req.body?.action || "");
    if (action === "pin") { if (!isAdmin) return res.status(403).json({ error: "Only administrators can pin posts." }); post.pinned = !post.pinned; }
    else if (action === "mark-resolved" || action === "mark-known" || action === "mark-unresolved") { if (!isAdmin) return res.status(403).json({ error: "Only administrators can change a report status." }); if (post.category !== "bug-report" && post.category !== "known-issue") return res.status(400).json({ error: "Only reports can have a status." }); post.status = action === "mark-resolved" ? "resolved" : action === "mark-known" ? "known" : "open"; post.updatedAt = new Date().toISOString(); }
    else if (action === "edit") { const title = cleanText(req.body?.title, 140); const body = cleanText(req.body?.body, 6000); if (!title || !body) return res.status(400).json({ error: "A title and post text are required." }); post.title = title; post.body = body; post.updatedAt = new Date().toISOString(); }
    else if (action === "delete") { const index = posts.indexOf(post); posts.splice(index, 1); writeCommunityPosts(posts); return res.json({ ok: true, deleted: true }); }
    else return res.status(400).json({ error: "Unknown post action." });
    writeCommunityPosts(posts); return res.json({ ok: true, post: await enrichCommunityPostIdentity(post, user) });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not manage this post." }); }
});

app.post("/api/community-posts/:postId/comments", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req); const postId = String(req.params.postId || "").trim(); const body = cleanText(req.body?.body, 600);
    if (!body) return res.status(400).json({ error: "Write a comment before posting." });
    const posts = readCommunityPosts(); const post = posts.find((entry) => entry.id === postId); if (!post) return res.status(404).json({ error: "That community post was not found." });
    const membership = await resolveMembershipSnapshot(user);
    const comment = {
      id: randomUUID(), userId: user.id,
      authorName: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80),
      plan: String(membership?.plan || "free").toLowerCase(), avatarUrl: getCommunityAvatarUrl(user),
      parentId: cleanText(req.body?.parentId || "", 120), body, createdAt: new Date().toISOString(), reactions: {}, hearted: false,
    };
    const parentComment = comment.parentId ? post.comments.find((entry) => entry.id === comment.parentId) : null;
    if (comment.parentId && !parentComment) return res.status(400).json({ error: "That parent comment was not found." });
    post.comments.push(comment); post.comments = post.comments.slice(-100); writeCommunityPosts(posts);
    const href = `./community#post-${encodeURIComponent(post.id)}`;
    addCommunityNotification({ recipientId: post.authorId, actor: user, category: "comment", title: `${communityActorName(user)} commented on your post.`, href });
    if (parentComment) addCommunityNotification({ recipientId: parentComment.userId, actor: user, category: "reply", title: `${communityActorName(user)} replied to your comment.`, href });
    trackDailyQuest(user, "creation_feedback", "post:" + post.id);
    rewardsEngine.trackActivity({ userId: user.id, sourceKey: `community-comment:${comment.id}`, action: "community_comment", title: "Community comment", note: "Joined a community conversation", metadata: { postId: post.id, commentId: comment.id } });
    return res.json({ ok: true, comment, commentCount: post.comments.length });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not post this comment." }); }
});

app.post("/api/community-posts/:postId/comments/:commentId", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req); const posts = readCommunityPosts(); const post = posts.find((entry) => entry.id === String(req.params.postId || ""));
    if (!post) return res.status(404).json({ error: "That community post was not found." });
    const comment = post.comments.find((entry) => entry.id === String(req.params.commentId || "")); if (!comment) return res.status(404).json({ error: "That comment was not found." });
    const action = String(req.body?.action || ""); const isPostOwner = String(post.authorId || "") === String(user.id) || isAdminUser(user); const isCommentOwner = String(comment.userId) === String(user.id);
    if (action === "react") { const vote = ["like", "dislike"].includes(String(req.body?.vote || "")) ? String(req.body.vote) : ""; if (!vote) return res.status(400).json({ error: "Choose a reaction." }); if (comment.reactions[user.id] === vote) delete comment.reactions[user.id]; else comment.reactions[user.id] = vote; if (comment.reactions[user.id] === "like") addCommunityNotification({ recipientId: comment.userId, actor: user, category: "like", title: `${communityActorName(user)} liked your comment.`, href: `./community#post-${encodeURIComponent(post.id)}` }); }
    else if (action === "edit") { if (!isCommentOwner) return res.status(403).json({ error: "Only the comment author can edit it." }); const body = cleanText(req.body?.body, 600); if (!body) return res.status(400).json({ error: "Write a comment before saving." }); comment.body = body; comment.editedAt = new Date().toISOString(); }
    else if (action === "delete") { if (!isCommentOwner && !isPostOwner) return res.status(403).json({ error: "Only the comment author or post owner can delete it." }); post.comments = post.comments.filter((entry) => entry.id !== comment.id && entry.parentId !== comment.id); if (post.pinnedCommentId === comment.id) post.pinnedCommentId = ""; }
    else if (action === "pin") { if (!isPostOwner) return res.status(403).json({ error: "Only the post owner can do that." }); post.pinnedCommentId = post.pinnedCommentId === comment.id ? "" : comment.id; }
    else return res.status(400).json({ error: "Unknown comment action." });
    writeCommunityPosts(posts); return res.json({ ok: true, post: await enrichCommunityPostIdentity(post, user) });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this comment." }); }
});

app.get("/api/community-members/:userId", async (req, res) => {
  try {
    const user = await getAuthUserById(String(req.params.userId || ""));
    const profileViewer = await getOptionalCommunityUser(req);
    if (user && getMemberPrivacy(user.id).anonymous && String(profileViewer?.id || "") !== String(user.id) && !isAdminUser(profileViewer)) return res.status(404).json({ error: "This member profile is private." }); if (!user) return res.status(404).json({ error: "This member is unavailable." });
    const membership = getEffectiveMembership(user);
    return res.json({ ok: true, member: { id: user.id, name: getActionTargetLabel(user), username: cleanText(user.username || user.displayName || user.display_name || user.email?.split("@")[0] || "member", 80).replace(/^@+/, ""), avatarUrl: getCommunityAvatarUrl(user), bio: getCommunityProfileRecord(user).bio, plan: String(membership?.plan || "free").toLowerCase(), joinedAt: user.created_at || null } });
  } catch (error) { return res.status(500).json({ error: error.message || "Could not load this member." }); }
});

let leaderboardCache = null;
let leaderboardCacheExpiresAt = 0;
let leaderboardRefresh = null;
let stripeSpendRefresh = null;
let stripeSpendCache = null;
let stripeSpendCacheExpiresAt = 0;

async function getHistoricalStripeSpend() {
  if (stripeSpendCache && Date.now() < stripeSpendCacheExpiresAt) return stripeSpendCache;
  const byUserId = {};
  const invoiceRows = [];
  const sessionRows = [];
  if (!stripeClient) return { byUserId, invoiceRows, sessionRows };
  const fetchPages = async (method, params) => {
    const rows = []; let startingAfter = "";
    // A bounded page scan covers the historical store without making a public
    // leaderboard request unbounded on a large Stripe account.
    for (let pageNumber = 0; pageNumber < 25; pageNumber += 1) {
      const page = await method({ ...params, limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) });
      const data = Array.isArray(page?.data) ? page.data : [];
      rows.push(...data);
      if (!page?.has_more || !data.length) break;
      startingAfter = String(data[data.length - 1]?.id || "");
      if (!startingAfter) break;
    }
    return rows;
  };
  try {
    const sessions = await fetchPages((params) => stripeClient.checkout.sessions.list(params), {});
    sessions.forEach((session) => {
      if (String(session?.payment_status || "").toLowerCase() !== "paid") return;
      const userId = String(session?.metadata?.appUserId || session?.client_reference_id || "").trim();
      const amount = Math.max(0, Number(session.amount_total || 0));
      if (userId) byUserId[userId] = (byUserId[userId] || 0) + amount;
      sessionRows.push({ userId, customerId: String(session?.customer || ""), customerEmail: String(session?.customer_details?.email || session?.customer_email || "").trim().toLowerCase(), amount });
    });
    const invoices = await fetchPages((params) => stripeClient.invoices.list(params), { status: "paid" });
    invoices.forEach((invoice) => {
      // A subscription's first invoice is already represented by its paid
      // Checkout Session. Recurring paid invoices are additional spending.
      if (String(invoice?.billing_reason || "") === "subscription_create") return;
      invoiceRows.push({ customerId: String(invoice?.customer || ""), amount: Math.max(0, Number(invoice?.amount_paid || 0)) });
    });
  } catch (error) {
    console.warn("Could not refresh historical Stripe spending for leaderboards:", error.message);
  }
  stripeSpendCache = { byUserId, invoiceRows, sessionRows };
  stripeSpendCacheExpiresAt = Date.now() + 10 * 60 * 1000;
  return stripeSpendCache;
}

async function buildLeaderboards() {
  // Stripe history can span many pages. Refresh it independently so a cold
  // cache cannot hold up every leaderboard while the proxy waits for a reply.
  if (stripeClient && !stripeSpendRefresh && Date.now() >= stripeSpendCacheExpiresAt) {
    stripeSpendRefresh = getHistoricalStripeSpend().catch(error => {
      console.warn("Leaderboard Stripe refresh failed:", error.message);
      stripeSpendCacheExpiresAt = Date.now() + 60 * 1000;
    }).finally(() => { stripeSpendRefresh = null; });
  }
  const stripeSpend = stripeSpendCache;
  const getAccounts = query => supabaseRequest(buildAuthTablePath(query), { timeoutMs: 5000 }).catch(error => {
    console.warn("Leaderboard account query failed:", error.message);
    return null;
  });
  const [tokenRows, pointRows, accountRows, transactionRows, toolTransactionRows, thumbnailHistoryRows] = await Promise.all([
    getAccounts("?select=*&order=ai_token_balance.desc&limit=50"),
    getAccounts("?select=*&order=reward_points.desc&limit=50"),
    getAccounts("?select=*&limit=1000"),
    supabaseRequest(buildTablePath(ACCOUNT_TRANSACTIONS_TABLE, "?category=eq.purchases&unit=eq.usd_cents&status=eq.confirmed&select=user_id,amount_delta&limit=10000"), { timeoutMs: 5000 }).catch(() => []),
    // Historical AI actions predate the rewards ledger on some deployments.
    // Their token debit is a durable, member-owned record and makes those
    // real uses visible on the new leaderboard.
    supabaseRequest(buildTablePath(ACCOUNT_TRANSACTIONS_TABLE, "?category=eq.ai_tokens&unit=eq.tokens&amount_delta=lt.0&status=eq.accepted&select=user_id,source_id&limit=10000"), { timeoutMs: 5000 }).catch(() => []),
    supabaseRequest(buildTablePath(AI_THUMBNAIL_HISTORY_TABLE, "?select=user_id,id&limit=10000"), { timeoutMs: 5000 }).catch(() => []),
  ]);
  if (![tokenRows, pointRows, accountRows].some(Array.isArray)) throw new Error("Leaderboard account data is unavailable.");
  let users = Array.from(new Map([...(Array.isArray(tokenRows) ? tokenRows : []), ...(Array.isArray(pointRows) ? pointRows : []), ...(Array.isArray(accountRows) ? accountRows : [])].map((user) => [String(user.id || ""), user])).values()).filter((user) => user && user.id);
  const xpSummaries = new Map(rewardsEngine.getTopMemberSummaries(500).map((summary) => [summary.userId, summary]));
  const existingIds = new Set(users.map((user) => String(user.id)));
  const missingXpIds = Array.from(xpSummaries.keys()).filter((userId) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId) && !existingIds.has(userId));
  const xpBatches = [];
  for (let offset = 0; offset < missingXpIds.length; offset += 50) {
    xpBatches.push(getAccounts("?id=in.(" + missingXpIds.slice(offset, offset + 50).join(",") + ")&select=*"));
  }
  if (xpBatches.length) users = users.concat((await Promise.all(xpBatches)).flatMap(rows => rows || []));
  const profileNames = readCommunityProfiles();
  const communityState = readAIUGCCommunityState();
  const creatorNames = {};
  getPublicAIUGCItems().forEach((item) => {
    const id = String(item?.creatorId || "");
    const name = cleanText(item?.creatorName || "", 80);
    if (id && name && !creatorNames[id]) creatorNames[id] = name;
  });
  readCommunityPosts().forEach((post) => {
    const id = String(post?.authorId || "");
    const name = cleanText(post?.authorName || "", 80);
    if (id && name && !creatorNames[id]) creatorNames[id] = name;
  });
  const publicMember = (user) => {
    const profile = profileNames[String(user.id)] || {};
    const metadata = user?.user_metadata || user?.raw_user_meta_data || user?.metadata || {};
    const identityName = cleanText(user?.display_name || user?.displayName || user?.username || user?.name || user?.full_name || user?.fullName || metadata?.display_name || metadata?.displayName || metadata?.username || metadata?.full_name || metadata?.fullName || metadata?.name || profile?.displayName || creatorNames[String(user.id)] || String(user?.email || "").split("@")[0] || "Member", 80) || "Member";
    const overview = xpSummaries.get(String(user.id)) || null;
    return {
      id: String(user.id),
      name: identityName,
      avatarUrl: getCommunityAvatarUrl(user, profileNames),
      aiTokens: getAITokenBalance(user),
      points: Math.max(0, Number(user.reward_points) || 0),
      xp: Math.max(0, Number(overview?.lifetimeXp) || 0),
      level: Math.max(1, Number(overview?.rank?.level) || 1),
      streak: Math.max(0, Number(overview?.longestStreak) || 0),
      toolsUsed: Math.max(0, Number(overview?.toolUses) || 0),
      moneySpentCents: Math.max(0, Number(overview?.moneySpentCents) || 0),
    };
  };
  const stripeSpendByUserId = { ...(stripeSpend?.byUserId || {}) };
  const customerToUserId = new Map(users.map((user) => [String(user?.stripe_customer_id || "").trim(), String(user?.id || "")]).filter(([customerId, userId]) => customerId && userId));
  const emailToUserId = new Map(users.map((user) => [String(user?.email || "").trim().toLowerCase(), String(user?.id || "")]).filter(([email, userId]) => email && userId));
  (stripeSpend?.sessionRows || []).forEach((session) => {
    if (session.userId) return;
    const userId = customerToUserId.get(session.customerId) || emailToUserId.get(session.customerEmail);
    if (userId) stripeSpendByUserId[userId] = (stripeSpendByUserId[userId] || 0) + Math.max(0, Number(session.amount || 0));
  });
  (stripeSpend?.invoiceRows || []).forEach((invoice) => {
    const userId = customerToUserId.get(String(invoice.customerId || ""));
    if (userId) stripeSpendByUserId[userId] = (stripeSpendByUserId[userId] || 0) + Math.max(0, Number(invoice.amount || 0));
  });
  const accountTransactionSpend = {};
  (Array.isArray(transactionRows) ? transactionRows : []).forEach((transaction) => {
    const userId = String(transaction?.user_id || "");
    if (userId) accountTransactionSpend[userId] = (accountTransactionSpend[userId] || 0) + Math.abs(Number(transaction?.amount_delta || 0));
  });
  Object.entries(accountTransactionSpend).forEach(([userId, amount]) => { stripeSpendByUserId[userId] = Math.max(Number(stripeSpendByUserId[userId] || 0), amount); });
  const toolUsesFromTokenDebits = {};
  (Array.isArray(toolTransactionRows) ? toolTransactionRows : []).forEach((transaction) => {
    const userId = String(transaction?.user_id || "");
    if (userId) toolUsesFromTokenDebits[userId] = (toolUsesFromTokenDebits[userId] || 0) + 1;
  });
  const toolUsesFromHistory = {};
  (Array.isArray(thumbnailHistoryRows) ? thumbnailHistoryRows : []).forEach((entry) => {
    const userId = String(entry?.user_id || "");
    if (userId) toolUsesFromHistory[userId] = (toolUsesFromHistory[userId] || 0) + 1;
  });
  // AI UGC history is persisted locally on the VPS for completed Meshy jobs.
  // It covers older generations that may not have a Supabase ledger row.
  Object.entries(readPersistentAIUGCHistory({ archive: false }).users || {}).forEach(([userId, entries]) => {
    toolUsesFromHistory[String(userId)] = (toolUsesFromHistory[String(userId)] || 0) + (Array.isArray(entries) ? entries.length : 0);
  });
  const members = users.map((user) => {
    const member = publicMember(user);
    member.moneySpentCents = Math.max(member.moneySpentCents, Number(stripeSpendByUserId[member.id] || 0));
    member.toolsUsed = Math.max(member.toolsUsed, Number(toolUsesFromTokenDebits[member.id] || 0), Number(toolUsesFromHistory[member.id] || 0));
    return member;
  });
  const tipTotals = {};
  Object.values(communityState.posts || {}).forEach((post) => (post?.tips || []).forEach((tip) => {
    const userId = String(tip?.userId || "");
    if (userId) tipTotals[userId] = (tipTotals[userId] || 0) + Math.max(0, Number(tip.amount) || 0);
  }));
  const withdrawals = {};
  readReferralProgram().payoutRequests.forEach((request) => {
    if (!/paid|completed|confirmed/i.test(String(request?.status || ""))) return;
    const userId = String(request?.userId || "");
    if (userId) withdrawals[userId] = (withdrawals[userId] || 0) + Math.max(0, Number(request.amountCents || request.requestedCents || request.amount || 0));
  });
  const top = (items, key, extra = () => ({})) => items.map((member) => ({ ...member, value: Number(key(member)) || 0, ...extra(member) })).filter((member) => member.value > 0).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)).slice(0, 50);
  const payload = { ok: true, leaderboards: {
    aiTokens: top(members, (member) => member.aiTokens),
    points: top(members, (member) => member.points),
    withdrawals: top(members, (member) => withdrawals[member.id] || 0),
    xp: top(members, (member) => member.xp, (member) => ({ level: member.level })),
    tokensTipped: top(members, (member) => tipTotals[member.id] || 0),
    streaks: top(members, (member) => member.streak),
    toolsUsed: top(members, (member) => member.toolsUsed),
    moneySpent: top(members, (member) => member.moneySpentCents),
  } };
  return payload;
}

function refreshLeaderboards() {
  if (!leaderboardRefresh) {
    leaderboardRefresh = buildLeaderboards().then(payload => {
      leaderboardCache = payload;
      leaderboardCacheExpiresAt = Date.now() + 2 * 60 * 1000;
      return payload;
    }).finally(() => { leaderboardRefresh = null; });
  }
  return leaderboardRefresh;
}

app.get("/api/leaderboards", async (_req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  if (leaderboardCache) {
    if (Date.now() >= leaderboardCacheExpiresAt) refreshLeaderboards().catch(error => {
      console.warn("Leaderboard refresh failed:", error.message);
      if (leaderboardCache) leaderboardCacheExpiresAt = Date.now() + 30 * 1000;
    });
    return res.json(leaderboardCache);
  }
  try {
    return res.json(await refreshLeaderboards());
  } catch (error) {
    console.warn("Leaderboard unavailable:", error.message);
    return res.status(503).json({ error: "Leaderboards are temporarily unavailable. Retrying shortly." });
  }
});

app.get("/api/members/:userId", async (req, res) => {
  try {
    const memberId = String(req.params.userId || "").trim();
    const viewer = await getOptionalCommunityUser(req);
    const user = await getAuthUserById(memberId);
    if (!user || (getMemberPrivacy(user.id).anonymous && String(viewer?.id || "") !== String(user.id) && !isAdminUser(viewer))) return res.status(404).json({ error: "This member profile is private." });
    const membership = getEffectiveMembership(user);
    if (String(viewer?.id || "") === memberId) trackDailyQuest(user, "profile_view", "self");
    else if (viewer && req.query.profileView === "1") trackDailyQuest(viewer, "member_profile_view", memberId);
    // A profile must stay public even if the rewards store is momentarily
    // unavailable during a restart; level display can safely fall back.
    let rewards = null;
    try { rewards = rewardsEngine.getMemberSummary(user.id); }
    catch (error) { console.warn("Could not load member rewards for profile:", error.message); }
    const member = {
      id: user.id,
      name: getVerifiedMemberDisplayName(user, readCommunityProfiles()[user.id]?.displayName),
      username: cleanText(user.username || user.display_name || "member", 80).replace(/^@+/, ""),
      avatarUrl: getCommunityAvatarUrl(user),
      bio: getCommunityProfileRecord(user).bio,
      plan: String(membership?.plan || "free").toLowerCase(),
      level: Number(rewards?.rank?.level || 1),
      levelTitle: cleanText(rewards?.rank?.name || "Builder", 40),
      streak: Math.max(0, Number(rewards?.currentStreak) || 0),
      joinedAt: user.created_at || null,
    };
    const communityState = readAIUGCCommunityState();
    const followerIds = Object.keys(communityState.follows?.[memberId] || {});
    const followingIds = Object.keys(communityState.follows || {}).filter((creatorId) => Boolean(communityState.follows?.[creatorId]?.[memberId]));
    const listedCodes = await codesPlatform.list({ limit: 50, page: 1 }).catch(() => ({ games: [] }));
    const codePosts = (listedCodes.games || []).filter((game) => String(game.authorUserId || "") === memberId).map((game) => ({
      slug: game.slug, name: game.name, icon: game.icon || "", workingCodeCount: Number(game.workingCodeCount || 0), viewCount: Number(game.viewCount || 0), lastUpdated: game.lastUpdated || null,
    }));
    const aiAssets = getPublicAIUGCItems().filter((item) => String(item.creatorId || "") === memberId).map((item) => {
      const publicItem = buildAIUGCCommunityItem(item, getAIUGCCommunityPost(communityState, String(item.id)), null);
      // Use the exact cover endpoint used by Community cards. It proxies and stores
      // Meshy's signed thumbnail, so public-profile cards receive the real UGC image.
      return { id: publicItem.id, title: publicItem.title, thumbnailUrl: publicItem.thumbnailUrl, createdAt: publicItem.createdAt, rating: publicItem.rating, views: publicItem.views };
    });
    const aiTokensTipped = getPublicAIUGCItems().filter((item) => String(item.creatorId || "") === memberId).reduce((total, item) => total + getAIUGCCommunityPost(communityState, String(item.id)).tips.reduce((sum, tip) => sum + Math.max(0, Number(tip?.amount) || 0), 0), 0);
    let codeVotes = 0, codeReports = 0;
    if (SUPABASE_URL && SUPABASE_KEY) {
      const [votes, reports] = await Promise.all([
        supabaseRequest(`/rest/v1/game_code_votes?voter_user_id=eq.${encodeURIComponent(memberId)}&select=id&limit=100`, { timeoutMs: 2500 }).catch(() => []),
        supabaseRequest(`/rest/v1/game_code_expiry_reports?reporter_user_id=eq.${encodeURIComponent(memberId)}&select=id&limit=100`, { timeoutMs: 2500 }).catch(() => []),
      ]);
      codeVotes = Array.isArray(votes) ? votes.length : 0;
      codeReports = Array.isArray(reports) ? reports.length : 0;
    }
    const profileComments = (readMemberProfileComments()[memberId] || []).slice(-100).map((comment) => ({ id: String(comment.id || ""), userId: String(comment.userId || ""), authorName: cleanText(comment.authorName || "Member", 80), plan: String(comment.plan || "free").toLowerCase(), avatarUrl: cleanText(comment.avatarUrl || "", 2000), body: cleanText(comment.body || "", 600), createdAt: comment.createdAt || null })).filter((comment) => comment.id && comment.body);
    const viewerMembership = viewer ? getEffectiveMembership(viewer) : null;
    const viewerId = String(viewer?.id || "");
    const profileReactions = readMemberProfileReactions()[memberId] || {};
    const reactionValues = Object.values(profileReactions);
    const profileLikes = reactionValues.filter((value) => value === "like").length;
    const profileDislikes = reactionValues.filter((value) => value === "dislike").length;
    const viewerFollowing = Boolean(viewerId && communityState.follows?.[memberId]?.[viewerId]);
    const hideAds = Boolean(viewerMembership?.premiumActive) && String(viewerMembership?.plan || "").toLowerCase() === "pro";
    return res.json({ ok: true, member, followerCount: followerIds.length, followingCount: followingIds.length, canFollow: Boolean(viewerId && viewerId !== memberId), viewerFollowing, canReact: Boolean(viewerId && viewerId !== memberId), viewerProfileReaction: viewerId ? String(profileReactions[viewerId] || "") : "", profileLikes, profileDislikes, canViewMemberId: Boolean(viewer && isAdminUser(viewer)), hideAds, aiAssets, codePosts, comments: applyPublicCommentProfiles(profileComments, await loadPublicAuthorProfiles(profileComments.map((comment) => comment.userId)).catch(() => ({}))), stats: { aiTokensTipped, codeVotes, codeReports } });
  } catch (error) { return res.status(500).json({ error: error.message || "Could not load this member profile." }); }
});

app.post("/api/members/:userId/reaction", async (req, res) => {
  try {
    const memberId = String(req.params.userId || "").trim();
    const user = await requireAuthenticatedUser(req);
    if (!await getAuthUserById(memberId) || (getMemberPrivacy(memberId).anonymous && !isAdminUser(user))) return res.status(404).json({ error: "This member profile is private." });
    if (String(user.id) === memberId) return res.status(400).json({ error: "You cannot react to your own profile." });
    const reaction = String(req.body?.reaction || "").toLowerCase();
    if (!["like", "dislike"].includes(reaction)) return res.status(400).json({ error: "Choose a profile reaction." });
    const reactions = readMemberProfileReactions();
    const profileReactions = reactions[memberId] && typeof reactions[memberId] === "object" ? reactions[memberId] : {};
    if (profileReactions[user.id] === reaction) delete profileReactions[user.id];
    else profileReactions[user.id] = reaction;
    reactions[memberId] = profileReactions;
    writeMemberProfileReactions(reactions);
    const values = Object.values(profileReactions);
    if (profileReactions[user.id] === "like") addCommunityNotification({ recipientId: memberId, actor: user, category: "like", title: `${communityActorName(user)} liked your profile.`, href: `./members/${encodeURIComponent(memberId)}` });
    return res.json({ ok: true, reaction: String(profileReactions[user.id] || ""), likes: values.filter((value) => value === "like").length, dislikes: values.filter((value) => value === "dislike").length });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this profile reaction." }); }
});

app.post("/api/members/:userId/comments", async (req, res) => {
  try {
    const memberId = String(req.params.userId || "").trim();
    const profileOwner = await getAuthUserById(memberId);
    const user = await requireAuthenticatedUser(req);
    if (!profileOwner || (getMemberPrivacy(memberId).anonymous && String(user.id) !== memberId && !isAdminUser(user))) return res.status(404).json({ error: "This member profile is private." });
    const body = cleanText(req.body?.body || "", 600);
    if (!body) return res.status(400).json({ error: "Write a comment before posting." });
    const comments = readMemberProfileComments();
    const membership = await resolveMembershipSnapshot(user);
    const entry = { id: randomUUID(), userId: String(user.id), authorName: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80), plan: String(membership?.plan || "free").toLowerCase(), avatarUrl: getCommunityAvatarUrl(user), body, createdAt: new Date().toISOString() };
    comments[memberId] = [...(Array.isArray(comments[memberId]) ? comments[memberId] : []), entry].slice(-100);
    writeMemberProfileComments(comments);
    return res.status(201).json({ ok: true, comment: entry });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not post this profile comment." }); }
});

function buildAIUGCCommunityItem(item, post, viewer, profiles = readCommunityProfiles()) {
  const ratings = Object.values(post.ratings).map(Number).filter((value) => value >= 1 && value <= 5);
  const votes = Object.values(post.votes);
  const tips = post.tips.reduce((total, tip) => total + Math.max(0, Number(tip?.amount) || 0), 0);
  const viewerId = String(viewer?.id || "");
  const sharedAvatarUrl = profiles[String(item.creatorId || "")]?.avatarUrl;
  return {
    ...(item.batchId ? { batchId: item.batchId, batchIndex: item.batchIndex } : {}),
    id: item.id, title: item.title, thumbnailUrl: `/api/ugc/community/${encodeURIComponent(item.id)}/cover`, assetType: item.assetType, textured: item.textured,
    creatorId: item.creatorId, creatorName: item.creatorName || "RBLXTools creator", creatorAvatarUrl: cleanText(sharedAvatarUrl || item.creatorAvatarUrl || "", 2000), createdAt: item.createdAt,
    allowDownloads: Boolean(item.allowPublicDownloads) && !Boolean(item.forSale),
    forSale: Boolean(item.forSale), salePriceCents: Math.max(0, Number(item.salePriceCents) || 0),
    creatorSharePercent: 90, platformSharePercent: 10,
    rating: ratings.length ? Math.round((ratings.reduce((sum, value) => sum + value, 0) / ratings.length) * 10) / 10 : 0,
    ratingCount: ratings.length, likes: votes.filter((vote) => vote === "like").length, dislikes: votes.filter((vote) => vote === "dislike").length,
    views: Object.keys(post.views).length, commentCount: post.comments.length, tipTotal: tips, tipCount: post.tips.length,
    viewerVote: viewerId ? String(post.votes[viewerId] || "") : "", viewerRating: viewerId ? Number(post.ratings[viewerId] || 0) : 0,
    viewerCanManage: Boolean(viewer && isAdminUser(viewer)),
  };
}

function findPublicAIUGCItem(taskId) {
  return getPublicAssetIndex().byId.get(String(taskId));
}

app.get("/api/ugc/community", async (req, res) => {
  const viewer = await getOptionalCommunityUser(req);
  const state = readAIUGCCommunityState();
  const profiles = readCommunityProfiles();
  const index = getPublicAssetIndex(state);
  const items = index.items.map((item) => ({
    ...buildAIUGCCommunityItem(item, getAIUGCCommunityPost(state, String(item.id)), viewer, profiles),
    versionGroup: index.versions.get(String(item.id)),
  }));
  const canManageAll = Boolean(viewer && isAdminUser(viewer));
  res.set("Cache-Control", "private, no-store");
  return res.json({ ok: true, items, viewerId: viewer?.id || null, canManageAll,
    viewer: viewer ? {
      id: String(viewer.id), name: cleanText(viewer.display_name || viewer.username || viewer.email?.split("@")[0] || "Member", 80),
      avatarUrl: getCommunityAvatarUrl(viewer, profiles), bio: getCommunityProfileRecord(viewer).bio,
      plan: String(getEffectiveMembership(viewer)?.plan || "free").toLowerCase(), canManageAll,
    } : null,
  });
});

// Meshy cover links are signed and can reject direct browser requests. Proxy the
// stored cover through the app so published Community cards consistently render.
app.get("/api/ugc/community/:taskId/cover", async (req, res) => {
  try {
    const item = findPublicAIUGCItem(cleanMeshyTaskId(req.params.taskId));
    if (!item) return res.status(404).json({ error: "This model is not available." });
    const loadCover = async (url) => {
      if (!/^https?:\/\//i.test(String(url || ""))) return null;
      const response = await fetch(url, { headers: { Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8" } });
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      const contentType = inferAIUGCCoverMimeType(buffer, response.headers.get("content-type") || "");
      return contentType && buffer.length <= 12 * 1024 * 1024 ? { buffer, contentType } : null;
    };
    const storedCover = readStoredAIUGCCover(item.creatorId, item.id);
    let coverResponse = storedCover || await loadCover(String(item.thumbnailUrl || "").trim());
    // Meshy thumbnail URLs are temporary. If an older link has expired (or was
    // never stored), request the current task thumbnail before showing a fallback.
    if (!coverResponse) {
      const taskType = item.taskType === "multi" ? "multi" : item.inputMode === "image" ? "image" : "text";
      const task = await requestMeshy(getUGCTaskPath(taskType) + encodeURIComponent(item.id));
      const refreshedUrl = String(task.alpha_thumbnail_url || task.thumbnail_url || "").trim();
      if (refreshedUrl) {
        updatePersistentAIUGCHistory(item.creatorId, item.id, { thumbnailUrl: refreshedUrl });
        coverResponse = await loadCover(refreshedUrl);
      }
    }
    if (!coverResponse) throw new Error("The model cover is unavailable.");
    if (!storedCover) coverResponse = storeAIUGCCover(item.creatorId, item.id, coverResponse.buffer) || coverResponse;
    res.setHeader("Cache-Control", "public, max-age=600");
    res.type(coverResponse.contentType);
    return res.send(coverResponse.buffer);
  } catch (_error) {
    return res.status(404).json({ error: "The model cover is unavailable." });
  }
});

app.get("/api/ugc/community/:taskId", async (req, res) => {
  const item = findPublicAIUGCItem(cleanMeshyTaskId(req.params.taskId));
  if (!item) return res.status(404).json({ error: "This community model is not available." });
  const viewer = await getOptionalCommunityUser(req);
  const state = readAIUGCCommunityState();
  const post = getAIUGCCommunityPost(state, String(item.id));
  const viewerId = String(viewer?.id || "");
  const followers = state.follows[String(item.creatorId)] && typeof state.follows[String(item.creatorId)] === "object" ? state.follows[String(item.creatorId)] : {};
  const comments = post.comments.map((comment) => ({ ...comment, likes: Object.values(comment.reactions).filter((value) => value === "like").length, dislikes: Object.values(comment.reactions).filter((value) => value === "dislike").length, viewerReaction: viewerId ? String(comment.reactions[viewerId] || "") : "" }));
  const communityItem = buildAIUGCCommunityItem(item, post, viewer);
  const communityProfiles = readCommunityProfiles();
  const tipLeaderboard = Object.values(post.tips.reduce((leaders, tip) => {
    const tipperId = String(tip?.userId || tip?.senderName || "anonymous");
    const profile = communityProfiles[tipperId] || {};
    const current = leaders[tipperId] || { userId: tipperId, name: cleanText(tip?.senderName || profile.displayName || profile.username || "Member", 80), avatarUrl: cleanText(profile.avatarUrl || "", 2000), amount: 0 };
    current.amount += Math.max(0, Number(tip?.amount) || 0);
    leaders[tipperId] = current;
    return leaders;
  }, {})).sort((left, right) => right.amount - left.amount).slice(0, 5);
  return res.json({ ok: true, item: { ...communityItem, comments: applyPublicCommentProfiles(comments, await loadPublicAuthorProfiles(comments.map((comment) => comment.userId)).catch(() => ({}))), pinnedCommentId: post.pinnedCommentId, viewerId, tips: post.tips.slice(-8).reverse(), tipLeaderboard, creator: { id: item.creatorId, name: communityItem.creatorName, avatarUrl: communityItem.creatorAvatarUrl, followers: Object.keys(followers).length, isFollowing: Boolean(viewerId && followers[viewerId]) } } });
});

app.post("/api/ugc/community/:taskId/view", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const item = findPublicAIUGCItem(cleanMeshyTaskId(req.params.taskId));
    if (!item) return res.status(404).json({ error: "This community model is not available." });
    const state = readAIUGCCommunityState(); const post = getAIUGCCommunityPost(state, String(item.id));
    post.views[String(user.id)] = post.views[String(user.id)] || new Date().toISOString(); writeAIUGCCommunityState(state);
    trackDailyQuest(user, "community_view", String(item.id));
    return res.json({ ok: true, views: Object.keys(post.views).length });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not record this view." }); }
});

app.post("/api/ugc/community/:taskId/feedback", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = findPublicAIUGCItem(taskId);
    if (!item) return res.status(404).json({ error: "This community model is not available." });
    const userId = String(user.id);
    const vote = ["like", "dislike"].includes(String(req.body?.vote || "")) ? String(req.body.vote) : "";
    const rating = Math.max(0, Math.min(5, Number.parseInt(req.body?.rating, 10) || 0));
    if (!vote && !rating) return res.status(400).json({ error: "Choose a reaction or rating." });
    const state = readAIUGCCommunityState();
    const post = getAIUGCCommunityPost(state, taskId);
    const previousVote = String(post.votes[userId] || "");
    const previousRating = Number(post.ratings[userId] || 0);
    if (vote) {
      // New clients express the desired state. Older clients retain toggle behavior.
      const selected = typeof req.body?.selected === "boolean" ? req.body.selected : previousVote !== vote;
      if (selected) post.votes[userId] = vote;
      else if (previousVote === vote) delete post.votes[userId];
    }
    if (rating) post.ratings[userId] = rating;
    const viewerVote = String(post.votes[userId] || "");
    const viewerRating = Number(post.ratings[userId] || 0);
    const changed = previousVote !== viewerVote || previousRating !== viewerRating;
    if (changed) writeAIUGCCommunityState(state);
    const votes = Object.values(post.votes);
    const ratings = Object.values(post.ratings).map(Number).filter(value => value >= 1 && value <= 5);
    const result = {
      ok: true, vote: viewerVote, rating: viewerRating, viewerVote, viewerRating,
      likes: votes.filter(value => value === "like").length,
      dislikes: votes.filter(value => value === "dislike").length,
      averageRating: ratings.length ? Math.round(ratings.reduce((sum, value) => sum + value, 0) / ratings.length * 10) / 10 : 0,
      ratingCount: ratings.length,
    };
    // Once saved, a notification failure must never make a successful vote look failed.
    if (changed) {
      const href = "./community#asset-" + encodeURIComponent(taskId);
      try {
        if (vote && viewerVote === "like" && previousVote !== "like") {
          addCommunityNotification({ recipientId: item.creatorId, actor: user, category: "like", title: communityActorName(user) + " liked your AI asset.", href });
        }
        if (rating && previousRating !== viewerRating) addCommunityNotification({ recipientId: item.creatorId, actor: user, category: "rating", title: communityActorName(user) + " rated your AI asset " + rating + " out of 5 stars.", href });
      } catch (error) { console.warn("AI community feedback notification failed:", error.message); }
      trackDailyQuest(user, "creation_feedback", taskId);
      if (vote === "like" && viewerVote === "like" && previousVote !== "like" && item.assetType !== "game") trackDailyQuest(user, "ugc_like", taskId);
      if (rating === 5 && previousRating !== 5) trackDailyQuest(user, "ugc_five_stars", taskId);
    }
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(result);
  } catch (error) {
    console.warn("AI community feedback failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Could not save this reaction. Please try again." });
  }
});

app.delete("/api/ugc/community/:taskId", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = findPublicAIUGCItem(taskId);
    if (!item) return res.status(404).json({ error: "This community model is not available." });
    const state = readAIUGCCommunityState();
    delete state.assets[taskId];
    delete state.posts[taskId];
    state.deletedAssets[taskId] = {
      deletedAt: new Date().toISOString(),
      deletedBy: String(adminUser.id || ""),
      creatorId: String(item.creatorId || ""),
      title: cleanText(item.title || "Untitled UGC", 90),
    };
    writeAIUGCCommunityState(state);
    return res.json({ ok: true, taskId });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Only admins can delete AI community assets." });
  }
});

// Community moderation only changes the public gallery. The creator's saved
// generation and its archived GLB remain untouched unless an admin explicitly
// runs the separate storage-cleanup action below.
app.get("/admin/ai-ugc-experience", async (req, res) => {
  try {
    await requireAdminUser(req);
    const { experiences } = readPersistentAIUGCHistory();
    if (!experiences) throw new Error("Could not read generation feedback.");
    const responses = Object.values(experiences);
    const timestamp = (entry) => Date.parse(entry.updatedAt || entry.createdAt) || 0;
    responses.sort((a, b) => timestamp(b) - timestamp(a));
    res.set("Cache-Control", "private, no-store");
    return res.json({ ok: true, responses });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load generation feedback." });
  }
});

app.get("/admin/ai-ugc-storage", async (req, res) => {
  try {
    await requireAdminUser(req);
    const history = readPersistentAIUGCHistory();
    const community = readAIUGCCommunityState();
    const assets = Object.entries(history.users || {}).flatMap(([creatorId, entries]) =>
      (Array.isArray(entries) ? entries : []).map((item) => {
        const taskId = String(item?.id || "");
        const modelPath = getStoredAIUGCModelPath(creatorId, taskId);
        let modelBytes = 0;
        try { modelBytes = fs.existsSync(modelPath) ? fs.statSync(modelPath).size : 0; } catch (_error) {}
        return {
          id: taskId,
          creatorId: String(creatorId),
          creatorName: cleanText(item?.creatorName || "RBLXTools member", 80),
          title: cleanText(item?.title || "Untitled UGC", 90),
          createdAt: item?.createdAt || null,
          modelBytes,
          isPublic: Boolean(community.assets?.[taskId]),
          coverUrl: `/admin/ai-ugc-storage/${encodeURIComponent(creatorId)}/${encodeURIComponent(taskId)}/cover`,
        };
      })
    ).filter((item) => item.id).sort((left, right) => Number(right.modelBytes) - Number(left.modelBytes) || Date.parse(String(right.createdAt || 0)) - Date.parse(String(left.createdAt || 0)));
    return res.json({ ok: true, assets, totalBytes: assets.reduce((total, item) => total + Number(item.modelBytes || 0), 0) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load AI UGC storage." });
  }
});

app.get("/admin/ai-ugc-storage/:creatorId/:taskId/cover", async (req, res) => {
  try {
    await requireAdminUser(req);
    const creatorId = String(req.params.creatorId || "");
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = getPersistentAIUGCHistory(creatorId).find((entry) => String(entry.id) === taskId);
    if (!item) return res.status(404).json({ error: "This saved generation was not found." });
    let cover = readStoredAIUGCCover(creatorId, taskId);
    // Some older saved generations predate local-cover storage. Restore their
    // cover on demand so admin cleanup still shows the actual UGC, not a blank
    // placeholder. The saved GLB is never touched by this request.
    if (!cover) {
      let refreshedUrl = String(item.thumbnailUrl || "").trim();
      let fetched = await fetchAIUGCCover(refreshedUrl);
      if (!fetched) {
        try {
          const taskType = item.taskType === "multi" ? "multi" : item.inputMode === "image" ? "image" : "text";
          const task = await requestMeshy(getUGCTaskPath(taskType) + encodeURIComponent(taskId));
          refreshedUrl = String(task.alpha_thumbnail_url || task.thumbnail_url || "").trim();
          fetched = await fetchAIUGCCover(refreshedUrl);
          if (refreshedUrl) updatePersistentAIUGCHistory(creatorId, taskId, { thumbnailUrl: refreshedUrl });
        } catch (_error) {}
      }
      if (fetched) cover = storeAIUGCCover(creatorId, taskId, fetched.buffer) || fetched;
    }
    if (!cover) return res.status(404).json({ error: "No local cover is available." });
    res.setHeader("Cache-Control", "private, max-age=600");
    res.type(cover.contentType);
    return res.send(cover.buffer);
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the UGC cover." });
  }
});

app.delete("/admin/ai-ugc-storage/:creatorId/:taskId/model", async (req, res) => {
  try {
    await requireAdminUser(req);
    const creatorId = String(req.params.creatorId || "");
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = getPersistentAIUGCHistory(creatorId).find((entry) => String(entry.id) === taskId);
    if (!item) return res.status(404).json({ error: "This saved generation was not found." });
    const modelPath = getStoredAIUGCModelPath(creatorId, taskId);
    let reclaimedBytes = 0;
    try { reclaimedBytes = fs.existsSync(modelPath) ? fs.statSync(modelPath).size : 0; } catch (_error) {}
    fs.rmSync(modelPath, { force: true });
    return res.json({ ok: true, taskId, reclaimedBytes });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not remove the stored GLB." });
  }
});

app.post("/api/ugc/community/:taskId/comments", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req); const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = findPublicAIUGCItem(taskId);
    if (!item) return res.status(404).json({ error: "This community model is not available." });
    const body = cleanText(req.body?.body, 600); if (!body) return res.status(400).json({ error: "Write a comment before posting." });
    const state = readAIUGCCommunityState(); const post = getAIUGCCommunityPost(state, taskId); const membership = await resolveMembershipSnapshot(user);
    const parentId = cleanText(req.body?.parentId || "", 120); const parentComment = parentId ? post.comments.find((entry) => entry.id === parentId) : null;
    if (parentId && !parentComment) return res.status(400).json({ error: "That parent comment was not found." });
    if (parentComment?.parentId) return res.status(400).json({ error: "Replies can only be one level deep." });
    const replyToId = cleanText(req.body?.replyToId || "", 120); const replyToComment = replyToId ? post.comments.find((entry) => entry.id === replyToId) : null;
    if (replyToId && (!replyToComment || String(replyToComment.id) !== String(parentId) && String(replyToComment.parentId || "") !== String(parentId))) return res.status(400).json({ error: "That reply target was not found in this thread." });
    const comment = { id: randomUUID(), userId: user.id, authorName: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80), plan: String(membership?.plan || "free").toLowerCase(), avatarUrl: getCommunityAvatarUrl(user), parentId, replyToId, replyToName: replyToComment ? cleanText(replyToComment.authorName || "Member", 80) : "", body, createdAt: new Date().toISOString(), reactions: {}, hearted: false };
    post.comments.push(comment); post.comments = post.comments.slice(-100); writeAIUGCCommunityState(state);
    const href = `./community#asset-${encodeURIComponent(taskId)}`;
    addCommunityNotification({ recipientId: item.creatorId, actor: user, category: "comment", title: `${communityActorName(user)} commented on your AI asset.`, href });
    if (replyToComment) addCommunityNotification({ recipientId: replyToComment.userId, actor: user, category: "reply", title: `${communityActorName(user)} replied to your comment.`, href });
    return res.json({ ok: true, comment });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not post this comment." }); }
});

app.post("/api/ugc/community/:taskId/comments/:commentId", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req); const taskId = cleanMeshyTaskId(req.params.taskId); const item = findPublicAIUGCItem(taskId);
    if (!item) return res.status(404).json({ error: "This community model is not available." }); const state = readAIUGCCommunityState(); const post = getAIUGCCommunityPost(state, taskId);
    const comment = post.comments.find((entry) => entry.id === String(req.params.commentId || "")); if (!comment) return res.status(404).json({ error: "That comment was not found." }); const action = String(req.body?.action || ""); const isPostOwner = String(item.creatorId) === String(user.id) || isAdminUser(user); const isCommentOwner = String(comment.userId) === String(user.id);
    if (action === "react") { const vote = ["like", "dislike"].includes(String(req.body?.vote || "")) ? String(req.body.vote) : ""; if (!vote) return res.status(400).json({ error: "Choose a reaction." }); if (comment.reactions[user.id] === vote) delete comment.reactions[user.id]; else comment.reactions[user.id] = vote; if (comment.reactions[user.id] === "like") addCommunityNotification({ recipientId: comment.userId, actor: user, category: "like", title: `${communityActorName(user)} liked your comment.`, href: `./community#asset-${encodeURIComponent(taskId)}` }); }
    else if (action === "edit") { if (!isCommentOwner) return res.status(403).json({ error: "Only the comment author can edit it." }); const body = cleanText(req.body?.body, 600); if (!body) return res.status(400).json({ error: "Write a comment before saving." }); comment.body = body; comment.editedAt = new Date().toISOString(); }
    else if (action === "delete") { if (!isCommentOwner && !isPostOwner) return res.status(403).json({ error: "Only the comment author or post owner can delete it." }); post.comments = post.comments.filter((entry) => entry.id !== comment.id && entry.parentId !== comment.id); if (post.pinnedCommentId === comment.id) post.pinnedCommentId = ""; }
    else if (action === "heart" || action === "pin") { if (!isPostOwner) return res.status(403).json({ error: "Only the post owner can do that." }); if (action === "heart") comment.hearted = !comment.hearted; else post.pinnedCommentId = post.pinnedCommentId === comment.id ? "" : comment.id; }
    else return res.status(400).json({ error: "Unknown comment action." }); writeAIUGCCommunityState(state); return res.json({ ok: true });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this comment." }); }
});

app.post("/api/ugc/community/creators/:creatorId/follow", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req); const creatorId = String(req.params.creatorId || "").trim();
    if (!creatorId || creatorId === String(user.id)) return res.status(400).json({ error: "You cannot follow your own creator profile." });
    if (!await getAuthUserById(creatorId) || (getMemberPrivacy(creatorId).anonymous && !isAdminUser(user))) return res.status(404).json({ error: "This creator profile is private." });
    const state = readAIUGCCommunityState(); const followers = state.follows[creatorId] && typeof state.follows[creatorId] === "object" ? state.follows[creatorId] : {};
    if (followers[String(user.id)]) delete followers[String(user.id)]; else followers[String(user.id)] = new Date().toISOString(); state.follows[creatorId] = followers; writeAIUGCCommunityState(state);
    const following = Boolean(followers[String(user.id)]);
    if (following) addCommunityNotification({ recipientId: creatorId, actor: user, category: "follow", title: `${communityActorName(user)} followed you.`, href: "./community" });
    return res.json({ ok: true, following, followers: Object.keys(followers).length });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this follow." }); }
});

app.post("/api/ugc/community/:taskId/tip", async (req, res) => {
  let sender; let amount = 0;
  try {
    sender = await requireAuthenticatedUser(req); const taskId = cleanMeshyTaskId(req.params.taskId); const item = findPublicAIUGCItem(taskId);
    if (!item) return res.status(404).json({ error: "This community model is not available." });
    if (String(item.creatorId) === String(sender.id)) return res.status(400).json({ error: "You cannot tip your own generation." });
    const requestedAmount = Number.parseInt(req.body?.amount, 10);
    if (!Number.isFinite(requestedAmount) || requestedAmount < 1 || requestedAmount > 5000) return res.status(400).json({ error: "Choose a tip amount from 1 to 5,000 tokens." });
    amount = requestedAmount;
    const lockKey = `${sender.id}:${taskId}`; if (ugcCommunityTipLocks.has(lockKey)) return res.status(409).json({ error: "That tip is already being processed." }); ugcCommunityTipLocks.add(lockKey);
    await debitAITokens(sender.id, amount, { sourceType: "ai_ugc_tip", sourceId: taskId + ":" + sender.id + ":" + Date.now(), title: "AI UGC community tip", note: "Tip sent to a community creator" });
    const creator = await getAuthUserById(item.creatorId); if (!creator) throw new Error("The creator account is unavailable.");
    const credited = await updateAuthUserFields(creator.id, { ai_token_balance: getAITokenBalance(creator) + amount });
    if (!credited) throw new Error("Could not credit the creator.");
    const state = readAIUGCCommunityState(); const post = getAIUGCCommunityPost(state, taskId);
    post.tips.push({ id: randomUUID(), userId: sender.id, senderName: cleanText(sender.display_name || sender.username || sender.email?.split("@")[0] || "Member", 80), amount, createdAt: new Date().toISOString() }); post.tips = post.tips.slice(-100); writeAIUGCCommunityState(state);
    addCommunityNotification({ recipientId: item.creatorId, actor: sender, category: "tip", title: `${communityActorName(sender)} tipped you ${amount.toLocaleString("en-US")} AI tokens.`, href: `./community#asset-${encodeURIComponent(taskId)}` });
    rewardsEngine.trackActivity({ userId: sender.id, sourceKey: `ai-token-tip:${taskId}:${sender.id}:${post.tips[post.tips.length - 1].id}`, action: "ai_token_tip", title: "AI tokens tipped", note: "Supported an AI community creator", metadata: { taskId, amount } });
    return res.json({ ok: true, amount, aiTokens: await getAITokenBalance((await getAuthUserById(sender.id)) || sender), tipTotal: post.tips.reduce((total, tip) => total + Number(tip.amount || 0), 0) });
  } catch (error) {
    if (sender && amount) await restoreAITokens(sender.id, amount).catch(() => null);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not send this tip." });
  } finally { if (sender) ugcCommunityTipLocks.delete(`${sender.id}:${cleanMeshyTaskId(req.params.taskId)}`); }
});

app.get("/api/ugc/community/:taskId/model", async (req, res) => {
  try {
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = findPublicAIUGCItem(taskId);
    if (!item) return res.status(404).json({ error: "This community model is not available." });
    const previewBuffer = readValidStoredAIUGCPreview(item.creatorId, taskId) || await prepareCommunityAIUGCPreview(item, taskId);
    if (item.allowPublicDownloads && !item.forSale) {
      tryGetAuthenticatedUser(req).then((user) => trackDailyQuest(user, "ugc_preview", taskId))
        .catch((error) => console.warn("Could not track community preview:", error.message));
    }
    res.setHeader("Content-Type", "model/gltf-binary"); res.setHeader("Cache-Control", "private, max-age=300");
    return res.send(previewBuffer);
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the community preview." }); }
});

const pendingCommunityAIUGCPreviews = new Map();

function prepareCommunityAIUGCPreview(item, taskId) {
  const previewPath = getStoredAIUGCPreviewPath(item.creatorId, taskId);
  if (pendingCommunityAIUGCPreviews.has(previewPath)) return pendingCommunityAIUGCPreviews.get(previewPath);
  const preparation = (async () => {
    let modelBuffer = readValidStoredAIUGCModel(item.creatorId, taskId);
    if (!modelBuffer) {
      const taskType = item.taskType === "multi" ? "multi" : item.inputMode === "image" ? "image" : "text";
      const task = await requestMeshy(getUGCTaskPath(taskType) + encodeURIComponent(taskId));
      if (task.status !== "SUCCEEDED" || !task.model_urls?.glb) throw Object.assign(new Error("The community preview is not available yet."), { statusCode: 409 });
      await storeAIUGCModel(item.creatorId, taskId, task.model_urls.glb);
      modelBuffer = readValidStoredAIUGCModel(item.creatorId, taskId);
    }
    if (!modelBuffer) throw new Error("Could not retrieve the community GLB.");
    const maxTriangles = item.assetType === "game" ? 15000 : 4000;
    const prepared = await prepareRobloxGLBDownload(modelBuffer, maxTriangles, item.assetType === "game" ? 4096 : 1024);
    assertGLBBinary(prepared.buffer);
    ensureAIUGCModelDirectory();
    fs.writeFileSync(previewPath, prepared.buffer);
    return prepared.buffer;
  })().finally(() => pendingCommunityAIUGCPreviews.delete(previewPath));
  pendingCommunityAIUGCPreviews.set(previewPath, preparation);
  return preparation;
}

app.get("/api/ugc/community/:taskId/download", async (req, res) => {
  try {
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const item = getPublicAIUGCItems().find((entry) => String(entry.id) === taskId);
    if (!item || !item.allowPublicDownloads) return res.status(404).json({ error: "This creator has not enabled public downloads." });
    // A paid community listing must never expose its raw model by guessing the
    // old download URL. Purchase authorization will be checked here before a
    // checkout-complete buyer receives a file.
    if (item.forSale) return res.status(403).json({ error: "Purchase required before this asset can be downloaded." });
    let modelBuffer = readValidStoredAIUGCModel(item.creatorId, taskId);
    if (!modelBuffer) {
      const taskType = item.taskType === "multi" ? "multi" : item.inputMode === "image" ? "image" : "text";
      const task = await requestMeshy(getUGCTaskPath(taskType) + encodeURIComponent(taskId));
      if (task.status !== "SUCCEEDED" || !task.model_urls?.glb) return res.status(409).json({ error: "The community GLB is not available yet." });
      await storeAIUGCModel(item.creatorId, taskId, task.model_urls.glb);
      modelBuffer = readValidStoredAIUGCModel(item.creatorId, taskId);
    }
    if (!modelBuffer) throw new Error("Could not retrieve the community GLB.");
    const maxTriangles = item.assetType === "game" ? 15000 : 4000;
    const prepared = await prepareRobloxGLBDownload(modelBuffer, maxTriangles, item.assetType === "game" ? 4096 : 1024);
    assertGLBBinary(prepared.buffer);
    res.setHeader("Content-Type", "model/gltf-binary");
    const viewer = await tryGetAuthenticatedUser(req);
    trackDailyQuest(viewer, "public_ugc_download", taskId);
    trackDailyQuest(viewer, "free_asset_download", `community:${taskId}`);
    res.setHeader("Content-Disposition", `attachment; filename="rblxtools-community-${taskId}.glb"`);
    return res.send(prepared.buffer);
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the community GLB." }); }
});

app.post("/ai/ugc/history/:taskId/feedback", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const feedback = ["like", "dislike"].includes(String(req.body?.feedback || "")) ? String(req.body.feedback) : "";
    const rating = Math.max(0, Math.min(5, Number.parseInt(req.body?.rating, 10) || 0));
    if (!feedback && !rating) return res.status(400).json({ error: "Choose feedback or a star rating." });
    let item = getPersistentAIUGCHistory(user.id).find((entry) => String(entry.id) === taskId);
    if (!item) {
      const charge = ugcGenerationCharges.get(taskId);
      if (charge && charge.userId !== user.id) return res.status(403).json({ error: "This UGC generation belongs to another account." });
      if (!charge) return res.status(404).json({ error: "This generation is not in your history." });
      const taskType = charge.taskType === "multi" ? "multi" : charge.inputMode === "image" ? "image" : "text";
      const taskPath = getUGCTaskPath(taskType);
      const task = await requestMeshy(taskPath + encodeURIComponent(taskId));
      if (task.status !== "SUCCEEDED") return res.status(409).json({ error: "This generation is still finishing. Please try the rating again in a moment." });
      const storedGlb = await storeAIUGCModel(user.id, taskId, task.model_urls?.glb);
      item = {
        id: taskId,
        title: cleanText(req.body?.title || charge?.prompt || task.prompt || (taskType === "image" ? "Image-to-model asset" : "Untitled UGC"), 90),
        description: cleanText(req.body?.description || "", 500),
        assetType: charge?.assetType || (String(req.body?.assetType || "ugc") === "game" ? "game" : "ugc"),
        inputMode: charge?.inputMode || (taskType === "text" ? "text" : "image"), taskType,
        targetPolycount: charge?.targetPolycount || Number.parseInt(req.body?.targetPolycount, 10) || 4000,
        textured: charge ? Boolean(charge.withTexture) : Boolean(req.body?.textured),
        thumbnailUrl: String(task.alpha_thumbnail_url || task.thumbnail_url || ""), storedGlb, feedback: "", rating: 0,
        creatorName: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "RBLXTools creator", 80),
        public: true, allowPublicDownloads: false, createdAt: new Date().toISOString(),
      };
      savePersistentAIUGCHistory(user.id, item);
    }
    const updates = { feedback: feedback || String(item.feedback || ""), rating: rating || Number(item.rating || 0) };
    updatePersistentAIUGCHistory(user.id, taskId, updates);
    const updatedItem = { ...item, ...updates };
    return res.json({ ok: true, item: updatedItem });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save UGC feedback." });
  }
});

// Meshy fetches this short-lived, random URL directly while creating an
// image-to-3D task. It intentionally has no member session requirement.
app.get("/ai/ugc/source/:sourceId", (req, res) => {
  const sourceId = String(req.params.sourceId || "");
  const source = ugcSourceImages.get(sourceId);
  if (!source || Number(source.expiresAt || 0) <= Date.now()) {
    ugcSourceImages.delete(sourceId);
    return res.status(404).end();
  }
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.type(source.type);
  return res.send(source.buffer);
});

// The interactive viewer must receive the archived source quickly. Download
// exports still run through the Roblox-safe preparation route below.
async function serveAIUGCPreview(req, res) {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const charge = ugcGenerationCharges.get(taskId);
    const storedItem = getPersistentAIUGCHistory(user.id).find((item) => String(item.id) === taskId);
    const requestedType = String(req.params.taskType || req.query.type || charge?.taskType || storedItem?.taskType || (storedItem?.inputMode === "image" ? "image" : "text"));
    const taskType = ["image", "multi"].includes(requestedType) ? requestedType : "text";
    const requestedAsset = String(req.params.assetType || req.query.assetType || charge?.assetType || storedItem?.assetType || "ugc");
    const assetType = requestedAsset === "game" ? "game" : "ugc";
    const savedItem = charge?.userId === user.id ? null : storedItem;
    if ((!charge || charge.userId !== user.id) && !savedItem) {
      return res.status(404).json({ error: "This UGC generation is not in your history." });
    }
    let modelBuffer = readValidStoredAIUGCModel(user.id, taskId);
    if (!modelBuffer) {
      const taskPath = taskType === "multi" ? "/v1/multi-image-to-3d/" : taskType === "image" ? "/v1/image-to-3d/" : "/v2/text-to-3d/";
      const task = await requestMeshy(taskPath + encodeURIComponent(taskId));
      if (task.status !== "SUCCEEDED" || !task.model_urls?.glb) {
        return res.status(409).json({ error: "The 3D preview is not ready yet." });
      }
      await storeAIUGCModel(user.id, taskId, task.model_urls.glb);
      modelBuffer = readValidStoredAIUGCModel(user.id, taskId);
    }
    if (!modelBuffer) throw new Error("Could not retrieve the saved GLB preview.");
    let previewBuffer = readValidStoredAIUGCPreview(user.id, taskId);
    if (!previewBuffer) {
      // Decode Meshy compression once and cache a browser-safe GLB. This is
      // deliberately separate from the slower, stricter downloadable export.
      const limit = assetType === "ugc" ? 4000 : 15000;
      const prepared = await prepareRobloxGLBDownload(modelBuffer, limit, assetType === "ugc" ? 1024 : 4096);
      assertGLBBinary(prepared.buffer);
      ensureAIUGCModelDirectory();
      fs.writeFileSync(getStoredAIUGCPreviewPath(user.id, taskId), prepared.buffer);
      previewBuffer = prepared.buffer;
    }
    res.setHeader("Content-Type", "model/gltf-binary");
    res.setHeader("Cache-Control", "private, max-age=3600");
    return res.send(previewBuffer);
  } catch (error) {
    console.error("GET /ai/ugc/tasks/preview failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the 3D preview." });
  }
}

app.get("/ai/ugc/tasks/:taskId/preview", serveAIUGCPreview);
app.get("/ai/ugc/tasks/:taskId/preview/:taskType/:assetType", serveAIUGCPreview);
app.get("/ai/ugc/preview-model/:taskId", serveAIUGCPreview);

// The studio uses this same direct GLB response pattern as the AI Assets
// community viewer. It is intentionally separate from the download/export
// route: this is only the interactive canvas source, never an attachment.
app.get("/ai/ugc/tasks/:taskId/model", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const charge = ugcGenerationCharges.get(taskId);
    const item = getPersistentAIUGCHistory(user.id).find((entry) => String(entry.id) === taskId);
    if ((!charge || charge.userId !== user.id) && !item) {
      return res.status(404).json({ error: "This UGC generation is not in your history." });
    }
    const taskType = charge?.taskType === "multi" || item?.taskType === "multi" ? "multi" : charge?.inputMode === "image" || item?.inputMode === "image" ? "image" : "text";
    const assetType = charge?.assetType === "game" || item?.assetType === "game" ? "game" : "ugc";
    let modelBuffer = readValidStoredAIUGCModel(user.id, taskId);
    if (!modelBuffer) {
      const task = await requestMeshy(getUGCTaskPath(taskType) + encodeURIComponent(taskId));
      if (task.status !== "SUCCEEDED" || !task.model_urls?.glb) {
        return res.status(409).json({ error: "The 3D model is still finishing." });
      }
      await storeAIUGCModel(user.id, taskId, task.model_urls.glb);
      modelBuffer = readValidStoredAIUGCModel(user.id, taskId);
    }
    if (!modelBuffer) throw new Error("Could not retrieve the saved GLB.");
    const prepared = await prepareRobloxGLBDownload(modelBuffer, assetType === "game" ? 15000 : 4000, assetType === "game" ? 4096 : 1024);
    assertGLBBinary(prepared.buffer);
    res.setHeader("Content-Type", "model/gltf-binary");
    res.setHeader("Cache-Control", "private, no-store");
    return res.send(prepared.buffer);
  } catch (error) {
    console.error("GET /ai/ugc/tasks/model failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the 3D model." });
  }
});

app.get("/ai/ugc/tasks/:taskId/download", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const taskId = cleanMeshyTaskId(req.params.taskId);
    const requestedType = String(req.query.type || "text");
    const taskType = ["image", "multi"].includes(requestedType) ? requestedType : "text";
    const assetType = String(req.query.assetType || "ugc") === "game" ? "game" : "ugc";
    const taskPath = taskType === "multi" ? "/v1/multi-image-to-3d/" : taskType === "image" ? "/v1/image-to-3d/" : "/v2/text-to-3d/";
    const absoluteLimit = assetType === "ugc" ? 4000 : 15000;
    const charge = ugcGenerationCharges.get(taskId);
    const savedItem = charge?.userId === user.id ? null : getPersistentAIUGCHistory(user.id).find((item) => String(item.id) === taskId && item.assetType === assetType);
    if ((!charge || charge.userId !== user.id) && !savedItem) {
      return res.status(404).json({ error: "This UGC generation is not in your history." });
    }
    const sourceDownload = req.query.source === "8k";
    const generation = charge?.userId === user.id ? charge : savedItem;
    if (sourceDownload && (generation?.assetType !== "game" || generation.textureResolution !== "8k")) {
      return res.status(404).json({ error: "This generation does not have an 8K source." });
    }
    let modelBuffer = readValidStoredAIUGCModel(user.id, taskId);
    if (!modelBuffer) {
      // A completed generation is archived locally. Only contact Meshy again
      // when that local file is genuinely missing; this avoids a provider
      // request leaving the browser stuck on “Preparing GLB”.
      const task = await requestMeshy(taskPath + encodeURIComponent(taskId));
      if (task.status !== "SUCCEEDED" || !task.model_urls?.glb) {
        return res.status(409).json({ error: "The GLB is not ready to download yet." });
      }
      const modelResponse = await fetch(task.model_urls.glb);
      if (!modelResponse.ok) throw new Error("Could not retrieve the finished GLB.");
      modelBuffer = Buffer.from(await modelResponse.arrayBuffer());
      assertGLBBinary(modelBuffer, "The 3D generation service returned a model file Roblox could not read.");
      await storeAIUGCModel(user.id, taskId, task.model_urls.glb);
    }
    const requestedLimit = charge?.userId === user.id && charge.assetType === assetType
      ? Number.parseInt(charge.targetPolycount, 10)
      : Number.parseInt(savedItem?.targetPolycount, 10);
    const minimumLimit = assetType === "ugc" ? 300 : 50;
    const limit = Math.max(minimumLimit, Math.min(absoluteLimit, Number.isFinite(requestedLimit) ? requestedLimit : absoluteLimit));
    const prepared = sourceDownload ? { buffer: modelBuffer } : await prepareRobloxGLBDownload(modelBuffer, limit, assetType === "ugc" ? 1024 : 4096);
    assertGLBBinary(prepared.buffer);
    // The downloaded file was prepared server-side for this authenticated
    // account, so this is an eligible creator-tool action—not a browser ping.
    const membership = await resolveMembershipSnapshot(user);
    rewardsEngine.recordActivity({ userId: user.id, sourceKey: `tool-use:ugc-download:${taskId}`, action: "eligible_tool_use", title: "UGC Studio download", amount: rewardsEngine.getConfig().xp.eligibleToolUse, note: "Prepared a completed UGC download", metadata: { taskId, tool: "ugc" }, limitKey: "eligibleToolUsesPerDay", xpMultiplier: getPaidXpMultiplier(membership) });
    res.setHeader("Content-Type", "model/gltf-binary");
    res.setHeader("Content-Disposition", `attachment; filename="rblxtools-${assetType}-${taskId}.glb"`);
    res.setHeader("Cache-Control", "no-store");
    return res.send(prepared.buffer);
  } catch (error) {
    console.error("GET /ai/ugc/tasks/download failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not prepare the Roblox-safe GLB." });
  }
});

// Fast page gate: avoids a live Stripe refresh when a tool only needs identity and entitlements.
app.get("/auth/session", async (req, res) => {
  res.setHeader("Cache-Control", "no-store, private, max-age=0, must-revalidate");
  res.setHeader("Surrogate-Control", "no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Cookie, Authorization");
  try {
    if (String(req.query?.stripeConfig || "") === "1") {
      return sendStripeCheckoutConfig(req, res);
    }
    const user = await requireAuthenticatedUser(req);
    return res.json({ ok: true, user: buildPublicUser(user), chatToken: createAuthToken(user) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the current session." });
  }
});

app.post("/ai/generate-thumbnail", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const membership = await resolveMembershipSnapshot(user);
    const isPro = membership?.premiumActive && String(membership?.plan || "").toLowerCase() === "pro";
    const thumbnailHistoryLimit = getAIThumbnailHistoryLimit(membership);
    const tokenCost = getAITokenGenerationCost(AI_THUMBNAIL_TOKEN_COST, membership);
    const aiTokens = await debitAITokens(user.id, tokenCost, { sourceType: "ai_thumbnail", sourceId: randomUUID(), title: "AI Thumbnail Studio generation", note: "Thumbnail generation" });
    let result;
    try {
      result = await generateAIThumbnail({
        prompt: req.body?.prompt,
        references: req.body?.references,
        aspectRatio: req.body?.aspectRatio,
        outputQuality: req.body?.outputQuality,
        isPro,
      });
    } catch (generationError) {
      // A failed provider request should not consume a member's token.
      const latestUser = await getAuthUserById(user.id).catch(() => null);
      const restoredBalance = getAITokenBalance(latestUser) + tokenCost;
      await updateAuthUserFields(user.id, { ai_token_balance: restoredBalance }).catch(() => null);
      throw generationError;
    }
    const timestamp = Date.now();
    const imageDataUrl = `data:${result.outputMime};base64,${result.outputBase64}`;
    const downloadFileName = `rblxtools-ai-thumbnail-${timestamp}.png`;
    let historyItem = null;
    try {
      historyItem = await saveAIThumbnailHistory(user.id, {
        prompt: req.body?.prompt,
        references: req.body?.references,
        imageDataUrl,
        downloadFileName,
      });
    } catch (historyError) {
      console.warn("Could not save AI thumbnail history:", historyError.message);
    }
    rewardsEngine.recordActivity({ userId: user.id, sourceKey: `ai-generation:thumbnail:${historyItem?.id || downloadFileName}`, action: "ai_generation", title: "AI Thumbnail Studio", amount: rewardsEngine.getConfig().xp.aiGeneration, note: "Completed AI thumbnail generation", metadata: { historyId: historyItem?.id || null, studio: "thumbnail" }, limitKey: "aiGenerationsPerDay", xpMultiplier: getPaidXpMultiplier(membership) });
    trackDailyQuest(user, "tool_use", "ai-media:" + (historyItem?.id || downloadFileName), { tool: "ai-media" });
    rewardsEngine.trackActivity({ userId: user.id, sourceKey: `ai-thumbnail-generation:${historyItem?.id || downloadFileName}`, action: "ai_thumbnail_generation", title: "AI thumbnail generation", note: "Completed in AI Thumbnail Studio", metadata: { historyId: historyItem?.id || null } });
    return res.json({
      ok: true,
      aiTokens,
      tokenCost,
      model: result.model,
      promptPreview: result.promptPreview,
      outputWidth: result.outputWidth,
      outputHeight: result.outputHeight,
      imageDataUrl,
      downloadFileName,
      historyItem,
      historyLimit: thumbnailHistoryLimit,
      isPro,
    });
  } catch (error) {
    console.error("POST /ai/generate-thumbnail failed:", error);
    return res.status(error.statusCode || 500).json({
      error: error.message || "AI thumbnail generation failed.",
      aiTokens: Number.isFinite(error.aiTokens) ? error.aiTokens : undefined,
    });
  }
});

app.get("/ai/thumbnail-history", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const historyLimit = getAIThumbnailHistoryLimit(await resolveMembershipSnapshot(user));
    const localItems = getPersistentAIThumbnailHistory(user.id);
    let databaseItems = [];
    try {
      const rows = await supabaseRequest(
        buildTablePath(AI_THUMBNAIL_HISTORY_TABLE, `?user_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc&limit=50&select=id,prompt,reference_images,image_data_url,download_filename,feedback,created_at`)
      );
      databaseItems = (Array.isArray(rows) ? rows : []).map(buildAIThumbnailHistoryRecord).filter(Boolean);
      databaseItems.forEach((item) => savePersistentAIThumbnailHistory(user.id, item));
    } catch (error) {
      console.warn("Could not load AI thumbnail history from Supabase; using local backup:", error.message);
    }
    const merged = new Map();
    [...databaseItems, ...localItems].forEach((item) => {
      if (!item?.id) return;
      const key = String(item.id);
      merged.set(key, { ...(merged.get(key) || {}), ...item });
    });
    return res.json({ ok: true, items: pruneAIThumbnailHistory([...merged.values()]).slice(0, historyLimit), historyLimit });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load thumbnail history." });
  }
});

app.patch("/ai/thumbnail-history/:historyId", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const historyId = String(req.params.historyId || "").trim();
    const requestedFeedback = String(req.body?.feedback || "");
    const hasFeedback = ["like", "dislike"].includes(requestedFeedback);
    const title = cleanAIThumbnailText(req.body?.title, 90);
    if (!historyId) return res.status(400).json({ error: "A history item is required." });
    if (!hasFeedback && !title) return res.status(400).json({ error: "Choose feedback or provide a title." });
    let item = getPersistentAIThumbnailHistory(user.id).find((entry) => String(entry.id) === historyId) || null;
    if (hasFeedback) {
      try {
        const rows = await supabaseRequest(
          buildTablePath(AI_THUMBNAIL_HISTORY_TABLE, `?id=eq.${encodeURIComponent(historyId)}&user_id=eq.${encodeURIComponent(user.id)}`),
          { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ feedback: requestedFeedback }) }
        );
        const updated = Array.isArray(rows) ? buildAIThumbnailHistoryRecord(rows[0]) : null;
        if (updated) item = updated;
      } catch (error) {
        console.warn("Could not update AI thumbnail feedback in Supabase:", error.message);
      }
    }
    if (!item) return res.status(404).json({ error: "Thumbnail history item not found." });
    const updates = {};
    if (hasFeedback) updates.feedback = requestedFeedback;
    if (title) updates.title = title;
    updatePersistentAIThumbnailHistory(user.id, historyId, updates);
    return res.json({ ok: true, item: { ...item, ...updates } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save thumbnail feedback." });
  }
});

app.delete("/ai/thumbnail-history/:historyId", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const historyId = String(req.params.historyId || "").trim();
    if (!historyId) return res.status(400).json({ error: "A history item is required." });
    await supabaseRequest(
      buildTablePath(AI_THUMBNAIL_HISTORY_TABLE, `?id=eq.${encodeURIComponent(historyId)}&user_id=eq.${encodeURIComponent(user.id)}`),
      { method: "DELETE" }
    ).catch((error) => console.warn("Could not delete AI thumbnail history from Supabase:", error.message));
    deletePersistentAIThumbnailHistory(user.id, historyId);
    return res.json({ ok: true });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not delete thumbnail history." });
  }
});

app.post("/game-launcher/launch", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const placeId = String(req.body?.placeId || "").trim();

    if (!/^\d{1,20}$/.test(placeId)) {
      return res.status(400).json({
        error: "Use numbers only for the Roblox place ID.",
      });
    }

    const joinUrl = `roblox://placeID=${encodeURIComponent(placeId)}`;
    const webUrl = `https://www.roblox.com/games/${encodeURIComponent(placeId)}`;

    emitToolActivity(defaultChatRoom, "game-launcher", getActionTargetLabel(user));

    return res.json({
      ok: true,
      placeId,
      joinUrl,
      webUrl,
      issuedAt: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not prepare the Roblox launch link.",
    });
  }
});

app.post("/auth/change-password", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "Current password and new password are required." });
    }

    if (!verifyPassword(currentPassword, user.password_hash)) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }

    if (!validateAuthPassword(newPassword)) {
      return res.status(400).json({
        error: "New password must be between 8 and 72 characters.",
      });
    }

    if (verifyPassword(newPassword, user.password_hash)) {
      return res.status(400).json({
        error: "Choose a new password that is different from the current password.",
      });
    }

    const updatedUser = await updateAuthUserFields(user.id, {
      password_hash: hashPassword(newPassword),
    });

    return res.json({
      ok: true,
      changed: true,
      user: buildPublicUser(updatedUser || user),
    });
  } catch (error) {
    console.error("POST /auth/change-password failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not change password.",
    });
  }
});

app.post("/auth/change-email", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const newEmail = normalizeEmail(req.body?.newEmail);
    const currentPassword = String(req.body?.currentPassword || "");

    if (!validateAuthEmail(newEmail)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    if (!currentPassword || !verifyPassword(currentPassword, user.password_hash)) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }
    if (newEmail === normalizeEmail(user.email)) {
      return res.status(400).json({ error: "Choose a different email address." });
    }

    const existingUser = await getAuthUserByEmail(newEmail);
    if (existingUser && existingUser.id !== user.id) {
      return res.status(409).json({ error: "An account already exists for that email." });
    }

    const updatedUser = await updateAuthUserFields(user.id, { email: newEmail });
    const freshUser = updatedUser || ((await getAuthUserById(user.id)) || user);
    const token = createAuthToken(freshUser);
    setAuthCookie(req, res, token);

    return res.json({
      ok: true,
      token,
      user: await buildResolvedPublicUser(freshUser),
    });
  } catch (error) {
    console.error("POST /auth/change-email failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not change email address.",
    });
  }
});

app.post("/auth/delete-account", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);

    if (user.stripe_customer_id) {
      await cancelStripeCustomerSubscriptions(user.stripe_customer_id);
    }

    await deleteAuthUser(user.id);

    return res.json({
      ok: true,
      deleted: true,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not delete this account.",
    });
  }
});

installSiteOpsFeature({ app, baseDir: __dirname, requireAdminUser, requireAuthenticatedUser, isAdminUser, cleanText, io, deliverWebsiteBugReport });

app.get("/admin/member-lookup", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const query = String(req.query?.q || "").trim();

    if (!query) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    const targetUser = await getAuthUserByIdentifier(query);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }
    const freshTargetUser = await refreshStripeMembershipForUserIfNeeded(targetUser);
    const resolvedTargetUser = freshTargetUser || targetUser;
    const [moderation, deviceLinks, rawBotDashboard] = await Promise.all([
      summarizeModerationForTarget(resolvedTargetUser),
      getDeviceLinksForUser(resolvedTargetUser.id),
      getBotDashboard(resolvedTargetUser.id),
    ]);
    const botDashboard = {
      access: Boolean(rawBotDashboard.access),
      mode: rawBotDashboard.mode,
      totalUses: rawBotDashboard.totalUses,
      usedUses: rawBotDashboard.usedUses,
      remainingUses: rawBotDashboard.remainingUses,
      subscription: rawBotDashboard.subscription ? {
        status: rawBotDashboard.subscription.status,
        source: rawBotDashboard.subscription.source || null,
        currentPeriodEndAt: rawBotDashboard.subscription.currentPeriodEndAt || null,
      } : null,
      server: rawBotDashboard.server ? {
        guildId: rawBotDashboard.server.guildId,
        guildName: rawBotDashboard.server.guildName,
        claimedAt: rawBotDashboard.server.claimedAt || null,
      } : null,
    };

      return res.json({
        ok: true,
        admin: await buildResolvedPublicUser(adminUser),
        member: await buildResolvedPublicUser(resolvedTargetUser),
        stripeSyncDebug: resolvedTargetUser?.__stripeSyncDebug || null,
        moderation,
        deviceCount: deviceLinks.length,
        botDashboard,
      });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not look up that member.",
    });
  }
});

app.post("/admin/refresh-member-membership", async (req, res) => {
  try {
    await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();

    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }

    if (targetUser.stripe_customer_id) {
      await syncLatestStripeSubscriptionForCustomer(targetUser.stripe_customer_id);
    }

    const freshUser = await getAuthUserById(targetUser.id);
    const moderation = await summarizeModerationForTarget(freshUser || targetUser);
    const deviceLinks = await getDeviceLinksForUser(targetUser.id);

    return res.json({
      ok: true,
      message: targetUser.stripe_customer_id
        ? "Member membership refreshed from Stripe."
        : "Member does not have a Stripe customer to refresh.",
      member: await buildResolvedPublicUser(freshUser || targetUser),
      moderation,
      deviceCount: deviceLinks.length,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not refresh that member.",
    });
  }
});

app.post("/admin/backfill-stripe-memberships", async (req, res) => {
  try {
    await requireAdminUser(req);

    const users = await getAuthUsersWithStripeCustomerIds();
    if (!users.length) {
      return res.json({
        ok: true,
        message: "No Stripe members were found to backfill.",
        totalChecked: 0,
        refreshedCount: 0,
        failedCount: 0,
        failures: [],
      });
    }

    var refreshedCount = 0;
    var failedCount = 0;
    var failures = [];

    for (const user of users) {
      try {
        const result = await syncLatestStripeSubscriptionForCustomer(user.stripe_customer_id);
        if (result) {
          refreshedCount += 1;
        } else {
          failedCount += 1;
          failures.push({
            email: user.email || null,
            userId: user.id || null,
            reason: "No Stripe subscription data was returned."
          });
        }
      } catch (error) {
        failedCount += 1;
        failures.push({
          email: user.email || null,
          userId: user.id || null,
          reason: error && error.message ? error.message : "Unknown Stripe sync error."
        });
      }
    }

    return res.json({
      ok: true,
      message: "Stripe membership backfill finished.",
      totalChecked: users.length,
      refreshedCount,
      failedCount,
      failures: failures.slice(0, 25),
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not backfill Stripe memberships.",
    });
  }
});

app.post("/admin/grant-plus", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    const note = cleanText(req.body?.note, 160);
    const requestedDays = Number.parseInt(String(req.body?.days || DEFAULT_COMPLIMENTARY_PLUS_DAYS), 10);
    const days = Number.isFinite(requestedDays)
      ? Math.max(1, Math.min(requestedDays, MAX_COMPLIMENTARY_PLUS_DAYS))
      : DEFAULT_COMPLIMENTARY_PLUS_DAYS;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }
    if (!note) {
      return res.status(400).json({ error: "A note is required before Plus access can be granted." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }

    const grantSource = normalizeMembershipGrantSource(req.body?.grantSource);
    const rewardTitle = cleanText(req.body?.title, 100);
    if (grantSource === "complimentary" && !rewardTitle) {
      return res.status(400).json({ error: "A reward title is required for a complimentary grant." });
    }
    const grantResult = await grantComplimentaryPlusToUser(targetUser.id, days, grantSource);
    const updatedUser = grantResult.user;
    await createModerationAction({ userId: targetUser.id, userEmail: targetUser.email, actionType: grantSource === "complimentary" ? "complimentary_plus" : "robux_purchase_plus", note, expiresAt: grantResult.expiresAt, adminUserId: adminUser.id, adminEmail: adminUser.email });
    const reward = createMemberReward({ userId: targetUser.id, title: rewardTitle || "RBLXTools Plus", note, rewardType: "plus", amount: grantResult.days, adminUser, presentation: grantSource === "robux" ? "robux_checkout" : "gift", productName: rewardTitle || "RBLXTools Plus · " + grantResult.days + " days" });

    console.log(
      "[ADMIN GRANT PLUS]",
      JSON.stringify({
        adminId: adminUser.id,
        adminEmail: adminUser.email,
        targetId: targetUser.id,
        targetEmail: targetUser.email,
        days: grantResult.days,
        expiresAt: grantResult.expiresAt,
        note: note || "",
        grantedAt: new Date().toISOString(),
      })
    );

    await refreshMembershipStateForConnectedUser(updatedUser || targetUser);
    emitToUserInRoom(defaultChatRoom, targetUser.id, "member-reward-ready", reward);
    emitModerationLog(defaultChatRoom, communityActorName(targetUser) + " received " + grantResult.days + " days of " + (grantSource === "complimentary" ? "complimentary" : "Robux purchase") + " Plus.");
    return res.json({
      ok: true,
      message: (grantSource === "complimentary" ? "Complimentary" : "Robux purchase") + " Plus granted for " + grantResult.days + " days.",
      member: await buildResolvedPublicUser(updatedUser || targetUser),
      days: grantResult.days,
      expiresAt: grantResult.expiresAt,
      grantedBy: {
        id: adminUser.id,
        email: adminUser.email,
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not grant Plus access.",
    });
  }
});

app.post("/admin/remove-plus", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    const note = cleanText(req.body?.note, 160);

    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }
    if (isProMember(targetUser)) {
      return res.status(409).json({ error: "This member has Pro. The Plus removal action cannot downgrade a Pro plan." });
    }

    const updatedUser = await removePlusFromUser(targetUser.id);

    console.log(
      "[ADMIN REMOVE PLUS]",
      JSON.stringify({
        adminId: adminUser.id,
        adminEmail: adminUser.email,
        targetId: targetUser.id,
        targetEmail: targetUser.email,
        note: note || "",
        removedAt: new Date().toISOString(),
      })
    );

    await refreshMembershipStateForConnectedUser(updatedUser || targetUser);
    emitModerationLog(defaultChatRoom, "Plus access was removed from " + communityActorName(targetUser) + ".");
    return res.json({
      ok: true,
      message: "Plus access removed successfully.",
      member: await buildResolvedPublicUser(updatedUser || targetUser),
      removedBy: {
        id: adminUser.id,
        email: adminUser.email,
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not remove Plus access.",
    });
  }
});

app.post("/admin/remove-complimentary-membership-days", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    const plan = normalizeMembershipPlan(req.body?.plan);
    const note = cleanText(req.body?.note, 160);
    const days = Number.parseInt(String(req.body?.days || "0"), 10);
    if (!targetIdentifier) return res.status(400).json({ error: "A user ID or email is required." });
    if (!note) return res.status(400).json({ error: "A staff note is required before days can be removed." });
    if (plan !== "plus" && plan !== "pro") return res.status(400).json({ error: "Choose Plus or Pro." });

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) return res.status(404).json({ error: "No member was found for that ID or email." });
    const adjustment = await removeComplimentaryMembershipDays(targetUser.id, plan, days);
    await createModerationAction({
      userId: targetUser.id,
      userEmail: targetUser.email,
      actionType: "complimentary_" + plan + "_days_removed",
      note,
      expiresAt: adjustment.expiresAt,
      adminUserId: adminUser.id,
      adminEmail: adminUser.email,
    });
    await refreshMembershipStateForConnectedUser(adjustment.user || targetUser);
    emitModerationLog(defaultChatRoom, adjustment.removedDays + " timed " + (plan === "pro" ? "Pro" : "Plus") + " day(s) were removed from " + communityActorName(targetUser) + ".");
    return res.json({
      ok: true,
      message: adjustment.removedDays + " " + (plan === "pro" ? "Pro" : "Plus") + " day(s) removed. " + adjustment.remainingDays + " timed day(s) remain.",
      member: await buildResolvedPublicUser(adjustment.user || targetUser),
      removedDays: adjustment.removedDays,
      remainingDays: adjustment.remainingDays,
      expiresAt: adjustment.expiresAt,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not remove membership days." });
  }
});

app.post("/admin/stripe-plus-action", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    requireOwnerStripePin(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    const note = cleanText(req.body?.note, 160);
    const action = String(req.body?.action || "").trim().toLowerCase();
    const days = Number.parseInt(String(req.body?.days || "0"), 10);
    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }
    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }
    const updatedUser = await performStripeAdminAction(targetUser, action, { days, note });
    console.log(
      "[ADMIN STRIPE ACTION]",
      JSON.stringify({
        adminId: adminUser.id,
        adminEmail: adminUser.email,
        targetId: targetUser.id,
        targetEmail: targetUser.email,
        action,
        days: Number.isFinite(days) ? days : null,
        note: note || "",
        actedAt: new Date().toISOString(),
      })
    );
    await refreshMembershipStateForConnectedUser(updatedUser || targetUser);
      const messageMap = {
        add_days: "Stripe subscription extension attempted and synced.",
        remove_plus: "Stripe subscription canceled and Plus removed from the account.",
      };
    return res.json({
      ok: true,
      message: messageMap[action] || "Stripe action completed successfully.",
      member: await buildResolvedPublicUser(updatedUser || targetUser),
      action,
      actedBy: {
        id: adminUser.id,
        email: adminUser.email,
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not complete the Stripe action.",
    });
  }
});

app.get("/admin/member-management/:identifier", async (req, res) => {
  try {
    await requireAdminUser(req);
    let identifier = String(req.params.identifier || "");
    if (identifier.startsWith("anonymous-")) {
      identifier = Object.keys(readCommunityProfiles()).find(id => anonymousMemberAlias(id) === identifier) || "";
    }
    const user = identifier ? await getAuthUserById(identifier) : null;
    if (!user) return res.status(404).json({ error: "This account was not found." });
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ ok: true, member: { id: user.id, displayName: getVerifiedMemberDisplayName(user, readCommunityProfiles()[user.id]?.displayName), email: user.email, isAdmin: isAdminUser(user) } });
  } catch (error) { return res.status(error.statusCode || 500).json({ error: error.message }); }
});

app.post("/admin/site-blacklist", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    const note = cleanText(req.body?.note, 160);
    const reason = cleanText(req.body?.reason, 280);
    if (!reason) return res.status(400).json({ error: "Enter the reason for the website ban." });

    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }

    if (isAdminUser(targetUser)) return res.status(403).json({ error: "Administrator accounts cannot be banned here." });
    await createModerationAction({
      userId: targetUser.id,
      userEmail: normalizeEmail(targetUser.email),
      actionType: "site_blacklist_account",
      reason,
      note,
      adminUserId: adminUser.id,
      adminEmail: adminUser.email,
    });

    websiteBanChecks.delete(String(targetUser.id));
    const deviceLinks = await getDeviceLinksForUser(targetUser.id);
    const uniqueDeviceIds = Array.from(new Set(deviceLinks.map((row) => String(row.device_id || "").trim()).filter(Boolean)));
    await Promise.all(uniqueDeviceIds.map((deviceId) => createModerationAction({
      userId: targetUser.id,
      userEmail: normalizeEmail(targetUser.email),
      deviceId,
      actionType: "site_blacklist_device",
      reason,
      note,
      adminUserId: adminUser.id,
      adminEmail: adminUser.email,
    }).catch(() => null)));

    websiteBanChecks.delete(String(targetUser.id));
    const moderation = await summarizeModerationForTarget(targetUser);
    await refreshModerationStateForConnectedUser(targetUser);
    emitModerationLog(defaultChatRoom, communityActorName(targetUser) + " was blocked from the website.");
    return res.json({
      ok: true,
      message: "Website blacklist applied.",
      member: buildPublicUser(targetUser),
      moderation,
      deviceCount: uniqueDeviceIds.length,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not apply the website blacklist.",
    });
  }
});

app.post("/admin/clear-site-blacklist", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();

    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }

    websiteBanChecks.delete(String(targetUser.id));
    const clearedAccount = await clearModerationActionsForTarget("site_blacklist_account", targetUser);
    const clearedDevices = await clearModerationActionsForTarget("site_blacklist_device", targetUser, { includeDevices: true });
    websiteBanChecks.delete(String(targetUser.id));
    const moderation = await summarizeModerationForTarget(targetUser);
    await refreshModerationStateForConnectedUser(targetUser);
    emitModerationLog(defaultChatRoom, "Website block cleared for " + communityActorName(targetUser) + ".");

    return res.json({
      ok: true,
      message: "Website blacklist removed.",
      member: buildPublicUser(targetUser),
      moderation,
      clearedCount: clearedAccount + clearedDevices,
      clearedBy: {
        id: adminUser.id,
        email: adminUser.email,
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not clear the website blacklist.",
    });
  }
});

app.post("/admin/chat-timeout", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    const note = cleanText(req.body?.note, 160);
    const reason = cleanText(req.body?.reason || "Chat timed out by moderation.", 280);
    const days = Math.max(0, Number.parseInt(String(req.body?.days || "0"), 10) || 0);
    const hours = Math.max(0, Number.parseInt(String(req.body?.hours || "0"), 10) || 0);
    const minutes = Math.max(0, Number.parseInt(String(req.body?.minutes || "0"), 10) || 0);
    const durationSeconds = Math.min(MAX_CHAT_TIMEOUT_SECONDS, (days * 24 * 60 * 60) + (hours * 60 * 60) + (minutes * 60));

    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    if (!durationSeconds) {
      return res.status(400).json({ error: "Set at least one minute, hour, or day for the timeout." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }

    if (isAdminUser(targetUser)) return res.status(403).json({ error: "Administrator accounts cannot be timed out here." });
    await clearModerationActionsForTarget("chat_timeout", targetUser);
    const expiresAt = new Date(Date.now() + durationSeconds * 1000).toISOString();
    await createModerationAction({
      userId: targetUser.id,
      userEmail: normalizeEmail(targetUser.email),
      actionType: "chat_timeout",
      reason,
      note,
      expiresAt,
      adminUserId: adminUser.id,
      adminEmail: adminUser.email,
    });

    const moderation = await summarizeModerationForTarget(targetUser);
    updateRecentMessagesForUser(defaultChatRoom, targetUser.id, (message) => ({
      ...message,
      moderationChatBanned: false,
      moderationTimeoutUntil: moderation.chatTimeoutUntil || null,
      moderationTimeoutReason: reason,
    }));
    await refreshModerationStateForConnectedUser(targetUser);
    emitModerationLog(
      defaultChatRoom,
      communityActorName(targetUser) + " was timed out for " + formatDurationLabel(durationSeconds) + "."
    );
    return res.json({
      ok: true,
      message: "Chat timeout applied.",
      member: buildPublicUser(targetUser),
      moderation,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not apply the chat timeout.",
    });
  }
});

app.post("/admin/clear-chat-timeout", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }

    const clearedCount = await clearModerationActionsForTarget("chat_timeout", targetUser);
    const moderation = await summarizeModerationForTarget(targetUser);
    updateRecentMessagesForUser(defaultChatRoom, targetUser.id, (message) => ({
      ...message,
      moderationTimeoutUntil: null,
      moderationTimeoutReason: "",
    }));
    await refreshModerationStateForConnectedUser(targetUser);
    emitModerationLog(defaultChatRoom, "Chat timeout cleared for " + communityActorName(targetUser) + ".");
    return res.json({
      ok: true,
      message: "Chat timeout cleared.",
      member: buildPublicUser(targetUser),
      moderation,
      clearedCount,
      clearedBy: {
        id: adminUser.id,
        email: adminUser.email,
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not clear the chat timeout.",
    });
  }
});

app.post("/admin/chat-ban", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    const note = cleanText(req.body?.note, 160);
    const reason = cleanText(req.body?.reason || "Chat banned by moderation.", 280);

    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }

    await clearModerationActionsForTarget("chat_ban", targetUser);
    await createModerationAction({
      userId: targetUser.id,
      userEmail: normalizeEmail(targetUser.email),
      actionType: "chat_ban",
      reason,
      note,
      adminUserId: adminUser.id,
      adminEmail: adminUser.email,
    });

    const moderation = await summarizeModerationForTarget(targetUser);
    updateRecentMessagesForUser(defaultChatRoom, targetUser.id, (message) => ({
      ...message,
      moderationChatBanned: true,
    }));
    await refreshModerationStateForConnectedUser(targetUser);
    emitModerationLog(defaultChatRoom, communityActorName(targetUser) + " was chat banned.");
    return res.json({
      ok: true,
      message: "Chat ban applied.",
      member: buildPublicUser(targetUser),
      moderation,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not apply the chat ban.",
    });
  }
});

app.post("/admin/clear-chat-ban", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetIdentifier = String(req.body?.userId || req.body?.email || req.body?.target || "").trim();
    if (!targetIdentifier) {
      return res.status(400).json({ error: "A user ID or email is required." });
    }

    const targetUser = await getAuthUserByIdentifier(targetIdentifier);
    if (!targetUser) {
      return res.status(404).json({ error: "No member was found for that ID or email." });
    }

    const clearedCount = await clearModerationActionsForTarget("chat_ban", targetUser);
    const moderation = await summarizeModerationForTarget(targetUser);
    updateRecentMessagesForUser(defaultChatRoom, targetUser.id, (message) => ({
      ...message,
      moderationChatBanned: false,
    }));
    await refreshModerationStateForConnectedUser(targetUser);
    emitModerationLog(defaultChatRoom, "Chat ban cleared for " + communityActorName(targetUser) + ".");
    return res.json({
      ok: true,
      message: "Chat ban cleared.",
      member: buildPublicUser(targetUser),
      moderation,
      clearedCount,
      clearedBy: {
        id: adminUser.id,
        email: adminUser.email,
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not clear the chat ban.",
    });
  }
});

app.post("/admin/create-claim-drop", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const room = cleanText(req.body?.room || defaultChatRoom, 40) || defaultChatRoom;
    const rewardType = ["plus", "pro", "tokens"].includes(String(req.body?.rewardType || "").toLowerCase()) ? String(req.body.rewardType).toLowerCase() : "plus";
    const amountRaw = Number.parseInt(String(req.body?.amount || req.body?.days || DEFAULT_COMPLIMENTARY_PLUS_DAYS), 10);
    const maxClaimsRaw = Number.parseInt(String(req.body?.maxClaims || 1), 10);
    const expiresSecondsRaw = Number.parseInt(String(req.body?.expiresSeconds || 60), 10);

    const amount = Number.isFinite(amountRaw) ? Math.max(1, Math.min(amountRaw, rewardType === "tokens" ? 100000 : MAX_COMPLIMENTARY_PLUS_DAYS)) : DEFAULT_COMPLIMENTARY_PLUS_DAYS;
    const maxClaims = Number.isFinite(maxClaimsRaw) ? Math.max(1, Math.min(maxClaimsRaw, 500)) : 1;
    const expiresSeconds = Number.isFinite(expiresSecondsRaw) ? Math.max(1, Math.min(expiresSecondsRaw, 86400)) : 60;
    const rewardLabel = rewardType === "tokens" ? "AI Tokens" : rewardType === "pro" ? "Pro" : "Plus";
    const title = cleanText(req.body?.title, 60) || "Claim Free " + rewardLabel;
    const expiresAt = new Date(Date.now() + expiresSeconds * 1000).toISOString();
    const adminDisplayName = cleanText(req.body?.displayName || adminUser.email?.split("@")[0] || "Admin", displayNameLength) || "Admin";
    const adminUsername = cleanText(req.body?.username || adminDisplayName, usernameLength) || adminDisplayName;
    const adminAvatarUrl = cleanText(req.body?.avatarUrl, 500);

    const state = getRoomSpecialState(room);
    if (state.claimDropTimeout) {
      clearTimeout(state.claimDropTimeout);
      state.claimDropTimeout = null;
    }
    state.claimDrop = {
      id: randomUUID(),
      title,
      rewardType,
      amount,
      maxClaims,
      expiresAt,
      createdAt: new Date().toISOString(),
      claimedBy: [],
      createdBy: {
        id: adminUser.id,
        email: adminUser.email,
        displayName: adminDisplayName,
        username: adminUsername,
        avatarUrl: adminAvatarUrl,
      },
    };
    await createModerationAction({ actionType: "claim_drop_started", note: title + " · " + amount + " " + rewardLabel, adminUserId: adminUser.id, adminEmail: adminUser.email });
    state.claimDropTimeout = setTimeout(() => {
      finalizeClaimDrop(room, "expired");
    }, expiresSeconds * 1000);

    const message = createChatRoomMessage({
      userId: adminUser.id,
      displayName: adminDisplayName,
      username: adminUsername,
      avatarUrl: adminAvatarUrl,
      isPlus: true,
      isGuest: false,
      plan: "plus",
      favoriteTools: [],
    }, {
      text: adminDisplayName + " started a claimable " + rewardLabel + " drop in chat.",
      specialType: "claimDrop",
      claimDrop: state.claimDrop,
    });

    pushRoomMessage(room, message);
    emitRoomSpecials(room);

    return res.json({
      ok: true,
      message: "Claimable " + rewardLabel + " drop sent into live chat.",
      claimDrop: serializeClaimDrop(state.claimDrop),
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not create the claimable Plus drop.",
    });
  }
});

app.post("/admin/start-chat-rain", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const room = cleanText(req.body?.room || defaultChatRoom, 40) || defaultChatRoom;
    const rewardType = ["plus", "pro", "tokens"].includes(String(req.body?.rewardType || "").toLowerCase()) ? String(req.body.rewardType).toLowerCase() : "plus";
    const amountRaw = Number.parseInt(String(req.body?.amount || req.body?.days || DEFAULT_COMPLIMENTARY_PLUS_DAYS), 10);
    const winnersRaw = Number.parseInt(String(req.body?.winnersCount || 1), 10);
    const durationSecondsRaw = Number.parseInt(String(req.body?.durationSeconds || 300), 10);

    const amount = Number.isFinite(amountRaw) ? Math.max(1, Math.min(amountRaw, rewardType === "tokens" ? 100000 : MAX_COMPLIMENTARY_PLUS_DAYS)) : DEFAULT_COMPLIMENTARY_PLUS_DAYS;
    const winnersCount = Number.isFinite(winnersRaw) ? Math.max(1, Math.min(winnersRaw, 100)) : 1;
    const durationSeconds = Number.isFinite(durationSecondsRaw) ? Math.max(1, Math.min(durationSecondsRaw, 604800)) : 300;
    const rewardLabel = rewardType === "tokens" ? "AI Tokens" : rewardType === "pro" ? "Pro" : "Plus";
    const title = cleanText(req.body?.title, 60) || rewardLabel + " Chat Rain";
    const expiresAt = new Date(Date.now() + durationSeconds * 1000).toISOString();
    const adminDisplayName = cleanText(req.body?.displayName || adminUser.email?.split("@")[0] || "Admin", displayNameLength) || "Admin";
    const adminUsername = cleanText(req.body?.username || adminDisplayName, usernameLength) || adminDisplayName;
    const adminAvatarUrl = cleanText(req.body?.avatarUrl, 500);

    const state = getRoomSpecialState(room);
    if (state.rainTimeout) {
      clearTimeout(state.rainTimeout);
      state.rainTimeout = null;
    }

    state.chatRain = {
      id: randomUUID(),
      title,
      rewardType,
      amount,
      winnersCount,
      expiresAt,
      createdAt: new Date().toISOString(),
      participants: [],
      winners: [],
      ended: false,
      createdBy: {
        id: adminUser.id,
        email: adminUser.email,
        displayName: adminDisplayName,
        username: adminUsername,
        avatarUrl: adminAvatarUrl,
      },
    };
    await createModerationAction({ actionType: "chat_rain_started", note: title + " · " + amount + " " + rewardLabel + " · " + winnersCount + " winner(s)", adminUserId: adminUser.id, adminEmail: adminUser.email });

    state.rainTimeout = setTimeout(() => {
      finalizeChatRain(room, "completed").catch((error) => {
        console.error("Finalize chat rain failed:", error.message);
      });
    }, durationSeconds * 1000);

    emitSpecialAnnouncement(
      room,
      adminDisplayName + " started a live chat rain for " + winnersCount + " " + rewardLabel + " winner" + (winnersCount === 1 ? "" : "s") + "."
    );
    emitRoomSpecials(room);

    return res.json({
      ok: true,
      message: "Chat rain started.",
      chatRain: serializeChatRain(state.chatRain),
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not start the chat rain.",
    });
  }
});

app.get("/store/checkout-saved-coupons", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const sessionId = String(req.query?.session_id || "");
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return res.status(400).json({ error: "A checkout session ID is required." });
    const session = await stripeClient.checkout.sessions.retrieve(sessionId);
    if (String(session.client_reference_id || session.metadata?.appUserId || "") !== String(user.id)) {
      return res.status(403).json({ error: "That checkout does not belong to this account." });
    }

    const customer = typeof session.customer === "string" ? session.customer : "";
    const ledgerQuery = buildTablePath(ACCOUNT_TRANSACTIONS_TABLE,
      `?user_id=eq.${encodeURIComponent(user.id)}&category=eq.coupon&select=note&order=created_at.desc&limit=50`);
    const [rows, customerPromotions, lineItems] = await Promise.all([
      supabaseRequest(ledgerQuery).catch((error) => {
        if (error.statusCode === 404) return [];
        throw error;
      }),
      customer ? stripeClient.promotionCodes.list({ customer, active: true, limit: 100 }) : { data: [] },
      stripeClient.checkout.sessions.listLineItems(session.id, { limit: 1 }),
    ]);
    const saved = new Map(customerPromotions.data.map((promotion) => [normalizeCouponCode(promotion.code), promotion]));
    for (const row of rows) {
      const code = normalizeCouponCode(String(row.note || "").match(/(?:^|;\s*)code ([a-z0-9_-]+)(?:;|$)/i)?.[1]);
      if (code && !saved.has(code)) saved.set(code, null);
    }

    const promotions = await Promise.all([...saved].map(async ([code, entry]) => {
      if (DISCORD_BOT_LICENSE_OFFERS.some((offer) => offer.code === code)) return null;
      const match = entry || (await stripeClient.promotionCodes.list({ code, active: true, limit: 10 })).data.find((promo) =>
        normalizeCouponCode(promo.code) === code && (!promo.customer || promo.customer === customer));
      if (!match) return null;
      const promotion = await loadStripeCheckoutPromotion(match);
      if (DISCORD_BOT_LICENSE_OFFERS.some((offer) => offer.couponId === promotion.coupon?.id)) return null;
      const owner = promotion.coupon?.metadata?.appUserId || match.metadata?.appUserId;
      return isActiveCheckoutPromotion(promotion) && (!owner || String(owner) === String(user.id)) ? promotion : null;
    }));
    const price = lineItems.data[0]?.price;
    const product = price?.product;
    const purchase = {
      priceId: price?.id,
      amount: session.amount_subtotal ?? 0,
      currency: session.currency || "usd",
      product: typeof product === "string" ? product : product?.id,
      customer,
      hasPriorTransaction: false,
    };
    if (customer && promotions.some((entry) => entry?.promotionCode?.restrictions?.first_time_transaction)) {
      const [payments, invoices] = await Promise.all([
        stripeClient.paymentIntents.list({ customer, limit: 1 }),
        stripeClient.invoices.list({ customer, limit: 100 }),
      ]);
      purchase.hasPriorTransaction = payments.data.length > 0 || invoices.data.some((invoice) => invoice.status !== "void");
    }
    return res.json({
      coupons: promotions.filter(Boolean).map((promotion) => ({
        code: promotion.promotionCode.code,
        eligible: getCheckoutPromotionDiscount(promotion, user, purchase) > 0,
      })),
    });
  } catch (error) {
    console.error("Could not load saved checkout coupons:", error.message);
    return res.status(error.statusCode || 500).json({ error: "Saved coupons could not be loaded." });
  }
});

app.get("/coupon-status", async (req, res) => {
  try {
    const code = normalizeCouponCode(req.query.code);

    if (!code) {
      return res.status(400).json({ error: "Coupon code is required." });
    }

    const promotionCode = await getPromotionCodeByCode(code);

    if (!promotionCode) {
      return res.status(404).json({ error: "Coupon code was not found." });
    }

    res.setHeader("Cache-Control", "no-store");
    return res.json(buildCouponStatusPayload(promotionCode));
  } catch (error) {
    console.error("GET /coupon-status failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not load coupon status.",
    });
  }
});

app.get("/store/ai-token-packages", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req).catch(() => null);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ ok: true, packages: getPublicAITokenPackages(user) });
  } catch (error) {
    return res.status(error.statusCode || 403).json({ error: error.message || "Log in to view AI token packages." });
  }
});

app.get("/member-rewards/pending", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ ok: true, rewards: getPendingMemberRewards(user.id) });
  } catch (error) {
    return res.status(error.statusCode || 403).json({ error: error.message || "Log in to view rewards." });
  }
});

app.post("/member-rewards/claim", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const reward = claimMemberReward(user.id, req.body?.rewardId);
    return res.json({ ok: true, reward });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not claim this reward." });
  }
});

app.post("/admin/grant-pro", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetUser = await getAuthUserByIdentifier(req.body?.userId);
    const note = cleanText(req.body?.note, 500);
    const days = Math.max(1, Math.min(Number.parseInt(req.body?.days, 10) || DEFAULT_COMPLIMENTARY_PLUS_DAYS, MAX_COMPLIMENTARY_PLUS_DAYS));
    if (!targetUser) return res.status(404).json({ error: "No member account was found for that Pro grant." });
    if (!note) return res.status(400).json({ error: "A note is required before Pro access can be granted." });
    const grantSource = normalizeMembershipGrantSource(req.body?.grantSource);
    const rewardTitle = cleanText(req.body?.title, 100);
    if (grantSource === "complimentary" && !rewardTitle) return res.status(400).json({ error: "A reward title is required for a complimentary grant." });
    const grantResult = await grantComplimentaryProToUser(targetUser.id, days, grantSource);
    await createModerationAction({ userId: targetUser.id, userEmail: targetUser.email, actionType: grantSource === "complimentary" ? "complimentary_pro" : "robux_purchase_pro", note, expiresAt: grantResult.expiresAt, adminUserId: adminUser.id, adminEmail: adminUser.email });
    const reward = createMemberReward({ userId: targetUser.id, title: rewardTitle || "RBLXTools Pro", note, rewardType: "pro", amount: grantResult.days, adminUser, presentation: grantSource === "robux" ? "robux_checkout" : "gift", productName: rewardTitle || "RBLXTools Pro · " + grantResult.days + " days" });
    await refreshMembershipStateForConnectedUser(grantResult.user);
    emitToUserInRoom(defaultChatRoom, targetUser.id, "member-reward-ready", reward);
    emitModerationLog(defaultChatRoom, communityActorName(targetUser) + " received " + grantResult.days + " days of " + (grantSource === "complimentary" ? "complimentary" : "Robux purchase") + " Pro.");
    return res.json({ ok: true, message: (grantSource === "complimentary" ? "Complimentary" : "Robux purchase") + " Pro granted for " + grantResult.days + " days.", member: buildPublicUser(grantResult.user), days: grantResult.days, expiresAt: grantResult.expiresAt, grantedBy: { id: adminUser.id, email: adminUser.email } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not grant Pro access." });
  }
});

app.post("/admin/grant-ai-tokens", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetUser = await getAuthUserByIdentifier(req.body?.userId);
    const note = cleanText(req.body?.note, 500);
    if (!targetUser) return res.status(404).json({ error: "No member account was found for that token grant." });
    if (!note) return res.status(400).json({ error: "A note is required before AI tokens can be granted." });
    const grantResult = await grantAITokensToUser(targetUser.id, req.body?.amount);
    await createModerationAction({ userId: targetUser.id, userEmail: targetUser.email, actionType: "ai_token_grant", reason: String(grantResult.amount), note, adminUserId: adminUser.id, adminEmail: adminUser.email });
    const reward = createMemberReward({ userId: targetUser.id, title: req.body?.title, note, rewardType: "tokens", amount: grantResult.amount, adminUser });
    emitToUserInRoom(defaultChatRoom, targetUser.id, "member-reward-ready", reward);
    emitModerationLog(defaultChatRoom, communityActorName(targetUser) + " received " + grantResult.amount + " AI tokens.");
    return res.json({ ok: true, message: grantResult.amount + " AI tokens granted.", member: buildPublicUser(grantResult.user), amount: grantResult.amount, grantedBy: { id: adminUser.id, email: adminUser.email } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not grant AI tokens." });
  }
});

app.post("/admin/grant-discord-bot-access", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetUser = await getAuthUserByIdentifier(req.body?.userId);
    const note = cleanText(req.body?.note, 500);
    const grantType = String(req.body?.grantType || "").trim().toLowerCase();
    if (!targetUser) return res.status(404).json({ error: "No member account was found for that bot grant." });
    if (!note) return res.status(400).json({ error: "A staff note is required before bot access can be granted." });
    if (!["unlimited", "uses"].includes(grantType)) return res.status(400).json({ error: "Choose Unlimited Uses or Pay by usage." });

    // This is an admin-only complimentary entitlement. Stripe remains the sole customer purchase path.
    const result = grantType === "unlimited"
      ? await grantComplimentaryUnlimited(targetUser.id)
      : await grantComplimentaryUses({ appUserId: targetUser.id, uses: req.body?.uses });
    const amount = grantType === "unlimited" ? "Unlimited Uses" : `${Number.parseInt(req.body?.uses, 10)} uses`;
    await createModerationAction({ userId: targetUser.id, userEmail: targetUser.email, actionType: grantType === "unlimited" ? "discord_bot_unlimited_grant" : "discord_bot_uses_grant", reason: amount, note, adminUserId: adminUser.id, adminEmail: adminUser.email });
    emitModerationLog(defaultChatRoom, communityActorName(targetUser) + " received complimentary Discord Bot " + amount + ".");
    return res.json({ ok: true, message: grantType === "unlimited" ? "Complimentary Unlimited Uses granted." : "Complimentary Pay by usage credited: " + result + " total uses.", member: buildPublicUser(targetUser), totalUses: grantType === "uses" ? result : null });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not grant Discord Bot access." });
  }
});

app.get("/admin/discord-bot-licenses", async (req, res) => {
  try {
    await requireAdminUser(req);
    const licenses = await listDiscordBotLicenses();
    const rows = await Promise.all(licenses.map(async (license) => {
      const member = await getAuthUserById(license.appUserId).catch(() => null);
      return { ...license, member: member ? { id: member.id, email: member.email, username: member.username || member.user_metadata?.username || "Member" } : null };
    }));
    return res.json({ ok: true, licenses: rows });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load Discord Bot licenses." });
  }
});

app.post("/admin/discord-bot-licenses", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const targetUser = await getAuthUserByIdentifier(req.body?.userId);
    const plan = String(req.body?.plan || "").trim().toLowerCase();
    const note = cleanText(req.body?.note, 500);
    if (!targetUser) return res.status(404).json({ error: "No member account was found for that license." });
    if (!note) return res.status(400).json({ error: "A staff note is required before generating a license." });
    if (!["weekly", "monthly", "annual"].includes(plan)) return res.status(400).json({ error: "Choose a 7-day, 30-day, or yearly license." });
    const license = await grantAdminDiscordBotLicense({ appUserId: targetUser.id, plan, issuedBy: adminUser.email || adminUser.id });
    await createModerationAction({ userId: targetUser.id, userEmail: targetUser.email, actionType: "discord_bot_admin_license", reason: license.code, note, expiresAt: license.expiresAt, adminUserId: adminUser.id, adminEmail: adminUser.email });
    return res.json({ ok: true, message: "Discord Bot license generated.", license: { ...license, active: true }, member: buildPublicUser(targetUser) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not generate Discord Bot license." });
  }
});

app.post("/admin/discord-bot-licenses/:code/expire", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const license = await expireDiscordBotLicense(req.params.code);
    const targetUser = await getAuthUserById(license.appUserId).catch(() => null);
    await createModerationAction({ userId: license.appUserId, userEmail: targetUser?.email || "", actionType: "discord_bot_license_expired", reason: license.code, note: cleanText(req.body?.note, 500) || "Expired by admin", adminUserId: adminUser.id, adminEmail: adminUser.email });
    return res.json({ ok: true, message: "License expired.", license: { ...license, active: false } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not expire Discord Bot license." });
  }
});

app.get("/admin/staff-notes", async (req, res) => {
  try {
    await requireAdminUser(req);
    const rows = await supabaseRequest(buildTablePath(MODERATION_ACTIONS_TABLE, "?note=not.is.null&order=created_at.desc&limit=100&select=action_type,note,admin_email,user_email,created_at"));
    return res.json({ ok: true, notes: Array.isArray(rows) ? rows : [] });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load staff notes." });
  }
});

app.get("/admin/tool-runtime-errors", async (req, res) => {
  try {
    await requireAdminUser(req);
    const state = readJsonFile(TOOL_RUNTIME_ERROR_PATH, { entries: [] });
    const entries = Array.isArray(state.entries) ? state.entries.slice(-150).reverse() : [];
    return res.json({ ok: true, entries, robloxCredentialConfigured: Boolean(ROBLOSECURITY) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load tool runtime errors." });
  }
});

app.post("/admin/tool-runtime-errors/clear", async (req, res) => {
  try {
    await requireAdminUser(req);
    writeJsonFile(TOOL_RUNTIME_ERROR_PATH, { entries: [] });
    return res.json({ ok: true, message: "Tool runtime errors cleared." });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not clear tool runtime errors." });
  }
});

app.post("/store/create-ai-token-checkout", async (req, res) => {
  try {
    assertStripePortalConfigured();
    if (wantsEmbeddedCheckout(req)) assertStripeEmbeddedCheckoutConfigured();
    const user = await requireAuthenticatedUser(req);
    const packageDefinition = getAITokenPackage(req.body?.packageKey);
    if (!packageDefinition) {
      return res.status(400).json({ error: "Choose a valid AI token package." });
    }
    if (!packageDefinition.productId) {
      return res.status(503).json({ error: "This AI token package is not configured yet." });
    }

    const customerParams = await getStripeCheckoutCustomerParams(user);
    const priceId = await resolveAITokenPackagePrice(packageDefinition);
    const referralCode = normalizeReferralCode(req.body?.referralCode);
    const promotionOptions = await getStripeCheckoutDiscountOptions(req, user, priceId, undefined, customerParams.customer);
    const checkoutSession = await stripeClient.checkout.sessions.create({
      mode: "payment",
      ...customerParams,
      line_items: [{ price: priceId, quantity: 1 }],
      ...buildCheckoutReturnOptions(req, getSafeAiTokenStoreSuccessUrl(), getSafeAiTokenStoreCancelUrl()),
      ...promotionOptions,
      client_reference_id: user.id,
      metadata: {
        appUserId: user.id,
        aiTokenPackage: packageDefinition.key,
        aiTokenQuantity: String(packageDefinition.tokens),
        aiTokenBonus: String(Math.max(0, Number(packageDefinition.bonusTokens) || 0)),
        referralCode,
      },
    });

    await recordReferralCheckoutStarted(checkoutSession);
    assertStripePromotionDiscount(req, checkoutSession);
    return res.json(buildCheckoutSessionResponse(checkoutSession, promotionOptions.promotion));
  } catch (error) {
    console.error("POST /store/create-ai-token-checkout failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not create the AI token checkout session.",
    });
  }
});

app.post("/store/confirm-ai-token-checkout", async (req, res) => {
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const sessionId = String(req.body?.sessionId || "").trim();
    if (!sessionId) return res.status(400).json({ error: "A checkout session ID is required." });

    const session = await stripeClient.checkout.sessions.retrieve(sessionId);
    const sessionCustomerId = typeof session?.customer === "string"
      ? session.customer
      : String(session?.customer?.id || "").trim();
    const belongsToUser = Boolean(
      (user.stripe_customer_id && sessionCustomerId && sessionCustomerId === user.stripe_customer_id) ||
      String(session?.client_reference_id || "") === String(user.id || "") ||
      String(session?.metadata?.appUserId || "") === String(user.id || "")
    );
    if (!belongsToUser) return res.status(403).json({ error: "That checkout session does not belong to this account." });
    if (session?.mode !== "payment" || !session?.metadata?.aiTokenQuantity) {
      return res.status(400).json({ error: "That checkout session is not an AI token purchase." });
    }
    if (!isCompletedOneTimeCheckout(session)) {
      return res.json({ ok: true, pending: true, paymentStatus: session?.payment_status || "pending" });
    }

    await grantAITokensFromStripeCheckout(session);
    await recordStripeCheckoutPurchase(session);
    await recordVerifiedRewardsPurchase(session);
    const refreshedUser = await getAuthUserById(user.id);
    return res.json({
      ok: true,
      pending: false,
      creditedTokens: (Number.parseInt(session.metadata.aiTokenQuantity, 10) || 0) + (Number.parseInt(session.metadata.aiTokenBonus, 10) || 0),
      tokenBalance: getAITokenBalance(refreshedUser || user),
    });
  } catch (error) {
    console.error("POST /store/confirm-ai-token-checkout failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not confirm the AI token purchase." });
  }
});

app.get("/store/discord-bot-unlimited-status", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const subscription = await getUnlimitedSubscription(user.id);
    return res.json({
      ok: true,
      configured: Boolean(STRIPE_DISCORD_BOT_UNLIMITED_PRICE_IDS.size),
      active: isUnlimitedActive(subscription),
      unclaimedUses: await getPurchasedUses(user.id),
      status: subscription?.status || "none",
      currentPeriodEndAt: subscription?.currentPeriodEndAt || null,
      cancelAtPeriodEnd: Boolean(subscription?.cancelAtPeriodEnd),
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the Discord bot subscription." });
  }
});

app.get("/discord-bot/profile", (_req, res) => {
  const botId = /^\d+$/.test(DISCORD_TOOLS_BOT_CLIENT_ID) ? DISCORD_TOOLS_BOT_CLIENT_ID : "";
  const inviteUrl = botId
    ? `https://discord.com/oauth2/authorize?client_id=${botId}&scope=bot%20applications.commands&permissions=35856`
    : "";
  return res.json({
    ok: true,
    id: botId,
    name: "RBLXTools Bot",
    username: "RBLXTools Bot",
    avatarUrl: "/assets/rblxtools-logo.png",
    inviteUrl,
    profileUrl: botId ? `https://discord.com/users/${botId}` : "",
  });
});

async function requireDiscordBotDashboardAdmin(req) {
  const user = await requireAuthenticatedUser(req);
  if (!isAdminUser(user)) {
    const error = new Error("The Discord Bot dashboard is available to administrators only.");
    error.statusCode = 403;
    throw error;
  }
  return user;
}

app.get("/discord-bot/dashboard", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const user = await requireAuthenticatedUser(req);
    const dashboard = applyDashboardAdminAccess(await getBotDashboard(user.id), user);
    const membership = dashboard.access ? await resolveMembershipSnapshot(user) : null;
    dashboard.paidCommandPlans = PAID_BOT_COMMAND_PLANS;
    dashboard.shareablePaidCommands = Object.keys(PAID_BOT_COMMAND_PLANS).filter((name) =>
      meetsDiscordCommandPlan(membership, PAID_BOT_COMMAND_PLANS[name]));
    dashboard.discordLinked = Boolean(await getDiscordLinkByAppUserId(user.id));
    const inviteUrl = /^\d+$/.test(DISCORD_TOOLS_BOT_CLIENT_ID)
      ? `https://discord.com/oauth2/authorize?client_id=${DISCORD_TOOLS_BOT_CLIENT_ID}&scope=bot%20applications.commands&permissions=35856`
      : null;
    return res.json({ ok: true, dashboard, inviteUrl });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the RBLXTools Bot dashboard." });
  }
});

app.get("/account-overview/preference", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    return res.json({ ok: true, ...(await getAccountOverviewPreference(user.id)) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the account preference." });
  }
});

app.post("/account-overview/preference", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    return res.json({ ok: true, ...(await setAccountOverviewPreference({ appUserId: user.id, selectedTab: req.body?.selectedTab })) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save the account preference." });
  }
});

app.post("/discord-bot/dashboard/claim-code", async (req, res) => {
  try {
    const user = await requireDiscordBotDashboardAdmin(req);
    return res.json({ ok: true, ...(await createServerClaimCode(user.id)) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not create a server claim code." });
  }
});

app.post("/discord-bot/dashboard/server-settings", async (req, res) => {
  try {
    const user = await requireDiscordBotDashboardAdmin(req);
    const dashboard = applyDashboardAdminAccess(await updateServerSettings({ appUserId: user.id, guildId: req.body?.guildId, perUserLimit: req.body?.perUserLimit, userLimitEnabled: req.body?.userLimitEnabled, userLimitPeriod: req.body?.userLimitPeriod, userLimitStackingEnabled: req.body?.userLimitStackingEnabled, roleDailyLimits: req.body?.roleDailyLimits, roleDailyLimitsEnabled: req.body?.roleDailyLimitsEnabled, roleLimitPeriod: req.body?.roleLimitPeriod }), user);
    return res.json({ ok: true, dashboard });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save Discord server settings." });
  }
});

app.patch("/discord-bot/dashboard/commands/:command", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const enabled = req.body?.enabled;
    const commandName = req.params.command;
    const membership = enabled === true && getDiscordCommandRequiredPlan(commandName) ? await resolveMembershipSnapshot(user) : null;
    const command = await setServerCommandEnabled({
      appUserId: user.id, guildId: req.body?.guildId, command: commandName, enabled, membership,
    });
    return res.json({ ok: true, ...command });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this Discord command." });
  }
});

app.post("/discord-bot/dashboard/server-controls", async (req, res) => {
  try { const user = await requireDiscordBotDashboardAdmin(req); return res.json({ ok: true, dashboard: applyDashboardAdminAccess(await updateServerControls({ appUserId: user.id, guildId: req.body?.guildId, paused: req.body?.paused, blockedCommands: req.body?.blockedCommands, alertsEnabled: req.body?.alertsEnabled, alertThresholds: req.body?.alertThresholds, alertChannelId: req.body?.alertChannelId }), user) }); }
  catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not save bot controls." }); }
});

app.post("/discord-bot/dashboard/reset-member", async (req, res) => {
  try { const user = await requireDiscordBotDashboardAdmin(req); return res.json({ ok: true, dashboard: await resetMemberDailyUse({ appUserId: user.id, guildId: req.body?.guildId, discordUserId: req.body?.discordUserId }) }); }
  catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not reset member usage." }); }
});

app.post("/discord-bot/dashboard/unclaim-server", async (req, res) => {
  try { const user = await requireDiscordBotDashboardAdmin(req); return res.json({ ok: true, dashboard: await unclaimServer({ appUserId: user.id, guildId: req.body?.guildId }) }); }
  catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not unclaim this server." }); }
});

app.post("/discord-bot/service/claim-server", async (req, res) => {
  try {
    const identity = await requireDiscordToolsServiceIdentity(req);
    const dashboard = await claimDiscordServer({ code: req.body?.code, appUserId: identity.appUserId, guildId: req.body?.guildId, guildName: req.body?.guildName, alertChannels: req.body?.alertChannels });
    return res.json({ ok: true, dashboard });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not claim this Discord server." });
  }
});

app.post("/discord-bot/service/sync-alert-channels", async (req, res) => {
  try {
    requireDiscordToolsServiceSecret(req);
    await syncDiscordServerChannels({ guildId: req.body?.guildId, alertChannels: req.body?.alertChannels });
    return res.json({ ok: true });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not sync Discord channels." });
  }
});

app.post("/discord-bot/service/consume-use", async (req, res) => {
  try {
    await requireDiscordToolsServiceIdentity(req);
    const usage = await consumeDiscordServerUse({ guildId: req.body?.guildId, discordUserId: req.get("X-RBLXTools-Discord-User-Id"), discordRoleIds: req.body?.discordRoleIds, commandName: req.body?.commandName });
    return res.json({ ok: true, usage });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not use this Discord server entitlement." });
  }
});

app.post("/discord-bot/service/command-policy", async (req, res) => {
  try {
    if (getDiscordCommandRequiredPlan(req.body?.commandName)) {
      await requireDiscordPaidCommandAccess(req, req.body.commandName);
      return res.json({ ok: true, blocked: false });
    }
    await requireDiscordToolsServiceIdentity(req);
    return res.json({ ok: true, ...(await getDiscordServerCommandPolicy({ guildId: req.body?.guildId, commandName: req.body?.commandName })) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not check this server command." });
  }
});

app.post("/discord-bot/service/usage-summary", async (req, res) => {
  try {
    await requireDiscordToolsServiceIdentity(req);
    return res.json({ ok: true, usage: await getDiscordServerUsageSummary({ guildId: req.body?.guildId, discordUserId: req.get("X-RBLXTools-Discord-User-Id"), discordRoleIds: req.body?.discordRoleIds }) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not check this server's usage." });
  }
});

app.post("/discord-bot/service/usage-counter", async (req, res) => {
  try {
    await requireDiscordToolsServiceIdentity(req);
    return res.json({ ok: true, dashboard: await setDiscordServerUsageCounter({ guildId: req.body?.guildId, channelId: req.body?.channelId }) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not configure the usage counter." });
  }
});

async function createDiscordBotUseCheckout(req, res) {
  try {
    assertStripePortalConfigured();
    if (wantsEmbeddedCheckout(req)) assertStripeEmbeddedCheckoutConfigured();
    const user = await requireAuthenticatedUser(req);
    const uses = Number.parseInt(req.body?.uses, 10);
    if (!Number.isFinite(uses) || uses < 5 || uses > 50000 || uses % 5 !== 0) {
      return res.status(400).json({ error: "Choose between 5 and 50,000 uses in 5-use steps." });
    }
    const customerParams = await getStripeCheckoutCustomerParams(user);
    const checkoutCents = Math.max(1, Math.round(uses / 5));
    const referralCode = normalizeReferralCode(req.body?.referralCode);
    const promotionOptions = await getStripeCheckoutDiscountOptions(req, user, null, checkoutCents, customerParams.customer);
    const checkoutSession = await stripeClient.checkout.sessions.create({
      mode: "payment",
      ...customerParams,
      line_items: [{
        price_data: {
          currency: "usd",
          unit_amount: checkoutCents,
          product_data: { name: `RBLXTools Discord Bot - ${uses.toLocaleString("en-US")} Uses`, description: "Shared Discord server bot uses. Claim to one server after purchase." },
        },
        quantity: 1,
      }],
      ...buildCheckoutReturnOptions(req, `${getSanitizedAppBaseUrl()}/discord-bot?checkout=uses_success&session_id={CHECKOUT_SESSION_ID}`, getSafeDiscordBotStoreCancelUrl()),
      ...promotionOptions,
      client_reference_id: user.id,
      metadata: { appUserId: user.id, productType: "discord_bot_uses", discordBotUses: String(uses), referralCode },
    });
    await recordReferralCheckoutStarted(checkoutSession);
    assertStripePromotionDiscount(req, checkoutSession);
    return res.json(buildCheckoutSessionResponse(checkoutSession, promotionOptions.promotion));
  } catch (error) {
    console.error("POST /store/create-discord-bot-use-checkout failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not create the Discord bot use checkout." });
  }
}

app.post("/store/create-discord-bot-use-checkout", createDiscordBotUseCheckout);

app.post("/store/confirm-discord-bot-use-checkout", async (req, res) => {
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const sessionId = String(req.body?.sessionId || "").trim();
    const session = await stripeClient.checkout.sessions.retrieve(sessionId);
    if (String(session?.metadata?.appUserId || "") !== user.id || session?.mode !== "payment" || session?.metadata?.productType !== "discord_bot_uses") {
      return res.status(403).json({ error: "That checkout session does not belong to this account." });
    }
    if (session.payment_status !== "paid") return res.status(409).json({ error: "Stripe is still confirming this payment. Refresh in a moment." });
    const unclaimedUses = await grantPurchasedUses(session);
    await recordStripeCheckoutPurchase(session);
    return res.json({ ok: true, unclaimedUses, creditedUses: Number.parseInt(session.metadata.discordBotUses, 10) || 0 });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not confirm the Discord bot use purchase." });
  }
});

const DISCORD_BOT_LICENSE_PLANS = {
  week: { key: "weekly", interval: "week", amount: 125, days: 7, priceId: "price_1Ul13xGrZOEMBkuumpb4tmai" },
  month: { key: "monthly", interval: "month", amount: 500, days: 30, priceId: "price_1Ul15kGrZOEMBkuugAY6kguf", offer: {
    automatic: false, code: "2OFF30D", couponId: "5W2KXHEY", promotionId: "promo_1Ul2gKGrZOEMBkuubC0k4Kqt", amountOff: 200,
  } },
  year: { key: "annual", interval: "year", amount: 6000, days: 365, priceId: "price_1Ul17MGrZOEMBkuulo7KbXpv", offer: {
    code: "50OFF1YR", couponId: "v3NTXMQ6", promotionId: "promo_1Ul2f2GrZOEMBkuuPSec6k0u", percentOff: 50,
  } },
  lifetime: { key: "lifetime", days: 0, amount: 9999 },
};

const DISCORD_BOT_LICENSE_OFFERS = Object.values(DISCORD_BOT_LICENSE_PLANS).flatMap((plan) => plan.offer ? [plan.offer] : []);

function checkoutUsesDiscordBotOffer(session, offer) {
  if (Number(session.total_details?.amount_discount || 0) <= 0) return false;
  if (session.metadata?.discordBotOffer === offer.code) return true;
  const stripeId = (value) => typeof value === "string" ? value : value?.id;
  return (session.discounts || []).some((discount) => stripeId(discount.promotion_code) === offer.promotionId ||
    stripeId(discount.coupon || discount.source?.coupon) === offer.couponId);
}

async function getDiscordBotOfferHistory(user, customer) {
  const redeemed = new Set((await listDiscordBotLicenses()).filter((license) =>
    String(license.appUserId) === String(user.id)).map((license) => license.discordBotOffer).filter(Boolean));
  const sessions = new Map();
  if (!customer) return { redeemed, sessions };
  for await (const session of stripeClient.checkout.sessions.list({ customer, limit: 100 })) {
    if (String(session.metadata?.appUserId || session.client_reference_id || "") !== String(user.id)) continue;
    for (const offer of DISCORD_BOT_LICENSE_OFFERS) {
      if (!checkoutUsesDiscordBotOffer(session, offer)) continue;
      if (session.status === "complete" && session.payment_status === "paid") redeemed.add(offer.code);
      if (!sessions.has(offer.code)) sessions.set(offer.code, []);
      sessions.get(offer.code).push(session);
    }
  }
  return { redeemed, sessions };
}

// Keep public offer data warm outside the page request. No member data is shared.
let annualDisplay = null;
let refreshingAnnual = false;
async function refreshAnnualDisplay() {
  if (refreshingAnnual || !stripeClient) return;
  refreshingAnnual = true;
  const plan = DISCORD_BOT_LICENSE_PLANS.year;
  try {
    const [price, promotion] = await Promise.all([
      getDiscordBotStripePrice(plan),
      stripeClient.promotionCodes.retrieve(plan.offer.promotionId).then(loadStripeCheckoutPromotion),
    ]);
    annualDisplay = { price, promotion, expiresAt: Date.now() + 180000 };
  } catch (error) {
    if (error.statusCode === 404) annualDisplay = null;
    console.warn("Could not refresh annual display offer:", error.message);
  } finally {
    refreshingAnnual = false;
  }
}

async function getDiscordBotOfferQuote(plan, price, user, customer, history) {
  const { offer } = plan;
  if (!offer || !history || history.redeemed.has(offer.code)) return null;
  const previous = history.sessions.get(offer.code) || [];
  for (const session of previous) {
    if (session.status !== "complete" || session.payment_status === "paid") continue;
    const invoiceId = typeof session.invoice === "string" ? session.invoice : session.invoice?.id;
    if (!invoiceId || (await stripeClient.invoices.retrieve(invoiceId)).status !== "void") return null;
  }
  let promotion;
  try {
    promotion = await loadStripeCheckoutPromotion(await stripeClient.promotionCodes.retrieve(offer.promotionId));
  } catch (error) {
    if (error.statusCode === 404) return null;
    throw error;
  }
  const { coupon, promotionCode } = promotion;
  if (coupon?.id !== offer.couponId || coupon.duration !== "once" || normalizeCouponCode(promotionCode.code) !== offer.code) return null;
  const discount = getCheckoutPromotionDiscount(promotion, user, {
    amount: price.unit_amount, currency: price.currency,
    product: typeof price.product === "string" ? price.product : price.product?.id, priceId: price.id, customer,
    hasPriorTransaction: Boolean(customer) && promotionCode.restrictions?.first_time_transaction
      ? (await stripeClient.invoices.list({ customer, status: "paid", limit: 1 })).data.length > 0 : false,
  });
  const expected = offer.percentOff ? Math.round(price.unit_amount * offer.percentOff / 100) : offer.amountOff;
  if (!discount || discount !== expected || discount >= price.unit_amount) return null;
  return { discount, previous, offer };
}

const discordBotStripePrices = new Map();
// Use the existing Stripe products for coupon eligibility. New checkouts use
// inline USD prices so previously purchased subscriptions keep their terms.
async function getDiscordBotStripePrice(plan) {
  if (!plan.interval) return { active: true, currency: "usd", unit_amount: plan.amount, recurring: null };
  const template = await getDiscordBotProductTemplate(plan);
  if (!template.product?.id || template.product.deleted || template.product.active === false) {
    throw new Error("Discord bot product unavailable.");
  }
  return { ...template, active: true, unit_amount: plan.amount, currency: "usd",
    recurring: { interval: plan.interval, interval_count: 1 } };
}

function discordBotLineItem(price) {
  const price_data = { currency: price.currency, unit_amount: price.unit_amount };
  if (price.recurring) {
    price_data.product = price.product.id;
    price_data.recurring = price.recurring;
  } else {
    price_data.product_data = { name: "Lifetime Discord Bot License" };
  }
  return { price_data, quantity: 1 };
}

function getDiscordBotProductTemplate(plan) {
  const cached = discordBotStripePrices.get(plan.priceId);
  if (cached?.expiresAt > Date.now()) return cached.request;
  const request = stripeClient.prices.retrieve(plan.priceId, { expand: ["product"] }).catch((error) => {
    if (discordBotStripePrices.get(plan.priceId)?.request === request) discordBotStripePrices.delete(plan.priceId);
    throw error;
  });
  discordBotStripePrices.set(plan.priceId, { request, expiresAt: Date.now() + 60000 });
  return request;
}

function getDiscordBotLicenseImage(price) {
  return price?.product?.images?.find((url) => typeof url === "string" && /^https:\/\//i.test(url)) || null;
}

function getDiscordBotLicensePeriod(price) {
  if (!price.recurring) return "one-time";
  const { interval, interval_count: count } = price.recurring;
  return count === 1 ? "every " + interval : "every " + count + " " + interval + "s";
}

function getDiscordBotLicenseProductName(price, plan) {
  return plan.key[0].toUpperCase() + plan.key.slice(1) + " Discord Bot License";
}

function discordBotCheckoutXp(cents, multiplier, productType = "discord_bot_license") {
  const config = rewardsEngine.getConfig();
  const product = { ...config.products.default, ...config.products[productType] };
  return Math.round(Math.floor((cents / 100) * config.xp.purchasePerDollar * Math.max(0, Number(product?.purchaseXpMultiplier ?? 1))) * multiplier);
}

if (stripeClient) {
  refreshAnnualDisplay();
  setInterval(refreshAnnualDisplay, 90000).unref();
}

app.get("/store/discord-bot-license-pricing", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    assertStripePortalConfigured();
    const user = await getOptionalCommunityUser(req);
    const xpMultiplier = getPaidXpMultiplier(user ? getEffectiveMembership(user) : null);
    const display = annualDisplay;
    let discount = 0;
    if (display && display.expiresAt > Date.now()) {
      const offer = DISCORD_BOT_LICENSE_PLANS.year.offer;
      const customer = user?.stripe_customer_id || "";
      // The local license ledger records redeemed offers. Full Stripe session,
      // invoice and eligibility checks still run when checkout is created.
      const redeemed = user && (await listDiscordBotLicenses()).some((license) =>
        String(license.appUserId) === String(user.id) && license.discordBotOffer === offer.code);
      const { promotionCode, coupon } = display.promotion;
      if (!redeemed && coupon?.id === offer.couponId && coupon.duration === "once" &&
          normalizeCouponCode(promotionCode.code) === offer.code && !promotionCode.restrictions?.first_time_transaction) {
        const price = display.price;
        const amount = getCheckoutPromotionDiscount(display.promotion, user || { id: "" }, {
          amount: price.unit_amount, currency: price.currency, product: price.product.id, priceId: price.id, customer
        });
        if (amount === Math.round(price.unit_amount * offer.percentOff / 100)) discount = amount;
      }
    }
    const prices = Object.entries(DISCORD_BOT_LICENSE_PLANS).map(([term, plan]) => {
      const firstPayment = plan.amount - (term === "year" ? discount : 0);
      return [term, {
        productName: getDiscordBotLicenseProductName(null, plan),
        unitAmount: plan.amount, period: plan.interval ? "every " + plan.interval : "one-time",
        firstPayment, purchaseXp: discordBotCheckoutXp(firstPayment, xpMultiplier),
      }];
    });
    return res.json(Object.fromEntries(prices));
  } catch (error) {
    console.error("Could not load Discord Bot license pricing:", error.message);
    return res.status(503).json({ error: "Bot license pricing is temporarily unavailable." });
  }
});

app.post("/store/create-discord-bot-license-checkout", async (req, res) => {
  try {
    assertStripePortalConfigured();
    if (wantsEmbeddedCheckout(req)) assertStripeEmbeddedCheckoutConfigured();
    const user = await requireAuthenticatedUser(req);
    const term = req.body?.billingPeriod;
    const plan = Object.hasOwn(DISCORD_BOT_LICENSE_PLANS, term) ? DISCORD_BOT_LICENSE_PLANS[term] : null;
    if (!plan) return res.status(400).json({ error: "Choose a weekly, monthly, or annual Discord Bot license." });
    await assertDiscordBotEntitlementStoreWritable();
    const code = normalizeCouponCode(req.body?.promotionCode);
    const reserved = DISCORD_BOT_LICENSE_OFFERS.find((offer) => offer.code === code);
    if (reserved && reserved !== plan.offer) {
      return res.status(400).json({ error: "This offer is only available for its Discord Bot license plan." });
    }
    const wantsOffer = reserved || (!code && req.body?.skipAutomaticDiscount !== true && plan.offer?.automatic !== false && plan.offer);
    const customerParams = await getStripeCheckoutCustomerParams(user);
    const [membership, price, history] = await Promise.all([
      resolveMembershipSnapshot(user),
      getDiscordBotStripePrice(plan),
      wantsOffer ? getDiscordBotOfferHistory(user, customerParams.customer) : null,
    ]);
    const quote = wantsOffer ? await getDiscordBotOfferQuote(plan, price, user, customerParams.customer, history) : null;
    if (reserved && !quote) return res.status(400).json({ error: "This offer is no longer available for your account." });
    const promotionOptions = quote ? { discounts: [{ promotion_code: quote.offer.promotionId }] }
      : await getStripePromotionOptions(req, null, user, price.unit_amount, customerParams.customer, price.product?.id);
    const priorXpMultiplier = getPaidXpMultiplier(membership);
    const productName = getDiscordBotLicenseProductName(price, plan);
    const metadata = {
      appUserId: user.id,
      productType: "discord_bot_license",
      discordBotLicensePlan: plan.key,
      discordBotLicenseDays: String(plan.days),
      productName,
      priorXpMultiplier: String(priorXpMultiplier),
      ...(quote ? { discordBotOffer: quote.offer.code } : {}),
    };
    const respond = (session) => res.json({
      ...buildCheckoutSessionResponse(session, quote ? { code: quote.offer.code } : promotionOptions.promotion),
      productName,
      productImage: getDiscordBotLicenseImage(price),
      productPeriod: getDiscordBotLicensePeriod(price),
      purchaseXp: discordBotCheckoutXp(session.amount_total ?? 0, Number(session.metadata?.priorXpMultiplier) || 1),
    });
    const openOffer = quote?.previous.find((session) => session.status === "open" && session.amount_subtotal === price.unit_amount);
    if (openOffer) {
      const session = await stripeClient.checkout.sessions.retrieve(openOffer.id);
      if (session.status !== "open") return res.status(409).json({ error: "This offer checkout changed. Try again." });
      if (Boolean(session.client_secret) !== wantsEmbeddedCheckout(req)) {
        return res.status(409).json({ error: "Resume the offer in the checkout you already opened." });
      }
      return respond(session);
    }
    // Parallel tabs use the same Stripe session until it expires or is paid.
    const attempt = quote?.previous[0]?.id || "first";
    const stripeOptions = quote ? { idempotencyKey: ["discord-license-offer", user.id, quote.offer.promotionId, price.unit_amount, attempt].join(":") } : undefined;
    const checkoutSession = await stripeClient.checkout.sessions.create({
      mode: plan.interval ? "subscription" : "payment",
      ...customerParams,
      line_items: [discordBotLineItem(price)],
      ...(plan.interval ? { subscription_data: { metadata } } : {}),
      ...buildCheckoutReturnOptions(req, getSanitizedAppBaseUrl() + "/purchase-success?session_id={CHECKOUT_SESSION_ID}", getSafeDiscordBotStoreCancelUrl()),
      ...promotionOptions,
      client_reference_id: user.id,
      metadata,
    }, stripeOptions);
    if (quote && checkoutSession.total_details?.amount_discount !== quote.discount) {
      if (checkoutSession.status === "open") await stripeClient.checkout.sessions.expire(checkoutSession.id);
      return res.status(409).json({ error: "Stripe could not apply the expected offer. Remove the promotion or try again." });
    }
    assertStripePromotionDiscount(req, checkoutSession);
    return respond(checkoutSession);
  } catch (error) {
    console.error("Could not create Discord Bot license checkout:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not create the Discord Bot license checkout." });
  }
});

async function fulfillDiscordBotLicenseInvoice(invoice) {
  const details = getInvoiceSubscriptionDetails(invoice);
  const subscriptionId = details?.subscription || invoice?.subscription;
  if (invoice.status !== "paid" || !["subscription_create", "subscription_cycle"].includes(invoice.billing_reason)) return null;
  const period = invoice.lines?.data?.find((line) =>
    (line.parent?.type === "subscription_item_details" && !line.parent.subscription_item_details?.proration) ||
    (line.type === "subscription" && !line.proration)
  )?.period;
  if (typeof subscriptionId !== "string" || !Number.isFinite(period?.end) || !Number.isFinite(period.start) || period.end <= period.start) {
    throw new Error("Paid Discord Bot invoice is missing its subscription period.");
  }
  return grantDiscordBotLicense({ id: subscriptionId, metadata: details.metadata }, period.end);
}

function isCompletedOneTimeCheckout(session) {
  return session.mode === "payment" && (session.payment_status === "paid" ||
    (session.status === "complete" && session.payment_status === "no_payment_required" && session.amount_total === 0));
}

async function fulfillDiscordBotLicenseCheckout(session) {
  if (session.metadata?.productType !== "discord_bot_license") return null;
  if (session.metadata.discordBotLicensePlan === "lifetime") {
    if (session.mode !== "payment" || session.status !== "complete" || session.payment_status !== "paid" ||
        session.currency !== "usd" || session.amount_subtotal !== DISCORD_BOT_LICENSE_PLANS.lifetime.amount) return null;
    return grantDiscordBotLicense(session);
  }
  if (isCompletedOneTimeCheckout(session)) return grantDiscordBotLicense(session);
  if (session.mode !== "subscription" || session.status !== "complete" || typeof session.subscription !== "string") return null;
  const invoices = await stripeClient.invoices.list({ subscription: session.subscription, status: "paid", limit: 10 });
  const invoice = invoices.data.find((entry) => ["subscription_create", "subscription_cycle"].includes(entry.billing_reason));
  return invoice ? fulfillDiscordBotLicenseInvoice(invoice) : null;
}

app.post("/store/confirm-discord-bot-license-checkout", async (req, res) => {
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const sessionId = String(req.body?.sessionId || "").trim();
    if (!sessionId) return res.status(400).json({ error: "A checkout session ID is required." });
    const session = await stripeClient.checkout.sessions.retrieve(sessionId);
    if (String(session?.metadata?.appUserId || "") !== String(user.id) || session?.metadata?.productType !== "discord_bot_license") {
      return res.status(403).json({ error: "That Discord Bot license purchase is not available." });
    }
    const license = await fulfillDiscordBotLicenseCheckout(session);
    if (!license) return res.status(202).json({ pending: true });
    try {
      await recordStripeCheckoutPurchase(session);
      await recordVerifiedRewardsPurchase(session);
    } catch (error) {
      console.error("Could not record fulfilled Discord Bot purchase:", error.message);
    }
    return res.json({ ok: true, license: { code: license.code, plan: license.plan, expiresAt: license.expiresAt, recurring: session.mode === "subscription" } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not confirm the Discord Bot license." });
  }
});

app.post("/discord-bot/licenses/verify", async (req, res) => {
  try {
    await requireDiscordToolsServiceIdentity(req);
    return res.json(await verifyDiscordBotLicense(req.body?.license));
  } catch (error) {
    return res.status(error.statusCode || 500).json({ active: false, error: error.message || "Could not verify the license." });
  }
});

async function createDiscordBotUnlimitedCheckout(req, res) {
  try {
    assertDiscordBotUnlimitedCheckoutConfigured();
    if (wantsEmbeddedCheckout(req)) assertStripeEmbeddedCheckoutConfigured();
    const user = await requireAuthenticatedUser(req);
    const existingSubscription = await getUnlimitedSubscription(user.id);
    if (isUnlimitedActive(existingSubscription)) {
      return res.status(409).json({ error: "This account already has an active Discord Bot Unlimited subscription." });
    }

    const billingPeriod = String(req.body?.billingPeriod || "monthly").trim().toLowerCase();
    const priceId = billingPeriod === "annual" ? STRIPE_DISCORD_BOT_UNLIMITED_ANNUAL_PRICE_ID : billingPeriod === "monthly" ? STRIPE_DISCORD_BOT_UNLIMITED_MONTHLY_PRICE_ID : "";
    if (!priceId) return res.status(400).json({ error: "Choose the monthly or annual Unlimited plan." });
    const customerParams = await getStripeCheckoutCustomerParams(user);
    const unlimitedLineItem = { price: priceId, quantity: 1 };
    const referralCode = normalizeReferralCode(req.body?.referralCode);
    const promotionOptions = await getStripeCheckoutDiscountOptions(req, user, priceId, undefined, customerParams.customer);
    const checkoutSession = await stripeClient.checkout.sessions.create({
      mode: "subscription",
      ...customerParams,
      line_items: [unlimitedLineItem],
      ...buildCheckoutReturnOptions(req, getSafeDiscordBotStoreSuccessUrl(), getSafeDiscordBotStoreCancelUrl()),
      ...promotionOptions,
      client_reference_id: user.id,
      metadata: { appUserId: user.id, productType: "discord_bot_unlimited", billingPeriod, referralCode },
      subscription_data: { metadata: { appUserId: user.id, discordBotUnlimited: "true", productType: "discord_bot_unlimited", billingPeriod, referralCode } },
    });
    await recordReferralCheckoutStarted(checkoutSession);
    assertStripePromotionDiscount(req, checkoutSession);
    return res.json(buildCheckoutSessionResponse(checkoutSession, promotionOptions.promotion));
  } catch (error) {
    console.error("POST /store/create-discord-bot-unlimited-checkout failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not create the Discord Bot Unlimited checkout." });
  }
}

app.post("/store/create-discord-bot-unlimited-checkout", createDiscordBotUnlimitedCheckout);

app.post("/store/confirm-discord-bot-unlimited-checkout", async (req, res) => {
  try {
    assertDiscordBotUnlimitedCheckoutConfigured();
    const user = await requireAuthenticatedUser(req);
    const sessionId = String(req.body?.sessionId || "").trim();
    if (!sessionId) return res.status(400).json({ error: "A checkout session ID is required." });
    const session = await stripeClient.checkout.sessions.retrieve(sessionId);
    const customerId = typeof session?.customer === "string" ? session.customer : String(session?.customer?.id || "").trim();
    const belongsToUser = Boolean(
      (user.stripe_customer_id && customerId && user.stripe_customer_id === customerId) ||
      String(session?.client_reference_id || "") === user.id ||
      String(session?.metadata?.appUserId || "") === user.id
    );
    if (!belongsToUser) return res.status(403).json({ error: "That checkout session does not belong to this account." });
    if (session?.mode !== "subscription" || session?.metadata?.productType !== "discord_bot_unlimited") {
      return res.status(400).json({ error: "That checkout session is not a Discord Bot Unlimited purchase." });
    }
    const subscriptionId = typeof session?.subscription === "string" ? session.subscription : String(session?.subscription?.id || "").trim();
    if (!subscriptionId) return res.status(409).json({ error: "Stripe is still creating this subscription. Refresh in a moment." });
    const subscription = await stripeClient.subscriptions.retrieve(subscriptionId);
    const entitlement = await setUnlimitedSubscription(subscription, user.id);
    await recordStripeCheckoutPurchase(session);
    return res.json({ ok: true, active: isUnlimitedActive(entitlement), status: entitlement.status, currentPeriodEndAt: entitlement.currentPeriodEndAt });
  } catch (error) {
    console.error("POST /store/confirm-discord-bot-unlimited-checkout failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not confirm the Discord Bot Unlimited subscription." });
  }
});

app.post("/auth/create-checkout-session", async (req, res) => {
    try {
    assertStripeCheckoutConfigured();
    if (wantsEmbeddedCheckout(req)) assertStripeEmbeddedCheckoutConfigured();
    const user = await requireAuthenticatedUser(req);
    await requireNoExistingStripeMembership(user);
    const currentMembership = await resolveMembershipSnapshot(user);
    const priorXpMultiplier = getPaidXpMultiplier(currentMembership);
    const customerParams = await getStripeCheckoutCustomerParams(user);
    const billingInterval = normalizeBillingInterval(req.body?.billingInterval);
    const priceId = await resolvePlusRecurringPrice(billingInterval);
    const referralCode = normalizeReferralCode(req.body?.referralCode);

    const promotionOptions = await getStripeCheckoutDiscountOptions(req, user, priceId, undefined, customerParams.customer);
    const checkoutSession = await stripeClient.checkout.sessions.create({
      mode: "subscription",
      ...customerParams,
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      ...buildCheckoutReturnOptions(req, getSafeCheckoutSuccessUrl(), getSafeCheckoutCancelUrl()),
      ...promotionOptions,
      client_reference_id: user.id,
      metadata: {
        appUserId: user.id,
        plan: "plus",
        billingInterval,
        referralCode,
        priorXpMultiplier: String(priorXpMultiplier),
      },
      subscription_data: {
        metadata: {
          appUserId: user.id,
          plan: "plus",
          billingInterval,
        },
      },
    });

    await recordReferralCheckoutStarted(checkoutSession);
    assertStripePromotionDiscount(req, checkoutSession);
    return res.json(buildCheckoutSessionResponse(checkoutSession, promotionOptions.promotion));
  } catch (error) {
    console.error("POST /auth/create-checkout-session failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not create a Stripe checkout session.",
    });
    }
  });

app.post("/auth/create-pro-checkout-session", async (req, res) => {
  try {
    assertStripePortalConfigured();
    if (wantsEmbeddedCheckout(req)) assertStripeEmbeddedCheckoutConfigured();
    const user = await requireAuthenticatedUser(req);
    await requireNoExistingStripeMembership(user);
    const currentMembership = await resolveMembershipSnapshot(user);
    const priorXpMultiplier = getPaidXpMultiplier(currentMembership);
    const customerParams = await getStripeCheckoutCustomerParams(user);
    const billingInterval = normalizeBillingInterval(req.body?.billingInterval);
    const priceId = await resolveProRecurringPrice(billingInterval);
    const referralCode = normalizeReferralCode(req.body?.referralCode);
    const promotionOptions = await getStripeCheckoutDiscountOptions(req, user, priceId, undefined, customerParams.customer);
    const checkoutSession = await stripeClient.checkout.sessions.create({
      mode: "subscription",
      ...customerParams,
      line_items: [{ price: priceId, quantity: 1 }],
      ...buildCheckoutReturnOptions(req, getSafeCheckoutSuccessUrl(), getSafeCheckoutCancelUrl()),
      ...promotionOptions,
      client_reference_id: user.id,
      metadata: { appUserId: user.id, plan: "pro", billingInterval, referralCode, priorXpMultiplier: String(priorXpMultiplier) },
      subscription_data: { metadata: { appUserId: user.id, plan: "pro", billingInterval } },
    });
    await recordReferralCheckoutStarted(checkoutSession);
    assertStripePromotionDiscount(req, checkoutSession);
    return res.json(buildCheckoutSessionResponse(checkoutSession, promotionOptions.promotion));
  } catch (error) {
    console.error("POST /auth/create-pro-checkout-session failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not create a Pro checkout session." });
  }
  });

const membershipUpgradeRequests = new Set();

function membershipUpgradeError(message, statusCode = 409) {
  return Object.assign(new Error(message), { statusCode });
}

function membershipUpgradeTargets(plan, interval) {
  if (plan === "pro") return interval === "month" ? [["pro", "year"]] : [];
  return interval === "month" ? [["plus", "year"], ["pro", "month"], ["pro", "year"]] : [["pro", "year"]];
}

async function requireNoExistingStripeMembership(user) {
  if (user.stripe_customer_id && await getPrimaryStripeSubscriptionForCustomer(user.stripe_customer_id, { retentionEligible: true })) {
    throw membershipUpgradeError("Manage your current subscription from the subscriptions page before starting a new one.");
  }
}

async function loadStripeMembershipForUpgrade(user) {
  if (!user.stripe_customer_id) return null;
  const subscription = await getPrimaryStripeSubscriptionForCustomer(user.stripe_customer_id);
  if (!subscription) return null;
  const [item, ...otherItems] = subscription.items?.data || [];
  const price = item?.price;
  const plan = getStripeSubscriptionPlan(subscription);
  const interval = price?.recurring?.interval;
  if (!item || otherItems.length || subscription.items.has_more || price?.recurring?.interval_count !== 1
      || !["month", "year"].includes(interval) || item.quantity !== 1) {
    throw membershipUpgradeError("This subscription needs to be managed through Billing.");
  }
  return { subscription, item, plan, interval };
}

async function getUpgradeInvoicePayment(invoice) {
  const { data } = await stripeClient.invoicePayments.list({
    invoice: invoice.id, status: "paid", limit: 2, expand: ["data.payment.payment_intent.latest_charge"],
  });
  const intent = data.length === 1 ? data[0].payment?.payment_intent : null;
  return intent && typeof intent === "object" ? intent : null;
}

async function getPreviousMembershipCredits(userId, plan, interval, invoiceId) {
  const includedCredits = getMembershipTokenCredits(plan, interval);
  // Monthly grants have not changed. Annual Plus can have been purchased under the old allowance.
  if (plan !== "plus" || interval !== "year" || !invoiceId) return includedCredits;
  const annualGrant = "membership-plus-year:" + invoiceId;
  const upgradeGrant = "membership-upgrade:" + invoiceId;
  const params = new URLSearchParams({
    select: "stripe_session_id,token_amount",
    user_id: "eq." + userId,
    stripe_session_id: "in.(" + annualGrant + "," + upgradeGrant + ")",
  });
  const rows = await supabaseRequest("/rest/v1/ai_token_purchases?" + params);
  const grant = Array.isArray(rows) ? rows[0] : null;
  if (!grant) return includedCredits;
  const priorMonthlyCredits = grant.stripe_session_id === upgradeGrant ? PLUS_MONTHLY_AI_TOKEN_CREDITS : 0;
  return grant.token_amount + priorMonthlyCredits;
}

async function getMembershipUpgradeCredit(userId, current) {
  const { subscription, item } = current;
  if (subscription.status !== "active" || subscription.collection_method !== "charge_automatically"
      || subscription.schedule || subscription.cancel_at || subscription.cancel_at_period_end || subscription.pause_collection) {
    throw membershipUpgradeError("Manage your current subscription in Billing before upgrading.");
  }
  const invoiceId = getStripePriceId(subscription.latest_invoice);
  if (!invoiceId) throw membershipUpgradeError("A paid invoice for your current plan is required.");
  const invoice = await stripeClient.invoices.retrieve(invoiceId);
  const start = item.current_period_start ?? subscription.current_period_start;
  const end = item.current_period_end ?? subscription.current_period_end;
  const now = Math.floor(Date.now() / 1000);
  const line = invoice.lines?.data?.find(entry =>
    (entry.pricing?.price_details?.price || getStripePriceId(entry.price)) === item.price.id
    && entry.period?.start === start && entry.amount > 0);
  if (invoice.status !== "paid" || invoice.currency !== "usd" || !line || !(start <= now && now < end)) {
    throw membershipUpgradeError("A paid invoice for your current plan is required.");
  }
  const intent = await getUpgradeInvoicePayment(invoice);
  const charge = intent?.latest_charge;
  const paidCents = Math.min(invoice.amount_paid, line.amount, charge?.amount_captured || 0);
  const credit = paidCents - (charge?.amount_refunded || 0);
  if (intent?.status !== "succeeded" || charge?.disputed || !Number.isSafeInteger(credit) || credit <= 0) {
    throw membershipUpgradeError("The current payment could not be verified for upgrade credit.");
  }
  const previousCredits = await getPreviousMembershipCredits(userId, current.plan, current.interval, invoiceId);
  return { invoiceId, credit, previousCredits };
}

async function makeMembershipUpgradeQuote(current, plan, interval, payment) {
  const priceId = await (plan === "pro" ? resolveProRecurringPrice(interval) : resolvePlusRecurringPrice(interval));
  const price = await stripeClient.prices.retrieve(priceId);
  if (!price.active || price.currency !== "usd" || price.recurring?.interval !== interval
      || price.recurring?.interval_count !== 1 || !Number.isSafeInteger(price.unit_amount)
      || price.unit_amount <= payment.credit) {
    throw membershipUpgradeError("This upgrade price is unavailable.");
  }
  return {
    plan, interval, priceId, invoiceId: payment.invoiceId, credit: payment.credit,
    unitAmount: price.unit_amount, due: price.unit_amount - payment.credit, currency: price.currency,
    product: getStripePriceId(price.product),
    xpMultiplier: current.plan === "pro" ? 2 : 1.5,
    tokens: Math.max(0, getMembershipTokenCredits(plan, interval) - payment.previousCredits),
  };
}

function publicMembershipUpgradeQuote({ product, ...quote }) {
  return quote;
}

function getMembershipUpgradeLine(invoice) {
  if (!["subscription_update", "subscription_cycle"].includes(invoice?.billing_reason)) return null;
  return invoice.lines?.data?.find(line => line.amount < 0 && line.metadata?.rblxMembershipUpgrade === "true") || null;
}

async function recordMembershipUpgradeInvoice(invoice) {
  const line = getMembershipUpgradeLine(invoice);
  if (!line) return false;
  const customerId = getStripePriceId(invoice.customer);
  const user = customerId && await getAuthUserByStripeCustomerId(customerId);
  if (!user || invoice.status !== "paid" || invoice.currency !== "usd" || !invoice.amount_paid) return true;
  const { previousPlan, previousInterval, plan, interval } = line.metadata;
  if (!membershipUpgradeTargets(previousPlan, previousInterval).some(([targetPlan, targetInterval]) =>
    plan === targetPlan && interval === targetInterval)) return true;
  const title = "RBLXTools " + (plan === "pro" ? "Pro" : "Plus") + " membership upgrade";
  const intent = await getUpgradeInvoicePayment(invoice);
  await rewardsEngine.recordPurchase({
    userId: user.id, sourceId: invoice.id, productType: "membership", title,
    externalPaidCents: invoice.amount_paid, paymentIntentId: intent?.id || "",
    metadata: { stripeInvoiceId: invoice.id, currency: invoice.currency },
    xpMultiplier: previousPlan === "pro" ? 2 : 1.5,
  });
  await recordAccountTransaction({
    userId: user.id, category: "purchases", sourceType: "stripe_membership_upgrade", sourceId: invoice.id,
    title, amountDelta: -invoice.amount_paid, unit: "usd_cents", status: "confirmed", note: "Paid securely with Stripe",
  });
  const quotedTokens = Number(line.metadata.upgradeTokens);
  const tokens = Number.isSafeInteger(quotedTokens) && quotedTokens >= 0
    ? quotedTokens
    : getMembershipTokenCredits(plan, interval) - await getPreviousMembershipCredits(user.id, previousPlan, previousInterval, line.metadata.sourceInvoiceId);
  if (tokens > 0) {
    await supabaseRequest("/rest/v1/rpc/grant_ai_token_purchase", {
      method: "POST",
      body: JSON.stringify({ p_session_id: "membership-upgrade:" + invoice.id, p_user_id: user.id, p_tokens: tokens }),
    });
  }
  return true;
}

app.get("/auth/membership-upgrades", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    const user = await requireAuthenticatedUser(req);
    const current = await loadStripeMembershipForUpgrade(user);
    if (!current) return res.json({ current: null, quotes: [] });
    const { subscription, plan, interval } = current;
    const targets = membershipUpgradeTargets(plan, interval);
    let quotes = [];
    let reason = "";
    if (targets.length) {
      try {
        if (subscription.pending_update) {
          const invoice = await stripeClient.invoices.retrieve(getStripePriceId(subscription.latest_invoice));
          const upgrade = getMembershipUpgradeLine(invoice)?.metadata;
          if (!upgrade || invoice.status !== "open") throw membershipUpgradeError("Finish the pending change in Billing first.");
          const { plan: targetPlan, interval: targetInterval, sourceInvoiceId, priceId } = upgrade;
          quotes = [{
            plan: targetPlan, interval: targetInterval, priceId, invoiceId: sourceInvoiceId,
            due: invoice.amount_due, currency: invoice.currency, xpMultiplier: plan === "pro" ? 2 : 1.5, pending: true,
          }];
        } else {
          const payment = await getMembershipUpgradeCredit(user.id, current);
          const options = await Promise.allSettled(targets.map(([targetPlan, targetInterval]) =>
            makeMembershipUpgradeQuote(current, targetPlan, targetInterval, payment)));
          quotes = options.filter(result => result.status === "fulfilled").map(result => publicMembershipUpgradeQuote(result.value));
          if (!quotes.length) reason = "Upgrade pricing is unavailable. You can manage your subscription in Billing.";
        }
      } catch (error) {
        reason = error.statusCode === 409 ? error.message : "Upgrade pricing is unavailable right now.";
      }
    }
    return res.json({ current: { plan, interval }, quotes, reason });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Could not load membership upgrades." });
  }
});

app.post("/auth/membership-upgrades", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  let userId;
  try {
    if (!req.is("application/json")) throw membershipUpgradeError("Invalid upgrade request.", 400);
    const user = await requireAuthenticatedUser(req);
    if (membershipUpgradeRequests.has(user.id)) throw membershipUpgradeError("Your upgrade is already being processed.");
    userId = user.id;
    membershipUpgradeRequests.add(userId);
    const { plan, interval, priceId, invoiceId, due } = req.body || {};
    const current = await loadStripeMembershipForUpgrade(user);
    if (!current || !membershipUpgradeTargets(current.plan, current.interval).some(([targetPlan, targetInterval]) =>
      plan === targetPlan && interval === targetInterval)) throw membershipUpgradeError("This upgrade is no longer available.");
    const { subscription, item } = current;
    if (subscription.pending_update) {
      const invoice = await stripeClient.invoices.retrieve(getStripePriceId(subscription.latest_invoice));
      const upgrade = getMembershipUpgradeLine(invoice)?.metadata;
      if (invoice.status === "open" && invoice.hosted_invoice_url && invoice.amount_due === due
          && upgrade?.priceId === priceId && upgrade?.sourceInvoiceId === invoiceId) {
        return res.json({ url: invoice.hosted_invoice_url });
      }
      throw membershipUpgradeError("Finish or cancel your pending upgrade in Billing first.");
    }
    const payment = await getMembershipUpgradeCredit(user.id, current);
    const quote = await makeMembershipUpgradeQuote(current, plan, interval, payment);
    if (priceId !== quote.priceId || invoiceId !== quote.invoiceId || due !== quote.due) {
      throw membershipUpgradeError("This upgrade price changed. Refresh the plans and try again.");
    }
    const items = [{ id: item.id, price: quote.priceId }];
    const preview = await stripeClient.invoices.createPreview({
      subscription: subscription.id,
      subscription_details: { items, billing_cycle_anchor: "now", proration_behavior: "none" },
      invoice_items: [{ amount: -quote.credit, currency: quote.currency, discountable: false }],
    });
    if (preview.currency !== quote.currency || preview.amount_due !== quote.due) {
      throw membershipUpgradeError("Stripe quoted a different total. Review the subscription in Billing before upgrading.");
    }
    const updated = await stripeClient.subscriptions.update(subscription.id, {
      items, billing_cycle_anchor: "now", proration_behavior: "none", payment_behavior: "pending_if_incomplete",
      add_invoice_items: [{
        price_data: { product: quote.product, unit_amount: -quote.credit, currency: quote.currency },
        metadata: {
          rblxMembershipUpgrade: "true", sourceInvoiceId: quote.invoiceId, priceId: quote.priceId,
          previousPlan: current.plan, previousInterval: current.interval, plan, interval, upgradeTokens: String(quote.tokens),
        },
      }],
      expand: ["latest_invoice"],
    }, { idempotencyKey: "membership-upgrade:" + subscription.id + ":" + quote.invoiceId });
    const invoice = updated.latest_invoice;
    if (!updated.pending_update && invoice?.status === "paid" && updated.items?.data?.[0]?.price?.id === quote.priceId) {
      return res.json({ paid: true });
    }
    if (updated.pending_update && invoice?.status === "open" && invoice.hosted_invoice_url) {
      return res.json({ url: invoice.hosted_invoice_url });
    }
    throw membershipUpgradeError("Check Billing for the status of your upgrade before trying again.");
  } catch (error) {
    const status = error.statusCode || 500;
    if (status >= 500) console.error("Membership upgrade failed:", error.message);
    return res.status(status).json({ error: status >= 500 ? "Could not complete the upgrade. Check Billing before trying again." : error.message });
  } finally {
    if (userId) membershipUpgradeRequests.delete(userId);
  }
});

app.get("/auth/membership-pricing", async (_req, res) => {
  try {
    assertStripeCheckoutConfigured();
    const plusMonthly = await stripeClient.prices.retrieve(STRIPE_PRICE_ID);
    const plusProduct = plusMonthly?.product;
    const plusProductId = typeof plusProduct === "string" ? plusProduct : String(plusProduct?.id || "").trim();
    const [plusPrices, proPrices, configuredProAnnual] = await Promise.all([
      getRecurringProductPrices(plusProductId),
      getRecurringProductPrices(STRIPE_PRO_PRODUCT_ID),
      STRIPE_PRO_ANNUAL_PRICE_ID ? stripeClient.prices.retrieve(STRIPE_PRO_ANNUAL_PRICE_ID) : Promise.resolve(null),
    ]);
    const byInterval = (prices, interval, plan) => serializeMembershipPrice(prices.find((price) => price?.recurring?.interval === interval), plan);
    return res.json({
      ok: true,
      plus: { month: serializeMembershipPrice(plusMonthly, "plus"), year: byInterval(plusPrices, "year", "plus") },
      pro: { month: byInterval(proPrices, "month", "pro"), year: serializeMembershipPrice(configuredProAnnual, "pro") || byInterval(proPrices, "year", "pro") },
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load membership pricing." });
  }
});
  
  app.get("/auth/checkout-session-summary", async (req, res) => {
    try {
      assertStripePortalConfigured();
      const user = await requireAuthenticatedUser(req);
      const sessionId = String(req.query?.session_id || "").trim();
      if (!sessionId) {
        return res.status(400).json({ error: "A checkout session ID is required." });
      }
      const session = await stripeClient.checkout.sessions.retrieve(sessionId);
      const sessionCustomerId = typeof session?.customer === "string"
        ? session.customer
        : session?.customer && session.customer.id
          ? session.customer.id
          : "";
      const matchesUser = Boolean(
        (user.stripe_customer_id && sessionCustomerId && sessionCustomerId === user.stripe_customer_id) ||
        String(session?.client_reference_id || "") === String(user.id || "") ||
        String(session?.metadata?.appUserId || "") === String(user.id || "")
      );
      if (!matchesUser) {
        return res.status(403).json({ error: "That checkout session does not belong to this account." });
      }
      const lineItems = await stripeClient.checkout.sessions.listLineItems(sessionId, {
        limit: 10,
        expand: ["data.price.product"],
      }).catch(() => ({ data: [] }));
      const items = Array.isArray(lineItems?.data)
        ? lineItems.data.map((line) => {
            const productName = typeof line?.price?.product === "object" && line.price.product
              ? String(line.price.product.name || "").trim()
              : "";
            const description = String(line?.description || "").trim();
            return {
              description: productName || description || "RBTools Plus",
              quantity: Number(line?.quantity || 1),
            };
          })
        : [];
      const currency = String(session?.currency || "usd").toUpperCase();
      const amountTotal = Number(session?.amount_total || 0);
      const amountTotalFormatted = Number.isFinite(amountTotal)
        ? new Intl.NumberFormat("en-US", {
            style: "currency",
            currency,
          }).format(amountTotal / 100)
        : null;
      return res.json({
        ok: true,
        sessionId,
        status: session?.status || null,
        paymentStatus: session?.payment_status || null,
        mode: session?.mode || null,
        itemName: (session.metadata?.productType === "discord_bot_license" && session.metadata.productName) || items[0]?.description || "RBTools Plus",
        items,
        amountTotal,
        amountTotalFormatted,
        currency,
        productType: String(session?.metadata?.productType || ""),
        aiTokenQuantity: Math.max(0, Number(session?.metadata?.aiTokenQuantity || 0)),
      });
    } catch (error) {
      return res.status(error.statusCode || 500).json({
        error: error.message || "Could not load the checkout summary.",
      });
    }
  });
  
app.post("/auth/create-portal-session", async (req, res) => {
    try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);

    if (!user.stripe_customer_id) {
      return res.status(400).json({
        error: "This account does not have a Stripe customer linked yet.",
      });
    }

    const returnUrl = req.body?.returnTo === "discord-bot"
      ? getSafeDiscordBotStoreCancelUrl()
      : getSafePortalReturnUrl();
    const portalSession = await stripeClient.billingPortal.sessions.create({
      customer: user.stripe_customer_id,
      return_url: returnUrl,
    });

    return res.json({
      ok: true,
      url: portalSession.url,
    });
  } catch (error) {
    console.error("POST /auth/create-portal-session failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not create a Stripe portal session.",
    });
  }
});

// Older clients still request this endpoint.
app.get("/auth/pro-sale-status", (_req, res) => {
  res.json({ ok: true, active: false, remaining: 0 });
});

app.get("/auth/billing-details", async (req, res) => {
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const membership = await resolveMembershipSnapshot(user);
    const rawMembershipSource = String(membership?.membershipSource || "none").toLowerCase();
    const membershipSource = rawMembershipSource.includes("robux") ? "robux" : rawMembershipSource.includes("complimentary") ? "complimentary" : rawMembershipSource.includes("stripe") ? "stripe" : "none";
    const membershipDetails = {
      active: Boolean(membership?.premiumActive),
      planName: membership?.premiumActive ? `RBLXTools ${String(membership.plan || "Plus").toLowerCase() === "pro" ? "Pro" : "Plus"}` : "Free",
      source: membershipSource,
      expiresAt: membershipSource === "stripe" ? membership?.currentPeriodEndAt : membership?.plusExpiresAt,
    };
    const customerId = String(user.stripe_customer_id || "").trim();
    if (!customerId) {
      return res.json({ ok: true, hasCustomer: false, subscription: null, paymentMethod: null, invoices: [], history: [], membership: membershipDetails });
    }

    const [customer, subscription, invoiceResult, checkoutResult] = await Promise.all([
      stripeClient.customers.retrieve(customerId),
      getPrimaryStripeSubscriptionForCustomer(customerId, { includeCanceled: false }),
      // Stripe limits nested expansions to four levels. Invoice line descriptions
      // already contain the product/plan label, so no deep product expansion is needed.
      stripeClient.invoices.list({ customer: customerId, limit: 24 }),
      stripeClient.checkout.sessions.list({ customer: customerId, limit: 50, expand: ["data.payment_intent.latest_charge"] }),
    ]);
    let paymentMethod = null;
    const defaultPaymentMethodId = typeof customer?.invoice_settings?.default_payment_method === "string"
      ? customer.invoice_settings.default_payment_method
      : customer?.invoice_settings?.default_payment_method?.id;
    if (defaultPaymentMethodId) {
      const method = await stripeClient.paymentMethods.retrieve(defaultPaymentMethodId);
      if (method?.card) {
        paymentMethod = { brand: method.card.brand || "card", last4: method.card.last4 || "", expMonth: method.card.exp_month || null, expYear: method.card.exp_year || null };
      }
    }
    const invoices = Array.isArray(invoiceResult?.data) ? invoiceResult.data.filter((invoice) => {
      return String(invoice?.status || "").toLowerCase() === "paid";
    }).map((invoice) => ({
      id: invoice.id,
      number: invoice.number || null,
      status: invoice.status || "unknown",
      amountPaid: Number(invoice.amount_paid || 0),
      amountDue: Number(invoice.amount_due || 0),
      discountAmount: Math.max(0, Number(invoice.total_details?.amount_discount || 0)),
      currency: String(invoice.currency || "usd").toUpperCase(),
      createdAt: getIsoFromUnixSeconds(invoice.created),
      hostedInvoiceUrl: invoice.hosted_invoice_url || null,
      invoicePdf: invoice.invoice_pdf || null,
      productName: invoice.lines?.data?.map((line) => line?.description || line?.price?.product?.name).filter(Boolean).join(", ") || invoice.description || "RBLXTools subscription",
    })) : [];
    const completedPaymentSessions = Array.isArray(checkoutResult?.data) ? checkoutResult.data.filter((session) => {
      if (!session || session.mode !== "payment") return false;
      const paymentStatus = String(session.payment_status || "").toLowerCase();
      const status = String(session.status || "").toLowerCase();
      return paymentStatus === "paid" && status === "complete";
    }) : [];
    const checkoutHistory = await Promise.all(completedPaymentSessions.map(async (session) => {
      let paymentIntent = session?.payment_intent || null;
      if (typeof paymentIntent === "string") {
        paymentIntent = await stripeClient.paymentIntents.retrieve(paymentIntent, { expand: ["latest_charge"] }).catch(() => null);
      }
      let charge = paymentIntent?.latest_charge || null;
      if (typeof charge === "string") charge = await stripeClient.charges.retrieve(charge).catch(() => null);
      if (!charge && paymentIntent?.id) {
        const charges = await stripeClient.charges.list({ payment_intent: paymentIntent.id, limit: 1 }).catch(() => null);
        charge = charges?.data?.[0] || null;
      }
      return {
        id: session.id,
        title: getStripeCheckoutPurchaseTitle(session),
        status: "paid",
        amount: Number(session.amount_total || 0),
        discountAmount: Math.max(0, Number(session.total_details?.amount_discount || 0)),
        currency: String(session.currency || "usd").toUpperCase(),
        createdAt: getIsoFromUnixSeconds(session.created),
        receiptUrl: charge?.receipt_url || paymentIntent?.receipt_url || null,
      };
    }));
    const history = invoices.map((invoice) => ({
      id: invoice.id,
      title: invoice.productName,
      status: invoice.status,
      amount: invoice.amountPaid || invoice.amountDue,
      discountAmount: invoice.discountAmount,
      currency: invoice.currency,
      createdAt: invoice.createdAt,
      receiptUrl: invoice.hostedInvoiceUrl || invoice.invoicePdf,
    })).concat(checkoutHistory).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
    const totalSavingsCents = history.reduce((sum, entry) => sum + Math.max(0, Number(entry.discountAmount || 0)), 0);
    const price = subscription?.items?.data?.[0]?.price || null;
    return res.json({
      ok: true,
      hasCustomer: true,
      paymentMethod,
      subscription: subscription ? {
        id: subscription.id,
        status: subscription.status || "unknown",
        cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
        currentPeriodEndAt: getIsoFromUnixSeconds(subscription.current_period_end),
        interval: price?.recurring?.interval || null,
        amount: Number(price?.unit_amount || 0),
        currency: String(price?.currency || "usd").toUpperCase(),
        productName: typeof price?.product === "object" ? price.product.name || null : null,
      } : null,
      invoices,
      history,
      totalSavingsCents,
      membership: membershipDetails,
      publishableKey: STRIPE_PUBLISHABLE_KEY || null,
    });
  } catch (error) {
    console.error("GET /auth/billing-details failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load billing details." });
  }
});

app.post("/auth/billing/subscription", async (req, res) => {
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const action = String(req.body?.action || "").trim().toLowerCase();
    const subscription = await getPrimaryStripeSubscriptionForCustomer(user.stripe_customer_id, { includeCanceled: false });
    if (!subscription) return res.status(400).json({ error: "There is no active Stripe subscription to update." });
    if (action !== "cancel" && action !== "resume") return res.status(400).json({ error: "Choose a valid subscription action." });
    const updated = await stripeClient.subscriptions.update(subscription.id, { cancel_at_period_end: action === "cancel" });
    // Scheduling a cancellation must never consume the retention offer. The
    // offer becomes used only after its Stripe discount is successfully applied.
    await syncStripeSubscriptionObject(updated);
    return res.json({ ok: true, cancelAtPeriodEnd: Boolean(updated.cancel_at_period_end), currentPeriodEndAt: getIsoFromUnixSeconds(updated.current_period_end) });
  } catch (error) {
    console.error("POST /auth/billing/subscription failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not update the subscription." });
  }
});

async function getRetentionSubscriptionForCustomer(customerId) {
  const live = await getPrimaryStripeSubscriptionForCustomer(customerId, { includeCanceled: false, retentionEligible: true });
  if (live) return { subscription: live, requiresRejoinCheckout: false };
  // If Stripe has already ended the subscription, retain the most recent
  // membership price so the member can accept the private offer through a
  // fresh discounted checkout rather than being shown a dead-end message.
  const listed = await stripeClient.subscriptions.list({ customer: customerId, status: "all", limit: 25 });
  const prior = (Array.isArray(listed?.data) ? listed.data : [])
    .filter((subscription) => !isDiscordBotUnlimitedSubscription(subscription) && !isDiscordBotLicenseSubscription(subscription))
    .filter((subscription) => Array.isArray(subscription?.items?.data) && subscription.items.data.some((item) => item?.price?.recurring?.interval))
    .sort(rankStripeSubscription)[0] || null;
  return { subscription: prior, requiresRejoinCheckout: Boolean(prior) };
}

async function hasRedeemedRetentionOffer(customerId) {
  // Stripe does not support expanding `data.discounts.discount` here. The
  // invoice already exposes its discount/coupon reference, which we resolve
  // below only when it is an id.
  const invoices = await stripeClient.invoices.list({ customer: customerId, limit: 100 });
  const paid = Array.isArray(invoices?.data) ? invoices.data.filter((invoice) => invoice?.paid || String(invoice?.status || "").toLowerCase() === "paid") : [];
  for (const invoice of paid) {
    const discounts = Array.isArray(invoice.discounts) ? invoice.discounts : invoice.discount ? [invoice.discount] : [];
    for (const discount of discounts) {
      let coupon = discount?.coupon || discount?.source?.coupon || discount?.source?.coupon?.id || null;
      if (typeof coupon === "string") coupon = await stripeClient.coupons.retrieve(coupon).catch(() => null);
      if (coupon?.metadata?.type === "retention_50_once") return true;
    }
  }
  return false;
}

async function getRetentionOfferForUser(user) {
  const customerId = String(user?.stripe_customer_id || "").trim();
  let customer = null;
  let retention = { subscription: null, requiresRejoinCheckout: true };
  if (customerId) {
    [customer, retention] = await Promise.all([
      stripeClient.customers.retrieve(customerId),
      getRetentionSubscriptionForCustomer(customerId),
    ]);
  }
  const metadata = customer?.metadata || {};
  // Older releases wrote `rblxtools_retention_cancelled_once` merely when the
  // member opened/continued the cancellation flow. Clear and ignore that
  // legacy marker; only an accepted Stripe discount can redeem this offer.
  if (metadata.rblxtools_retention_cancelled_once) {
    await stripeClient.customers.update(customerId, {
      metadata: { ...metadata, rblxtools_retention_cancelled_once: "" },
    });
    metadata.rblxtools_retention_cancelled_once = "";
  }
  const alreadyUsed = customerId ? await hasRedeemedRetentionOffer(customerId) : false;
  const subscription = retention.subscription;
  if (alreadyUsed) {
    return { eligible: false, reason: "This one-time retention offer has already been redeemed on a paid Stripe invoice." };
  }
  const retainedPlan = subscription ? getStripeSubscriptionPlan(subscription) : (String(user?.plan || "").toLowerCase() === "pro" ? "pro" : "plus");
  const priceId = subscription && !retention.requiresRejoinCheckout
    ? String(subscription?.items?.data?.[0]?.price?.id || "")
    : retainedPlan === "pro" ? await resolveProRecurringPrice("month") : await resolvePlusRecurringPrice("month");
  const price = subscription && !retention.requiresRejoinCheckout
    ? subscription?.items?.data?.[0]?.price || {}
    : await stripeClient.prices.retrieve(priceId);
  return {
    eligible: true,
    subscription,
    customer,
    plan: retainedPlan === "pro" ? "Pro" : "Plus",
    priceId,
    currentPeriodEndAt: subscription ? getIsoFromUnixSeconds(subscription.current_period_end) : null,
    amount: Math.max(0, Number(price.unit_amount || 0)),
    currency: String(price.currency || "usd").toUpperCase(),
    requiresRejoinCheckout: retention.requiresRejoinCheckout,
    canCancel: Boolean(subscription && !retention.requiresRejoinCheckout),
  };
}

async function getOrCreateRetentionCoupon(userId, subscriptionId) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const listed = await stripeClient.coupons.list({ limit: 100 });
  const existing = (Array.isArray(listed?.data) ? listed.data : []).find((coupon) => (
    coupon?.valid && coupon?.metadata?.type === "retention_50_once" &&
    String(coupon?.metadata?.appUserId || "") === String(userId) &&
    (!coupon?.redeem_by || Number(coupon.redeem_by) > nowSeconds)
  ));
  if (existing) return existing;
  return stripeClient.coupons.create(
    {
      percent_off: 50,
      duration: "once",
      name: "RBLXTools membership retention offer",
      redeem_by: nowSeconds + 24 * 60 * 60,
      metadata: { appUserId: String(userId), subscriptionId: String(subscriptionId || ""), type: "retention_50_once" },
    },
    { idempotencyKey: `rblxtools-retention-offer-${String(userId)}-${String(subscriptionId || "rejoin")}` }
  );
}

app.get("/auth/billing/retention-offer", async (req, res) => {
  try {
    // Retention eligibility is private and must never be served from an HTTP
    // cache after a member has changed plan or opened checkout.
    res.set("Cache-Control", "no-store, private, max-age=0");
    res.set("Pragma", "no-cache");
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const offer = await getRetentionOfferForUser(user);
    return res.json({ ok: true, eligible: offer.eligible, reason: offer.reason || null, percentOff: 50, plan: offer.plan || null, currentPeriodEndAt: offer.currentPeriodEndAt || null, amount: offer.amount || 0, currency: offer.currency || "USD", requiresRejoinCheckout: Boolean(offer.requiresRejoinCheckout), canCancel: Boolean(offer.canCancel) });
  } catch (error) {
    console.error("GET /auth/billing/retention-offer failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not check this membership offer." });
  }
});

app.post("/auth/billing/retention-offer/accept", async (req, res) => {
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const offer = await getRetentionOfferForUser(user);
    if (!offer.eligible) return res.status(409).json({ error: offer.reason || "This membership is not eligible for the offer." });
    const coupon = await getOrCreateRetentionCoupon(user.id, offer.subscription?.id);
    if (offer.requiresRejoinCheckout) {
      assertStripeCheckoutConfigured();
      const priceId = String(offer.priceId || "");
      if (!priceId) throw new Error("The previous membership price is unavailable for renewal.");
      const existingPromotion = await stripeClient.promotionCodes.list({ coupon: coupon.id, active: true, limit: 1 });
      const promotionCode = existingPromotion?.data?.[0] || await stripeClient.promotionCodes.create({
        coupon: coupon.id,
        code: `RBLXRET${randomBytes(6).toString("hex").toUpperCase()}`,
        max_redemptions: 1,
        metadata: { appUserId: String(user.id), type: "retention_50_once", checkoutPriceId: priceId },
      });
      const plan = getStripeSubscriptionPlan(offer.subscription) === "pro" ? "pro" : "plus";
      const price = await stripeClient.prices.retrieve(priceId);
      const interval = String(price?.recurring?.interval || "month").toLowerCase() === "year" ? "year" : "month";
      await recordAccountTransaction({
        userId: user.id, category: "coupon", sourceType: "retention_offer",
        sourceId: promotionCode.id, title: "Membership retention coupon",
        amountDelta: 50, unit: "percent", note: `code ${promotionCode.code}`,
      });
      return res.json({ ok: true, percentOff: 50, checkoutUrl: `/checkout?item=${plan}&billing=${interval}&promo=${encodeURIComponent(promotionCode.code)}`, requiresRejoinCheckout: true });
    }
    // Accepting the offer keeps the plan active even when the member had
    // already scheduled it to end. Stripe's one-time coupon affects only the
    // next invoice; every later invoice automatically returns to its normal price.
    const updated = await stripeClient.subscriptions.update(offer.subscription.id, {
      cancel_at_period_end: false,
      discounts: [{ coupon: coupon.id }],
    });
    await syncStripeSubscriptionObject(updated);
    return res.json({ ok: true, percentOff: 50, currentPeriodEndAt: getIsoFromUnixSeconds(updated.current_period_end) });
  } catch (error) {
    console.error("POST /auth/billing/retention-offer/accept failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not apply the membership offer." });
  }
});

app.post("/auth/billing/setup-intent", async (req, res) => {
  try {
    assertStripeEmbeddedCheckoutConfigured();
    const user = await requireAuthenticatedUser(req);
    if (!user.stripe_customer_id) return res.status(400).json({ error: "This account does not have a Stripe billing profile yet." });
    const intent = await stripeClient.setupIntents.create({ customer: user.stripe_customer_id, usage: "off_session", payment_method_types: ["card"] });
    return res.json({ ok: true, clientSecret: intent.client_secret, publishableKey: STRIPE_PUBLISHABLE_KEY });
  } catch (error) {
    console.error("POST /auth/billing/setup-intent failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not prepare secure card entry." });
  }
});

app.post("/auth/billing/payment-method", async (req, res) => {
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const action = String(req.body?.action || "").trim().toLowerCase();
    if (action === "remove") {
      const customerId = String(user.stripe_customer_id || "").trim();
      if (!customerId) return res.status(400).json({ error: "This account does not have a Stripe billing profile yet." });
      const subscription = await getPrimaryStripeSubscriptionForCustomer(customerId, { includeCanceled: false });
      if (subscription && isPremiumStatus(subscription.status)) {
        return res.status(409).json({ error: "Keep a payment method while this subscription is active. Cancel the subscription first, then remove it after the current billing period ends." });
      }
      const customer = await stripeClient.customers.retrieve(customerId);
      const defaultPaymentMethodId = typeof customer?.invoice_settings?.default_payment_method === "string"
        ? customer.invoice_settings.default_payment_method
        : customer?.invoice_settings?.default_payment_method?.id;
      if (!defaultPaymentMethodId) return res.status(400).json({ error: "There is no saved payment method to remove." });
      await stripeClient.customers.update(customerId, { invoice_settings: { default_payment_method: null } });
      await stripeClient.paymentMethods.detach(defaultPaymentMethodId);
      return res.json({ ok: true, removed: true });
    }
    const paymentMethodId = String(req.body?.paymentMethodId || "").trim();
    if (!paymentMethodId) return res.status(400).json({ error: "Stripe did not return a payment method." });
    const method = await stripeClient.paymentMethods.retrieve(paymentMethodId);
    if (String(method?.customer || "") !== String(user.stripe_customer_id || "")) return res.status(403).json({ error: "That payment method does not belong to this billing account." });
    await stripeClient.customers.update(user.stripe_customer_id, { invoice_settings: { default_payment_method: paymentMethodId } });
    return res.json({ ok: true, paymentMethod: method?.card ? { brand: method.card.brand || "card", last4: method.card.last4 || "", expMonth: method.card.exp_month || null, expYear: method.card.exp_year || null } : null });
  } catch (error) {
    console.error("POST /auth/billing/payment-method failed:", error.message);
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not update the payment method." });
  }
});

app.get("/api/tool-activity-feed", (_req, res) => {
  const activities = readPublicToolActivityFeed()
    .slice(-6)
    .reverse();
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  return res.json({ ok: true, activities });
});

app.get("/tool-activity-thumbnail/:assetId", async (req, res) => {
  try {
    const assetId = String(req.params.assetId || "").replace(/\D/g, "").slice(0, 30);
    if (!assetId) return res.status(400).json({ error: "A Roblox asset ID is required." });
    const imageUrl = await getRobloxAssetThumbnailUrl(assetId);
    if (!imageUrl || !isAllowedRobloxMediaUrl(imageUrl)) return res.status(404).json({ error: "No catalog thumbnail is available for that asset." });
    const imageFetch = await fetchBuffer(imageUrl);
    const mime = detectImageMime(imageFetch.response.headers.get("content-type") || "", imageFetch.buffer);
    if (!mime) return res.status(404).json({ error: "The catalog thumbnail was not an image." });
    res.setHeader("Content-Type", mime);
    res.setHeader("Cache-Control", "public, max-age=900");
    return res.send(imageFetch.buffer);
  } catch (error) {
    console.error("Tool activity thumbnail failed:", error.message);
    return res.status(404).json({ error: "The catalog thumbnail is unavailable." });
  }
});

// A small, public-safe catalog summary used by the tool result's optional
// "Stats for Nerds" panel. The browser never has to call Roblox directly,
// and the route only accepts a numeric Roblox asset id.
app.get("/api/asset-stats", async (req, res) => {
  const assetId = String(req.query.id || "").replace(/\D/g, "").slice(0, 30);
  if (!assetId) return res.status(400).json({ error: "A Roblox asset ID is required." });

  try {
    const details = await fetchJson(`https://economy.roblox.com/v2/assets/${encodeURIComponent(assetId)}/details`);
    const thumbnailUrl = await getRobloxAssetThumbnailUrl(assetId);
    const creator = details?.creator && typeof details.creator === "object" ? details.creator : {};

    res.setHeader("Cache-Control", "public, max-age=300");
    return res.json({
      ok: true,
      assetId,
      name: cleanText(details?.name || "", 160),
      description: cleanText(details?.description || "", 500),
      assetType: cleanText(details?.assetType || details?.assetTypeName || "", 80),
      assetTypeId: Number.isFinite(Number(details?.assetTypeId)) ? Number(details.assetTypeId) : null,
      creatorName: cleanText(creator?.name || creator?.Name || "", 120),
      creatorType: cleanText(creator?.type || creator?.Type || "", 40),
      creatorId: String(creator?.id || creator?.Id || "").replace(/\D/g, "").slice(0, 30),
      created: details?.created || details?.createdAt || null,
      updated: details?.updated || details?.updatedAt || null,
      sales: Number.isFinite(Number(details?.sales)) ? Number(details.sales) : null,
      price: Number.isFinite(Number(details?.priceInRobux)) ? Number(details.priceInRobux) : null,
      isForSale: typeof details?.isForSale === "boolean" ? details.isForSale : null,
      productId: String(details?.productId || "").replace(/\D/g, "").slice(0, 30),
      thumbnailUrl: thumbnailUrl || "",
      catalogUrl: `https://www.roblox.com/catalog/${assetId}`,
    });
  } catch (error) {
    console.error("Asset stats lookup failed:", error.message);
    return res.status(502).json({ error: "Roblox catalog details are temporarily unavailable." });
  }
});

app.post("/tool-activity", async (req, res) => {
  try {
    const toolKey = normalizeToolActivityKey(req.body?.tool || req.body?.toolKey || "");
    const toolLabel = allowedToolActivityLabels[toolKey];
    const user = await tryGetAuthenticatedUser(req);
    const actorDisplayName = user
      ? getActionTargetLabel(user)
      : getToolActivityActorName(null, req.body?.displayName || req.body?.username || getRequestActivityEmailName(req));

    if (!toolLabel) {
      return res.status(400).json({
        error: "That tool activity is not supported.",
      });
    }

    const activity = await recordPublicToolActivity({
      toolKey,
      user,
      fallbackName: actorDisplayName,
      assetId: req.body?.assetId,
      preview: req.body?.preview,
    });
    const questRequestId = cleanText(req.body?.requestId, 36);
    if (toolKey === "background-changer" && activity?.id && /^[a-f0-9-]{36}$/i.test(questRequestId)) {
      trackDailyQuest(user, "tool_use", toolKey + ":" + questRequestId, { tool: toolKey });
    }
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    return res.json({
      ok: true,
      tool: toolKey,
      label: toolLabel,
      displayName: actorDisplayName,
      activity,
    });
  } catch (error) {
    console.error("POST /tool-activity failed:", error.message);
    return res.status(error.statusCode || 500).json({
      error: error.message || "Could not post tool activity.",
    });
  }
});

app.get("/media", async (req, res) => {
  const rawInput = String(req.query.input || req.query.url || req.query.id || "").trim();
  const rawKind = String(req.query.kind || "").trim();
  const mediaKey = cleanText(req.query.mediaKey, 120)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "");
  const maxThumbnails = Math.max(1, Math.min(10, Number.parseInt(req.query.maxThumbnails || "10", 10) || 10));
  const normalized = normalizeRobloxMediaInput(rawInput, rawKind);

  if (!normalized.id || !/^[0-9]+$/.test(normalized.id)) {
    return res.status(400).json({
      error: "Enter a valid Roblox ID or Roblox URL.",
    });
  }

  if (!normalized.kind) {
    return res.status(400).json({
      error: "Choose a media type before fetching Roblox media.",
    });
  }

  try {
    const results = await resolveRobloxMedia(req, normalized.id, normalized.kind, {
      maxThumbnails,
    });

    if (!results.length) {
      return res.status(404).json({
        error: "No Roblox media was found for that ID yet. Try a different URL or choose a specific media type.",
      });
    }

    const shouldDownload =
      req.query.download === "1" ||
      String(req.query.format || "").trim().toLowerCase() === "file";

    if (shouldDownload) {
      const selectedItem = selectMediaItemForDownload(results, mediaKey);
      if (!selectedItem || !selectedItem.imageUrl || !isAllowedRobloxMediaUrl(selectedItem.imageUrl)) {
        return res.status(404).json({
          error: "That media file could not be downloaded.",
        });
      }

      const imageFetch = await fetchBuffer(selectedItem.imageUrl);
      const mime = detectImageMime(imageFetch.response.headers.get("content-type") || "", imageFetch.buffer);
      const extension = inferImageExtensionFromUrl(selectedItem.imageUrl, mime);
      const safeName = getSafeMediaFileName(
        selectedItem.fileName || `${selectedItem.resultKind}-${selectedItem.resultId}-${selectedItem.label}`,
        "roblox-media"
      );

      await safeIncrementDailyUsage();

      res.setHeader("Content-Type", mime || "application/octet-stream");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Disposition", `attachment; filename="${safeName}.${extension}"`);
      res.setHeader("X-Roblox-Media-Kind", selectedItem.resultKind || normalized.kind || "media");
      trackDailyQuest(await tryGetAuthenticatedUser(req), "free_asset_download", "media:" + selectedItem.imageUrl);

      return res.send(imageFetch.buffer);
    }

    await emitToolActivityForRequest(req, "media-downloader", getRequestActivityParam(req, "displayName", displayNameLength));

    return res.json({
      ok: true,
      input: normalized.input,
      id: normalized.id,
      kind: normalized.kind,
      results,
    });
  } catch (error) {
    console.error("Media fetch failed:", error);
    return sendToolRuntimeError(req, res, { tool: "media", assetId: normalized?.id, error, status: 502 });
  }
});


app.get("/template", async (req, res) => {
  const id = String(req.query.id || "").trim();

  if (!/^[0-9]+$/.test(id)) {
    return res.status(400).json({ error: "Invalid or missing asset id" });
  }

  try {
    const firstUrl = `https://assetdelivery.roblox.com/v1/asset/?id=${id}`;
    const firstFetch = await fetchBuffer(firstUrl);
    const firstType = firstFetch.response.headers.get("content-type") || "";
    const firstImageMime = detectImageMime(firstType, firstFetch.buffer);

    if (firstImageMime) {
      await safeIncrementDailyUsage();
      await emitToolActivityForRequest(req, "template-downloader", getRequestActivityParam(req, "displayName", displayNameLength));

      res.setHeader("Content-Type", firstImageMime);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Roblox-Clothing-Type", "unknown");
      res.setHeader("Access-Control-Expose-Headers", "X-Roblox-Clothing-Type, X-Roblox-Template-Id");

      return res.send(firstFetch.buffer);
    }

    const bodyText = firstFetch.buffer.toString("utf8");
    const clothingType = getClassicClothingType(bodyText);

    if (isAuthRequiredResponse(bodyText)) {
      return sendToolRuntimeError(req, res, { tool: "clothing", assetId: id, error: new Error("Roblox asset delivery requested server authentication."), status: 502 });
    }

    const templateId = extractTemplateId(bodyText);

    if (!templateId) {
      // Some valid catalog shirts/pants have their raw wrapper withheld by
      // asset delivery. Show the real catalog art instead of mislabeling the
      // item invalid, but mark it preview-only so it is never downloaded as a
      // template image.
      const catalogClothingType = await getRobloxClassicClothingType(id);
      if (catalogClothingType !== "unknown") {
        const catalogThumbnail = await fetchRobloxCatalogThumbnail(id);
        if (catalogThumbnail) {
          await safeIncrementDailyUsage();
          await emitToolActivityForRequest(req, "template-downloader", getRequestActivityParam(req, "displayName", displayNameLength));

          res.setHeader("Content-Type", catalogThumbnail.mime);
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("X-Roblox-Clothing-Type", catalogClothingType);
          res.setHeader("X-Roblox-Template-Fallback", "catalog-preview");
          res.setHeader("X-Roblox-Template-Id", id);
          res.setHeader("Access-Control-Expose-Headers", "X-Roblox-Clothing-Type, X-Roblox-Template-Id, X-Roblox-Template-Fallback");
          return res.send(catalogThumbnail.buffer);
        }
      }

      const classicHint = looksLikeClassicClothingAsset(bodyText)
        ? "Roblox returned a clothing asset, but no template image could be resolved."
        : "That ID does not appear to be a classic shirt or classic pants asset.";

      return res.status(404).json({
        error: `${classicHint} Only classic shirts and classic pants have templates.`,
      });
    }

    const secondUrl = `https://assetdelivery.roblox.com/v1/asset/?id=${templateId}`;
    const secondFetch = await fetchBuffer(secondUrl);
    const secondType = secondFetch.response.headers.get("content-type") || "";
    const secondImageMime = detectImageMime(secondType, secondFetch.buffer);

    if (isAuthRequiredResponse(secondFetch.buffer.toString("utf8"))) {
      return sendToolRuntimeError(req, res, { tool: "clothing", assetId: templateId, error: new Error("Roblox template delivery requested server authentication."), status: 502 });
    }

    if (!secondFetch.response.ok || !secondImageMime) {
      return res.status(404).json({
        error: "Template image was not found",
      });
    }

    await safeIncrementDailyUsage();
    await emitToolActivityForRequest(req, "template-downloader", getRequestActivityParam(req, "displayName", displayNameLength));

    res.setHeader("Content-Type", secondImageMime);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Roblox-Template-Id", templateId);
    res.setHeader("X-Roblox-Clothing-Type", clothingType);
    res.setHeader("Access-Control-Expose-Headers", "X-Roblox-Clothing-Type, X-Roblox-Template-Id");

    return res.send(secondFetch.buffer);
  } catch (error) {
    console.error("Template fetch failed:", error);
    return sendToolRuntimeError(req, res, { tool: "clothing", assetId: id, error, status: 502 });
  }
});

app.get("/developer-asset", async (_req, res) => {
  return res.status(410).json({
    error: "The Game Cloner tool has been removed from this website.",
  });
});

app.get("/ugc-texture", async (req, res) => {
  const id = String(req.query.id || "").trim();

  if (!/^[0-9]+$/.test(id)) {
    return res.status(400).json({ error: "Invalid or missing UGC asset id" });
  }

  try {
    const textureAsset = await resolveImageAssetFromRobloxAsset(id, { maxDepth: 5 });

    if (!textureAsset) {
      return res.status(404).json({
        error: "No texture image was found in that UGC asset.",
      });
    }

    await safeIncrementDailyUsage();
    await emitToolActivityForRequest(req, "ugc-downloader", getRequestActivityParam(req, "displayName", displayNameLength));

    res.setHeader("Content-Type", textureAsset.mime);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Roblox-Texture-Id", textureAsset.assetId);

    return res.send(textureAsset.buffer);
  } catch (error) {
    console.error("UGC texture fetch failed:", error);
    if (error?.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    if (error?.code === 403) {
      return sendToolRuntimeError(req, res, { tool: "ugc", assetId: id, error, status: 502 });
    }
    return res.status(500).json({
      error: error?.message || "Could not fetch a texture for that UGC asset.",
    });
  }
});

app.post("/ugc-bake-glb", async (req, res) => {
  const assetId = String(req.body?.assetId || "").trim();
  const objText = String(req.body?.objText || "");
  const requestedFileName = String(req.body?.fileName || "").trim();

  if (!/^[0-9]+$/.test(assetId)) {
    return res.status(400).json({ error: "Invalid or missing UGC asset id" });
  }

  if (!objText.trim()) {
    return res.status(400).json({ error: "Missing OBJ model text" });
  }

  if (!/^(\s*#.*\n|\s*mtllib\s+.*\n|\s*o\s+.*\n|\s*v\s+[-0-9.eE]+\s+[-0-9.eE]+\s+[-0-9.eE]+)/m.test(objText)) {
    return res.status(400).json({ error: "Uploaded OBJ data does not look valid" });
  }

  let tempDir = null;

  try {
    const textureAsset = await resolveImageAssetFromRobloxAsset(assetId, { maxDepth: 5 });

    if (!textureAsset) {
      return res.status(404).json({
        error: "No texture image was found in that UGC asset.",
      });
    }

    const baseName = sanitizeBaseFileName(requestedFileName || `roblox-ugc-${assetId}`);
    const textureExtension = imageExtensionFromMime(textureAsset.mime);
    const textureFileName = `texture-${textureAsset.assetId}.${textureExtension}`;
    const mtlFileName = "baked-material.mtl";
    const objFileName = `${baseName}.obj`;
    const bakedObjText = buildBakedObjText(objText, mtlFileName);
    const bakedMtlText = buildBakedMaterialFile(textureFileName);

    tempDir = await mkdtemp(path.join(tmpdir(), "rblx-bake-"));

    const objPath = path.join(tempDir, objFileName);
    const mtlPath = path.join(tempDir, mtlFileName);
    const texturePath = path.join(tempDir, textureFileName);

    await writeFile(objPath, bakedObjText, "utf8");
    await writeFile(mtlPath, bakedMtlText, "utf8");
    await writeFile(texturePath, textureAsset.buffer);

    const glbBuffer = await obj2gltf(objPath, {
      binary: true,
    });

    trackDailyQuest(await tryGetAuthenticatedUser(req), "free_asset_download", "roblox:" + assetId);
    await safeIncrementDailyUsage();
    await emitToolActivityForRequest(req, "ugc-downloader", cleanText(req.body?.displayName || req.body?.username || "", displayNameLength));

    res.setHeader("Content-Type", "model/gltf-binary");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Disposition", `attachment; filename="${baseName}.glb"`);
    res.setHeader("X-Roblox-Texture-Id", textureAsset.assetId);

    return res.send(Buffer.isBuffer(glbBuffer) ? glbBuffer : Buffer.from(glbBuffer));
  } catch (error) {
    console.error("UGC GLB bake failed:", error);
    if (error?.code === 403) {
      return sendToolRuntimeError(req, res, { tool: "ugc", assetId, error, status: 502 });
    }
    return res.status(500).json({
      error: error?.message || "Could not bake this UGC model to GLB.",
    });
  } finally {
    if (tempDir) {
      try {
        await rm(tempDir, { recursive: true, force: true });
      } catch (cleanupError) {
        console.error("GLB bake temp cleanup failed:", cleanupError.message);
      }
    }
  }
});


async function handleAnimationRequest(req, res) {
  try {
    await requireActivePlusUser(req);
  } catch (error) {
    if (req.get("X-RBLXTools-Tools-Secret") || req.get("X-RBLXTools-Discord-User-Id")) {
      return res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : "Could not check Discord command access." });
    }
    return res.status(error.statusCode || 500).json({
      error: error.statusCode === 401
        ? "Log in to use Animations."
        : "Animations requires an active RBLXTools Plus or Pro membership.",
    });
  }

  const id = String(req.query.id || "").trim();

  if (!/^[0-9]+$/.test(id)) {
    return res.status(400).json({ error: "Invalid or missing animation asset id" });
  }

  try {
    const assetUrl = `https://assetdelivery.roblox.com/v1/asset/?id=${id}`;
    const assetFetch = await fetchBuffer(assetUrl);
    const contentType = assetFetch.response.headers.get("content-type") || "application/octet-stream";
    const bodyText = assetFetch.buffer.toString("utf8");
    const playableAnimationId = extractPlayableAnimationId(bodyText);

    if (isAuthRequiredResponse(bodyText)) {
      return sendToolRuntimeError(req, res, { tool: "animations", assetId: id, error: new Error("Roblox asset delivery requested server authentication."), status: 502 });
    }

    if (!assetFetch.response.ok) {
      return res.status(404).json({
        error: "Animation asset was not found",
      });
    }

    const extension = guessRobloxAssetFileExtension(contentType, assetFetch.buffer);
    const fileName = `roblox-animation-${id}.${extension}`;
    const download = req.query.download === "1" || req.query.format === "file";

    if (download) {
      await safeIncrementDailyUsage();

      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
      res.setHeader("X-Roblox-Asset-Id", id);

      return res.send(assetFetch.buffer);
    }

    // Once Roblox has supplied the file, return the established response
    // shape while recording the verified result for the public activity feed.
    await emitToolActivityForRequest(req, "animation-spoofer", getRequestActivityParam(req, "displayName", displayNameLength));
    return res.json({
      ok: true,
      type: "Animation Ready",
      title: "Animation Preview Loaded",
      subtitle: "Animation asset resolved successfully. Use the download button to grab the file from this server.",
      assetId: id,
      playableAnimationId: playableAnimationId || "",
      fileName,
      thumbnailUrl: null,
      downloadUrl: "/api/animation?id=" + encodeURIComponent(id) + "&download=1",
      catalogUrl: `https://www.roblox.com/catalog/${id}`,
      studioUri: `rbxassetid://${id}`,
    });
  } catch (error) {
    console.error("Animation fetch failed:", error);
    return sendToolRuntimeError(req, res, { tool: "animations", assetId: id, error, status: 502 });
  }
}

app.get("/api/animation", handleAnimationRequest);
app.get("/animation", handleAnimationRequest);

async function handleAudioRequest(req, res) {
  const rawInput = String(req.query.input || req.query.url || req.query.id || "").trim();
  const id = extractRobloxAssetIdFromInput(rawInput);

  if (!/^[0-9]+$/.test(id)) {
    return res.status(400).json({ error: "Invalid or missing Roblox audio asset id" });
  }

  try {
    const assetUrl = `https://assetdelivery.roblox.com/v1/asset/?id=${id}`;
    const assetFetch = await fetchBuffer(assetUrl);
    const contentType = assetFetch.response.headers.get("content-type") || "application/octet-stream";
    const audioMime = detectAudioMime(contentType, assetFetch.buffer);
    const bodyText = assetFetch.buffer.toString("utf8");

    if (isAuthRequiredResponse(bodyText)) {
      return sendToolRuntimeError(req, res, { tool: "audio", assetId: id, error: new Error("Roblox asset delivery requested server authentication."), status: 502 });
    }

    if (!assetFetch.response.ok || !audioMime) {
      return res.status(404).json({
        error: "Audio asset was not found or could not be downloaded.",
      });
    }

    const extension = audioExtensionFromMime(audioMime);
    const fileName = `roblox-audio-${id}.${extension}`;
    const download = req.query.download === "1" || String(req.query.format || "").trim().toLowerCase() === "file";
    const stream = req.query.stream === "1";

    if (download || stream) {
      if (download) {
        await safeIncrementDailyUsage();
        res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
        trackDailyQuest(await tryGetAuthenticatedUser(req), "free_asset_download", "audio:" + id);
      }

      res.setHeader("Content-Type", audioMime);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Roblox-Asset-Id", id);

      return res.send(assetFetch.buffer);
    }

    const thumbnailUrl = await getRobloxAssetThumbnailUrl(id);
    await emitToolActivityForRequest(req, "audio-downloader", getRequestActivityParam(req, "displayName", displayNameLength));

    return res.json({
      ok: true,
      type: "Audio Asset",
      title: "Audio Ready",
      subtitle: "Audio asset resolved successfully. Preview it below or download the file from this server.",
      assetId: id,
      fileName,
      mime: audioMime,
      thumbnailUrl,
      streamUrl: buildRelativeAudioRouteUrl(req, id, { stream: "1" }),
      downloadUrl: buildRelativeAudioRouteUrl(req, id, { download: "1" }),
      catalogUrl: `https://www.roblox.com/library/${id}`,
      studioUri: `rbxassetid://${id}`,
    });
  } catch (error) {
    console.error("Audio fetch failed:", error);
    return sendToolRuntimeError(req, res, { tool: "audio", assetId: id, error, status: 502 });
  }
}

app.get("/api/audio", handleAudioRequest);
app.get("/audio", handleAudioRequest);

app.get("/ugc-obj", async (req, res) => {
  const id = String(req.query.id || "").trim();
  const itemMode = String(req.query.mode || "ugc").trim().toLowerCase() === "classic" ? "classic" : "ugc";

  if (!/^[0-9]+$/.test(id)) {
    return res.status(400).json({ error: "Invalid or missing UGC asset id" });
  }

  try {
    const assetUrl = `https://assetdelivery.roblox.com/v1/asset/?id=${id}`;
    const assetFetch = await fetchBuffer(assetUrl);
    const assetText = assetFetch.buffer.toString("utf8");
    const debug = req.query.debug === "1";

    if (isAuthRequiredResponse(assetText)) {
      return sendToolRuntimeError(req, res, { tool: "ugc", assetId: id, error: new Error("Roblox asset delivery requested server authentication."), status: 502 });
    }

    const directVersion = assetFetch.buffer.subarray(0, 16).toString("ascii");
    let meshAssets;

    if (directVersion.startsWith("version ")) {
      meshAssets = [{
        assetId: id,
        buffer: assetFetch.buffer,
        response: assetFetch.response,
      }];
    } else if (itemMode === "classic") {
      const primaryMesh = await resolveMeshAssetFromRobloxAsset(id, { maxDepth: 5 });
      meshAssets = primaryMesh ? [primaryMesh] : [];
    } else {
      meshAssets = await resolveAllMeshAssetsFromRobloxAsset(id, { maxDepth: 5 });
    }

    if (!meshAssets?.length) {
      if (debug) {
        return res.status(404).json({
          error: "No mesh id found",
          asset: describeAssetBuffer(assetFetch.buffer),
        });
      }

      return res.status(404).json({
        error: "No downloadable mesh was found in that UGC asset. Try the catalog item ID or the mesh asset ID.",
      });
    }

    const meshId = meshAssets[0].assetId;
    const meshIds = meshAssets.map((entry) => entry.assetId);

    let meshObj;

    try {
      if (meshAssets.length === 1) {
        meshObj = await parseRobloxMeshToObj(meshAssets[0].buffer, meshAssets[0].assetId);
      } else {
        const objEntries = [];
        for (const meshAsset of meshAssets) {
          objEntries.push({
            meshId: meshAsset.assetId,
            objText: await parseRobloxMeshToObj(meshAsset.buffer, meshAsset.assetId),
          });
        }
        meshObj = mergeObjTexts(objEntries);
      }
    } catch (error) {
      if (debug) {
        return res.status(500).json({
          error: error.message,
          asset: describeAssetBuffer(assetFetch.buffer),
          mesh: describeAssetBuffer(meshAsset.buffer),
          meshId,
        });
      }
      throw error;
    }

    await safeIncrementDailyUsage();
    await emitToolActivityForRequest(req, "ugc-downloader", getRequestActivityParam(req, "displayName", displayNameLength));

    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Disposition", `attachment; filename="rblxtools-ugc-${id}.obj"`);
    res.setHeader("X-Roblox-Mesh-Id", meshId);
    res.setHeader("X-Roblox-Mesh-Ids", meshIds.join(","));
    trackDailyQuest(await tryGetAuthenticatedUser(req), "ugc_preview", "roblox:" + id);

    return res.send(meshObj);
  } catch (error) {
    console.error("UGC OBJ fetch failed:", error);
    return sendToolRuntimeError(req, res, { tool: "ugc", assetId: id, error, status: 502 });
  }
});

// ------------------------------
// LIVE CHAT
// ------------------------------
const rooms = new Map();
const recentMessages = new Map();
const clearedChatRooms = new Map();
const roomSpecials = new Map();
const maxRecentMessages = 50;
const maxMessageLength = 500;
const displayNameLength = 24;
const usernameLength = 32;
const favoriteToolLength = 32;
const chatBioLength = 150;
const defaultChatRoom = "rblxtools-main";

// Keep chat history outside the read-only LiteSpeed document root so clears and
// 24-hour pruning persist across server restarts.
const chatHistoryPath = path.join(RBLXTOOLS_STATE_DIR, "chat-history.json");
const chatHistoryRetentionMs = 24 * 60 * 60 * 1000;
const chatHistoryPruneIntervalMs = 5 * 60 * 1000;

function getChatMessageTimestamp(message) {
  const parsed = Date.parse(String(message?.createdAt || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function pruneRecentMessages(messages, now = Date.now()) {
  const cutoff = now - chatHistoryRetentionMs;
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => message?.specialType !== "toolActivity" && getChatMessageTimestamp(message) >= cutoff)
    .slice(-maxRecentMessages);
}

function persistRecentMessages() {
  try {
    const persisted = readJsonFile(chatHistoryPath, { rooms: {}, clearedRooms: {} });
    const persistedClears = persisted && typeof persisted.clearedRooms === "object" ? persisted.clearedRooms : {};
    Object.entries(persistedClears).forEach(([room, clearedAt]) => {
      const timestamp = Date.parse(String(clearedAt || ""));
      const current = clearedChatRooms.get(room) || 0;
      if (Number.isFinite(timestamp) && timestamp > current) clearedChatRooms.set(room, timestamp);
    });
    const payload = {
      updatedAt: new Date().toISOString(),
      clearedRooms: Object.fromEntries(Array.from(clearedChatRooms.entries()).map(([room, timestamp]) => [room, new Date(timestamp).toISOString()])),
      rooms: Object.fromEntries(
        Array.from(recentMessages.entries())
          .map(([room, messages]) => [room, pruneRecentMessages(messages).filter((message) => getChatMessageTimestamp(message) > (clearedChatRooms.get(room) || 0))])
          .filter(([, messages]) => messages.length)
      ),
    };
    writeJsonFile(chatHistoryPath, payload);
  } catch (error) {
    console.error("[CHAT HISTORY] Could not persist chat history.", error);
  }
}

function persistRoomHistory(room) {
  const nextHistory = pruneRecentMessages(recentMessages.get(room) || []);
  if (nextHistory.length) {
    recentMessages.set(room, nextHistory);
  } else {
    recentMessages.delete(room);
  }
  persistRecentMessages();
}

function loadPersistedRecentMessages() {
  try {
    if (!fs.existsSync(chatHistoryPath)) {
      writeJsonFile(chatHistoryPath, { updatedAt: null, clearedRooms: {}, rooms: {} });
      return;
    }

    const parsed = JSON.parse(fs.readFileSync(chatHistoryPath, "utf8"));
    const persistedClears = parsed && typeof parsed.clearedRooms === "object" ? parsed.clearedRooms : {};
    Object.entries(persistedClears).forEach(([room, clearedAt]) => {
      const timestamp = Date.parse(String(clearedAt || ""));
      if (Number.isFinite(timestamp)) clearedChatRooms.set(room, timestamp);
    });
    const roomEntries = parsed && typeof parsed === "object" && parsed.rooms && typeof parsed.rooms === "object"
      ? Object.entries(parsed.rooms)
      : [];

    roomEntries.forEach(([room, messages]) => {
      const nextHistory = pruneRecentMessages(messages).filter((message) => getChatMessageTimestamp(message) > (clearedChatRooms.get(room) || 0));
      if (nextHistory.length) {
        recentMessages.set(room, nextHistory);
      }
    });

    persistRecentMessages();
  } catch (error) {
    console.error("[CHAT HISTORY] Could not load chat history.", error);
    recentMessages.clear();
  }
}


function getRoomSpecialState(room) {
  if (!roomSpecials.has(room)) {
    roomSpecials.set(room, {
      claimDrop: null,
      claimDropTimeout: null,
      chatRain: null,
      rainTimeout: null,
    });
  }

  return roomSpecials.get(room);
}

function serializeClaimDrop(drop) {
  if (!drop) return null;

  const remainingClaims = Math.max(0, drop.maxClaims - drop.claimedBy.length);
  return {
    id: drop.id,
    title: drop.title,
    rewardType: drop.rewardType || "plus",
    amount: drop.amount || drop.days,
    days: drop.amount || drop.days,
    maxClaims: drop.maxClaims,
    remainingClaims,
    expiresAt: drop.expiresAt,
    createdAt: drop.createdAt,
    createdBy: drop.createdBy
      ? {
          id: drop.createdBy.id,
          displayName: drop.createdBy.displayName,
          username: drop.createdBy.username,
          avatarUrl: drop.createdBy.avatarUrl,
        }
      : null,
    ended: Boolean(drop.ended),
    claimedBy: drop.claimedBy.map((entry) => ({
      userId: entry.userId,
      username: entry.username,
      displayName: entry.displayName,
      claimedAt: entry.claimedAt,
    })),
  };
}

function updateRecentClaimDropMessages(room, drop) {
  const history = recentMessages.get(room) || [];
  if (!history.length) {
    return;
  }

  const serialized = serializeClaimDrop(drop);
  const nextHistory = history.map((message) => {
    if (!message || message.specialType !== "claimDrop") {
      return message;
    }

    return {
      ...message,
      claimDrop: serialized,
    };
  });

  recentMessages.set(room, nextHistory.slice(-maxRecentMessages));
  persistRoomHistory(room);
  io.to(room).emit("chat-history", projectChatHistory(recentMessages.get(room) || []));
}

function serializeChatRain(rain) {
  if (!rain) return null;

  return {
    id: rain.id,
    title: rain.title,
    rewardType: rain.rewardType || "plus",
    amount: rain.amount || rain.days,
    days: rain.amount || rain.days,
    winnersCount: rain.winnersCount,
    expiresAt: rain.expiresAt,
    createdAt: rain.createdAt,
    createdBy: rain.createdBy
      ? {
          id: rain.createdBy.id,
          displayName: rain.createdBy.displayName,
          username: rain.createdBy.username,
          avatarUrl: rain.createdBy.avatarUrl,
        }
      : null,
    participantCount: rain.participants.length,
    participants: rain.participants.map((entry) => ({
      userId: entry.userId,
      username: entry.username,
      displayName: entry.displayName,
      joinedAt: entry.joinedAt,
    })),
    ended: Boolean(rain.ended),
    winners: (rain.winners || []).map((entry) => ({
      userId: entry.userId,
      username: entry.username,
      displayName: entry.displayName,
      expiresAt: entry.expiresAt || null,
    })),
  };
}

function emitRoomSpecials(room) {
  const state = getRoomSpecialState(room);
  io.to(room).emit("room-specials", publicIdentityProjection({
    serverNow: new Date().toISOString(),
    claimDrop: serializeClaimDrop(state.claimDrop),
    chatRain: serializeChatRain(state.chatRain),
  }, null, readCommunityProfiles()));
}

function finalizeClaimDrop(room, reason = "expired") {
  const state = getRoomSpecialState(room);
  const drop = state.claimDrop;
  if (!drop) {
    return null;
  }

  if (state.claimDropTimeout) {
    clearTimeout(state.claimDropTimeout);
    state.claimDropTimeout = null;
  }

  const hadClaims = Array.isArray(drop.claimedBy) && drop.claimedBy.length > 0;
  drop.ended = true;
  updateRecentClaimDropMessages(room, drop);
  state.claimDrop = null;
  emitRoomSpecials(room);

  if (reason === "expired" && !hadClaims) {
    emitSpecialAnnouncement(room, "No one claimed the Plus drop before it ended.");
  }

  return drop;
}

function createChatRoomMessage(profile, payload = {}) {
  return {
    id: randomUUID(),
    text: cleanText(payload.text, maxMessageLength),
    name: profile.displayName,
    displayName: profile.displayName,
    username: profile.username,
    userId: profile.userId,
    avatarUrl: profile.avatarUrl,
    bio: cleanText(profile.bio, chatBioLength),
    isPlus: profile.isPlus,
    isGuest: profile.isGuest,
    plan: profile.plan,
    favoriteTools: profile.favoriteTools,
    heartUserIds: Array.isArray(payload.heartUserIds)
      ? payload.heartUserIds.map((value) => cleanText(value, 120)).filter(Boolean).slice(0, 500)
      : [],
    replyTo: sanitizeReplyPayload(payload.replyTo),
    system: Boolean(payload.system),
    moderationChatBanned: Boolean(payload.moderationChatBanned || profile.moderationChatBanned),
    moderationTimeoutUntil: payload.moderationTimeoutUntil || profile.moderationTimeoutUntil || null,
    moderationTimeoutReason: cleanText(payload.moderationTimeoutReason || profile.moderationTimeoutReason, 280),
    specialType: payload.specialType || "",
    claimDrop: payload.claimDrop ? serializeClaimDrop(payload.claimDrop) : null,
    createdAt: new Date().toISOString(),
  };
}

function pushRoomMessage(room, message) {
  const history = recentMessages.get(room) || [];
  history.push(message);
  recentMessages.set(room, history.slice(-maxRecentMessages));
  persistRoomHistory(room);
  io.to(room).emit("chat-message", projectChatHistory(history).at(-1));
}

function clearRoomMessages(room) {
  clearedChatRooms.set(room, Date.now());
  recentMessages.delete(room);
  persistRoomHistory(room);
  io.to(room).emit("chat-history", []);
}

function emitSpecialAnnouncement(room, text) {
  const message = createChatRoomMessage({
    userId: "system",
    displayName: "RBLXTools Bot",
    username: "rblxtools-bot",
    avatarUrl: "",
    isPlus: false,
    isGuest: false,
    plan: "free",
    favoriteTools: [],
  }, {
    text,
    system: true,
  });

  pushRoomMessage(room, message);
}

const allowedToolActivityLabels = {
  "template-downloader": "Clothing",
  "background-changer": "Background Changer",
  "ugc-downloader": "UGC",
  "media-downloader": "Media",
  "audio-downloader": "Audio",
  "animation-spoofer": "Animations",
  "game-launcher": "Game Joiner",
};

function normalizeToolActivityKey(value) {
  return cleanText(value, 80)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function getToolActivityActorName(user, fallbackDisplayName) {
  const fallback = cleanText(fallbackDisplayName, displayNameLength);
  if (fallback) {
    return fallback;
  }

  if (user) {
    return getActionTargetLabel(user);
  }

  return "Guest";
}

function getToolActivityAssetIdFromRequest(req) {
  const sources = [
    req?.query?.assetId, req?.query?.id, req?.query?.input, req?.query?.url,
    req?.body?.assetId, req?.body?.id, req?.body?.input, req?.body?.url,
  ];
  for (const source of sources) {
    const resolved = extractRobloxAssetIdFromInput(String(source || ""));
    if (resolved) return resolved;
  }
  return "";
}

async function emitToolActivityForRequest(req, toolKey, fallbackDisplayName) {
  // Analytics, rewards, and identity lookups are post-download side effects.
  // They must never turn a successfully retrieved Roblox asset into a failed
  // tool request when an auth or data provider is briefly unavailable.
  try {
    const user = await tryGetAuthenticatedUser(req);
    const displayNameHeader = getRequestActivityHeader(req, "x-rblx-display-name", displayNameLength);
    const usernameHeader = getRequestActivityHeader(req, "x-rblx-username", usernameLength);
    const emailNameHeader = getRequestActivityEmailName(req);
    const actorDisplayName = getToolActivityActorName(
      user,
      fallbackDisplayName || displayNameHeader || usernameHeader || emailNameHeader
    );
    const normalizedToolKey = normalizeToolActivityKey(toolKey);

    // Every completed server request is the authoritative public activity
    // event. Client events only keep the current page feeling immediate.
    // Preview image requests themselves are deliberately excluded so viewing
    // a card can never manufacture a new activity entry.
    if (String(req?.query?.activityPreview || "") !== "1") {
      await recordPublicToolActivity({
        toolKey: normalizedToolKey,
        user,
        fallbackName: actorDisplayName,
        assetId: getToolActivityAssetIdFromRequest(req),
        preview: {},
      });
    }

    // This used to feed only the retired Community Chat activity line. Record
    // the completed action in the rewards ledger instead so tool usage remains
    // attributable to its member and can power the public leaderboard.
    if (user?.id) {
      const activityId = cleanText(
        req.get("X-RBLXTools-Action-Id") || req.body?.requestId || req.query?.requestId || req.body?.taskId || req.query?.taskId || "",
        120
      ) || randomUUID();
      const membership = await resolveMembershipSnapshot(user).catch(() => null);
      trackDailyQuest(user, "tool_use", `${normalizedToolKey}:${activityId}`, { tool: normalizedToolKey });
      rewardsEngine.recordActivity({
        userId: user.id,
        sourceKey: `tool-use:${normalizedToolKey}:${user.id}:${activityId}`,
        action: "eligible_tool_use",
        title: `${allowedToolActivityLabels[normalizedToolKey] || "Creator tool"} completed`,
        amount: rewardsEngine.getConfig().xp.eligibleToolUse,
        note: "Completed creator-tool action",
        metadata: { tool: normalizedToolKey },
        limitKey: "eligibleToolUsesPerDay",
        xpMultiplier: getPaidXpMultiplier(membership),
      });
    }

    return emitToolActivity(defaultChatRoom, toolKey, actorDisplayName);
  } catch (error) {
    console.error("Tool activity logging failed:", error?.message || error);
    return null;
  }
}

function emitToolActivity() {
  // Tool usage is no longer posted into Community Chat.
  return null;
}

function getActionTargetLabel(user) {
  const emailName = String(user?.email || "").split("@")[0].trim();
  const metadata = user?.user_metadata || user?.raw_user_meta_data || user?.metadata || {};
  return cleanText(readCommunityProfiles()[user?.id]?.displayName || user?.display_name || user?.displayName || user?.username || user?.name || user?.full_name || user?.fullName || metadata?.display_name || metadata?.displayName || metadata?.username || metadata?.full_name || metadata?.fullName || metadata?.name || emailName || user?.id || "Member", displayNameLength) || "Member";
}

function formatDurationLabel(totalSeconds) {
  const safeSeconds = Math.max(0, Number.parseInt(String(totalSeconds || 0), 10) || 0);
  const days = Math.floor(safeSeconds / 86400);
  const hours = Math.floor((safeSeconds % 86400) / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const parts = [];

  if (days) parts.push(days + "d");
  if (hours) parts.push(hours + "h");
  if (minutes) parts.push(minutes + "m");
  if (!parts.length) parts.push("0m");

  return parts.join(" ");
}

function updateRecentMessagesForUser(room, userId, updater) {
  if (!room || !userId || typeof updater !== "function") {
    return;
  }

  const history = recentMessages.get(room) || [];
  if (!history.length) {
    return;
  }

  const nextHistory = history.map((message) => {
    if (!message || String(message.userId || "") !== String(userId)) {
      return message;
    }

    return updater({ ...message }) || message;
  });

  recentMessages.set(room, nextHistory.slice(-maxRecentMessages));
  io.to(room).emit("chat-history", projectChatHistory(recentMessages.get(room) || []));
}

async function refreshModerationStateForConnectedUser(targetUser) {
  if (!targetUser?.id || !io?.sockets?.sockets) {
    return;
  }

  const refreshes = [];
  io.sockets.sockets.forEach((socket) => {
    if (!socket?.data || String(socket.data.currentUserId || "") !== String(targetUser.id)) {
      return;
    }

    refreshes.push(
      summarizeModerationForTarget(targetUser, socket.data.currentDeviceId || "")
        .then((moderation) => {
          socket.emit("moderation-state", moderation);
          if (moderation.websiteBlacklisted) setTimeout(() => socket.disconnect(true), 150).unref();
        })
        .catch(() => null)
    );
  });

  await Promise.all(refreshes);
}

loadPersistedRecentMessages();

const chatHistoryPruneTimer = setInterval(() => {
  recentMessages.forEach((messages, room) => {
    const nextHistory = pruneRecentMessages(messages);
    if (nextHistory.length) {
      recentMessages.set(room, nextHistory);
    } else {
      recentMessages.delete(room);
    }
  });
  persistRecentMessages();
}, chatHistoryPruneIntervalMs);

if (typeof chatHistoryPruneTimer.unref === "function") {
  chatHistoryPruneTimer.unref();
}

function emitModerationLog(room, text) {
  emitSpecialAnnouncement(room || defaultChatRoom, text);
}

function updateConnectedMemberProfile(room, userId, updater) {
  const users = rooms.get(room);
  if (!users || !userId || typeof updater !== "function") {
    return false;
  }

  let updated = false;
  users.forEach((profile, socketId) => {
    if (!profile || profile.userId !== userId) {
      return;
    }

    const nextProfile = updater({ ...profile }) || profile;
    users.set(socketId, nextProfile);
    updated = true;
  });

  if (updated) {
    io.to(room).emit("room-users", publicIdentityProjection(getUsers(room), null, readCommunityProfiles()));
  }

  return updated;
}

async function refreshMembershipStateForConnectedUser(targetUser) {
  if (!targetUser?.id) {
    return null;
  }

  const publicUser = await buildResolvedPublicUser(targetUser);
  const isPlus = Boolean(publicUser.premiumActive);
  const plan = publicUser.plan || "free";

  updateConnectedMemberProfile(defaultChatRoom, targetUser.id, (profile) => ({
    ...profile,
    isPlus,
    plan,
  }));

  updateRecentMessagesForUser(defaultChatRoom, targetUser.id, (message) => ({
    ...message,
    isPlus,
    plan,
    badge: plan === "pro" ? "Pro" : (isPlus ? "Plus" : "Free Plan"),
  }));

  emitToUserInRoom(defaultChatRoom, targetUser.id, "membership-state", {
    ok: true,
    user: publicUser,
    plan,
    premiumActive: isPlus,
    proActive: plan === "pro",
    stripeSubscriptionStatus: publicUser.stripeSubscriptionStatus || null,
    complimentaryExpiresAt: publicUser.complimentaryExpiresAt || null,
    membershipSource: publicUser.membershipSource || null,
    plusDaysTotal: publicUser.plusDaysTotal != null ? publicUser.plusDaysTotal : null,
    plusDaysLeft: publicUser.plusDaysLeft != null ? publicUser.plusDaysLeft : 0,
    plusExpiresAt: publicUser.plusExpiresAt || null,
    currentPeriodStartAt: publicUser.currentPeriodStartAt || null,
    currentPeriodEndAt: publicUser.currentPeriodEndAt || null,
  });

  await refreshModerationStateForConnectedUser(targetUser);
  return publicUser;
}

function emitToUserInRoom(room, userId, eventName, payload) {
  const users = rooms.get(room);
  if (!users || !userId) {
    return 0;
  }

  let sent = 0;
  users.forEach((profile, socketId) => {
    if (!profile || profile.userId !== userId) {
      return;
    }

    const targetSocket = io.sockets.sockets.get(socketId);
    if (!targetSocket) {
      return;
    }

    targetSocket.emit(eventName, payload);
    sent += 1;
  });

  return sent;
}

async function finalizeChatRain(room, reason = "completed") {
  const state = getRoomSpecialState(room);
  const rain = state.chatRain;
  if (!rain || rain.ended) {
    return null;
  }

  rain.ended = true;
  if (state.rainTimeout) {
    clearTimeout(state.rainTimeout);
    state.rainTimeout = null;
  }

  const shuffled = [...rain.participants].sort(() => Math.random() - 0.5);
  const winners = shuffled.slice(0, Math.max(1, Math.min(rain.winnersCount, shuffled.length)));
  const grantedWinners = [];

  for (const winner of winners) {
    try {
      const rewardType = rain.rewardType || "plus";
      const rewardAmount = Number(rain.amount || rain.days || DEFAULT_COMPLIMENTARY_PLUS_DAYS);
      const grantResult = rewardType === "tokens"
        ? await grantAITokensToUser(winner.userId, rewardAmount)
        : rewardType === "pro"
          ? await grantComplimentaryProToUser(winner.userId, rewardAmount)
          : await grantComplimentaryPlusToUser(winner.userId, rewardAmount);
      const rewardLabel = rewardType === "tokens" ? rewardAmount + " AI tokens" : rewardType === "pro" ? "Pro for " + grantResult.days + " days" : "Plus for " + grantResult.days + " days";
      await refreshMembershipStateForConnectedUser(grantResult.user || { ...winner, id: winner.userId });
      emitToUserInRoom(room, winner.userId, "special-action-result", {
        type: "chat-rain",
        ok: true,
        awarded: true,
        message: "You won chat rain and received " + rewardLabel + ".",
        days: grantResult.days || 0,
        expiresAt: grantResult.expiresAt || null,
      });
      grantedWinners.push({
        userId: winner.userId,
        username: winner.username,
        displayName: winner.displayName,
        expiresAt: grantResult.expiresAt || null,
      });
    } catch (error) {
      console.error("Chat rain grant failed:", error.message);
    }
  }

  rain.winners = grantedWinners;
  if (grantedWinners.length) {
    grantedWinners.forEach((winner) => {
      emitSpecialAnnouncement(
        room,
        winner.displayName + " just won " + (rain.rewardType === "tokens" ? String(rain.amount) + " AI tokens" : (rain.rewardType === "pro" ? "a Pro membership" : "a Plus subscription")) + " from chat rain."
      );
    });
  } else {
    emitSpecialAnnouncement(room, "Chat rain ended with no valid winners.");
  }

  emitRoomSpecials(room);

  if (reason === "completed" || reason === "cancelled") {
    setTimeout(() => {
      const latestState = getRoomSpecialState(room);
      if (latestState.chatRain && latestState.chatRain.id === rain.id) {
        latestState.chatRain = null;
        emitRoomSpecials(room);
      }
    }, 20000);
  }

  return rain;
}

io.on("connection", (socket) => {
  let currentRoom = null;
  let memberProfile = createDefaultChatMemberProfile();
  let authenticatedUser = null;
  let currentDeviceId = "";

  socket.on("join-room", async (payload = {}) => {
    const { room = "main" } = payload || {};
    const cleanRoom = cleanText(room, 40) || "main";
    currentDeviceId = getPayloadDeviceId(payload);
    authenticatedUser = await getAuthenticatedSocketUser(socket, payload);
    socket.data.currentDeviceId = currentDeviceId || "";
    socket.data.currentUserId = authenticatedUser?.id || "";

    if (authenticatedUser && currentDeviceId) {
      await linkDeviceToUser(authenticatedUser, currentDeviceId).catch(() => null);
    }

    const moderation = await summarizeModerationForTarget(authenticatedUser, currentDeviceId);
    socket.emit("moderation-state", moderation);
    if (moderation.websiteBlacklisted) {
      socket.emit("special-action-result", {
        type: "site-blacklist",
        ok: false,
        error: moderation.websiteBlacklistReason || "This device is blocked from using the website.",
      });
      return;
    }

    memberProfile = await buildChatMemberProfile(payload, authenticatedUser);
    currentRoom = cleanRoom;

    socket.join(currentRoom);
    addUser(currentRoom, socket.id, memberProfile);

    socket.emit("chat-history", projectChatHistory(recentMessages.get(currentRoom) || []));
    emitRoomSpecials(currentRoom);
    io.to(currentRoom).emit("room-users", publicIdentityProjection(getUsers(currentRoom), null, readCommunityProfiles()));
  });

  socket.on("chat-message", async (payload = {}) => {
    if (!currentRoom) return;
    if (!authenticatedUser) {
      authenticatedUser = await getAuthenticatedSocketUser(socket, payload);
    }
    if (!authenticatedUser) {
      socket.emit("special-action-result", {
        type: "authentication",
        ok: false,
        error: "Log in or sign up to use live chat.",
      });
      return;
    }

    memberProfile = await buildChatMemberProfile(payload, authenticatedUser);
    addUser(currentRoom, socket.id, memberProfile);

    const moderation = await summarizeModerationForTarget(authenticatedUser, currentDeviceId);
    socket.emit("moderation-state", moderation);
    if (moderation.websiteBlacklisted) {
      socket.emit("special-action-result", {
        type: "site-blacklist",
        ok: false,
        error: moderation.websiteBlacklistReason || "This device is blocked from using the website.",
      });
      return;
    }

    if (moderation.chatBanned) {
      socket.emit("special-action-result", {
        type: "chat-ban",
        ok: false,
        error: moderation.chatBanReason || "You are banned from chat.",
      });
      return;
    }

    if (moderation.chatTimeoutUntil && new Date(moderation.chatTimeoutUntil).getTime() > Date.now()) {
      socket.emit("special-action-result", {
        type: "chat-timeout",
        ok: false,
        error: "You are timed out from chat until " + new Date(moderation.chatTimeoutUntil).toLocaleString() + ".",
        expiresAt: moderation.chatTimeoutUntil,
      });
      return;
    }

    const cleanMessage = cleanText(payload.text, maxMessageLength);
    if (!cleanMessage) return;

    if (cleanMessage.toLowerCase() === "/clear") {
      if (!isAdminUser(authenticatedUser)) {
        socket.emit("special-action-result", {
          type: "chat-command",
          ok: false,
          error: "Only admins can use /clear.",
        });
        return;
      }
      clearRoomMessages(currentRoom);
      socket.emit("special-action-result", {
        type: "chat-command",
        ok: true,
        message: "Live chat cleared.",
      });
      return;
    }

    addUser(currentRoom, socket.id, memberProfile);

    const message = createChatRoomMessage(memberProfile, {
      text: cleanMessage,
      replyTo: payload.replyTo,
    });

    if (currentRoom === defaultChatRoom) trackDailyQuest(authenticatedUser, "global_chat", message.id, { plus: /\bplus\b/i.test(message.text || "") });
    pushRoomMessage(currentRoom, message);
  });

  socket.on("chat-react", async (payload = {}) => {
    if (!currentRoom) return;
    if (!authenticatedUser) {
      authenticatedUser = await getAuthenticatedSocketUser(socket, payload);
    }
    if (!authenticatedUser) {
      socket.emit("special-action-result", { type: "authentication", ok: false, error: "Log in or sign up to react in live chat." });
      return;
    }
    const messageId = cleanText(payload.messageId, 120);
    if (!messageId) return;
    const history = recentMessages.get(currentRoom) || [];
    const message = history.find((entry) => String(entry?.id || "") === messageId);
    if (!message || message.system) return;
    const userId = String(authenticatedUser.id || "").trim();
    const hearts = Array.isArray(message.heartUserIds) ? message.heartUserIds.map(String) : [];
    message.heartUserIds = hearts.includes(userId) ? hearts.filter((value) => value !== userId) : hearts.concat(userId).slice(-500);
    persistRoomHistory(currentRoom);
    io.to(currentRoom).emit("chat-history", projectChatHistory(recentMessages.get(currentRoom) || []));
  });

  socket.on("claim-plus-drop", async () => {
    if (!currentRoom) return;

    const state = getRoomSpecialState(currentRoom);
    const drop = state.claimDrop;
    var rewardType = drop && drop.rewardType || "plus";
    var rewardLabel = rewardType === "tokens" ? "AI token" : rewardType === "pro" ? "Pro" : "Plus";
    if (!drop) {
      socket.emit("special-action-result", {
        type: "claim-drop",
        ok: false,
        error: "There is no active " + rewardLabel + " drop right now.",
      });
      return;
    }

    if (new Date(drop.expiresAt).getTime() <= Date.now()) {
      finalizeClaimDrop(currentRoom, "expired");
      socket.emit("special-action-result", {
        type: "claim-drop",
        ok: false,
        error: "That " + rewardLabel + " drop already expired.",
      });
      return;
    }

    if (!memberProfile.userId || memberProfile.isGuest) {
      socket.emit("special-action-result", {
        type: "claim-drop",
        ok: false,
        error: "You need a real account to claim this reward.",
      });
      return;
    }

    if (rewardType === "plus" && (memberProfile.isPlus || String(memberProfile.plan || "").toLowerCase() === "plus")) {
      socket.emit("special-action-result", {
        type: "claim-drop",
        ok: false,
        error: "You already own Plus.",
      });
      return;
    }

    if (drop.claimedBy.some((entry) => entry.userId === memberProfile.userId)) {
      socket.emit("special-action-result", {
        type: "claim-drop",
        ok: false,
        error: "You already claimed this drop.",
      });
      return;
    }

    if (drop.claimedBy.length >= drop.maxClaims) {
      finalizeClaimDrop(currentRoom, "claimed-out");
      socket.emit("special-action-result", {
        type: "claim-drop",
        ok: false,
        error: "That " + rewardLabel + " drop is already fully claimed.",
      });
      return;
    }

    try {
      const rewardAmount = Number(drop.amount || drop.days || DEFAULT_COMPLIMENTARY_PLUS_DAYS);
      const grantResult = rewardType === "tokens"
        ? await grantAITokensToUser(memberProfile.userId, rewardAmount)
        : rewardType === "pro"
          ? await grantComplimentaryProToUser(memberProfile.userId, rewardAmount)
          : await grantComplimentaryPlusToUser(memberProfile.userId, rewardAmount);
      if (rewardType !== "tokens") { memberProfile.isPlus = true; memberProfile.plan = rewardType; }
      await refreshMembershipStateForConnectedUser(grantResult.user || { ...memberProfile, id: memberProfile.userId });
      drop.claimedBy.push({
        userId: memberProfile.userId,
        username: memberProfile.username,
        displayName: memberProfile.displayName,
        claimedAt: new Date().toISOString(),
      });
      updateRecentClaimDropMessages(currentRoom, drop);

      socket.emit("special-action-result", {
        type: "claim-drop",
        ok: true,
        message: rewardType === "tokens" ? "You claimed " + grantResult.amount + " AI tokens." : "You claimed " + rewardLabel + " for " + grantResult.days + " days.",
        awarded: true,
        days: grantResult.days || 0,
        expiresAt: grantResult.expiresAt || null,
      });
      emitSpecialAnnouncement(
        currentRoom,
        memberProfile.displayName + " just claimed " + (rewardType === "tokens" ? grantResult.amount + " AI tokens." : "a " + rewardLabel + " membership for " + grantResult.days + " days.")
      );

      if (drop.claimedBy.length >= drop.maxClaims) {
        finalizeClaimDrop(currentRoom, "claimed-out");
      } else {
        emitRoomSpecials(currentRoom);
      }
    } catch (error) {
      socket.emit("special-action-result", {
        type: "claim-drop",
        ok: false,
        error: "Could not claim this reward right now.",
      });
    }
  });

  socket.on("join-chat-rain", () => {
    if (!currentRoom) return;

    const state = getRoomSpecialState(currentRoom);
    const rain = state.chatRain;
    if (!rain || rain.ended) {
      socket.emit("special-action-result", {
        type: "chat-rain",
        ok: false,
        error: "There is no active chat rain right now.",
      });
      return;
    }

    if (new Date(rain.expiresAt).getTime() <= Date.now()) {
      finalizeChatRain(currentRoom, "completed").catch((error) => {
        console.error("Finalize expired chat rain failed:", error.message);
      });
      socket.emit("special-action-result", {
        type: "chat-rain",
        ok: false,
        error: "That chat rain already ended.",
      });
      return;
    }

    if (!memberProfile.userId || memberProfile.isGuest) {
      socket.emit("special-action-result", {
        type: "chat-rain",
        ok: false,
        error: "You need a real account to join chat rain.",
      });
      return;
    }

    if (memberProfile.isPlus || String(memberProfile.plan || "").toLowerCase() === "plus") {
      socket.emit("special-action-result", {
        type: "chat-rain",
        ok: false,
        error: "You already own Plus.",
      });
      return;
    }

    if (rain.participants.some((entry) => entry.userId === memberProfile.userId)) {
      socket.emit("special-action-result", {
        type: "chat-rain",
        ok: false,
        error: "You already joined this chat rain.",
      });
      return;
    }

    rain.participants.push({
      userId: memberProfile.userId,
      username: memberProfile.username,
      displayName: memberProfile.displayName,
      joinedAt: new Date().toISOString(),
    });
    emitSpecialAnnouncement(currentRoom, memberProfile.displayName + " has joined chat rain.");

    socket.emit("special-action-result", {
      type: "chat-rain",
      ok: true,
      message: "You joined the chat rain.",
      joined: true,
      participantCount: rain.participants.length,
    });

    emitRoomSpecials(currentRoom);
  });

  socket.on("disconnect", () => {
    if (!currentRoom) return;

    removeUser(currentRoom, socket.id);
    io.to(currentRoom).emit("room-users", publicIdentityProjection(getUsers(currentRoom), null, readCommunityProfiles()));
  });
});

function cleanText(value, maxLength) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function createDefaultChatMemberProfile() {
  return {
    userId: "",
    displayName: "Guest",
    username: "Guest",
    avatarUrl: "",
    bio: "",
    isPlus: false,
    isGuest: true,
    plan: "guest",
    favoriteTools: [],
  };
}

function sanitizeFavoriteTools(value) {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => cleanText(item, favoriteToolLength))
    .filter(Boolean)
    .slice(0, 5);
}

function sanitizeChatMemberProfile(payload) {
  const displayName = cleanText(
    payload.displayName || payload.name || payload.username || "Guest",
    displayNameLength
  ) || "Guest";
  const username = cleanText(payload.username || displayName, usernameLength) || displayName;
  const userId = cleanText(payload.userId || username, 80) || username;
  const avatarUrl = cleanText(payload.avatarUrl, 500);
  const bio = cleanText(payload.bio, chatBioLength);
  const isPlus = Boolean(payload.isPlus);
  const isGuest = Boolean(payload.isGuest) || /^guest-/i.test(displayName);
  const favoriteTools = sanitizeFavoriteTools(payload.favoriteTools);
  const planValue = cleanText(payload.plan, 24).toLowerCase();
  const plan = isGuest ? "guest" : (planValue || (isPlus ? "plus" : "free"));

  return {
    userId,
    displayName,
    username,
    avatarUrl,
    bio,
    isPlus,
    isGuest,
    plan,
    favoriteTools,
  };
}

function sanitizeReplyPayload(replyTo) {
  if (!replyTo || typeof replyTo !== "object") {
    return null;
  }

  const id = cleanText(replyTo.id, 80);
  const displayName = cleanText(replyTo.displayName || replyTo.name, displayNameLength);
  const username = cleanText(replyTo.username || replyTo.displayName || replyTo.name, usernameLength);
  const text = cleanText(replyTo.text, 120);

  if (!id || !displayName || !username || !text) {
    return null;
  }

  return { id, displayName, username, text };
}

function addUser(room, socketId, profile) {
  if (!rooms.has(room)) rooms.set(room, new Map());
  rooms.get(room).set(socketId, profile);
}

function removeUser(room, socketId) {
  const users = rooms.get(room);
  if (!users) return;

  users.delete(socketId);
  if (users.size === 0) rooms.delete(room);
}

function getUsers(room) {
  return Array.from(rooms.get(room)?.values() || []).map((profile) => ({
    displayName: profile.displayName,
    username: profile.username,
    userId: profile.userId,
    avatarUrl: profile.avatarUrl,
    bio: cleanText(profile.bio, chatBioLength),
    plan: profile.plan,
    isPlus: profile.isPlus,
    isGuest: profile.isGuest,
  }));
}

const STATIC_ROOT = __dirname;
const AI_RIG_STATIC_ROOT = path.join(__dirname, "assets", "ai-rig");

function escapeSitemapXml(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function formatSitemapDate(value) {
  const date = new Date(value || "");
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

async function getPublishedCodeSitemapEntries() {
  const firstPage = await codesPlatform.list({ limit: 100, page: 1 });
  const total = Math.min(50000, Math.max(0, Number(firstPage?.total || 0)));
  const pages = Math.max(1, Math.ceil(total / 100));
  const games = Array.isArray(firstPage?.games) ? firstPage.games.slice() : [];
  for (let page = 2; page <= pages; page += 1) {
    const result = await codesPlatform.list({ limit: 100, page });
    games.push(...(Array.isArray(result?.games) ? result.games : []));
  }
  return games.filter((game) => String(game?.slug || "").trim());
}

app.get("/sitemap.xml", async (_req, res) => {
  const origin = APP_BASE_URL.replace(/\/+$/, "");
  const staticPaths = ["/", "/about-us", "/ugc-ai", "/ai-media", "/audio-downloader", "/game-launcher", "/media-downloader", "/robux-calculator", "/subscriptions", "/template-background-changer", "/template-downloader", "/ugc-downloader", "/codes"];
  let codePosts = [];
  try { codePosts = await getPublishedCodeSitemapEntries(); }
  catch (error) { console.error("Could not build code-post sitemap entries:", error.message); }
  const entries = [
    ...staticPaths.map((pathname) => ({ loc: `${origin}${pathname}` })),
    ...codePosts.map((game) => ({ loc: `${origin}/codes/${encodeURIComponent(String(game.slug))}`, lastmod: game.lastUpdated || game.updatedAt || game.createdAt || "" })),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map((entry) => { const lastmod = formatSitemapDate(entry.lastmod); return `  <url>\n    <loc>${escapeSitemapXml(entry.loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""}\n  </url>`; }).join("\n")}\n</urlset>\n`;
  res.type("application/xml");
  res.setHeader("Cache-Control", "no-store");
  return res.send(body);
});

// Header search has a deliberately public-only index. Account, checkout, admin,
// and other member-only routes never enter this response.
app.get("/api/site-search", async (req, res) => {
  const query = cleanText(req.query.q, 100).toLowerCase();
  const terms = query.split(/\s+/).filter((term) => term.length >= 2).slice(0, 8);
  if (!terms.length) return res.json({ ok: true, results: [] });
  const publicPages = [
    ["Home", "RBLXTools creator toolkit", "/"], ["Clothing Downloader", "Download Roblox classic clothing templates", "/template-downloader"], ["UGC Downloader", "Download and preview Roblox UGC assets", "/ugc-downloader"], ["Background Changer", "Edit Roblox clothing template backgrounds", "/template-background-changer"], ["Media Downloader", "Download Roblox media and assets", "/media-downloader"], ["Audio Downloader", "Download Roblox audio", "/audio-downloader"], ["Robux Calculator", "Calculate Robux prices and payouts", "/robux-calculator"], ["Animations", "Roblox animation tool", "/animation-spoofer"], ["AI Clothing Studio", "Create Roblox clothing with AI", "/ai-clothing-studio"], ["AI UGC Studio", "Create Roblox UGC concepts with AI", "/ai-ugc"], ["AI Thumbnail Studio", "Create Roblox thumbnails with AI", "/thumbnail-ai"], ["Roblox Codes", "Find working Roblox game codes", "/codes"], ["Discord Bot", "RBLXTools Discord bot plans and tools", "/discord-bot"], ["Rewards", "Earn and redeem RBLXTools rewards", "/rewards"], ["Subscriptions", "RBLXTools Plus and Pro memberships", "/subscriptions"], ["AI Tokens", "Buy AI tokens and credits", "/ai-tokens"], ["Community", "RBLXTools announcements, feedback, and posts", "/community"], ["About RBLXTools", "Learn about RBLXTools", "/about-us"], ["Privacy Policy", "RBLXTools privacy policy", "/privacy-policy"], ["Terms and Conditions", "RBLXTools terms and conditions", "/terms-and-conditions"],
  ].map(([title, description, href]) => ({ title, description, href, type: "Page" }));
  const matches = (item) => {
    const haystack = `${item.title || ""} ${item.description || ""}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  };
  const scored = (item) => {
    const title = String(item.title || "").toLowerCase(); const description = String(item.description || "").toLowerCase();
    return terms.reduce((score, term) => score + (title.startsWith(term) ? 7 : title.includes(term) ? 4 : description.includes(term) ? 1 : 0), 0);
  };
  const results = publicPages.filter(matches);
  try {
    const listedCodes = await codesPlatform.list({ search: query, limit: 8, page: 1 });
    (listedCodes.games || []).forEach((game) => results.push({ title: String(game.name || "Roblox codes"), description: `${Number(game.workingCodeCount || 0)} working codes`, href: `/codes/${encodeURIComponent(String(game.slug || ""))}`, thumbnail: String(game.icon || game.thumbnail || ""), type: "Codes" }));
  } catch (error) { console.error("Header code search failed:", error.message); }
  try {
    readCommunityPosts().filter((post) => matches({ title: post.title, description: post.body })).slice(0, 6).forEach((post) => results.push({ title: String(post.title), description: String(post.body || "").replace(/\s+/g, " ").slice(0, 110), href: `/community#post-${encodeURIComponent(String(post.id))}`, type: "Community post" }));
  } catch (error) { console.error("Header community search failed:", error.message); }
  const seen = new Set();
  return res.json({ ok: true, results: results.filter((item) => item.href && !seen.has(item.href) && seen.add(item.href)).sort((left, right) => scored(right) - scored(left)).slice(0, 10) });
});

app.get("/api/codes", async (req, res) => {
  try { return res.json(await codesPlatform.list({ search: req.query.search, limit: req.query.limit, page: req.query.page })); }
  catch (_error) { return res.status(500).json({ error: "Could not load Roblox code guides." }); }
});

app.get("/api/codes/rankings", async (req, res) => {
  try {
    const period = String(req.query.period || "popular").toLowerCase() === "weekly" ? "weekly" : "popular";
    return res.json(await codesPlatform.listRanked({ period, limit: req.query.limit }));
  } catch (_error) {
    return res.status(500).json({ error: "Could not load code-post rankings." });
  }
});

app.get("/api/codes/:slug", async (req, res) => {
  try {
    const viewer = await getOptionalCommunityUser(req);
    const guide = await codesPlatform.getGame(req.params.slug, viewer?.id);
    if (guide) {
      const authorId = String(guide.game?.authorUserId || "");
      const comments = Array.isArray(guide.comments) ? guide.comments : [];
      const profiles = await loadPublicAuthorProfiles([authorId, ...comments.map((comment) => comment.userId)]).catch(() => ({}));
      if (authorId) {
        const communityState = readAIUGCCommunityState();
        guide.game.viewerFollowingAuthor = Boolean(viewer?.id && communityState.follows?.[authorId]?.[String(viewer.id)]);
        const author = profiles[authorId];
        if (author) {
          guide.game.authorName = author.name;
          guide.game.authorAvatarUrl = author.avatarUrl;
        }
      }
      guide.comments = applyPublicCommentProfiles(comments, profiles);
    }
    return guide ? res.json(guide) : res.status(404).json({ error: "Code guide not found." });
  } catch (_error) { return res.status(500).json({ error: "Could not load this Roblox code guide." }); }
});

app.get("/api/codes-session", async (req, res) => {
  const user = await getOptionalCommunityUser(req);
  if (!user) return res.json({ authenticated: false, canManageCodes: false, hideAds: false, viewer: null });
  const membership = getEffectiveMembership(user);
  return res.json({
    authenticated: true,
    canManageCodes: isAdminUser(user),
    hideAds: Boolean(membership.premiumActive) && membership.plan === "pro",
    viewer: { id: String(user.id), name: cleanText(user.display_name || user.username || user.email?.split("@")[0] || "Member", 80), avatarUrl: getCommunityAvatarUrl(user) },
  });
});

app.post("/api/codes/:slug/submissions", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code guide not found." });
    const submission = await codesPlatform.submitCodeSubmission(guide.game.id, req.body || {}, user);
    rewardsEngine.trackActivity({ userId: user.id, sourceKey: `code-submit:${submission.id}`, action: "code_submit", title: "Working code submitted", note: "Submitted a Roblox game code", metadata: { game: guide.game.slug } });
    // A missing/stale reward migration must never prevent a newly submitted
    // code from reaching the live admin queue.
    await createPendingPointTransaction({ userId: user.id, sourceType: "working_code", sourceId: submission.id, title: "Working code submitted", points: REWARD_POINT_AWARDS.working_code }).catch((error) => console.error("Could not create pending code-point transaction:", error.message));
    emitAccountTransactionUpdate(user.id);
    publishCodesUpdate();
    return res.status(201).json({ ok: true, submission });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not submit this code." });
  }
});

app.post("/api/codes/game-requests", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    return res.status(201).json({ ok: true, request: await codesPlatform.submitGameRequest(req.body || {}, user) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not submit this game request." });
  }
});

app.post("/api/codes/:slug/votes/:codeId", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code guide not found." });
    if (typeof req.body?.worked !== "boolean") return res.status(400).json({ error: "Choose whether the code worked." });
    const summary = await codesPlatform.voteForCode(guide.game.id, req.params.codeId, user.id, req.body.worked);
    rewardsEngine.trackActivity({ userId: user.id, sourceKey: `code-vote:${guide.game.id}:${req.params.codeId}:${user.id}`, action: "code_vote", title: "Roblox code verified", note: "Voted on a Roblox game code", metadata: { game: guide.game.slug, worked: req.body.worked } });
    if (req.body.worked) trackDailyQuest(user, "code_like", `${guide.game.id}:${req.params.codeId}`);
    return res.json({ ok: true, summary });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save your vote." });
  }
});

app.post("/api/codes/:slug/codes/:codeId/expiry-reports", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code post not found." });
    const report = await codesPlatform.reportCodeExpired(guide.game.id, req.params.codeId, user);
    // The report store returns only a confirmation on older installs. A unique source id
    // is required for a history row, so refresh the member ledger only when available.
    trackDailyQuest(user, "code_expiry_report", `${guide.game.id}:${req.params.codeId}`);
    if (report?.id) await createPendingPointTransaction({ userId: user.id, sourceType: "expired_code_report", sourceId: report.id, title: "Inactive code reported", points: REWARD_POINT_AWARDS.expired_code_report }).catch((error) => console.error("Could not create pending expiry-report transaction:", error.message));
    emitAccountTransactionUpdate(user.id);
    publishCodesUpdate();
    return res.status(201).json({ ok: true, report });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not report this code." });
  }
});

app.post("/api/codes/:slug/view", async (req, res) => {
  try {
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code post not found." });
    const result = await codesPlatform.recordView(guide.game.id, req.body?.visitorKey);
    trackDailyQuest(await tryGetAuthenticatedUser(req), "game_code_view", String(guide.game.id));
    return res.status(201).json({ ok: true, ...result });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not record this view." });
  }
});

app.post("/api/codes/:slug/comments", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code post not found." });
    const comment = await codesPlatform.addComment(guide.game.id, { ...user, avatarUrl: getCommunityAvatarUrl(user) }, req.body?.body, req.body?.parentCommentId);
    return res.status(201).json({ ok: true, comment: { ...comment, plan: getEffectiveMembership(user)?.plan || "free" } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not post this comment." });
  }
});

app.post("/api/codes/:slug/comments/:commentId", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code post not found." });
    const action = String(req.body?.action || "");
    const isAdmin = isAdminUser(user);
    if (action === "edit") return res.json({ ok: true, ...(await codesPlatform.updateComment(guide.game.id, req.params.commentId, user, req.body?.body, isAdmin)) });
    if (action === "delete") return res.json({ ok: true, ...(await codesPlatform.deleteComment(guide.game.id, req.params.commentId, user, isAdmin)) });
    if (action === "react") return res.json({ ok: true, ...(await codesPlatform.reactToComment(guide.game.id, req.params.commentId, user.id, String(req.body?.reaction || ""))) });
    if (action === "pin") return res.json({ ok: true, ...(await codesPlatform.pinComment(guide.game.id, req.params.commentId, isAdmin)) });
    return res.status(400).json({ error: "Unsupported comment action." });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this comment." });
  }
});

app.post("/api/codes/:slug/rating", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code guide not found." });
    const score = Number(req.body?.score);
    if (!Number.isInteger(score) || score < 1 || score > 5) return res.status(400).json({ error: "Choose a rating from 1 to 5." });
    return res.status(201).json({ ok: true, rating: await codesPlatform.rateGame(guide.game.id, user.id, score) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save your rating." });
  }
});

app.post("/admin/codes/games", async (req, res) => {
  try {
    const adminUser = await requireAdminUser(req);
    const payload = { ...(req.body || {}) };
    payload.authorUserId = adminUser.id;
    payload.authorName = cleanText(adminUser.display_name || adminUser.username || adminUser.email?.split("@")[0] || "RBLXTools Staff", 80);
    if (!payload.coverImageDataUrl) return res.status(400).json({ error: "A cover image is required." });
    if (payload.coverImageDataUrl) payload.iconUrl = await saveCodeGuideCover(payload.coverImageDataUrl);
    payload.redemptionInstructions = "";
    payload.instructionImageUrls = [];
    delete payload.coverImageDataUrl;
    delete payload.instructionImageDataUrls;
    const game = await codesPlatform.upsertGame(payload);
    publishCodesUpdate();
    return res.status(201).json({ ok: true, game });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not create this code guide." });
  }
});

app.patch("/admin/codes/:slug", async (req, res) => {
  try {
    await requireAdminUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code post not found." });
    const payload = { ...(req.body || {}) };
    const hasNewCover = Boolean(payload.coverImageDataUrl);
    const iconUrl = hasNewCover ? await saveCodeGuideCover(payload.coverImageDataUrl) : guide.game.icon;
    const game = await codesPlatform.upsertGame({
      name: payload.name || guide.game.name,
      slug: guide.game.slug,
      robloxUrl: payload.robloxUrl === undefined ? guide.game.robloxUrl : payload.robloxUrl,
      iconUrl,
      description: guide.game.description,
      redemptionInstructions: guide.game.redemptionInstructions || "",
      instructionImageUrls: guide.game.instructionImageUrls || [],
      codesEnabled: true,
    });
    const replacedImages = hasNewCover ? [guide.game.icon] : [];
    await Promise.all(replacedImages.filter(Boolean).map((url) => removeCodeGuideCover(url).catch((error) => console.error("Could not remove replaced code post image:", error.message))));
    publishCodesUpdate();
    return res.json({ ok: true, game });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this code post." });
  }
});

app.post("/admin/codes/:slug", async (req, res) => {
  try {
    await requireAdminUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code guide not found." });
    const code = await codesPlatform.upsertCode(guide.game.id, {
      ...req.body,
      source: "RBLXTools staff",
      sourceUrl: "",
      status: "working",
      verificationStatus: "verified",
    });
    publishCodesUpdate();
    return res.status(201).json({ ok: true, code });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not publish this code." });
  }
});

app.patch("/admin/codes/:slug/codes/:codeId", async (req, res) => {
  try {
    await requireAdminUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code post not found." });
    if (req.body?.action !== "expire") return res.status(400).json({ error: "Unsupported code action." });
    const code = await codesPlatform.updateCodeStatus(guide.game.id, req.params.codeId, "expired");
    if (!code) return res.status(404).json({ error: "Code not found." });
    publishCodesUpdate();
    return res.json({ ok: true, code });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not update this code." });
  }
});

app.delete("/admin/codes/:slug/codes/:codeId", async (req, res) => {
  try {
    await requireAdminUser(req);
    const guide = await codesPlatform.getGame(req.params.slug);
    if (!guide) return res.status(404).json({ error: "Code post not found." });
    const code = await codesPlatform.deleteCode(guide.game.id, req.params.codeId);
    if (!code) return res.status(404).json({ error: "Code not found." });
    publishCodesUpdate();
    return res.json({ ok: true, deletedCodeId: code.id });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not delete this code." });
  }
});

app.delete("/admin/codes/:slug", async (req, res) => {
  try {
    await requireAdminUser(req);
    const game = await codesPlatform.deleteGame(req.params.slug);
    if (!game) return res.status(404).json({ error: "Code post not found." });
    await Promise.all([game.iconUrl, ...(game.instructionImageUrls || [])].map((url) => removeCodeGuideCover(url).catch((error) => console.error("Could not remove code post image:", error.message))));
    publishCodesUpdate();
    return res.json({ ok: true, deletedSlug: game.slug });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not delete this code post." });
  }
});

app.get("/admin/codes/expiry-reports", async (req, res) => {
  try {
    await requireAdminUser(req);
    return res.json({ reports: await codesPlatform.listExpiryReports() });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load expiry reports." });
  }
});

app.get("/admin/codes/submissions", async (req, res) => {
  try {
    await requireAdminUser(req);
    return res.json({ submissions: await codesPlatform.listSubmissions(req.query.status) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load code submissions." });
  }
});

app.get("/admin/codes/game-requests", async (req, res) => {
  try {
    await requireAdminUser(req);
    return res.json({ requests: await codesPlatform.listGameRequests(req.query.status) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load game requests." });
  }
});

app.patch("/admin/codes/submissions/:id", async (req, res) => {
  try {
    const admin = await requireAdminUser(req);
    if (req.body?.decision === "approved") await assertRewardPointsReady();
    const result = await codesPlatform.reviewSubmission(req.params.id, req.body?.decision, admin.id, req.body?.note);
    const submission = result.submission;
    // The public post and every open review queue must reconcile immediately
    // after the action itself changes, even if a separate ledger is offline.
    publishCodesUpdate();
    if (submission) {
      if (result.status === "approved") {
        try {
          await awardRewardPoints({ userId: submission.submitter_user_id, sourceType: "working_code", sourceId: submission.id, title: "Working code approved", points: REWARD_POINT_AWARDS.working_code, adminUserId: admin.id, note: req.body?.note });
        } catch (error) {
          console.error("Code was approved but reward points could not be credited:", error.message);
          error.message = "The code was approved, but RBLX Points could not be credited. Run supabase-reward-points.sql in Supabase; it will safely backfill this approval.";
          error.statusCode = 503;
          throw error;
        }
      } else {
        await rejectPendingPointTransaction("working_code", submission.id, admin.id, req.body?.note).catch((error) => console.warn("Could not mark rejected reward transaction:", error.message));
        emitAccountTransactionUpdate(submission.submitter_user_id);
      }
    }
    return res.json({ ok: true, ...result });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not review this code submission." });
  }
});

app.patch("/admin/codes/expiry-reports/:id", async (req, res) => {
  try {
    const admin = await requireAdminUser(req);
    if (req.body?.decision === "approved") await assertRewardPointsReady();
    const result = await codesPlatform.reviewExpiryReport(req.params.id, req.body?.decision, admin.id, req.body?.note);
    publishCodesUpdate();
    if (result.status === "approved") {
      try {
        await awardRewardPoints({ userId: result.report.reporter_user_id, sourceType: "expired_code_report", sourceId: result.report.id, title: "Inactive code report approved", points: REWARD_POINT_AWARDS.expired_code_report, adminUserId: admin.id, note: req.body?.note });
      } catch (error) {
        console.error("Expiry report was approved but reward points could not be credited:", error.message);
        error.message = "The report was approved, but RBLX Points could not be credited. Run supabase-reward-points.sql in Supabase; it will safely backfill this approval.";
        error.statusCode = 503;
        throw error;
      }
    } else {
      await rejectPendingPointTransaction("expired_code_report", result.report.id, admin.id, req.body?.note).catch((error) => console.warn("Could not mark rejected reward transaction:", error.message));
      emitAccountTransactionUpdate(result.report.reporter_user_id);
    }
    return res.json({ ok: true, ...result });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not review this expiry report." });
  }
});

const QUEST_TOOL_ALIASES = new Map(Object.entries({
  clothing: "template-downloader", "background-changer": "template-background-changer", ugc: "ugc-downloader",
  media: "media-downloader", audio: "audio-downloader", animations: "animation-spoofer",
  "ai-ugc": "ugc-ai", "thumbnail-ai": "ai-media",
}));
const QUEST_TOOLS = new Set(["template-downloader", "template-background-changer", "ugc-downloader", "media-downloader", "audio-downloader", "animation-spoofer", "robux-calculator", "ai-clothing-studio", "ugc-ai", "ai-media", "game-launcher"]);
function questTool(value) {
  const slug = String(value || "").split(/[?#]/, 1)[0].replace(/^\/+|\/+$/g, "").replace(/\.html$/i, "");
  const tool = QUEST_TOOL_ALIASES.get(slug) || slug;
  return QUEST_TOOLS.has(tool) ? tool : "";
}
function trackDailyQuest(user, action, id, metadata = {}) {
  if (!user?.id || !id) return;
  try {
    const membership = getEffectiveMembership(user);
    const questPlan = membership?.premiumActive ? membership.plan || "free" : "free";
    rewardsEngine.trackActivity({ userId: user.id, action, questPlan, sourceKey: `daily-activity:${user.id}:${action}:${id}`, metadata: { id, ...metadata } });
  } catch (error) { console.warn("Could not record daily quest activity:", error.message); }
}
app.post("/api/rewards/explore", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const path = String(req.body?.path || "").split(/[?#]/, 1)[0].replace(/\.html$/i, "").replace(/\/$/, "");
    const tool = questTool(path);
    if (tool) trackDailyQuest(user, "tool_view", tool);
    if (path === "/rewards") trackDailyQuest(user, "rewards_view", "rewards");
    if (path === "/account-settings" || path === "/account-overview") trackDailyQuest(user, "profile_view", "self");
    return res.json({ ok: true });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not record this page visit." });
  }
});

app.post("/api/rewards/daily-activity", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const action = String(req.body?.action || "");
    const tool = questTool(req.body?.tool);
    const id = cleanText(req.body?.id, 120);
    if (action === "announcement_view") {
      trackDailyQuest(user, action, "announcement");
    } else if (action === "template_download" || action === "animation_download") {
      trackDailyQuest(user, action, "download");
    } else if (["tool_share", "tool_search", "tool_bookmark", "tutorial_watch"].includes(action) && tool) {
      trackDailyQuest(user, action, tool);
    } else if (action === "tool_use" && tool === "robux-calculator" && /^[a-f0-9-]{36}$/i.test(id)) {
      trackDailyQuest(user, action, `${tool}:${id}`, { tool });
    } else if (action === "nav_category" && ["tools", "ai tools", "more", "clothing", "ugc", "account", "earnings", "store", "player tools", "social"].includes(id)) {
      trackDailyQuest(user, action, id);
    } else if (action === "code_copy" && id) {
      const guide = await codesPlatform.getGame(cleanText(req.body?.slug, 120));
      const code = guide?.workingCodes?.find((entry) => String(entry.id) === id && entry.status === "working");
      if (!code) return res.status(400).json({ error: "Only active codes count toward this quest." });
      trackDailyQuest(user, action, `${guide.game.id}:${id}`);
    } else return res.status(400).json({ error: "Unsupported quest activity." });
    return res.json({ ok: true });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not record this quest activity." });
  }
});

app.get("/rewards/overview", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    res.setHeader("Cache-Control", "no-store, private, max-age=0");
    const membership = getEffectiveMembership(user);
    const overview = rewardsEngine.getOverview(user.id, membership?.premiumActive ? membership.plan : "free");
    return res.json({ ok: true, rewards: { ...overview, rblxtoolsCashCents: Math.max(0, Number(user.rblxtools_cash_cents) || 0) } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load rewards progress." });
  }
});

// Only active paid memberships earn XP or daily-reward boosts. Complimentary
// time (including time earned in the streak itself) deliberately stays at 1x.
function getPaidXpMultiplier(membership) {
  const source = String(membership?.membershipSource || "").toLowerCase();
  const paid = source.includes("stripe") || source.includes("robux");
  if (!paid || !membership?.premiumActive) return 1;
  return String(membership.plan || "").toLowerCase() === "pro" ? 2 : 1.5;
}
function getPaidDailyRewardMultiplier(membership) { return getPaidXpMultiplier(membership); }

app.post("/api/daily-streak/reminder", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "Choose whether to show streak loss reminders." });
    return res.json({ ok: true, enabled: rewardsEngine.setStreakLossReminder(user.id, req.body.enabled) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not save the reminder setting." });
  }
});

app.get("/api/daily-streak", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const membership = await resolveMembershipSnapshot(user);
    res.setHeader("Cache-Control", "no-store, private, max-age=0");
    return res.json({ ok: true, streak: rewardsEngine.getDailyStreak(user.id, getPaidDailyRewardMultiplier(membership)) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load the daily streak." });
  }
});

app.post("/api/daily-streak/claim", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const membership = await resolveMembershipSnapshot(user);
    const reward = rewardsEngine.claimDailyStreak(user.id, getPaidDailyRewardMultiplier(membership));
    let benefit = null;
    try {
      benefit = await grantDailyStreakBenefit(user.id, reward);
    } catch (benefitError) {
      // The XP claim is already durable. Do not report a failed check-in just
      // because an optional external benefit ledger is temporarily unavailable.
      console.error("Could not apply daily streak bonus:", benefitError.message);
    }
    const parts = [`${Number(reward.xp || 0).toLocaleString("en-US")} XP`, benefit].filter(Boolean);
    try {
      addSiteNotification({ recipientId: user.id, category: "daily-streak", title: `Daily streak claimed: ${parts.join(" + ")}.`, href: "./quests-levels" });
    } catch (notificationError) {
      console.error("Could not send daily streak notification:", notificationError.message);
    }
    emitAccountTransactionUpdate(user.id);
    res.setHeader("Cache-Control", "no-store, private, max-age=0");
    return res.json({ ok: true, reward, benefit, streak: rewardsEngine.getDailyStreak(user.id, getPaidDailyRewardMultiplier(membership)) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not claim the daily streak reward." });
  }
});

app.post("/api/daily-streak/restart", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const current = rewardsEngine.getDailyStreak(user.id, 1);
    if (!current.streakLost || !current.lostStreak) return res.status(409).json({ error: "There is no lost streak to restart." });
    const membership = await resolveMembershipSnapshot(user);
    rewardsEngine.restartDailyStreak(user.id);
    const streak = rewardsEngine.getDailyStreak(user.id, getPaidDailyRewardMultiplier(membership));
    res.setHeader("Cache-Control", "no-store, private, max-age=0");
    return res.json({ ok: true, streak });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not restart the streak." });
  }
});

// Streak restores are a dedicated one-time purchase. There is deliberately no
// promotion-code input or discount option on this session.
app.post("/store/create-streak-restore-checkout", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const current = rewardsEngine.getDailyStreak(user.id, 1);
    if (!current.streakLost || !current.lostStreak) return res.status(409).json({ error: "There is no lost streak to restore." });
    const loss = { lostAt: current.streakLostAt, lostStreak: current.lostStreak };
    if (current.freeRestoreAvailable) {
      rewardsEngine.restoreDailyStreak(user.id, "free-streak-restore", { ...loss, free: true });
      const streak = rewardsEngine.getDailyStreak(user.id, getPaidDailyRewardMultiplier(getEffectiveMembership(user)));
      return res.json({ ok: true, restored: true, streak });
    }
    assertStripeCheckoutConfigured();
    const customerParams = await getStripeCheckoutCustomerParams(user);
    const checkoutSession = await stripeClient.checkout.sessions.create({
      mode: "payment",
      ...customerParams,
      line_items: [{ price_data: { currency: "usd", product_data: { name: "RBLXTools streak restore" }, unit_amount: current.restorePriceCents }, quantity: 1 }],
      success_url: `${getSanitizedAppBaseUrl()}/rewards?streak_restore=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${getSanitizedAppBaseUrl()}/rewards?streak_restore=cancelled`,
      client_reference_id: user.id,
      metadata: { appUserId: user.id, purchaseType: "daily_streak_restore", lostStreak: String(current.lostStreak), streakLostAt: current.streakLostAt },
    });
    return res.json({ ok: true, url: checkoutSession.url });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not open streak restore checkout." });
  }
});

function applyPaidStreakRestore(session) {
  const userId = session.metadata?.appUserId || session.client_reference_id;
  if (!userId || !session.id) throw new Error("Streak restore checkout is missing its account.");
  return rewardsEngine.restoreDailyStreak(userId, session.id, {
    lostAt: session.metadata?.streakLostAt, lostStreak: session.metadata?.lostStreak,
  });
}

app.post("/store/confirm-streak-restore-checkout", async (req, res) => {
  try {
    assertStripePortalConfigured();
    const user = await requireAuthenticatedUser(req);
    const sessionId = String(req.body?.sessionId || "").trim();
    if (!sessionId) return res.status(400).json({ error: "A checkout session ID is required." });
    const session = await stripeClient.checkout.sessions.retrieve(sessionId);
    if (String(session?.metadata?.purchaseType || "") !== "daily_streak_restore" || String(session?.metadata?.appUserId || session?.client_reference_id || "") !== user.id) return res.status(403).json({ error: "That streak restore does not belong to this account." });
    if (String(session?.payment_status || "") !== "paid") return res.status(409).json({ error: "Stripe has not confirmed this payment yet." });
    applyPaidStreakRestore(session);
    const streak = rewardsEngine.getDailyStreak(user.id, getPaidDailyRewardMultiplier(getEffectiveMembership(user)));
    return res.json({ ok: true, streak });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not restore the streak." });
  }
});

app.get("/api/rewards/me", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const pointRows = await supabaseRequest(`/rest/v1/reward_point_transactions?user_id=eq.${encodeURIComponent(user.id)}&select=id,title,points_delta,status,note,created_at,reviewed_at,source_type&order=created_at.desc&limit=100`);
    const accountRows = await supabaseRequest(`/rest/v1/account_transactions?user_id=eq.${encodeURIComponent(user.id)}&select=id,category,source_type,title,amount_delta,unit,status,note,created_at,reviewed_at&order=created_at.desc&limit=100`).catch(() => []);
    const points = (Array.isArray(pointRows) ? pointRows : []).map((row) => ({ ...row, category: "points", amount_delta: row.points_delta, unit: "points" }));
    return res.json({ ok: true, rewardPoints: Math.max(0, Number(user.reward_points) || 0), transactions: points.concat(Array.isArray(accountRows) ? accountRows : []).sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)).slice(0, 100) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not load reward history." });
  }
});

app.post("/api/rewards/redeem", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const amount = Number(req.body?.amount);
    const brand = cleanText(req.body?.brand, 40);
    const basePoints = Number(GIFT_CARD_BASE_POINTS[brand] || 0);
    if (!GIFT_CARD_VALUES.includes(amount) || !brand || !basePoints) return res.status(400).json({ error: "Choose an available gift-card amount." });
    const pointsCost = Math.round(basePoints * amount / 5);
    if (Number(user.reward_points || 0) < pointsCost) return res.status(409).json({ error: "You do not have enough approved points for that gift card." });
    const rows = await supabaseRequest("/rest/v1/reward_point_transactions", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ user_id: user.id, source_type: "gift_card_request", title: `${brand} $${amount} gift card request`, points_delta: -pointsCost, status: "pending", note: "Awaiting staff fulfillment" }) });
    emitAccountTransactionUpdate(user.id);
    return res.status(201).json({ ok: true, transaction: Array.isArray(rows) ? rows[0] : null });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not submit your gift-card request." });
  }
});

app.post("/api/rewards/redeem-cash", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const cashCents = Math.round(Number(req.body?.cashCents));
    if (!Number.isInteger(cashCents) || cashCents < 100 || cashCents > 10000) {
      return res.status(400).json({ error: "Choose an RBLXTools Cash amount from $1.00 to $100.00." });
    }
    const rows = await supabaseRequest("/rest/v1/rpc/redeem_rblxtools_cash", {
      method: "POST",
      body: JSON.stringify({ p_user_id: user.id, p_cash_cents: cashCents }),
    });
    const result = Array.isArray(rows) ? rows[0] : rows;
    if (!result || !Number.isFinite(Number(result.reward_points)) || !Number.isFinite(Number(result.rblxtools_cash_cents))) {
      throw new Error("The cash conversion could not be confirmed.");
    }
    emitAccountTransactionUpdate(user.id);
    return res.json({
      ok: true,
      rewardPoints: Math.max(0, Number(result.reward_points) || 0),
      rblxtoolsCashCents: Math.max(0, Number(result.rblxtools_cash_cents) || 0),
      pointsSpent: Math.max(0, Number(result.points_spent) || 0),
    });
  } catch (error) {
    const message = String(error?.message || "");
    if (/function.*redeem_rblxtools_cash|does not exist/i.test(message)) {
      return res.status(503).json({ error: "RBLXTools Cash is not ready yet. Run the latest supabase-contributor-rewards.sql migration first." });
    }
    return res.status(error.statusCode || 500).json({ error: message || "Could not convert points into RBLXTools Cash." });
  }
});

app.patch("/admin/codes/game-requests/:id", async (req, res) => {
  try {
    const admin = await requireAdminUser(req);
    return res.json({ ok: true, ...(await codesPlatform.reviewGameRequest(req.params.id, req.body?.decision, admin.id)) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ error: error.message || "Could not review this game request." });
  }
});

app.post("/admin/codes/sync", async (req, res) => {
  try { await requireAdminUser(req); return res.json({ ok: true, run: await codesPlatform.sync() }); }
  catch (error) { return res.status(error.statusCode || 500).json({ error: error.message || "Could not start the code sync." }); }
});

app.get(["/codes", "/codes/", "/game-codes"], (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.sendFile(path.join(STATIC_ROOT, "game-codes.html"));
});

function escapeShareMeta(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function getPublicRequestOrigin(req) {
  const forwardedProto = String(req.get("x-forwarded-proto") || "").split(",")[0].trim();
  const protocol = forwardedProto === "https" ? "https" : req.secure ? "https" : "http";
  const host = String(req.get("host") || "www.rblxtools.net").replace(/[^a-zA-Z0-9.:-]/g, "") || "www.rblxtools.net";
  return `${protocol}://${host}`;
}

function renderCodeGuideSharePage(req, game) {
  const origin = getPublicRequestOrigin(req);
  const gameName = cleanText(game.name || "Roblox Game", 140);
  const title = `${gameName} Codes (${new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date())}) | RBLXTools`;
  const description = cleanText(game.description || `Find community-reviewed codes for ${gameName}.`, 300);
  const canonicalUrl = `${origin}/codes/${encodeURIComponent(game.slug || "")}`;
  const rawImage = String(game.icon || "").trim();
  const imageUrl = rawImage && (/^https?:\/\//i.test(rawImage) ? rawImage : rawImage.startsWith("/") ? `${origin}${rawImage}` : "");
  const imageMeta = imageUrl ? `<meta property="og:image" content="${escapeShareMeta(imageUrl)}">\n  <meta property="og:image:secure_url" content="${escapeShareMeta(imageUrl)}">\n  <meta name="twitter:image" content="${escapeShareMeta(imageUrl)}">` : "";
  const meta = `<link rel="canonical" href="${escapeShareMeta(canonicalUrl)}">\n  <meta name="robots" content="index,follow">\n  <meta property="og:type" content="website">\n  <meta property="og:site_name" content="RBLXTools">\n  <meta property="og:title" content="${escapeShareMeta(title)}">\n  <meta property="og:description" content="${escapeShareMeta(description)}">\n  <meta property="og:url" content="${escapeShareMeta(canonicalUrl)}">\n  ${imageMeta}\n  <meta name="twitter:card" content="summary_large_image">\n  <meta name="twitter:title" content="${escapeShareMeta(title)}">\n  <meta name="twitter:description" content="${escapeShareMeta(description)}">`;
  const page = fs.readFileSync(path.join(STATIC_ROOT, "game-codes.html"), "utf8")
    .replace(/<title>[^<]*<\/title>/i, `<title>${escapeShareMeta(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/i, `<meta name="description" content="${escapeShareMeta(description)}">`);
  return page.replace("</head>", `  ${meta}\n</head>`);
}

app.get("/codes/:slug", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const game = await codesPlatform.getGameSummary(req.params.slug);
    if (!game) return res.status(404).sendFile(path.join(STATIC_ROOT, "game-codes.html"));
    return res.type("html").send(renderCodeGuideSharePage(req, game));
  } catch (_error) {
    return res.status(500).sendFile(path.join(STATIC_ROOT, "game-codes.html"));
  }
});

app.use("/community-avatars", express.static(COMMUNITY_AVATAR_DIR, { fallthrough: true, maxAge: "30d" }));
app.use("/code-guide-covers", express.static(CODE_GUIDE_COVER_DIR, { fallthrough: true, maxAge: "30d" }));
app.use("/tool-activity-previews", express.static(TOOL_ACTIVITY_PREVIEW_DIR, { fallthrough: true, maxAge: "14d" }));

app.use((req, res, next) => {
  const requestedPath = String(req.path || "");
  if (
    req.method === "GET" &&
    requestedPath.endsWith(".html") &&
    requestedPath !== "/ai-ugc-studio.html"
  ) {
    const cleanPath = requestedPath === "/index.html"
      ? "/"
      : requestedPath.replace(/\.html$/i, "");
    const queryIndex = req.originalUrl.indexOf("?");
    const querySuffix = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : "";
    return res.redirect(301, cleanPath + querySuffix);
  }

  return next();
});

app.use("/assets/ai-rig", (req, _res, next) => {
  console.log("[ai-rig] incoming", {
    host: req.headers.host || "",
    method: req.method || "",
    path: req.originalUrl || req.url || "",
  });
  next();
});

app.use(
  "/assets/ai-rig",
  express.static(AI_RIG_STATIC_ROOT, {
    fallthrough: false,
    setHeaders(res, filePath) {
      console.log("[ai-rig] served", {
        filePath,
      });
      if (String(filePath || "").toLowerCase().endsWith(".obj")) {
        res.type("text/plain; charset=utf-8");
      }
    },
  })
);

app.use((error, req, res, next) => {
  if (
    String(req.originalUrl || req.url || "").startsWith("/assets/ai-rig")
  ) {
    console.error("[ai-rig] middleware failure", {
      host: req.headers.host || "",
      method: req.method || "",
      path: req.originalUrl || req.url || "",
      code: error && (error.code || ""),
      status: error && (error.statusCode || error.status || ""),
      message: error && (error.message || String(error)),
    });
  }
  if (res.headersSent) {
    return next(error);
  }
  return next(error);
});

app.post("/discord-tools/link-code", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const linkCode = await createDiscordLinkCode(user.id);
    return res.json({ ok: true, code: linkCode.code, expiresAt: linkCode.expiresAt });
  } catch (error) {
    return res.status(error.statusCode || 401).json({ error: error.message || "Could not create a Discord link code." });
  }
});

app.get("/discord-tools/link-status", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const link = await getDiscordLinkByAppUserId(user.id);
    return res.json({
      ok: true,
      linked: Boolean(link),
      discordUsername: link ? link.discordUsername : null,
      linkedAt: link ? link.linkedAt : null,
    });
  } catch (error) {
    return res.status(error.statusCode || 401).json({ error: error.message || "Could not read Discord link status." });
  }
});

app.delete("/discord-tools/link", async (req, res) => {
  try {
    const user = await requireAuthenticatedUser(req);
    const removed = await unlinkDiscordAccount(user.id);
    return res.json({ ok: true, removed });
  } catch (error) {
    return res.status(error.statusCode || 401).json({ error: error.message || "Could not unlink Discord." });
  }
});

app.get(["/ai-tokens", "/ai-tokens.html"], async (req, res) => {
  return res.sendFile(path.join(STATIC_ROOT, "ai-tokens.html"));
});

app.get(["/members/:userId", "/members/:userId/"], (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.sendFile(path.join(STATIC_ROOT, "members.html"));
});

// Old local backup files must never be reachable as website pages. The live
// site uses the current HTML files only, while these patterns are developer
// leftovers that can otherwise be requested directly from the static folder.
app.use((req, res, next) => {
  if (/(?:\.bak(?:[-.]|$)|\.old(?:[-.]|$)|~$)/i.test(req.path || "")) {
    return res.status(404).end();
  }
  return next();
});

// The interactive UGC viewer is self-hosted so a blocked or slow third-party
// CDN cannot leave completed 3D generations with an empty viewport.
app.use("/vendor/three", express.static(path.join(__dirname, "node_modules", "three"), {
  fallthrough: false,
  maxAge: "30d",
  immutable: true,
}));

app.get(["/account", "/account.html", "/account-overview", "/account-overview.html"], (req, res) => {
  const routes = {
    billing: "/payments-billing", promotions: "/promotions", referrals: "/affiliate-marketing",
    levels: "/quests-levels", rakeback: "/rake-back", rewards: "/my-transactions", bot: "/bot-dashboard",
  };
  const tab = String(req.query.tab || "");
  const destination = Object.hasOwn(routes, tab) ? routes[tab] : "/account-settings";
  const query = new URLSearchParams();
  for (const name of ["checkout", "session_id"]) {
    if (typeof req.query[name] === "string") query.set(name, req.query[name]);
  }
  res.redirect(302, destination + (query.size ? "?" + query.toString() : ""));
});

const accountOnlyPages = {
  "/account-settings": { title: "account settings", purpose: "manage your profile and privacy settings" },
  "/site-settings": { title: "site settings", purpose: "personalize your RBLXTools experience", file: "site-settings.html" },
  "/payments-billing": { title: "payments & billing", purpose: "manage your payments and subscription" },
  "/promotions": { title: "promotions", purpose: "see which offers are available to you" },
  "/affiliate-marketing": { title: "affiliate marketing", purpose: "get your referral link and track your earnings" },
  "/quests-levels": { title: "quests & levels", purpose: "complete quests and track your XP" },
  "/rake-back": { title: "rake back", purpose: "view your cashback progress" },
  "/my-transactions": { title: "your transactions", purpose: "view your purchase and rewards history" },
  "/bot-dashboard": { title: "the bot dashboard", purpose: "manage your Discord bot settings" },
  "/rewards": { title: "rewards", purpose: "track your points and redeem rewards", file: "rewards.html" },
};

app.get("/affiliate", (_req, res) => res.redirect(302, "/affiliate-marketing"));
app.get("/redeem", (_req, res) => res.redirect(302, "/rewards"));

app.get(Object.keys(accountOnlyPages), async (req, res) => {
  const page = accountOnlyPages[req.path.toLowerCase().replace(/\/$/, "")];
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-LiteSpeed-Cache-Control", "no-cache");
  res.setHeader("Vary", "Cookie, Authorization");
  if (getBearerToken(req)) {
    try {
      await requireAuthenticatedUser(req);
      return res.sendFile(path.join(STATIC_ROOT, page.file || "account-overview.html"));
    } catch (error) {
      if (error.statusCode !== 401 && error.statusCode !== 403) {
        return res.status(503).type("text").send("We couldn't verify your account right now. Please try again shortly.");
      }
    }
  }

  // All copy here comes from the route definitions above.
  const title = page.title.replace(/&/g, "&amp;");
  return res.type("html").send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Unlock ${title} | RBLXTools</title><link rel="stylesheet" href="/global-shell.css?v=account-access-1"></head><body class="rblx-account-access-page"><main class="rblx-account-access"><section class="rblx-shell-quests-guest" aria-labelledby="accountAccessTitle"><h1 id="accountAccessTitle">Unlock ${title}</h1><p>Sign up or log in to ${page.purpose}.</p><a href="/login">Get started</a></section></main><script defer src="/global-shell.js?v=account-access-1"></script></body></html>`);
});

app.use(express.static(STATIC_ROOT, {
  extensions: ["html"],
  setHeaders(res, filePath) {
    // HTML and executable assets stay fresh so releases take effect immediately.
    // Images, fonts, 3D files, and other static media are safe to reuse across
    // pages. Giving them a long browser cache prevents the same decal/2D
    // preview from being downloaded again every time a visitor changes tools.
    if (path.basename(filePath) === "page-ready-v4.js") {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else if (/\.(?:html|css|js)$/i.test(filePath)) {
      res.setHeader("Cache-Control", "no-store");
    } else if (/\.(?:avif|bmp|gif|ico|jpe?g|png|svg|webp|woff2?|ttf|otf|glb|gltf|bin|mp3|mp4|webm)$/i.test(filePath)) {
      res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
    }
  },
}));

app.get(["/texture-baker", "/texture-baker.html"], (_req, res) => {
  res.redirect(302, "/ugc-downloader");
});

  app.get("/", (_req, res) => {
    res.sendFile(path.join(STATIC_ROOT, "index.html"));
  });

  const PORT = process.env.PORT || 3000;

httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
