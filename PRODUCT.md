# Product

## Register

product

## Users

Internal operations team for ExoBoost exoskeleton rentals: Lukasz (owner, validates money decisions), Jay (Chronopost labels), Lumecav warehouse staff (carton prep and return inspections, often on a phone via QR code), Saad (builds and operates the CRM). All francophone; the UI is French. Used daily at a desk, occasionally on mobile at the warehouse.

## Product Purpose

Track every rental from Shopify payment to deposit refund: sync orders into Airtable, show a fleet planning, a 13-step pipeline (spec: docs/sources/original/pipeline-locations-exoboost-v15.html), client and machine records, maintenance and incident registers, and queue outgoing client messages for human approval. Success = the team never loses track of a rental, a machine, or a deposit.

## Brand Personality

Calm, dense, operational. Aligned with the ExoBoost store theme: Instrument Sans, brand blue #307CF9, light grey ground, Space Mono for data. Lukas confirmed twice: keep this design ("on garde le design que tu as fais").

## Anti-references

- The mockup file CRM Locations Mockup.dc.html: content reference only, never its design.
- Generic SaaS dashboard chrome: hero metrics, decorative gradients, glassmorphism.
- Anything that changes what the v15 pipeline HTML represents (Lukas rule, 30/08: content must not change).

## Design Principles

- Content is contractual: pipeline steps, mail texts and rules come from Lukas's documents verbatim; design serves them.
- Dense but legible: operators scan tables and cards all day; contrast and hierarchy beat decoration.
- Every state visible: queued vs sent messages, signed vs unsigned, late vs on time, always distinguishable.
- No browser-rendered verification: changes are validated by reading markup, scripts and tests, then by Saad's own eyes before deploy.
- Calm color: brand blue for action and selection, semantic tints for states, nothing else.

## Accessibility & Inclusion

Internal tool, no formal WCAG mandate, but target AA contrast (4.5:1 for small text) and full keyboard operability: warehouse and desk users include non-technical staff. French language throughout. Reduced motion already respected globally.
