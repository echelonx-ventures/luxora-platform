/* LUXORA Platform — Governance Bridge: JS ↔ Python Governance Engine.
   Connects the JS platform to the Python UCOS Governance Engine for constitutional
   governance evaluation, decision trees, and audit trails. */

"use strict";

const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

let _pythonBridge = null;
let _config = null;

/**
 * Load and cache the Python governance bridge configuration.
 * The bridge uses a subprocess to call the Python governance engine.
 */
function loadConfig() {
  if (_config) return _config;

  // Default configuration - try to find python3 in common locations
  const commonPythonPaths = [
    process.env.PYTHON_PATH,
    "/Library/Frameworks/Python.framework/Versions/3.15/bin/python3",
    "/usr/local/bin/python3",
    "/opt/homebrew/bin/python3",
    "/usr/bin/python3",
    "python3",
  ].filter(Boolean);

  // Engine path: from lib/ go up one level to repo/, then into related/ucos-consolidation
  const defaultEnginePath = path.resolve(__dirname, "../related/ucos-consolidation");

  _config = {
    pythonPath: commonPythonPaths[0],
    enginePath: process.env.UCOS_ENGINE_PATH || defaultEnginePath,
    timeout: parseInt(process.env.GOVERNANCE_TIMEOUT || "30000", 10),
  };

  return _config;
}

/**
 * Execute a Python governance command via subprocess.
 * Returns a Promise that resolves with parsed JSON output.
 */
