/* LUXORA Platform - security core: defense-in-depth layers with real cryptography.
   L1 transport headers+TLS · L2 session CSRF · L3 credential KDF (scrypt+pepper) · L4 password policy
   L5 at-rest envelope encryption (AES-256-GCM) · L6 key hierarchy+rotation · L7 hash-chained audit
   L8 rate limiting+lockout (durable) · L9 SRI+input hardening · L10 least-privilege/tenant isolation */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

/* LX_DATA_DIR keeps a process's keyring elsewhere (a test that rotates keys, so it never touches the one other runs read) */
const DATA_DIR = process.env.LX_DATA_DIR ? path.resolve(process.env.LX_DATA_DIR) : path.join(__dirname, "..", "data");
/* L6 persists the keyring to data/master.json. A fresh checkout has no data/ directory and
   persistKeyring writes with a bare writeFileSync, so the store is created up front (0700:
   it holds the master key) rather than crashing at require time before anything can boot. */
try {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  fs.chmodSync(DATA_DIR, 0o700);
} catch (e) { require("./logger.js").failed("lib/security.js", e); }
const PEPPER = String(process.env.LUXORA_PEPPER || "");

/* db handle injected by db.js at load (avoids circular require) */
let DB = null;
let booting = false;
function initDb(h) { DB = h; restoreState(); booting = true; try { syncKeyring(); } catch (e) { if (/differs|differ at/.test(e.message)) throw e; require("./logger.js").failed("lib/security.js", e); } finally { booting = false; } }
function g(...a) { if (!DB) throw new Error("security.initDb not called"); return DB.get(...a); }
function r(...a) { if (!DB) throw new Error("security.initDb not called"); return DB.run(...a); }
function q(...a) { if (!DB) throw new Error("security.initDb not called"); return DB.all(...a); }

function rewrapSecrets(enc) {
  let n = 0;
  for (const row of q("SELECT tenant_id, provider_id, config FROM tenant_gateways WHERE config LIKE '%lux.v1.%'")) {
    /* a config that cannot be read stops the rotation: skipping it would leave its secrets sealed
       under a key that is about to be retired, and they would be lost */
    const cfg = JSON.parse(row.config);
    const out = {};
    for (const [k, v] of Object.entries(cfg)) {
      const ctx = row.tenant_id + "|" + row.provider_id + "|" + k;
      if (typeof v === "string" && v.startsWith("lux.v1.")) { const plain = safeDecrypt(v, ctx); out[k] = plain ? enc(plain, ctx) : v; }
      else out[k] = v;
    }
    r("UPDATE tenant_gateways SET config=? WHERE tenant_id=? AND provider_id=?", JSON.stringify(out), row.tenant_id, row.provider_id);
    n++;
  }
  return n;
}
function platSetting(key, dflt) { const x = g("SELECT value FROM platform_settings WHERE key=?", key); return x ? DB.readJson(x.value, dflt) : dflt; }
function platSet(key, val) { require("./settings.js").setPlatform(key, val); }

