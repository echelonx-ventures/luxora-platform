# Guidance Domain Expertise Model

**Foundation:** Guidance
**Architecture Domain:** Knowledge
**Canonical Owner:** Guidance
**Registry Entry:** `_registry/business-domains.json` → foundation: "Guidance"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Guidance foundation. The Guidance foundation governs guides, manuals, documentation, tutorials, playbooks, onboarding, help, roadmaps, and implementation guides. Expertise in this domain covers the design, implementation, and governance of guidance and documentation systems.

---

## Expertise Areas

### 1. Documentation Architecture
- **Content types**: Concepts, tasks, references, tutorials, explanations (Diátaxis)
- **Information architecture**: Taxonomy, navigation, search, cross-references
- **Versioning**: Docs-as-code, versioned docs, branching strategy
- **Multi-audience**: Developers, operators, end-users, decision-makers

### 2. Guide & Tutorial Design
- **Learning objectives**: Outcomes, prerequisites, success criteria
- **Step structure**: Atomic steps, decision points, troubleshooting
- **Code examples**: Runnable, tested, versioned, copy-paste safe
- **Interactive elements**: Sandboxes, playgrounds, live editors

### 3. Playbook & Runbook Engineering
- **Incident runbooks**: Detection, diagnosis, mitigation, resolution
- **Operational playbooks**: Routine tasks, maintenance, deployments
- **Decision trees**: Conditional logic, escalation, automation hooks
- **Postmortem templates**: Timeline, root cause, action items

### 4. Onboarding & Enablement
- **User journeys**: Persona-based, role-based, progressive disclosure
- **Learning paths**: Curated sequences, assessments, certifications
- **Feedback loops**: Analytics, surveys, usability testing
- **Localization**: Translation, cultural adaptation, regional examples

### 5. Documentation Operations
- **Authoring workflow**: Review, approval, publishing, deprecation
- **Quality metrics**: Coverage, accuracy, freshness, usefulness
- **Automation**: Link checking, spell check, style enforcement, API docs
- **Governance**: Ownership, review cycles, deprecation policies

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `DocType` | Documentation type definition | STANDARD | ARCHITECTURAL |
| `GuideSpec` | Guide/tutorial specification | STANDARD | ENGINEERING |
| `PlaybookTemplate` | Runbook/playbook template | STANDARD | ENGINEERING |
| `OnboardingPath` | Onboarding journey definition | STANDARD | ENGINEERING |
| `DocQualityMetric` | Documentation quality measure | FACT | ENGINEERING |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `guidance.author` | Create and maintain documentation | Authoring workflow certification |
| `guidance.test` | Validate documentation accuracy | Automated testing pipeline |
| `guidance.measure` | Measure documentation quality | Analytics dashboard |
| `guidance.onboard` | Design onboarding experiences | User success metrics |
| `guidance.govern` | Govern documentation lifecycle | Review cycle compliance |

---

## Evolution Rules

1. **Documentation types are versioned and immutable** — SUPERSESSION for changes
2. **Guide specs require engineering authority** — CEL-05
3. **Playbook templates require operational authority** — CEL-05
4. **API docs are generated from source** — CEL-17 (projection)
5. **Deprecation follows lifecycle transitions** — CEL-12

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Content** | `guidance.content` | Documentation content via Content foundation |
| **Experience** | `guidance.ui` | Documentation UI via Experience foundation |
| **Expression** | `guidance.l10n` | Documentation localization via Expression foundation |
| **Knowledge** | `guidance.cko` | Documentation specs as CKOs via Knowledge foundation |
| **Agent** | `guidance.agent` | Agent-readable docs via Agent foundation |

---

## Registry Mapping

```json
{
  "foundation": "Guidance",
  "domains": ["Knowledge", "Documentation", "Guides", "Playbooks", "Onboarding", "Technical Writing"],
  "owner": "Guidance",
  "primitives": ["DocType", "GuideSpec", "PlaybookTemplate", "OnboardingPath", "DocQualityMetric"],
  "capabilities": ["guidance.author", "guidance.test", "guidance.measure", "guidance.onboard", "guidance.govern"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/knowledge/guidance.py`
- **JS Platform**: `lib/guidance.js`
- **Routes**: `lib/routes/guidance.js`
- **Tests**: `test/guidance.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Documentation accuracy | CEL-09 | Automated testing |
| Coverage completeness | CEL-18 | Coverage metrics |
| Freshness guarantee | CEL-11 | Review cycle enforcement |
| Accessibility | CEL-18 | WCAG compliance |
| Generated API docs | CEL-17 | Projection verification |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*