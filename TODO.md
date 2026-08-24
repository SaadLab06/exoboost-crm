# CRM Exoboost — what is left

State verified live on **24 August 2026** against Airtable, Shopify, the production
n8n instance and the code in production (`ca49778`). Nothing here is inferred from
documentation: every line was checked in the data. Section D holds Lukas's answers
of 23 August, section E the n8n findings of 24 August.

See `CHECKPOINT.md` for what to do next, `HANDOFF.md` for context and traps,
`docs/sources/` for Lukas's own process documents (message bodies, triggers, open legal points).

---

## 0. The gap between built and working

**19 commits are written, tested and shipped nowhere.** Production still runs
`ca497787`, tag `deploy-20260822-1123`. GitHub was equally behind until 24 August,
now pushed. Ten test suites pass locally, `test-write.js` excluded because it writes
to the live base.

Invisible to Lukas until a deploy happens:

- computed fleet status everywhere, manual entry removed (`de96de1`)
- unsigned contract badge and its filter in Planning (`b946e94`)
- the 21 Email and WhatsApp templates seeded into Airtable, GSM segment counter (`1f9cc33`)
- the relance queue engine, `rental.js` and `scheduler.js` (`ba03d88`, `f0dce3d`)

Blocked only by B5, your eyeball on the Parc and Planning tabs. Nothing technical
stands in the way. **This is the highest value action on the list.**

---

## A. Waiting on someone else

| # | What | Who | Blocks |
|---|---|---|---|
| ~~A1~~ | ~~Damage schedule~~ | — | **Deferred by Lukas 23/08.** "Do not lose time on scenarios that do not happen yet or often." All rentals have gone fine, the one bad case was settled with the customer directly |
| ~~A2~~ | ~~Replacement value per device~~ | — | **Deferred by Lukas 23/08**, same reason. The D+5 formal notice is not built |
| ~~A3~~ | ~~User accounts for retention approval~~ | — | **Deferred**, follows A1. Nothing to approve while retention is not built. One shared password stays |
| A4 | 5 serial numbers: Pro 1, Pro 2, Carbon 2, Ultra 1, Ultra 2 | Lukas, later | **Done 23/08.** Placeholders written (`FAKE-PRO-1` etc) via `fill-fake-serials.js`. Re-run it after Lukas supplies a real one, it only fills empties so it will never overwrite |
| ~~A5~~ | ~~17 email templates~~ | — | **Wrong, withdrawn 23/08.** The templates exist: `docs/sources/email-templates-v3.md`, 10 emails and 13 WhatsApp messages, bodies verbatim from Lukas. Airtable is empty because nobody entered them. Moved to C3 as our own data entry |
| A6 | **Review link** (a constant) | Lukas | The review request mail |
| ~~A7~~ | ~~Is `SAV / Réparation` the out-of-service status?~~ | — | **Deferred 23/08.** Keep the current assumption, it is isolated to one line |
| ~~A8~~ | ~~Does `PARTIALLY_REFUNDED` count as paid?~~ | — | **Deferred 23/08.** Assumption stands: yes, it counts. #1009's rental genuinely happened |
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
| ~~B0~~ | ~~Fleet status~~ | **Done 23/08**, `de96de1`. Option A, minus the writeback, which turned out to be a bad idea: the server never touches FLOTTE, so it would have meant a second copy of the calculation. Still needs your eyeball before deploy (B5) |
| B1 | Delete the duplicate Shopify customer `10251746836643` | **Still present**, 0 orders. The real one is `10236989669539`, 1 order |
| B2 | Theme blocked slots (`blocked_go/pro/carbon/ultra`) | **Still empty.** The site ignores stock and would accept one order too many. Decision: maintained by hand, or computed from the CRM |
| ~~B3~~ | ~~Authorise the n8n MCP `srv1048592`~~ | **No longer a blocker, 24/08.** The MCP still cannot be authorised in a non interactive session, and the one that does answer (`n8n-mcp`) is still the wrong instance, 17 personal and ExoWatch workflows, no rent webhook. But the right instance is the container `root-n8n-1` on the VPS we already have root SSH on. `docker exec root-n8n-1 n8n list:workflow` and `export:workflow` both work. See section E |
| B4 | Assign a machine to the rentals that have none | **Data received 23/08**, Lukas's notebook photo, transcribed to `docs/sources/lukas-notebook-19aug.md`. 3 assignments legible, the rest need him to confirm. Snapshot is dated 19/08, so it is 4 days stale |
| B5 | Approve the visual result before each deploy | Standing rule, not a one off task |
| B6 | **Add write scopes to the Shopify app** (`write_orders`) | The app is `read_orders` + `read_customers` only. **Package 5 cannot start without this.** Nobody had flagged it before 23/08 |
| B8 | **Go 1 is unexplained.** No rental, no incident, no notebook entry, yet stored as `En location`. The only one of the four drifting devices nothing accounts for | Needs you or Lukas to say what happened to it |
| ~~B9~~ | ~~The machine suggester can offer a broken device~~ | **Fixed 23/08** `1f9cc33`. `suggestMachine` now excludes both `Vendu` and `SAV / Réparation` |
| B7 | **Log Go 2's battery fault as an incident** | The notebook records a battery problem. `CONTROLES ENTRETIENS` has 1 row total and none of it covers Go 2. A device held back by hardware is invisible to a status calculation that reads only rentals and incidents |

