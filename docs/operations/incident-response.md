# UCOS Ω∞ Incident Response Playbook

**Document ID**: UCOS-OPS-003
**Version**: 1.0
**Status**: Active
**Owner**: Governance Bridge
**Registry**: _registry/canonical-owners.json

---

## 1. Purpose

Provides structured incident response procedures for the UCOS Ω∞ platform. All incidents follow the constitutional governance framework with fail-closed defaults.

---

## 2. Incident Classification

### 2.1 Severity Matrix

| Severity | Constitutional Impact | Service Impact | Response Time | Escalation |
|----------|----------------------|----------------|---------------|------------|
| **SEV-1** | Constitutional breach, governance pipeline failure, audit trail corruption, registry integrity loss | Complete platform outage, data loss, compliance violation | **15 minutes** | Governance Bridge + Constitutional Authority + Security + Domain Owner |
| **SEV-2** | Governance evaluation failing for specific domain, invariant violations detected | Major capability degraded, deployment blocked | **1 hour** | Governance Bridge + Domain Owner |
| **SEV-3** | Performance degradation, intermittent bridge errors, slow registry queries | Minor capability impacted, increased latency | **4 hours** | Domain Owner |
| **SEV-4** | Documentation gaps, cosmetic issues, non-functional improvements | No user impact | **24 hours** | Assigned owner |

### 2.2 Incident Types

| Type | Code | Examples |
|------|------|----------|
| Governance Failure | GOV | Pipeline returns NOT-GOVERNED, invariant violations, decision tree corruption |
| Registry Corruption | REG | Duplicate capabilities, hard-coding violations, missing metadata, schema drift |
| Bridge Failure | BRG | Python subprocess crashes, JSON parse errors, timeout spikes, spawn failures |
| Context Resolution | CTX | Precedence failures, unplaceable subjects, illegal subjects, calendar errors |
| Platform Outage | PLT | API errors, checkout failures, pricing miscalculation, inventory drift |
| Security Breach | SEC | Unauthorized registry mutation, audit trail tampering, credential compromise |
| Data Integrity | DAT | Content hash mismatches, audit trail verification failures, lost provenance |

---

## 3. Response Process

### 3.1 Detection (T+0 to T+5min)

**Automated Detection**:
- Prometheus alerts (see metrics.md)
- CI/CD pipeline failures
- Health check endpoints
- Audit trail integrity verification (runs every 5 min)

**Manual Detection**:
- User reports via support channel
- Engineer observation during deployment
- Audit review findings

**Immediate Actions**:
1. Acknowledge alert in incident channel
2. Assign Incident Commander (IC)
3. Classify severity and type
4. Start incident timeline document

### 3.2 Triage (T+5min to T+15min)

**Incident Commander Responsibilities**:
- Confirm severity classification
- Assemble response team per severity matrix
- Establish communication channel (war room)
- Notify stakeholders per escalation matrix

**Initial Assessment Checklist**:
- [ ] What is the user-facing impact?
- [ ] Is governance pipeline operational?
- [ ] Are audit trails intact?
- [ ] Is registry accessible and consistent?
- [ ] Are there active deployments blocked?
- [ ] What changed recently? (deployments, config, code)

### 3.3 Containment (T+15min to T+30min for SEV-1)

**SEV-1 Containment**:
1. **Freeze Affected Repository**
   ```bash
   # Architecture freeze via governance
   node -e "
   const bridge = require('./lib/governance-bridge.js');
   await bridge.createAuditTrail('affected-repo', [{
     action: 'freeze_requested',
     actor: 'incident-response',
     subject: 'repository:affected-repo',
     outcome: 'pass',
     severity: 'critical',
     description: 'SEV-1 incident containment freeze',
     evidence_refs: ['incident-<id>'],
     metadata: { incident_id: '<id>', reason: 'constitutional-breach' }
   }]);
   "
   ```

2. **Disable Violating Capabilities**
   - Mark capabilities as `registered: false` in registry
   - Deploy configuration-only disable (GP-04)

3. **Preserve Evidence**
   - Snapshot current audit trails
   - Export governance decision trees
   - Capture registry state (`git stash` or copy)

