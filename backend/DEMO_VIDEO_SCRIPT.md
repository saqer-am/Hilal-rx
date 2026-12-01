# HILAL Rx - 2:30 Demo Video Script

Record the deployed application in one take where possible. Use synthetic demo data. Keep the browser zoom between 90% and 110% and make every output readable.

## 0:00-0:15 - Problem

**Screen:** HILAL calibration page.

**Voice:** “Medication apps usually ask what time to send a reminder. HILAL asks the harder question: can the regimen your prescriber gave you fit between iftar and Fajr on every night of the fast?”

## 0:15-0:30 - Moving Boundary

**Action:** Change Riyadh to London or change the calculation method. Let the live preview update.

**Voice:** “The boundary is not fixed. HILAL calculates every night offline from the city, calculation method, and the user’s mosque offsets.”

## 0:30-0:42 - Prescription Boundary

**Screen:** Rx Mirror or medicine selection.

**Voice:** “The regimen is prescriber-authorised input. HILAL can compile entered text and match an exact product, but every line still requires confirmation. It never invents a medicine, dose, or frequency.”

If no vision provider is configured, say “bounded parser,” not “AI OCR.”

## 0:42-1:15 - Live Evidence Run

**Screen:** `/evidence` with `Arithmetic collision` selected.

**Action:** Click `Run live evidence`. Leave the five real timing rows visible.

**Voice:** “This is not a prerecorded result. The app is calling the running backend now: first the runtime boundary, then prescription matching, the source gate, thirty moving windows, and finally OR-Tools CP-SAT plus the failure-proof engine.”

## 1:15-1:38 - Money Shot

**Screen:** The completed arithmetic record.

**Voice:** “This is a real, source-reviewed cefalexin product on a London long-fast window. Three doses eight hours apart need sixteen hours of span. The tightest eating window here is three hours fifty-five. Sixteen is greater than three fifty-five, so the regimen cannot fit by timing alone. HILAL proposes no clinical change.”

Do not call the profile pharmacist-verified. The visible status is `SOURCE_REVIEWED`.

## 1:38-1:55 - Month-Level Intelligence

**Action:** Briefly show the result forecast or switch to the pharmacist-review scenario.

**Voice:** “For cases that nearly fit, HILAL finds the first failure, the tightest night, and the minimum arithmetic concession that would cover the whole fast. That number is a requirement, not a recommendation.”

## 1:55-2:15 - Human Authority

**Screen:** Sign in to the synthetic verified-pharmacist demo and open `/pharmacist`.

**Action:** Show professional verification status and Clinic Autopilot’s ranked queue.

**Voice:** “Clean fits stay with the patient. Tight and impossible cases enter a separate pharmacist workspace. The backend verifies the role. An override cannot bend the maths; it changes a named premise, records who changed it and why, then runs the solver again.”

## 2:15-2:30 - Close

**Screen:** Return to the evidence room or the final patient result.

**Voice:** “Other apps remind you when to take medicine. HILAL proves whether the prescribed regimen can fit inside every night of the fast, and records exactly what a pharmacist changes when it cannot. Times only. No invented dose. No silent override.”

## Recording Proof Checklist

- The URL is visibly the deployed application, not localhost.
- The live evidence button is clicked on camera.
- The execution timings change on the run.
- The source status is readable.
- The arithmetic proof is readable.
- The pharmacist portal uses only synthetic patient data.
- No claim is made that an unconfigured provider ran.
- The screenshots uploaded to Kanz match this exact build.
