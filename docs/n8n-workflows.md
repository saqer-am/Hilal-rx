# n8n Workflow Notes

Use n8n as the visible agent graph. Lovable should call n8n in the final demo,
and n8n should call the Replit API.

## Workflow 1 - Case Creation And Referral

1. Webhook
   - Method: POST
   - Path: `/webhook/hilal`

2. Optional LLM Parse
   - Purpose: free-text medication list to known profile IDs.
   - It may only output IDs returned by `GET {REPLIT_BASE_URL}/api/profiles`.
   - It must not decide schedules, doses, risks, or rescues.

3. HTTP Request - Solver
   - Method: POST
   - URL: `{REPLIT_BASE_URL}/api/case`
   - Body:

```json
{
  "window_key": "long_fast_stress",
  "medication_ids": [
    "metformin_500_bd",
    "atorvastatin_20_od",
    "omeprazole_20_od",
    "gliclazide_mr_od",
    "demo_tds_oral"
  ],
  "demo_mode": true,
  "auto_refer": true
}
```

4. IF
   - Condition: `{{$json.feasible}}`

5a. Gmail - Feasible Branch
   - Subject: `HILAL Rx - schedule proposal for review`
   - Include case_id, review_url, medications, escalations, and demo_warning.

5b. Gmail - Infeasible Branch
   - Subject: `HILAL Rx - NO VALID SCHEDULE - review required`
   - Include case_id, review_url, blocking_constraints, and proof verbatim.

6. Google Sheets
   - Append audit row: timestamp, case_id, feasible, status,
     blocking_constraints, review_url.

7. Respond To Webhook
   - Return the JSON from the Replit API back to Lovable.

## Workflow 2 - Approved Reminders

Keep this as a separate workflow so the approval gate is visible.

1. Webhook
   - Input: case_id.

2. HTTP Request
   - POST `{REPLIT_BASE_URL}/api/case/{case_id}/reminders`

3. IF
   - If response is 403, stop and log "not approved".
   - If response is 200, continue.

4. Google Calendar
   - Create one event per returned reminder.

5. Google Sheets
   - Append audit row: timestamp, case_id, action, event_count.

## Demo Checklist

- Wake the Replit URL before recording.
- Run Patient 1, then Patient 2, then Patient 3.
- Patient 3 should show London / 15 h fast / 9 h eating window.
- Replace `demo_tds_oral` with a real sourced TDS SPC profile before submission.
- Screenshot the n8n graph.
- Keep the pharmacist email tab open.
- Keep a fallback recording.
- Keep a screenshot of `42 passed` tests.