/* ================= L6: key hierarchy & rotation ================= */
let keyring = {};
let keyVersion = "";
function b64u(buf) { return buf.toString("base64url"); }
function loadKeyring() {
  let state = { current: null, keys: {} };
  const file = path.join(DATA_DIR, "master.json");
  if (fs.existsSync(file)) {
    try { state = JSON.parse(fs.readFileSync(file, "utf8")); }
    catch (e) { throw new Error("data/master.json is unreadable or corrupt; restore the keyring from backup before starting"); }
    try { fs.chmodSync(file, 0o600); } catch (e) { require("./logger.js").failed("lib/security.js", e); }
  }
  if (process.env.LUXORA_MASTER_KEY) {
    const raw = String(process.env.LUXORA_MASTER_KEY).trim();
    if (!/^[0-9a-f]{64}$/i.test(raw)) throw new Error("LUXORA_MASTER_KEY must be exactly 64 hexadecimal characters");
    /* Once rotation has written a keyring, keep all versions from the keyring. Treating
       the external bootstrap key as the new current version on every restart would make
       every rotated seal undecryptable. The environment key is used only to bootstrap a
       deployment that has no persisted keyring yet. */
    if (state.current && state.keys && Object.keys(state.keys).length) {
      for (const [v, k] of Object.entries(state.keys)) {
        if (!/^[0-9a-f]{64}$/i.test(String(k))) throw new Error("data/master.json contains an invalid key");
        keyring[v] = Buffer.from(k, "hex");
      }
      keyVersion = state.current;
      if (!keyring[keyVersion]) throw new Error("data/master.json has no current key");
      return;
    }
    keyring.k1 = Buffer.from(raw, "hex");
    keyVersion = "k1";
    return;
  }
  if (!state.current || !state.keys || !state.keys[state.current]) {
    if (fs.existsSync(file)) throw new Error("data/master.json has no usable current key; restore the keyring from backup before starting");
    return rotateKey(true);
  }
  for (const [v, k] of Object.entries(state.keys)) {
    if (!/^[0-9a-f]{64}$/i.test(String(k))) throw new Error("data/master.json contains an invalid key");
    keyring[v] = Buffer.from(k, "hex");
  }
  keyVersion = state.current;
}
function persistKeyring() {
  const out = { current: keyVersion, keys: {} };
  for (const [v, k] of Object.entries(keyring)) out.keys[v] = k.toString("hex");
  fs.writeFileSync(path.join(DATA_DIR, "master.json"), JSON.stringify(out), { mode: 0o600 });
  try { fs.chmodSync(path.join(DATA_DIR, "master.json"), 0o600); } catch (e) { require("./logger.js").failed("lib/security.js", e); }
}
function rotateKey(initial) {
  /* a rotation on one server of several: the newest keyring is read first and the rotation held by a
     lease, so two servers never both make the same next version with different keys */
  const shared = !initial && DB && KEK();
  const LEASE = "keyring.rotate", who = shared ? require("./cluster.js").NODE + ":rotate" : "";
  if (shared && !require("./cluster.js").lease(LEASE, 60000, who)) throw new Error("Another server is rotating the key; try again in a minute");
  try {
    if (shared) syncKeyring();
    const v = "k" + (Math.max(0, ...Object.keys(keyring).map(verNo)) + 1);
    keyring[v] = crypto.randomBytes(32);
    keyVersion = v;
    persistKeyring();
    if (shared) shareKeyring();
    if (!initial) rewrapAll();
    return v;
  } finally { if (shared) require("./cluster.js").release(LEASE, who); }
}
/* ---- the keyring every server shares (more than one server, lib/cluster.js) ----
   Each server is given the same LUXORA_MASTER_KEY. The keyring a rotation makes is kept in the
   database sealed with that key, so every server reads the same versions: a value one server seals
   with a new version, another opens after reading the keyring again. A server given a different key
   cannot open the shared keyring and refuses to start rather than seal what the others cannot read. */
const verNo = v => Number(String(v).replace(/^k/, "")) || 0;
const KEK = () => { const raw = String(process.env.LUXORA_MASTER_KEY || "").trim(); return /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : null; };
function sealRing(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", KEK(), iv); c.setAAD(Buffer.from("lux.keyring.v1"));
  const ct = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return [b64u(iv), b64u(c.getAuthTag()), b64u(ct)].join(".");
}
function openRing(sealed) {
  const [iv, tag, ct] = String(sealed).split(".");
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", KEK(), Buffer.from(iv, "base64url")); d.setAAD(Buffer.from("lux.keyring.v1")); d.setAuthTag(Buffer.from(tag, "base64url"));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8"));
  } catch (e) { throw new Error("This server's LUXORA_MASTER_KEY differs from the one the other servers use; give every server the same key"); }
}
function shareKeyring() {
  if (!DB || !KEK()) return false;
  const out = { current: keyVersion, keys: {} };
  for (const [v, k] of Object.entries(keyring)) out.keys[v] = k.toString("hex");
  r("INSERT INTO cluster_keyring(id, sealed, current, at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET sealed=excluded.sealed, current=excluded.current, at=excluded.at", sealRing(out), keyVersion, Date.now());
  /* the other servers are told; at start-up (the database module still loading) after this turn */
  const tell = () => { try { require("./cluster.js").bump("keyring"); } catch (e) { require("./logger.js").failed("lib/security.js", e); } };
  if (booting) setImmediate(tell); else tell();
  return true;
}
/* the shared keyring read again: versions this server lacks are added, the newest current one taken,
   and versions only this server has are shared. Two keyrings with one version holding different keys
   are refused. */
