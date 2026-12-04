/* LUXORA Platform — Universal Configurability Engine.
 *
 * Implements the constitutional requirement: "Zero Hardcoding. Universal Configurability."
 * Every variable aspect must be discoverable, definable, configurable, composable,
 * replaceable, extensible and governable without modifying existing core implementation.
 *
 * This module provides:
 * - Capability declarations with configurability boundaries
 * - Configuration registry with schema validation
 * - Context-aware resolution across entity, geography, temporal, domain dimensions
 * - Provider/adapter registry with pluggable backends
 * - Conflict resolution and constitutional boundary enforcement
 *
 * Usage:
 *   const config = require('./configurability');
 *   config.declare('payment', { ... });          // Register a capability
 *   const res = config.resolve('payment', ctx);  // Resolve for context
 *   config.registerProvider('payment', 'stripe', adapter);  // Register adapter
 */
"use strict";

const config = module.exports;

/* ------------------------------------------------------------------
 * Category Registry — the 45 configurability categories
 * ------------------------------------------------------------------ */

const CATEGORIES = Object.freeze({
  ENVIRONMENT: "environment",
  CLOUD_INFRASTRUCTURE: "cloud-infrastructure",
  OPERATING_SYSTEM: "operating-system",
  PROGRAMMING_LANGUAGE: "programming-language",
  FRAMEWORKS_LIBRARIES: "frameworks-libraries",
  DATABASE: "database",
  DATA_STORAGE: "data-storage",
  IDENTITY_AUTHENTICATION: "identity-authentication",
  AUTHORIZATION_ACCESS_CONTROL: "authorization-access-control",
  PAYMENT_GATEWAY: "payment-gateway",
  COMMUNICATION: "communication",
  AI_ML: "ai-ml",
  SEARCH: "search",
  SEO: "seo",
  PRODUCT_CATALOG: "product-catalog",
  BUSINESS_LOGIC: "business-logic",
  WORKFLOW_AUTOMATION: "workflow-automation",
  API_INTEGRATION: "api-integration",
  FRONTEND_UI_UX: "frontend-ui-ux",
  BACKEND_RUNTIME: "backend-runtime",
  NETWORKING: "networking",
  SECURITY: "security",
  ANALYTICS_BI: "analytics-bi",
  LOGGING_MONITORING: "logging-monitoring",
  NOTIFICATIONS_ALERTS: "notifications-alerts",
  LOCALIZATION_LANGUAGE: "localization-language",
  GEOGRAPHY_LOCATION: "geography-location",
  TEMPORAL_TIME: "temporal-time",
  CURRENCY_VALUE: "currency-value",
  TAX_COMPLIANCE: "tax-compliance",
  LOGISTICS_FULFILLMENT: "logistics-fulfilment",
  INVENTORY: "inventory",
  PRICING_COMMERCIAL: "pricing-commercial",
  CONTENT_MANAGEMENT: "content-management",
  VERSIONING_COMPATIBILITY: "versioning-compatibility",
  DEPLOYMENT_RELEASE: "deployment-release",
  TESTING_QUALITY: "testing-quality",
  GOVERNANCE_ADMINISTRATION: "governance-administration",
  EVENTS_MESSAGING: "events-messaging",
  DOMAIN_INDUSTRY: "domain-industry",
  DEVICES_IOT: "devices-iot",
  MULTI_ENTITY_TENANT: "multi-entity-tenant",
  AI_AGENTS_AUTONOMOUS: "ai-agents-autonomous",
  HUMAN_RESOURCES_WORKFORCE: "human-resources-workforce",
  FUTURE_TECHNOLOGIES: "future-technologies"
});

// Human-readable category names
const CATEGORY_NAMES = require("./seed/category-names.json");

/* ------------------------------------------------------------------
 * Configuration Dimensions
 * ------------------------------------------------------------------ */

