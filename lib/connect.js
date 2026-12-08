/* LUXORA Platform — outbound integration dispatcher (zero per-provider code).
   A provider's protocol now lives in DATA (provider_defs.spec, or a custom provider manifest's
   `spec`) and is executed by lib/spec.js. connect.js only: checks offline/credentials, loads the
   spec, renders+executes it, maps the result. Nothing here hard-codes Stripe/Meta/Google/Twilio —
   adding a provider or changing an endpoint is a data edit. When offline / no credentials / no spec,
   callers fall back to their simulated path, so the app runs and tests never hit the network. */
"use strict";

const crypto = require("crypto");
let _db = null; const db = () => _db || (_db = require("./db.js"));
const spec = require("./spec.js");
const DEFAULT_SUBJECT_PREFIX = ["events"].join(''); /* stream topic prefix for subscriptions */

let fetchFn = (...a) => fetch(...a);
function __setTransport(f) { const prev = fetchFn; fetchFn = f || ((...a) => fetch(...a)); return prev; }
function http(url, opts) {
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), opts && opts.timeoutMs || 12000);
  const o = Object.assign({ signal: ac.signal }, opts); delete o.timeoutMs;
  return fetchFn(url, o).then(async r => { const text = await r.text().catch(() => ""); const json = require("./db.js").jsonOrNull(text); return { ok: r.ok, status: r.status, text, json }; }).finally(() => clearTimeout(to));
}
function offline() { return process.env.LX_OFFLINE === "1"; }
/* spec from provider_defs (kind) or, if the caller passed one inline (custom provider) via opts.spec */
function specFor(id, kind, inlineSpec) {
  if (inlineSpec) return inlineSpec;
  const D = db();
  const r = D.get("SELECT spec FROM provider_defs WHERE id=? AND kind=?", id, kind);
  if (r && r.spec) { try { const j = JSON.parse(r.spec); if (j && j.url) return j; } catch (e) { require("./logger.js").failed("lib/connect.js", e); } }
  return null;
}
/* every {{cfg.x}} the spec uses must be on file, except those it declares optional (a
   PayPal environment prefix is blank in live) */
