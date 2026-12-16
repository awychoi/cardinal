---
treatment: hero
order: 20
kicker: Private · Serverless
banner: docs/design/app-arcade-overview-dark.png
banner_alt: >-
  Cardinal overview in the Arcade theme, showing net position, cash and card balances, a
  plain-language summary, and upcoming payments for synthetic demo data.
logo: src/assets/brand/cardinal-lockup-dark.svg
logo_light: src/assets/brand/cardinal-lockup.svg
back_focal: 27% 34%
back_zoom: 1.45
link:
  href: https://github.com/awychoi/cardinal
---
## What it is

Cardinal brings bank accounts and credit cards into one local-first balance sheet, with cash and card spending.
Calendar-month spending stays distinct from statement cycles; amounts can sync through Plaid, import from CSV, or be entered manually. No more accounts, cloud, or telemetry (besides the optional Plaid).

The Card Desk shows each card's statement cycle, the next 30 days of payments, and the cash left after known minimums. The Close gives a completed month a page, a stamp, and a margin note. ⌘K searches every month, CSV mappings are remembered per account, and category names can be renamed or merged for existing rows and future imports.

The vault is SQLCipher-encrypted; an Argon2id-derived key wraps the data key behind a passphrase that
is never stored, hence irrecoverable, by design. Optional Plaid credentials live in the macOS Keychain, and the renderer never receives them.
