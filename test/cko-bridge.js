/**
 * CKO Bridge Tests
 *
 * Tests for the JS ↔ Python Canonical Knowledge Object Bridge
 * Validates CKO creation, confidence/uncertainty, and bridge operations
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  CanonicalKnowledgeObject,
  KnowledgeBridge,
  KnowledgeKind,
  KnowledgeAuthority,
  Lifecycle,
  EvolutionType,
  createCKO,
  validateConfidence,
  effectiveConfidence,
} from '../lib/cko-bridge.js';

describe('CanonicalKnowledgeObject', () => {
  const minimalCKOData = {
    cko_id: 'test-cko-001',
    kind: KnowledgeKind.FACT,
    title: 'Test Fact',
    statement: 'This is a test fact',
    universe: 'test',
    authority: KnowledgeAuthority.ENGINEERING,
    owner: 'test-owner',
    lifecycle: Lifecycle.DRAFT,
    version: '1.0.0',
  };

  it('creates a CKO with required fields', () => {
    const cko = new CanonicalKnowledgeObject(minimalCKOData);

    expect(cko.cko_id).toBe('test-cko-001');
    expect(cko.kind).toBe(KnowledgeKind.FACT);
    expect(cko.title).toBe('Test Fact');
    expect(cko.statement).toBe('This is a test fact');
    expect(cko.universe).toBe('test');
    expect(cko.authority).toBe(KnowledgeAuthority.ENGINEERING);
    expect(cko.owner).toBe('test-owner');
    expect(cko.lifecycle).toBe(Lifecycle.DRAFT);
    expect(cko.version).toBe('1.0.0');
  });

  it('defaults confidence to 1.0 and uncertainty to 0.0', () => {
    const cko = new CanonicalKnowledgeObject(minimalCKOData);

    expect(cko.confidence).toBe(1.0);
    expect(cko.uncertainty).toBe(0.0);
    expect(cko.confidence_basis).toBe('');
  });

  it('accepts custom confidence and uncertainty', () => {
    const data = {
      ...minimalCKOData,
      confidence: 0.85,
      confidence_basis: 'Peer reviewed',
      uncertainty: 0.1,
    };
    const cko = new CanonicalKnowledgeObject(data);

    expect(cko.confidence).toBe(0.85);
    expect(cko.confidence_basis).toBe('Peer reviewed');
    expect(cko.uncertainty).toBe(0.1);
  });

  it('serializes to JSON correctly', () => {
    const cko = new CanonicalKnowledgeObject(minimalCKOData);
    const json = cko.toJSON();

    expect(json.cko_id).toBe('test-cko-001');
    expect(json.confidence).toBe(1.0);
    expect(json.uncertainty).toBe(0.0);
    expect(json.kind).toBe(KnowledgeKind.FACT);
  });

  it('deserializes from JSON correctly', () => {
    const cko = new CanonicalKnowledgeObject(minimalCKOData);
    const json = cko.toJSON();
    const restored = CanonicalKnowledgeObject.fromJSON(json);

    expect(restored.cko_id).toBe(cko.cko_id);
    expect(restored.confidence).toBe(cko.confidence);
    expect(restored.uncertainty).toBe(cko.uncertainty);
  });

  it('reports isActive correctly', () => {
    const draftCko = new CanonicalKnowledgeObject({ ...minimalCKOData, lifecycle: Lifecycle.DRAFT });
    const ratifiedCko = new CanonicalKnowledgeObject({ ...minimalCKOData, lifecycle: Lifecycle.RATIFIED });
    const operationalCko = new CanonicalKnowledgeObject({ ...minimalCKOData, lifecycle: Lifecycle.OPERATIONAL });
    const deprecatedCko = new CanonicalKnowledgeObject({ ...minimalCKOData, lifecycle: Lifecycle.DEPRECATED });

    expect(draftCko.isActive()).toBe(false);
    expect(ratifiedCko.isActive()).toBe(true);
    expect(operationalCko.isActive()).toBe(true);
    expect(deprecatedCko.isActive()).toBe(false);
  });
});

describe('Confidence/Uncertainty Validation (KA.1)', () => {
  it('validates confidence in range [0, 1]', () => {
    const validCko = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      confidence: 0.5,
    });
    expect(validCko.confidence).toBe(0.5);

    const validCko2 = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      confidence: 0.0,
    });
    expect(validCko2.confidence).toBe(0.0);

    const validCko3 = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      confidence: 1.0,
    });
    expect(validCko3.confidence).toBe(1.0);
  });

  it('validates uncertainty in range [0, 1]', () => {
    const validCko = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      uncertainty: 0.3,
    });
    expect(validCko.uncertainty).toBe(0.3);
  });

  it('calculates effective confidence correctly', () => {
    const cko1 = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      confidence: 0.9,
      uncertainty: 0.1,
    });
    expect(effectiveConfidence(cko1)).toBe(0.8);

    const cko2 = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      confidence: 0.5,
      uncertainty: 0.6,
    });
    // confidence - uncertainty = -0.1, clamped to 0
    expect(effectiveConfidence(cko2)).toBe(0);

    const cko3 = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      confidence: 1.0,
      uncertainty: 0.0,
    });
    expect(effectiveConfidence(cko3)).toBe(1.0);
  });

  it('validates confidence + uncertainty <= 1', () => {
    const cko = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      confidence: 0.7,
      uncertainty: 0.4,  // sum = 1.1 > 1.0
    });

    const validation = validateConfidence(cko);
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain('confidence + uncertainty must not exceed 1');
  });
});

describe('createCKO factory', () => {
  it('creates CKO with defaults', () => {
    const cko = createCKO({
      cko_id: 'factory-001',
      kind: KnowledgeKind.RULE,
      title: 'Factory Rule',
      statement: 'Created via factory',
      universe: 'test',
      owner: 'factory',
    });

    expect(cko.cko_id).toBe('factory-001');
    expect(cko.kind).toBe(KnowledgeKind.RULE);
    expect(cko.lifecycle).toBe(Lifecycle.DRAFT);
    expect(cko.authority).toBe(KnowledgeAuthority.ENGINEERING);
    expect(cko.version).toBe('1.0.0');
    expect(cko.confidence).toBe(1.0);
    expect(cko.uncertainty).toBe(0.0);
  });

  it('allows overriding defaults', () => {
    const cko = createCKO({
      cko_id: 'factory-002',
      kind: KnowledgeKind.PRINCIPLE,
      title: 'Custom Principle',
      statement: 'With custom values',
      universe: 'custom',
      owner: 'custom-owner',
      lifecycle: Lifecycle.RATIFIED,
      authority: KnowledgeAuthority.ARCHITECTURAL,
      version: '2.0.0',
      confidence: 0.95,
      confidence_basis: 'Architectural review',
      uncertainty: 0.02,
    });

    expect(cko.lifecycle).toBe(Lifecycle.RATIFIED);
    expect(cko.authority).toBe(KnowledgeAuthority.ARCHITECTURAL);
    expect(cko.version).toBe('2.0.0');
    expect(cko.confidence).toBe(0.95);
    expect(cko.confidence_basis).toBe('Architectural review');
    expect(cko.uncertainty).toBe(0.02);
  });
});

describe('KnowledgeKind enum', () => {
  it('contains all required kinds', () => {
    expect(KnowledgeKind.FACT).toBe('fact');
    expect(KnowledgeKind.DECISION).toBe('decision');
    expect(KnowledgeKind.PRINCIPLE).toBe('principle');
    expect(KnowledgeKind.RULE).toBe('rule');
    expect(KnowledgeKind.CONSTRAINT).toBe('constraint');
    expect(KnowledgeKind.POLICY).toBe('policy');
    expect(KnowledgeKind.PATTERN).toBe('pattern');
    expect(KnowledgeKind.CONVENTION).toBe('convention');
    expect(KnowledgeKind.STANDARD).toBe('standard');
    expect(KnowledgeKind.EVIDENCE).toBe('evidence');
    expect(KnowledgeKind.RATIONALE).toBe('rationale');
    expect(KnowledgeKind.EXCEPTION).toBe('exception');
    expect(KnowledgeKind.GUIDELINE).toBe('guideline');
    expect(KnowledgeKind.BEST_PRACTICE).toBe('best-practice');
    expect(KnowledgeKind.ANTI_PATTERN).toBe('anti-pattern');
    expect(KnowledgeKind.EXAMPLE).toBe('example');
    expect(KnowledgeKind.REFERENCE).toBe('reference');
    expect(KnowledgeKind.LAW).toBe('law');
  });
});

describe('KnowledgeAuthority enum', () => {
  it('contains all required authorities in order', () => {
    expect(KnowledgeAuthority.CONSTITUTIONAL).toBe('constitutional');
    expect(KnowledgeAuthority.ARCHITECTURAL).toBe('architectural');
    expect(KnowledgeAuthority.ENGINEERING).toBe('engineering');
    expect(KnowledgeAuthority.ADVISORY).toBe('advisory');
  });
});

describe('Lifecycle enum', () => {
  it('contains all required lifecycle stages', () => {
    expect(Lifecycle.DRAFT).toBe('draft');
    expect(Lifecycle.REVIEW).toBe('review');
    expect(Lifecycle.APPROVED).toBe('approved');
    expect(Lifecycle.RATIFIED).toBe('ratified');
    expect(Lifecycle.IMPLEMENTED).toBe('implemented');
    expect(Lifecycle.OPERATIONAL).toBe('operational');
    expect(Lifecycle.DEPRECATED).toBe('deprecated');
    expect(Lifecycle.SUPERSEDED).toBe('superseded');
    expect(Lifecycle.ARCHIVED).toBe('archived');
    expect(Lifecycle.HISTORICAL).toBe('historical');
  });
});

describe('EvolutionType enum', () => {
  it('contains all required evolution types', () => {
    expect(EvolutionType.AMENDMENT).toBe('amendment');
    expect(EvolutionType.SUPERSESSION).toBe('supersession');
    expect(EvolutionType.DEPRECATION).toBe('depreciation');
    expect(EvolutionType.CORRECTION).toBe('correction');
    expect(EvolutionType.EXPANSION).toBe('expansion');
    expect(EvolutionType.CONTRACTION).toBe('contraction');
    expect(EvolutionType.RECLASSIFICATION).toBe('reclassification');
    expect(EvolutionType.MERGER).toBe('merger');
    expect(EvolutionType.SPLIT).toBe('split');
    expect(EvolutionType.REVOCATION).toBe('revocation');
  });
});

describe('KnowledgeBridge', () => {
  let bridge;

  beforeAll(() => {
    bridge = new KnowledgeBridge();
  });

  it('instantiates without errors', () => {
    expect(bridge).toBeInstanceOf(KnowledgeBridge);
    expect(bridge.storeDir).toBeNull();
  });

  it('accepts storeDir option', () => {
    const customBridge = new KnowledgeBridge({ storeDir: '/custom/path' });
    expect(customBridge.storeDir).toBe('/custom/path');
  });

  // Note: Integration tests with Python CLI would require the engine to be available
  // These are unit tests for the JS bridge logic only
});

describe('CKO with complex link topology', () => {
  it('handles all link types', () => {
    const cko = new CanonicalKnowledgeObject({
      ...minimalCKOData,
      parent: 'parent-cko',
      children: ['child-1', 'child-2'],
      dependencies: ['dep-1', 'dep-2'],
      consumers: ['consumer-1'],
      supersedes: ['old-cko-1'],
      superseded_by: 'new-cko-1',
      conflicts_with: ['conflict-1'],
      knowledge_links: ['knowledge-1'],
      decision_links: ['decision-1'],
      documentation_links: ['doc-1'],
      evidence: ['evidence-1'],
    });

    expect(cko.parent).toBe('parent-cko');
    expect(cko.children).toEqual(['child-1', 'child-2']);
    expect(cko.dependencies).toEqual(['dep-1', 'dep-2']);
    expect(cko.consumers).toEqual(['consumer-1']);
    expect(cko.supersedes).toEqual(['old-cko-1']);
    expect(cko.superseded_by).toBe('new-cko-1');
    expect(cko.conflicts_with).toEqual(['conflict-1']);
    expect(cko.knowledge_links).toEqual(['knowledge-1']);
    expect(cko.decision_links).toEqual(['decision-1']);
    expect(cko.documentation_links).toEqual(['doc-1']);
    expect(cko.evidence).toEqual(['evidence-1']);
  });
});

// Test data
const minimalCKOData = {
  cko_id: 'test-cko-001',
  kind: KnowledgeKind.FACT,
  title: 'Test Fact',
  statement: 'This is a test fact',
  universe: 'test',
  authority: KnowledgeAuthority.ENGINEERING,
  owner: 'test-owner',
  lifecycle: Lifecycle.DRAFT,
  version: '1.0.0',
};