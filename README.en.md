# dsh-safe-cleanup

**English** · [简体中文](./README.md)

"Safe Cleanup" - a general-purpose cleanup plugin for DeepSeek Harness. It removes caches and orphan files while automatically protecting the system/config files that DSH modified and all installed plugin data.

- Pure Node >=20 (compatible with 24), ESM, **zero runtime dependencies**, zero outbound network requests.
- Docker (UGREEN NAS / Linux x64) and Windows / macOS / Linux desktop share the same `src/core/*`; only the capability probe results in `env.mjs` differ.
- Supports all profiles: `web / desktop / cli / acp / headless`.
- Form factor: DSH Host bundle; `dsh.bundle.patch` -> `cordis.patch.yml` registers the Loader row; the host entry exports the Cordis-standard `apply(ctx, config)` and the settings page is contributed by the `dsh.client` browser module into the official `settings.section` slot. `dsh plugin add` registers and activates it automatically, **no manual insert needed**.

> Compatible with: dsh >=0.4.0-rc.2, Node.js >= 20
>
> Install: `dsh plugin --profile web add github:RaneVale/dsh-safe-cleanup`

## Installation

```bash
# Package-name form required by the spec (npm source)
dsh plugin --profile web add dsh-safe-cleanup
dsh plugin --profile desktop add dsh-safe-cleanup

# GitHub source available today
dsh plugin --profile <your-profile> add github:RaneVale/dsh-safe-cleanup
```

After installation, the "Safe Cleanup" settings page appears in the left sidebar of Settings. `dsh plugin add` automatically applies the bundled `cordis.patch.yml` (inserting `id: dsh-safe-cleanup` and a `name: 'dsh-safe-cleanup'` row); the host entry exports `apply(ctx, config)` per the Cordis contract, the browser half is delivered by `package.json`'s `dsh.client` (`platform: web`) through the official client module system and registers into the `settings.section` slot, and the host serves same-origin `/dsh-safe-cleanup/api/*` endpoints guarded by a custom request header and same-origin checks. The `dsh.bundle.patch` declaration makes Harness activate the package as a layer and lists it as a plugin in marketplace catalogs.

```bash
dsh --profile <your-profile> --dump-config   # verify the composed tree
```

### Search and install from the DSH plugin market

This repository carries the GitHub topics `dsh-plugin` / `dsh-bundle` and ships an official format 1 index ([`market/index.json`](./market/index.json)), so every marketplace path can find and install it directly. The index is validated by the official `@deepseek-ai/dsh-plugin-market-index` validator (`npm run validate:market`); versions use a `git` source pinned to a fixed commit.

**A. Official "Custom plugin indexes" Discover (recommended)**

1. Open DSH Web UI -> **Plugins** -> enable **Custom plugin indexes** under **Experimental plugins** (a **Discover** tab then appears on the Plugins page).
2. Go to **Discover** -> **Add index source** and enter this plugin's index URL:
   - `https://cdn.jsdelivr.net/gh/RaneVale/dsh-safe-cleanup@main/market/index.json`
3. Search Discover for the Chinese title (or `safe cleanup`, `cleanup`, `cache`), open the card -> **Install** -> confirm the version and source (Git repository + fixed commit) -> `dsh plugin add` completes automatically.

