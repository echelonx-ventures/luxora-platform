/**
 * ============================== DISTRIBUTED TRACING UI INTEGRATION ==============================
 * Jaeger/Tempo integration for trace search, visualization, and analysis.
 * Provides client libraries and query APIs for the tracing backend.
 */

const { trace, context, propagation, SpanStatusCode } = require("@opentelemetry/api");
const { JaegerExporter } = require("@opentelemetry/exporter-jaeger");
const { CollectorTraceExporter } = require("@opentelemetry/exporter-collector-grpc");
const { Resource } = require("@opentelemetry/resources");
const { SemanticResourceAttributes } = require("@opentelemetry/semantic-conventions");
const { NodeTracerProvider } = require("@opentelemetry/sdk-trace-node");
const { SimpleSpanProcessor, BatchSpanProcessor } = require("@opentelemetry/sdk-trace-base");
const logger = require("./logger.js");

let _tracerProvider = null;
let _jaegerExporter = null;
let _tempoExporter = null;
let _queryClient = null;

/**
 * Initialize Jaeger/Tempo exporters for trace export
 */
async function initTracingExporters(options = {}) {
  const {
    serviceName = process.env.OTEL_SERVICE_NAME || "luxora",
    jaegerEndpoint = process.env.JAEGER_ENDPOINT || "http://localhost:14268/api/traces",
    tempoEndpoint = process.env.TEMPO_ENDPOINT || "http://localhost:4317",
    environment = process.env.NODE_ENV || "development",
    sampleRate = parseFloat(process.env.TRACE_SAMPLE_RATE || "1.0"),
  } = options;

  // Create tracer provider with resource
  const resource = new Resource({
    [SemanticResourceAttributes.SERVICE_NAME]: serviceName,
    [SemanticResourceAttributes.SERVICE_VERSION]: process.env.npm_package_version || "1.0.0",
    [SemanticResourceAttributes.DEPLOYMENT_ENVIRONMENT]: environment,
    "luxora.node": require("./cluster.js").NODE,
  });

  _tracerProvider = new NodeTracerProvider({
    resource,
    sampler: {
      shouldSample: () => ({
        decision: Math.random() < sampleRate ? 2 : 1, // RECORD_AND_SAMPLE : NOT_RECORD
      }),
    },
  });

  // Jaeger Exporter (HTTP Thrift)
  if (jaegerEndpoint) {
    try {
      _jaegerExporter = new JaegerExporter({
        endpoint: jaegerEndpoint,
      });
      _tracerProvider.addSpanProcessor(new BatchSpanProcessor(_jaegerExporter, {
        scheduledDelayMillis: 5000,
        maxExportBatchSize: 512,
        maxQueueSize: 2048,
      }));
      logger.info("Jaeger exporter initialized", { endpoint: jaegerEndpoint });
    } catch (e) {
      logger.warn("Jaeger exporter failed to initialize", { error: e.message });
    }
  }

  // Tempo Exporter (OTLP gRPC)
  if (tempoEndpoint) {
    try {
      _tempoExporter = new CollectorTraceExporter({
        url: tempoEndpoint,
      });
      _tracerProvider.addSpanProcessor(new BatchSpanProcessor(_tempoExporter, {
        scheduledDelayMillis: 5000,
        maxExportBatchSize: 512,
        maxQueueSize: 2048,
      }));
      logger.info("Tempo exporter initialized", { endpoint: tempoEndpoint });
    } catch (e) {
      logger.warn("Tempo exporter failed to initialize", { error: e.message });
    }
  }

  _tracerProvider.register({
    propagator: new propagation.CompositePropagator({
      propagators: [
        new propagation.W3CTraceContextPropagator(),
        new propagation.W3CBaggagePropagator(),
      ],
    }),
  });

  logger.info("Tracing exporters initialized", {
    serviceName,
    jaeger: !!_jaegerExporter,
    tempo: !!_tempoExporter,
    sampleRate
  });

  return _tracerProvider;
}