function runGovernanceCommand(command, args = [], input = null) {
  const config = loadConfig();
  const pythonScript = path.join(config.enginePath, "engine/governance/cli.py");

  return new Promise((resolve, reject) => {
    const proc = spawn(config.pythonPath, [pythonScript, command, ...args], {
      cwd: config.enginePath,
      env: { ...process.env, PYTHONPATH: config.enginePath },
      timeout: config.timeout,
    });

    let stdout = "";
    let stderr = "";

    if (input) {
      proc.stdin.write(JSON.stringify(input));
      proc.stdin.end();
    }

    proc.stdout.on("data", (data) => { stdout += data.toString(); });
    proc.stderr.on("data", (data) => { stderr += data.toString(); });

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Governance command failed (${code}): ${stderr || stdout}`));
        return;
      }
      try {
        const output = stdout.trim();
        // Some commands output JSON directly, others output a JSON string
        // Try to parse as JSON first
        let parsed = JSON.parse(output);
        // If the result is a string that looks like JSON, parse it again
        if (typeof parsed === 'string' && (parsed.startsWith('{') || parsed.startsWith('['))) {
          parsed = JSON.parse(parsed);
        }
        resolve(parsed);
      } catch (e) {
        reject(new Error(`Failed to parse governance output: ${e.message}\nOutput: ${stdout}`));
      }
    });

    proc.on("error", (err) => {
      reject(new Error(`Failed to spawn governance process: ${err.message}`));
    });
  });
}

/**
 * Evaluate all 5 governance principles for a repository.
 * @param {string} repositoryId - Repository identifier
 * @param {Object} options - Evaluation options
 * @returns {Promise<Object>} Governance report
 */
async function evaluatePrinciples(repositoryId, options = {}) {
  const input = {
    repository_id: repositoryId,
    invariant_checker: options.invariantChecker || "default",
    evidence_collector: options.evidenceCollector || "default",
    timestamp: options.timestamp || new Date().toISOString(),
  };

  return runGovernanceCommand("evaluate", [], input);
}

/**
 * Build the governance decision tree for a repository.
 * @param {string} repositoryId - Repository identifier
 * @param {Object} options - Tree building options
 * @returns {Promise<Object>} Decision tree
 */
async function buildDecisionTree(repositoryId, options = {}) {
  const input = {
    repository_id: repositoryId,
    invariant_checker: options.invariantChecker || "default",
    evidence_collector: options.evidenceCollector || "default",
    validation_gate: options.validationGate !== false,
    certification_gate: options.certificationGate !== false,
    acceptance_gate: options.acceptanceGate !== false,
    timestamp: options.timestamp || new Date().toISOString(),
  };

  return runGovernanceCommand("decision-tree", [], input);
}

/**
 * Create and seal an audit trail for governance events.
 * @param {string} repositoryId - Repository identifier
 * @param {Array<Object>} events - Governance events to record
 * @returns {Promise<Object>} Sealed audit trail
 */
async function createAuditTrail(repositoryId, events) {
  // The audit-trail command expects events as a JSON array on stdin
  // Pass repository_id as command line arg
  return runGovernanceCommand("audit-trail", [repositoryId], events);
}

/**
 * Run the full governance pipeline (Validation → Certification → Acceptance).
 * @param {string} repositoryId - Repository identifier
 * @param {string} epicId - Epic identifier
 * @param {Array<Object>} units - Governance units (with ValidationSubject fields)
 * @param {Object} repositoryFacts - Repository-level facts
 * @returns {Promise<Object>} Full governance report
 */
async function governRepository(repositoryId, epicId, units, repositoryFacts) {
  const input = {
    repository_id: repositoryId,
    epic_id: epicId,
    units: units,
    repository_facts: repositoryFacts || {},
  };

  return runGovernanceCommand("govern", ["-"], input);
}

/**
 * Check if a repository is currently governed.
 * @param {string} repositoryId - Repository identifier
 * @returns {Promise<boolean>} True if governed
 */
async function isGoverned(repositoryId) {
  try {
    const result = await runGovernanceCommand("status", [repositoryId]);
    return result.governed === true;
  } catch {
    return false;
  }
}

/**
 * Get the governance status and summary for a repository.
 * @param {string} repositoryId - Repository identifier
 * @returns {Promise<Object>} Governance status
 */
async function getGovernanceStatus(repositoryId) {
  return runGovernanceCommand("status", [repositoryId]);
}

/**
 * Export governance documentation (principles, invariants, etc.) from Python engine.
 * @returns {Promise<Object>} Governance documentation
 */
async function exportGovernanceDocs() {
  return runGovernanceCommand("export-docs", []);
}

/**
 * Verify the integrity of a governance decision tree or audit trail.
 * @param {Object} artifact - The artifact to verify
 * @param {string} artifactType - "decision-tree" or "audit-trail"
 * @returns {Promise<boolean>} True if valid
 */
async function verifyIntegrity(artifact, artifactType) {
  // The verify command expects the artifact directly on stdin, not wrapped
  const result = await runGovernanceCommand("verify", [artifactType], artifact);
  return result.valid === true;
}

/**
 * Create a governance unit for the pipeline.
 * @param {Object} params - Unit parameters
 * @returns {Object} Governance unit
 */
function createGovernanceUnit(params) {
  return {
    unit_id: params.unitId,
    version: params.version || "0.0.0",
    owner: params.owner || null,
    registered: params.registered || false,
    traceability: params.traceability || [],
    certification_class: params.certificationClass || "engineering-readiness",
    subject: {
      target_id: params.targetId,
      target_type: params.targetType || "implementation",
      declared_dependencies: params.dependencies || [],
      declared_capabilities: params.capabilities || [],
      declared_constraints: params.constraints || [],
      // ValidationSubject fields (required by pipeline)
      blueprint_id: params.blueprintId || "test-blueprint",
      provenance_chain: params.provenanceChain || [],
      signature: params.signature || { algo: "sha256", value: "test-sig" },
      sbom: params.sbom || { components: [] },
      dependency_closure: params.dependencyClosure || [],
      disclosure: params.disclosure || null,
      package_sha256: params.packageSha256 || "test-sha256",
      image_reference: params.imageReference || "test-image",
      runtime_id: params.runtimeId || null,
      blueprint_class: params.blueprintClass || null,
    },
  };
}

/**
 * Validate a governance unit structure.
 * @param {Object} unit - Governance unit to validate
 * @returns {Object} Validation result
 */
function validateGovernanceUnit(unit) {
  const errors = [];

  if (!unit.unit_id) errors.push("unit_id is required");
  if (!unit.subject || !unit.subject.target_id) errors.push("subject.target_id is required");
  if (!Array.isArray(unit.traceability)) errors.push("traceability must be an array");

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Default invariant checker for JS platform.
 * Maps common invariants to JS platform checks.
 */
const defaultInvariantChecker = {
  // GP-01: Proof Before Execution
  "CEL-INV-02": () => checkUnknownReferents(),
  "CEL-INV-03": () => checkDependencyCycles(),
  "CEL-INV-04": () => checkAuthorityCycles(),
  "CEL-INV-05": () => checkCertificationCycles(),
  "CEL-INV-06": () => checkOwnershipCycles(),
  "CEL-INV-07": () => checkSelfAttestations(),
  "CEL-INV-08": () => checkIllegalSubjects(),
  "CEL-INV-09": () => checkUnplaceableSubjects(),

  // GP-02: Canonical Authority & Provenance
  "CEL-INV-01": () => checkMetadataCompleteness(),
  "CEL-INV-12": () => checkIdentifiers(),

  // GP-03: Reuse Before Creation
  "CEL-INV-10": () => checkDuplicateCapabilities(),
  "CEL-INV-11": () => checkDuplicateOwners(),
  "CEL-INV-18": () => checkHandWrittenGeneratable(),

  // GP-04: Configuration Over Code
  "CEL-INV-13": () => checkHardCodedLiterals(),
  "CEL-INV-16": () => checkBehaviourInCode(),

  // GP-05: Registry Is The Licence To Exist
  "CEL-INV-19": () => checkUnregisteredExecutables(),
  "CEL-INV-20": () => checkCodeChangeRequired(),
  "CEL-INV-21": () => checkVendorDependencies(),
};

/**
 * Default evidence collector for JS platform.
 */
const defaultEvidenceCollector = {
  // Returns evidence object for a given invariant
  collect: (invariantId) => {
    const checkers = {
      "CEL-INV-02": () => ({ check: "unknown_referents", count: 0 }),
      "CEL-INV-03": () => ({ check: "dependency_cycles", count: 0 }),
      "CEL-INV-04": () => ({ check: "authority_cycles", count: 0 }),
      "CEL-INV-13": () => ({ check: "hard_coded_literals", count: 0 }),
      // ... add more as needed
    };
    return checkers[invariantId] ? checkers[invariantId]() : { check: invariantId };
  },
};

// Placeholder check functions - to be implemented with actual registry checks
function checkUnknownReferents() { return true; }
function checkDependencyCycles() { return true; }
function checkAuthorityCycles() { return true; }
function checkCertificationCycles() { return true; }
function checkOwnershipCycles() { return true; }
function checkSelfAttestations() { return true; }
function checkIllegalSubjects() { return true; }
function checkUnplaceableSubjects() { return true; }
function checkMetadataCompleteness() { return true; }
function checkIdentifiers() { return true; }
function checkDuplicateCapabilities() { return true; }
function checkDuplicateOwners() { return true; }
function checkHandWrittenGeneratable() { return true; }
function checkHardCodedLiterals() { return true; }
function checkBehaviourInCode() { return true; }
function checkUnregisteredExecutables() { return true; }
function checkCodeChangeRequired() { return true; }
function checkVendorDependencies() { return true; }

module.exports = {
  // Core functions
  evaluatePrinciples,
  buildDecisionTree,
  createAuditTrail,
  governRepository,
  isGoverned,
  getGovernanceStatus,
  exportGovernanceDocs,
  verifyIntegrity,

  // Unit helpers
  createGovernanceUnit,
  validateGovernanceUnit,

  // Default checkers (can be overridden)
  defaultInvariantChecker,
  defaultEvidenceCollector,

  // Configuration
  loadConfig,
};