function syncKeyring() {
  if (!DB || !KEK()) return false;
  const row = g("SELECT sealed FROM cluster_keyring WHERE id=1");
  if (!row) return shareKeyring();
  const ring = openRing(row.sealed);
  let added = false, extra = false;
  for (const [v, k] of Object.entries(ring.keys || {})) {
    const b = Buffer.from(String(k), "hex");
    if (keyring[v]) { if (!crypto.timingSafeEqual(keyring[v], b)) throw new Error("The shared keyring and this server's keyring differ at " + v + "; restore one keyring on every server"); }
    else { keyring[v] = b; added = true; }
  }
  for (const v of Object.keys(keyring)) if (!(ring.keys || {})[v]) extra = true;
  if (ring.current && keyring[ring.current] && verNo(ring.current) > verNo(keyVersion)) { keyVersion = ring.current; added = true; }
  if (added) persistKeyring();
  if (extra || verNo(keyVersion) > verNo(ring.current)) shareKeyring();
  return added;
}
loadKeyring();
if (Object.keys(keyring).length === 0) rotateKey(true);
function masterKey() { return keyring[keyVersion]; }
/* a blind index: a keyed one-way digest (HMAC-SHA-256) of a value, bound to what it indexes, so a
   record can be found by a value (an owner's key) without that value being stored readable. Its
   key is derived from the keyring's first key, which rotation keeps, so an index stays findable
   after the encryption key turns over. */
function blindIndex(value, context) {
  const first = Object.keys(keyring).sort()[0];
  if (!first) throw new Error("No key to derive a blind index from");
  const k = crypto.createHmac("sha256", keyring[first]).update("lux.blind-index.v1").digest();
  return crypto.createHmac("sha256", k).update(String(context || "") + "\u0000" + String(value == null ? "" : value)).digest("hex");
}
let rewrapHook = null;
function onRewrap(fn) { rewrapHook = fn; }
function rewrapAll() { if (rewrapHook) try { rewrapHook(encryptSecret) } catch (e) { console.error("rewrap failed", e.message); } }

/* ================= L5: envelope encryption (AES-256-GCM, AAD-bound) ================= */
function encryptSecret(plaintext, context) {
  if (plaintext == null || plaintext === "") return plaintext;
  if (typeof plaintext === "string" && plaintext.startsWith("lux.v1.")) return plaintext;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", masterKey(), iv);
  cipher.setAAD(Buffer.from(String(context || "luxora")));
  const ct = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  return ["lux", "v1", keyVersion, b64u(iv), b64u(cipher.getAuthTag()), b64u(ct)].join(".");
}
function decryptSecret(sealed, context) {
  if (sealed == null || sealed === "") return sealed;
  const parts = String(sealed).split(".");
  if (parts.length !== 6 || parts[0] !== "lux" || parts[1] !== "v1") return sealed;
  const [, , kv, iv, tag, ct] = parts;
  let key = keyring[kv];
  /* a version another server made by rotating: the shared keyring is read again */
  if (!key) { try { syncKeyring(); } catch (e) { require("./logger.js").failed("lib/security.js", e); } key = keyring[kv]; }
  if (!key) throw new Error("Unknown key version in sealed value");
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(String(context || "luxora")));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}
function safeDecrypt(v, ctx) { try { return decryptSecret(v, ctx); } catch (e) { require("./logger.js").failed("lib/security.js", e); return ""; } }
function sealConfig(tenantId, providerId, config, secretKeys) {
  const out = {};
  for (const [k, v] of Object.entries(config || {})) out[k] = (secretKeys || []).includes(k) ? encryptSecret(v, tenantId + "|" + providerId + "|" + k) : v;
  return JSON.stringify(out);
}
function unsealConfig(tenantId, providerId, configJson) {
  let cfg = require("./db.js").readJson(configJson || "{}", {});
  const out = {};
  for (const [k, v] of Object.entries(cfg)) out[k] = typeof v === "string" && v.startsWith("lux.v1.") ? safeDecrypt(v, tenantId + "|" + providerId + "|" + k) : v;
  return out;
}

