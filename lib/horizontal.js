/* LUXORA Platform — Horizontal Scaling Foundation
   Redis-backed session store, distributed cache invalidation, queue partitioning, wallet sharding */
"use strict";

const crypto = require("crypto");
const { createClient, Cluster } = require("ioredis");
const logger = require("./logger.js");
const config = require("./config.js");

let _redisClient = null;
let _redisCluster = null;
let _initialized = false;
let _sessionStore = null;
let _cacheInvalidator = null;
let _queueManager = null;
let _walletSharder = null;

/**
 * Initialize Redis connection (standalone or cluster)
 * @param {Object} options
 * @returns {Promise<Object>} Redis clients
 */
async function initRedis(options = {}) {
  if (_initialized) return getClients();

  const {
    mode = process.env.REDIS_MODE || "standalone", // "standalone" | "cluster" | "sentinel"
    url = process.env.REDIS_URL || "redis://localhost:6379",
    clusterNodes = process.env.REDIS_CLUSTER_NODES?.split(",").map(s => s.trim()) || [],
    sentinelName = process.env.REDIS_SENTINEL_NAME || "mymaster",
    sentinelNodes = process.env.REDIS_SENTINEL_NODES?.split(",").map(s => s.trim()) || [],
    maxRetriesPerRequest = 3,
    retryStrategy = (times) => Math.min(times * 100, 3000),
    enableReadyCheck = true,
    lazyConnect = false,
    ...redisOptions
  } = options;

  try {
    if (mode === "cluster" && clusterNodes.length > 0) {
      // Redis Cluster mode
      const nodes = clusterNodes.map(node => {
        const [host, port] = node.split(":");
        return { host, port: parseInt(port, 10) };
      });
      _redisCluster = new Cluster(nodes, {
        maxRedirections: 16,
        retryStrategy,
        enableReadyCheck,
        lazyConnect,
        ...redisOptions
      });
      await _redisCluster.connect();
      _redisClient = _redisCluster;
      logger.info("Redis Cluster connected", { nodes: clusterNodes.length });
    } else if (mode === "sentinel" && sentinelNodes.length > 0) {
      // Redis Sentinel mode
      _redisClient = createClient({
        sentinels: sentinelNodes.map(node => {
          const [host, port] = node.split(":");
          return { host, port: parseInt(port, 10) };
        }),
        name: sentinelName,
        role: "master",
        retryStrategy,
        enableReadyCheck,
        lazyConnect,
        ...redisOptions
      });
      await _redisClient.connect();
      logger.info("Redis Sentinel connected", { master: sentinelName });
    } else {
      // Standalone mode
      _redisClient = createClient({
        url,
        maxRetriesPerRequest,
        retryStrategy,
        enableReadyCheck,
        lazyConnect,
        ...redisOptions
      });
      await _redisClient.connect();
      logger.info("Redis Standalone connected", { url: url.replace(/\/\/.*@/, "//***@") });
    }

    // Set up event handlers
    _redisClient.on("error", (e) => logger.error("Redis error", { error: e.message }));
    _redisClient.on("connect", () => logger.info("Redis connected"));
    _redisClient.on("ready", () => logger.info("Redis ready"));
    _redisClient.on("close", () => logger.warn("Redis connection closed"));

    _initialized = true;
    return getClients();
  } catch (e) {
    logger.error("Redis initialization failed", { error: e.message, mode });
    throw e;
  }
}

function getClients() {
  return { client: _redisClient, cluster: _redisCluster };
}

function getClient() {
  if (!_redisClient) throw new Error("Redis not initialized - call initRedis() first");
  return _redisClient;
}

function getCluster() {
  if (!_redisCluster) throw new Error("Redis Cluster not initialized");
  return _redisCluster;
}

/**
 * Close Redis connections gracefully
 */
async function closeRedis() {
  if (_redisClient) {
    await _redisClient.quit();
    _redisClient = null;
  }
  if (_redisCluster) {
    await _redisCluster.quit();
    _redisCluster = null;
  }
  _initialized = false;
  _sessionStore = null;
  _cacheInvalidator = null;
  _queueManager = null;
  _walletSharder = null;
}

/**
 * ============================== SESSION STORE ==============================
 * Redis-backed session store with ioredis cluster mode support
 */

class SessionStore {
  constructor(client, options = {}) {
    this.client = client;
    this.prefix = options.prefix || "luxora:session:";
    this.ttl = options.ttl || 30 * 24 * 60 * 60; // 30 days
    this.csrfTtl = options.csrfTtl || 30 * 24 * 60 * 60;
  }

  /**
   * Get session by SID
   */
  async get(sid) {
    const key = this.prefix + sid;
    const data = await this.client.get(key);
    if (!data) return null;
    try {
      return JSON.parse(data);
    } catch (e) {
      logger.error("Session parse error", { sid, error: e.message });
      return null;
    }
  }

