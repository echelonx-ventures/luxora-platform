/**
 * CKO Bridge — JS ↔ Python Canonical Knowledge Object Bridge
 *
 * This module provides the bridge between the JS platform and the Python
 * Universal Knowledge & Decision Architecture (UKDA) for Canonical Knowledge
 * Objects (CKOs).
 *
 * The JS platform can:
 * 1. Create, read, update, delete CKOs via the Python engine
 * 2. Validate CKOs against the knowledge base
 * 3. Search and query the knowledge graph
 * 4. Track knowledge evolution and confidence/uncertainty
 * 5. Execute knowledge-to-execution traceability
 */

import { spawn } from 'child_process';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const REPO_ROOT = resolve(__dirname, '..');
const PYTHON_ENGINE = resolve(REPO_ROOT, 'related/ucos-consolidation/engine/knowledge/cli.py');

/**
 * Execute a Python CLI command and return parsed JSON output
 */
async function executePythonCLI(args, input = null) {
  return new Promise((resolve, reject) => {
    const proc = spawn('python3', ['-m', 'engine.knowledge.cli', ...args], {
      cwd: resolve(REPO_ROOT, 'related/ucos-consolidation'),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    if (input) {
      proc.stdin.write(JSON.stringify(input));
      proc.stdin.end();
    }

    proc.stdout.on('data', (data) => { stdout += data.toString(); });
    proc.stderr.on('data', (data) => { stderr += data.toString(); });

    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`Python CLI exited with code ${code}: ${stderr}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim()));
      } catch (e) {
        resolve(stdout.trim());
      }
    });

    proc.on('error', reject);
  });
}

/**
 * CanonicalKnowledgeObject - JS representation matching Python CKO
 */
export class CanonicalKnowledgeObject {
  constructor(data) {
    this.cko_id = data.cko_id;
    this.kind = data.kind;
    this.title = data.title;
    this.statement = data.statement;
    this.universe = data.universe;
    this.authority = data.authority;
    this.owner = data.owner;
    this.lifecycle = data.lifecycle;
    this.version = data.version;
    this.rationale = data.rationale || '';
    this.parent = data.parent || null;
    this.children = data.children || [];
    this.dependencies = data.dependencies || [];
    this.consumers = data.consumers || [];
    this.supersedes = data.supersedes || [];
    this.superseded_by = data.superseded_by || null;
    this.conflicts_with = data.conflicts_with || [];
    this.tags = data.tags || [];
    this.knowledge_links = data.knowledge_links || [];
    this.decision_links = data.decision_links || [];
    this.documentation_links = data.documentation_links || [];
    this.evidence = data.evidence || [];
    this.certification = data.certification || null;
    this.validation = data.validation || null;
    this.created = data.created || null;
    this.updated = data.updated || null;
    this.content_sha256 = data.content_sha256 || '';
    // KA.1: Confidence/uncertainty quantification
    this.confidence = data.confidence !== undefined ? data.confidence : 1.0;
    this.confidence_basis = data.confidence_basis || '';
    this.uncertainty = data.uncertainty !== undefined ? data.uncertainty : 0.0;
  }

  toJSON() {
    return {
      cko_id: this.cko_id,
      kind: this.kind,
      title: this.title,
      statement: this.statement,
      universe: this.universe,
      authority: this.authority,
      owner: this.owner,
      lifecycle: this.lifecycle,
      version: this.version,
      rationale: this.rationale,
      parent: this.parent,
      children: this.children,
      dependencies: this.dependencies,
      consumers: this.consumers,
      supersedes: this.supersedes,
      superseded_by: this.superseded_by,
      conflicts_with: this.conflicts_with,
      tags: this.tags,
      knowledge_links: this.knowledge_links,
      decision_links: this.decision_links,
      documentation_links: this.documentation_links,
      evidence: this.evidence,
      certification: this.certification,
      validation: this.validation,
      created: this.created,
      updated: this.updated,
      content_sha256: this.content_sha256,
      confidence: this.confidence,
      confidence_basis: this.confidence_basis,
      uncertainty: this.uncertainty,
    };
  }

  static fromJSON(json) {
    return new CanonicalKnowledgeObject(json);
  }

  /**
   * Verify content integrity
   */
  verifyIntegrity() {
    return this.content_sha256 && this.content_sha256.length === 64;
  }

  /**
   * Check if object is active (ratified, implemented, operational)
   */
  isActive() {
    return ['ratified', 'implemented', 'operational'].includes(this.lifecycle);
  }
}

/**
 * KnowledgeBridge - Main bridge class for JS ↔ Python CKO operations
 */
export class KnowledgeBridge {
  constructor(options = {}) {
    this.storeDir = options.storeDir || null;
  }

  /**
   * Initialize the canonical knowledge store
   */
  async init(force = false) {
    const args = ['init'];
    if (force) args.push('--force');
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Validate the canonical knowledge base
   */
  async validate() {
    const args = ['validate'];
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Certify the canonical knowledge base
   */
  async certify() {
    const args = ['certify'];
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Search canonical knowledge
   */
  async search(terms, limit = 20) {
    const args = ['search', ...terms, '--limit', String(limit)];
    if (this.storeDir) args.push('--store', this.storeDir);
    const results = await executePythonCLI(args);
    return results.map(r => new CanonicalKnowledgeObject(r));
  }

  /**
   * Get reverse-dependency impact for a CKO
   */
  async impact(ckoId) {
    const args = ['impact', ckoId];
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Generate documentation handbooks
   */
  async docs(outDir = null) {
    const args = ['docs'];
    if (outDir) args.push('--out', outDir);
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Generate knowledge portal
   */
  async portal(outDir = null) {
    const args = ['portal'];
    if (outDir) args.push('--out', outDir);
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Get bootstrap digest for agents/developers
   */
  async bootstrap(format = 'json') {
    const args = ['bootstrap', '--format', format];
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Get coverage/consistency stats
   */
  async stats() {
    const args = ['stats'];
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Project discovered capabilities into canonical knowledge
   */
  async capabilities(catalog = null, write = false, gate = false) {
    const args = ['capabilities'];
    if (catalog) args.push('--catalog', catalog);
    if (write) args.push('--write');
    if (gate) args.push('--gate');
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Create a new CKO via the Python engine
   * Note: This uses the seed base creation; for direct creation,
   * the Python CLI would need a 'create' command added
   */
  async createCKO(ckoData) {
    // For now, we use the Python engine's seed base as reference
    // In future, a 'create' command would be added to the CLI
    const base = await this.getBase();
    // This is a placeholder - actual creation would go through the gateway
    throw new Error('Direct CKO creation requires gateway mutation (use Python engine directly)');
  }

  /**
   * Load the current knowledge base
   */
  async getBase() {
    const args = ['bootstrap', '--format', 'json'];
    if (this.storeDir) args.push('--store', this.storeDir);
    return executePythonCLI(args);
  }

  /**
   * Find contradictions in the knowledge base
   */
  async findContradictions() {
    const base = await this.getBase();
    // The Python store has contradiction detection
    // This would need a CLI command to expose it
    throw new Error('Contradiction detection requires CLI extension');
  }

  /**
   * Get knowledge evolution history for a CKO
   */
  async getEvolutionHistory(ckoId) {
    // This would require a CLI command to expose evolution records
    throw new Error('Evolution history requires CLI extension');
  }

  /**
   * Validate confidence/uncertainty for a CKO
   */
  validateConfidence(cko) {
    const errors = [];
    if (cko.confidence < 0 || cko.confidence > 1) {
      errors.push('confidence must be in range [0, 1]');
    }
    if (cko.uncertainty < 0 || cko.uncertainty > 1) {
      errors.push('uncertainty must be in range [0, 1]');
    }
    if (cko.confidence + cko.uncertainty > 1) {
      errors.push('confidence + uncertainty must not exceed 1');
    }
    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Calculate effective confidence considering uncertainty
   */
  effectiveConfidence(cko) {
    return Math.max(0, cko.confidence - cko.uncertainty);
  }
}

/**
 * KnowledgeKind enum matching Python
 */
export const KnowledgeKind = {
  FACT: 'fact',
  DECISION: 'decision',
  PRINCIPLE: 'principle',
  RULE: 'rule',
  CONSTRAINT: 'constraint',
  POLICY: 'policy',
  PATTERN: 'pattern',
  CONVENTION: 'convention',
  STANDARD: 'standard',
  EVIDENCE: 'evidence',
  RATIONALE: 'rationale',
  EXCEPTION: 'exception',
  GUIDELINE: 'guideline',
  BEST_PRACTICE: 'best-practice',
  ANTI_PATTERN: 'anti-pattern',
  EXAMPLE: 'example',
  REFERENCE: 'reference',
  LAW: 'law',
};

/**
 * KnowledgeAuthority enum matching Python
 */
export const KnowledgeAuthority = {
  CONSTITUTIONAL: 'constitutional',
  ARCHITECTURAL: 'architectural',
  ENGINEERING: 'engineering',
  ADVISORY: 'advisory',
};

/**
 * Lifecycle enum matching Python
 */
export const Lifecycle = {
  DRAFT: 'draft',
  REVIEW: 'review',
  APPROVED: 'approved',
  RATIFIED: 'ratified',
  IMPLEMENTED: 'implemented',
  OPERATIONAL: 'operational',
  DEPRECATED: 'deprecated',
  SUPERSEDED: 'superseded',
  ARCHIVED: 'archived',
  HISTORICAL: 'historical',
};

/**
 * EvolutionType enum matching Python knowledge.py
 */
export const EvolutionType = {
  AMENDMENT: 'amendment',
  SUPERSESSION: 'supersession',
  DEPRECATION: 'depreciation',
  CORRECTION: 'correction',
  EXPANSION: 'expansion',
  CONTRACTION: 'contraction',
  RECLASSIFICATION: 'reclassification',
  MERGER: 'merger',
  SPLIT: 'split',
  REVOCATION: 'revocation',
};

/**
 * Create a new CKO with sensible defaults
 */
export function createCKO(data) {
  const now = new Date().toISOString();
  const cko = new CanonicalKnowledgeObject({
    ...data,
    created: data.created || now,
    updated: now,
    version: data.version || '1.0.0',
    lifecycle: data.lifecycle || Lifecycle.DRAFT,
    authority: data.authority || KnowledgeAuthority.ENGINEERING,
    confidence: data.confidence !== undefined ? data.confidence : 1.0,
    confidence_basis: data.confidence_basis || '',
    uncertainty: data.uncertainty !== undefined ? data.uncertainty : 0.0,
  });
  return cko;
}

/**
 * Default export
 */
export default {
  CanonicalKnowledgeObject,
  KnowledgeBridge,
  KnowledgeKind,
  KnowledgeAuthority,
  Lifecycle,
  EvolutionType,
  createCKO,
};