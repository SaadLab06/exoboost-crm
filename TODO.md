# CRM Exoboost — what is left

State verified live on **24 August 2026** against Airtable, Shopify, the production
n8n instance and the code in production (`ca49778`). Nothing here is inferred from
documentation: every line was checked in the data. Section D holds Lukas's answers
of 23 August, section E the n8n findings of 24 August.

**Build day of 24 August: packages 1, 2, 3, 4, 5 and 6 are closed on the code side.**
16 test suites green. What remains is listed in section F: five decisions, none of
them code, plus the deploy.

See `CHECKPOINT.md` for what to do next, `HANDOFF.md` for context and traps,
`docs/sources/` for Lukas's own process documents (message bodies, triggers, open legal points).

---

## 0. The gap between built and working

**Closed 24 August. Packages 1 to 6 are in front of Lukas.** Production is `406e0a1`,
tag `deploy-20260824-1459`, 34 commits shipped in one batch after a full pre-flight.
B5 was satisfied before shipping.

What is built but still not usable is now the honest list, and none of it is code:
sending is off by Lukas's decision (F2), Shopify writes need `write_orders` (F4),
carrier tracking needs a La Poste key (F3), and the data in section F6 is what stops
the CRM telling the truth.

The VPS was unreachable for several hours on 24 August, from this machine and from a
coworker's. **Cause established**: a routing gap on the `72.60.0.0/15` prefix, not a
fault of ours, and the server was up throughout. Full diagnosis in `CHECKPOINT.md` 2ter.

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
| ~~A9~~ | ~~Chronopost account number, how labels are produced~~ | — | **Closed 24/08.** Answered by Karol on 23/08, and moot now that carrier tracking is dropped (F3). Nothing to ask him |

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
| ~~B6~~ | ~~Add write scopes to the Shopify app~~ | **Done 24/08.** App CRM Sync released with `read_customers, read_orders, write_orders`, verified against `access_scopes.json`. The static `SHOPIFY_ACCESS_TOKEN` was commented out of the VPS `.env` so the client-credentials grant mints a token carrying the new scope. Package 5 is now runnable, and still switched off behind `SHOPIFY_ECRITURE` |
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
- [x] **Device intake questionnaire** on the Parc tab, done 24/08. In the machine panel rather than the Entretien tab: a control happens with the device in hand, so the machine and the rental to attach it to are already known. Shares `controleFields()` with the Entretien tab
- [ ] ~~Damage picker~~ — **dropped for now**, Lukas deferred the whole damage branch 23/08

### Package 2 — Pipeline, milestone half
- [x] Timeline derived from the date fields that already exist, no event table. Done 24/08
- [x] Card: last action + date, and anything pending in the alert colour. A future milestone is never the "last action"
- [x] Panel: full chronological timeline, with an "aujourd'hui" line between past and upcoming
- Verified on the real base: 11 rentals, 0 without events. An event table would have been empty for all of them
- Two rules tightened by the real data: overdue only counts from J+1 (a rental ending today is not late), and the signature stops being claimed once the device is back

### Package 3 — Send engine (keystone, unblocks 11 of 20 tasks)
- [x] **Periodic worker** done 23/08 `ba03d88`. It QUEUES, it does not send. `RELANCES_INTERVAL_MIN` in `.env`, off by default. `POST /api/relances?dry=1` shows what a pass would propose without writing
- [x] **Schedulers** done: J-24h at 18:00, the 20:00 nudge, tiers J+1 to J+4 at 10:00. No J+5, Lukas cut it. A missed tier keeps its due date, not the catch-up date
- [x] **Shared rules module** `public/rental.js`. The real-deadline calculation lived only in `app.js`, invisible to the server. UMD, no build step. `app.js` now delegates
- [ ] **Connect a sending provider.** The only thing left in this package. Nothing in `.env` can send anything. **WhatsApp needs no signup**: an Evolution API instance already runs on the same VPS (`evolution-api-uwjz-api-1`) and the rent workflow already posts to it, `http://72.60.213.19:32769/message/sendText/`. Reachable from the CRM container on the same Docker network. Email and SMS still need a decision and a signup. See section E
- [x] **GSM single-segment counter** done 23/08 `1f9cc33`, live under the SMS text, names the offending characters. `test-gsm.js`, 53 checks
- [x] Measured 23/08. **10 of the 11 SMS exceed one segment**, against Lukas's own V11 rule. `SMS 2 - Invitation signature` is worse: an `ê` and a `ç` push it to UCS-2, so 133 characters cost 2 segments instead of 1. Rewriting is Lukas's call, the texts are his