  /**
   * Create new session
   */
  async create(sessionData) {
    const sid = sessionData.sid || this._generateSid();
    const key = this.prefix + sid;
    const data = JSON.stringify(sessionData);
    await this.client.setex(key, this.ttl, data);
    return sid;
  }

  /**
   * Update session (extends TTL)
   */
  async update(sid, sessionData) {
    const key = this.prefix + sid;
    const data = JSON.stringify(sessionData);
    await this.client.setex(key, this.ttl, data);
    return true;
  }

  /**
   * Delete session
   */
  async delete(sid) {
    const key = this.prefix + sid;
    await this.client.del(key);
    return true;
  }

  /**
   * Touch session (extend TTL without changing data)
   */
  async touch(sid) {
    const key = this.prefix + sid;
    await this.client.expire(key, this.ttl);
    return true;
  }

  /**
   * Get CSRF token for session
   */
  async getCsrf(sid) {
    const key = this.prefix + "csrf:" + sid;
    return await this.client.get(key);
  }

  /**
   * Set CSRF token for session
   */
  async setCsrf(sid, token) {
    const key = this.prefix + "csrf:" + sid;
    await this.client.setex(key, this.csrfTtl, token);
    return true;
  }

  /**
   * Delete CSRF token
   */
  async deleteCsrf(sid) {
    const key = this.prefix + "csrf:" + sid;
    await this.client.del(key);
    return true;
  }

  /**
   * Find sessions by user ID (for revocation)
   */
  async findByUserId(userId) {
    const pattern = this.prefix + "*";
    const sids = [];
    for await (const key of this.client.scanStream({ match: pattern, count: 100 })) {
      const data = await this.client.get(key);
      if (data) {
        try {
          const session = JSON.parse(data);
          if (session.user_id === userId) {
            sids.push(key.replace(this.prefix, ""));
          }
        } catch (e) {}
      }
    }
    return sids;
  }

  /**
   * Revoke all sessions for a user
   */
  async revokeUserSessions(userId) {
    const sids = await this.findByUserId(userId);
    if (sids.length > 0) {
      const keys = sids.map(sid => this.prefix + sid);
      await this.client.del(...keys);
    }
    return sids.length;
  }

  _generateSid() {
    const r = crypto.randomBytes(24).toString("hex");
    const sig = crypto.createHash("md5").update(r + "session.sid").digest("hex").slice(0, 24);
    return r + "." + sig;
  }
}

/**
 * Get or create session store instance
 */
function getSessionStore(options = {}) {
  if (!_sessionStore) {
    _sessionStore = new SessionStore(getClient(), options);
  }
  return _sessionStore;
}

/**
 * ============================== CACHE INVALIDATION ==============================
 * Redis pub/sub for distributed cache invalidation: cache:invalidate:{pattern}
 */

class CacheInvalidator {
  constructor(client, options = {}) {
    this.client = client;
    this.channelPrefix = options.channelPrefix || "luxora:cache:invalidate:";
    this.subscriber = null;
    this.handlers = new Map(); // pattern -> handler function
  }

  /**
   * Subscribe to invalidation channels
   */
  async subscribe() {
    if (this.subscriber) return;
    this.subscriber = this.client.duplicate();
    await this.subscriber.connect();

    // Subscribe to all invalidation channels using pattern
    await this.subscriber.psubscribe(`${this.channelPrefix}*`);

    this.subscriber.on("pmessage", (pattern, channel, message) => {
      const cachePattern = channel.replace(this.channelPrefix, "");
      const handler = this.handlers.get(cachePattern);
      if (handler) {
        try {
          handler(message ? JSON.parse(message) : null);
        } catch (e) {
          logger.error("Cache invalidation handler error", { pattern: cachePattern, error: e.message });
        }
      }
    });

    logger.info("Cache invalidator subscribed", { channelPrefix: this.channelPrefix });
  }

  /**
   * Register a handler for a cache pattern
   * @param {string} pattern - Cache pattern (e.g., "settings", "search:123")
   * @param {Function} handler - Function to call when pattern is invalidated
   */
  on(pattern, handler) {
    this.handlers.set(pattern, handler);
    // Also subscribe to the specific channel
    if (this.subscriber) {
      this.subscriber.psubscribe(`${this.channelPrefix}${pattern}`).catch(e => logger.error("psubscribe error", { error: e.message }));
    }
  }

  /**
   * Invalidate a cache pattern across all nodes
   * @param {string} pattern - Cache pattern to invalidate
   * @param {Object} payload - Optional payload to send with invalidation
   */
  async invalidate(pattern, payload = {}) {
    const channel = this.channelPrefix + pattern;
    await this.client.publish(channel, JSON.stringify(payload));
    logger.debug("Cache invalidated", { pattern, payload });
  }

