<img src="docs/design/cardinal-lockup-dark-panel.svg" alt="Cardinal — local-first balance sheet for macOS" width="320">

An open-source, local-first balance sheet for macOS. Import accounts or connect via Plaid to aggregate all transactions in one place, across all accounts. Monitor due dates, review expenses all in one place.

Card Desk brings card statement cycles, the next 30 days of payments, and the cash left after known minimums into one desk. The Close gives a completed month a page, a stamp, and an editable margin note. Search every month with ⌘K; remember CSV mappings per account; enter a manual card's own balance and currency; build a merchant rule from the transaction in front of you; rename or merge a category without rewriting its source.

Built with Tauri 2, React, TypeScript, Rust, and SQLCipher.

Early and experimental: interfaces and storage formats can change.

![Cardinal overview in the Arcade theme, dark mode, showing net position, cash and card balances, a plain-language summary, and upcoming card payments for synthetic demo data](docs/design/app-arcade-overview-dark.png)


## Requirements

- macOS 13 or newer (developed on Apple Silicon)
- Xcode Command Line Tools: `xcode-select --install`
- Rust stable via [rustup](https://rustup.rs)
- Node.js 22.12+ and pnpm 12 (`corepack enable`)
- SQLCipher is compiled in from the vendored crate; nothing else to install

## Run it

```bash
git clone https://github.com/awychoi/cardinal.git
cd cardinal
pnpm install --frozen-lockfile
pnpm tauri dev
```

The first Rust build takes a few minutes. The app opens locked: create a vault, or choose **Open demo
(synthetic data)** to look around.

## Build a macOS app

```bash
pnpm tauri:build
open src-tauri/target/release/bundle/macos/Cardinal.app
```

The bundle identifier is `com.awychoi.cardinal`, and backups from before the rename remain
restorable.

This is a local build, not a distribution: the executable is linker-signed ad hoc and the `.app` is
not bundle-signed, notarized, or sandboxed. Sign it with `scripts/local-signing.sh` for a stable local
identity, or re-sign ad hoc:

```bash
codesign --force --deep --sign - src-tauri/target/release/bundle/macos/Cardinal.app
```

## Tests

```bash
pnpm verify          # typecheck, lint, unit tests, production build
pnpm test:e2e        # Playwright; run `pnpm exec playwright install chromium` first
cd src-tauri && cargo test
```

Enable the repository's secret-scanning hook once per clone:
`git config core.hooksPath .githooks`.

## Security notes

- **There is no passphrase recovery.** Lose the passphrase and every backup passphrase, and the data
  is unrecoverable.
- The ledger is encrypted at rest with SQLCipher; backups are encrypted containers. Plaintext CSV
  exports are not protected — the app warns before writing one.
- The UI never receives the passphrase or provider tokens; those stay in Rust and the macOS Keychain.
- Read [SECURITY.md](SECURITY.md) before relying on this for real data.

## Documentation

- [Documentation index](docs/README.md)
- [Architecture overview](ARCHITECTURE.md)
- [Plaid setup and linking](docs/plaid.md)
- [Backup and recovery](docs/backups.md)
- [Theme (Edition) authoring](docs/themes.md)

## License

Copyright 2026 awychoi. Licensed under the [Apache License, Version 2.0](LICENSE).

The software is provided **as is, without warranties of any kind**, and you use it **at your own
risk**. Keep your own backups; the author is not liable for lost data, forgotten passphrases, or
incorrect financial figures.

## About this project

A fun experimental agentic AI workflow project by [Wai Yin Choi](https://wychoi.com). Expect rough
edges, changing directions, and new ideas over time.