/**
 * Get the tracer provider
 */
function getTracerProvider() {
  return _tracerProvider;
}

/**
 * Get a tracer for a specific module
 */
function getTracer(name, version) {
  if (!_tracerProvider) {
    logger.warn("Tracer provider not initialized, returning noop tracer");
    return trace.getTracer(name, version);
  }
  return _tracerProvider.getTracer(name, version);
}

/**
 * ============================== TRACE QUERY CLIENT ==============================
 * Client for querying Jaeger/Tempo for trace search and analysis
 */

class TraceQueryClient {
  constructor(options = {}) {
    this.jaegerQueryUrl = options.jaegerQueryUrl || process.env.JAEGER_QUERY_URL || "http://localhost:16686";
    this.tempoQueryUrl = options.tempoQueryUrl || process.env.TEMPO_QUERY_URL || "http://localhost:3100";
    this.provider = options.provider || "auto"; // "jaeger" | "tempo" | "auto"
    this.timeout = options.timeout || 30000;
  }

  async _fetch(url, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeout);
    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...options.headers,
        },
      });
      clearTimeout(timeout);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      return response.json();
    } catch (e) {
      clearTimeout(timeout);
      throw e;
    }
  }

  /**
   * Search traces with filters
   * @param {Object} params - Search parameters
   * @param {string} params.service - Service name filter
   * @param {string} params.operation - Operation name filter
   * @param {string} params.tag - Tag filter (key:value)
   * @param {number} params.start - Start time (unix ms)
   * @param {number} params.end - End time (unix ms)
   * @param {number} params.duration - Minimum duration (microseconds)
   * @param {number} params.limit - Max results
   * @param {string} params.tenant - Tenant filter (Tempo)
   */
  async searchTraces(params = {}) {
    const {
      service,
      operation,
      tag,
      start = Date.now() - 3600000, // Last hour
      end = Date.now(),
      duration,
      limit = 50,
      tenant,
    } = params;

    if (this.provider === "tempo" || (this.provider === "auto" && this.tempoQueryUrl)) {
      return this._searchTempo({ service, operation, tag, start, end, duration, limit, tenant });
    }
    return this._searchJaeger({ service, operation, tag, start, end, duration, limit });
  }

  async _searchJaeger(params) {
    const queryParams = new URLSearchParams({
      limit: params.limit.toString(),
      start: (params.start * 1000).toString(), // Jaeger uses microseconds
      end: (params.end * 1000).toString(),
    });
    if (params.service) queryParams.append("service", params.service);
    if (params.operation) queryParams.append("operation", params.operation);
    if (params.tag) queryParams.append("tags", params.tag);
    if (params.duration) queryParams.append("minDuration", params.duration.toString());

    const url = `${this.jaegerQueryUrl}/api/traces?${queryParams}`;
    const data = await this._fetch(url);
    return data.data || [];
  }

  async _searchTempo(params) {
    // Tempo uses LogQL-style queries or TraceQL
    // Using TraceQL for trace search
    let query = `{service="${params.service || "luxora}"}`;
    if (params.operation) query += ` | name="${params.operation}"`;
    if (params.tag) {
      const [key, value] = params.tag.split(":");
      query += ` | ${key}="${value}"`;
    }
    if (params.duration) {
      query += ` | duration > ${params.duration}us`;
    }

    const url = `${this.tempoQueryUrl}/api/traces/query`;
    const body = {
      query,
      start: new Date(params.start).toISOString(),
      end: new Date(params.end).toISOString(),
      limit: params.limit,
    };
    if (params.tenant) body.tenant = params.tenant;

    const data = await this._fetch(url, { method: "POST", body: JSON.stringify(body) });
    return data.traces || data.data || [];
  }

  /**
   * Get trace by ID
   */
  async getTrace(traceId, tenant = null) {
    if (this.provider === "tempo" || (this.provider === "auto" && this.tempoQueryUrl)) {
      const url = `${this.tempoQueryUrl}/api/traces/${traceId}`;
      const headers = tenant ? { "X-Scope-OrgID": tenant } : {};
      return this._fetch(url, { headers });
    }
    const url = `${this.jaegerQueryUrl}/api/traces/${traceId}`;
    return this._fetch(url);
  }

  /**
   * Get services list
   */
  async getServices(tenant = null) {
    if (this.provider === "tempo" || (this.provider === "auto" && this.tempoQueryUrl)) {
      const url = `${this.tempoQueryUrl}/api/traces/services`;
      const headers = tenant ? { "X-Scope-OrgID": tenant } : {};
      return this._fetch(url, { headers });
    }
    const url = `${this.jaegerQueryUrl}/api/services`;
    return this._fetch(url);
  }

  /**
   * Get operations for a service
   */
  async getOperations(service, tenant = null) {
    if (this.provider === "tempo" || (this.provider === "auto" && this.tempoQueryUrl)) {
      // Tempo doesn't have a direct operations endpoint, use search
      return this.searchTraces({ service, limit: 1000 }).then(traces =>
        [...new Set(traces.flatMap(t => t.spans?.map(s => s.name) || []))]
      );
    }
    const url = `${this.jaegerQueryUrl}/api/operations?service=${service}`;
    return this._fetch(url);
  }

  /**
   * Get trace summary statistics
   */
  async getTraceStats(params = {}) {
    const traces = await this.searchTraces({ ...params, limit: 1000 });

    const stats = {
      totalTraces: traces.length,
      totalSpans: 0,
      avgDurationMs: 0,
      p50DurationMs: 0,
      p95DurationMs: 0,
      p99DurationMs: 0,
      errorRate: 0,
      byService: {},
      byOperation: {},
      byStatus: { ok: 0, error: 0 },
    };

    const durations = [];
    for (const trace of traces) {
      const spans = trace.spans || trace.data?.[0]?.spans || [];
      stats.totalSpans += spans.length;

      for (const span of spans) {
        const durationMs = (span.duration || 0) / 1000; // Convert to ms
        durations.push(durationMs);

        // By service
        const svc = span.serviceName || span.process?.serviceName || "unknown";
        stats.byService[svc] = (stats.byService[svc] || 0) + 1;

        // By operation
        const op = span.operationName || span.name || "unknown";
        stats.byOperation[op] = (stats.byOperation[op] || 0) + 1;

        // By status
        const status = span.tags?.find(t => t.key === "error" && t.value === true) ? "error" : "ok";
        stats.byStatus[status]++;
      }
    }

    if (durations.length > 0) {
      durations.sort((a, b) => a - b);
      stats.avgDurationMs = durations.reduce((a, b) => a + b, 0) / durations.length;
      stats.p50DurationMs = durations[Math.floor(durations.length * 0.5)];
      stats.p95DurationMs = durations[Math.floor(durations.length * 0.95)];
      stats.p99DurationMs = durations[Math.floor(durations.length * 0.99)];
      stats.errorRate = stats.byStatus.error / (stats.byStatus.ok + stats.byStatus.error) || 0;
    }

    return stats;
  }
}