  /**
   * Invalidate multiple patterns at once
   */
  async invalidateMulti(patterns, payload = {}) {
    await Promise.all(patterns.map(p => this.invalidate(p, payload)));
  }
}

function getCacheInvalidator(options = {}) {
  if (!_cacheInvalidator) {
    _cacheInvalidator = new CacheInvalidator(getClient(), options);
  }
  return _cacheInvalidator;
}

/**
 * ============================== QUEUE PARTITIONING ==============================
 * BullMQ with Redis Cluster; separate queues per tenant/domain
 */

const { Queue, Worker, QueueScheduler } = require("bullmq");

class QueueManager {
  constructor(client, options = {}) {
    this.client = client;
    this.prefix = options.prefix || "luxora:queue:";
    this.queues = new Map(); // queueName -> Queue
    this.workers = new Map(); // queueName -> Worker
    this.schedulers = new Map(); // queueName -> QueueScheduler
    this.defaultJobOptions = options.defaultJobOptions || {
      removeOnComplete: 1000,
      removeOnFail: 5000,
      attempts: 3,
      backoff: { type: "exponential", delay: 1000 }
    };
  }

  /**
   * Get or create a queue
   * @param {string} name - Queue name (e.g., "email", "webhooks", "tenant:123:orders")
   */
  getQueue(name) {
    const fullName = this.prefix + name;
    if (!this.queues.has(fullName)) {
      const queue = new Queue(fullName, {
        connection: this.client,
        defaultJobOptions: this.defaultJobOptions
      });
      this.queues.set(fullName, queue);
    }
    return this.queues.get(fullName);
  }

  /**
   * Get or create a tenant-specific queue
   * @param {number} tenantId - Tenant ID
   * @param {string} domain - Domain name (e.g., "orders", "payments", "notifications")
   */
  getTenantQueue(tenantId, domain) {
    return this.getQueue(`tenant:${tenantId}:${domain}`);
  }

  /**
   * Add a job to a queue
   */
  async addJob(queueName, jobName, data, options = {}) {
    const queue = this.getQueue(queueName);
    return await queue.add(jobName, data, options);
  }

  /**
   * Add a job to a tenant queue
   */
  async addTenantJob(tenantId, domain, jobName, data, options = {}) {
    const queue = this.getTenantQueue(tenantId, domain);
    return await queue.add(jobName, data, options);
  }

  /**
   * Create a worker for a queue
   */
  createWorker(queueName, processor, options = {}) {
    const fullName = this.prefix + queueName;
    if (this.workers.has(fullName)) {
      throw new Error(`Worker for ${fullName} already exists`);
    }
    const worker = new Worker(fullName, processor, {
      connection: this.client,
      concurrency: options.concurrency || 10,
      limiter: options.limiter,
      ...options
    });
    this.workers.set(fullName, worker);
    return worker;
  }

  /**
   * Create a worker for a tenant queue
   */
  createTenantWorker(tenantId, domain, processor, options = {}) {
    return this.createWorker(`tenant:${tenantId}:${domain}`, processor, options);
  }

  /**
   * Get queue statistics
   */
  async getStats(queueName) {
    const queue = this.getQueue(queueName);
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
      queue.getCompletedCount(),
      queue.getFailedCount(),
      queue.getDelayedCount()
    ]);
    return { waiting, active, completed, failed, delayed };
  }

  /**
   * Get all queue names
   */
  getQueueNames() {
    return [...this.queues.keys()].map(k => k.replace(this.prefix, ""));
  }

  /**
   * Graceful shutdown
   */
  async shutdown() {
    await Promise.all([
      ...this.workers.values().map(w => w.close()),
      ...this.queues.values().map(q => q.close()),
      ...this.schedulers.values().map(s => s.close())
    ]);
    this.workers.clear();
    this.queues.clear();
    this.schedulers.clear();
  }
}

function getQueueManager(options = {}) {
  if (!_queueManager) {
    _queueManager = new QueueManager(getClient(), options);
  }
  return _queueManager;
}

/**
 * ============================== WALLET SHARDING ==============================
 * Consistent hashing on holderKey → shard ID for horizontal wallet scaling
 */

class WalletSharder {
  constructor(options = {}) {
    this.shards = options.shards || []; // Array of { id, name, connectionString, weight }
    this.virtualNodes = options.virtualNodes || 150;
    this.ring = new Map(); // hash -> shard
    this.sortedKeys = [];
    this._buildRing();
  }