## C. Build, in order

> **Activation gate, 24/08.** Nothing in this section may reach a real customer without Saad's
> explicit approval. Build it, wire it, dry run it, then stop. Concerns packages 3, 5 and 6, and
> any change to the live n8n webhook. Full rule in `HANDOFF.md` section 9.

### Package 1 — Foundations, no external dependency
- [x] **Payment status** field on LOCATIONS. Did not exist: the sync read `displayFinancialStatus`, used it only to discard EXPIRED/VOIDED, then buried it in a text note. Without this field, Lukas's "computed from paid rentals" rule is unimplementable
- [x] **Signature axis**: status, sent date, signed date, PDF link. Signature leaves the `Étape` field
- [~] ~~Extend `Étape`~~ — deliberately dropped. Step 0 concerns a device, not a rental; step 10 already has `Litige état (9.1)`. Modifying a select referenced by 11 records is the riskiest schema operation available, and nothing in package 1 needs it
- [x] Missing fields: first name, replacement value, proposed amount, approved amount, approved by, approval date, incident resolution
- [x] **Computed fleet status** from paid rentals + the incident register. Must also read `Issue`: without it a machine sold to a customer comes back as Available on the next sync
- [x] **Signature badge + "unsigned" filter** in Planning. Done 23/08 `b946e94`. 8 of 11 rentals carry it, the 3 others are closed. None has ever been signed
- [ ] Device intake questionnaire on the Parc tab, reusing the 7 existing categories
- [ ] ~~Damage picker~~ — **dropped for now**, Lukas deferred the whole damage branch 23/08

### Package 2 — Pipeline, milestone half
- [ ] Timeline derived from the date fields that already exist, no event table
- [ ] Card: last action + date, and anything pending in the alert colour
- [ ] Panel: full chronological timeline
- Works immediately on historical rentals, unlike an event table

### Package 3 — Send engine (keystone, unblocks 11 of 20 tasks)
- [x] **Periodic worker** done 23/08 `ba03d88`. It QUEUES, it does not send. `RELANCES_INTERVAL_MIN` in `.env`, off by default. `POST /api/relances?dry=1` shows what a pass would propose without writing
- [x] **Schedulers** done: J-24h at 18:00, the 20:00 nudge, tiers J+1 to J+4 at 10:00. No J+5, Lukas cut it. A missed tier keeps its due date, not the catch-up date
- [x] **Shared rules module** `public/rental.js`. The real-deadline calculation lived only in `app.js`, invisible to the server. UMD, no build step. `app.js` now delegates
- [ ] **Connect a sending provider.** The only thing left in this package. Nothing in `.env` can send anything. **WhatsApp needs no signup**: an Evolution API instance already runs on the same VPS (`evolution-api-uwjz-api-1`) and the rent workflow already posts to it, `http://72.60.213.19:32769/message/sendText/`. Reachable from the CRM container on the same Docker network. Email and SMS still need a decision and a signup. See section E
- [x] **GSM single-segment counter** done 23/08 `1f9cc33`, live under the SMS text, names the offending characters. `test-gsm.js`, 53 checks
- [x] Measured 23/08. **10 of the 11 SMS exceed one segment**, against Lukas's own V11 rule. `SMS 2 - Invitation signature` is worse: an `ê` and a `ç` push it to UCS-2, so 133 characters cost 2 segments instead of 1. Rewriting is Lukas's call, the texts are his

### Package 4 — Pipeline, message half
- [ ] Render `COMMUNICATIONS` rows in the timeline. Nearly free once package 3 exists

### Package 5 — Shopify writes (blocked on write scopes, see B6)
- [ ] Deposit refund, full and partial
- [ ] **Payment link first, deposit second.** Lukas decided the order on 23/08: send a Shopify
  draft-order invoice for what is owed, and only take it from the deposit if the customer does
  not pay the link. Not the other way round
- [ ] Cap check: the deposit bounds what can ever be recovered without the customer acting.
  Anything above it has no fallback at all, the link is the only route
- [ ] ~~Damage retention~~ — deferred with A1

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

### Lukas, 23 August — build the happy path only

Verbatim: *"lets put it on second part, dont do it for now because all rentals went fine … only
one was not good and we fixed it with customers … so do not lose time on scenario that do not
work / that do not happen yet or often."*

