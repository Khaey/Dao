# #1114 — V2 group invitation (DEV 21, draft)
- A03: one principal id identifies an artisan group; existing canonical invitation, optional email, link copy and WhatsApp; no automatic sending. The registration/preview token returns no project data to its bearer before confirmation.
- A05: authenticated eligible contractor claims; owner approves the exact account (or revokes). Acceptance uses existing invitation response, atomic attachment of all group lots, never a second membership engine. Verified email still required when supplied, plus explicit identity confirmation for V2 only.
- RLS: new V2 contractors read assigned request rows and versions, never another private group. Owner/staff unchanged; existing legacy projects unaffected. Private notebook remains owner-only.
- E-mail preview for owner resolves project ID for the existing email delivery authorization, but no private content is sent. Token remains one-use/7 days. No provider configuration altered.
- Validation: PGlite fresh schema plus legacy, grouped scope, stolen token, wrong owner, decline/revoke, no direct access; real JWT race test added; CI and signed visual review required.
- Remaining: explicit mixed consultation and direct agreement/follow-up, and wider surface review. Neither invitation nor group assignment creates a contract, payment or publication.