### Package 4 — Pipeline, message half
- [x] Render `COMMUNICATIONS` rows in the timeline. Done 24/08, together with package 2: it is the same list, there was no reason to wait

### Package 5 — Shopify writes (code done 24/08, **never executed**, see B6)
- [x] **What is owed**, in `rental.js`: `montantDu`, `plafond`, `planRecuperation`. Shown in the
  rental panel. On the real base, 1 rental of 11 needs regularising, #1009, 200 € of late fee
  with the deposit already fully refunded, so no recourse at all
- [x] **Payment link first, deposit second**, Lukas's order of 23/08, encoded as ordered steps and
  locked by a test. Reversing it would empty the deposit of people who would simply have paid
- [x] **Cap check.** The deposit bounds what can be recovered without the customer acting. Above
  it the note says so explicitly, because that is the real limit of the whole mechanism
- [x] `shopify-write.js`: draft-order payment link, and deposit refund. GraphQL shapes verified by
  introspecting the live API in 2026-07, not copied from docs. Two locks like `sender.js`
- [ ] **Run it once against Shopify.** Impossible without B6. The tests lock the request sent, never
  the response, because no response has ever been observed. Redo a real pass the day the scope exists
- [ ] ~~Damage retention~~ — deferred with A1

**A bug worth remembering.** The first version compared the rent to `Prix total`. On all eleven
rentals `Prix total` = `Prix location` + `Caution`, so it contains the deposit, which is not rent.
It reported a 600 € overpayment on every single rental. The unit test passed, because its fixture
used `Prix total` = `Prix location`, which never happens. The fixtures are now real figures from
the base, with a comment forbidding a return to invented ones. **The real data found this, not
the tests.**

### Package 6 — Chronopost (off the critical path, see the note in section A)
- [x] `suivi.js`, La Poste Suivi v2. Read-only API, it contacts no customer, so the only lock is
  the key. Done 24/08. A 404 means "this number is not known yet", normal in the hours after a
  drop-off, and it must never read as "returned": that would silence the late sequence on a
  rental still sitting at the customer's. Tested, along with 500 and an unreachable carrier
- [ ] **Get a `LAPOSTE_KEY`.** Self-serve signup, free tier, `developer.laposte.fr`. See F3
- [ ] **A field for the return tracking number, plus how it gets entered.** The blind spot.
  `aInterroger()` will never return anything for a return leg while `N° suivi retour` is empty,
  and nothing fills it: return labels are made by hand in the Chronopost portal. Somebody has to
  type that number in, or nothing about returns is ever tracked
- [ ] Relay point search and label generation, only if labels stop being made by hand

### Package 7 — The rest, deliberately not built
- [ ] Electronic signature. Lukas confirmed unsigned does not matter to him. The CRM already makes
  it **visible**, which was the actual goal: 8 of 11 rentals carry the badge, none has ever been signed
- [ ] Invoices, inbound mail
- [ ] Self-serve extension payment link. Lukas: light version first
- **Not started on purpose**, and this is a decision rather than an omission. Lukas's instruction of
  23/08 was to build only what actually happens. None of these three has ever happened once in
  eleven rentals. Building them now would be exactly the speculative work he asked us to skip

---

## D. Settled, off the list

### Lukas, 24 August — no automatic SMS

Verbatim: *« don't send any automatic sms for now. »*

Confirms the design rather than changing it. The engine queues and never sends, `ENVOI_ACTIF` is
absent from `.env`, and no provider is configured. Nothing to build, nothing to undo.