  _buildRing() {
    this.ring.clear();
    this.sortedKeys = [];

    for (const shard of this.shards) {
      const weight = shard.weight || 1;
      const vnodes = this.virtualNodes * weight;
      for (let i = 0; i < vnodes; i++) {
        const hash = this._hash(`${shard.id}:${i}`);
        this.ring.set(hash, shard);
        this.sortedKeys.push(hash);
      }
    }
    this.sortedKeys.sort((a, b) => a - b);
  }

  _hash(key) {
    return parseInt(crypto.createHash("md5").update(key).digest("hex").slice(0, 15), 16);
  }

  /**
   * Get shard for a holder key
   * @param {string} holderKey - Wallet holder key
   * @returns {Object} Shard info { id, name, connectionString }
   */
  getShard(holderKey) {
    if (this.shards.length === 0) throw new Error("No shards configured");
    if (this.shards.length === 1) return this.shards[0];

    const hash = this._hash(holderKey);
    // Find first key >= hash (consistent hashing)
    let idx = this.sortedKeys.findIndex(k => k >= hash);
    if (idx === -1) idx = 0; // Wrap around
    return this.ring.get(this.sortedKeys[idx]);
  }

  /**
   * Get shard ID for a holder key
   */
  getShardId(holderKey) {
    return this.getShard(holderKey).id;
  }

  /**
   * Add a shard (requires rebuilding ring - for runtime scaling)
   */
  addShard(shard) {
    this.shards.push(shard);
    this._buildRing();
  }

  /**
   * Remove a shard (requires rebuilding ring - for runtime scaling)
   */
  removeShard(shardId) {
    this.shards = this.shards.filter(s => s.id !== shardId);
    this._buildRing();
  }

  /**
   * Get all shards
   */
  getAllShards() {
    return this.shards;
  }
}

function getWalletSharder(options = {}) {
  if (!_walletSharder) {
    // Default: parse shards from environment or config
    const shardsConfig = process.env.WALLET_SHARDS;
    let shards = [];
    if (shardsConfig) {
      try {
        shards = JSON.parse(shardsConfig);
      } catch (e) {
        logger.error("Invalid WALLET_SHARDS config", { error: e.message });
      }
    }
    _walletSharder = new WalletSharder({ shards, ...options });
  }
  return _walletSharder;
}

/**
 * ============================== HIGH-LEVEL API ==============================
 */

async function initHorizontalScaling(options = {}) {
  await initRedis(options.redis);

  // Initialize subsystems
  const sessionStore = getSessionStore(options.session);
  const cacheInvalidator = getCacheInvalidator(options.cache);
  const queueManager = getQueueManager(options.queue);
  const walletSharder = getWalletSharder(options.wallet);

  // Subscribe to cache invalidation
  await cacheInvalidator.subscribe();

  // Register default cache invalidation handlers
  cacheInvalidator.on("settings", (payload) => {
    require("./settings.js").dropLocal(payload?.tenantId || 0);
  });
  cacheInvalidator.on("search", (payload) => {
    require("./search.js").invalidateLocal(payload?.tenantId || 0);
  });
  cacheInvalidator.on("keyring", () => {
    require("./security.js").syncKeyring();
  });
  cacheInvalidator.on("runtime", () => {
    require("./api.js").dropRuntimeSvc();
  });

  logger.info("Horizontal scaling initialized", {
    redisMode: options.redis?.mode || "standalone",
    shards: walletSharder.getAllShards().length
  });

  return { sessionStore, cacheInvalidator, queueManager, walletSharder };
}

async function shutdownHorizontalScaling() {
  if (_queueManager) await _queueManager.shutdown();
  await closeRedis();
}

/**
 * ============================== CROSS-SHARD TRANSACTIONS (SAGA) ==============================
 * Saga pattern with compensation for cross-shard wallet operations
 */

class SagaOrchestrator {
  constructor(options = {}) {
    this.client = getClient();
    this.sagaPrefix = options.sagaPrefix || "luxora:saga:";
    this.ttl = options.ttl || 24 * 60 * 60; // 24 hours
    this.maxRetries = options.maxRetries || 3;
  }