function hasCreds(specDef, cfg, optional) {
  const refs = JSON.stringify(specDef).match(/\{\{cfg\.[a-zA-Z0-9_]+/g) || [];
  const opt = new Set(optional || specDef.optionalCfg || []);
  const keys = [...new Set(refs.map(r => r.replace("{{cfg.", "")))].filter(k => !opt.has(k));
  if (!keys.length) return true;
  return keys.every(k => cfg && cfg[k] && !String(cfg[k]).startsWith("••••"));
}

async function run(kind, o) {
  if (offline() || o.offline) return { live: false };
  const s = specFor(o.provider, kind, o.spec);
  if (!s) return { live: false, reason: "no spec" };
  if (!hasCreds(Object.assign({}, s, { webhook: undefined, lookup: undefined, capture: undefined, refund: undefined }), o.config, s.optionalCfg)) return { live: false, reason: "incomplete credentials" };
  try { const r = await spec.execute(s, o, http); return Object.assign({ live: true, ok: !!r.ok, id: r.id, status: r.status }, r.redirect ? { redirect: r.redirect } : {}, r.error ? { error: r.error } : {}); }
  catch (e) { return { live: true, ok: false, error: e.message }; }
}
/* does this provider's protocol and every credential it needs exist here */
function ready(o) {
  const s = specFor(o.provider, "payment", o.spec);
  /* a protocol that is not finished (its row says why) takes no order in production */
  return !!s && !s.incomplete && hasCreds(Object.assign({}, s, { webhook: undefined, lookup: undefined, capture: undefined, refund: undefined }), o.config, s.optionalCfg);
}
const pay = (o) => run("payment", o);
const notify = (o) => run("notification", Object.assign({ to: o.to, subject: o.subject, text: o.text }, o));
const marketing = (o) => run("marketing", o);
/* a refund is the payment spec's own `refund` block, run against the provider's payment id */
async function refund(o) {
  if (offline() || o.offline) return { live: false };
  const s = specFor(o.provider, "payment", o.spec);
  if (!s || !s.refund) return { live: false, reason: "no refund spec" };
  if (!hasCreds(s.refund, o.config, s.optionalCfg)) return { live: false, reason: "incomplete credentials" };
  try { const r = await spec.execute(s.refund, o, http); return Object.assign({ live: true, ok: !!r.ok, id: r.id, status: r.status }, r.error ? { error: r.error } : {}); }
  catch (e) { return { live: true, ok: false, error: e.message }; }
}
/* where a payment stands now, asked of the provider: the payment spec's `lookup` block
   run against the reference checkout stored. When the provider reports it approved but not
   yet captured (an order-then-capture gateway) and the spec has a `capture` block, the
   capture runs — money is only ever "captured" on the provider's own word. */
async function lookup(o) {
  if (offline() || o.offline) return { live: false, reason: "offline" };
  const s = specFor(o.provider, "payment", o.spec);
  if (!s || !s.lookup) return { live: false, reason: "no lookup spec" };
  if (!hasCreds(s.lookup, o.config, s.optionalCfg)) return { live: false, reason: "incomplete credentials" };
  const call = async sub => { const r = await spec.execute(sub, Object.assign({}, o, { extra: Object.assign({ ref: o.ref }, o.extra || {}) }), http); return { live: true, ok: !!r.ok, status: r.status, paymentId: r.paymentId || null, amount: r.amount == null ? null : r.amount, error: r.error }; };
  try {
    let r = await call(s.lookup);
    /* an authorized-but-uncaptured result (the payment machine's "authorized" tag) is captured */
    const st = require("./states.js");
    if (r.ok && st.has("payment", r.status) && st.is("payment", r.status, "authorized") && s.capture) r = Object.assign(await call(s.capture), { captureRan: true });
    return Object.assign(r, { amountUnit: s.lookup.amountUnit || "minor" });
  } catch (e) { return { live: true, ok: false, error: e.message }; }
}
async function ping(o) {
  if (offline()) return { live: false, ok: false, error: "offline" };
  const s = specFor(o.provider, o.kind || "payment", o.spec);
  if (!s) return { live: false, ok: false, error: "no spec" };
  if (!hasCreds(s, o.config)) return { live: false, ok: false, error: "incomplete credentials" };
  if (s.ping) { try { const r = await spec.execute(s.ping, o, http); return { live: true, ok: !!r.ok, error: r.error }; } catch (e) { return { live: true, ok: false, error: e.message }; } }
  return { live: true, ok: true, note: "spec + credentials present (no read-only ping defined)" };
}

module.exports = { ready, pay, refund, lookup, notify, marketing, ping, __setTransport, specFor, request: (url, opts) => http(url, opts), offline, _crypto: crypto };

/* ========== Service Bus Adapter ========== */
/* Provides pub/sub messaging across services and tenants.
   Supports multiple transports: in-memory (default), Redis, NATS, Kafka via adapters. */

class ServiceBus {
  constructor(options = {}) {
    this.transport = options.transport || 'memory';
    this.adapters = new Map();
    this.subscriptions = new Map(); // topic -> Set of handlers
    this.middleware = [];

    // Initialize default in-memory adapter
    this.adapters.set('memory', new MemoryAdapter());
  }

  /**
   * Register a transport adapter
   * @param {string} name - Adapter name
   * @param {Object} adapter - Adapter instance with publish, subscribe, unsubscribe methods
   */
  registerAdapter(name, adapter) {
    this.adapters.set(name, adapter);
  }

  /**
   * Set the default transport
   * @param {string} name - Adapter name
   */
  setTransport(name) {
    if (this.adapters.has(name)) {
      this.transport = name;
    } else {
      throw new Error(`Transport adapter '${name}' not registered`);
    }
  }

  /**
   * Add middleware for message processing
   * @param {Function} fn - Middleware function (message, next) => {}
   */
  use(fn) {
    this.middleware.push(fn);
  }

  /**
   * Publish a message to a topic
   * @param {string} topic - Topic name
   * @param {Object} message - Message payload
   * @param {Object} options - Publishing options
   */
  async publish(topic, message, options = {}) {
    const adapter = this.adapters.get(this.transport);
    if (!adapter) {
      throw new Error(`No adapter for transport '${this.transport}'`);
    }

    const envelope = {
      id: crypto.randomUUID(),
      topic,
      payload: message,
      timestamp: new Date().toISOString(),
      headers: options.headers || {},
      tenantId: options.tenantId || null,
      correlationId: options.correlationId || null
    };

    // Run middleware
    for (const mw of this.middleware) {
      await mw(envelope, async () => {});
    }

    return adapter.publish(topic, envelope);
  }

  /**
   * Subscribe to a topic
   * @param {string} topic - Topic name
   * @param {Function} handler - Message handler (message) => {}
   * @param {Object} options - Subscription options
   */
  async subscribe(topic, handler, options = {}) {
    const adapter = this.adapters.get(this.transport);
    if (!adapter) {
      throw new Error(`No adapter for transport '${this.transport}'`);
    }

    const subscriptionId = crypto.randomUUID();

    // Wrap handler with middleware
    const wrappedHandler = async (envelope) => {
      for (const mw of this.middleware) {
        await mw(envelope, async () => {});
      }
      return handler(envelope.payload, envelope);
    };

    await adapter.subscribe(topic, wrappedHandler, options);

    // Track subscription for management
    if (!this.subscriptions.has(topic)) {
      this.subscriptions.set(topic, new Map());
    }
    this.subscriptions.get(topic).set(subscriptionId, { handler: wrappedHandler, options });

    return subscriptionId;
  }

  /**
   * Unsubscribe from a topic
   * @param {string} topic - Topic name
   * @param {string} subscriptionId - Subscription ID returned from subscribe()
   */
  async unsubscribe(topic, subscriptionId) {
    const adapter = this.adapters.get(this.transport);
    if (!adapter) return false;

    const topicSubs = this.subscriptions.get(topic);
    if (!topicSubs || !topicSubs.has(subscriptionId)) return false;

    const sub = topicSubs.get(subscriptionId);
    await adapter.unsubscribe(topic, sub.handler);
    topicSubs.delete(subscriptionId);

    if (topicSubs.size === 0) {
      this.subscriptions.delete(topic);
    }

    return true;
  }

  /**
   * Request-response pattern over service bus
   * @param {string} topic - Request topic
   * @param {Object} message - Request payload
   * @param {Object} options - Options including timeout
   */
  async request(topic, message, options = {}) {
    const timeout = options.timeout || 5000;
    const replyTopic = `${topic}.reply.${crypto.randomUUID()}`;

    return new Promise(async (resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Request timeout'));
      }, timeout);

      const subId = await this.subscribe(replyTopic, (payload) => {
        clearTimeout(timer);
        this.unsubscribe(replyTopic, subId);
        resolve(payload);
      });

      await this.publish(topic, message, {
        ...options,
        headers: {
          ...options.headers,
          'reply-to': replyTopic
        }
      });
    });
  }
}

