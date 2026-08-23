# CRM Exoboost — what is left

State verified live on 22 August 2026 against Airtable, Shopify and the code in
production (`ca49778`). Nothing here is inferred from documentation: every line
was checked in the data.

See `CHECKPOINT.md` for what to do next, `HANDOFF.md` for context and traps,
`docs/sources/` for Lukas's own process documents (message bodies, triggers, open legal points).

---

## A. Waiting on someone else

| # | What | Who | Blocks |
|---|---|---|---|
| A1 | **Damage schedule** | Lukas (probably Gauthier) | Steps 8, 9 and 10 end to end. Load bearing for the whole retention flow |
| A2 | **Replacement value per device** | Lukas | The D+5 formal notice mail |
| A3 | **User accounts** for retention approval | Lukas | Step 10 entirely. One shared password today |
| A4 | **5 serial numbers**: Pro 1, Pro 2, Carbon 2, Ultra 1, Ultra 2 | Lukas | Fleet traceability. Verified: still empty |
| ~~A5~~ | ~~17 email templates~~ | — | **Wrong, withdrawn 23/08.** The templates exist: `docs/sources/email-templates-v3.md`, 10 emails and 13 WhatsApp messages, bodies verbatim from Lukas. Airtable is empty because nobody entered them. Moved to C3 as our own data entry |
| A6 | **Review link** (a constant) | Lukas | The review request mail |
| A7 | Is `SAV / Réparation` the "out of service" status? Which incidents trigger it? | Lukas | The fleet status calculation, decision 2 |
| A8 | Does `PARTIALLY_REFUNDED` count as paid? | Lukas | The fleet status calculation. Real case: **#1009 is exactly in that state** |
| A9 | **Chronopost account number**, and whether return labels are issued under it. How labels are produced today | Karol | Nothing critical. See below |

### Chronopost, resolved 23/08

Karol said "there is no Chronopost API". He means Chronotrace, the customer-service portal,
which is not one. Two real routes exist:

- **La Poste Suivi v2** (Okapi, `developer.laposte.fr/products/suivi/latest`). REST, JSON, API
  key, free tier, sandbox. Explicitly harmonises Chronopost shipments. **Self-serve, take this.**
- **Chronopost `TrackingServiceWS`** (SOAP, `ws.chronopost.fr/tracking-cxf/TrackingServiceWS`).
  Richer events, but needs the contract number and a password Chronopost has to enable.

Neither is push. Both poll, as the proposal assumed.

**This is not a blocker and package 6 is off the critical path.** Tracking drives two cosmetic
WhatsApp messages plus one thing that matters: silencing the late sequence so a formal notice
never reaches someone who already returned the device. The queue-and-approve gate Lukas asked
for already prevents that. Tracking only reduces how many false messages a human has to kill.

Build package 3 first, wire La Poste Suivi v2 in afterwards.

**Open question nobody has costed:** step 7 needs the *return* label's tracking number, not the
outbound one. If labels are made by hand in the Chronopost portal, someone has to type that
number into the CRM. No field and no workflow exists for it yet.

## B. Waiting on Saad

| # | What | Verified state |
|---|---|---|
| B0 | **Option A or B on the fleet status** | Blocks deployment. See `CHECKPOINT.md` section 2 |
| B1 | Delete the duplicate Shopify customer `10251746836643` | **Still present**, 0 orders. The real one is `10236989669539`, 1 order |
| B2 | Theme blocked slots (`blocked_go/pro/carbon/ultra`) | **Still empty.** The site ignores stock and would accept one order too many. Decision: maintained by hand, or computed from the CRM |
| B3 | Authorise the n8n MCP `srv1048592` | Impossible in a non interactive session. Without it, eligibility cannot be wired |
| B4 | Assign a machine to the rentals that have none | **7 rentals out of 11.** The planning cannot detect conflicts without it |
| B5 | Approve the visual result before each deploy | Standing rule, not a one off task |

## C. Build, in order