/* ================= PLATFORM POLICY ================= */
const DEFAULT_POLICY = {
  minPasswordLength: 8, requireLetterDigit: true, blockCommon: true,
  lockoutThreshold: 5, lockoutBaseSec: 30, lockoutCapSec: 900,
  platformMfaRequired: true, staffMfaRequired: true, registerPerHour: 120,
  authPerMin: 30, apiPerMin: 600, tenantPerMin: 0,
  /* how often live payments still pending are looked up with their gateway (0 = never) */
  paymentReconcileMinutes: 10,
  /* how often shoppers' alerts are re-checked and overdue pickup parcels expired (0 = never); other hosts the storefront may load images from (each an https: source in the CSP's img-src) */
  shopperSweepMinutes: 15, cspImgHosts: [],
  csrfEnabled: true, hsts: true, demoHints: true, cspInlineStyles: true,
  kdfV2: { logN: 17, r: 8, p: 2 },
  provisioning: { defaultPlanId: 1, seedCatalogByDefault: true, sandboxGatewaysByDefault: true, currencyOverridesAllowed: false, couponsAllowed: true, fiscalContextsAllowed: false, globalOffersAllowed: true,
    /* what a new store is given when its registration does not say: the deploy mode, how
       many of its country's payment gateways and carriers, the cash and house-shipping
       providers (empty = none), the delivery promise in days, and the country a store, an
       address or a warehouse is in when nothing else says */
    defaultCountry: require("./seed/defaults.json").country, ...require("./seed/defaults.json").provisioning, paymentGatewaysPerStore: 2, carriersPerStore: 2,
    shipDaysPriority: 2, shipDaysStandard: 5 }
};
/* LAW-023 · the security floor: the shipped baseline (DEFAULT_POLICY) a policy may tighten but never
   weaken. Each key says which way is tighter. Request ceilings (authPerMin, apiPerMin, tenantPerMin)
   are capacity, not the floor: the per-account lockout is what stops password guessing. */
const FLOOR = { minPasswordLength: "min", lockoutBaseSec: "min", lockoutCapSec: "min", lockoutThreshold: "max",
  requireLetterDigit: "on", blockCommon: "on", csrfEnabled: "on", hsts: "on", platformMfaRequired: "on" };
const KDF_FLOOR = { logN: "min" };
const weaker = (rule, v, base) => rule === "on" ? base === true && v !== true
  : rule === "min" ? !(Number(v) >= Number(base)) : !(Number(v) <= Number(base));
/* the keys of a policy that fall below the baseline */
function floorBreaches(p) {
  const out = [];
  for (const [k, rule] of Object.entries(FLOOR)) if (p[k] !== undefined && weaker(rule, p[k], DEFAULT_POLICY[k])) out.push(k);
  for (const [k, rule] of Object.entries(KDF_FLOOR)) if (p.kdfV2 && p.kdfV2[k] !== undefined && weaker(rule, p.kdfV2[k], DEFAULT_POLICY.kdfV2[k])) out.push("kdfV2." + k);
  return out;
}
/* a policy raised to the baseline wherever it fell below it */
function withFloor(p) {
  const q = { ...p, kdfV2: { ...(p.kdfV2 || {}) } };
  for (const k of floorBreaches(q)) { if (k.startsWith("kdfV2.")) q.kdfV2[k.slice(6)] = DEFAULT_POLICY.kdfV2[k.slice(6)]; else q[k] = DEFAULT_POLICY[k]; }
  return q;
}
let policyCache = null, policyTs = 0;
function policy(force) {
  if (!force && policyCache && Date.now() - policyTs < 5000) return policyCache;
  let saved = {}; try { saved = DB ? platSetting("policy", {}) : {}; } catch (e) { require("./logger.js").failed("lib/security.js", e); saved = {}; }
  /* a saved policy below the floor (written before the floor existed, or by hand) never takes effect */
  policyCache = JSON.parse(JSON.stringify(withFloor({ ...DEFAULT_POLICY, ...saved,
    kdfV2: { ...DEFAULT_POLICY.kdfV2, ...(saved.kdfV2 || {}) },
    provisioning: { ...DEFAULT_POLICY.provisioning, ...(saved.provisioning || {}) } })));
  policyTs = Date.now();
  return policyCache;
}
/* the country anything defaults to when nothing more specific names one — a policy value */
function defaultCountry() { return String(policy().provisioning.defaultCountry || DEFAULT_POLICY.provisioning.defaultCountry).toUpperCase(); }
function setPolicy(patch) {
  /* the stored policy is read, merged and written as one act: if it cannot be read, the change is
     refused — merging onto an empty policy would wipe every other setting on save */
  const cur = DB ? platSetting("policy", {}) : {};
  const merged = { ...cur, ...patch,
    kdfV2: { ...(cur.kdfV2 || {}), ...(patch.kdfV2 || {}) },
    provisioning: { ...(cur.provisioning || {}), ...(patch.provisioning || {}) } };
  platSet("policy", withFloor(merged));
  policyCache = null; return policy(true);
}

