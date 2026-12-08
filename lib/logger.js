/* LUXORA Platform - Structured logger with OpenTelemetry correlation (JSON in prod, plain in dev) */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const isProd = process.env.NODE_ENV === "production";
const ROOT_DIR = path.join(__dirname, "..");
/* file output is opt-in: the container runs read-only, so a log directory is a deliberate mount (LX_LOG_DIR) */
const LOG_DIR = process.env.LX_LOG_DIR ? path.resolve(process.env.LX_LOG_DIR) : "";
const AUDIT_EVENTS = new Set([
  "auth:login", "auth:logout", "auth:register", "auth:verify-mfa",
  "auth:change-password", "auth:reset-password", "auth:session-revoke",
  "admin:create", "admin:delete", "admin:update",
  "security:key-rotate", "security:config-change",
  "tenant:create", "tenant:delete", "tenant:plan-change",
  "role:change", "permission:grant", "permission:revoke",
  "order:create", "order:cancel", "order:refund",
  "payment:charge", "payment:refund", "payment:webhook",
  "content:publish", "content:delete",
]);

// Log levels with numeric priority
const LOG_LEVELS = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60
};

// Current log level (configurable via LX_LOG_LEVEL)
const CURRENT_LEVEL = LOG_LEVELS[process.env.LX_LOG_LEVEL?.toLowerCase()] || LOG_LEVELS.info;

// OpenTelemetry correlation context
let _traceContext = null;
function setTraceContext(context) { _traceContext = context; }
function getTraceContext() { return _traceContext; }

function appendLine(name, entry) {
  if (!LOG_DIR) return;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFile(path.join(LOG_DIR, `${name}-${entry.ts.slice(0, 10)}.log`), JSON.stringify(entry) + "\n", () => {});
  } catch (e) {
    process.stderr.write("[log file] " + LOG_DIR + ": " + e.message + "\n");
  }
}

function _shouldLog(level) {
  return LOG_LEVELS[level] >= CURRENT_LEVEL;
}

function _buildEntry(level, msg, data) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg,
    service: "luxora",
    environment: process.env.NODE_ENV || "development",
    hostname: require("os").hostname(),
    pid: process.pid,
    ...(data || {})
  };

  // Add OpenTelemetry trace context if available
  const traceCtx = getTraceContext();
  if (traceCtx) {
    entry.trace_id = traceCtx.traceId;
    entry.span_id = traceCtx.spanId;
    entry.trace_flags = traceCtx.traceFlags;
  }

  return entry;
}

function _write(level, msg, data) {
  if (!_shouldLog(level)) return;
  const entry = _buildEntry(level, msg, data);
  appendLine(level, entry);
  if (isProd) {
    console[level === "error" || level === "fatal" ? "error" : level === "warn" ? "warn" : "log"](JSON.stringify(entry));
  } else {
    console[level === "error" || level === "fatal" ? "error" : level === "warn" ? "warn" : "log"](`[${level.toUpperCase()}] ${msg} ${JSON.stringify(data || {})}`);
  }
}

function trace(msg, data) { _write("trace", msg, data); }
function debug(msg, data) { _write("debug", msg, data); }
function info(msg, data) { _write("info", msg, data); }
function warn(msg, data) { _write("warn", msg, data); }
function error(msg, data) { _write("error", msg, data); }
function fatal(msg, data) { _write("fatal", msg, data); }

function audit(event, tenantId, userId, details) {
  if (!AUDIT_EVENTS.has(event)) return;
  const entry = {
    ts: new Date().toISOString(),
    level: "audit",
    event,
    tenant_id: tenantId,
    user_id: userId,
    id: crypto.randomUUID(),
    service: "luxora",
    ...(details || {})
  };
  const traceCtx = getTraceContext();
  if (traceCtx) {
    entry.trace_id = traceCtx.traceId;
    entry.span_id = traceCtx.spanId;
  }
  appendLine("audit", entry);
  return entry;
}

function requestLogger(req, res, next) {
  const start = Date.now();
  const id = crypto.randomUUID();
  req.id = id;

  // Extract trace context from headers (W3C TraceContext)
  const traceparent = req.headers["traceparent"];
  if (traceparent) {
    const [version, traceId, parentId, flags] = traceparent.split("-");
    setTraceContext({ traceId, spanId: parentId, traceFlags: flags });
  }

  res.on("finish", () => {
    const d = Date.now() - start;
    const url = req.originalUrl || req.url;
    const logData = {
      method: req.method,
      path: url,
      status: res.statusCode,
      duration: d,
      reqId: id,
      userAgent: req.headers["user-agent"],
      ip: req.ip || req.connection?.remoteAddress
    };

    if (res.statusCode >= 500) error("server-error", logData);
    else if (res.statusCode >= 400) warn("client-error", logData);
    else info("request", logData);

    // Clear trace context after request
    setTraceContext(null);
  });
  next();
}

/* THE one way a failure that the caller chose to tolerate is recorded (one owner per concept).
   A tolerated failure used to vanish in an empty catch; now each says where it was, what failed
   and the first frame of its stack, so a fault that keeps happening is seen and fixed. */
function failed(where, err) {
  const e = err instanceof Error ? err : new Error(String(err));
  const frames = String(e.stack || "").split("\n").slice(1).map(l => l.trim()).filter(l => l.startsWith("at "));
  const frame = frames.find(l => l.includes(ROOT_DIR) && !l.includes("node_modules")) || frames[0] || "";
  error("tolerated failure", { where: String(where || ""), error: e.message, at: frame.replace(/^at /, "") });
}

/**
 * Create a child logger with additional context
 */
function child(bindings) {
  return {
    trace: (msg, data) => trace(msg, { ...bindings, ...data }),
    debug: (msg, data) => debug(msg, { ...bindings, ...data }),
    info: (msg, data) => info(msg, { ...bindings, ...data }),
    warn: (msg, data) => warn(msg, { ...bindings, ...data }),
    error: (msg, data) => error(msg, { ...bindings, ...data }),
    fatal: (msg, data) => fatal(msg, { ...bindings, ...data }),
    audit: (event, tenantId, userId, details) => audit(event, tenantId, userId, { ...bindings, ...details })
  };
}

module.exports = {
  trace, debug, info, warn, error, fatal,
  audit, requestLogger, AUDIT_EVENTS, failed,
  child,
  setTraceContext, getTraceContext,
  LOG_LEVELS
};
