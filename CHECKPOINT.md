# Checkpoint — 24 August 2026, end of build day

Where things stand, what was verified, and what to do next in order.
See `TODO.md` section F for the complete remaining list, `HANDOFF.md` for context and traps.

---

## 1. State

| | |
|---|---|
| Production | `406e0a1`, tag `deploy-20260824-1459`. **Deployed 24 August**, 34 commits in one batch |
| GitHub | up to date, level with production |
| Tests | **16 suites green**. `test-write.js` excluded, it writes to the live base |
| Packages | 1, 2, 3, 4, 5 and 6 closed on the code side. 7 deliberately not built |
| Sending | built, **off**. Two locks, `ENVOI_ACTIF` absent and no provider configured |
| Shopify writes | built, **never executed**. Needs `write_orders` |

## 2. Deployment, done 24 August

Packages 1 to 6 are live. Pre-flight checked before shipping: 16 suites green, no new npm
dependency, every `require` of `server.js` covered by both the Dockerfile and the scp list,
every environment variable satisfied, and the two that must stay absent confirmed absent.
After shipping: `restarts=0`, all 11 containers up, and the 8 runtime files byte-identical
between git and the running container.

**Sending and the scheduler are still off**, by Lukas's decision, not by accident.

Rollback, fastest first: `bak-<stamp>/` on the VPS (full snapshot, added 24 August),
`public.bak-<stamp>/` (front only), or `git checkout deploy-20260822-1123 && ./deploy.sh`.

## 2ter. The VPS outage of 24 August — cause established

Unreachable for several hours on ports 22, 80, 443 and ICMP, from this machine and from a
coworker's. Nothing was changed on the VPS. **The server was up the whole time.**

**Cause: a routing gap, not a fault of ours.** `72.60.0.0/15` was transferred from ARIN to
RIPE on 2025-06-03. Both our hosts sit in it, `72.60.213.19` (srv1048592) and `72.61.105.26`
(srv1116452). Networks that have not refreshed their IRR route filters since the transfer
discard traffic toward the whole range.

What proved it, in the order that matters:

- 15+ probes from 10 countries got TCP 22/443 open and **HTTP 200**, continuously, while we
  saw 100% loss. The box was never down
- The same failure from a US VPN on a completely different continent, which **rules out an IP
  ban**: changing source address changed nothing
- Neighbour IPs we do not own, `72.60.213.1/.10/.20/.50`, were equally dark from here and
  answered fine externally. **No firewall of ours can explain that**, so it is not fail2ban,
  not hPanel, not the VPS
- Traceroute died at the handoff into Hostinger's network on both paths, via Telia
  (`62.115.136.79`) and via Hurricane Electric (`184.104.197.10`)

**Fix that worked: Cloudflare WARP, mode `Traffic and DNS`.** It moves egress onto Cloudflare's
backbone, which has current routes. **`DNS only` mode does nothing here** — DNS resolved
correctly from the very first test, the failure was entirely in routing. Any fix aimed at
resolvers, hosts files or cache flushing is guaranteed to be useless.

Escalate to the ISP, not only Hostinger: there is nothing to change on the VPS.

**Correction to the earlier note:** it claimed the hPanel Browser terminal "does not use port 22
and works when SSH is dead". It did **not** work during this outage, for the same reason. Do not
count on it as the fallback.

Diagnosis order if it recurs, cheapest first:

- Probe the host from outside (check-host.net). **HTTP 200 from elsewhere means stop debugging
  the server.** Everything below is only for when that comes back clean
- Test a neighbour IP in the same range. If addresses you do not own fail identically, the cause
  is upstream of every machine involved
- `Connection timed out` is a silent drop. `Connection refused` is different, it means alive with
  nothing listening
- Only then: hPanel state word, `dmesg -T | grep -i oom`, `iptables -L INPUT -n` before rebooting,
  since a reboot wipes the evidence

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
