# Rental automation proposal V1

Source: `Rental_Automation_Proposal_V1.docx`. Written before the CRM stack was decided.

> **Stale in part. Read the warning first.**
>
> This doc proposes **Brevo as the CRM and Supabase as the datastore**. Neither was built.
> What exists is **Airtable + an Express app**, this repo. Ignore the CRM comparison table,
> the Supabase table names (`rentals`, `devices`, `maintenance_events`, `messages_sent`) and
> the "proposed stack" section.
>
> What is still load bearing: the **trigger-by-trigger mapping** below (which event fires which
> message, at which time), the **three things to settle**, and the **Shopify side work** list.
> Those survive the change of stack unchanged.

Mapping to what we actually built: `rentals` → `LOCATIONS`, `devices` → `PARC`,
`maintenance_events` → `CONTROLES ENTRETIENS`, `messages_sent` → `COMMUNICATIONS`.

---

## Trigger by trigger, nominal path

| Step | Messages | Trigger | How it fires | Effort |
|---|---|---|---|---|
| 1. Order | Email 1 + WhatsApp 1 | Order validated | Shopify `orders/paid` webhook | low |
| 2. Payment, contract | Email 2 (+ WhatsApp 2) | Payment confirmed | `orders/paid`, contract PDF emailed | low |
| 3. Customer file | none | — | internal data entry | — |
| 4. Box prep | Email 4 + WhatsApp 4 | Pre-send check validated | **manual**: ops add tag `pret`, Shopify Flow calls out | low |
| 5. Reception | WhatsApp 5 | Delivery confirmed by carrier | Chronopost **poll**, hourly, "delivered to Pickup point" | medium |
| 6. J-24h | Email 6 + WhatsApp 6 | 24h before contractual end | hourly cron on `Date fin prévue` | low |
| 7. Return | WhatsApp 7 | Parcel taken in charge at relay | same Chronopost poll, "dropped at Pickup point" | medium |
| 8. Return check | none | — | internal data entry | — |
| 9. Closing | Email 9 ×3 | Return check OK / refund done / after closing | ops add tag `retour-ok`; refund fires `refunds/create` | low |

**Idempotency:** every send is written to the messages table, so a cron running twice never
sends twice. This is exactly what `COMMUNICATIONS` is for in our build.

**Chronopost has no push webhook.** Steps 5 and 7 must poll the tracking API (Chronopost
tracking web service, or La Poste Okapi which covers Chronopost) using the tracking number ops
enter on the Shopify fulfillment. These two steps are the only ones depending on a third-party
feed. This is what the Karol questions (TODO A9) are about.

## Branches

| Branch | Trigger | Cron / event |
|---|---|---|
| 5BIS anomaly | Customer reports in the WhatsApp thread | inbound, human resolution |
| 7BIS relay closed | 20:00 on the end date, not dropped | cron at 20:00 |
| 7TER late J+1..J+4 | Extension expired, not dropped | cron at 10:00 daily |
| 7TER formal notice J+5 | Day 5 | same cron |
| 9BIS damages | Return check with damages | ops add tag `retour-dommages` |

Buying an extension or a drop-off event stops the late sequence on its own, because everything
reads the same rental row.

---

## Three things to settle before building the send engine

**1. The late return debit does not work as written.** The contract (art. 2) and the late
emails say the extra day "will be debited". Shopify's standard checkout does not vault the
card, so that is impossible. What is possible: keep part of the deposit already paid (partial
refund of the deposit line) and send a Shopify draft order invoice, which is a payment link,
for anything above it. **The contract and the emails should be reworded to say that.** Needs
the same legal validation already flagged for keeping the deposit as arrhes.

This is the same conclusion the CRM reached independently: the deposit is a second order line,
not a card hold, so "take it from the deposit" is a subtraction from the refund, never a new
charge.

**2. The WhatsApp number.** The Cloud API needs a number that is **not** registered on the
WhatsApp or WhatsApp Business app. If the number behind the site widget is on the app today,
either take a new number for the automated flow or migrate this one and lose the app. Either
way the eligibility form needs an explicit WhatsApp opt-in checkbox, required by both GDPR and
Meta policy. The phone number is already collected there.

**3. Meta template approval.** Every business-initiated WhatsApp message, the 7 nominal ones
and the branches, has to be submitted to Meta and approved. Usually a day or two, sometimes
longer. Freeze the texts before submitting.

---

## Shopify side work listed in the doc

- Contract acceptance checkbox in the eligibility form, stored as an order attribute, enforced by the checkout validation function
- WhatsApp opt-in checkbox in the eligibility form, passed as an order attribute
- Customize the native order confirmation template for step 1 (18:00 rule, dates from attributes) so nothing sends a duplicate
- Products "Rallonge 10h" and "Extension 2/3/7 jours", plus a permalink carrying the original order ref
- Pinned order metafields: relay point address, serial number, condition out and in, retained amount, damage list
- Shopify Flow: "order tagged" to HTTP request, for tags `pret`, `retour-ok`, `retour-dommages`

Caveat: our Shopify Admin API app is **read only** (`read_orders`, `read_customers`). Anything
that writes to Shopify, refunds included, needs scopes we do not have yet.

---

## Contract: click-accept vs Yousign

The doc recommends replacing Yousign with a mandatory "I have read and accept the rental
contract" checkbox at checkout, storing timestamp + contract version + IP as an order
attribute. That removes step 2 entirely: the sign-invitation WhatsApp, the J+3 call and the
J+5 cancellation branch all disappear, along with the Yousign subscription.

Click-accept is a simple electronic signature under eIDAS, same level as accepting CGV on any
e-shop. It carries less evidential weight than Yousign's audit trail. **Needs legal
validation** given the deposit and the late fee clause. Fallback: keep Yousign, by hand at
first, API later (Yousign's API is on paid plans only).

Lukas has since said unsigned contracts do not matter much, which pushes electronic signature
low in priority. Reconcile that with this section before building anything on the signature
axis.

---

## Open questions from the doc

- ~~Brevo or HubSpot?~~ Settled: neither, we built on Airtable.
- Is the WhatsApp number currently registered on the WhatsApp Business app?
- Legal: is click-accept at checkout enough, or do we need Yousign's audit trail?
- Who does the Entretiens data entry, and in what tool? (The CRM's Entretien tab now answers this.)
