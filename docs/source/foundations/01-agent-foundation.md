# UCOS Ω∞ — Agent Foundation

**Foundation:** Agent
**Architecture Domain:** Intelligence
**Canonical Owner:** Agent
**Registry Entry:** `_registry/business-domains.json` → foundation: "Agent"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Agent foundation defines the architecture for autonomous agents, copilots, assistants, and bots that operate within the UCOS platform. Agents are bounded parties with declared permissions, scope, budget, and audit — they never exceed the person or role they act for (LAW-022).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Agent Party | A party with declared permissions, scope, budget, and audit | `agent_party` |
| Agent Capability | A declared capability an agent can invoke | `agent_capability` |
| Agent Budget | Resource limits (compute, API calls, cost) for an agent | `agent_budget` |
| Agent Approval | Required approval for money or irreversible actions | `agent_approval` |
| Agent Scope | The domain boundaries within which an agent operates | `agent_scope` |

---

## Schemas

- **Agent Party Schema:** `party_id`, `agent_type`, `permissions[]`, `scope[]`, `budget`, `audit_config`, `status`
- **Agent Capability Schema:** `capability_id`, `name`, `description`, `input_schema`, `output_schema`, `cost_estimate`, `requires_approval`
- **Agent Budget Schema:** `budget_id`, `agent_id`, `compute_limit`, `api_call_limit`, `cost_limit`, `period`, `current_usage`
- **Agent Approval Schema:** `approval_id`, `agent_id`, `action`, `requester`, `approver`, `status`, `expires_at`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `agent.execute` | Execute an agent action within declared scope | Agent |
| `agent.approve` | Request approval for privileged action | Agent |
| `agent.budget.check` | Check budget before action | Agent |
| `agent.audit.log` | Log agent action to audit trail | Audit |

---

## Laws & Invariants

- **LAW-022 (Bounded Agents):** An agent never exceeds the person or role it acts for; money or irreversible actions need declared approval.
- **CEL-03 (Legality Proven):** Agent execution must prove dependency, governance, authority, identity, registry, certification, verification, traceability, and evidence closure.
- **CEL-05 (No Self-Authority):** An agent cannot certify or authorize itself.

---

## UMB References

- **UMB-014:** AI Knowledge Architecture (agent intelligence, learning)
- **UMB-002:** Digital Twin Architecture (agent state as digital twin)
- **UMB-016:** Control Tower Architecture (agent health monitoring)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/intelligence/agent.py` (planned)
- **JS Platform:** `lib/agent.js` (planned)
- **Routes:** `lib/routes/agent.js` (planned)
- **Tests:** `test/agent.js` (planned)

---

## Registry Mapping

```json
{
  "foundation": "Agent",
  "domains": ["Agent"],
  "owner": "Agent",
  "primitives": ["agent_party", "agent_capability", "agent_budget", "agent_approval", "agent_scope"],
  "capabilities": ["agent.execute", "agent.approve", "agent.budget.check", "agent.audit.log"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*