const DIMENSIONS = Object.freeze({
  ENTITY: "entity",
  HIERARCHY: "hierarchy",
  GEOGRAPHY: "geography",
  TEMPORAL: "temporal",
  DOMAIN: "domain",
  CLASSIFICATION: "classification",
  TECHNOLOGY: "technology",
  ENVIRONMENT: "environment",
  CONTEXT: "context",
  CONDITIONS: "conditions",
  GOVERNANCE: "governance",
  OPERATIONAL: "operational",
  COMMERCIAL: "commercial",
  LIFECYCLE: "lifecycle",
  INTEROPERABILITY: "interoperability"
});

/* ------------------------------------------------------------------
 * Configuration Lifecycle States
 * ------------------------------------------------------------------ */

const STATES = Object.freeze({
  DISCOVERED: "discovered",
  REGISTERED: "registered",
  CONFIGURED: "configured",
  VALIDATED: "validated",
  ACTIVATED: "activated",
  DEACTIVATED: "deactivated",
  RETIRED: "retired"
});

/* ------------------------------------------------------------------
 * Constitutional Invariants — immutable boundaries
 * ------------------------------------------------------------------ */

const CONSTITUTIONAL_INVARIANTS = Object.freeze({
  SECURITY: "No configuration may disable authentication, disable encryption, or grant unrestricted access",
  GOVERNANCE: "No configuration may bypass governance, audit logging, or constitutional authority chains",
  DATA_INTEGRITY: "No configuration may allow data corruption, unauthorized schema changes, or bypass transaction integrity",
  ISOLATION: "No configuration may violate tenant isolation, cross-entity data leakage, or boundary enforcement",
  AUDITABILITY: "No configuration may disable audit trails, tamper with logs, or remove accountability",
  CONFIGURATION_BOUNDARY: "No configuration may modify constitutional invariants themselves"
});

/* ------------------------------------------------------------------
 * Internal state
 * ------------------------------------------------------------------ */

const capabilityRegistry = new Map();
const providerRegistry = new Map();
const resolutionCache = new Map();

/* ------------------------------------------------------------------
 * Declaration API
 * ------------------------------------------------------------------ */

/**
 * Declare a capability's configurability boundaries.
 *
 * @param {string} id - Unique capability identifier (e.g. "payment", "identity", "database")
 * @param {object} declaration - Capability declaration
 * @param {string} declaration.category - One of CATEGORIES
 * @param {string} declaration.name - Human-readable name
 * @param {string} declaration.description - What this capability does
 * @param {Array<string>} declaration.configurable - Dimensions that can be configured
 * @param {Array<string>} declaration.extensible - Extension points
 * @param {Array<string>} declaration.replaceable - Replaceable components
 * @param {Array<string>} declaration.discoverable - Discoverable aspects
 * @param {Array<string>} declaration.requiresImplementation - What needs new code
 * @param {Array<string>} declaration.immutable - Constitutional invariants
 * @param {object} declaration.resolutionStrategy - How config is resolved across contexts
 * @param {object} declaration.validationRules - Schema/constraint definitions
 * @returns {object} The created declaration
 */
config.declare = function (id, declaration) {
  if (!declaration || typeof declaration !== "object") {
    throw new Error(`Declaration for "${id}" must be a non-null object`);
  }

  if (!CATEGORIES[declaration.category] && !Object.values(CATEGORIES).includes(declaration.category)) {
    throw new Error(`Invalid category "${declaration.category}" for capability "${id}". Must be one of: ${Object.values(CATEGORIES).join(", ")}`);
  }

  if (!declaration.configurable || !Array.isArray(declaration.configurable)) {
    throw new Error(`Declaration for "${id}" must include "configurable" array`);
  }
  if (!declaration.extensible || !Array.isArray(declaration.extensible)) {
    throw new Error(`Declaration for "${id}" must include "extensible" array`);
  }
  if (!declaration.immutable || !Array.isArray(declaration.immutable)) {
    throw new Error(`Declaration for "${id}" must include "immutable" array (can be empty)`);
  }

  const entry = {
    id,
    category: declaration.category,
    name: declaration.name || id,
    description: declaration.description || "",
    configurable: declaration.configurable,
    extensible: declaration.extensible,
    replaceable: declaration.replaceable || [],
    discoverable: declaration.discoverable || [],
    requiresImplementation: declaration.requiresImplementation || [],
    immutable: declaration.immutable,
    resolutionStrategy: declaration.resolutionStrategy || { type: "priority", order: ["entity", "environment", "domain"] },
    validationRules: declaration.validationRules || { schema: {}, constraints: {} },
    state: STATES.REGISTERED,
    providers: new Map(),
    version: declaration.version || "1.0.0",
    createdAt: new Date().toISOString()
  };

  if (capabilityRegistry.has(id)) {
    throw new Error(`Capability "${id}" is already declared. Use config.undeclare() first.`);
  }

  capabilityRegistry.set(id, entry);
  return entry;
};