/* ================= L3: credential KDF ================= */
const KDF = { v1: { N: 1 << 14, r: 8, p: 1 } };
function kdfParams(ver) {
  const pol = policy();
  return ver === "v2" ? { N: 1 << Math.max(14, Math.min(20, (pol.kdfV2 && pol.kdfV2.logN) || 17)), r: (pol.kdfV2 && pol.kdfV2.r) || 8, p: (pol.kdfV2 && pol.kdfV2.p) || 2 } : (KDF[ver] || KDF.v1);
}
function kdfInput(pw, context) { return Buffer.concat([Buffer.from(String(pw), "utf8"), Buffer.from(PEPPER + (context || ""), "utf8")]); }
function kdfHash(pw, salt, ver, context) {
  const p = kdfParams(ver);
  return crypto.scryptSync(kdfInput(pw, context), Buffer.from(salt, "hex"), 32, { N: p.N, r: p.r, p: p.p, maxmem: 512 * 1024 * 1024 }).toString("hex");
}
/* the same KDF on libuv's thread pool. scryptSync at login cost ~100ms+ of event loop per
   attempt — every anonymous login/registration/hint request stalled every other request.
   Request paths use these; boot-time seeding keeps the sync form. */
function kdfHashAsync(pw, salt, ver, context) {
  const p = kdfParams(ver);
  return new Promise((resolve, reject) => crypto.scrypt(kdfInput(pw, context), Buffer.from(salt, "hex"), 32, { N: p.N, r: p.r, p: p.p, maxmem: 512 * 1024 * 1024 },
    (err, key) => err ? reject(err) : resolve(key.toString("hex"))));
}
async function kdfVerifyAsync(pw, salt, expectedHex, ver, context) {
  const a = Buffer.from(await kdfHashAsync(pw, salt, ver, context), "hex");
  const b = Buffer.from(String(expectedHex || ""), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function newSalt() { return crypto.randomBytes(16).toString("hex"); }
function currentKdf() { return "v2"; }
function kdfVerify(pw, salt, expectedHex, ver, context) {
  const a = Buffer.from(kdfHash(pw, salt, ver, context), "hex");
  const b = Buffer.from(expectedHex, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ================= L4: password policy ================= */
const COMMON = new Set(["password", "password1", "password12", "password123", "passw0rd", "qwerty", "123456", "12345678", "letmein", "welcome", "admin123", "changeme", "test1234", "iloveyou", "abc12345", "monkey123"]);
function checkPassword(pw, userContext) {
  const p = String(pw || ""); const pol = policy();
  if (p.length < pol.minPasswordLength) return "Password must be at least " + pol.minPasswordLength + " characters";
  if (pol.blockCommon && COMMON.has(p.toLowerCase())) return "Password is too common";
  if (pol.requireLetterDigit && (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p))) return "Password needs at least one letter and one digit";
  if (userContext && p.toLowerCase() === String(userContext).toLowerCase()) return "Password must differ from your email";
  return null;
}

/* ================= L8: durable rate limiting + login lockout ================= */
const buckets = new Map();     /* key -> [tokens, ts] */
/* how many servers share the traffic (lib/cluster.js heartbeat; 1 on a single server) */
const servers = () => { try { return Math.max(1, require("./cluster.js").liveCount()); } catch (e) { require("./logger.js").failed("lib/security.js", e); return 1; } };
const loginAttempts = new Map(); /* email -> [fails, until] */
function takeBucket(key, capacity, refillPerSec, cost) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) { b = [capacity, now]; buckets.set(key, b); }
  b[0] = Math.min(capacity, b[0] + (now - b[1]) / 1000 * refillPerSec); b[1] = now;
  const c = cost || 1;
  if (b[0] < c) return false;
  b[0] -= c; return true;
}
function RateLimiter(capacity, refillPerSec) {
  const cap = typeof capacity === "function" ? capacity : () => capacity;
  const ref = typeof refillPerSec === "function" ? refillPerSec : () => refillPerSec;
  /* with several servers behind one address, each keeps its share of the limit */
  return function (key, cost) { const n = servers(); return takeBucket(key, cap() / n, ref() / n, cost); };
}
/* per-store ceiling across all of a store's callers: policy().tenantPerMin, 0 (the default) = off */
function checkTenant(tenantId) {
  const perMin = (Number(policy().tenantPerMin) || 0) / servers();
  if (!tenantId || perMin <= 0) return true;
  return takeBucket("t:" + tenantId, perMin, perMin / 60);
}
/* Whose failures lock what. A guess from a device this account has never signed in on counts against
   the account for every unknown device; one from a device that HAS signed in counts against that
   device alone. So a stranger guessing at an account locks strangers out, never its owner. The
   device is a signed cookie given at sign-in; `account` carries its scope ("platform", "t<store>"). */
const DEVICE_COOKIE = "azd";
const deviceSig = (account, nonce) => blindIndex(account + "|" + nonce, "login.device").slice(0, 40);
function deviceFor(account) { const n = crypto.randomBytes(12).toString("hex"); return n + "." + deviceSig(String(account).toLowerCase(), n); }
/* the cookie holds the last few devices' marks, one per account signed in on this browser */
function deviceKnown(account, cookie) {
  for (const part of String(cookie || "").split("~").slice(0, 8)) {
    const [n, sig] = part.split(".");
    if (!n || !sig || sig.length !== 40) continue;
    if (crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(deviceSig(String(account).toLowerCase(), n)))) return n;
  }
  return null;
}
function deviceCookie(account, cookie) { return [deviceFor(account)].concat(String(cookie || "").split("~").filter(p => /^[0-9a-f]{24}\.[0-9a-f]{40}$/.test(p)).filter(p => deviceKnown(account, p) == null)).slice(0, 8).join("~"); }
function loginKey(account, cookie) { const d = deviceKnown(account, cookie); return String(account).toLowerCase() + (d ? "#" + d : ""); }
/* failures are counted in the database (login_attempts), so a guesser spread over several servers
   meets one count; without a database yet (first boot) they are counted here */