  /**
   * Execute a saga across multiple shards
   * @param {Object} sagaDef - Saga definition
   * @param {string} sagaDef.name - Saga name
   * @param {Array} sagaDef.steps - Array of { name, execute, compensate, shard }
   * @param {Object} context - Initial context passed to all steps
   */
  async execute(sagaDef, context = {}) {
    const sagaId = crypto.randomUUID();
    const sagaKey = this.sagaPrefix + sagaId;
    const startTime = Date.now();

    // Store saga state
    const state = {
      id: sagaId,
      name: sagaDef.name,
      status: "running",
      currentStep: 0,
      context,
      completedSteps: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await this.client.setex(sagaKey, this.ttl, JSON.stringify(state));

    try {
      for (let i = 0; i < sagaDef.steps.length; i++) {
        const step = sagaDef.steps[i];
        state.currentStep = i;
        state.updatedAt = new Date().toISOString();
        await this.client.setex(sagaKey, this.ttl, JSON.stringify(state));

        logger.info("Executing saga step", { sagaId, step: step.name, stepIndex: i });

        try {
          const result = await step.execute(context, this.client);
          context[step.name] = result;
          state.completedSteps.push({ name: step.name, result, completedAt: new Date().toISOString() });
        } catch (e) {
          logger.error("Saga step failed, starting compensation", { sagaId, step: step.name, error: e.message });
          state.status = "compensating";
          state.error = e.message;
          state.updatedAt = new Date().toISOString();
          await this.client.setex(sagaKey, this.ttl, JSON.stringify(state));

          // Compensate in reverse order
          await this._compensate(sagaDef.steps.slice(0, i).reverse(), context, state);
          state.status = "compensated";
          state.updatedAt = new Date().toISOString();
          await this.client.setex(sagaKey, this.ttl, JSON.stringify(state));
          throw e;
        }
      }

      state.status = "completed";
      state.completedAt = new Date().toISOString();
      state.durationMs = Date.now() - startTime;
      await this.client.setex(sagaKey, this.ttl, JSON.stringify(state));

      logger.info("Saga completed", { sagaId, durationMs: state.durationMs });
      return { success: true, sagaId, context };
    } catch (e) {
      state.status = "failed";
      state.failedAt = new Date().toISOString();
      state.durationMs = Date.now() - startTime;
      await this.client.setex(sagaKey, this.ttl, JSON.stringify(state));
      throw e;
    }
  }

  async _compensate(completedSteps, context, state) {
    for (const step of completedSteps) {
      if (step.compensate) {
        try {
          logger.info("Compensating step", { sagaId: state.id, step: step.name });
          await step.compensate(context, this.client);
          state.completedSteps.push({ name: step.name + "_compensated", compensatedAt: new Date().toISOString() });
        } catch (e) {
          logger.error("Compensation failed", { sagaId: state.id, step: step.name, error: e.message });
          // Log but continue compensating other steps
          state.compensationErrors = state.compensationErrors || [];
          state.compensationErrors.push({ step: step.name, error: e.message });
        }
      }
    }
  }

  /**
   * Get saga status
   */
  async getStatus(sagaId) {
    const sagaKey = this.sagaPrefix + sagaId;
    const data = await this.client.get(sagaKey);
    return data ? JSON.parse(data) : null;
  }

  /**
   * Retry a failed saga from the failed step
   */
  async retry(sagaId) {
    const state = await this.getStatus(sagaId);
    if (!state || state.status !== "failed") {
      throw new Error("Saga not found or not in failed state");
    }
    // Implementation would resume from failed step
    // This is a placeholder for the retry logic
    throw new Error("Saga retry not yet implemented");
  }
}

/**
 * ============================== ZERO-DOWNTIME DEPLOY ==============================
 * Blue/green deployment helpers with health checks and connection draining
 */

class DeploymentManager {
  constructor(options = {}) {
    this.client = getClient();
    this.deploymentPrefix = options.deploymentPrefix || "luxora:deployment:";
    this.healthCheckPath = options.healthCheckPath || "/readyz";
    this.drainTimeout = options.drainTimeout || 30000; // 30 seconds
  }

  /**
   * Register a new deployment version
   */
  async registerDeployment(version, metadata = {}) {
    const key = this.deploymentPrefix + "versions";
    const deployment = {
      version,
      status: "pending",
      metadata,
      registeredAt: new Date().toISOString(),
      healthChecks: {}
    };
    await this.client.hset(key, version, JSON.stringify(deployment));
    return deployment;
  }

  /**
   * Update deployment status
   */
  async updateDeploymentStatus(version, status, healthCheckResults = {}) {
    const key = this.deploymentPrefix + "versions";
    const data = await this.client.hget(key, version);
    if (!data) throw new Error(`Deployment ${version} not found`);
    const deployment = JSON.parse(data);
    deployment.status = status;
    deployment.healthChecks = healthCheckResults;
    deployment.updatedAt = new Date().toISOString();
    await this.client.hset(key, version, JSON.stringify(deployment));
    return deployment;
  }

  /**
   * Mark deployment as active (blue/green switch)
   */
  async activateDeployment(version) {
    const key = this.deploymentPrefix + "active";
    const previous = await this.client.get(key);
    await this.client.set(key, version);
    await this.updateDeploymentStatus(version, "active");
    if (previous) {
      await this.updateDeploymentStatus(previous, "draining");
    }
    return { previous, current: version };
  }

  /**
   * Get active deployment
   */
  async getActiveDeployment() {
    const key = this.deploymentPrefix + "active";
    return await this.client.get(key);
  }

