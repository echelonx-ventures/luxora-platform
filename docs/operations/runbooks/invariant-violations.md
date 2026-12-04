# Runbook: Invariant Violations Detected

**Runbook ID**: RB-GOV-002
**Severity**: SEV-1/SEV-2
**Owner**: Governance Bridge

---

## 1. Symptom

Governance evaluation reports `total_violations > 0` or specific invariant failures in decision tree.

---

## 2. Detection

- Alert: `GovernanceViolationsDetected` (metrics.md)
- `evaluatePrinciples()` returns violations array
- Decision tree shows invariant nodes with `outcome: "fail"`

---

## 3. Triage

```bash
# Get detailed invariant results
node -e "
const bridge = require('./lib/governance-bridge.js');
const report = await bridge.evaluatePrinciples('repo-id');
report.principles.forEach(p => {
  if (!p.passed) {
    console.log('PRINCIPLE:', p.principle_id, p.name);
    Object.entries(p.invariant_results).forEach(([inv, passed]) => {
      if (!passed) console.log('  INVARIANT FAIL:', inv);
    });
  }
});
"
```

---

## 4. Invariant Reference & Resolution

### GP-01: Proof Before Execution

| Invariant | Statement | Resolution |
|-----------|-----------|------------|
| CEL-INV-02 | Every dependency reference shall resolve to a registered, canonical artifact | Register missing dependencies in `_registry/`. Check `declared_dependencies` in units. |
| CEL-INV-03 | The dependency graph shall be acyclic | Analyze dependency graph. Refactor to remove cycles. |
| CEL-INV-04 | The authority graph shall be acyclic | Check authority declarations. Ensure no circular authority. |
| CEL-INV-05 | The certification graph shall be acyclic | Verify certification chain. No circular certifications. |
| CEL-INV-06 | The ownership graph shall be acyclic | Check ownership declarations. No circular ownership. |
| CEL-INV-07 | No subject shall certify, validate, verify, or ratify itself | Remove self-referential certifications. Use independent authority. |
| CEL-INV-08 | Every subject shall be placeable in the canonical ontology | Register subject in appropriate domain. Check ontology placement. |
| CEL-INV-09 | Every subject shall have a valid placement in the type system | Ensure type declaration exists and is valid. |

### GP-02: Canonical Authority & Provenance

| Invariant | Statement | Resolution |
|-----------|-----------|------------|
| CEL-INV-01 | Every artifact shall declare canonical owner, authorities, dependencies, constraints, inputs, outputs, registrations, certifications, and traceability rules | Complete all required metadata fields in registry entry. |
| CEL-INV-12 | Every subject shall have a deterministic, content-addressed identifier | Ensure identifier minting via `(kind, namespace, natural_key)` per CXL-05. |

### GP-03: Reuse Before Creation

| Invariant | Statement | Resolution |
|-----------|-----------|------------|
| CEL-INV-10 | No two registered capabilities shall declare the same canonical capability | Merge duplicates or create bounded specialization with documentation. |
| CEL-INV-11 | No two registered owners shall declare the same canonical owner | Consolidate owner entries. Use delegation for shared ownership. |
| CEL-INV-18 | No artifact shall be hand-written where a canonical generator exists for its type | Use generator (UCOS-GEN-000001). Delete hand-written artifact. |

### GP-04: Configuration Over Code

| Invariant | Statement | Resolution |
|-----------|-----------|------------|
| CEL-INV-13 | No executable artifact shall contain literal values for domain concepts not derived from the canonical registry | Move literals to registry. Use `lib/registry.js` lookups. |
| CEL-INV-16 | No artifact shall encode business behavior in product-specific logic; all behavior shall be declared configuration | Externalize behavior to configuration. Use policy/rule engine. |

### GP-05: Registry Is The Licence To Exist

| Invariant | Statement | Resolution |
|-----------|-----------|------------|
| CEL-INV-19 | Every executable artifact shall be present in the canonical registry | Register artifact in `_registry/`. Ensure `registered: true`. |
| CEL-INV-20 | No domain or concept shall require code change to be added; all extensibility is by registration | Implement via registry configuration. No code deployment needed. |
| CEL-INV-21 | No artifact outside the adapter layer shall name a vendor, database, or driver | Move vendor references to adapter layer. Use abstract interfaces. |

---

## 5. Resolution Workflow

1. **Identify failed invariant(s)** from evaluation output
2. **Consult table above** for standard resolution
3. **Apply fix**:
   - Registry changes: RMP-001
   - Code changes: DEP-001 (with governance check)
   - Configuration: Update registry values
4. **Re-run evaluation** to verify fix
5. **Run full test suite** to ensure no regression

---

## 6. Verification

```bash
# Verify specific invariant now passes
node -e "
const bridge = require('./lib/governance-bridge.js');
const report = await bridge.evaluatePrinciples('repo-id');
const inv = report.principles.flatMap(p => 
  Object.entries(p.invariant_results).filter(([k,v]) => k === 'CEL-INV-XX' && !v)
);
console.log(inv.length === 0 ? 'PASS' : 'FAIL', inv);
"
```

---

## 7. Escalation

If violation cannot be resolved via standard patterns:
- Escalate to Constitutional Authority (for CEL-INV-XX interpretation)
- Engage domain owner (from `_registry/canonical-owners.json`)
- Consider bounded specialization (requires documentation and approval)