function attemptOf(e) {
  if (DB) try { const x = g("SELECT fails, until FROM login_attempts WHERE key=?", e); return x ? [Number(x.fails), Number(x.until)] : null; } catch (err) { require("./logger.js").failed("lib/security.js", err); }
  return loginAttempts.get(e) || null;
}
function noteLoginFail(email) {
  const e = String(email || "").toLowerCase(), pol = policy(), now = Date.now();
  /* the rate-limit buckets are snapshotted to the database as before */
  schedulePersist();
  let cur = null;
  if (DB) try {
    r("INSERT INTO login_attempts(key, fails, until, at) VALUES(?,1,0,?) ON CONFLICT(key) DO UPDATE SET fails=login_attempts.fails+1, at=excluded.at", e, now);
    cur = attemptOf(e);
    if (cur[0] >= pol.lockoutThreshold) { cur[1] = now + Math.min(pol.lockoutCapSec, pol.lockoutBaseSec * Math.pow(2, cur[0] - pol.lockoutThreshold)) * 1000; r("UPDATE login_attempts SET until=? WHERE key=?", cur[1], e); }
    return cur;
  } catch (err) { require("./logger.js").failed("lib/security.js", err); cur = null; }
  cur = loginAttempts.get(e) || [0, 0];
  cur[0]++;
  if (cur[0] >= pol.lockoutThreshold) cur[1] = now + Math.min(pol.lockoutCapSec, pol.lockoutBaseSec * Math.pow(2, cur[0] - pol.lockoutThreshold)) * 1000;
  loginAttempts.set(e, cur);
  return cur;
}
function noteLoginOk(email) { const e = String(email || "").toLowerCase(); loginAttempts.delete(e); if (DB) try { r("DELETE FROM login_attempts WHERE key=?", e); } catch (err) { require("./logger.js").failed("lib/security.js", err); } schedulePersist(); }
function lockState(email) {
  const a = attemptOf(String(email || "").toLowerCase());
  if (!a) return { locked: false };
  if (a[1] && Date.now() < a[1]) return { locked: true, retryAfterSec: Math.ceil((a[1] - Date.now()) / 1000) };
  if (a[1]) a[1] = 0;
  return { locked: false };
}
/* persistence: snapshot to security_state every 5s if dirty */
let dirty = false, persistTimer = null;
function schedulePersist() { dirty = true; if (!persistTimer) persistTimer = setInterval(persistState, 5000); if (persistTimer.unref) persistTimer.unref(); }
function persistState() {
  if (!DB || !dirty) return; dirty = false;
  try {
    const snap = { buckets: [...buckets.entries()].filter(([, b]) => b[0] < (policy().apiPerMin || 600)).slice(0, 2000), at: Date.now() };
    platSet("security_state", snap);
  } catch (e) { require("./logger.js").failed("lib/security.js", e); }
}
function restoreState() {
  if (!DB) return;
  try {
    const s = platSetting("security_state", null);
    if (!s) return;
    if (Date.now() - s.at < 15 * 60000) {
      for (const [k, v] of s.buckets || []) buckets.set(k, v);
    }
  } catch (e) { require("./logger.js").failed("lib/security.js", e); }
}

