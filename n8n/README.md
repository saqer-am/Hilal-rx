# HILAL Rx n8n workflow pack

These workflows add delivery automation around HILAL's existing clinical and
arithmetic controls. They do not make decisions, change a prescription, relax a
constraint, verify a professional, or bypass a review token.

## Included workflows

| File | Purpose | HILAL secret |
|---|---|---|
| `hilal-lifecycle-notifications.json` | New referral, completed review and reviewed-reminder notifications | `HILAL_N8N_EVENTS_WEBHOOK_URL` |
| `hilal-clinic-queue.json` | Ranked morning queue containing non-clean cases only | `HILAL_N8N_CLINIC_WEBHOOK_URL` |
| `hilal-external-pharmacy.json` | Sends the exact patient-reviewed pharmacy email after a second confirmation | `HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL` |

## Import and configure

1. In n8n, choose **Import from File** and import all three JSON files.
2. Open each Code node and replace `REPLACE_WITH_HILAL_N8N_WEBHOOK_KEY` with a
   strong random value. Use the same value in Replit Secrets.
3. Replace `YOUR_DEMO_EMAIL@example.com`, `YOUR_PHARMACY_EMAIL@example.com` and
   `YOUR_SENDER_EMAIL@example.com` with addresses you control for the judged
   demo.
4. Attach an SMTP credential to every **Send Email** node. Gmail can be used by
   creating an app password and configuring n8n's SMTP credential.
5. Activate all three workflows. Copy each workflow's **Production URL**, not
   its temporary test URL.
6. Add the following Replit Secrets and restart the API:

   ```text
   HILAL_N8N_WEBHOOK_KEY=<the same strong value used in every workflow>
   HILAL_N8N_EVENTS_WEBHOOK_URL=https://YOUR_N8N_HOST/webhook/hilal-lifecycle-events
   HILAL_N8N_CLINIC_WEBHOOK_URL=https://YOUR_N8N_HOST/webhook/hilal-clinic-queue
   HILAL_N8N_PHARMACY_OUTREACH_WEBHOOK_URL=https://YOUR_N8N_HOST/webhook/hilal-external-pharmacy
   HILAL_PUBLIC_APP_URL=https://YOUR_PATIENT_APP_URL
   ```

7. Check HILAL's wiring:

   ```bash
   curl https://YOUR_API_URL/api/automation/status
   curl https://YOUR_API_URL/api/intelligence/status
   ```

## Demo sequence

1. Open the patient app and send a tight or impossible case to the pharmacist.
   n8n emails the pharmacist a secure review link.
2. Open the pharmacist demo, inspect the arithmetic and provenance, then issue a
   demo decision. n8n emails the patient that the case was updated.
3. Release reviewed reminders. n8n sends the reminder-ready notice without
   modifying any dose or time.
4. In **Help now**, draft an external-pharmacy message. Review it, tick the
   second confirmation and send it. n8n delivers that exact text and returns a
   receipt to HILAL.
5. Run Clinic Autopilot and notify the queue. Only non-clean cases are sent.

## Safety boundary

Every lifecycle event carries an explicit authority envelope. The imported
workflows reject events whose envelope does not say all of the following:

```text
notification_only: true
can_make_clinical_decision: false
can_change_prescription: false
```

The external-pharmacy workflow additionally requires a patient-confirmed event
and refuses to compose or alter the message. HILAL records `SENT` only after n8n
returns a delivery receipt. Repeated sends are idempotent.
Delivery receipts come from each workflow's final node, so rejected or failed
events return an HTTP error rather than an ambiguous success response.

Do not put API keys inside the workflow payload, email body, Git repository or
screenshots. n8n credentials and Replit Secrets should hold them.
