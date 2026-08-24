# Checkpoint — 24 August 2026, end of build day

Where things stand, what was verified, and what to do next in order.
See `TODO.md` section F for the complete remaining list, `HANDOFF.md` for context and traps.

---

## 1. State

| | |
|---|---|
| Production | `ca49778`, tag `deploy-20260822-1123`. **Unchanged since 22 August** |
| GitHub | up to date, 25 commits ahead of production |
| Tests | **15 suites green**. `test-write.js` excluded, it writes to the live base |
| Packages | 1, 2, 3, 4, 5 and 6 closed on the code side. 7 deliberately not built |
| Sending | built, **off**. Two locks, `ENVOI_ACTIF` absent and no provider configured |
| Shopify writes | built, **never executed**. Needs `write_orders` |

## 2. What now blocks deployment

Nothing technical. **Only B5, your look at the screen.** See `TODO.md` F1 for exactly what
to look at.

## 2ter. The VPS outage of 24 August

Unreachable for several hours on ports 22, 80, 443 and ICMP, from this machine and from a
coworker's, then back. **Cause never established.** Nothing was changed on the VPS all day.

If it happens again, the fast diagnosis:

- `ssh -T git@github.com` answering anything, including `Permission denied`, proves your own
  outbound port 22 works and the problem is the server
- `Connection timed out` is silence, meaning powered off, suspended, or firewalled.
  `Connection refused` would be different, it means alive with nothing listening
- Check the state word in hPanel: Running, Stopped, Suspended. A restart only helps for the
  first two
- The Browser terminal in hPanel does not use port 22 and works when SSH is dead
- Before rebooting, `dmesg -T | grep -i oom` and `iptables -L INPUT -n`, because a reboot
  wipes the evidence and a firewall rule saved to disk survives it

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

**The list lives in `TODO.md` section F**, and only there. Keeping a second copy here is
how the two drift apart, which is the mistake this project avoids everywhere else.

In short: F1 look at the screen then deploy, F2 pick an email and SMS provider, F3 a La Poste
key, F4 the `write_orders` scope, F5 two eligibility decisions, F6 the data in the admins.
They are independent, none blocks another, and F1 is worth more than the rest put together.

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