/**
 * Get or create the trace query client singleton
 */
function getTraceQueryClient(options) {
  if (!_queryClient) {
    _queryClient = new TraceQueryClient(options);
  }
  return _queryClient;
}

/**
 * ============================== TRACE ANALYSIS HELPERS ==============================
 * High-level functions for common trace analysis tasks
 */

async function findSlowTraces(thresholdMs = 500, timeRangeMs = 3600000) {
  const client = getTraceQueryClient();
  const durationUs = thresholdMs * 1000;
  return client.searchTraces({ duration: durationUs, start: Date.now() - timeRangeMs, limit: 100 });
}

async function findErrorTraces(timeRangeMs = 3600000) {
  const client = getTraceQueryClient();
  return client.searchTraces({ tag: "error:true", start: Date.now() - timeRangeMs, limit: 100 });
}

async function findTenantTraces(tenantId, timeRangeMs = 3600000) {
  const client = getTraceQueryClient();
  return client.searchTraces({
    tag: `luxora.tenant:${tenantId}`,
    start: Date.now() - timeRangeMs,
    limit: 100,
    tenant: tenantId
  });
}

async function findWalletOperationTraces(operation, timeRangeMs = 3600000) {
  const client = getTraceQueryClient();
  return client.searchTraces({
    operation: `wallet.${operation}`,
    start: Date.now() - timeRangeMs,
    limit: 100
  });
}