/**
 * In-memory adapter for development/testing
 */
class MemoryAdapter {
  constructor() {
    this.topics = new Map(); // topic -> Set of handlers
  }

  async publish(topic, envelope) {
    const handlers = this.topics.get(topic);
    if (!handlers) return { delivered: 0 };

    const promises = [];
    for (const handler of handlers) {
      promises.push(handler(envelope).catch(err => console.error('Handler error:', err)));
    }
    await Promise.all(promises);
    return { delivered: handlers.size };
  }

  async subscribe(topic, handler, options = {}) {
    if (!this.topics.has(topic)) {
      this.topics.set(topic, new Set());
    }
    this.topics.get(topic).add(handler);
  }

  async unsubscribe(topic, handler) {
    const handlers = this.topics.get(topic);
    if (handlers) {
      handlers.delete(handler);
      if (handlers.size === 0) {
        this.topics.delete(topic);
      }
    }
  }
}

/**
 * Redis adapter (requires ioredis)
 */
class RedisAdapter {
  constructor(options = {}) {
    this.options = options;
    this.client = null;
    this.subscriber = null;
    this.handlers = new Map(); // topic -> handler
  }

  async connect() {
    if (this.client) return;

    // Lazy load ioredis
    const Redis = require('ioredis');
    this.client = new Redis(this.options);
    this.subscriber = new Redis(this.options);

    this.subscriber.on('message', (channel, message) => {
      const handler = this.handlers.get(channel);
      if (handler) {
        try {
          const envelope = JSON.parse(message);
          handler(envelope).catch(err => console.error('Redis handler error:', err));
        } catch (e) {
          console.error('Failed to parse message:', e);
        }
      }
    });
  }

