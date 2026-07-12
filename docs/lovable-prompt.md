# Lovable Prompt

Replace `{REPLIT_BASE_URL}` with the live Replit URL before pasting.

```text
Build a bilingual English/Arabic medical scheduling app called HILAL Rx.

Backend base URL: {REPLIT_BASE_URL}

The app is a pharmacist-review workflow for Ramadan medication scheduling.
It must never diagnose, change doses, or release medication times before the
backend says they are approved.

Screens:

1. Intake "/"
- Mobile-first clinical interface.
- Header with HILAL Rx and EN/AR language toggle.
- Arabic must use true RTL layout.
- Fetch GET {REPLIT_BASE_URL}/api/demo/patients.
- Show the three preloaded demo patients as selectable rows.
- Patient 3 is the money-shot fixture and should visibly show London, a 15 h
  fast, and a 9 h eating window.
- Also fetch GET {REPLIT_BASE_URL}/api/profiles for a manual multi-select mode.
- Primary action: "Check schedule".

2. Confirm "/confirm"
- Show selected patient or selected medication list.
- Show city/window details from the fixture.
- Human confirmation button: "Confirm medication list".
- On confirm, call POST {REPLIT_BASE_URL}/api/demo/patients/{key}/case for demo
  patients, or POST {REPLIT_BASE_URL}/api/case for manual selection.

3. Case "/case/:id"
- Fetch GET {REPLIT_BASE_URL}/api/case/:id.
- Always show demo_warning if present.
- Always show escalations if present.
- Show medications and each medication's constraint_summary.
- If feasible is false:
  - Show "NO REVIEWABLE SCHEDULE FOUND".
  - Render proof in a large monospace block.
  - List blocking_constraints.
- If feasible is true:
  - Show "DRAFT - NOT APPROVED BY A PHARMACIST".
  - Show constraints only.
- Never display medication times unless the API returns a schedule array.
- Button: "Send to pharmacist for review" calls POST refer_endpoint.

4. Review "/review/:token"
- Fetch GET {REPLIT_BASE_URL}/api/review/:token.
- This is the pharmacist view.
- Show medicines, source_document, source_section, status, verified_by.
- Show schedule if present, or proof if infeasible.
- Four actions:
  - Approve: POST /api/review/:token/approve with {"note": "..."}
  - Revise: POST /api/review/:token/revise with {"note": "..."}
  - Reject: POST /api/review/:token/reject with {"note": "..."}
  - Select rescue: POST /api/review/:token/select-rescue with
    {"rescue_id": "demo_od_rescue"}
- After approval, show the approved schedule.

Design:
- Clean clinical tool, not a wellness app.
- Deep green, white, warm sand, strong red only for impossible schedule.
- Use one subtle crescent motif only.
- Cards should be compact and readable.
- The UNSAT proof is the visual centrepiece.
- Mobile-first with desktop layout that feels like a professional dashboard.

Critical rules:
- Never invent medication names, doses, schedules, source claims, or rescue IDs.
- Never compute medication times in the frontend.
- Never show schedule times if schedule is null.
- Display "DEMONSTRATION ONLY" warning wherever demo_warning is returned.
```