/* ================= L2: CSRF ================= */
function csrfToken() { return crypto.randomBytes(16).toString("hex"); }
function csrfOk(req, session) {
  const sent = req.headers["x-csrf"];
  return !!(sent && session.csrf && String(sent).length === String(session.csrf).length && crypto.timingSafeEqual(Buffer.from(String(sent)), Buffer.from(String(session.csrf))));
}

/* ================= L7: hash chain ================= */
function chainRow(prevHash, payload) {
  return crypto.createHash("sha256").update(String(prevHash || "GENESIS") + "|" + JSON.stringify(payload)).digest("hex");
}

/* ================= L1: headers & TLS ================= */
const HOST_RE = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
/* the policy's image hosts that are well-formed hostnames (a wildcard only as the first label) */
function imgHosts(p) { return (Array.isArray(p && p.cspImgHosts) ? p.cspImgHosts : []).map(h => String(h).trim().toLowerCase()).filter(h => HOST_RE.test(h)); }
/* whether this request reached the platform over HTTPS: directly (this process holds TLS) or,
   with LX_TRUST_PROXY=1, through a trusted proxy that terminated TLS and says so in
   X-Forwarded-Proto. Without the trust flag the header is client-supplied and ignored. Cookies
   carry Secure and responses carry HSTS whenever this is true. */
/* how many trusted proxies stand in front (LX_TRUST_PROXY); 0 = none */
function trustedHops() { const n = Number(process.env.LX_TRUST_PROXY); return Number.isInteger(n) && n > 0 && n < 10 ? n : 0; }
function httpsRequest(req) {
  if (req && req.socket && req.socket.encrypted) return true;
  if (!trustedHops()) return false;
  return String((req && req.headers && req.headers["x-forwarded-proto"]) || "").split(",")[0].trim().toLowerCase() === "https";
}
function securityHeaders(tls, pol) {
  const p = pol || policy();
  return {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:" + imgHosts(p).map(h => " https://" + h).join("") + "; style-src 'self'" + (p.cspInlineStyles ? " 'unsafe-inline'" : "") + "; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    /* the store's own pages may ask for the device's position (a rider's pickup, a driver's live
       position — lib/trips.js); the browser still asks the person first. Nothing else may */
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(self), payment=()",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "X-XSS-Protection": "0"
  };
}
function tlsReady() {
  if (process.env.LUX_TLS !== "1") return null;
  try {
    if (process.env.LUX_TLS_KEY && process.env.LUX_TLS_CERT && fs.existsSync(process.env.LUX_TLS_KEY) && fs.existsSync(process.env.LUX_TLS_CERT))
      return { key: fs.readFileSync(process.env.LUX_TLS_KEY), cert: fs.readFileSync(process.env.LUX_TLS_CERT) };
  } catch (e) { console.error("custom TLS material failed:", e.message); }
  const key = path.join(DATA_DIR, "tls-key.pem"), crt = path.join(DATA_DIR, "tls-cert.pem");
  if (fs.existsSync(key) && fs.existsSync(crt)) return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
  try {
    const { execFileSync } = require("child_process");
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "365", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,DNS:*.localhost"], { stdio: "ignore" });
    fs.chmodSync(key, 0o600);
    return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
  } catch (e) { console.error("TLS cert generation failed (openssl missing?) — HTTP only", e.message); return null; }
}

