# Runbook: Bridge Subprocess Timeout

**Runbook ID**: RB-BRG-001
**Severity**: SEV-2/SEV-3
**Owner**: Governance Bridge

---

## 1. Symptom

Bridge operations timeout (default 30s). Error: `Governance command failed: timeout` or subprocess killed.

---

## 2. Detection

- Alert: `BridgeTimeoutRate` (metrics.md)
- Bridge function calls hang then reject with timeout
- Python engine subprocess exceeds `GOVERNANCE_TIMEOUT` (default 30000ms)

---

## 3. Triage

```bash
# Check current timeout config
node -e "
const bridge = require('./lib/governance-bridge.js');
console.log(bridge.loadConfig());
"

# Test individual commands to isolate slow one
node -e "
const bridge = require('./lib/governance-bridge.js');
const start = Date.now();
await bridge.evaluatePrinciples('test-repo');
console.log('evaluatePrinciples:', Date.now() - start, 'ms');
"

node -e "
const bridge = require('./lib/governance-bridge.js');
const start = Date.now();
await bridge.buildDecisionTree('test-repo');
console.log('buildDecisionTree:', Date.now() - start, 'ms');
"
```

---

## 4. Common Causes & Fixes

| Cause | Diagnosis | Fix |
|-------|-----------|-----|
| Python engine cold start | First call after idle > 5s | Increase timeout or keep warm |
| Large registry scan | `evaluatePrinciples` scans all domains | Optimize invariant checkers |
| Complex decision tree | Many invariants + deep tree | Accept slower but correct |
| Subprocess leak | Multiple bridge calls without cleanup | Check `proc.on('close')` handling |
| Resource starvation | CPU/memory pressure on host | Scale resources or add workers |
| JSON serialization | Large input/output payloads | Stream JSON instead of buffer |

---

## 5. Resolution Steps

### 5.1 Quick Fix: Increase Timeout
```bash
# Environment variable (immediate)
export GOVERNANCE_TIMEOUT=60000  # 60 seconds

# Or in code
bridge.loadConfig().timeout = 60000;
```

### 5.2 Diagnostic: Profile Python Engine
```bash
cd related/ucos-consolidation
python -m cProfile -o profile.stats engine/governance/cli.py evaluate test-repo
python -c "import pstats; p = pstats.Stats('profile.stats'); p.sort_stats('cumulative').print_stats(20)"
```

### 5.3 Structural Fix: Worker Pool
```javascript
// In lib/governance-bridge.js - add connection pooling
const { Worker } = require('worker_threads');
// Or use a queue with persistent Python processes
```

### 5.4 Optimization: Cache Registry Lookups
```javascript
// Add Redis/memory cache for invariant checkers
const cache = new Map();
function cachedChecker(invariantId) {
  if (cache.has(invariantId)) return cache.get(invariantId);
  const result = actualChecker(invariantId);
  cache.set(invariantId, result);
  return result;
}
```

---

## 6. Verification

```bash
# Run bridge test suite
node test/governance-bridge.test.js

# Verify all commands complete within timeout
node -e "
const bridge = require('./lib/governance-bridge.js');
const tests = [
  () => bridge.evaluatePrinciples('test-repo'),
  () => bridge.buildDecisionTree('test-repo'),
  () => bridge.createAuditTrail('test-repo', [{...}]),
  () => bridge.verifyIntegrity(tree, 'decision-tree'),
];
for (const test of tests) {
  const start = Date.now();
  await test();
  console.log(test.name, Date.now() - start, 'ms');
}
"
```

---

## 7. Monitoring

- Track `bridge.spawn.duration_ms` histogram
- Alert on `bridge.timeout.rate > 0.1%`
- Correlate with Python engine CPU/memory

---

## 8. Escalation

If timeout persists after optimization:
- Engage Python engine team
- Consider architectural change (persistent process, gRPC)
- Escalate to Platform Lead