async function findGOIPChainTraces(stage, timeRangeMs = 3600000) {
  const client = getTraceQueryClient();
  return client.searchTraces({
    tag: `goip.stage:${stage}`,
    start: Date.now() - timeRangeMs,
    limit: 100
  });
}

async function findCapabilityResolutionTraces(capability, timeRangeMs = 3600000) {
  const client = getTraceQueryClient();
  return client.searchTraces({
    tag: `capability:${capability}`,
    start: Date.now() - timeRangeMs,
    limit: 100
  });
}

async function findAuthzCheckTraces(action, resource, timeRangeMs = 3600000) {
  const client = getTraceQueryClient();
  return client.searchTraces({
    tag: `authz.action:${action},authz.resource:${resource}`,
    start: Date.now() - timeRangeMs,
    limit: 100
  });
}

/**
 * ============================== TRACE EXPORT FOR EXTERNAL TOOLS ==============================
 * Export traces in formats compatible with external analysis tools
 */

async function exportTracesToJson(traceIds, outputPath) {
  const client = getTraceQueryClient();
  const fs = require("fs");
  const traces = [];

  for (const traceId of traceIds) {
    try {
      const trace = await client.getTrace(traceId);
      traces.push(trace);
    } catch (e) {
      logger.warn("Failed to export trace", { traceId, error: e.message });
    }
  }

  fs.writeFileSync(outputPath, JSON.stringify(traces, null, 2));
  logger.info("Traces exported", { count: traces.length, outputPath });
  return traces;
}

async function exportTracesToCsv(traceIds, outputPath) {
  const traces = await exportTracesToJson(traceIds, "/tmp/traces.json");
  const fs = require("fs");

  const rows = ["traceId,spanId,serviceName,operationName,startTime,durationMs,status,tags"];

  for (const trace of traces) {
    const spans = trace.spans || trace.data?.[0]?.spans || [];
    for (const span of spans) {
      const tags = (span.tags || []).map(t => `${t.key}=${t.value}`).join(";");
      rows.push([
        trace.traceId || span.traceId,
        span.spanId,
        span.serviceName || span.process?.serviceName,
        span.operationName || span.name,
        new Date(span.startTime / 1000).toISOString(),
        (span.duration || 0) / 1000,
        span.tags?.find(t => t.key === "error" && t.value === true) ? "error" : "ok",
        tags,
      ].join(","));
    }
  }

  fs.writeFileSync(outputPath, rows.join("\n"));
  logger.info("Traces exported to CSV", { count: traces.length, outputPath });
}

/**
 * Shutdown tracing exporters
 */
async function shutdownTracing() {
  if (_tracerProvider) {
    await _tracerProvider.forceFlush();
    if (_jaegerExporter) await _jaegerExporter.shutdown();
    if (_tempoExporter) await _tempoExporter.shutdown();
    await _tracerProvider.shutdown();
    _tracerProvider = null;
    _jaegerExporter = null;
    _tempoExporter = null;
    logger.info("Tracing shutdown complete");
  }
}

module.exports = {
  initTracingExporters,
  getTracerProvider,
  getTracer,
  TraceQueryClient,
  getTraceQueryClient,
  findSlowTraces,
  findErrorTraces,
  findTenantTraces,
  findWalletOperationTraces,
  findGOIPChainTraces,
  findCapabilityResolutionTraces,
  findAuthzCheckTraces,
  exportTracesToJson,
  exportTracesToCsv,
  shutdownTracing,
};