  /**
   * Wait for deployment to pass health checks
   */
  async waitForHealthy(version, timeoutMs = 300000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const data = await this.client.hget(this.deploymentPrefix + "versions", version);
      if (data) {
        const deployment = JSON.parse(data);
        if (deployment.status === "healthy") return deployment;
        if (deployment.status === "failed") throw new Error(`Deployment ${version} failed health checks`);
      }
      await new Promise(r => setTimeout(r, 5000));
    }
    throw new Error(`Deployment ${version} health check timeout`);
  }

  /**
   * Drain connections from old deployment
   */
  async drainConnections(version, activeConnections) {
    const key = this.deploymentPrefix + "draining:" + version;
    await this.client.setex(key, Math.ceil(this.drainTimeout / 1000), JSON.stringify({
      version,
      activeConnections,
      startedAt: new Date().toISOString()
    }));
    // Wait for connections to drain
    await new Promise(r => setTimeout(r, this.drainTimeout));
    await this.client.del(key);
  }
}

/**
 * ============================== CLUSTER MEMBERSHIP ==============================
 * etcd/Consul integration for service discovery and health endpoints
 */

class ClusterMembership {
  constructor(options = {}) {
    this.client = getClient();
    this.provider = options.provider || "redis"; // "redis" | "etcd" | "consul"
    this.serviceName = options.serviceName || "luxora";
    this.namespace = options.namespace || "default";
    this.ttl = options.ttl || 10; // seconds
    this.etcdClient = null;
    this.consulClient = null;
  }

  async init() {
    if (this.provider === "etcd") {
      const { Client } = require("etcd3");
      this.etcdClient = new Client({
        endpoints: process.env.ETCD_ENDPOINTS?.split(",") || ["localhost:2379"]
      });
    } else if (this.provider === "consul") {
      const Consul = require("consul");
      this.consulClient = Consul({
        host: process.env.CONSUL_HOST || "localhost",
        port: process.env.CONSUL_PORT || 8500
      });
    }
  }

  /**
   * Register this service instance
   */
  async register(instanceId, metadata = {}) {
    const serviceKey = `${this.serviceName}/${instanceId}`;
    const data = {
      id: instanceId,
      name: this.serviceName,
      namespace: this.namespace,
      metadata: {
        version: metadata.version || process.env.npm_package_version,
        startedAt: metadata.startedAt || new Date().toISOString(),
        ...metadata
      },
      healthCheck: {
        http: metadata.healthCheckUrl,
        interval: "10s",
        timeout: "5s"
      },
      registeredAt: new Date().toISOString()
    };

    if (this.provider === "etcd" && this.etcdClient) {
      await this.etcdClient.put(serviceKey).value(JSON.stringify(data));
      // Lease for TTL
      const lease = this.etcdClient.lease(this.ttl);
      await lease.put(serviceKey).value(JSON.stringify(data));
      lease.keepAlive();
    } else if (this.provider === "consul" && this.consulClient) {
      await this.consulClient.agent.service.register({
        id: instanceId,
        name: this.serviceName,
        address: metadata.address,
        port: metadata.port,
        check: {
          http: metadata.healthCheckUrl,
          interval: "10s",
          timeout: "5s"
        },
        tags: [`version:${metadata.version}`, `namespace:${this.namespace}`]
      });
    } else {
      // Redis fallback
      const key = `luxora:cluster:membership:${instanceId}`;
      await this.client.setex(key, this.ttl, JSON.stringify(data));
    }

    logger.info("Service registered", { instanceId, provider: this.provider });
  }

  /**
   * Deregister this service instance
   */
  async deregister(instanceId) {
    const serviceKey = `${this.serviceName}/${instanceId}`;

    if (this.provider === "etcd" && this.etcdClient) {
      await this.etcdClient.delete().key(serviceKey);
    } else if (this.provider === "consul" && this.consulClient) {
      await this.consulClient.agent.service.deregister(instanceId);
    } else {
      const key = `luxora:cluster:membership:${instanceId}`;
      await this.client.del(key);
    }

    logger.info("Service deregistered", { instanceId });
  }

  /**
   * Discover service instances
   */
  async discover(serviceName = this.serviceName) {
    if (this.provider === "etcd" && this.etcdClient) {
      const prefix = `${serviceName}/`;
      const results = await this.etcdClient.getAll().prefix(prefix);
      return results.map(r => JSON.parse(r.value));
    } else if (this.provider === "consul" && this.consulClient) {
      const services = await this.consulClient.catalog.service.nodes(serviceName);
      return services.map(s => ({
        id: s.ServiceID,
        address: s.ServiceAddress,
        port: s.ServicePort,
        metadata: s.ServiceMeta
      }));
    } else {
      // Redis fallback - scan for membership keys
      const pattern = `luxora:cluster:membership:*`;
      const instances = [];
      for await (const key of this.client.scanStream({ match: pattern, count: 100 })) {
        const data = await this.client.get(key);
        if (data) instances.push(JSON.parse(data));
      }
      return instances;
    }
  }

