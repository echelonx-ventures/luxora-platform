/**
 * lib/pricing.js — JS ↔ Python Value Engine Bridge
 * Bridges the JS Commerce Platform pricing to the Python UCOS Value Engine
 *
 * This module provides a unified interface for pricing calculations,
 * delegating to the Python engine via subprocess for canonical computation.
 */

"use strict";
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const priceBook = require("./price-book.js");
const registry = require("./registry.js");

const PYTHON_ENGINE = path.join(__dirname, "..", "related", "ucos-consolidation", "engine", "value");
const CLI_PATH = path.join(PYTHON_ENGINE, "cli.py");

const PRICING_MODELS = {
    FREE: "free",
    ONE_TIME: "one_time",
    RECURRING: "recurring",
    PER_UNIT: "per_unit",
    TIERED: "tiered",
    VOLUME: "volume",
    DYNAMIC: "dynamic"
};

/* the platform's currency and the units it prices in come from Value's registry
   (lib/defaults.js, lib/registry.js), never a literal list */
const defaultCurrency = () => require("./defaults.js").platformCurrency();
const moneyUnits = () => { try { return registry.units().filter(u => u.active && registry.isMoney(u.code)).map(u => u.code); } catch (e) { return []; } };
const CURRENCIES = new Proxy({}, { get: (t, k) => (moneyUnits().includes(k) ? k : undefined), ownKeys: () => moneyUnits(),
    getOwnPropertyDescriptor: (t, k) => (moneyUnits().includes(k) ? { value: k, enumerable: true, configurable: true } : undefined) });

let _cliAvailable = null;
let _pythonPath = "python3";

function _checkCLI() {
    if (_cliAvailable !== null) return _cliAvailable;
    try {
        const result = spawn(_pythonPath, [CLI_PATH, "--help"], { timeout: 5000 });
        _cliAvailable = true;
    } catch (e) {
        _cliAvailable = false;
    }
    return _cliAvailable;
}

function _setPythonPath(pythonPath) {
    _pythonPath = pythonPath;
    _cliAvailable = null;
}

function _runPythonCommand(args, inputData = null) {
    return new Promise((resolve, reject) => {
        const pythonCmd = _checkCLI() ? _pythonPath : "python3";
        const proc = spawn(pythonCmd, [CLI_PATH, ...args], {
            cwd: PYTHON_ENGINE,
            stdio: ["pipe", "pipe", "pipe"],
            timeout: 30000
        });

        let stdout = "";
        let stderr = "";

        proc.stdout.on("data", (data) => { stdout += data.toString(); });
        proc.stderr.on("data", (data) => { stderr += data.toString(); });

        if (inputData) {
            proc.stdin.write(JSON.stringify(inputData));
            proc.stdin.end();
        } else {
            proc.stdin.end();
        }

        proc.on("close", (code) => {
            if (code !== 0) {
                reject(new Error(`Python CLI exited with code ${code}: ${stderr}`));
                return;
            }
            try {
                const result = JSON.parse(stdout.trim());
                resolve(result);
            } catch (e) {
                reject(new Error(`Failed to parse Python output: ${stdout}`));
            }
        });

        proc.on("error", (err) => {
            reject(new Error(`Failed to spawn Python process: ${err.message}`));
        });
    });
}

/**
 * Compute price using the Python pricing engine
 * @param {string} productId - Product identifier
 * @param {Object} context - Pricing context (customer, region, quantity, etc.)
 * @param {number} quantity - Quantity
 * @returns {Promise<Object>} Pricing result
 */
async function computePrice(productId, context = {}, quantity = 1.0) {
    const result = await _runPythonCommand(["pricing", "compute"], {
        product_id: productId,
        context,
        quantity
    });
    return result;
}

/**
 * Get applicable pricing rules for a context
 * @param {Object} context - Pricing context
 * @returns {Promise<Array>} Matching rules
 */
async function getApplicableRules(context = {}) {
    const result = await _runPythonCommand(["pricing", "rules"], { context });
    return result.rules || [];
}

/**
 * Add a pricing rule to the engine
 * @param {Object} rule - Rule definition
 * @returns {Promise<Object>} Added rule
 */