/**
 * Remove a capability declaration.
 */
config.undeclare = function (id) {
  if (!capabilityRegistry.has(id)) {
    throw new Error(`Capability "${id}" is not declared`);
  }
  // Remove all provider entries for this capability (keys are "${capabilityId}:${providerId}")
  for (const key of providerRegistry.keys()) {
    if (key === `${id}:` || key.startsWith(`${id}:`)) {
      providerRegistry.delete(key);
    }
  }
  capabilityRegistry.delete(id);
};

/**
 * Get a capability declaration.
 */
config.getDeclaration = function (id) {
  return capabilityRegistry.get(id) || null;
};

/**
 * Get all capability declarations.
 */
config.listDeclarations = function () {
  return Array.from(capabilityRegistry.values());
};

/**
 * Find capabilities by category.
 */
config.findByCategory = function (category) {
  return Array.from(capabilityRegistry.values()).filter(c => c.category === category);
};

/* ------------------------------------------------------------------
 * Provider / Adapter Registry
 * ------------------------------------------------------------------ */

/**
 * Register a concrete provider/adapter for a capability.
 *
 * @param {string} capabilityId - The capability this provider implements
 * @param {string} providerId - Unique provider identifier (e.g. "stripe", "postgres")
 * @param {object} adapter - Provider adapter object
 * @param {Function} adapter.discover - (context) => { capabilities, options }
 * @param {Function} adapter.configure - (config) => void
 * @param {Function} adapter.validate - (config, context) => { valid, errors }
 * @param {Function} adapter.execute - (action, params, context) => result
 * @param {object} options - Configuration options
 * @param {object} options.defaultConfig - Default configuration for this provider
 * @param {Array<string>} options.dimensions - Which dimensions this provider supports
 * @param {string} options.state - Lifecycle state (default: DISCOVERED)
 */
config.registerProvider = function (capabilityId, providerId, adapter, options = {}) {
  const cap = capabilityRegistry.get(capabilityId);
  if (!cap) {
    throw new Error(`Cannot register provider "${providerId}": capability "${capabilityId}" is not declared`);
  }

  if (!adapter || typeof adapter.execute !== "function") {
    throw new Error(`Provider "${providerId}" adapter must have an "execute" function`);
  }

  if (!cap.providers) cap.providers = new Map();
  if (cap.providers.has(providerId)) {
    throw new Error(`Provider "${providerId}" is already registered for capability "${capabilityId}"`);
  }

  const entry = {
    capabilityId,
    providerId,
    adapter,
    defaultConfig: options.defaultConfig || {},
    dimensions: options.dimensions || Object.values(DIMENSIONS),
    state: options.state || STATES.DISCOVERED,
    registeredAt: new Date().toISOString(),
    configuredAt: null,
    validatedAt: null
  };

  cap.providers.set(providerId, entry);
  providerRegistry.set(`${capabilityId}:${providerId}`, entry);
  return entry;
};

/**
 * Get a registered provider.
 */
config.getProvider = function (capabilityId, providerId) {
  return providerRegistry.get(`${capabilityId}:${providerId}`) || null;
};

/**
 * List providers for a capability.
 */
config.listProviders = function (capabilityId) {
  const cap = capabilityRegistry.get(capabilityId);
  if (!cap) return [];
  return Array.from(cap.providers.values());
};