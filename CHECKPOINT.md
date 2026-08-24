# Checkpoint — 24 August 2026

Where things stand, what was verified, and what to do next in order.
See `TODO.md` for the full list, `HANDOFF.md` for context.

---

## 1. State

| | |
|---|---|
| Production | `ca49778`, tag `deploy-20260822-1123`. **Unchanged since 22 August** |
| GitHub | up to date as of 24 August, 19 commits pushed |
| Local | **19 commits ahead of production**, tree clean |
| Airtable | 12 fields added, populated, verified against Shopify. 21 message templates seeded |
| Tests | **10 suites green** on 24 August. `test-write.js` skipped, it writes to the live base |
| n8n | production instance opened over SSH on 24 August, see `TODO.md` section E |

Package 1 is done except the device intake questionnaire. Package 3 is done except
the sending provider. Everything since 22 August exists only on this machine and on
GitHub, not in front of Lukas.

---

## 2. What now blocks deployment

Nothing technical. **Only B5, your look at the screen.** The fleet status
inconsistency described below was settled on 23 August by `de96de1`, option A: every
read goes through `statutCalcule()` and the manual dropdown is gone. The writeback
was dropped on purpose, the server never touches FLOTTE so it would have meant a
second copy of the calculation.

The per-device reconciliation against Lukas's notebook is still worth doing, and
B7 and B8 in `TODO.md` carry what is left of it.

The original analysis is kept below for the record.

---

## 2bis. The thing that blocked deployment, resolved 23 August

**Fleet status is now shown in two places that disagree.**

I wired the calculation into the Parc table and nowhere else. What that looks
like right now, on real machines:

| Machine | Parc tab | Planning and machine panel |
|---|---|---|
| Go 1 | Disponible | En location |
| Go 2 | Disponible | En location |
| Pro 2 | Disponible | En location |
| Carbon 1 | Disponible | Retour en cours |

The machine panel also still lets you edit the status by hand, which is exactly
what Lukas's decision 2 forbids.

I created this state by wiring only one screen. A half migrated system is worse
than either stable end state. **This has to be settled before anything ships.**

### Correction, 23 August

I called these four "genuine data errors nobody can see today". Lukas's notebook
photo says otherwise for at least two of them. On **19 August**, four days before
the photo, Carbon 1 really was returning and Pro 2 really was out with Solal.
The stored values were right on that date.

So the calculation is not automatically the winner here. It may well be correct
as of the 23rd, with the notebook simply being stale, but that has to be checked
per device rather than assumed. Go 2 is the interesting one: the notebook records
a battery fault, and no incident exists for it in `CONTROLES ENTRETIENS`. A device
held back by hardware with nothing in the incident register is invisible to a
calculation that reads only rentals and incidents.

**Before finishing the migration, reconcile each of the four against the notebook
and the real rental dates.** See `docs/sources/lukas-notebook-19aug.md`.

### Option A — finish the migration (recommended)

Route every read through `statutCalcule()`, remove the editable dropdown from
the machine panel, and write the computed value back to Airtable on each sync.
This is what Lukas asked for. It touches the Planning tab, so it needs a look.

### Option B — step back

Restore the stored value in the Parc tab. The calculation and its 21 tests stay
in place, ready to be wired in one clean pass later.
One line to change, zero risk, but the 4 discrepancies go back to being invisible.

**I still recommend A**, but for a narrower reason than before: the drift is worth
surfacing whether it comes from bad data or from a gap in the calculation. B hides
both. Do the per-device reconciliation first either way.

---

## 3. What to do, in order

### Step 1 — Look at 19 commits' worth of changes locally, then deploy

```bash
cd /e/Saad/shopify/crm-exoboost && node server.js
```

Open `http://localhost:3010`, log in, and check the four things that changed
since the last deploy:

- **Parc**: statuses are now computed. The manual dropdown in the machine panel is gone
- **Planning**: an unsigned contract badge, plus a filter for it. 8 of 11 rentals carry it
- **Message block**: 21 templates instead of 11, and a GSM segment counter under the SMS text
- Nothing else should look different

This is the whole of B5. Once you approve, step 6 ships it.

### Step 2 — Delete the duplicate Shopify customer

Still present, verified today.

- Delete: `10251746836643` — Francois Collardey, **0 orders**
- Keep: `10236989669539` — Francois Collardey, **1 order**

Shopify admin > Customers > search "collardey".
Only once François confirms he can see his order.

### Step 3 — Assign the missing machines

**7 rentals out of 11 have no machine.** Without this the planning cannot detect
conflicts, and the computed fleet status stays wrong for those machines.
This is the biggest data quality win available right now.

In the CRM, Planning or Pipeline tab, open each rental with no machine.
The CRM already suggests a free machine of the right model.

### Step 4 — ~~Send Lukas the questions~~ ANSWERED 23/08

He deferred the damage schedule, replacement values, A7 and A8 as a block: build
only what actually happens. He set the late-fee order as payment link first,
deposit as fallback. He wants fake serial numbers for now, and Gauthier rewrites
the contract once at the end. See `TODO.md` section D. The original text below is
kept for the record.

### Step 4 (original) — Send Lukas the questions

Four answers unblock the rest. The first two are isolated in the code so they
can be changed in one line.

1. Is `SAV / Réparation` the "out of service" status? The fleet has no
   "Hors service" value. And which incidents trigger it, any open one or only
   certain types?
2. Does a partial refund count as paid? I assumed yes, because **#1009 is in
   that state and its rental genuinely happened**.
3. The damage schedule and the replacement value per model. Blocks steps 8, 9
   and 10 entirely.
4. User accounts for retention approval. Today there is a single shared
   password, so nothing can be addressed to a person.

Also worth reminding him: postponing the branches to V12 does not mean deleting
the `Issue` field. The fleet status reads it, otherwise a machine sold to a
customer comes back as Available on the next sync.

### Step 5 — Ask Karol for the Chronopost access

Which APIs exactly (label, relay point search, tracking), push or poll tracking,
and whether there is a test environment. Label generation and tracking are often
two separate contracts.

### Step 6 — Deploy, only after step 1

```bash
cd /e/Saad/shopify/crm-exoboost && ./deploy.sh
```

The script refuses a dirty tree, backs up `public/` on the VPS, uploads,
rebuilds, and lays down a tag. Rollback: restore the latest `public.bak-*`.

**Never deploy a visual change without looking at it in step 1 first.**

---

## 4. Useful commands

```bash
node backup-airtable.js            # before any schema change, always
node add-airtable-fields.js        # simulation, writes nothing
node add-airtable-fields.js --apply
node test-statut-parc.js           # the fleet status calculation, 21 checks
```

Run every suite:

```bash
cd /e/Saad/shopify/crm-exoboost && for t in test-*.js; do printf '%-24s ' "$t"; node "$t" >/dev/null 2>&1 && echo PASS || echo FAIL; done
```

---

## 5. What the verification found

Two passes. The first tested the calculation by deliberately breaking it seven
ways: six were caught by the tests, the seventh was not, and that exposed dead
code (a redundant `CLOSED` guard, plus an orphaned `todayYmd` function). Both
were removed.

The second checked the data rather than the code: all 11 payment statuses match
Shopify exactly, the 9 first names are real first names, and the update rule was
proven end to end against the live base. I corrupted #1011's payment status and
set a manual step: the sync corrected the payment and left the step untouched,
no other field moved, then everything was restored.

That second pass is what found the inconsistency in section 2.