async function addPricingRule(rule) {
    const result = await _runPythonCommand(["pricing", "rule", "add"], { rule });
    return result;
}

/**
 * Remove a pricing rule
 * @param {string} ruleId - Rule identifier
 * @returns {Promise<boolean>} Success
 */
async function removePricingRule(ruleId) {
    const result = await _runPythonCommand(["pricing", "rule", "remove"], { rule_id: ruleId });
    return result.success === true;
}

/**
 * Load pricing configuration from registry
 * @returns {Promise<Object>} Loaded configuration
 */
async function loadFromRegistry() {
    const regData = {
        products: {},
        pricing_rules: []
    };

    try {
        // Load from registry
        const products = registry.list("products") || [];
        for (const p of products) {
            regData.products[p.id] = {
                base_price: p.base_price || 0,
                currency: p.currency ? p.currency : defaultCurrency()
            };
        }

        const pricingRules = registry.list("pricing_rules") || [];
        regData.pricing_rules = pricingRules;
    } catch (e) {
        console.warn("Failed to load pricing from registry:", e.message);
    }

    const result = await _runPythonCommand(["pricing", "load"], { registry: regData });
    return result;
}

/**
 * Export all pricing rules
 * @returns {Promise<Array>} All rules
 */
async function exportRules() {
    const result = await _runPythonCommand(["pricing", "export"]);
    return result.rules || [];
}

/**
 * Compute value-based price
 * @param {string} propositionId - Value proposition ID
 * @param {string} customerId - Customer ID
 * @param {Object} measuredValues - Measured value drivers
 * @param {Object} context - Additional context
 * @returns {Promise<Object>} Value-based pricing result
 */
async function computeValuePrice(propositionId, customerId, measuredValues, context = {}) {
    const result = await _runPythonCommand(["value", "compute"], {
        proposition_id: propositionId,
        customer_id: customerId,
        measured_values: measuredValues,
        context
    });
    return result;
}

/**
 * Add a value proposition
 * @param {Object} proposition - Value proposition definition
 * @returns {Promise<Object>} Added proposition
 */
async function addValueProposition(proposition) {
    const result = await _runPythonCommand(["value", "proposition", "add"], { proposition });
    return result;
}

/**
 * Get a value proposition
 * @param {string} propositionId - Proposition ID
 * @returns {Promise<Object>} Proposition
 */
async function getValueProposition(propositionId) {
    const result = await _runPythonCommand(["value", "proposition", "get"], { proposition_id: propositionId });
    return result;
}

/**
 * List value propositions
 * @param {string} productId - Optional product filter
 * @returns {Promise<Array>} Propositions
 */
async function listValuePropositions(productId = null) {
    const result = await _runPythonCommand(["value", "proposition", "list"], { product_id: productId });
    return result.propositions || [];
}

/**
 * Create a revenue model
 * @param {Object} model - Revenue model definition
 * @returns {Promise<Object>} Created model
 */
async function createRevenueModel(model) {
    const result = await _runPythonCommand(["revenue", "model", "create"], { model });
    return result;
}

/**
 * Get a revenue model
 * @param {string} modelId - Model ID
 * @returns {Promise<Object>} Model
 */
async function getRevenueModel(modelId) {
    const result = await _runPythonCommand(["revenue", "model", "get"], { model_id: modelId });
    return result;
}

/**
 * Compare revenue models
 * @param {Array<string>} modelIds - Model IDs to compare
 * @returns {Promise<Object>} Comparison
 */
async function compareRevenueModels(modelIds) {
    const result = await _runPythonCommand(["revenue", "model", "compare"], { model_ids: modelIds });
    return result;
}

/**
 * Forecast consolidated revenue
 * @param {number} months - Months to forecast
 * @returns {Promise<Object>} Forecast
 */
async function forecastRevenue(months = 12) {
    const result = await _runPythonCommand(["revenue", "forecast"], { months });
    return result;
}

/**
 * Record a value metric
 * @param {string} metricId - Metric ID
 * @param {number} value - Metric value
 * @param {Object} dimensions - Dimensions
 * @returns {Promise<Object>} Recorded metric
 */
async function recordMetric(metricId, value, dimensions = {}) {
    const result = await _runPythonCommand(["metrics", "record"], {
        metric_id: metricId,
        value,
        dimensions
    });
    return result;
}

