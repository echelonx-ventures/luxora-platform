# Experience Domain Expertise Model

**Foundation:** Experience
**Architecture Domain:** Runtime
**Canonical Owner:** Experience
**Registry Entry:** `_registry/business-domains.json` → foundation: "Experience"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Experience foundation. The Experience foundation governs interfaces, UI, UX, screens, themes, design, devices, displays, dashboards, accessibility, portals, storefronts, consoles, websites, mobile apps, web apps, kiosks, voice interfaces, AR, VR, and immersive experiences. Expertise in this domain covers the design, implementation, and governance of user experience systems.

---

## Expertise Areas

### 1. Interface Architecture
- **Design systems**: Tokens, components, patterns, documentation
- **Component libraries**: React, Vue, Web Components, cross-framework
- **Theming**: Design tokens, dark mode, brand variants, density
- **Responsive design**: Breakpoints, fluid layouts, container queries

### 2. Screen & Device Management
- **Device classification**: Mobile, tablet, desktop, TV, kiosk, watch, AR/VR
- **Display characteristics**: Density, color gamut, refresh rate, notch/safe areas
- **Input modalities**: Touch, mouse, keyboard, voice, gesture, eye-tracking
- **Performance budgets**: Bundle size, paint metrics, interaction latency

### 3. Portal & Application Shells
- **App shell architecture**: Routing, layout, navigation, state management
- **Micro-frontends**: Module federation, shared dependencies, versioning
- **Portal composition**: Widgets, dashboards, personalization, permissions
- **Offline-first**: Service workers, caching strategies, sync

### 4. Accessibility & Inclusion
- **WCAG compliance**: AA/AAA, testing automation, audit processes
- **Assistive tech**: Screen readers, voice control, switch access
- **Inclusive design**: Cognitive load, language, cultural considerations
- **Legal compliance**: Section 508, EN 301 549, AODA

### 5. Immersive & Emerging Interfaces
- **AR/VR**: Spatial computing, WebXR, scene graphs, interaction models
- **Voice interfaces**: NLU, dialog management, multimodal feedback
- **Kiosk/embedded**: Lockdown, remote management, telemetry
- **Wearables**: Glanceable UI, complications, haptics

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `DesignSystem` | Design tokens, components, patterns | STANDARD | ARCHITECTURAL |
| `UIComponent` | Reusable UI component specification | STANDARD | ENGINEERING |
| `ThemeConfig` | Theme definition and variants | STANDARD | ENGINEERING |
| `AccessibilityPolicy` | Accessibility requirements and testing | POLICY | CONSTITUTIONAL |
| `ExperienceSpec` | Complete experience specification | STANDARD | ARCHITECTURAL |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `experience.design` | Design system creation and maintenance | Design review certification |
| `experience.build` | Component library development | Component test coverage |
| `experience.theme` | Theme management and switching | Visual regression testing |
| `experience.accessibility` | Accessibility compliance | Automated + manual audit |
| `experience.render` | Cross-device rendering | Device lab testing |

---

## Evolution Rules

1. **Design system tokens are versioned and immutable** — SUPERSESSION for changes
2. **Component APIs follow semantic versioning** — Breaking changes = new major
3. **Accessibility policies require constitutional authority** — CEL-05
4. **Theme configs are generated, not hand-written** — CEL-17
5. **Experience specs drive generated implementations** — CEL-17

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Expression** | `experience.i18n` | Internationalization via Expression foundation |
| **Content** | `experience.content` | Content delivery via Content foundation |
| **Identity** | `experience.user` | User preferences via Identity foundation |
| **Context** | `experience.device` | Device context via Context foundation |
| **Knowledge** | `experience.cko` | Experience specs as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Experience",
  "domains": ["Runtime", "UI/UX", "Design Systems", "Accessibility", "AR/VR", "Devices"],
  "owner": "Experience",
  "primitives": ["DesignSystem", "UIComponent", "ThemeConfig", "AccessibilityPolicy", "ExperienceSpec"],
  "capabilities": ["experience.design", "experience.build", "experience.theme", "experience.accessibility", "experience.render"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/runtime/experience.py`
- **JS Platform**: `lib/experience.js`, `public/js/platform.js`
- **Routes**: `lib/routes/experience.js`
- **Tests**: `test/experience.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Design system consistency | CEL-17 | Generated component verification |
| Accessibility compliance | CEL-18 | WCAG audit certification |
| Cross-device parity | CEL-16 | Device lab test results |
| Performance budgets | CEL-11 | CI performance gates |
| Generated implementations | CEL-17 | Code generation verification |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*