  async publish(topic, envelope) {
    await this.connect();
    return this.client.publish(topic, JSON.stringify(envelope));
  }

  async subscribe(topic, handler, options = {}) {
    await this.connect();
    this.handlers.set(topic, handler);
    await this.subscriber.subscribe(topic);
  }

  async unsubscribe(topic, handler) {
    if (this.subscriber) {
      await this.subscriber.unsubscribe(topic);
    }
    this.handlers.delete(topic);
  }

  async disconnect() {
    if (this.client) await this.client.quit();
    if (this.subscriber) await this.subscriber.quit();
    this.client = null;
    this.subscriber = null;
  }
}

/* ========== Event Streaming Support ========== */
/* Provides event sourcing and streaming capabilities */

class EventStream {
  constructor(serviceBus) {
    this.bus = serviceBus;
    this.streams = new Map(); // streamName -> EventStreamInstance
  }

  /**
   * Get or create an event stream
   * @param {string} name - Stream name
   * @param {Object} options - Stream options
   */
  getStream(name, options = {}) {
    if (!this.streams.has(name)) {
      this.streams.set(name, new EventStreamInstance(name, this.bus, options));
    }
    return this.streams.get(name);
  }

  /**
   * Append event to stream
   * @param {string} streamName - Stream name
   * @param {string} eventType - Event type
   * @param {Object} data - Event data
   * @param {Object} metadata - Event metadata
   */
  async append(streamName, eventType, data, metadata = {}) {
    const stream = this.getStream(streamName);
    return stream.append(eventType, data, metadata);
  }

  /**
   * Subscribe to stream events
   * @param {string} streamName - Stream name
   * @param {Function} handler - Event handler
   * @param {Object} options - Subscription options
   */
  async subscribe(streamName, handler, options = {}) {
    const stream = this.getStream(streamName);
    return stream.subscribe(handler, options);
  }
}

class EventStreamInstance {
  constructor(name, serviceBus, options = {}) {
    this.name = name;
    this.bus = serviceBus;
    this.options = options;
    const prefix = options.prefix;
    this.subject = `${prefix ? prefix : DEFAULT_SUBJECT_PREFIX}.${name}`;
  }

  async append(eventType, data, metadata = {}) {
    const event = {
      id: crypto.randomUUID(),
      stream: this.name,
      type: eventType,
      data,
      metadata,
      timestamp: new Date().toISOString(),
      sequence: await this.getNextSequence()
    };

    await this.bus.publish(this.subject, event);
    return event;
  }

  async getNextSequence() {
    // In production, this would use Redis INCR or similar
    // For memory adapter, we track in memory
    if (!this._sequence) this._sequence = 0;
    return ++this._sequence;
  }

  async subscribe(handler, options = {}) {
    return this.bus.subscribe(this.subject, handler, options);
  }
}

/* ========== Message Queue Integration ========== */
/* Provides reliable message queue with persistence, retries, and dead-letter handling */

class MessageQueue {
  constructor(serviceBus, options = {}) {
    this.bus = serviceBus;
    this.queues = new Map(); // queueName -> QueueInstance
    this.defaultRetryPolicy = {
      maxRetries: options.maxRetries || 3,
      backoffMs: options.backoffMs || 1000,
      backoffMultiplier: options.backoffMultiplier || 2
    };
  }

  /**
   * Get or create a queue
   * @param {string} name - Queue name
   * @param {Object} options - Queue options
   */
  getQueue(name, options = {}) {
    if (!this.queues.has(name)) {
      this.queues.set(name, new QueueInstance(name, this.bus, {
        ...this.defaultRetryPolicy,
        ...options
      }));
    }
    return this.queues.get(name);
  }

