# Runbook: Disaster Recovery

**Runbook ID**: RB-OPS-001
**Severity**: SEV-1
**Owner**: Governance Bridge + Operations

---

## 1. Scenario

Catastrophic failure requiring full platform recovery:
- Data center loss
- Complete registry corruption
- Audit trail store destruction
- Constitutional breach requiring full reset

---

## 2. Recovery Time Objectives (RTO)

| Component | RTO | RPO |
|-----------|-----|-----|
| Registry (git) | 15 min | 0 (git history) |
| Governance Engine | 30 min | 0 (deterministic rebuild) |
| Audit Trails | 1 hour | 0 (append-only, content-addressed) |
| Platform Services | 2 hours | 1 hour (DB backup) |
| Full Platform | 4 hours | 1 hour |

---

## 3. Recovery Procedure

### 3.1 Phase 1: Infrastructure (0-30 min)

1. **Provision Clean Environment**
   ```bash
   # New Kubernetes cluster / VMs
   # Install: Node 24, Python 3.15, Git
   ```

2. **Clone Repository**
   ```bash
   git clone https://github.com/echelonx-ventures/luxora.git
   cd luxora
   git checkout wip/local-worktree-2026-11-03  # or known-good tag
   ```

3. **Verify Repository Integrity**
   ```bash
   git fsck --full
   npm ci
   cd related/ucos-consolidation && pip install -e .
   ```

### 3.2 Phase 2: Registry Recovery (15-45 min)

1. **Verify Registry Files**
   ```bash
   # Registry is in git - should be intact
   npm run domain-map  # Must pass: 70 domains, 0 failures
   npm run hard-coding # Must pass: 0 violations
   npm run registry:validate
   ```

2. **If Registry Corrupted**
   ```bash
   # Restore from known-good commit
   git log --oneline -20 _registry/
   git restore -s <commit-hash> _registry/
   # Re-run validation
   ```

### 3.3 Phase 3: Governance Engine Recovery (30-60 min)

1. **Verify Python Engine**
   ```bash
   cd related/ucos-consolidation
   python engine/governance/cli.py export-docs
   python engine/governance/cli.py evaluate test-repo
   ```

2. **Verify Bridge**
   ```bash
   node test/governance-bridge.test.js
   ```

3. **Rebuild Governance State** (if needed)
   - Governance reports are deterministic - re-run pipeline on each repo
   - No stored state to recover except audit trails

### 3.4 Phase 4: Audit Trail Recovery (45-90 min)

1. **Verify Audit Store**
   ```bash
   # If using persistent store (DB/S3)
   # Restore from backup
   # Verify integrity of each trail
   python -c "
   from engine.governance.audit import get_audit_store
   store = get_audit_store()
   for repo in store.list_repositories():
     trail = store.get(repo)
     if not trail.verify_integrity():
       print('CORRUPT:', repo)
   "
   ```

2. **If Audit Store Lost**
   - Audit trails are content-addressed
   - Re-generate from governance decision trees (which are deterministic)
   - Gap: real-time events between last governance eval and disaster
   - Acceptable per RPO (governance eval runs on every deployment)

### 3.5 Phase 5: Platform Services (60-120 min)

1. **Database Restore**
   ```bash
   # Restore from latest backup (RPO: 1 hour)
   # Run migrations
   npm run db:migrate
   ```

2. **Configuration**
   ```bash
   # Environment variables from secret manager
   # Verify all registry-dependent config resolves
   ```

3. **Deploy Services**
   ```bash
   # Standard deployment with governance check
   npm run deploy:staging
   # Verify health endpoints
   ```

### 3.6 Phase 6: Full Validation (120-240 min)

```bash
# 1. All tests
npm run test

# 2. Governance gates
npm run audit-gate
npm run domain-map
npm run hard-coding

# 3. End-to-end governance
node -e "
const bridge = require('./lib/governance-bridge.js');
const result = await bridge.governRepository('prod', 'recovery-epoch', units, facts);
if (!result.governed) process.exit(1);
"

# 4. Smoke tests
npm run test:smoke

# 5. Metrics baseline
# Compare current metrics to pre-disaster baseline
```

---

## 4. Backup Locations

| Artifact | Primary | Secondary | Tertiary |
|----------|---------|-----------|----------|
| Git Repository | GitHub (echelonx-ventures) | Local mirror | Bundle file |
| Audit Trails | Append-only store (S3/GCS) | Cross-region replica | Content-addressed chunks |
| Database | Automated snapshots (1h) | Point-in-time recovery | Cross-region |
| Configuration | Secret Manager | GitOps repo | Encrypted backup |
| Container Images | Registry (GHCR) | Mirror registry | Signed attestations |

---

## 5. Validation Checklist

- [ ] Git repository clone verified (`git fsck`)
- [ ] Registry domain-map passes (70 domains)
- [ ] Registry hard-coding passes (0 violations)
- [ ] Python engine CLI responds
- [ ] Bridge all functions operational
- [ ] Audit store integrity verified
- [ ] Database restored and migrated
- [ ] Services deployed and healthy
- [ ] Governance pipeline GOVERNED for prod
- [ ] Smoke tests pass
- [ ] Metrics within baseline
- [ ] DNS/certificates valid
- [ ] Monitoring/alerting active

---

## 6. Communication

| Time | Audience | Message |
|------|----------|---------|
| T+0 | Response team | "Disaster recovery initiated" |
| T+30 | Engineering lead | "Infrastructure provisioned, registry verified" |
| T+60 | Constitutional Authority | "Governance engine operational" |
| T+120 | All engineers | "Platform services restoring" |
| T+240 | Customers | "Service restored" (via status page) |
| T+24h | All stakeholders | "Post-recovery report" |

---

## 7. Quarterly Drill

**Schedule**: First Monday of each quarter, 10:00 UTC

**Procedure**:
1. Spin up isolated recovery environment
2. Execute Phase 1-6 against synthetic disaster
3. Measure actual RTO/RPO
4. Document gaps
5. Update this runbook

**Success Criteria**: Full recovery < 4 hours, zero data loss

---

## 8. Escalation

If any phase exceeds 2x RTO:
- Escalate to Platform Lead
- Engage cloud provider support
- Consider manual workarounds
- Document deviation for post-mortem