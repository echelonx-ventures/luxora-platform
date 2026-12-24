# Disaster Recovery Runbook

**Project:** LUXORA Platform  
**Classification:** Internal — Operations Team  
**Version:** 1.0  
**Last Updated:** 2026-12-09

---

## 📋 Overview

This runbook documents the Disaster Recovery (DR) procedures for the LUXORA Platform, covering:
- Point-in-Time Recovery (PITR) for PostgreSQL
- Cross-region replication failover
- Automated failover with Patroni/RDS/Aurora
- Backup verification and testing
- Keyring backup and recovery (Shamir's Secret Sharing)

**RPO Target:** < 1 minute (async replication)  
**RTO Target:** < 15 minutes (automated failover + DNS swap)

---

## 🏗️ Architecture

```
┌─────────────────┐     Logical Replication      ┌─────────────────┐
│   Primary DB    │ ─────────────────────────────► │   Replica DB    │
│  (us-east-1)    │     WAL Archive to S3/GCS     │  (eu-west-1)    │
└─────────────────┘                                 └─────────────────┘
        │                                                  │
        │ pg_dump / pg_basebackup                          │ pg_dump / pg_basebackup
        ▼                                                  ▼
┌─────────────────┐                                 ┌─────────────────┐
│   S3/GCS Bucket │                                 │   S3/GCS Bucket │
│  (wal archive)  │                                 │  (base backup)  │
└─────────────────┘                                 └─────────────────┘
```

---

## 📁 Scripts Reference

| Script | Purpose | Key Commands |
|--------|---------|--------------|
| `scripts/setup-pitr.js` | Configure PITR, create base backups | `configure`, `base-backup`, `verify-backup`, `cleanup`, `recovery-config`, `setup-all` |
| `scripts/setup-logical-replication.js` | Setup logical replication | `setup-primary`, `setup-replica`, `verify-primary`, `verify-replica`, `remove-primary`, `remove-replica`, `setup-all` |
| `scripts/monitor-replica-lag.js` | Monitor replica lag | `check-primary`, `check-replica`, `metrics`, `monitor` |
| `scripts/pitr-restore.js` | Restore to point in time | `--target-time`, `--target-lsn`, `--restore-point`, `--restore-dir`, `--list-backups`, `--verify`, `--dry-run` |
| `scripts/verify-backup.js` | Verify backups | `--backup`, `--latest`, `--all`, `--staging-dsn`, `--verify-only`, `--test-restore`, `--report` |
| `scripts/auto-failover.js` | Automated failover | `check`, `failover`, `promote-replica`, `status`, `monitor` |
| `scripts/keyring-backup.js` | Shamir key splitting | `split`, `combine`, `rotate`, `verify` |
| `scripts/backup.js` | Consistent backup | `--dir`, `--keep`, `--upload` |
| `scripts/restore.js` | Restore backup | `<backup-dir>`, `--yes`, `--keys`, `--force` |

---

## 🔧 Prerequisites

### Environment Variables

```bash
# Database
export PRIMARY_DATABASE_URL="postgresql://user:pass@primary:5432/luxora"
export REPLICA_DATABASE_URL="postgresql://user:pass@replica:5432/luxora"
export DATABASE_URL="postgresql://user:pass@primary:5432/luxora"

# Logical replication: the role the replica signs in to the primary as
export REPLICA_USER="replicator"
export REPLICA_PASS="<secret>"

# PITR / Backup
export PGDATA="/var/lib/postgresql/data"
export BACKUP_DIR="/backups/base"
export WAL_ARCHIVE_DIR="/backups/wal"
export S3_BACKUP_BUCKET="luxora-backups"
export S3_REGION="us-east-1"
export PITR_RETENTION_DAYS="7"

# Failover
export FAILOVER_MODE="patroni"  # patroni, rds, aurora, manual
export PATRONI_API="http://localhost:8008"
export HEALTH_CHECK_INTERVAL="10000"
export FAILURE_THRESHOLD="3"
export FAILURE_WINDOW="60000"

# DNS (for automatic failover)
export DNS_ZONE="Z123456789"
export DNS_RECORD="db.luxora.internal"
export DNS_PROVIDER="route53"  # route53, cloudflare, gcloud

# Keyring
export LX_DATA_DIR="/app/data"
export KEYRING_SHARES_DIR="/app/data/keyring-shares"
```

### Required Tools

- `pg_dump`, `pg_restore`, `pg_basebackup`, `pg_verifybackup`, `pg_create_logical_replication_slot`
- `aws cli` (for S3) or `gsutil` (for GCS)
- `patroni` (if using Patroni mode)
- `etcd` (for Patroni cluster coordination)
- `node` (v22+)

---

## 🚨 Emergency Procedures

### 1. Primary Database Failure - Automated Failover

**When:** Automated monitoring detects primary failure (configurable threshold)

**What Happens:**
1. `auto-failover.js` monitor detects primary unhealthy
2. Failure threshold exceeded (default: 3 failures in 60 seconds)
3. Automated failover triggered based on `FAILOVER_MODE`

**Manual Override:**
```bash
# Check cluster status
node scripts/auto-failover.js status

# Trigger manual failover
node scripts/auto-failover.js failover

# Promote specific replica (Patroni only)
node scripts/auto-failover.js promote-replica <replica-name>
```

### 2. Primary Database Failure - Manual Failover (No Automation)

**When:** Automated failover not configured or disabled

**Steps:**
```bash
# 1. Verify primary is down
psql $PRIMARY_DATABASE_URL -c "SELECT 1"  # Should fail

# 2. Check replica status
psql $REPLICA_DATABASE_URL -c "SELECT pg_is_in_recovery(), pg_last_wal_replay_lsn()"

# 3. Promote replica
psql $REPLICA_DATABASE_URL -c "SELECT pg_promote()"

# 4. Verify promotion
psql $REPLICA_DATABASE_URL -c "SELECT pg_is_in_recovery()"  # Should return false

# 5. Update DNS to point to new primary
# (Use your DNS provider's CLI/API)

# 6. Update application connection strings
# (Rolling restart or config reload)

# 7. Set up new replica from new primary
# (logical replication carries rows, not tables: load the schema on the empty replica first)
pg_dump --schema-only "$PRIMARY_DATABASE_URL" | psql -v ON_ERROR_STOP=1 "$REPLICA_DATABASE_URL"
node scripts/setup-logical-replication.js setup-primary
node scripts/setup-logical-replication.js setup-replica
```

### 3. Point-in-Time Recovery (PITR)

**When:** Data corruption, accidental deletion, or need to recover to specific time

**Prerequisites:**
- Base backup exists in `/backups/base/` or S3/GCS
- WAL archive available in `/backups/wal/` or S3/GCS
- Target PostgreSQL instance stopped (or different data directory)

**Restore to Specific Timestamp:**
```bash
# List available backups
node scripts/pitr-restore.js --list-backups

# Dry run to verify
node scripts/pitr-restore.js \
  --target-time "2026-12-09 14:30:00" \
  --restore-dir /restore/pgdata \
  --verify \
  --dry-run

# Actual restore (STOP primary first!)
systemctl stop postgresql

node scripts/pitr-restore.js \
  --target-time "2026-12-09 14:30:00" \
  --restore-dir /var/lib/postgresql/data \
  --verify

# Start PostgreSQL (will enter recovery mode)
systemctl start postgresql

# Monitor recovery progress
tail -f /var/lib/postgresql/data/log/postgresql-*.log
```

**Restore to Specific LSN:**
```bash
node scripts/pitr-restore.js \
  --target-lsn "0/1A2B3C4D" \
  --restore-dir /restore/pgdata \
  --verify
```

**Restore to Named Restore Point:**
```bash
# First create restore point before risky operation
psql $DATABASE_URL -c "SELECT pg_create_restore_point('before_migration_123')"

# Later restore to it
node scripts/pitr-restore.js \
  --restore-point "before_migration_123" \
  --restore-dir /restore/pgdata
```

### 4. Cross-Region Failover

**When:** Entire region unavailable (us-east-1 outage)

**Steps:**
```bash
# 1. Verify replica in eu-west-1 is healthy
node scripts/monitor-replica-lag.js check-replica

# 2. Promote replica to primary
psql $REPLICA_DATABASE_URL -c "SELECT pg_promote()"

# 3. Verify promotion
psql $REPLICA_DATABASE_URL -c "SELECT pg_is_in_recovery()"  # Should be false

# 4. Update DNS to point to eu-west-1 replica
# Route53 example:
aws route53 change-resource-record-sets \
  --hosted-zone-id $DNS_ZONE \
  --change-batch '{"Changes":[{"Action":"UPSERT","ResourceRecordSet":{"Name":"db.luxora.internal","Type":"A","TTL":60,"ResourceRecords":[{"Value":"<eu-west-1-replica-ip>"}}]}}'

# 5. Update application config to use new primary
# (Environment variable or config reload)

# 6. Create new replica in another region
# (Provision new instance, run setup-replica)
```

### 5. Backup Verification (Monthly Drill)

**Schedule:** Monthly (automated via cron)

**Manual Execution:**
```bash
# Verify latest backup with test restore to staging
node scripts/verify-backup.js \
  --latest \
  --staging-dsn "postgresql://user:pass@staging:5432/luxora" \
  --test-restore \
  --report /tmp/backup-verification-$(date +%Y%m%d).json

# Verify all backups from last 7 days
node scripts/verify-backup.js \
  --all \
  --days 7 \
  --staging-dsn "postgresql://user:pass@staging:5432/luxora" \
  --test-restore
```

**Expected Output:**
```json
{
  "timestamp": "2026-12-09T10:30:00.000Z",
  "total": 3,
  "passed": 3,
  "failed": 0,
  "results": [
    {
      "backup": "base_20261209-103000",
      "pgVerifyBackup": { "ok": true },
      "checksums": { "matched": [...], "mismatched": [], "missing": [] },
      "testRestore": { "ok": true, "counts": { "tenants": 10, "users": 150, ... } },
      "overall": "passed"
    }
  ]
}
```

---

## 🔐 Keyring Recovery

### Split Master Key (Initial Setup)
```bash
# Split into 5 shares, threshold 3, 2 for HSM, 3 for offline
node scripts/keyring-backup.js split \
  --shares 5 \
  --threshold 3 \
  --hsm 2 \
  --offline 3
```

### Reconstruct Master Key (Emergency)
```bash
# Need at least 3 shares (threshold)
node scripts/keyring-backup.js combine \
  /app/data/keyring-shares/share-1-hsm.json \
  /app/data/keyring-shares/share-2-offline.json \
  /app/data/keyring-shares/share-3-offline.json
```

### Rotate Master Key
```bash
# Generate new 32-byte key
NEW_KEY=$(openssl rand -hex 32)

# Rotate (re-encrypts all sealed data)
node scripts/keyring-backup.js rotate --new-master-key $NEW_KEY
```

### Verify All Shares
```bash
node scripts/keyring-backup.js verify
```

---

## 📊 Monitoring & Alerting

### Key Metrics to Monitor

| Metric | Warning | Critical | Source |
|--------|---------|----------|--------|
| `pg_replica_lag_bytes` | > 10MB | > 100MB | `monitor-replica-lag.js` |
| `pg_replica_lag_seconds` | > 1s | > 10s | `monitor-replica-lag.js` |
| `pg_replica_state` | catchup | !streaming | `monitor-replica-lag.js` |
| `pg_replica_checks_failed` | > 0 | > 3 | `monitor-replica-lag.js` |
| `pg_primary_wal_lsn` | - | not increasing | `monitor-replica-lag.js` |

### Prometheus Alerts (from `k8s/prometheus-rules.yaml`)

```yaml
- alert: ReplicaLagHigh
  expr: pg_replica_lag_seconds > 10
  for: 5m
  labels:
    severity: critical
  annotations:
    summary: "Replica lag > 10s"

- alert: ReplicaDown
  expr: pg_replica_state != 1
  for: 1m
  labels:
    severity: critical
  annotations:
    summary: "Replica not streaming"

- alert: PrimaryUnhealthy
  expr: pg_replica_checks_failed > 3
  for: 2m
  labels:
    severity: critical
  annotations:
    summary: "Primary health checks failing"
```

### Grafana Dashboards
- **PostgreSQL Replication**: `k8s/grafana-dashboards/postgres-replication.json`
- **PITR/Backup Status**: `k8s/grafana-dashbacks/backup-status.json`

---

## 🧪 Testing Procedures

### Monthly Failover Drill (Automated)

```bash
#!/bin/bash
# /etc/cron.monthly/dr-drill.sh

set -e

echo "=== Starting Monthly DR Drill ==="
date

# 1. Verify backups
node scripts/verify-backup.js --latest --test-restore --staging-dsn $STAGING_DSN

# 2. Test PITR restore to 1 hour ago
TARGET=$(date -d '1 hour ago' '+%Y-%m-%d %H:%M:%S')
node scripts/pitr-restore.js --target-time "$TARGET" --restore-dir /tmp/dr-test --dry-run

# 3. Test failover (dry run)
DRY_RUN=true node scripts/auto-failover.js failover

# 4. Verify keyring shares
node scripts/keyring-backup.js verify

echo "=== DR Drill Complete ==="
date
```

### Quarterly Full Failover Test

1. Schedule maintenance window
2. Notify stakeholders
3. Execute full cross-region failover
4. Validate all services
5. Fail back to primary region
6. Document results and timing

---

## 📞 Escalation Matrix

| Severity | Response Time | Contacts | Actions |
|----------|---------------|----------|---------|
| **P0 - Data Loss / Extended Outage** | 15 min | Platform Lead, VP Eng, On-Call | War room, execute DR procedures |
| **P1 - Primary Down, Failover Active** | 30 min | Platform Lead, On-Call | Monitor failover, validate services |
| **P2 - Replica Lag High** | 2 hours | On-Call | Investigate replication, check network |
| **P3 - Backup Verification Failed** | 24 hours | Platform Team | Investigate backup, re-run verification |

### Contact Information

| Role | Name | Slack | Phone | Email |
|------|------|-------|-------|-------|
| Platform Lead | | #platform-lead | | |
| On-Call Primary | | #oncall-primary | | |
| On-Call Secondary | | #oncall-secondary | | |
| VP Engineering | | #vp-eng | | |
| Security Lead | | #security-lead | | |

---

## ✅ Checklists

### Pre-Failover Checklist
- [ ] Primary database confirmed unhealthy
- [ ] Replica is healthy and caught up (lag < threshold)
- [ ] DNS update credentials available
- [ ] Application config can be updated (or uses DNS)
- [ ] Stakeholders notified

### Post-Failover Checklist
- [ ] New primary accepting writes
- [ ] DNS updated and propagated
- [ ] Applications reconnected successfully
- [ ] Replication re-established (new replica)
- [ ] Monitoring alerts resolved
- [ ] Post-incident review scheduled

### PITR Restore Checklist
- [ ] Target restore time/LSN identified
- [ ] Appropriate base backup selected
- [ ] WAL archive accessible
- [ ] Target database stopped (if in-place)
- [ ] Restore directory has sufficient space
- [ ] Recovery configuration created
- [ ] PostgreSQL started in recovery mode
- [ ] Recovery completed (recovery.signal removed)
- [ ] Data validated (counts, integrity)
- [ ] Applications redirected

---

## 📝 Runbook Maintenance

| Task | Frequency | Owner |
|------|-----------|-------|
| Review and update procedures | Quarterly | Platform Team |
| Update contact information | Monthly | Platform Lead |
| Test failover procedures | Monthly | On-Call Rotation |
| Verify backup integrity | Weekly | Platform Team |
| Update DNS failover automation | As needed | Platform Team |
| Review RPO/RTO targets | Quarterly | VP Engineering |

---

## 🔗 Related Documents

- [LAUNCH_CHECKLIST.md](../LAUNCH_CHECKLIST.md) — Launch readiness
- [PROJECT_TASK_LIST.md](../PROJECT_TASK_LIST.md) — Task tracking
- [IMPLEMENTATION_TRACKER.json](../IMPLEMENTATION_TRACKER.json) — Implementation status
- [k8s/prometheus-rules.yaml](../k8s/prometheus-rules.yaml) — Alerting rules
- [k8s/grafana-dashboards/](../k8s/grafana-dashboards/) — Dashboards

---

*Last Updated: 2026-12-09 | Next Review: 2026-01-09 | Owner: Platform Team*