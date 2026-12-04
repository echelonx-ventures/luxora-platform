# UCOS Ω∞ — Expression Foundation

**Foundation:** Expression
**Architecture Domain:** Knowledge
**Canonical Owner:** Expression
**Registry Entry:** `_registry/business-domains.json` → foundation: "Expression"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Expression foundation defines languages, linguistics, locales, translation, localization, scripts, text direction, multilingual, and internationalization. The storefront's copy keys speak every catalogued language, right-to-left included (AMD-0023).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Language | A human language with code and properties | `language` |
| Locale | A language + region + formatting preferences | `locale` |
| Script | A writing system | `script` |
| Translation | A localized string for a key | `translation` |
| Message Catalogue | A collection of translations | `message_catalogue` |
| Text Direction | LTR, RTL, or context-dependent | `text_direction` |

---

## Schemas

- **Language Schema:** `language_id`, `code`, `name`, `native_name`, `script_id`, `direction`, `status`, `speakers_estimate`
- **Locale Schema:** `locale_id`, `language_id`, `region_id`, `name`, `date_format`, `time_format`, `number_format`, `currency_id`, `first_day_of_week`
- **Script Schema:** `script_id`, `code`, `name`, `direction`, `unicode_blocks[]`, `status`
- **Translation Schema:** `translation_id`, `catalogue_id`, `key`, `locale_id`, `value`, `context`, `status`, `translated_at`, `translator_id`
- **Message Catalogue Schema:** `catalogue_id`, `name`, `namespace`, `base_locale`, `keys[]`, `version`, `updated_at`
- **Text Direction Schema:** `direction_id`, `code`, `name`, `scripts[]`, `css_value`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `expression.language.list` | List available languages | Expression |
| `expression.locale.resolve` | Resolve locale for a place | Expression |
| `expression.translate` | Translate a message key | Expression |
| `expression.catalogue.manage` | Manage message catalogue | Expression |
| `expression.direction.resolve` | Resolve text direction | Expression |

---

## Laws & Invariants

- **LAW-014 (Infinite Extensibility):** New languages arrive by registration, never redesign.
- **LAW-016 (Contextual Distribution):** Locale resolves down place hierarchies.
- **CEL-19 (Extensibility By Registration):** Languages added through registration only.
- **CEL-21 (Context Resolves Down):** Expression settings inherit down place tree.

---

## UMB References

- **UMB-004:** Nomenclature Architecture (naming across languages)
- **UMB-011:** Publication Architecture (multi-language publishing)
- **UMB-012:** Synchronization Architecture (translation sync)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/knowledge/expression.py` (planned)
- **JS Platform:** `lib/expression.js`, `lib/lists.js`
- **Routes:** `lib/routes/expression.js`, `lib/routes/locales.js`
- **Tests:** `test/expression.js`, `test/lists.js`

---

## Registry Mapping

```json
{
  "foundation": "Expression",
  "domains": ["Languages", "Linguistics", "Locales", "Translation", "Localization", "Scripts", "Text Direction", "Multilingual", "Internationalization"],
  "owner": "Expression",
  "primitives": ["language", "locale", "script", "translation", "message_catalogue", "text_direction"],
  "capabilities": ["expression.language.list", "expression.locale.resolve", "expression.translate", "expression.catalogue.manage", "expression.direction.resolve"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*