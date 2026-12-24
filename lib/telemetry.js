/* LUXORA Platform — OpenTelemetry traces
   Request spans (server.js) + custom spans for wallet ops, GOIP chain, capability resolution, authz checks */
"use strict";

const { trace, context, SpanStatusCode, propagation } = require("@opentelemetry/api");

let _provider = null;
let _tracer = null;

/**
 * Start sending traces. Off unless OTEL_EXPORTER_OTLP_ENDPOINT names a collector: without one every
 * span call below is a no-op and the SDK is not even loaded.
 */
async function initTelemetry({ serviceName = "luxora", endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT } = {}) {
  if (_provider || !endpoint) return { tracer: getTracer() };
  try {
    const { NodeTracerProvider, BatchSpanProcessor } = require("@opentelemetry/sdk-trace-node");
    const { resourceFromAttributes } = require("@opentelemetry/resources");
    const { OTLPTraceExporter } = require("@opentelemetry/exporter-trace-otlp-http");
    const auth = process.env.OTEL_EXPORTER_OTLP_HEADERS_AUTHORIZATION;
    const exporter = new OTLPTraceExporter({ url: endpoint.replace(/\/+$/, "") + "/v1/traces", headers: auth ? { Authorization: auth } : {} });
    _provider = new NodeTracerProvider({
      resource: resourceFromAttributes({
        "service.name": serviceName, "service.version": require("../package.json").version,
        "deployment.environment.name": process.env.NODE_ENV || "development",
        "host.name": require("os").hostname(), "process.pid": process.pid
      }),
      spanProcessors: [new BatchSpanProcessor(exporter)]
    });
    _provider.register();
    _tracer = trace.getTracer(serviceName);
    console.log("[telemetry] sending traces to " + new URL(endpoint).host);
  } catch (e) { _provider = null; console.error("[telemetry] not started:", e.message); }
  return { tracer: getTracer() };
}

/**
 * Get the tracer instance
 */
function getTracer() {
  if (!_tracer) {
    _tracer = trace.getTracer("luxora");
  }
  return _tracer;
}

/**
 * Create a custom span with standard attributes
 * @param {string} name - Span name
 * @param {Object} attributes - Initial attributes
 * @param {Object} options - Span options
 */
function startSpan(name, attributes = {}, options = {}) {
  const tracer = getTracer();
  return tracer.startSpan(name, {
    attributes: {
      "service.name": "luxora",
      "span.kind": "internal",
      ...attributes
    },
    ...options
  });
}

/**
 * Execute a function within a span
 * @param {string} name - Span name
 * @param {Function} fn - Async function to execute
 * @param {Object} attributes - Span attributes
 */
async function withSpan(name, fn, attributes = {}) {
  const span = startSpan(name, attributes);
  try {
    const result = await fn(span);
    span.setStatus({ code: SpanStatusCode.OK });
    return result;
  } catch (e) {
    span.setStatus({ code: SpanStatusCode.ERROR, message: e.message });
    span.recordException(e);
    throw e;
  } finally {
    span.end();
  }
}

/**
 * Custom span helpers for LUXORA domains
 */

// Wallet operations
async function traceWalletOp(operation, holderKey, fn, attrs = {}) {
  return withSpan(`wallet.${operation}`, fn, {
    "luxora.domain": "wallet",
    "wallet.operation": operation,
    "wallet.holder_key": holderKey,
    ...attrs
  });
}

// GOIP chain stages (8 stages: context -> condition -> eligibility -> benefit -> execution -> settlement -> audit -> intelligence)
async function traceGOIPStage(stage, offerId, fn, attrs = {}) {
  return withSpan(`goip.${stage}`, fn, {
    "luxora.domain": "goip",
    "goip.stage": stage,
    "goip.offer_id": offerId,
    ...attrs
  });
}

// Capability resolution
async function traceCapabilityResolution(capabilityAtom, tenantId, fn, attrs = {}) {
  return withSpan(`capability.resolve`, fn, {
    "luxora.domain": "capability",
    "capability.atom": capabilityAtom,
    "capability.tenant_id": tenantId,
    ...attrs
  });
}

// AuthZ checks
async function traceAuthzCheck(action, resource, tenantId, fn, attrs = {}) {
  return withSpan(`authz.check`, fn, {
    "luxora.domain": "authz",
    "authz.action": action,
    "authz.resource": resource,
    "authz.tenant_id": tenantId,
    ...attrs
  });
}

// Entity operations
async function traceEntityOp(operation, kindId, entityId, fn, attrs = {}) {
  return withSpan(`entity.${operation}`, fn, {
    "luxora.domain": "entity",
    "entity.operation": operation,
    "entity.kind_id": kindId,
    "entity.id": entityId,
    ...attrs
  });
}

// Kernel operations
async function traceKernelOp(operation, kindId, fn, attrs = {}) {
  return withSpan(`kernel.${operation}`, fn, {
    "luxora.domain": "kernel",
    "kernel.operation": operation,
    "kernel.kind_id": kindId,
    ...attrs
  });
}

// Database operations
async function traceDbOp(operation, table, fn, attrs = {}) {
  return withSpan(`db.${operation}`, fn, {
    "luxora.domain": "database",
    "db.operation": operation,
    "db.table": table,
    ...attrs
  });
}

// External service calls
async function traceExternalCall(service, operation, fn, attrs = {}) {
  return withSpan(`external.${service}.${operation}`, fn, {
    "luxora.domain": "external",
    "external.service": service,
    "external.operation": operation,
    ...attrs
  });
}

/**
 * Add event to current span
 */
function addSpanEvent(name, attributes = {}) {
  const span = trace.getSpan(context.active());
  if (span) {
    span.addEvent(name, attributes);
  }
}

/**
 * Set attribute on current span
 */
function setSpanAttribute(key, value) {
  const span = trace.getSpan(context.active());
  if (span) {
    span.setAttribute(key, value);
  }
}

/**
 * Get current trace context for propagation
 */
function getTraceContext() {
  const span = trace.getSpan(context.active());
  if (!span) return null;
  const ctx = span.spanContext();
  return {
    traceId: ctx.traceId,
    spanId: ctx.spanId,
    traceFlags: ctx.traceFlags
  };
}

/**
 * Inject trace context into headers (W3C TraceContext)
 */
function injectTraceContext(carrier = {}) {
  propagation.inject(context.active(), carrier);
  return carrier;
}

/**
 * Extract trace context from headers
 */
function extractTraceContext(carrier) {
  return propagation.extract(context.active(), carrier);
}

/**
 * Shutdown telemetry gracefully
 */
async function shutdown() {
  const p = _provider; _provider = null;
  if (p) await p.shutdown();
}

module.exports = {
  initTelemetry,
  getTracer,
  startSpan,
  withSpan,
  traceWalletOp,
  traceGOIPStage,
  traceCapabilityResolution,
  traceAuthzCheck,
  traceEntityOp,
  traceKernelOp,
  traceDbOp,
  traceExternalCall,
  addSpanEvent,
  setSpanAttribute,
  getTraceContext,
  injectTraceContext,
  extractTraceContext,
  shutdown
};