> This plugin has also been appended to the [official index of `RaneVale/dsh-smart-memory-plus`](https://cdn.jsdelivr.net/gh/RaneVale/dsh-smart-memory-plus@main/market/index.json), so environments already using that index source need no changes at all - just refresh Discover.

**B. Community marketplace plugins (auto-indexed via the `dsh-plugin` topic)**

After installing any plugin that provides a marketplace UI, search its marketplace in Settings for the Chinese title and install with one click (CI scans topics periodically; a new repository enters the index within about 2 hours):

```bash
dsh plugin --profile web add github:bradeGithub/DSH-Plugins-Marketplace
dsh plugin --profile web add github:AwesomeHou/dsh-plugin-marketplace
```

**C. Directory sites**

- `cordis.run` / `dsh.fish`: catalogs candidate plugins declaring `dsh.bundle`; submit via the [dsh.fish form](https://dsh.fish/zh-CN/submit) with type **Bundle** and source `github:RaneVale/dsh-safe-cleanup`, and the registry re-reads the real `package.json` manifest. Signing in with the same GitHub account as the repository owner approves it immediately.
- `deepseekplugin.org`, `dshbazaar.io` and other catalogs that scan the `dsh-plugin` topic will list it after their next scan.

> **npm note**: this project does not publish an npm package by default; marketplaces and catalogs uniformly use the GitHub source (a `git` source pinned to a fixed commit in the index). The source is self-contained ESM with no build step, so installing from Git needs **no** `allowBuilds` build permission and works immediately. If an npm form is wanted later, publish directly as `dsh-safe-cleanup` and keep `package.json`'s `name` in sync with `cordis.patch.yml`'s `insert[].name`.

## Standalone CLI

```bash
# Scan (dry-run by default: report only, never deletes files)
dsh-safe-cleanup --home /volume1/docker/deepseek-harness/data

# Two-phase execution: scan for a planId, then confirm explicitly
dsh-safe-cleanup --home /volume1/docker/deepseek-harness/data --json          # get planId
dsh-safe-cleanup --home /volume1/docker/deepseek-harness/data --apply --plan-id <id> --confirm

# Other flags
--include-ledger   enable optional targets that are off by default (cost-meter ledger details/shards, system/browser/toolchain caches)
--restore <batch>  restore by batch
--list-batches     list quarantine batches
--purge --confirm  empty the quarantine (second confirmation, never model-triggered)
```

Without `--home`, `$DSH_HOME` and runtime detection are used in that order.

## Safety model

1. **Structurally bounded deletion scope**: candidates are enumerated only from proven renewable derived-data roots inside `$DSH_HOME`; paths outside `DSH_HOME` never enter the candidate set.
2. The **protected set P** (`protect.mjs`) merges five evidence streams: tool-flow audit / dynamic plugin reference lock / explicit user registration / static protected directories / live references. The order is hardcoded as "check P before judging any candidate".
3. **realpath normalization + bidirectional parent/child prefix overlap**, rejecting symlinks/junctions, path traversal, drive roots and workspace files; when active status cannot be confirmed, fail closed and treat it as active.
4. **Dry-run by default**; execution requires `planId + confirm:true`, rechecks each item's fingerprint (size + mtime, optional sha256), and skips with an honest report when a fingerprint changed.
5. **Deletion == move** into `$DSH_HOME/trash/dsh-safe-cleanup/<timestamp>/`, preserving relative paths, writing a manifest and journal, and supporting per-batch restore.
6. No tool that can delete arbitrary files is registered for the model; the model may at most emit suggestions / risk tiers.

## Interface

WiseCare365 / 360 style: scan first, clean afterwards. Risk tiers `safe / caution / risk`, only `safe` is checked by default; risky items are prominently flagged and never silently selected; the "Protected" read-only section is not selectable. Basic scanning is purely static with zero model calls.

The interface is mounted by `client/client.js` through the official `settings.section` slot and has two tabs, Scan results and Quarantine: category filters, search, one-click select all no-risk items, two-phase confirmed cleanup, and per-batch restore. Emptying the quarantine requires two separate confirmations. All data flows through the host `/dsh-safe-cleanup/api/*` endpoints, which require the `x-dsh-safe-cleanup: 1` header and enforce same-origin; cross-site pages cannot call them.

## Tests and validation

```bash
npm test                 # full acceptance suite (incl. bilingual docs contract)
npm run check:client     # browser-half bundle smoke check
npm run validate:market  # official format 1 index validator
```

All tests run in isolated temporary `DSH_HOME` instances and never touch real DSH data; test installs are cleaned up afterwards and the uninstalled state is verified.

## Publishing a new version

Commit the code to get a commit SHA, then run `node scripts/update-market-index.mjs --commit <SHA>` to append the version entry, run `npm run validate:market`, commit `market/index.json`, and tag with the same name (`Vx.x.x`). Update `package.json`'s `version` and the header comment of `cordis.patch.yml` accordingly.

## Documentation policy (hard requirement)

1. The plugin documentation must be maintained in two versions: `README.md` (Chinese) and `README.en.md` (English only).
2. Chinese is the primary language; `README.md` is the version shown first by default in the repository.
3. Both versions must carry a mutual switch link at the top; entering `README.en.md` shows English content only, with no Chinese mixed into the body.
4. Section structure, installation / CLI commands and validation scripts must stay identical; never update just one version.
5. All of the above is enforced by `test/13-bilingual-docs.test.mjs` inside `npm test`; violating any rule fails the test suite.
