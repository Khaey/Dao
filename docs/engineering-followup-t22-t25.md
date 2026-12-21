# D.A.O. engineering follow-up — T22 to T25

Status: implementation merged in #783; DEV migration parity recorded in #788. Final DEV verification and T21 evidence are tracked in #664.

## T22 — notifications

Engineering activity uses the existing `public.notifications` table, `dao_private.emit_internal_notification`, `dao_private.notification_visible`, and `public.my_notifications_s2`. The migration adds source events to the existing channel; it does not create an outbox, notification table, private-message path, or second RFI engine.

| Source event | Recipient | Notification kind | Source link |
| --- | --- | --- | --- |
| Mandate proposed / accepted / revoked | Professional / Client / Professional | `engineering_mandate_received` / `engineering_mandate_accepted` / `engineering_mandate_revoked` | Mandate |
| Study submitted / correction requested | Client / Professional | `engineering_study_submitted` / `engineering_study_correction_requested` | Study |
| Engineering-study question / answer | Counterparty / original question author | `engineering_question_received` / `engineering_question_answered` | Question |
| Inspection scheduled / report submitted | Client | `engineering_inspection_scheduled` / `engineering_report_available` | Inspection |
| Existing reserve correction or scope proposal | Client / other party | `decision_expected` | Existing C8 decision |

The RFI trigger is limited to questions linked to an engineering study. Publication RFI keeps its existing notification handler. Reads re-check the live project and source object, current account/workspace, role, and relevant source event. Notification payloads carry IDs and workspace only; the rendered label is fixed by the shared TypeScript contract. Links are rebuilt from UUIDs and the allowlist, with anchors on the corresponding mandate, study, question, inspection, or C8 decision surface.

## T23 — read projection

`public.engineering_followup_v1(project_id, limit)` is a read-only JSON projection. `limit` is clamped to 1–200. It returns:

- `mandates`: current and closed mandates with responsibility, actors, dates, status, and mandate event history;
- `studies`: expected deliverables, status, event history, and linked document revision IDs/version numbers/status;
- `missions`: expert assignment, scope, result expected, status, and event history;
- `inspections`: scheduled/actual visit data, report status, findings, and inspection event history;
- `decisions`: the existing `project_decisions_v1` projection when project access permits it; it is `null` for mandate-only professional access;
- `viewerRole` and `truncated`.

The projection reads the existing mandate, study, document-dossier, mission, inspection, findings, and C8 decision sources. It creates no alternate status, evidence, decision, or correction record. Source rows are filtered by the same Client/mandate/expert actors used by their existing read policies; a professional without project access receives only their own mandate and mission records. An archived or inaccessible project is rejected. This endpoint does not grant authority to accept decisions, edit budgets, or certify legal/regulatory receipt.

## T21 — C8 integration boundary

CORD owns the #619 presentation and existing C8 surfaces. DEV 7 does not replace those components or introduce a second report/schedule/budget source. The requested C8 contract is tracked in #619: RPC and fields for Aujourd’hui, Travaux, Planning, and Budget; source links; declared/observed/accepted states; and the intervenant integration point. T21 remains pending until this contract is aligned and the remaining screen integrations are verified.

## T24 — regression evidence

The engineering qualification model test exercises notification creation and live listing for mandate receipt/acceptance, study submission/correction, study RFI receipt/answer, inspection schedule/report, and source/target identifiers. It also checks read-projection scope for Client, assigned professional, and unrelated account, plus cross-Client expert isolation inherited from the earlier T24 case. Existing CI and DEV evidence from T17–T20 and PR #778 are reused; this branch does not claim their tests were rerun on DEV.

## T25 — delivery conditions

The implementation is deliverable only after the branch has passed the repository’s three required checks, its migrations are present in the DEV parity ledger, `deploy-dev` and authenticated smoke checks succeed on the exact merge SHA, and the relevant DEV recipes pass. No manual DEV schema mutation is part of this mission. The final issue update must record the exact SHA, CI run/check names, parity result, recipe evidence, and any T21 dependency still owned by CORD.

## T21 — integration into the existing project surfaces

The Client reads `engineering_followup_v1` from the existing project page. Aujourd’hui shows active mandates and pending studies; Travaux shows scoped studies and missions; Planning uses only recorded deadlines and visits; Décisions links existing C8 reserves to submitted findings; Preuves distinguishes approved documents from expert observations. Budget keeps the existing financial authority and explicitly separates technical observations from payment authorization.

The public projection adds names for the project owner and links only approved documents readable by that owner. It does not create a new report, decision queue, price authority or storage. Source links open the existing Équipe or execution sections. The Client retains all commercial, legal and payment decisions. The projection is bounded; the UI signals truncation. DEV acceptance for the diaspora scenario is tracked in #664.