4. **Stop the Bleeding**
   - Rollback recent deployment if causal
   - Scale bridge workers if resource exhaustion
   - Restart Python engine if subprocess leaks

**SEV-2 Containment**:
1. Block deployments for affected domain
2. Run governance evaluation to identify blocking reasons
3. Document invariant violations

**SEV-3/4 Containment**:
1. Apply workaround if available
2. Schedule fix in next sprint

### 3.4 Investigation (Parallel with Containment)

**Root Cause Analysis Methods**:

1. **Governance Decision Tree Analysis**
   ```bash
   # Get decision tree for failed governance
   node -e "
   const bridge = require('./lib/governance-bridge.js');
   const tree = await bridge.buildDecisionTree('repo-id');
   console.log(JSON.stringify(tree, null, 2));
   " | jq '.root | .. | select(.outcome=="fail")'
   ```

2. **Audit Trail Query**
   ```bash
   # Query audit store for relevant events
   python -c "
   from engine.governance.audit import get_audit_store
   store = get_audit_store()
   records = store.query('repo-id', action='principle_evaluated', outcome='fail')
   for r in records: print(r.timestamp, r.subject, r.description)
   "
   ```

3. **Registry Integrity Check**
   ```bash
   # Run domain-map test
   npm run domain-map
   # Run hard-coding ratchet
   npm run hard-coding
   ```

4. **Bridge Health Check**
   ```bash
   # Test all bridge functions
   node test/governance-bridge.test.js
   ```

**Evidence Collection**:
- Governance reports (content-addressed, immutable)
- Decision trees (with tree_sha256 for verification)
- Audit trails (with trail_sha256 for verification)
- Registry snapshots (git commit hash)
- Bridge logs (stdout/stderr from subprocess)
- Platform metrics (Prometheus export)

### 3.5 Remediation

**Remediation Patterns by Type**:

| Type | Remediation | Validation |
|------|-------------|------------|
| GOV | Fix invariant violation → Re-run pipeline | `governRepository()` returns GOVERNED |
| REG | Correct registry entry → git commit | `domain-map` passes, `hard-coding` passes |
| BRG | Fix Python engine bug / increase timeout | Bridge tests pass, spawn time < 1s |
| CTX | Fix context precedence / add missing domain | Context resolution returns valid values |
| PLT | Rollback deployment / fix code | API health checks pass, tests green |
| SEC | Rotate credentials / audit access / freeze | Security audit clean, no unauthorized access |
| DAT | Rebuild from content-addressed store | `verifyIntegrity()` returns true |

**Remediation Steps**:
1. Develop fix in isolated branch
2. Run full test suite (`npm test`)
3. Run governance pipeline on fix
4. Peer review (constitutional authority for GOV/SEC)
5. Deploy via DEP-001 (with governance check)
6. Verify remediation with synthetic transaction

### 3.6 Recovery

**Recovery Validation Checklist**:
- [ ] Governance pipeline returns GOVERNED for affected repos
- [ ] All invariant violations resolved
- [ ] Audit trail integrity verified
- [ ] Registry domain-map test passes (70 domains, 0 failures)
- [ ] Hard-coding ratchet passes (0 violations)
- [ ] Bridge all functions operational
- [ ] Platform health checks green
- [ ] Metrics within SLO targets
- [ ] No regression in related domains

**Gradual Rollback of Containment**:
1. Re-enable capabilities (registry `registered: true`)
2. Lift architecture freeze (audit trail record)
3. Resume deployments
4. Monitor for 30 min at elevated alerting

### 3.7 Closure

**Post-Incident Review (within 5 business days)**:
- Timeline reconstruction
- Root cause identification (5 Whys)
- Impact assessment
- Action items with owners and due dates

**Required Documentation Updates**:
- [ ] Update relevant runbook
- [ ] Update procedures if systemic gap found
- [ ] Update metrics/alerts if detection gap
- [ ] Update architecture docs if design flaw
- [ ] Record in incident database

**Metrics to Track**:
- MTTR (Mean Time To Recovery) by severity
- MTTA (Mean Time To Acknowledge)
- Incident frequency by type
- Recurrence rate (same root cause within 90 days)

---