**What it removes from the critical path:** choosing an email and SMS provider (F2), and with it
the only remaining item of package 3. The adapters stay written and tested, switched off.

**What it does NOT remove:** the backlog problem in F7. The day sending is enabled, 32 messages
are still waiting, 11 of them for one customer. Parking the decision does not park the trap.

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


---

## F. All that is left, and none of it is code

Packages 1 to 6 are closed on the code side. 16 test suites green. Everything below is a
decision, a signup, or a click. They are independent: none blocks another.

**Only F1 is live.** F2 is parked by Lukas's decision of 24/08, F3 to F7 sit behind it.

### F1 — ~~Deploy~~ **DONE 24 August**

Shipped `406e0a1`, tag `deploy-20260824-1459`, 34 commits in one batch. Packages 1 to 6 are
in front of Lukas. B5 was satisfied first: Parc, Planning, a Pipeline card and rental #1009,
nothing raised.

Pre-flight, all green before anything was touched: 16 suites, no new npm dependency, every
`require` of `server.js` covered by the Dockerfile and the scp list, every environment
variable satisfied, `ENVOI_ACTIF` and `RELANCES_INTERVAL_MIN` confirmed absent, no
`--remove-orphans` so the other 10 containers were never at risk. After: `restarts=0`,
11 containers up, 8 runtime files byte-identical between git and the container.

**`deploy.sh` now takes a full snapshot**, not just `public/`. A broken `server.js` used to be
recoverable only through git and a redeploy, too slow with production down. `.env` is
deliberately excluded: the deploy never overwrites it, so copying it would only scatter
credentials across the disk.

Rollback, fastest first:

```bash
ssh exoboost "cd /opt/exoboost-crm && ls -d bak-* | tail -1"          # full snapshot
ssh exoboost "cd /opt/exoboost-crm && cp -r bak-XXXX/* . && docker compose -f docker-compose.vps.yml up -d --build"
# or, versioned:  git checkout deploy-20260822-1123 && ./deploy.sh && git checkout master
```

### F2 — Providers: prepare only, decide later

**Lukas, 24 August, verbatim: « don't send any automatic sms for now. »**

That settles it. No automatic sending, SMS first among them. The engine already ships switched
off behind two locks, so this decision costs nothing to honour: it is the state the code is in.

**Off the critical path.** Do not sign up for anything, do not fill `.env`. The adapters exist and
wait. When the day comes, the work is naming a provider and filling three variables, an hour at most.

WhatsApp needs no signup either way, the Evolution API on the same VPS already serves the n8n rent
workflow. Also parked.

**Do not switch anything on without re-reading F7 first**, the backlog is the trap, not the plumbing.

### F3 — ~~Get a La Poste API key~~ **DROPPED 24 August**

**Decision: no carrier tracking for now.** Not deferred, dropped, with a named condition to
revisit.

Karol, 23 August, verbatim: *« there is no Chronopost api »*, *« there is like direct call you
can make thanks to the tracking number »*. He is right, and La Poste Suivi v2 does not contradict
him: it is not a Chronopost API either, it is a neutral lookup that also resolves Chronopost
parcels. Same manual check he does today, callable by code.

**Why it is not worth it yet.** The API converts a tracking number into a status, and
**we hold no tracking numbers**. No Airtable field carries one, no workflow captures one, and
the number needed is the **return** label's, not the outbound one (see A9). So the real cost is
not the free signup, it is a new field plus a daily data-entry habit nobody has today.

What it would have bought is small: silencing a late reminder for someone whose device is already
travelling back. **The human gate in front of the queue already prevents that accident.** Tracking
only reduces how many false messages a human kills by hand, and with 11 rentals that is not a
problem yet.

**Revisit when** return volume makes killing false reminders by hand tedious. The better route
then is Karol's other remark, *« options also directly to link Chronopost and shopify »*: a
Shopify-side integration would populate tracking numbers by itself, which removes the data-entry
objection instead of working around it. `suivi.js` and its tests stay in the repo, switched off
behind the absent `LAPOSTE_KEY`, ready if that day comes.