### Package 1 — Foundations, no external dependency
- [x] **Payment status** field on LOCATIONS. Did not exist: the sync read `displayFinancialStatus`, used it only to discard EXPIRED/VOIDED, then buried it in a text note. Without this field, Lukas's "computed from paid rentals" rule is unimplementable
- [x] **Signature axis**: status, sent date, signed date, PDF link. Signature leaves the `Étape` field
- [~] ~~Extend `Étape`~~ — deliberately dropped. Step 0 concerns a device, not a rental; step 10 already has `Litige état (9.1)`. Modifying a select referenced by 11 records is the riskiest schema operation available, and nothing in package 1 needs it
- [x] Missing fields: first name, replacement value, proposed amount, approved amount, approved by, approval date, incident resolution
- [x] **Computed fleet status** from paid rentals + the incident register. Must also read `Issue`: without it a machine sold to a customer comes back as Available on the next sync
- [ ] **Signature badge + "unsigned" filter** in Planning (explicit Lukas request)
- [ ] Device intake questionnaire on the Parc tab, reusing the 7 existing categories
- [ ] ~~Damage picker~~ — blocked on A1

### Package 2 — Pipeline, milestone half
- [ ] Timeline derived from the date fields that already exist, no event table
- [ ] Card: last action + date, and anything pending in the alert colour
- [ ] Panel: full chronological timeline
- Works immediately on historical rentals, unlike an event table

### Package 3 — Send engine (keystone, unblocks 11 of 20 tasks)
- [ ] Periodic worker over `COMMUNICATIONS`: takes `À envoyer` rows whose date has passed, sends, flips to `Envoyé`
- [ ] Schedulers: D+1 / D+3 signature, D-24h, 8pm then daily at 10am for late returns
- [ ] Enter the templates into `MODELES MESSAGES`: 10 emails and 13 WhatsApp, from `docs/sources/`. Only two bodies are incomplete, 7TER needs A2 and 9BIS needs A1
- [ ] **GSM + single segment validation** in the template editor. Tested: achievable at 132-155 characters. Note this is not "strip all accents": é è à ù ì ä ö ñ ü and É Ä Ö Ñ Ü Ç pass; î ê ô û â, lowercase ç and À do not
- [ ] Reconcile the 11 existing SMS against the 7 in V11

### Package 4 — Pipeline, message half
- [ ] Render `COMMUNICATIONS` rows in the timeline. Nearly free once package 3 exists

### Package 5 — Shopify writes
- [ ] Deposit refund, full and partial
- [ ] **Balance calculation**: late days and unpaid extensions come off the deposit. That is the billing mechanism Lukas chose, not just a closing step
- [ ] The deposit is already captured as a second order line, not a card hold. So "take it from the deposit" is a subtraction from the refund, not a new charge

### Package 6 — Chronopost (off the critical path, see the note in section A)
- [ ] Poll La Poste Suivi v2 for shipped rentals, fire steps 5 and 7
- [ ] A field for the **return** label tracking number, plus how it gets entered
- [ ] Relay point search and label generation, only if labels stop being made by hand

### Package 7 — The rest
- [ ] Electronic signature (Lukas confirmed unsigned does not matter, so low priority)
- [ ] Invoices, inbound mail
- [ ] Self-serve extension payment link (Lukas: light version first, take it from the deposit)

---

## D. Settled, off the list

- **Pricing grid** — validated by Lukas and Gauthier on 22/08, `Loyer final` is no longer blocked
- **Sunday** — lockers allow a drop-off, nothing to change in the configurator
- **Corrections 1 to 5** — Lukas decided on 22/08: signature axis OK, computed status OK, self-serve extension option A but light version first, cancellation and end branches postponed to V12, SMS single segment
- **Airtable schema write access** — fixed on 21/08, it was the account permission level
- **#1008 and #1010 missing from the CRM** — false alarm. They are **sales**, not rentals: no `Dates/Modele/Ref` attributes, no deposit line. The sync correctly excludes them
- **#1014 "Unfulfilled"** — false alarm. **Every** order in the store is Unfulfilled, including closed rentals. Shopify's fulfilment status is simply not used