  /**
   * Health check endpoint data
   */
  async getHealthEndpointData() {
    const instances = await this.discover();
    return {
      service: this.serviceName,
      instances: instances.map(i => ({
        id: i.id,
        healthy: true, // Would be determined by actual health checks
        metadata: i.metadata,
        lastSeen: i.registeredAt
      })),
      count: instances.length
    };
  }
}

/**
 * ============================== LEADER ELECTION ==============================
 * Single leader for keyring rotation, migrations, seed reconciliation
 */

class LeaderElection {
  constructor(options = {}) {
    this.client = getClient();
    this.electionPrefix = options.electionPrefix || "luxora:leader:";
    this.ttl = options.ttl || 15; // seconds
    this.renewInterval = options.renewInterval || 5000; // ms
    this.callbacks = new Map(); // electionName -> { onElected, onRevoked }
    this.leases = new Map(); // electionName -> lease timer
    this.isLeader = new Map(); // electionName -> boolean
  }

  /**
   * Run for leader in an election
   * @param {string} electionName - Name of the election (e.g., "keyring-rotation")
   * @param {Object} callbacks - { onElected, onRevoked }
   */
  async campaign(electionName, callbacks = {}) {
    this.callbacks.set(electionName, callbacks);
    const key = this.electionPrefix + electionName;
    const candidateId = require("./cluster.js").NODE;

    // Try to acquire leadership
    const acquired = await this.client.set(key, candidateId, "EX", this.ttl, "NX");
    if (acquired) {
      this.isLeader.set(electionName, true);
      logger.info("Became leader", { electionName, candidateId });
      if (callbacks.onElected) {
        try { await callbacks.onElected(); } catch (e) { logger.error("onElected callback error", { error: e.message }); }
      }
      // Start lease renewal
      this._startRenewal(electionName, candidateId);
      return true;
    }

    this.isLeader.set(electionName, false);
    return false;
  }

  _startRenewal(electionName, candidateId) {
    const key = this.electionPrefix + electionName;
    const interval = setInterval(async () => {
      // Only renew if we're still the leader
      const current = await this.client.get(key);
      if (current === candidateId) {
        await this.client.expire(key, this.ttl);
      } else {
        // We lost leadership
        this._revokeLeadership(electionName);
      }
    }, this.renewInterval);

    if (interval.unref) interval.unref();
    this.leases.set(electionName, interval);
  }

  _revokeLeadership(electionName) {
    const interval = this.leases.get(electionName);
    if (interval) {
      clearInterval(interval);
      this.leases.delete(electionName);
    }
    if (this.isLeader.get(electionName)) {
      this.isLeader.set(electionName, false);
      const callbacks = this.callbacks.get(electionName);
      if (callbacks?.onRevoked) {
        callbacks.onRevoked().catch(e => logger.error("onRevoked callback error", { error: e.message }));
      }
      logger.info("Lost leadership", { electionName });
    }
  }

  /**
   * Resign from leadership
   */
  async resign(electionName) {
    const key = this.electionPrefix + electionName;
    const candidateId = require("./cluster.js").NODE;
    const current = await this.client.get(key);
    if (current === candidateId) {
      await this.client.del(key);
    }
    this._revokeLeadership(electionName);
  }

  /**
   * Check if this node is leader
   */
  isLeaderFor(electionName) {
    return this.isLeader.get(electionName) === true;
  }

  /**
   * Get current leader
   */
  async getLeader(electionName) {
    const key = this.electionPrefix + electionName;
    return await this.client.get(key);
  }
}

/**
 * ============================== CONFIG BROADCAST ==============================
 * Atomic config updates via Redis pub/sub; all nodes reload < 1s
 */

class ConfigBroadcaster {
  constructor(options = {}) {
    this.client = getClient();
    this.channel = options.channel || "luxora:config:broadcast";
    this.configPrefix = options.configPrefix || "luxora:config:";
    this.subscriber = null;
    this.handlers = new Map(); // configKey -> handler
    this.localCache = new Map(); // configKey -> { value, version, updatedAt }
  }

  async subscribe() {
    if (this.subscriber) return;
    this.subscriber = this.client.duplicate();
    await this.subscriber.connect();
    await this.subscriber.subscribe(this.channel);

    this.subscriber.on("message", (channel, message) => {
      if (channel !== this.channel) return;
      try {
        const update = JSON.parse(message);
        this._handleUpdate(update);
      } catch (e) {
        logger.error("Config broadcast parse error", { error: e.message });
      }
    });

    logger.info("Config broadcaster subscribed", { channel: this.channel });
  }

