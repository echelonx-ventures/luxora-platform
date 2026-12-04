# UCOS Ω∞ — Guidance Foundation

**Foundation:** Guidance
**Architecture Domain:** Knowledge
**Canonical Owner:** Guidance
**Registry Entry:** `_registry/business-domains.json` → foundation: "Guidance"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Guidance foundation defines guides, manuals, documentation, tutorials, playbooks, onboarding, help, roadmaps, and implementation guides. The user manual is generated from the registry, not hand-written (GAP-24).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Guide | A structured guidance document | `guide` |
| Manual | A comprehensive reference document | `manual` |
| Tutorial | A step-by-step learning guide | `tutorial` |
| Playbook | An operational procedure guide | `playbook` |
| Onboarding Flow | A guided introduction for new users | `onboarding_flow` |
| Help Article | A searchable help topic | `help_article` |
| Roadmap | A planned sequence of work | `roadmap` |
| Implementation Guide | A technical implementation guide | `implementation_guide` |

---

## Schemas

- **Guide Schema:** `guide_id`, `title`, `audience`, `sections[]`, `version`, `updated_at`, `author_id`, `status`
- **Manual Schema:** `manual_id`, `title`, `scope`, `chapters[]`, `version`, `generated_from`, `last_generated`
- **Tutorial Schema:** `tutorial_id`, `title`, `prerequisites[]`, `steps[]`, `estimated_time`, `difficulty`, `version`
- **Playbook Schema:** `playbook_id`, `title`, `trigger`, `steps[]`, `roles[]`, `escalation`, `version`
- **Onboarding Flow Schema:** `flow_id`, `name`, `target_audience`, `steps[]`, `completion_criteria`, `version`
- **Help Article Schema:** `article_id`, `title`, `category`, `content`, `keywords[]`, `related[]`, `updated_at`, `version`
- **Roadmap Schema:** `roadmap_id`, `name`, `horizon`, `items[]`, `dependencies[]`, `status`, `updated_at`
- **Implementation Guide Schema:** `guide_id`, `title`, `domain`, `components[]`, `code_references[]`, `decisions[]`, `version`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `guidance.guide.generate` | Generate guide from registry | Guidance |
| `guidance.manual.generate` | Generate manual from registry | Guidance |
| `guidance.tutorial.create` | Create tutorial | Guidance |
| `guidance.playbook.execute` | Execute playbook | Guidance |
| `guidance.onboarding.run` | Run onboarding flow | Guidance |
| `guidance.help.search` | Search help articles | Guidance |
| `guidance.roadmap.publish` | Publish roadmap | Guidance |

---

## Laws & Invariants

- **LAW-003 (Projection Law):** Documentation is projected from registry, not hand-authored.
- **LAW-012 (Generated Platform):** Manuals generated from declarations.
- **LAW-013 (Registry First):** Guidance artifacts registered and searchable.
- **CEL-13 (Projection Only):** Guidance documents are projections, not sources.
- **CEL-17 (Generated Artifacts):** All guidance generated from registry.

---

## UMB References

- **UMB-001:** Master Book Architecture (guidance as knowledge layer)
- **UMB-011:** Publication Architecture (multi-format documentation)
- **UMB-020:** Success Criteria (guidance as participation demonstration)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/knowledge/guidance.py` (planned)
- **JS Platform:** `lib/page-meta.js`, `scripts/console-texts.js`
- **Routes:** `lib/routes/guidance.js`, `lib/routes/help.js`
- **Tests:** `test/page-meta.js`, `test/console-texts.js`

---

## Registry Mapping

```json
{
  "foundation": "Guidance",
  "domains": ["Guides", "Manuals", "Documentation", "Tutorials", "Playbooks", "Onboarding", "Help", "Roadmaps", "Implementation Guides"],
  "owner": "Guidance",
  "primitives": ["guide", "manual", "tutorial", "playbook", "onboarding_flow", "help_article", "roadmap", "implementation_guide"],
  "capabilities": ["guidance.guide.generate", "guidance.manual.generate", "guidance.tutorial.create", "guidance.playbook.execute", "guidance.onboarding.run", "guidance.help.search", "guidance.roadmap.publish"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*