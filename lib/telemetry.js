/* LUXORA Platform — OpenTelemetry SDK Setup
   Auto-instrumentation + custom spans for wallet ops, GOIP chain, capability resolution, authz checks */
"use strict";

const { NodeTracerProvider } = require("@opentelemetry/sdk-trace-node");
const { registerInstrumentations } = require("@opentelemetry/instrumentation");
const { HttpInstrumentation } = require("@opentelemetry/instrumentation-http");
const { ExpressInstrumentation } = require("@opentelemetry/instrumentation-express");
const { PgInstrumentation } = require("@opentelemetry/instrumentation-pg");
const { RedisInstrumentation } = require("@opentelemetry/instrumentation-redis");
const { Resource } = require("@opentelemetry/resources");
const { SemanticResourceAttributes } = require("@opentelemetry/semantic-conventions");
const { BatchSpanProcessor } = require("@opentelemetry/sdk-trace-base");
const { trace, context, SpanStatusCode, propagation } = require("@opentelemetry/api");
const { OTLPTraceExporter } = require("@opentelemetry/exporter-trace-otlp-http");
const { OTLPLogExporter } = require("@opentelemetry/exporter-logs-otlp-http");
const { LoggerProvider } = require("@opentelemetry/sdk-logs");
const { BatchLogRecordProcessor } = require("@opentelemetry/sdk-logs");

let _initialized = false;
let _tracer = null;
let _loggerProvider = null;
let _meterProvider = null;

/**
 * Initialize OpenTelemetry SDK
 * @param {Object} options
 * @param {string} options.serviceName - Service name (default: luxora)
 * @param {string} options.endpoint - OTLP endpoint (default: from OTEL_EXPORTER_OTLP_ENDPOINT)
 * @param {Object} options.attributes - Additional resource attributes
 * @param {boolean} options.enabled - Enable/disable (default: true in production)
 */
async function initTelemetry(options = {}) {
  if (_initialized) return { tracer: _tracer, loggerProvider: _loggerProvider };

  const {
    serviceName = "luxora",
    endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://localhost:4318",
    attributes = {},
    enabled = process.env.NODE_ENV === "production" || process.env.OTEL_ENABLED === "true"
  } = options;

  if (!enabled) {
    console.log("[telemetry] OpenTelemetry disabled (NODE_ENV !== production)");
    // Return no-op implementations
    _tracer = trace.getTracer(serviceName);
    return { tracer: _tracer, loggerProvider: null };
  }

  try {
    // Resource with service info
    const resource = new Resource({
      [SemanticResourceAttributes.SERVICE_NAME]: serviceName,
      [SemanticResourceAttributes.SERVICE_VERSION]: process.env.npm_package_version || "unknown",
      [SemanticResourceAttributes.DEPLOYMENT_ENVIRONMENT]: process.env.NODE_ENV || "development",
      [SemanticResourceAttributes.HOST_NAME]: require("os").hostname(),
      [SemanticResourceAttributes.PROCESS_PID]: process.pid,
      ...attributes
    });

    // Tracer Provider
    const provider = new NodeTracerProvider({ resource });

    // OTLP Trace Exporter
    const traceExporter = new OTLPTraceExporter({
      url: `${endpoint}/v1/traces`,
      headers: {
        "Authorization": process.env.OTEL_EXPORTER_OTLP_HEADERS_AUTHORIZATION || ""
      }
    });

    provider.addSpanProcessor(new BatchSpanProcessor(traceExporter, {
      maxQueueSize: 2048,
      scheduledDelayMillis: 5000,
      maxExportBatchSize: 512
    }));

    // Register provider
    provider.register();

    // Auto-instrumentations
    registerInstrumentations({
      tracerProvider: provider,
      instrumentations: [
        new HttpInstrumentation({
          requestHook: (span, request) => {
            span.setAttribute("http.request.header.user-agent", request.headers?.["user-agent"] || "");
          },
          responseHook: (span, response) => {
            span.setAttribute("http.response.header.content-type", response.getHeader?.("content-type") || "");
          }
        }),
        new ExpressInstrumentation(),
        new PgInstrumentation({
          enhancedDatabaseReporting: true,
          responseHook: (span, result) => {
            if (result?.rows?.length) {
              span.setAttribute("db.rows_returned", result.rows.length);
            }
          }
        }),
        new RedisInstrumentation()
      ]
    });

    // Logger Provider for structured logs to Loki/OTLP
    _loggerProvider = new LoggerProvider({ resource });
    const logExporter = new OTLPLogExporter({
      url: `${endpoint}/v1/logs`
    });
    _loggerProvider.addLogRecordProcessor(new BatchLogRecordProcessor(logExporter));

    // Get tracer
    _tracer = trace.getTracer(serviceName);

    _initialized = true;
    console.log("[telemetry] OpenTelemetry initialized", { serviceName, endpoint });

    return { tracer: _tracer, loggerProvider: _loggerProvider };
  } catch (e) {
    console.error("[telemetry] Failed to initialize:", e.message);
    // Return no-op tracer on failure
    _tracer = trace.getTracer(serviceName);
    return { tracer: _tracer, loggerProvider: null };
  }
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
  if (_loggerProvider) {
    await _loggerProvider.shutdown();
  }
  // Tracer provider shutdown is handled by process exit
  _initialized = false;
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