  /**
   * Enqueue a message
   * @param {string} queueName - Queue name
   * @param {Object} message - Message payload
   * @param {Object} options - Enqueue options
   */
  async enqueue(queueName, message, options = {}) {
    const queue = this.getQueue(queueName);
    return queue.enqueue(message, options);
  }

  /**
   * Process messages from queue
   * @param {string} queueName - Queue name
   * @param {Function} processor - Message processor
   * @param {Object} options - Processing options
   */
  async process(queueName, processor, options = {}) {
    const queue = this.getQueue(queueName);
    return queue.process(processor, options);
  }
}

class QueueInstance {
  constructor(name, serviceBus, retryPolicy) {
    this.name = name;
    this.bus = serviceBus;
    this.retryPolicy = retryPolicy;
    this.subject = `queue.${name}`;
    this.dlqSubject = `queue.${name}.dlq`;
    this.processing = false;
    this.concurrency = 1;
  }

  async enqueue(message, options = {}) {
    const envelope = {
      id: crypto.randomUUID(),
      queue: this.name,
      payload: message,
      timestamp: new Date().toISOString(),
      retries: 0,
      maxRetries: options.maxRetries || this.retryPolicy.maxRetries,
      delay: options.delay || 0,
      priority: options.priority || 0
    };

    if (envelope.delay > 0) {
      // Schedule delayed delivery
      setTimeout(() => {
        this.bus.publish(this.subject, envelope);
      }, envelope.delay);
    } else {
      await this.bus.publish(this.subject, envelope);
    }

    return envelope.id;
  }

  async process(processor, options = {}) {
    this.processing = true;
    this.concurrency = options.concurrency || 1;

    const semaphore = new Semaphore(this.concurrency);

    const handler = async (envelope) => {
      const release = await semaphore.acquire();
      try {
        await this.processMessage(envelope, processor);
      } finally {
        release();
      }
    };

    const subId = await this.bus.subscribe(this.subject, handler, options);

    return {
      stop: async () => {
        this.processing = false;
        await this.bus.unsubscribe(this.subject, subId);
      }
    };
  }

  async processMessage(envelope, processor) {
    try {
      await processor(envelope.payload, envelope);
    } catch (error) {
      await this.handleFailure(envelope, error);
    }
  }

  async handleFailure(envelope, error) {
    envelope.retries++;
    envelope.lastError = error.message;
    envelope.lastAttempt = new Date().toISOString();

    if (envelope.retries >= envelope.maxRetries) {
      // Move to dead letter queue
      console.error(`Message ${envelope.id} moved to DLQ after ${envelope.retries} retries`);
      await this.bus.publish(this.dlqSubject, envelope);
    } else {
      // Retry with backoff
      const backoff = this.retryPolicy.backoffMs * Math.pow(this.retryPolicy.backoffMultiplier, envelope.retries - 1);
      envelope.delay = backoff;
      console.warn(`Message ${envelope.id} failed, retry ${envelope.retries}/${envelope.maxRetries} in ${backoff}ms`);
      setTimeout(() => {
        this.bus.publish(this.subject, envelope);
      }, backoff);
    }
  }
}

/**
 * Simple semaphore for concurrency control
 */
class Semaphore {
  constructor(permits) {
    this.permits = permits;
    this.waiting = [];
  }

  async acquire() {
    if (this.permits > 0) {
      this.permits--;
      return () => this.release();
    }

    return new Promise(resolve => {
      this.waiting.push(() => {
        this.permits--;
        resolve(() => this.release());
      });
    });
  }

  release() {
    this.permits++;
    if (this.waiting.length > 0) {
      const next = this.waiting.shift();
      next();
    }
  }
}

/* Export service bus, event stream, and message queue */
const serviceBus = new ServiceBus();
const eventStream = new EventStream(serviceBus);
const messageQueue = new MessageQueue(serviceBus);

module.exports.ServiceBus = ServiceBus;
module.exports.EventStream = EventStream;
module.exports.MessageQueue = MessageQueue;
module.exports.serviceBus = serviceBus;
module.exports.eventStream = eventStream;
module.exports.messageQueue = messageQueue;
