# Lukas's notebook, photographed 23 August 2026

Handwritten page, two blocks: a rental history at the top, a fleet snapshot dated **19 August**
at the bottom. This is the answer to "7 rentals have no machine assigned".

> **Not yet applied to Airtable.** Handwriting, French, abbreviations, and several struck-through
> corrections. Everything below is my reading, and the uncertain parts are marked. Confirm before
> anything gets written to the base.
>
> The fleet snapshot is dated **19 August, four days before the photo**. Anything described as
> in progress may have completed since.

---

## Block 1 — rental history

| # | Client | Model | Dates | Marked | Margin note |
|---|---|---|---|---|---|
| 1 | Solal | Pro | 3–10 | done | `sur Pro → carbon` |
| 2 | Herman | Carbon\* | 8–15 | ⊘ (unclear) | |
| 3 | TAZIBT | Pro | 7–9 | done | |
| 4 | Arnaud | GO | 8–11 | done | `Pro → GO` |
| 5 | TAZIBT | Pro | 16–23 | en cours | see bracket |
| 6 | Solal | Go | 17–21 | en cours | flagged ⚠ |
| 7 | Guyader | Pro | 13–20 | en cours | flagged ⚠ |
| 8 | Collardey | Ultra | 21–23 | → | |
| 9 | Larose | Pro | 2–5 | | |
| 10 | Gauthier | Pro | 21–28 | → | |

Ten rentals here, eleven in the CRM. One is unaccounted for, probably because the page only
covers recent months.

**Margin annotations, partially legible:**

- A bracket spans rows 5 to 7 with something like `Mauvaise dét…/dél… · retour trop… · Achat Go · envoi Pro`
- `Pro → carbon … selon photo Lucho` — a model swap decided from a photo Lucho took
- `A remplacé le 12` — replaced on the 12th
- A struck-through block beginning `des recours…`

**What the arrows mean:** several rentals show a model substitution (`Pro → carbon`, `Pro → GO`).
This is the upgrade case the CRM already guards against. Billing follows the variant that was
charged, never the model name written on the order, so a substitution must not change the price.
Order #1006 is the existing example.

---

## Block 2 — fleet snapshot, 19 August

Left-margin abbreviations appear to be `loc` = out on rental, `local` = on site,
`R` = returning, `envoi` = shipped.

| Device | Margin | Note on the line | Reading confidence |
|---|---|---|---|
| Go 1 | `loc` or `Ra` | struck-through word | **low**, cannot read the struck word |
| Go 2 | `local` | `1 batterie (on a envoyé à qui …)` | medium, tail unreadable |
| Pro 1 | `loc` | `Tazibt 16–23` | **high** |
| Pro 2 | `loc` | struck-through ⇔ `Solal` | medium |
| Carbon 1 | `R` | `Retour en cours` | **high** |
| Ultra 1 | `envoi août` | — | medium |
| Carbon 2 | — | `Guyader 13–20` | **high** |

---

## What this settles, and what it does not

**Three assignments are legible enough to act on:**

- Pro 1 → TAZIBT, 16–23
- Carbon 2 → Guyader, 13–20
- Pro 2 → Solal (dates unclear, likely the 17–21 Go row is a substitution, needs checking)

**It also contradicts the computed fleet status, in a useful direction.** The four devices that
disagreed were Go 1, Go 2, Pro 2 and Carbon 1. This page says that as of 19 August:

- **Carbon 1 was genuinely "Retour en cours"**, which is what Airtable stored. The computed value
  said Disponible. So on this one the *stored* value was right and the calculation was wrong,
  or more likely the calculation was right by the 23rd and the note is simply four days stale.
- **Pro 2 was genuinely out with Solal**, so `En location` was correct on the 19th.
- Go 1 and Go 2 stay unresolved. Go 2 has a battery problem noted, which may be why it reads
  as unavailable without an attached rental.

**The lesson for the calculation:** at least one of those four was not a data-entry error. Before
finishing the migration, check each of the four against this page and against the real dates,
rather than assuming the computed value wins every time.

**Go 2's battery note is an incident with no record.** Nothing in `CONTROLES ENTRETIENS` covers
it. If a device is unavailable because of hardware, the incident register is where that belongs,
otherwise the fleet status has no way to know.
