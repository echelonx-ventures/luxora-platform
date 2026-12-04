# Expression Domain Expertise Model

**Foundation:** Expression
**Architecture Domain:** Knowledge
**Canonical Owner:** Expression
**Registry Entry:** `_registry/business-domains.json` → foundation: "Expression"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Expression foundation. The Expression foundation governs languages, linguistics, locales, translation, localization, scripts, text direction, multilingual, and internationalization. Expertise in this domain covers the design, implementation, and governance of language and localization systems.

---

## Expertise Areas

### 1. Language & Locale Management
- **Language codes**: ISO 639-1/2/3, BCP 47, CLDR locale data
- **Script systems**: Latin, Cyrillic, Arabic, Han, Devanagari, etc.
- **Text direction**: LTR, RTL, bidirectional, vertical
- **Locale fallback**: Parent locales, regional variants, script variants

### 2. Translation & Localization
- **Translation memory**: TMX, segment matching, fuzzy matching
- **Machine translation**: NMT, LLM-based, quality estimation, post-editing
- **Localization workflow**: Extraction, translation, review, QA, deployment
- **Pluralization**: CLDR plural rules, ordinal, cardinal, zero/one/other

### 3. Internationalization Architecture
- **i18n frameworks**: ICU, FormatJS, Fluent, gettext, custom
- **Message formatting**: ICU MessageFormat, Fluent syntax, parameters
- **Date/time/number formatting**: CLDR patterns, timezone handling
- **Currency formatting**: ISO 4217, symbol placement, decimal handling

### 4. Content Adaptation
- **Cultural adaptation**: Idioms, metaphors, color, imagery, norms
- **Legal adaptation**: Regulatory text, disclaimers, terms
- **Technical adaptation**: Encoding, fonts, line breaking, sorting
- **Accessibility**: Screen reader announcements, language tagging

### 5. Multilingual Operations
- **Language detection**: Automatic, explicit, browser/header-based
- **Content negotiation**: Accept-Language, fallback chains
- **SEO for multilingual**: hreflang, sitemaps, canonical URLs
- **Analytics by language**: Engagement, conversion, quality metrics

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `LocaleSpec` | Locale definition with all CLDR data | STANDARD | ARCHITECTURAL |
| `TranslationMemory` | Translation memory segment store | FACT | ENGINEERING |
| `LocalizationPolicy` | L10n workflow and quality rules | POLICY | CONSTITUTIONAL |
| `MessageCatalog` | Translated message catalog | STANDARD | ENGINEERING |
| `ScriptRules` | Script-specific rendering rules | STANDARD | ENGINEERING |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `expression.localize` | Localize content for locale | Translation quality metrics |
| `expression.format` | Format dates, numbers, currencies | ICU/CLDR compliance tests |
| `expression.translate` | Translate content | MT quality estimation |
| `expression.detect` | Detect language/locale | Detection accuracy benchmarks |
| `expression.adapt` | Culturally adapt content | Cultural review certification |

---

## Evolution Rules

1. **Locale specs follow CLDR releases** — Versioned by CLDR version
2. **Translation memories are append-only** — New segments via registration
3. **Localization policies require constitutional authority** — CEL-05
4. **Message catalogs are generated from source** — CEL-17 (projection)
5. **Script rules are derived from Unicode standards** — CEL-19 (registration)

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Content** | `expression.content` | Content localization via Content foundation |
| **Experience** | `expression.ui` | UI string localization via Experience foundation |
| **Context** | `expression.locale` | Locale resolution via Context foundation |
| **Geo** | `expression.region` | Regional variants via Geo foundation |
| **Knowledge** | `expression.cko` | Locale specs as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Expression",
  "domains": ["Knowledge", "Localization", "Translation", "i18n", "Scripts", "Multilingual"],
  "owner": "Expression",
  "primitives": ["LocaleSpec", "TranslationMemory", "LocalizationPolicy", "MessageCatalog", "ScriptRules"],
  "capabilities": ["expression.localize", "expression.format", "expression.translate", "expression.detect", "expression.adapt"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/knowledge/expression.py`
- **JS Platform**: `lib/expression.js`, `lib/i18n.js`
- **Routes**: `lib/routes/expression.js`
- **Tests**: `test/expression.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| CLDR compliance | CEL-18 | CLDR version certification |
| Translation quality | CEL-09 | QA workflow certification |
| Format accuracy | CEL-15 | ICU test suite compliance |
| Cultural appropriateness | CEL-16 | Cultural review process |
| Generated catalogs | CEL-17 | Projection engine verification |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*