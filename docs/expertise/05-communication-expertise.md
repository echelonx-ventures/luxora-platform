# Communication Domain Expertise Model

**Foundation:** Communication
**Architecture Domain:** Runtime
**Canonical Owner:** Communication
**Registry Entry:** `_registry/business-domains.json` → foundation: "Communication"
**Status:** Documented
**Date:** 2026-12-02

---

## Purpose

This document defines the expertise model for the Communication foundation. The Communication foundation governs messages, email, SMS, chat, conversations, inbox, calls, voice, WhatsApp, feedback, support tickets, and helpdesk. Expertise in this domain covers the design, implementation, and governance of communication systems.

---

## Expertise Areas

### 1. Message Transport & Delivery
- **Email**: SMTP, transactional, marketing, deliverability, DKIM/SPF/DMARC
- **SMS/MMS**: Carrier routing, short codes, toll-free, 10DLC, compliance
- **Push notifications**: APNs, FCM, web push, rich media, silent pushes
- **Chat/IM**: WebSocket, XMPP, Matrix, in-app messaging, presence

### 2. Conversation Management
- **Threading**: Conversation IDs, participant management, history
- **Omnichannel**: Unified inbox, channel switching, context preservation
- **State machine**: Open, assigned, waiting, resolved, closed
- **SLA & routing**: Skills-based, round-robin, priority, escalation

### 3. Voice & Real-time
- **VoIP**: SIP, WebRTC, codecs, quality monitoring
- **Call control**: IVR, queuing, recording, transcription, analytics
- **Conferencing**: Multi-party, screen share, recording
- **Emergency**: E911, location, priority routing

### 4. Template & Content Management
- **Templates**: Variable substitution, localization, A/B testing
- **Rich content**: HTML, Markdown, interactive elements, attachments
- **Compliance**: Opt-in/opt-out, unsubscribe, consent records
- **Personalization**: Dynamic content, liquid templates, ML recommendations

### 5. Feedback & Support Operations
- **Ticket lifecycle**: Creation, triage, assignment, resolution, CSAT
- **Knowledge base**: Article management, search, analytics, gaps
- **Automation**: Macros, triggers, bots, suggested replies
- **Reporting**: Volume, response time, resolution rate, sentiment

---

## Knowledge Primitives

| Primitive | Description | CKO Kind | Authority |
|-----------|-------------|----------|-----------|
| `ChannelConfig` | Channel-specific configuration | STANDARD | ARCHITECTURAL |
| `MessageTemplate` | Reusable message template | STANDARD | ENGINEERING |
| `ConversationPolicy` | Routing, SLA, escalation rules | POLICY | CONSTITUTIONAL |
| `ConsentRecord` | Communication consent/preferences | FACT | CONSTITUTIONAL |
| `DeliveryReceipt` | Proof of delivery/read | EVIDENCE | ENGINEERING |

---

## Capabilities

| Capability ID | Description | Confidence Basis |
|---------------|-------------|------------------|
| `communication.send` | Send messages across channels | Delivery rate benchmarks |
| `communication.route` | Route conversations per policy | Routing engine certification |
| `communication.template` | Manage message templates | Template validation tests |
| `communication.consent` | Manage communication consent | Consent audit trail |
| `communication.analyze` | Analyze communication metrics | Analytics pipeline validation |

---

## Evolution Rules

1. **Channel configs require architectural authority** — CEL-05
2. **Consent records are immutable once given** — Only revocation allowed (SUPERSESSION)
3. **Templates versioned for A/B testing** — New versions via registration
4. **Conversation policies require constitutional ratification** — CEL-05
5. **Delivery receipts are append-only evidence** — CEL-04

---

## Cross-Domain Contracts

| Domain | Contract | Description |
|--------|----------|-------------|
| **Identity** | `communication.recipient` | Recipient identity via Identity foundation |
| **Party** | `communication.party` | Party preferences via Party foundation |
| **Audit** | `communication.audit` | Communication logs via Audit foundation |
| **Compliance** | `communication.consent` | Consent management via Compliance foundation |
| **Knowledge** | `communication.cko` | Templates as CKOs via Knowledge foundation |

---

## Registry Mapping

```json
{
  "foundation": "Communication",
  "domains": ["Runtime", "Messaging", "Email", "SMS", "Chat", "Voice", "Support"],
  "owner": "Communication",
  "primitives": ["ChannelConfig", "MessageTemplate", "ConversationPolicy", "ConsentRecord", "DeliveryReceipt"],
  "capabilities": ["communication.send", "communication.route", "communication.template", "communication.consent", "communication.analyze"]
}
```

---

## Implementation References

- **Python Engine**: `related/ucos-consolidation/engine/runtime/communication.py`
- **JS Platform**: `lib/communication.js`
- **Routes**: `lib/routes/communication.js`
- **Tests**: `test/communication.test.js`

---

## Certification Requirements

| Requirement | Standard | Verification |
|-------------|----------|--------------|
| Delivery guarantees | CEL-03 | Transport certification |
| Consent enforcement | CEL-09 | Consent audit trail |
| Template integrity | CEL-17 | Generated template verification |
| SLA compliance | CEL-11 | Routing engine metrics |
| PII protection | CEL-18 | Compliance mapping |

---

*This document is a projection of the registry. Run `npm run registry` after registry changes to regenerate.*