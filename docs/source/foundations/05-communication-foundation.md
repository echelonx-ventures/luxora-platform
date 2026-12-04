# UCOS Ω∞ — Communication Foundation

**Foundation:** Communication
**Architecture Domain:** Runtime
**Canonical Owner:** Communication
**Registry Entry:** `_registry/business-domains.json` → foundation: "Communication"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

The Communication foundation defines messages, email, SMS, chat, conversations, inbox, calls, voice, WhatsApp, feedback, support tickets, and helpdesk. Communication owns channels, templates, conversations, and delivery (DEC-010).

---

## Primitives

| Primitive | Description | Registry Key |
|-----------|-------------|--------------|
| Message | A single communication unit | `message` |
| Conversation | A threaded exchange between parties | `conversation` |
| Channel | A communication medium (email, SMS, chat, voice) | `channel` |
| Template | A reusable message template | `template` |
| Delivery | A message delivery attempt | `delivery` |
| Inbox | A party's message collection | `inbox` |
| Support Ticket | A structured help request | `support_ticket` |

---

## Schemas

- **Message Schema:** `message_id`, `conversation_id`, `sender_id`, `recipient_ids[]`, `channel`, `subject`, `body`, `attachments[]`, `status`, `sent_at`, `delivered_at`
- **Conversation Schema:** `conversation_id`, `participants[]`, `subject`, `status`, `started_at`, `last_message_at`, `metadata{}`
- **Channel Schema:** `channel_id`, `name`, `type`, `provider`, `config{}`, `status`, `rate_limits`
- **Template Schema:** `template_id`, `name`, `channel`, `subject`, `body`, `variables[]`, `locale`, `version`
- **Delivery Schema:** `delivery_id`, `message_id`, `channel`, `provider`, `status`, `attempts`, `last_attempt_at`, `error`, `provider_ref`
- **Inbox Schema:** `inbox_id`, `party_id`, `messages[]`, `unread_count`, `filters[]`
- **Support Ticket Schema:** `ticket_id`, `party_id`, `subject`, `description`, `priority`, `status`, `assigned_to`, `created_at`, `resolved_at`, `sla_due_at`

---

## Capabilities

| Capability | Description | Owner |
|------------|-------------|-------|
| `communication.send` | Send a message | Communication |
| `communication.conversation.create` | Create a conversation | Communication |
| `communication.template.render` | Render a template | Communication |
| `communication.delivery.track` | Track delivery status | Communication |
| `communication.inbox.query` | Query inbox | Communication |
| `communication.ticket.create` | Create support ticket | Communication |
| `communication.ticket.resolve` | Resolve support ticket | Communication |

---

## Laws & Invariants

- **LAW-015 (Technology Agnostic):** Communication channels are adapters chosen by configuration.
- **LAW-016 (Contextual Distribution):** Communication preferences resolve down place hierarchies.
- **CEL-20 (Technology Is Adapter):** No vendor dependency outside adapter layer.
- **CEL-21 (Context Resolves Down):** Communication settings inherit down, not up.

---

## UMB References

- **UMB-011:** Publication Architecture (multi-format message rendering)
- **UMB-012:** Synchronization Architecture (conversation sync)
- **UMB-016:** Control Tower Architecture (communication health)

---

## Implementation References

- **Python Engine:** `related/ucos-consolidation/engine/runtime/messaging.py` (partial)
- **JS Platform:** `lib/mailer.js`, `lib/conversations.js`, `lib/helpdesk.js`, `lib/notifications.js`
- **Routes:** `lib/routes/communication.js`, `lib/routes/conversations.js`, `lib/routes/helpdesk.js`
- **Tests:** `test/mailer.js`, `test/conversations.js`, `test/helpdesk.js`

---

## Registry Mapping

```json
{
  "foundation": "Communication",
  "domains": ["Messages", "Email", "SMS", "Chat", "Conversations", "Inbox", "Calls", "Voice", "WhatsApp", "Feedback", "Support Tickets", "Helpdesk"],
  "owner": "Communication",
  "primitives": ["message", "conversation", "channel", "template", "delivery", "inbox", "support_ticket"],
  "capabilities": ["communication.send", "communication.conversation.create", "communication.template.render", "communication.delivery.track", "communication.inbox.query", "communication.ticket.create", "communication.ticket.resolve"]
}
```

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*