## 4. Communication Plan

### 4.1 Internal Communication

| Audience | Channel | SEV-1 | SEV-2 | SEV-3 | SEV-4 |
|----------|---------|-------|-------|-------|-------|
| Response Team | War room (Slack/Teams) | Immediate | Immediate | Within 1hr | Next business day |
| Engineering Lead | Direct message | Immediate | Within 15min | Within 2hr | Next business day |
| Constitutional Authority | Direct message | Immediate | Within 30min | N/A | N/A |
| Security Team | Direct message | Immediate | If security-related | If security-related | N/A |
| All Engineers | #incidents channel | Within 30min | Within 1hr | End of day | Weekly summary |
| Product/Business | Email + Slack | Within 1hr | Within 2hr | Next business day | Monthly report |

### 4.2 External Communication

| Audience | Trigger | Channel | Template |
|----------|---------|---------|----------|
| Customers | SEV-1 affecting service | Status page + email | "We're investigating..." |
| Partners | SEV-1/2 affecting integration | Direct email | "Platform incident..." |
| Regulators | Compliance breach (SEC) | Legal channel | Per regulatory requirement |

**Status Page Updates**:
- Every 15 min for SEV-1
- Every 30 min for SEV-2
- Every 2 hours for SEV-3
- Final update on resolution

---

## 5. Runbook References

| Scenario | Runbook |
|----------|---------|
| Governance pipeline NOT-GOVERNED | `runbooks/governance-not-governed.md` |
| Invariant violations detected | `runbooks/invariant-violations.md` |
| Audit trail integrity failure | `runbooks/audit-trail-corruption.md` |
| Registry duplicate capabilities | `runbooks/duplicate-capabilities.md` |
| Hard-coding violation in code | `runbooks/hard-coding-violation.md` |
| Bridge subprocess timeout | `runbooks/bridge-timeout.md` |
| Bridge JSON parse error | `runbooks/bridge-parse-error.md` |
| Context resolution failure | `runbooks/context-resolution-failure.md` |
| Platform API 5xx spike | `runbooks/api-5xx-spike.md` |
| Checkout failure spike | `runbooks/checkout-failures.md` |
| Security: unauthorized registry change | `runbooks/unauthorized-registry-change.md` |
| Disaster recovery | `runbooks/disaster-recovery.md` |

---

## 6. Escalation Contacts

| Role | Primary | Backup | Domain |
|------|---------|--------|--------|
| Incident Commander (Rotation) | On-call Eng 1 | On-call Eng 2 | All |
| Governance Bridge Owner | [Owner] | [Backup] | Governance |
| Constitutional Authority | [Owner] | [Backup] | Constitution |
| Registry Owner | [Owner] | [Backup] | Registry |
| Security Lead | [Owner] | [Backup] | Security |
| Platform Lead | [Owner] | [Backup] | Commerce |
| Context Architecture Lead | [Owner] | [Backup] | Context |

---

## 7. Tools & Access

### 7.1 Required Access for Response Team
- GitHub: Read/Write to repo, Actions, Deployments
- Production: Read-only (kubectl get, logs)
- Staging: Read/Write (kubectl apply, rollback)
- Monitoring: Grafana/Prometheus read, alert silencing
- Audit Store: Read access
- Registry: Git access

### 7.2 Key Commands
```bash
# Governance evaluation
node -e "require('./lib/governance-bridge.js').evaluatePrinciples('repo')"

# Full pipeline
node -e "require('./lib/governance-bridge.js').governRepository('repo', 'epic', units, facts)"

# Audit trail query
python -c "from engine.governance.audit import get_audit_store; print(get_audit_store().export_report('repo'))"

# Registry validation
npm run domain-map && npm run hard-coding

# Bridge health
node test/governance-bridge.test.js

# Python engine direct
cd related/ucos-consolidation && python engine/governance/cli.py evaluate repo
```

---

## 8. Version History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-02 | Governance Bridge | Initial version |

---

## 9. Related Documents

- [Operational Procedures](procedures.md)
- [Operational Metrics](metrics.md)
- [Operational Runbooks](runbooks/)
- [Operational SLAs](sla.md)
- [Governance Engine](../governance/)