/* ================= L9: SRI ================= */
const sriCache = new Map(); /* abs path -> { mtimeMs, size, integrity, version } */
function sriFile(abs) {
  let st; try { st = fs.statSync(abs); } catch (e) { require("./logger.js").failed("lib/security.js", e); return null; }
  if (!st.isFile()) return null;
  const hit = sriCache.get(abs);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit; /* rehash only when the file changes */
  const buf = fs.readFileSync(abs);
  const integrity = "sha384-" + crypto.createHash("sha384").update(buf).digest("base64");
  const version = integrity.slice(7).replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
  const ent = { mtimeMs: st.mtimeMs, size: st.size, integrity, version };
  sriCache.set(abs, ent);
  return ent;
}
function applySri(html, pubDir) {
  const root = path.normalize(pubDir) + path.sep;
  const inject = (tag, attr) => {
    if (/\bintegrity=/i.test(tag)) return tag; /* never double-inject */
    const m = new RegExp("\\b" + attr + "=\"([^\"]+)\"").exec(tag);
    if (!m) return tag;
    const raw = m[1].replace(/&amp;/g, "&");
    if (/^(https?:)?\/\//i.test(raw) || /^data:/i.test(raw)) return tag; /* leave external/data URIs alone */
    const clean = raw.split("?")[0].split("#")[0];
    const abs = path.normalize(path.join(pubDir, clean));
    if (abs.indexOf(root) !== 0) return tag;
    const ent = sriFile(abs);
    if (!ent) return tag;
    return tag.replace(m[0], attr + "=\"" + clean + "?v=" + ent.version + "\" integrity=\"" + ent.integrity + "\" crossorigin=\"anonymous\"");
  };
  return html
    .replace(/<script\b[^>]*\bsrc="[^"]+"[^>]*>/gi, t => inject(t, "src"))
    .replace(/<link\b[^>]*\bhref="[^"]+\.css"[^>]*>/gi, t => inject(t, "href"));
}

/* ================= scorecard ================= */
function scorecard(extra) {
  const p = policy();
  return [
    { n: 1, layer: "Transport", detail: `CSP (${p.cspInlineStyles ? "inline styles allowed via policy" : "inline styles FORBIDDEN via policy"}), frame-ancestors none, nosniff, TLS ${extra.tls ? "ENABLED" : "opt-in (LUX_TLS=1, optional LUX_TLS_KEY/CERT)"}`, status: "active" },
    { n: 2, layer: "Session integrity", detail: "CSRF double-submit " + (p.csrfEnabled ? "ENFORCED" : "policy-disabled") + ", timing-safe, tenant-pinned state", status: "active" },
    { n: 3, layer: "Credential KDF", detail: `scrypt v2 N=2^${p.kdfV2.logN} r=${p.kdfV2.r} p=${p.kdfV2.p}${p ? (extra.pepper ? " + pepper" : " (no pepper env)") : ""}, transparent v1→v2 upgrade`, status: "active" },
    { n: 4, layer: "Password policy", detail: `min ${p.minPasswordLength} chars, ${p.requireLetterDigit ? "letter+digit" : "classes off"}, ${p.blockCommon ? "common-blocklist on" : "blocklist off"}, reuse history`, status: "active" },
    { n: 5, layer: "At-rest encryption", detail: "AES-256-GCM envelope seals, AAD-bound tenant|provider|field, auth-tag tamper detection", status: "active" },
    { n: 6, layer: "Key management", detail: `versioned master keyring (${extra.keyInfo.count} keys, current ${extra.keyInfo.version}), rotation auto-rewraps`, status: "active" },
    { n: 7, layer: "Audit integrity", detail: "SHA-256 hash-chained audit log, verify endpoints, tamper detection", status: "active" },
    { n: 8, layer: "Abuse control", detail: `durable token-bucket (${p.authPerMin}/min auth, ${p.apiPerMin}/min api), lockout after ${p.lockoutThreshold} failures`, status: "active" },
    { n: 9, layer: "Supply chain & input", detail: "SRI sha384 on every JS/CSS, parameterized SQL, strict entity schema validation, HTML escaping", status: "active" },
    { n: 10, layer: "Isolation & least privilege", detail: "tenant-scoped rows, platformOnly entity guards, role gates, suspended-store block, policy gates (coupons/currency/fiscal)", status: "active" }
  ];
}

module.exports = { trustedHops, httpsRequest, imgHosts, kdfHashAsync, kdfVerifyAsync,
  initDb, rewrapSecrets, platSetting, platSet, policy, setPolicy, defaultCountry, DEFAULT_POLICY, FLOOR, floorBreaches,
  encryptSecret, decryptSecret, safeDecrypt, blindIndex, sealConfig, unsealConfig, rotateKey, syncKeyring, shareKeyring, keyInfo: () => ({ version: keyVersion, count: Object.keys(keyring).length }),
  onRewrap, kdfHash, newSalt, currentKdf, kdfVerify, checkPassword,
  DEVICE_COOKIE, deviceCookie, loginKey,
  RateLimiter, checkTenant, noteLoginFail, noteLoginOk, lockState, persistState,
  csrfToken, csrfOk, chainRow, securityHeaders, tlsReady, applySri, scorecard
};
