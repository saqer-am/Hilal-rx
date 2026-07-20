# HILAL Rx n8n workflow pack

n8n adds notification delivery and orchestration around HILAL's clinical and
arithmetic controls. It cannot decide, approve, reject, prescribe, relax a
constraint, verify a professional, or change a dose or time.

## Current cloud workflow

The judged-demo gateway is deployed and published in n8n Cloud:

- Workflow: `HILAL Rx - Automation gateway`
- Workflow ID: `NZTojuAvETfiGbm2`
- Production webhook: `https://hilalrx.app.n8n.cloud/webhook/hilal-automation`
- Sanitized source: `hilal-automation-gateway.json`
- Demo delivery store: n8n Data Table `HILAL Demo Notification Outbox`

The gateway handles all five bounded events through one authenticated webhook:

- `HILAL_PATIENT_REFERRAL_CREATED`
- `HILAL_PHARMACIST_REVIEW_COMPLETED`
- `HILAL_REVIEWED_REMINDERS_READY`
- `HILAL_CLINIC_QUEUE_READY`
- `HILAL_EXTERNAL_PHARMACY_SEND_CONFIRMED`

The published canvas now contains 17 nodes arranged into three visible stages:

1. **Authenticated ingress** validates the bearer credential, schema, event
   identity, idempotency key and notification-only authority envelope.
2. **Five explicit event-policy routes** independently check the intended
   audience and safety invariant for referrals, review outcomes, reminder
   release, clinic queues and patient-confirmed pharmacy handoffs. Unknown
   events terminate at a dedicated HTTP `422` response.
3. **Audited delivery** re-checks the authority boundary, upserts demo receipts
   by idempotency key and keeps non-demo delivery behind the provider gate.

The five supported routes and the unsupported-event fallback were exercised as
live n8n test executions after publication on 20 July 2026.

Every request must use schema `hilal.automation.v1`, include an event ID and
idempotency key, and carry this exact authority envelope:

```text
notification_only: true
can_make_clinical_decision: false
can_change_prescription: false
```

The gateway rejects an invalid key, unknown event, incomplete event identity,
missing authority boundary, or unconfirmed external-pharmacy draft. External
pharmacy text is stored exactly as the patient reviewed it; n8n does not rewrite
it.

## Demo and production behavior

`demo_mode: true` events are upserted by idempotency key into the visible n8n
demo outbox. The webhook returns a stable receipt such as:

```json
{
  "status": "DELIVERED",
  "provider_message_id": "n8n-demo-outbox-<idempotency-key>",
  "provider": "N8N_DEMO_OUTBOX",
  "notification_only": true,
  "clinical_authority": false
}
```

`demo_mode: false` returns HTTP `503 PROVIDER_NOT_CONFIGURED`. This is
intentional: no SMTP, Outlook, SMS, or WhatsApp credential currently exists in
the n8n account, so the workflow refuses to claim a real message was sent.
Attach a real provider before using non-demo delivery.

Successful and failed execution payloads are not retained in n8n execution
history. The demo outbox stores only the bounded notification fields needed for
the judged demonstration.

## Replit configuration for the judged demo

Use the same production URL for all three backend dispatch channels:

```text
HILAL_N8N_EVENTS_WEBHOOK_URL=https://hilalrx.app.n8n.cloud/webhook/hilal-automation
HILAL_N8N_CLINIC_WEBHOOK_URL=https://hilalrx.app.n8n.cloud/webhook/hilal-automation
HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL=https://hilalrx.app.n8n.cloud/webhook/hilal-automation
HILAL_N8N_WEBHOOK_KEY=<value stored outside Git>
HILAL_PUBLIC_APP_URL=<patient frontend URL>
```

The final shared webhook key is stored locally at
`C:\Project Local\project\HILAL_N8N_WEBHOOK_KEY.txt`. Never commit, paste into a
workflow export, or show this value in screenshots. Add it to Replit Secrets.

After setting the secrets, restart the API and check:

```bash
curl https://YOUR_API_URL/api/automation/status
curl https://YOUR_API_URL/api/intelligence/status
```

## Demo sequence

1. Send a tight or impossible patient case to the pharmacist.
2. Open the n8n Data Table and show the referral receipt.
3. Complete the review in the pharmacist portal and show the patient-update
   receipt upserted into the outbox.
4. Release reviewed reminders and show the reminder-ready receipt.
5. Run Clinic Autopilot and notify the queue; only non-clean cases are composed.
6. In **Help now**, review and confirm an external-pharmacy message. The exact
   patient-approved text reaches the outbox and returns a stable receipt.
7. Point to the production branch: without a real provider credential it returns
   503 instead of manufacturing a delivery claim.

## Optional provider-specific templates

The original three SMTP templates remain available for a future real provider:

| File | Purpose |
|---|---|
| `hilal-lifecycle-notifications.json` | Referral, review-completed and reminder-ready emails |
| `hilal-clinic-queue.json` | Pharmacist morning-queue email |
| `hilal-external-pharmacy.json` | Exact patient-confirmed external-pharmacy email |

These templates stay inactive until their placeholders are replaced and an SMTP
credential is attached. They are not needed for the credential-free judged-demo
outbox.
