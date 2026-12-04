# UCOS Ω∞ — Content Foundation

**Foundation:** Content
**Architecture Domain:** Knowledge
**Canonical Owner:** Content
**Registry Entry:** `_registry/business-domains.json` → foundation: "Content"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Content foundation defines content, media, images, video, audio, documents, files, assets, and publications. Content is managed as first-class knowledge objects with provenance and traceability.

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Content Item | A piece of content (text, image, video, audio, document) | `content_item` |
| Media Asset | Binary media with metadata | `media_asset` |
| Document | Structured text content | `document` |
| Publication | A published collection of content | `publication` |
| Content Version | A versioned content snapshot | `content_version` |
| Content Locale | Localized variant of content | `content_locale` |

---

## Schemas

- **Content Item Schema:** `content_id`, `type`, `title`, `body`, `format`, `status`, `author_id`, `created_at`, `updated_at`, `published_at`, `tags[]`
- **Media Asset Schema:** `asset_id`, `content_id`, `file_path`, `mime_type`, `size`, `dimensions`, `duration`, `checksum`, `cdn_url`, `variants[]`
- **Document Schema:** `document_id`, `content_id`, `structure`, `version`, `language`, `direction`, `toc`, `references[]`
- **Publication Schema:** `publication_id`, `name`, `content_ids[]`, `schedule`, `channels[]`, `status`, `published_at`
- **Content Version Schema:** `version_id`, `content_id`, `version_number`, `snapshot`, `author_id`, `created_at`, `change_summary`
- **Content Locale Schema:** `locale_id`, `content_id`, `locale`, `title`, `body`, `translated_at`, `translator_id`, `status`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `content.create` | Create content item | Content |
| `content.update` | Update content item | Content |
| `content.publish` | Publish content | Content |
| `content.localize` | Create localized variant | Content |
| `content.asset.upload` | Upload media asset | Content |
| `content.version.create` | Create version snapshot | Content |
| `content.publication.schedule` | Schedule publication | Content |

---

## Laws & Invariants

- **LAW-003 (Projection Law):** Content is derived from registry, not authored as second source.
- **LAW-013 (Registry First):** Content items are registered, describable, searchable.
- **LAW-019 (Nothing Invented):** Missing content shows as incomplete, not placeholder.
- **CEL-13 (Projection Only):** Content artifacts are projections, not hand-authored sources.
- **CEL-18 (Registry Licence):** Unregistered content refuses execution.

---

## UMB References

- **UMB-006:** Knowledge Graph Architecture (content relationships)
- **UMB-011:** Publication Architecture (multi-format publishing)
- **UMB-012:** Synchronization Architecture (content sync across channels)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/knowledge/content.py` (planned)
- **JS Platform:** `lib/richcontent.js`, `lib/media-sessions.js`
- **Routes:** `lib/routes/content.js`, `lib/routes/media.js`
- **Tests:** `test/content.js`, `test/media-sessions.js`

---

## Registry Mapping

```json
{
  "foundation": "Content",
  "domains": ["Content", "Media", "Images", "Video", "Audio", "Documents", "Files", "Assets", "Publications"],
  "owner": "Content",
  "primitives": ["content_item", "media_asset", "document", "publication", "content_version", "content_locale"],
  "capabilities": ["content.create", "content.update", "content.publish", "content.localize", "content.asset.upload", "content.version.create", "content.publication.schedule"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*