Deferred as a block: the damage schedule, replacement values, the retention flow, user accounts
for approval, and the two code questions (A7, A8) whose only purpose was to refine the fleet
status. Both keep their current assumption, and both are isolated to a single line so they can
be changed in one edit when he does answer.

**What this removes from the build:** the 9BIS damage email, the 7TER formal notice, the damage
picker, retention approval, and the approval half of package 5. Roughly a third of the remaining
task list.

### Lukas, 23 August — the late-fee mechanism

He accepted that the card cannot be charged, and chose the order of operations:

1. **Send a payment link** for what is owed (Shopify draft-order invoice)
2. **If the customer does not pay it, take it from the deposit**

Deposit first was my suggestion. His is the reverse and it is the better one: it leaves the
deposit whole for people who simply pay. Note the ceiling either way, the deposit is a fixed
amount and anything above it depends entirely on the customer paying the link.

**Contract rewording: Gauthier, once, at the very end.** Lukas explicitly does not want the
contract edited now, to avoid rewriting it repeatedly. So the wording stays wrong on purpose
until the build settles. Do not raise it again in the meantime.

### Lukas, 23 August — serial numbers

Placeholders are fine, he will supply the real ones later. Make them **obviously fake** so
nobody mistakes one for a real serial: no plausible-looking strings.


- **Pricing grid** — validated by Lukas and Gauthier on 22/08, `Loyer final` is no longer blocked
- **Sunday** — lockers allow a drop-off, nothing to change in the configurator
- **Corrections 1 to 5** — Lukas decided on 22/08: signature axis OK, computed status OK, self-serve extension option A but light version first, cancellation and end branches postponed to V12, SMS single segment
- **Airtable schema write access** — fixed on 21/08, it was the account permission level
- **#1008 and #1010 missing from the CRM** — false alarm. They are **sales**, not rentals: no `Dates/Modele/Ref` attributes, no deposit line. The sync correctly excludes them
- **#1014 "Unfulfilled"** — false alarm. **Every** order in the store is Unfulfilled, including closed rentals. Shopify's fulfilment status is simply not used

---

## E. The n8n instance, opened 24 August

Reached over SSH rather than the MCP. The MCP route stays shut, the SSH route works and
gives the same access.

```bash
ssh exoboost "docker exec root-n8n-1 n8n list:workflow"
ssh exoboost "docker exec root-n8n-1 n8n export:workflow --id=djRbLzaS8xdrVPY9"
```

**The instance is shared.** 164 workflows, most of them other clients' automations,
alongside the 11 containers already flagged in `HANDOFF.md`. Touch `djRbLzaS8xdrVPY9`
and nothing else.

### What the rent workflow actually does

`djRbLzaS8xdrVPY9` — **exoboost rent**, active, serves both `/rent` and `/pre-order`.

```
Webhook /rent -> Code in JavaScript -> Edit Fields -> rent [Google Sheets, append]
Google Sheets trigger "offer 300" -> Code -> HTTP Request [Evolution API, WhatsApp]
```

Three facts change the plan:

1. **It writes to Google Sheets, not Airtable.** Nothing in this workflow has ever
   touched the CRM base. The 6 eligibility fields are empty because nothing writes them,
   exactly as assumed, but the fix is an added Airtable node rather than a repair.
2. **`submissionId` survives to the Code node and dies at `Edit Fields`.** The Code node
   returns it, `Edit Fields` maps 15 fields by hand and drops it, so the Sheet has no join
   key. An Airtable node hung off **`Code in JavaScript`**, not off `Edit Fields`, gets
   `submissionId` for free. That is the whole join: `submissionId` = order attribute `Ref`.
3. **A WhatsApp sender already exists and is already in use.** See package 3.

### What the theme sends that nobody stores

`eligibility-check.liquid` posts `submissionId`, `submittedAt`, `prenom`, `nom`,
`phoneCountry`, `source`, `pageUrl`, `userAgent`, `eligibilityDeclarationAccepted`
and `eligibilityTimestamp`. `Edit Fields` keeps none of them.

**There is no contraindications value in the payload at all.** The form has the
declaration, the payload carries only the boolean `eligibilityDeclarationAccepted`.
So the Airtable field `Contre-indications` cannot be filled from this flow as it stands,
and either the field becomes a yes or no, or the theme starts sending the detail.
Decide before building.

### Before wiring

- Check whether an Airtable credential exists in that n8n. Not verified yet
- `backup-airtable.js` first, then plan, then show the plan. Standing rule
- Settle the second rental question: the CRM sync only fills empty fields, so a returning
  customer's measurements would never update. Overwrite, or keep the first ones
- The webhook is **live and taking real customer submissions**. Add a node in parallel,
  never in series ahead of the Sheets append, so a failed Airtable write cannot lose a booking
