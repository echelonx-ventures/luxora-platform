# UCOS Ω∞ — Experience Foundation

**Foundation:** Experience
**Architecture Domain:** Runtime
**Canonical Owner:** Experience
**Registry Entry:** `_registry/business-domains.json` → foundation: "Experience"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Experience foundation defines interfaces, UI, UX, screens, themes, design, devices, displays, dashboards, accessibility, portals, storefronts, consoles, websites, mobile apps, web apps, kiosks, voice interfaces, AR, VR, and immersive experiences. Interface can change without code through Experience (DEC-006).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Screen | A configured UI screen | `screen` |
| Theme | A visual theme configuration | `theme` |
| Component | A reusable UI component | `component` |
| Device Type | A target device category | `device_type` |
| Dashboard | A composed analytical view | `dashboard` |
| Portal | A configured entry point | `portal` |
| Storefront | A customer-facing commerce UI | `storefront` |
| Console | An operator-facing management UI | `console` |

---

## Schemas

- **Screen Schema:** `screen_id`, `name`, `route`, `components[]`, `layout`, `permissions[]`, `device_types[]`, `theme_id`
- **Theme Schema:** `theme_id`, `name`, `colors{}`, `typography{}`, `spacing{}`, `breakpoints{}`, `dark_mode`, `rtl_support`
- **Component Schema:** `component_id`, `name`, `type`, `props_schema`, `slots[]`, `variants[]`, `accessibility`, `themeable`
- **Device Type Schema:** `device_type_id`, `name`, `category`, `capabilities[]`, `screen_sizes[]`, `input_methods[]`, `default_theme_id`
- **Dashboard Schema:** `dashboard_id`, `name`, `widgets[]`, `layout`, `refresh_interval`, `permissions[]`, `owner_id`
- **Portal Schema:** `portal_id`, `name`, `entry_screen_id`, `navigation[]`, `auth_required`, `theme_id`, `device_types[]`
- **Storefront Schema:** `storefront_id`, `store_id`, `theme_id`, `pages[]`, `navigation[]`, `locale_overrides{}`, `currency_overrides{}`
- **Console Schema:** `console_id`, `name`, `sections[]`, `navigation[]`, `permissions[]`, `theme_id`, `device_types[]`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `experience.screen.render` | Render a screen | Experience |
| `experience.theme.apply` | Apply a theme | Experience |
| `experience.component.register` | Register a component | Experience |
| `experience.dashboard.build` | Build a dashboard | Experience |
| `experience.portal.configure` | Configure a portal | Experience |
| `experience.storefront.build` | Build a storefront | Experience |
| `experience.console.configure` | Configure a console | Experience |

---

## Laws & Invariants

- **LAW-006 (Configuration Over Code):** Behaviour driven by metadata, not product-specific code.
- **LAW-012 (Generated Platform):** UI generated from declarations.
- **LAW-015 (Technology Agnostic):** Device types are adapters.
- **CEL-15 (Configuration Drives Behaviour):** Experience config drives UI, not code.
- **CEL-17 (Generated Artifacts):** Screens, dashboards, portals generated from declarations.

---

## UMB References

- **UMB-001:** Master Book Architecture (experience as navigational layer)
- **UMB-011:** Publication Architecture (multi-format UI rendering)
- **UMB-016:** Control Tower Architecture (experience health monitoring)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/runtime/experience.py` (planned)
- **JS Platform:** `lib/themes.js`, `lib/consoles.js`, `public/js/platform.js`, `public/js/console.js`, `public/js/admin.js`
- **Routes:** `lib/routes/themes.js`, `lib/routes/consoles.js`, `lib/routes/experience.js`
- **Tests:** `test/themes.js`, `test/consoles.js`, `test/console.js`

---

## Registry Mapping

```json
{
  "foundation": "Experience",
  "domains": ["Interfaces", "UI", "UX", "Screens", "Themes", "Design", "Devices", "Displays", "Dashboards", "Accessibility", "Portals", "Storefronts", "Consoles", "Websites", "Mobile Apps", "Web Apps", "Kiosks", "Voice Interfaces", "AR", "VR", "Immersive Experiences"],
  "owner": "Experience",
  "primitives": ["screen", "theme", "component", "device_type", "dashboard", "portal", "storefront", "console"],
  "capabilities": ["experience.screen.render", "experience.theme.apply", "experience.component.register", "experience.dashboard.build", "experience.portal.configure", "experience.storefront.build", "experience.console.configure"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*