### F4 — ~~Add `write_orders`~~ **DONE 24 August**, one real test still owed

Scope released and verified: `read_customers, read_orders, write_orders`, read back from
`/admin/oauth/access_scopes.json`, not assumed.

**The trap, for the next time a scope changes.** A token carries the scopes it held **at
issuance**, so the static `SHOPIFY_ACCESS_TOKEN` in `.env` would have kept being refused after
the scope was added, looking exactly like a failed scope change. It is now commented out, and
`shopifyToken()` falls through to the client-credentials grant, which mints a fresh 24 h token
reflecting whatever the app currently holds. Backup of the previous file: `.env.bak-20260824-scope`.

**Still owed: one real payment link against Shopify.** Package 5 has never executed once. The
tests assert the request that is sent, never Shopify's answer, so the GraphQL shapes are verified
by introspection and nothing else. Do it on a test order, with Saad's explicit go, and only then
consider package 5 proven. `SHOPIFY_ECRITURE` stays absent until that moment.

### F5 — Two eligibility decisions, then the n8n wiring (section E)

- **`Contre-indications` is not in the theme payload at all**, only the boolean
  `eligibilityDeclarationAccepted`. Either the field becomes a yes/no, or the theme starts
  sending the detail. This changes what gets built, so it comes first
- **On a returning customer's second rental, do the measurements overwrite or stay?** The sync
  only fills empty fields today, so they would never update

### F6 — The data, in Airtable and Shopify

Not code, and it is what makes the CRM tell the truth:

- 7 rentals of 11 still have no machine, so conflict detection cannot work (B4)
- Go 1 is stored as `En location` with nothing explaining it (B8)
- Go 2's battery fault is in the notebook and in no incident (B7)
- The duplicate Shopify customer `10251746836643` is still there (B1)
- Theme blocked slots are still empty, so the site would accept one booking too many (B2)
- The review link, and whether the 10 oversized SMS get rewritten, are Lukas's calls (A6)

### F7 — Read the queue before switching sending on

Not a task for today, but it must not be discovered on the day. `POST /api/relances?dry=1`
returns **32 messages across 5 rentals**, and they are correct: no closed rental, no returned
device, no missing template. The problem is how they land.

| Rental | Step | Messages |
|---|---|---|
| 1013 Guyader | 5. En location | **11** |
| 1012 Solal | 5. En location | **9** |
| 1014 Collardey | 3. Préparation | 5 |
| 1011 Tazibt | 5. En location | 5 |
| 1017 TORRENT | 1. Commande | 2 |

**Guyader would get eleven messages, including four escalating late tiers, in one go.** The
engine dates each tier from when it was actually due, which is the deliberate design, and since
it has never run they all come due at once. A customer receiving four escalating late notices in
the same minute is worse than sending nothing. The human gate saves it, every message must be
released one by one, but nobody should meet that queue unprepared.

Three things fall out of this, none of them code:

- **Decide what to do with the backlog.** Most likely: release only the most recent tier per
  rental and discard the rest. That is a call for Lukas, not a rule to change in the scheduler
- **#1017 (1. Commande) and #1014 (3. Préparation) would both receive end-of-rental reminders**
  although neither was ever shipped. Their dates have passed, and the scheduler reads dates and
  payment, not the step. The messages would be nonsense to those two customers. Fix the data, or
  the step, before enabling anything

**Correction, same day.** An earlier version of this section claimed 1013 and 1014 had an empty
`Étape`. That was false: all eleven rentals have one. The `?` came from a throwaway inspection
script that truncated the reference to 26 characters before matching, so the lookup failed on the
two longest names. Nothing to fix there. The scheduler ignoring `Étape` is still the real point,
and #1017 and #1014 are still the two rentals it bites.

### One operational warning before F2

`POST /api/relances?dry=1` on the real base today returns **32 messages due**. That is the backlog
from overdue rentals. The day sending is switched on, 32 messages queue at once. They still need a
human to release each one, so nothing escapes by itself, but do not discover that number on the day.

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