/**
 * Evaluate a metric against thresholds
 * @param {string} metricId - Metric ID
 * @returns {Promise<Object>} Evaluation result
 */
async function evaluateMetric(metricId) {
    const result = await _runPythonCommand(["metrics", "evaluate"], { metric_id: metricId });
    return result;
}

/**
 * Get dashboard data
 * @param {string} dashboardId - Dashboard ID
 * @returns {Promise<Object>} Dashboard data
 */
async function getDashboard(dashboardId) {
    const result = await _runPythonCommand(["metrics", "dashboard"], { dashboard_id: dashboardId });
    return result;
}

/**
 * Create an invoice
 * @param {Object} invoiceData - Invoice data
 * @returns {Promise<Object>} Created invoice
 */
async function createInvoice(invoiceData) {
    const result = await _runPythonCommand(["finance", "invoice", "create"], invoiceData);
    return result;
}

/**
 * Process a payment
 * @param {string} paymentId - Payment ID
 * @param {string} transactionId - Transaction ID
 * @returns {Promise<Object>} Processed payment
 */
async function processPayment(paymentId, transactionId) {
    const result = await _runPythonCommand(["finance", "payment", "process"], {
        payment_id: paymentId,
        transaction_id: transactionId
    });
    return result;
}

/**
 * Generate financial report
 * @param {string} name - Report name
 * @param {number} periodStart - Period start (unix timestamp)
 * @param {number} periodEnd - Period end (unix timestamp)
 * @returns {Promise<Object>} Report
 */
async function generateFinancialReport(name, periodStart, periodEnd) {
    const result = await _runPythonCommand(["finance", "report", "generate"], {
        name,
        period_start: periodStart,
        period_end: periodEnd
    });
    return result;
}

/**
 * Get pricing for a store item (integrates with price-book.js)
 * @param {number} tenantId - Store/tenant ID
 * @param {string} kind - Item kind (module, capability, plan, addon)
 * @param {string} key - Item key
 * @param {Object} options - Options
 * @returns {Promise<Object>} Price result with JS and Python pricing
 */
async function getStorePrice(tenantId, kind, key, options = {}) {
    // Get price from JS price-book
    const jsPrice = priceBook.priceOf(tenantId, kind, key, options);

    // Also compute via Python engine for value-based pricing
    let pythonPrice = null;
    try {
        const context = {
            tenant_id: tenantId,
            kind,
            key,
            ...options
        };
        pythonPrice = await computePrice(`${kind}:${key}`, context, options.units || 1);
    } catch (e) {
        console.warn("Python pricing engine unavailable:", e.message);
    }

    return {
        js_price: jsPrice,
        python_price: pythonPrice,
        kind,
        key,
        tenant_id: tenantId
    };
}

/**
 * Get all pricing models available
 * @returns {Array} Pricing models
 */
function getPricingModels() {
    return Object.values(PRICING_MODELS);
}

/**
 * Get all supported currencies
 * @returns {Array} Currencies
 */
function getCurrencies() {
    return moneyUnits();
}

/**
 * Check if Python engine is available
 * @returns {boolean}
 */
function isEngineAvailable() {
    return _checkCLI();
}

/**
 * Set Python interpreter path
 * @param {string} pythonPath - Path to Python
 */
function setPythonPath(pythonPath) {
    _setPythonPath(pythonPath);
}

module.exports = {
    // Core pricing
    computePrice,
    getApplicableRules,
    addPricingRule,
    removePricingRule,
    loadFromRegistry,
    exportRules,

    // Value-based pricing
    computeValuePrice,
    addValueProposition,
    getValueProposition,
    listValuePropositions,

    // Revenue models
    createRevenueModel,
    getRevenueModel,
    compareRevenueModels,
    forecastRevenue,

    // Metrics
    recordMetric,
    evaluateMetric,
    getDashboard,

    // Financial operations
    createInvoice,
    processPayment,
    generateFinancialReport,

    // Integration
    getStorePrice,

    // Utilities
    getPricingModels,
    getCurrencies,
    isEngineAvailable,
    setPythonPath,

    // Constants
    PRICING_MODELS,
    CURRENCIES
};