  _handleUpdate(update) {
    const { key, value, version, action } = update;
    if (action === "delete") {
      this.localCache.delete(key);
    } else {
      this.localCache.set(key, { value, version, updatedAt: new Date().toISOString() });
    }

    const handler = this.handlers.get(key);
    if (handler) {
      try {
        handler(value, action);
      } catch (e) {
        logger.error("Config handler error", { key, error: e.message });
      }
    }
  }

  /**
   * Register a handler for a config key
   */
  on(key, handler) {
    this.handlers.set(key, handler);
  }

  /**
   * Broadcast a config update to all nodes
   */
  async broadcast(key, value, version = Date.now()) {
    const update = { key, value, version, action: "update", timestamp: new Date().toISOString() };
    await this.client.publish(this.channel, JSON.stringify(update));
    // Also store in Redis for new nodes
    await this.client.set(this.configPrefix + key, JSON.stringify({ value, version }));
    logger.debug("Config broadcasted", { key, version });
  }

  /**
   * Delete a config key
   */
  async delete(key) {
    const update = { key, action: "delete", timestamp: new Date().toISOString() };
    await this.client.publish(this.channel, JSON.stringify(update));
    await this.client.del(this.configPrefix + key);
  }

  /**
   * Get config value (from local cache or Redis)
   */
  async get(key) {
    if (this.localCache.has(key)) {
      return this.localCache.get(key).value;
    }
    const data = await this.client.get(this.configPrefix + key);
    if (data) {
      const parsed = JSON.parse(data);
      this.localCache.set(key, { value: parsed.value, version: parsed.version, updatedAt: new Date().toISOString() });
      return parsed.value;
    }
    return null;
  }

  /**
   * Get all configs
   */
  async getAll() {
    const configs = {};
    for await (const key of this.client.scanStream({ match: this.configPrefix + "*", count: 100 })) {
      const data = await this.client.get(key);
      if (data) {
        const configKey = key.replace(this.configPrefix, "");
        const parsed = JSON.parse(data);
        configs[configKey] = parsed.value;
      }
    }
    return configs;
  }
}

/**
 * High-level initialization for all horizontal scaling features
 */
async function initAdvancedHorizontalScaling(options = {}) {
  const base = await initHorizontalScaling(options);

  // Initialize advanced features
  const sagaOrchestrator = new SagaOrchestrator(options.saga);
  const deploymentManager = new DeploymentManager(options.deployment);
  const clusterMembership = new ClusterMembership(options.clusterMembership);
  const leaderElection = new LeaderElection(options.leaderElection);
  const configBroadcaster = new ConfigBroadcaster(options.configBroadcast);

  // Initialize cluster membership
  if (options.clusterMembership?.enabled !== false) {
    await clusterMembership.init();
    const instanceId = require("./cluster.js").NODE;
    await clusterMembership.register(instanceId, {
      version: process.env.npm_package_version,
      address: options.clusterMembership?.address,
      port: options.clusterMembership?.port,
      healthCheckUrl: options.clusterMembership?.healthCheckUrl
    });
  }

  // Subscribe to config broadcasts
  if (options.configBroadcast?.enabled !== false) {
    await configBroadcaster.subscribe();
  }

  // Register default config handlers
  configBroadcaster.on("settings", (value) => {
    require("./settings.js").dropLocal(0);
  });
  configBroadcaster.on("featureFlags", (value) => {
    require("./features.js").reloadFlags(value);
  });
  configBroadcaster.on("rateLimits", (value) => {
    require("./security.js").updateRateLimits(value);
  });

  logger.info("Advanced horizontal scaling initialized", {
    sagaEnabled: !!options.saga,
    deploymentEnabled: !!options.deployment,
    clusterMembershipProvider: options.clusterMembership?.provider || "redis",
    leaderElectionEnabled: !!options.leaderElection,
    configBroadcastEnabled: !!options.configBroadcast
  });

  return {
    ...base,
    sagaOrchestrator,
    deploymentManager,
    clusterMembership,
    leaderElection,
    configBroadcaster
  };
}

async function shutdownAdvancedHorizontalScaling() {
  await shutdownHorizontalScaling();
  // Additional cleanup for advanced features would go here
}

module.exports = {
  initRedis,
  getClient,
  getCluster,
  closeRedis,
  SessionStore,
  getSessionStore,
  CacheInvalidator,
  getCacheInvalidator,
  QueueManager,
  getQueueManager,
  WalletSharder,
  getWalletSharder,
  initHorizontalScaling,
  shutdownHorizontalScaling,
  // Advanced features
  SagaOrchestrator,
  DeploymentManager,
  ClusterMembership,
  LeaderElection,
  ConfigBroadcaster,
  initAdvancedHorizontalScaling,
  shutdownAdvancedHorizontalScaling
};