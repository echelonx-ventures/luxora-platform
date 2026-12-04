# Runbook: Governance Pipeline Returns NOT-GOVERNED

**Runbook ID**: RB-GOV-001
**Severity**: SEV-1/SEV-2
**Owner**: Governance Bridge

---

## 1. Symptom

Governance pipeline evaluation returns `governed: false` with blocking reasons. Deployments blocked. Architecture freeze may be triggered.

---

## 2. Detection

- Alert: `GovernancePipelineFailed` (metrics.md)
- CI/CD pipeline failure on governance gate
- Manual `governRepository()` call returns NOT-GOVERNED

---

## 3. Triage (First 15 min)

```bash
# 1. Get full governance report
node -e "
const bridge = require('./lib/governance-bridge.js');
const result = await bridge.governRepository('repo-id', 'epic-id', units, facts);
console.log(JSON.stringify(result, null, 2));
"

# 2. Get decision tree for detailed failures
node -e "
const bridge = require('./lib/governance-bridge.js');
const tree = await bridge.buildDecisionTree('repo-id');
console.log(JSON.stringify(tree, null, 2));
" | jq '.root | .. | select(.outcome=="fail") | {node_id, name, outcome, description, metadata}'

# 3. Check which principles failed
# Look for principles_passed < 5 in governance report
```

---

## 4. Common Root Causes & Fixes

### 4.1 Validation Stage Failures (validation_passed: false)

| Invariant | Typical Cause | Fix |
|-----------|---------------|-----|
| CEL-INV-02 | Unknown referent (dependency not in registry) | Register missing dependency via RMP-001 |
| CEL-INV-03 | Dependency cycle detected | Refactor dependency graph |
| CEL-INV-13 | Hard-coded literal in code | Move to registry configuration |
| CEL-INV-19 | Executable not registered | Register in `_registry/` |

### 4.2 Certification Stage Failures (certification_passed: false)

| Cause | Fix |
|-------|-----|
| Validation evidence not certified | Ensure validation passed first |
| Certification criteria not met | Check `certification_criteria` in pipeline |
| Ledger append failed | Check certification ledger health |

### 4.3 Acceptance Stage Failures (acceptance_passed: false)

| Gate | Typical Cause | Fix |
|------|---------------|-----|
| validation-passed | Upstream validation failed | Fix validation first |
| certification-passed | Upstream certification failed | Fix certification first |
| constitution-discovery | Missing constitutional registration | Register in constitution domain |
| context-assimilation | Context resolution incomplete | Complete context domains |
| coverage-complete | Test coverage below threshold | Increase test coverage |
| repository-discovery | Repository not fully assimilated | Run discovery assimilation |
| traceability-complete | Missing traceability links | Add traceability to units |

---

## 5. Resolution Steps

1. **Identify blocking reasons** from `blocking_reasons` array
2. **Map to invariant/gate** using decision tree
3. **Apply fix** per table above
4. **Re-run governance pipeline**
5. **Verify GOVERNED** before proceeding

---

## 6. Escalation

If unable to resolve in 30 min (SEV-1) or 2 hours (SEV-2):
- Escalate to Constitutional Authority
- Engage Governance Bridge owner
- Consider architecture freeze override (requires Constitutional Authority approval)

---

## 7. Post-Resolution

- Update this runbook if new failure mode discovered
- Add regression test if applicable
- Document in incident timeline