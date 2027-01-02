# DSH Connect MiniMax Code (`dsh-connect-minimaxcode`)

Bring the models of the **MiniMax Code desktop app (China region)**, already signed in on this machine, into **DeepSeek Harness (DSH)**. Install it and it works — there is no API key to configure.

![license](https://img.shields.io/badge/license-MIT-blue.svg)
[![version](https://img.shields.io/npm/v/dsh-connect-minimaxcode?color=cb3837)](https://www.npmjs.com/package/dsh-connect-minimaxcode)
[![CI](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/actions/workflows/ci.yml/badge.svg)](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/actions/workflows/ci.yml)

[简体中文](README.md) | English

## Inspiration

The community established the route this plugin follows: **a model already signed in on a desktop app can be moved into DSH with zero configuration** — no handling of accounts or passwords, no new authentication scheme; it just attaches a provider to the login state the machine already has and reuses DSH's built-in provider adapter. This plugin applies the same approach to MiniMax Code:

| | Sibling plugins | This plugin |
|---|---|---|
| Data source | Local login state of their own desktop app | Local login state of the MiniMax Code desktop app |
| Integration | Registers a DSH provider and exposes the already-signed-in models | Same |
| Catalog source | Live model list from upstream | Same |

Several implementations exist in the same direction; for **how the plugin is structured and how the provider is registered**, this plugin follows **[dingminhua/dsh-connect-workbuddy](https://github.com/dingminhua/dsh-connect-workbuddy)** and the same author's [dsh-connect-trae](https://github.com/dingminhua/dsh-connect-trae).

> These projects are developed independently and are not affiliated with this one. This plugin's directory layout and `cordis.patch.yml` follow the existing conventions of the DSH plugin structure.

---

## ⚠️ Important notice (read this first)

- **This project is for learning and research only.** It is not aimed at production use and comes with no commercial support.
- **This is an unofficial plugin.** It is not affiliated with MiniMax or DeepSeek, and is not endorsed or authorized by either of them.
- The plugin only **reads the credentials of the MiniMax Code account already signed in on your own machine**, and only drives **your own account on your own computer**.
- **Do not** use this plugin for commercial purposes, beyond reasonable personal use, or for any **bulk** account creation/use or for cycling multiple accounts to **evade a single account's free allowance or rate limits**. The optional account pool is only for managing **accounts you legitimately own yourself**; apart from the pool's **off by default** "pick one per day" switch, switching is always manual.
- The plugin depends on **undocumented (non-public) MiniMax client APIs**. When MiniMax updates its client, those APIs may change and the plugin may stop working.
- You are responsible for complying with the [MiniMax Terms of Service](https://agent.minimax.cn/doc/zh/terms-of-service.html). You bear all consequences of using this plugin (account restrictions, quota resets, service interruption, and so on).
- The authors of this project are not liable for any direct or indirect loss caused by the use or misuse of this plugin.

---

## Highlights

- **Zero configuration**: the login state of the MiniMax Code desktop app is read automatically, and no plaintext token is ever stored in DSH
- **Dynamic model catalog**: pulled live from the upstream API, so upstream adding or removing models needs no plugin update
- **Follows upstream's own order and recommendation**: upstream publishes `model_order` and `advisor_recommended`; the plugin sorts by the former and marks the latter (the catalog served on 2026-12-13 marks no model at all, so neither does the plugin right now)
- **Reasoning effort as upstream declares it**: for a model that declares `effort_options`, the host offers **only** the levels upstream declares, and the request is sent in upstream's `adaptive` thinking form with `output_config.effort`
- **Credit balance at a glance**: the pill in the composer tool row (beside the model picker) shows the remaining MiniMax Code credits and the consumption accumulated on this machine
- **Live usage accounting**: the token usage of every request is taken from the upstream response itself, and can be converted to an equivalent cost using the official price list
- **Daily token usage as a calendar heatmap**: the account's daily consumption is drawn as a calendar — the whole year on the plugin page, the last 12 weeks in the sidebar console, the last 8 weeks in the pill's hover panel; the darker the square, the more that day was spent
- **Limited-time activity is visible**: the activity upstream publishes (such as "half price during the quiet hours") is shown on the plugin page — it decides what a request costs right now
- **Reuses the official adapter**: upstream speaks the standard Anthropic Messages protocol, so DSH's built-in provider is reused as is; tool calls, reasoning blocks and context compaction are all handled by DSH
- **Works without the desktop app**: the plugin can sign in on its own with the OAuth device code flow; you confirm in your own browser and the plugin never sees a password
- **Daily check-in**: MiniMax Code grants credits every day and the desktop app does **not** claim them for you; the plugin shows the seven-day cycle and can claim the day's grant
- **An optional account pool**: add your own other MiniMax Code accounts on the plugin page, check in for each of them, and switch which one is active by hand; without added accounts the plugin behaves exactly as before (no accounts file is created). Cycling accounts to get around a single account's free allowance may violate MiniMax's terms, the page says so, and the pool does **not** switch on its own — with one exception, an **off by default** "pick one per day" switch (see below)
- **One per day, if you want it**: with the switch on, the plugin picks the account with the **most credits left** once a day and remembers the choice — if any candidate's balance cannot be read it picks **nothing** (half a leaderboard is no reason to move the traffic); the switch sits in the plugin page's account block
- **Balances stay with their account**: a balance belongs to the account it was read for — switching accounts drops the previous account's balance, plan, reset-card and usage views instead of showing them against the new account
- **A refused renewal is no longer always a sign-out**: when the upstream refuses a renewal the plugin reads the error code it sent — only `invalid_grant` (the refresh token really is spent) is **permanent** and asks for a new sign-in; an upstream that is merely busy (`400` with another code, `5xx`) **keeps the credential** and waits for the next try
- **Spending order is yours to set**: upstream's "use credits once the allowance is reached" is off by default, and while it is off a spent weekly allowance refuses calls even with credits in hand — the plugin page switches it, along with "paid credits first for image and video"
- **Reset cards and the subscription expiry are visible**: when a window is spent, a reset card is the only way to start a fresh one — the plugin lists each card's deadline and says when to use it, and can spend one after a two-press confirmation (the only irreversible thing the plugin does)
- **The subscription expiry is visible**: the date, with an "N days left" countdown beside it
- **Read-only towards the desktop app**: the plugin only **reads** the app's login state — it **never renews it and never writes it back**; beyond a sign-in you start yourself, it writes only after you press a button yourself — switching either credit flag, or spending a reset card you picked
- **Follows the selected model**: the balance sits in the **composer tool row beside the model picker**, and is drawn **only while a MiniMax model is selected** — picking another connector's model hides it entirely instead of misleading you with MiniMax's balance
- **An icon and two languages of its own**: a 48×48 SVG ships with the package, so the plugin page no longer shows the default placeholder; the title and the introduction come in Chinese and English, and the interface follows the host's language
- **Image input**: models whose catalog entry declares the `image` input modality (`M4`, `M3`, `M3.1-Flash`) take pictures directly; the host's attachment service reads the image into request bytes, and the plugin only has to connect the durable reference to it
- **A sidebar console**: an icon in the sidebar rail opens the credit balance, plan expiry, limit windows, spending-order flags, reset cards and check-in — the same information as the plugin page, without the generation form (a generation belongs in the conversation or on the plugin page); on a host without the layout service it simply does not appear, and everything else is unchanged
- **Advisor mode**: the desktop app's advisor is here too, a zero-parameter tool the main model calls at its own discretion — the whole conversation goes to a stronger model and the advice comes back as the tool's result. It consults `MiniMax-M4` at `high` effort by default; it is **off** unless asked for, with `advisor: true` in a profile's patch config or `DSH_MINIMAXCODE_ADVISOR=1`
- **Web search and page reading**: MiniMax's own search and page reading are registered into the host's web capability — sites the host's own search cannot open are reachable through the MCP gateway; **no credits are spent** (measured: the allowance was unchanged after three searches)

## Prerequisites

Either:

1. **The MiniMax Code desktop app (China region) installed and signed in** — the plugin reuses its sign-in (the easy way)
2. **Nothing installed** — press "Sign in to MiniMax Code" on the plugin page; the plugin starts an OAuth device code flow and you confirm with your own MiniMax account in a browser (this needs `account.minimax.cn` to be reachable)

Plus DSH desktop (built-in core `>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0`, see `engines.dsh` in `package.json`; tested on `0.2.2-rc.5` and `0.3.0-rc.3`) or the Web profile.

> **Sending a picture needs the host's attachment service**: the plugin does not read images itself — the host's durable attachment service turns a stored reference into request bytes, and the plugin only connects the two. On a host without that service the plugin still loads and text still works; only image requests are refused (`pi-ai image input requires the durable attachment service`).

## Compatibility: which DSH versions this works on

**Supported DSH: `0.2.2-rc.5` through `0.3.x`** — that is the range in `engines.dsh`. This release moves the upper bound **up** to just before `0.4.0`, because the host published `0.3.0-rc.1` and the plugin works on it too — but **not by changing the declaration alone**: the host changed the route's field contract on `0.3.0`, so declaring it without changing the code would ship a package that installs on the host it claims to support and then cannot send a picture.

The floor is still `0.2.2-rc.5`. The previous release declared `0.1.6-alpha.2`, a floor found by reading the host packages' published history version by version. The `0.2.2-rc.5` release moved the floor **up**, and not because the plugin gained features: **the host's own dependency chain raised it**. `dsh-llm-pi-ai 0.2.2-rc.5` asks for cordis `~4.1.0`, schemastery `~3.19.0` and pi-ai `^1.3.0`, and the plugin follows. Declaring the floor without moving the code would have shipped a package that does not build against the host it claims to support.

### Why the range is written as two segments (`||`)

`engines.dsh` reads `>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0`, **not** the wider-looking `>=0.2.2-rc.5 <0.4.0-0`. The reason is npm's own semver rule: **a prerelease version is only admitted by a comparator that names a prerelease of the same tuple**. That wider interval contains `0.3.0` but **not `0.3.0-rc.1`**, so a user on the 0.3.0 prerelease would be refused outright. The first segment keeps the `0.2.x` line; the second picks up the `0.3.0` line from `0.3.0-rc.1` on.

The host's own check of whether a plugin may install and run uses `semver.satisfies(version, range, { includePrerelease: true })` — so this release was **tested on both `0.2.2-rc.5` and `0.3.0-rc.3`**, and each line ran the whole suite.

The host publishes its own packages under **the same version numbers as the desktop** (DSH `0.2.2-rc.5` ships `0.2.2-rc.5` packages), so "which release first had this API" can be answered straight from npm. Every row below was read out of that version's published source:

| Host capability | First version | What the plugin uses it for |
| --- | --- | --- |
| `llm.registerAdapter` | `0.0.1-rc.1` | registering the MiniMax Code provider |
| `webServer.register` (`kind: 'exact'`) | `0.0.1-rc.1` | the status, action, generation and capability routes |
| `attachments.saveImage` | `0.0.1-rc.1` | storing a generated picture as an attachment |
| client `slots` / `sessions` services | `0.0.1-rc.3` | the credit pill and the composer tool row |
| `conversation.input.left` slot | `0.0.1-rc.1` | where the pill and the generate entry sit |
| `dsh.client.inject` / `immediately` | `0.0.1-rc.1` | loading the client half |
| `session.beginSubmission` / `binding()` / `scope()` | `0.1.2-alpha.2` | the picture going out **and showing up in the conversation** |
| `inputActions.addAttachments` / `conversation.createDrafts` | `0.1.3-alpha.2` | the picture going into the input box (the draft channel) |
| **`plugins.bundle.config` slot** | **`0.1.6-alpha.2`** | **the plugin page (generation panel, check-in switch, the full bill)** |
| **`cordis.patch` manifest patch** | **`0.1.6-alpha.2`** | **offering the provider in the model picker without changing the default** |
| **the route's `maxRequestImages` / `imageOffloadCountQuantum`** | **`0.2.2-rc.5`** | **the resolved model route has to carry these two image-count bounds (the library's own defaults — 50 images retained per request, an offload step of 10)** |
| **`RequestMessage`** | **`0.2.2-rc.5`** | **a one-shot input carries no provenance, so prompt extraction reads it as such** |
| **the route's `maxImageBytes` / `requestImageBudgetCount`** | **`0.2.3-alpha.1`** | **the 0.3.0 line renamed a field on the resolved route and added a required divisor; the plugin carries both spellings** |

**The last two rows are the floor now** (the `maxRequestImages` / `imageOffloadCountQuantum` row and the `RequestMessage` row), and together with the host's own dependency chain they raise the floor to `0.2.2-rc.5`. An older host is **no longer supported** — not "a few features fewer", but a host whose package versions do not match, so the plugin does not even build there.

**The row before last is what the upper bound had to change**: from `0.2.3-alpha.1` the host renamed the per-image byte cap on the **resolved** route from `requestImageMaxBytes` to `maxImageBytes`, and added a **required** `requestImageBudgetCount` (the host divides the aggregate byte budget by it). The plugin builds its route by hand (the host's own `resolveProfiles()` never runs for it), so both spellings have to be stated: the host line that knows a key reads it, and the one that does not ignores it. Leaving `requestImageBudgetCount` out fails **silently** — the host divides by `undefined`, and `NaN < 1` is false, so the host's own `INVALID_CONFIG` guard **does not** fire; the `NaN` travels into the attachment layer and comes back as `INVALID_ATTACHMENT_REF`.

### Older hosts

The plugin did work on `0.1.6-alpha.2` through `0.2.2-rc.4` (the models, the credit pill, the generate entry in the composer, a picture reaching the conversation, the plugin page). This release does not support them any more: what had to change is precisely the contract between `dsh-llm-pi-ai` and pi-ai, and a contract change cannot be "worked around" on an old host — the route it resolves there has no image-count bounds, and the requests it hands over are not shaped like `RequestMessage`.

> This table was **read out of the published history of every host package on npm**, version by version — not estimated.
>
> **And it does not stop at an inference**: this repository's lockfile resolves the host packages to `0.2.2-rc.5`, so every release compiles, builds and runs the whole suite **against that oldest host** — the floor is verified on every release, not concluded once. The method is written down in the repository: pull each host package at each version and look for the API in the source it shipped.
>
> **The upper bound is verified too**: CI runs the same tree against both `0.2.2-rc.5` and `0.3.0-rc.3`, with the full typecheck, test suite and build on each — both lines have to pass, because `0.3.0` changed the route's field contract and compiling on one line alone does not prove the other.
## Installation

**Option 1: install from the Git repository** (recommended, gets the latest code)

```bash
dsh plugin --profile desktop add github:JeffTsuiCUG/dsh-connect-minimaxcode
```

**Option 2: install from npm** (available once published)

```bash
dsh plugin --profile desktop add dsh-connect-minimaxcode
```

For the Web profile, replace `--profile desktop` with `--profile web`.

> **Installing a locally modified clone**: do not pass a directory path to `dsh plugin add` — pnpm installs it as a link and nests dependency symlinks inside the plugin's own `node_modules`; the host's plugin sandbox gets `EPERM` stat-ing those links and the plugin fails to activate (`failed to import`). Pack a tarball first, then install the tarball so dependencies resolve in the profile root `node_modules` like a registry install:

```bash
pnpm pack
dsh plugin --profile desktop add ./dsh-connect-minimaxcode-0.22.0.tgz
```
> The desktop profile is owned exclusively by the Electron app. If the `dsh` command is not on your PATH, use the carrier CLI bundled with the DSH app (the path depends on the install location, for example `<DSH install dir>\resources\runtime\cli\bin\dsh.cmd`).

After installing, the plugin hot-reloads, and the models then show up under the **MiniMax Code** group in the model picker.

> The credit pill and the plugin page card are browser-side plugins, so **the first install, or an upgrade to 0.3.0 or later, requires one DSH restart** before they appear (the model route itself does not need a restart).

### If the install is blocked by `allowBuilds`

This repository commits the build output `lib/`, so a normal install does not trigger a build. If you see:

```text
[ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED] Failed to prepare git-hosted package
```

it means you are on **a commit older than `0.2.1`** (those versions did not commit `lib/` yet). Two ways out:

- Pin a version with the syntax above: `github:JeffTsuiCUG/dsh-connect-minimaxcode#v0.2.1`
- Or add the `allowBuilds` entry pnpm suggests to that profile's `pnpm-workspace.yaml` and retry

## Usage

1. **Confirm the desktop app is signed in**
   Open the MiniMax Code desktop app and check that you are signed in. The plugin reads the local login state that the app writes.

2. **Install the plugin** (with the command above) and wait for the hot reload to finish.

3. **Pick a model**
   Open the DSH model picker and choose a model under the **MiniMax Code** group. The available models come from the live upstream catalog, for example `M3`, `M3.1-Flash`.

4. **Chat as usual**
   Just use it. Tool calls are executed by DSH's local tools; the plugin only provides the model channel.

5. **Sign in again when the token expires**
   MiniMax Code has **two login states that are not interchangeable**, and this plugin uses one of each:

   | Credential | Location | Lifetime | Used for |
   |---|---|---|---|
   | JWT | `~/.minimax/local-runtime.auth.json` | about 15 days | Model gateway (`/mavis/api/v1/llm/v1/messages`) |
   | OAuth (`mmoat_`) | `~/.minimax/auth/prod/<region>/mcode-public/auth.json` | about 1 hour | Account and credit reads (`/matrix/api/v1/commerce/get_membership_info`) |

   The two credentials are not interchangeable: the JWT gets `401` on every account API call, and the OAuth token does not work against the model gateway. **Model traffic** uses the JWT, **the credit display** uses OAuth.

   | Symptom | Meaning | What to do |
   |---|---|---|
   | Everything works | Both credentials are valid | — |
   | The model reports an auth error | The JWT has expired | **Sign in again** in MiniMax Code, then restart DSH |
   | The credit pill says "login state expired" | The OAuth token expired | The plugin does **not** refresh it for the app; open the MiniMax Code desktop app once and let it refresh the token itself |

   > An expired OAuth token does **not** affect model traffic: the JWT is still valid and the model works as usual — only the credit pill cannot fetch a balance for a while.
   >
   > The plugin no longer renews the app's token with the app's own refresh token. A renewal **rotates** the refresh token, so a successful renewal has to be written back; and since 3.1.23 the app trusts `auth.json` only when its `generation` matches the `auth-state.json` beside it, so writing back outside the app's own lock would leave the two files disagreeing and the app would report `error` and ask you to sign in again. **Reading costs the user nothing; renewing can cost them their login** — so when the token has expired, open the app once.

### About response latency

In today's catalog, `M4` and `M3.1-Flash` **require reasoning before any output and cannot turn it off** (`M3` declares its reasoning as switchable, on by default). Therefore:

- There is a wait before the first character appears (measured: about 3 seconds for M3.1-Flash)
- The reasoning is streamed back live as `thinking` blocks, so you can see the model "thinking" in the interface
- This is the model's own behaviour, **not latency caused by the plugin**

If you care more about the immediacy of streaming feedback, keep one of DSH's official models or another provider as a fallback.

## How it works

1. Read `~/.minimax/local-runtime.auth.json` (the plaintext login information the MiniMax Code app writes) and **parse its JWT in memory only**
2. Call `GET /mavis/api/v1/models` to fetch the live model catalog (including context length, multimodal support, tool calling and other capability declarations)
3. Register the `minimaxcode` provider, pointing at `POST /mavis/api/v1/llm/v1/messages` (the standard Anthropic Messages protocol)
4. Read the OAuth token from `~/.minimax/auth/prod/<region>/mcode-public/auth.json` (**read-only, no renewal**), and read the `auth-state.json` beside it to judge whether that credential is still the app's current one
5. Call `POST /matrix/api/v1/commerce/get_membership_info` for the credit balance, and hand it to the UI pill through the plugin's own status endpoint `/plugins/dsh-connect-minimaxcode/status`

### Four compatibility fixes for the gateway

These are the differences that had to be handled in practice, and they are the main reason this plugin is not "just a different URL and it works":

| # | Symptom | Fix |
|---|---|---|
| 1 | The gateway only accepts `Authorization: Bearer`, while pi-ai sends `x-api-key` by default; the latter on its own returns `401 token is required` | Attach an `Authorization` header to the model descriptor (the gateway accepts both headers) |
| 2 | The Anthropic SDK appends `/v1/messages` to `baseUrl` itself; if `baseUrl` already ends with `/v1`, the request path becomes `/v1/v1/messages` and the gateway returns `503 direct_route_not_configured` | Cut `baseUrl` before the version segment and let the SDK complete it |
| 3 | A model upstream declares `forced_on` refuses to have reasoning disabled, and "disable reasoning" makes pi-ai send `thinking: {type: "disabled"}`, which the gateway rejects with `400 ... requires adaptive thinking` | Mark the "off" level as unsupported only for those models, so the field is omitted (which the gateway accepts); a `switchable` model keeps its "off" level |
| 4 | Upstream now lists the `adaptive` thinking form for the models that declare `effort_options`, and takes the level in `output_config.effort`; pi-ai's default sends the budget form `thinking: {type: "enabled", budget_tokens}`, which carries **no** effort | Set `compat.forceAdaptiveThinking` for those models, so pi-ai sends `thinking: {type: "adaptive"}` with the level in `output_config.effort` (the gateway accepts it — see `docs/ACCOUNT-ENDPOINTS.md`) |

The plugin contains **no** hardcoded token, account or API key.

## Signing in without the desktop app

The plugin can sign in on its own, using the same **OAuth 2.0 device authorization grant** (RFC 8628) the desktop app uses:

1. The plugin asks `account.minimax.cn/oauth2/device/code` for a device code and gets an eight-character user code and the page to authorize it.
2. You open that page, sign in to **your own** MiniMax account, and approve the request.
3. The plugin polls `oauth2/token` and receives the `mmoat_` token and a refresh token.

What this means in practice:

- **The plugin never sees a password or a verification code** — the only human step happens in your own browser, on the account site's own page.
- **PKCE is used**, so a leaked device code cannot be redeemed without the verifier that never leaves the process.
- **One token is enough**: the `mmoat_` token works against the model gateway (`agent.minimax.cn/mavis/api/v1/llm`) *and* the account endpoints (credits, check-in), so one sign-in covers all of it.
- **The desktop app's files are left alone.** The plugin keeps its own credential in `~/.dsh/.minimaxcode-auth.json` (mode 0600, atomic write). The app's two files carry `generation` counters that must stay in step, and writing there would look like a sign-in somewhere else and force a new one.
- **The refresh token rotates**, so the plugin writes the new pair back to its own file and the sign-in keeps working.

## The daily check-in

The free credits are granted by a **daily check-in**, not by signing in. The desktop app has a "每日签到" card, but it does **not** claim on its own — the card opens and you press the button.

The upstream endpoints are:

```
GET  /minimax-cloud/api/v1/signin/status?timezone_id=Asia/Shanghai   # the seven-day cycle
POST /minimax-cloud/api/v1/signin/claim?timezone_id=Asia/Shanghai   # claim today's grant
```

Measured behaviour:

- **The time zone must be an IANA name** (`Asia/Shanghai`). An offset, or none at all, is answered with `invalid timezone_id`.
- **A cycle runs seven days**: 400 / 400 / 400 / 1000 / 400 / 400 / 1000 = **4000 credits**.
- **Claimed credits are valid for thirty days** (the response's `expire_at_ms` is exactly thirty days later, at midnight in the account's time zone).
- **The claim is idempotent per day**: claiming again answers `claim_result: 2` (already claimed) and grants nothing.
- **The request has to be signed**: the desktop app puts `x-timestamp`, `x-signature` and `yy` in the headers, and a whole set of parameters into the query string. **An unsigned request is not rejected, it just grants nothing** — the upstream still answers with a claim id and the day's points. The plugin now signs the request the way the desktop app does.

The plugin page shows which day of the cycle it is, what that day is worth, and which days are left, and offers two actions:

- **A "Claim" button** — you press it and the plugin claims the day's grant.
- **A "Claim daily on its own" switch** (off by default) — with it on, the plugin claims once a day, and only when the server itself says the day can be claimed.

The automatic claim is deliberately restrained: it only asks when the upstream says the day is claimable, at most once a day, never concurrently, never around any verification, and it shows the reason when something goes wrong rather than retrying quietly. Please check that this is within MiniMax's terms of service yourself.

**"Claimed" is decided by the credit ledger, not by the answer**: the claim's own answer is not evidence; only the **ledger** confirming that the points actually arrived marks the day as confirmed. Before sending a real claim the plugin records what the ledger looked like; afterwards only credits added beyond that baseline count, so points that were already in the ledger are not credited to this claim.

- **The points have arrived**: the action says "Check-in claimed, N credits granted", and the day is confirmed.
- **The claim is recorded, the credits are not shown yet**: upstream confirms today has been claimed, but the ledger has not caught up. The message says the check-in is recorded, there is no need to claim again, and the plugin will look again about every half hour; once the grant appears it is confirmed automatically. The day is not claimed a second time.
- **The ledger cannot be read before claiming**: the claim is not sent this time and the message says why. With automatic claiming on, the background clock tries again about every half hour. When neither the cycle nor the ledger confirms anything, the message gives the failure reason and the day is not recorded as claimed.

**The automatic claim does not need you to open the plugin page**: the plugin runs a background clock inside the host — once about twenty seconds after startup, then every thirty minutes, and once more a minute after midnight in the account's time zone. With the switch on, the day's grant is claimed even if you never open the plugin page.

## Credit balance and usage

The pill in the composer tool row (beside the model picker) shows the **remaining MiniMax Code credits**; expanding it also shows the granted/purchased split, the consumption between the two reads, and the tokens and equivalent cost accumulated on this machine. The pill appears **only while a `minimaxcode` model is selected**.

### Where the balance comes from

The MiniMax Code desktop app calls a "membership info" API every day itself, and the response carries the three numbers shown on the app's settings page:

```
POST https://agent.minimax.cn/matrix/api/v1/commerce/get_membership_info
Authorization: Bearer <the desktop app's mmoat_ OAuth token>
Content-Type: application/json

{}
```

```json
"op_credit_summary": {
  "total_remaining_amount": "11459.454",      // total remaining credits
  "purchased_remaining_amount": "0",           // of which purchased
  "free_remaining_amount": "11459.454"         // of which granted
}
```

What the plugin reads is `op_credit_summary.total_remaining_amount`. **Mind the field**: `total_remains_credit` and `opcredit_balance` in the same response are legacy balances; on accounts that have already migrated to the credit pool they are always `0`, so reading them shows "0 credits".

Incidentally, there are three **different units of "money"** here — do not mix them up:

| Value | Meaning | Shown by this plugin |
|---|---|---|
| `op_credit_summary.total_remaining_amount` | Code credit balance | ✅ This is the one |
| `token_plan_credit.remaining_credits` | Purchased credit pool | ❌ |
| `query_balance.available_amount` | Open Platform wallet (CNY) | ❌ |

### Do credits expire? Yes

Credits are not a single pool but **lots granted one at a time**, each with its own expiry date. The client grants one lot per day, and each lot expires on **the grant date + 30 calendar days** (it lapses at 00:00 on that day, in the account's time zone), which forms a 30-day ladder staggered by one day:

```
GET https://agent.minimax.cn/minimax-cloud/api/v1/credit/details?page_number=1&page_size=100
→ details[] { granted_amount, remaining_amount, consumed_amount, granted_at_ms, expire_at_ms, credit_type }
```

Measured on this machine, 23 lots: the one granted on 09-20 expires on 10-20, the one granted on 09-21 expires on 10-21, and so on; one granted on 08-25 expires on 2027-08-25 (a one-year lot; `credit_type` 1 = purchased / 2 = check-in). **Always read the expiry date from `expire_at_ms`** instead of hardcoding a number of days — there are at least a 30-day and a 365-day scheme.

Based on that, the plugin shows, in the **plugin page** (Settings → Plugins → DSH Connect MiniMax Code) and in the pill in the composer tool row:

- The remaining credits **expiring within 7 days**, and the expiry date of the most recent lot
- The remaining credits **expiring within 30 days**
- A list of the **upcoming expiring lots** (date + amount)
- The balance bar and the consumption on this machine (token count, equivalent cost)

Only lots that **still have a balance** are counted: a lot that was granted but already spent has nothing left to lose when it expires, and counting it would make every account look "about to expire". Consumption is roughly first-in, first-out, so **the "expiring within 7 days" amount is often 0** (the lots that are about to expire are basically used up already), which is why the interface also shows the **earliest expiry time** — that is the signal that actually means something.

> Expiry does not zero out a lot's `remaining_amount` (in practice a negative residue such as -0.31 is left behind); it excludes the expired lots **from the balance** instead, so the total comes from the balance API.
>
> The sum of `remaining_amount` in the ledger is digit-for-digit equal to `total_remaining_amount` from the balance API **while nothing is being spent**; the difference seen between two samples is what the account really spent during that window.

### How usage is computed

Two sets of data each cover one thing:

- **Real credit consumption**: the balance is a live value, so the difference between two reads is the credits actually spent in that window (the client spends concurrently as well, so the difference includes spend from the other clients).
- **Consumption on this machine**: every response carries its own `usage` (`input_tokens` / `output_tokens` / `cache_creation_input_tokens` / `cache_read_input_tokens`), which the plugin accumulates as is. When converting to money, **compute from these four components alone** — never use any `total_token` aggregate, because upstream's two aggregation levels use different bases (they differ by 1.94×, and the difference is exactly the cache-read part). The prices come from the [official MiniMax price list](https://platform.minimax.cn/docs/pricing/overview):

  | Model | Input | Output | Cache read |
  |---|---|---|---|
  | `MiniMax-M3.1-Flash` | ¥1.00 / 1M tokens | 4.00 | 0.10 |
  | `MiniMax-M3` (≤512k input) | 2.10 | 8.40 | 0.42 |
  | `MiniMax-M3` (>512k input) | 4.20 | 16.80 | 0.84 |
  | `MiniMax-M4` | ¥5.00 / 1M tokens | 20.00 | 0.30 |

  The converted amount is an **equivalent cost, not a charge**: MiniMax publishes no exchange rate between credits and money (the plans only publish relative multipliers of 1×/3×/12×), so the plugin does not present it as "how many credits were spent".

  > The official price list has no separate price for **cache writes** (`cache_creation_input_tokens`), so the plugin counts its tokens but **does not convert them to money**, to avoid quoting a number that has no public basis.

### Spending order: the allowance first, credits after

**The order is upstream's, and the plugin only reports it**: the 5-hour and
weekly allowances are spent first, and credits are drawn only once an
allowance is used up (upstream's own wording: "消耗顺序：{{plan}} > 积分。达到订阅额度上限后，超出用量将按到期时间扣除积分"). So there is no "prefer the allowance" switch to offer — that is the default.

What does get in the way is a different switch. Upstream keeps an
account-level setting, **"use credits once the allowance is reached"**, and it
is **off** by default. While it is off, a spent weekly allowance refuses every
model call even when the account still holds credits:

```
HTTP 429
{"type":"error","error":{"type":"rate_limit_error",
 "message":"当前已达到 Token Plan 用量上限。为避免调用中断，请升级 Token Plan 套餐，或购买积分补充用量并开启积分自动消耗。 (2067)"}}
```

That is what "I still have credits and 5-hour allowance but cannot call the
model" turns out to be: the 5-hour window was fine, the weekly one had run
out, and the credit path was closed. The plugin reads and writes the switch:

```
GET https://www.minimaxi.com/backend/account/token_plan_credit?business=Agent&device_platform=desktop
→ { "api_key": "sk-cp-…",
    "token_plan_credit_fallback_enabled": false,        // use credits once the allowance is reached
    "enable_credit_first_for_high_cost": false }        // paid credits first for image and video

PUT https://www.minimaxi.com/backend/account/token_plan_credit/fallback
{ "enabled": true }

PUT https://www.minimaxi.com/backend/account/token_plan_credit/credit_first_for_high_cost
{ "enabled": true }
```

What the measurements showed:

- **One answer, three facts**: `api_key` and both switches arrive in the same
  document, so the plugin reads it once — the key the quota windows use comes
  from there too
- **Off is a wall**: on the same machine and the same model,
  `MiniMax-M3.1-Flash` answered `429 (2067)` with the flag off and `200` the
  moment it was turned on. This is not a matter of what the plugin sends; it
  is what the account allows
- **A refusal can arrive as HTTP 200**: `base_resp.status_code` is non-zero
  (for example `2013` for a wrongly typed body) while the status stays `200`,
  so the plugin reads the body. A refused write is never drawn as a switch
  that moved
- **The second switch needs the first**: upstream requires the credit
  fallback to be on before the image-and-video preference can be turned on.
  When the prerequisite is off the plugin says so rather than sending a
  request that can only come back refused
- **Free credits have a scope**: upstream's own note is
  "免费积分（如签到奖励）不可用于{{models}}" — turning the fallback on does
  not make everything spendable

Both switches are in the "Spending order" box on the plugin page and take
effect at once. A read that fails leaves them at unknown rather than showing
"off".

### The reset cards

When a window is spent, a **reset card** is the only way to start a fresh one,
so its deadline matters more than most numbers on the card. The plugin reads
upstream's card list:

```
GET https://www.minimaxi.com/backend/account/reset_card/list?page=1&size=20&business=Agent&device_platform=desktop
```

Measured on 2026-12-06, this account holds five: two sign-in cards, two
privilege cards (labelled "M4发布" and "MCode 全员重置卡发放" by upstream), and
one `m4onlinetest1111` card.

The plugin lists each card's expiry in the Plan box and says that one can
restart the window once the allowance is spent; when the short window is
already used up the wording says so outright (the window's own length is the
server's — "5h" today, "3h" on a plan that meters three hours). Cards whose
deadline has passed are not listed (upstream drops them too).

**The "Spending order" box can actually spend one**, because it is the only
irreversible thing the plugin does — so it takes two presses: the first arms
the card, the second confirms it.

```
POST https://www.minimaxi.com/backend/account/reset_card/use?business=Agent&device_platform=desktop
{ "source_type": "mcode_inner_privilege", "out_biz_no": "b010fbdc-…:group:…:1" }
→ { "outcome": "SUCCESS" }         // "NOT_FOUND" once the card is gone
```

What the measurements showed:

- **Upstream names a card by two halves**: `source_type` and `out_biz_no` have
  to travel together; the `card_id` alone is not enough. The list carries both
  and the plugin passes them through as they came
- **The fields are snake_case**: `source_type` / `out_biz_no`. A camel-case
  body is read as empty and refused
- **The list needs paging**: without `page`/`size` upstream answers
  `2013 invalid params`. The plugin pages until it has read `total`
- **A card expires**: past `expire_time` it is gone, which is why the deadline
  is on the page
- **A spend cannot be undone**: when `outcome` is neither `SUCCESS` nor `OK`
  the plugin says the card was not spent (`NOT_FOUND` means upstream no longer
  knows it) rather than drawing a refusal as a success
- **A reset does not resend the conversation**: upstream only restarts the
  allowance window; the plugin re-reads the usage afterwards and stops there

A card is named in upstream's own words: by the `extra` label when upstream
sends one (the M4 launch card is labelled "M4发布"), otherwise by the
`source_type` it came from (`mcode_signin`, `m4onlinetest1111`) — so no card
is ever shown as an empty row. A read that fails says so ("the reset cards
could not be read") rather than pretending the account holds none.

### Account usage profile

The account's **usage history** comes from the open platform's usage summary, and it is a different thing from the token count the pill reports: the latter counts only the requests this host made.

```
GET https://www.minimaxi.com/backend/account/token_plan/usage_summary?token_type=5&heatmap_days=365&business=Agent&device_platform=desktop
Authorization: Bearer <OAuth 令牌>
```

The card shows the parts worth acting on:

| Field | Meaning |
| --- | --- |
| `current_consecutive_days` | Days used in a row |
| `active_days` / `total_days` | Days with usage in the window / the window's length |
| `total_token_consumed` | Tokens consumed in the window, in the upstream's own wording (`826.14M`) |
| `usage_ranking_percent` | Where the account ranks by usage |
| `most_active_day` | The busiest day and what it consumed |

This data **needs no M Plan subscription**: the endpoint is an account one, read with the OAuth bearer, unlike the limit windows, which belong to the subscription.

### The daily token usage: a heatmap, a bar chart and the numbers per day

The same usage summary also carries the consumption **split by day** (`date_model_usage[]`, one row per date with that day's token count). The plugin draws it in three places, all from that one series:

- **Plugin page**: the whole year (365 days) as a **calendar heatmap**, one square per day, month ticks on top, the squares running left to right by week — 53 columns for a year; below it, the **numbers for the last 14 days** (date, usage and shade), so "how much on which day" is readable outright.
- **Sidebar console**: a **bar chart of the last 30 days**, one bar per day, the bar height following the usage, and below it the same **per-day numbers**.
- **The pill's hover panel**: a calendar heatmap of the **last 8 weeks**, enough to see at a glance whether the last few days were unusually expensive.

The shades of the heatmap are cut at **quantiles** (25% / 50% / 75%), not at the maximum — cut at the maximum, an ordinary day lands in the same band as a busy one and the chart says nothing. A day with no usage is drawn in the **lightest shade** (near-blank), and the window's first and last days are still marked, so "which days were quiet" is information too. Hovering a square shows "2026-12-03 · 12345 tokens". The bars use the same quantile bands for their colour, their height compares that day against the peak of the window, and the axis below names the months and days.

> The month ticks have a row of their own and no longer cover the squares, and the year heatmap now **fills the width of its card** (equal columns), so the chart no longer sits in one corner with empty space beside it and a scrollbar under it.

> The data comes from `date_model_usage`, not `daily_token_usage`: the latter carries numbers **without dates**, and its base day is one day behind today, so it does not line up with the ledger. Upstream's `heatmap_days=365` parameter only serves its own interface; the plugin draws by the dates it gets back.

### Image and video generation (H3)

The plugin page gained a **Generate** panel, which drives MiniMax's **H3 image
model** and **H3 video generation** directly:

- Images: `image_synthesize` (the gateway takes no `model`; the service picks
  it), with 12 aspect ratios (including `auto`) and 1K / 2K / 4K resolution
- Video: `MiniMax-H3` (the default: 4–15 seconds, 768P/2K, `adaptive` ratio
  included, native synchronised audio), `MiniMax-H3-Max` (5–15 seconds,
  480P/768P) and `MiniMax-Hailuo-2.3` (lower cost, only 6/10 seconds,
  768P/1080P). Length, resolution and aspect ratio are listed **for the model
  that was chosen** and posted as the exact enum values the gateway accepts.

Since **0.17.0** both go through the **MCP gateway** the MiniMax Code desktop
app itself uses (verified against app 3.1.30):

```
POST https://code.minimax.cn/mavis/api/v1/mcp/image_synthesize          # text to image, synchronous
POST https://code.minimax.cn/mavis/api/v1/mcp/submit_video_generation   # submit a video task
POST https://code.minimax.cn/mavis/api/v1/mcp/query_video_generation    # poll the task
```

**No key has to be configured.** Authentication is the desktop sign-in's own
OAuth bearer (`Authorization: Bearer …`) plus `User-Agent: MiniMaxAgent`. The
chain used from 0.6.0 to 0.16.0 — ask `token_plan_credit` for an `api_key` with
the OAuth bearer, then call `api.minimax.cn/v1/images/generations` and
`/v2/video_generation` with that `sk-cp-` key — was cut off upstream in
3.1.30: `token_plan_credit` no longer returns `api_key`, and the old generation
endpoints still answer the same OAuth bearer with `401 / 1004 login fail`.
Historical measurements of that old chain (2026-11-10):

| Request | Credential | Result |
|---|---|---|
| `/v1/images/generations` + `sk-cp-` key | 200, 8.5 s | 1184×880 JPEG, 395 KB, 6401 tokens |
| `/v1/images/generations` + OAuth bearer | 401 `1004 login fail` | the endpoint takes only the API key |
| `/v2/video_generation` + `sk-cp-` key | 200, task `succeeded` after 90 s | 5 s 768P clip, 162745 tokens |

The new gateway (2026-12-28) was checked with invalid-parameter probes:
authentication passes and the gateway answers with business-level validation
errors (nothing was charged). Business refusals often arrive as `HTTP 200`
with a top-level `code: 400/404` while `base_resp.status_code` is still 0; the
plugin treats either as a refusal. The success fields are taken from the
decompiled app and its tool contract — no full paid generation was run again
after the rewrite.

The generated picture is **committed to DSH's own attachment store**
(`ctx.attachments`), so it lives in DSH's storage rather than only in this
browser tab.

#### Two differences from the desktop app, stated plainly

1. **Model-picker image generation is bridged through the chat adapter.** The host's
   `ctx.llm` still exposes only `registerAdapter` for chat adapters and has no
   native image output modality. This plugin bridges `MiniMax-H3-Image` and
   `MiniMax-H3-Image-Highspeed` into the model picker as non-reasoning models
   and intercepts their turns before the chat gateway: it extracts only the
   real user prompt (filtering out plugin/framework context), intercepts
   auxiliary `session-title` / `compaction` calls so they never spend image
   quota, saves the generated bytes under `~/.dsh/minimax-images/` and returns
   a Markdown preview. Selecting an H3 image model also shows an aspect-ratio
   and resolution (1K / 2K / 4K) pill in the composer toolbar, and individual
   prompts can override them inline (`--ar 16:9`, `--2k`, `--n 2`). The plugin
   page and composer **Generate** panel remain available as before.
2. **Video has no carrier in DSH at all.** Across `pi-ai`, `dsh-llm`,
   `dsh-attachment` and `dsh-llm-pi-ai` there is not one video-related
   declaration: no video content block, no attachment media type, no
   rendering. A video can therefore be generated, watched and downloaded in
   the panel, but it cannot join a conversation the way a picture can.

A picture *can* reach a conversation: the host publishes
`ctx.attachments.admitPromptContent()`, so a plugin can complete "generate →
store → durable reference" on its own. But the attachment entry point is a
browser `File` upload and there is **no attachment library** to pick from,
so it still has to travel as part of the next prompt. That last hop is
done in 0.6.1 (see below).

### Web search and page reading (MiniMax's own)

The host has a web capability of its own (`ctx.web`): one provider for
**search** and one for **page reading**, chosen per model route or named
explicitly. The plugin registers the two tools the MiniMax desktop app itself
uses — over the same login state and the same gateway:

```
POST https://code.minimax.cn/mavis/api/v1/mcp/web_search   # search
POST https://code.minimax.cn/mavis/api/v1/mcp/web_fetch    # read a page
```

The credential is the same one the generation path uses: the desktop app's
OAuth token (`Authorization: Bearer …`) plus `User-Agent: MiniMaxAgent`. No
extra key to configure.

**No credits are spent.** Measured on 2026-12-30: the allowance window and the
credit balance were both unchanged after three searches — search and page
reading are free capabilities of the agent-tool gateway, not the metered
generation path.

**How to use it**: the host's settings page "**Web search and fetch
settings**" lets you pick the search provider and the page-reading provider;
choose `MiniMax Web Search` / `MiniMax Web Fetch`. Leaving them empty also
works, but the host's rule applies: with nothing configured, DeepSeek routes
prefer `deepseek-official` and other routes prefer `deepseek-search-api`, and
a provider is only picked automatically when exactly one is usable. So if the
host's own DeepSeek search is registered as well, name MiniMax explicitly.

**What comes back**: a title, a link and a snippet for each search hit
(snippets up to 2000 characters), and the page text for a fetch. The host's own
tool layer turns those into sources the model can cite.

**Limits**: this exists **when the host offers the `web` service**. Without it
the plugin still loads and everything else is unchanged. Both paths go to the
China gateway, so they apply to China-region accounts only.

### About token refresh

The OAuth token is valid for about an hour and **the desktop app renews it itself**. The plugin is **read-only** here: it reads `auth.json`, and reads the `auth-state.json` beside it (since 3.1.23 the app records the current login's `generation`, `status` and `storeKind` there) to judge whether that credential still belongs to the app's current login. The plugin never starts a login and never signs out. It writes only after you press a button yourself: switching either credit flag, or spending a reset card you picked.

> Why it no longer renews the token for the app: the authorization server **rotates** the refresh token, so a successful renewal has to be written back; and the app now trusts the credential only when `auth.json` and `auth-state.json` agree on `generation`, so writing back outside the app's own lock leaves the two files disagreeing and the app reports `error` and asks you to sign in again. **The cost**: when the app is closed and the token has expired, the plugin no longer renews it on its own — open the app once.

> The conclusion of this section is the opposite of what 0.2.x reported ("the quota cannot be displayed"). The investigation at the time guessed endpoint paths from English semantics like `credits` / `quota` / `summary`, but the real API uses the `commerce` / `membership` vocabulary of the billing domain, so every guess missed; the path was later pinned down by reading the URL the desktop app really calls every day out of its own runtime logs (`%APPDATA%\MiniMax\logs\api-*.log`).

## Known limitations

- **Only the China region (`agent.minimax.cn`) is supported**. Whether the international gateway works is **unverified** — please do not infer that other regions are supported from this.
- **Whether reasoning can be turned off is declared per model upstream, and the plugin only follows it**. Today's catalog declares `M3` as `switchable` (it can be turned off) and `M4` and `M3.1-Flash` as `forced_on` (it cannot, so the time to first token is higher than for non-reasoning models); if upstream declares a model `forced_off` (it must stay off) or `hidden` (no thinking control is offered), the plugin publishes it that way and offers no level that would contradict the declaration.
- **The model list is a built-in fallback when you are not signed in**. The picker still shows the two built-in entries `M3` and `M3.1-Flash` in that state, but they cannot really be called; once you sign in, the list switches to the live upstream catalog. Judge availability by the result of an actual call.
- **Credits only cover the granted/purchased MiniMax Code credits**; they do not include the Open Platform wallet balance or the purchased credit pool, and the plugin never converts money into credits.
- **The balance is an account-level number**, so the difference between two reads includes concurrent spend from the other MiniMax Code clients; the consumption of this machine alone is the token count and the equivalent cost in the pill.
- **The equivalent cost is an estimate converted at the public price list**, not an actual charge; MiniMax publishes no exchange rate between tokens and credits.
- **When the OAuth token expires the credit pill is temporarily unavailable**. With the desktop app's sign-in, open MiniMax Code once and let it refresh itself (the plugin only reads; it does not refresh for the app); with the plugin's own sign-in, the plugin renews it with its own refresh token (the server rotates the refresh token, and the plugin writes the new pair back to its own file). This does not affect model traffic.
- **The check-in needs an account that is entitled to it.** The check-in is an upstream entitlement; the plugin only presses the button for you. When the server says "not claimable now", the plugin says so — it does not retry or work around it.
- **The automatic claim is off by default**, and it only asks when the server explicitly says the day can be claimed, at most once a day. Whether to turn it on, and whether that is within MiniMax's terms of service, is your call.
- **No settings card is provided**. The plugin does not register a card on the DSH settings page; the interface it adds is a single pill in the composer tool row (**drawn only while this plugin's model is selected**) and a small card on the plugin page.
- **The upstream APIs are non-public** and may stop working when MiniMax updates its client. If the balance API breaks, the pill shows "credits unavailable", which does not affect model traffic.
- **Image input depends on the host's attachment service.** The catalog declares the `image` modality (`M3`, `M3.1-Flash`), but turning a durable attachment into request bytes is the host's job: without that service the plugin still loads and serves text, and only image requests are refused.
- **The context window is declared as the gateway's real ceiling (1,000,000), not the 512,000 in the catalog.** Upstream's `limit.context` is the *default* window and the billing tier boundary (input above 512k costs more); the largest entry of `context_window_options` is the ceiling the gateway enforces. Measured on 2026-10-25: 946,206 tokens were served normally, 1,050,000 were refused (`invalid params, context window exceeds limit (2013)`). Declaring 512,000 meant every turn of a long conversation was reported as `pi-ai detected context overflow` — while the model had answered perfectly well and the reply was thrown away.
- **The device code flow needs `account.minimax.cn` to be reachable**, and the browser that authorizes it has to be able to sign in to a MiniMax account. On some restricted networks the authorization page cannot be opened.

## How to read the version number

The plugin follows semantic versioning, and **each level means the same thing** — so the version number says what to expect:

| Version | What it means |
| --- | --- |
| **patch** (x.y.**z**) | a defect is fixed. **No new configuration key, no interface change.** The existing surface and behaviour stay; one thing that was wrong is now right. |
| **minor** (x.**y**.0) | a **user-visible** capability is added, or the shape of an existing message changes. **No interface change**; the meaning of the existing configuration keys is unchanged. |
| **major** (**x**.0.0) | a breaking change: the meaning of an existing configuration key changes, the surface is rearranged enough to need re-learning, or the host interface it depends on has moved on. |

Every entry in the changelog opens with why it is that level, and with **what this release deliberately did not do** — the boundaries are worth knowing more than the features, so they come first.
## Changelog

### 0.27.0 (2027-01-02)

> The version is **minor**: it repaints the "daily token usage" part of the interface — the bar chart is now **stacked into cache / fresh input / output**, the figures row gains a **comparison with the seven days before**, the heatmap and the stack take their colours from the **host's own accent**, and token counts are written in **K / M / B**. **No configuration key is new**; the status document's `usageProfile.dailyUsage.days[]` gains **optional** fields `cacheTokens` / `freshTokens` / `outputTokens`, and every other field and route keeps its meaning.
>
> **Deliberately not done**: the day's total is not switched to a "cache included" reading (the upstream's own day total is input plus output, and a different number would disagree with it); no three-part bar is **invented** for a day the upstream did not split; and the comparison is not made an **optional switch** — a comparison is worth having, but it does not need one more switch for a person to remember to turn on.

#### Every day drawn in three parts: cache, fresh input, output

- The upstream's `date_model_usage` carries the models behind every day, and inside them `cache_read_token`, `input_token` and `output_token` are told apart. Those three add up to the day's own total, so the bar is stacked from them: one bar says both how much the day spent and where it went.
- A day that mostly hit the cache is pale; a day that mostly produced output has the deep part standing tall — no summing of the detail table needed.
- The legend sits under the axis (cache hits / fresh input / output) and is coloured from the same source as the bars, so the two always match.
- A day the upstream did not split is still drawn as one block: what was not said is not invented.

#### Against the seven days before

- The figures row gains a comparison: **the last seven days against the seven before them**, with the change in spending (a percentage) and the change in cache hit rate (in points) written apart.
- Where there is no earlier week to compare against (a window too short, or one side empty), **no comparison is written** — a rise from nothing is not a rise.
- A rise gets an up arrow, a fall a down arrow, and an unchanged week says "the same as the 7 days before".

#### Colours that follow the host

- The heatmap and the bars used one hard-coded blue, which looked like it had been pasted in under any theme but the default one. They are now mixed with `color-mix()` out of the host's `--dsh-accent`: four shades from empty to full, in the same order as before.
- The three stacked parts use three depths of the same accent (cache the palest, output the deepest), so the legend and the bars always match.

#### Token counts in K / M / B

- The counts only reached `M` (`826.1M`); they now carry `B` as the upstream does (`3.66B`), so a billion-scale number is no longer written out as `3660000000`.
- A number under ten keeps two decimals and a larger one keeps one, the way the upstream writes its own numbers.

> The interface of this release follows four projects working in the same direction: **[andyfan1094/dsh-minimax-usage-pro](https://github.com/andyfan1094/dsh-minimax-usage-pro)** (usage in the settings page, read through the host's own routes), **[LaoYueHanNi/dsh-token-usage](https://github.com/LaoYueHanNi/dsh-token-usage)** (trend charts and a per-model price breakdown), **[liumin1128/dsh-minimax-usage](https://github.com/liumin1128/dsh-minimax-usage)** (usage drawn as a compact figure beside the composer) and **[pan17/dsh-minimax-usage](https://github.com/pan17/dsh-minimax-usage)** (usage in a floating bubble).

### 0.26.0 (2027-01-01)

> The version is **minor**: it **adds** a user-visible capability — the pool's **"pick one per day"** (the account with the most credits left, off by default) — and fixes two places where a credential could be thrown away or a balance shown against the wrong account. **One configuration key is new**: `autoSelect` (in the accounts file, `false` by default); the status document gains an `autoSelect` boolean, and every other field and route keeps its meaning.
>
> **Deliberately not done**: no **rotation** (an account per request) — that only happens when someone asks for it by hand; no guessing an account when a balance cannot be read (half a leaderboard is half a reason); and the switch is not on by default — picking the account is something a person should agree to.

#### One per day: the account with the most credits left

- The account block gains a "pick one per day" switch (off by default). With it on, the plugin reads each **usable** account's balance (not one that needs a sign-in, not one still cooling down) once a day, writes the one with the **most credits left** into `activeId`, and records that it chose today in `lastAutoSelectDay`.
- **No choice when the picture is incomplete**: if any candidate's balance cannot be read, that round chooses **nothing** and records **no day**, and retries in a minute — moving traffic on half a leaderboard is worse than not moving it.
- The choice then follows exactly the same road as a manual switch: the model gateway, the account endpoints, the advisor mount and the check-in all move to the new account, and the previous account's balance, plan, reset-card and usage views are dropped and read again.
- Ties are broken at random, so two equally rich accounts do not always leave one of them idle.
- The idea comes from **[zhaov2012/dsh-minimax-connect](https://github.com/zhaov2012/dsh-minimax-connect)** (author abner), 0.9.0.

#### Balances no longer cross accounts

- The balance refresh used to record the account it started from, and a switch in the middle let the answer land in the **shared** cache — so the new account wore the old account's balance. It now checks whether the selected account is still the one it read for, and drops that batch of views if it is not.
- Switching accounts discards the cache of the account being left behind (balance, plan, allowance windows, reset cards, usage profile); the next read fetches it again.
- The idea comes from the same repository, 0.8.1.

#### A refused renewal is read by its error code

- A renewal that came back `400` or `401` used to be taken as "the refresh token is gone" — delete the credential, ask for a new sign-in. But the authorization server also answers `400` when it is merely busy, and that signed people out for no reason.
- The error code the upstream sent is now read: only `invalid_grant` is **permanent** (delete the credential, ask for a new sign-in); codes that will pass (`temporarily_unavailable` and the like), `5xx`, and a `401` that names no reason all **keep the credential** and wait for the next try.
- The idea comes from the same repository, 0.8.2.

### 0.25.0 (2027-01-01)

> The version is a **minor**: the daily token usage is now readable — the year heatmap on the plugin page **fills the width of its card** and its month ticks no longer cover the squares; the sidebar console swaps its cramped 12-week heatmap for a **bar chart of the last 30 days** that fills the rail; and both places now spell out **the token count of every single day** (bars plus a list). **No new setting and no interface change** (the `status` document still carries only the `usageProfile.dailyUsage` field the previous release added).
>
> **Deliberately not done**: the chart is not made clickable (the host has no chart component); the per-day list is not made a sortable table (what this release was asked for is "seeing how much each day used"); the console draws 30 days only — more bars and they turn into a single stripe; for a longer range, open the year heatmap on the plugin page.

#### The month ticks no longer cover the squares

- The month ticks used to share their grid row with the squares, so the text sat right on top of the first row of squares ("the month labels clearly have a problem, they cover the blocks"). Now the ticks have **a row of their own**, with a fixed row height and no wrapping.
- When the window opens **in the middle of a month** (the account started that day), the first month's tick used to disappear entirely, leaving the chart without a name at its start. The first tick is now clamped to the first column instead of being dropped.

#### The year heatmap fills the width of the card

- The year heatmap was a grid of fixed-size squares inside a wider card: the chart sat in the left corner, a large empty space was left on the right, and a horizontal scrollbar ran underneath. The columns now share the width of the card (`minmax(0, 1fr)`), the squares keep a square shape, and the scrollbar is gone.

#### The console draws a bar chart, and every day's usage is written out

- In the narrow console rail the 12-week heatmap was squeezed together and occupied only a small strip on the left ("everything is bunched up on the far left with a big empty space on the right"). The console now draws a **bar chart of the last 30 days**: one bar per day, the height against the peak of the window, the colour from the same quantile bands as the heatmap, the months and days named under the axis, and a legend that gives the **daily average** and the **peak**.
- Below the chart is the **per-day list**: date, shade and token count, one row per day, newest first; a day without usage says "none" instead of pretending the day was not there.
- The plugin page's heatmap is followed by the same kind of list (the last 14 days).
- Pinned by `tests/sidebar-console.spec.ts` (the console draws bars plus the list) and by `tests/client.spec.ts` (the year fills the width, the month tick of a mid-month window, the per-day list).

### 0.24.0 (2027-01-01)

> The version is a **minor**: it adds a user-visible capability — a **calendar heatmap** of the daily token usage (on the plugin page, in the sidebar console and in the pill's hover panel) — and fixes the layout that squeezed the console's "reset the allowance" button into three wrapped lines. The `status` document gains one field, `usageProfile.dailyUsage` (the dated daily consumption series; added, nothing changed), and the meaning of every other field, route and setting stays the same.
>
> **Deliberately not done**: the upstream's `daily_token_usage` series, which carries **no dates**, is not drawn (it does not line up with the ledger); the shades are not cut at the maximum (then ordinary days and busy days share a band and the chart says nothing); the chart is not made clickable (the host has no chart component, and an SVG would come loose from the host's theme); the console draws only the last 12 weeks (the narrow rail cannot hold a year) — the whole year belongs to the plugin page.

#### The daily token usage is drawn as a calendar heatmap

- The upstream usage summary (`/backend/account/token_plan/usage_summary`) carries the consumption split by day in the same response. The plugin parses the part that **comes with dates** (`date_model_usage`), sorts it by date and draws a calendar: one column per week, seven days per column, the squares shaded by how much that day was spent, with month ticks on top.
- The plugin page draws the **whole year** (365 days, 53 columns), the sidebar console the **last 12 weeks**, the pill's hover panel the **last 8 weeks** — one dataset, three widths. Hovering a square shows "date · token count".
- The shades are cut at **quantiles** (25% / 50% / 75%), not at the maximum: cut at the maximum, an ordinary day and a busy day land in the same band. A day with no usage is drawn in the lightest shade, while the window's first and last days are still marked.
- The status document gains `usageProfile.dailyUsage` (`from` / `to` / `days[]`), pinned by `tests/usage-profile.spec.ts` (parsing the series, the quiet days, a broken row) and by `tests/client.spec.ts` and `tests/sidebar-console.spec.ts` (all three surfaces draw it).

#### The console's reset-allowance button no longer wraps into three lines

- The console column is narrow, and with the card's name, its deadline and the "spend it" button sharing one line, the name broke into three lines and the two rows sat unevenly. Now the card puts **the name and the deadline on one line** and **the button on a line of its own, right-aligned**, and the button itself never wraps; the plugin page's "Reset the allowance" box uses the same layout.
- Pinned by `tests/sidebar-console.spec.ts` (the button has a line of its own, right-aligned, unwrapped).

### 0.23.5 (2027-01-01)

> The version is a **patch**: it fixes the case where "the reset-allowance card showed the upstream's raw JSON", and takes in the check-in wording from [#34](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/34). **No new setting** and, apart from one status field (`resetCards.cards[].trigger`), **no interface change**.
>
> **Deliberately not done**: the way a reset card is spent is unchanged (the card is still named upstream by the pair `(source_type, out_biz_no)`); the upstream's internal reference id is not shown (it is upstream's own bookkeeping, not the reader's business); and a source code the plugin does not know is not translated by force — a code it cannot name is left out rather than shown as code.

#### The reset-allowance card is no longer a line of JSON

- The upstream names a reset card in one of two ways: as plain text ("M2.x下线通告"), or as **a JSON object** that wraps the upstream's own sentence ("MP老会员新年新缘"), the trigger that issued the card (`manual_renew`) and an internal reference id. The plugin showed the second kind as it was, so the card carried a whole line of `{"remark":…,"trigger":…,"ref_id":…}`.
- Now **the sentence inside the JSON becomes the card's name**, the trigger is kept beside it and said in words on screen ("Manual renewal"), and the internal reference id is dropped. The console, the plugin page's "Reset the allowance" box and the hover detail above the composer share this naming, so one fix covers all three.
- A card with no name of its own is now named by where it came from, in words ("Check-in card", "Plan renewal card", "Inner privilege card"), instead of by the upstream's code.
- The cases live in `tests/credits.spec.ts` (the sentence out of a JSON label, what happens to the trigger and the reference id, a label that only looks like JSON), `tests/reset-cards.spec.ts` (the status document carries the sentence, not the JSON) and `tests/client.spec.ts` (neither the page nor the hover detail shows raw JSON, `remark`, `ref_id` or the upstream's codes).

#### "Already recorded, the points are still on their way" is no longer called a failure (PR #34)

- When upstream has confirmed the check-in but the ledger has not shown the grant yet, the plugin records the day as "claimed, to be confirmed". Pressing **check-in again** then made the host answer "the check-in is done, the credit details do not show today's grant yet, the plugin will keep checking" — and the interface rendered that as "check-in failed: the check-in is done…", a sentence that claims failure and completion at once.
- That answer now carries an explicit outcome, and the interface renders it as the neutral note it is: "this check-in is recorded, no need to press again; once the points arrive it is confirmed automatically — refresh later to see it", with a line saying what is being waited for and when to look again. The console, the plugin page's check-in box and the account pool are all fixed together.
- **Pending is not success**: the points are not confirmed by the ledger yet, so the success side is unchanged; an ordinary failure and "the ledger could not be read, so no check-in was sent" are still failures.
- From [#34](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/34) ([SpaceRelay](https://github.com/SpaceRelay)), with the cases in `tests/claim-feedback.spec.ts` and `tests/accounts.spec.ts`. **The check-in request, its signature, the ledger judgement, the state file format and the background clock are all unchanged.**

### 0.23.4 (2026-12-31)

> The version is a **patch**: it fixes the case where "a grant that was already lying in the ledger before the check-in was taken for this check-in's grant by an ordinary status refresh afterwards" ([#32](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/32)). **No new setting, no interface change**; apart from this fix the plugin behaves exactly like 0.23.3.
>
> **Deliberately not done**: the check-in request itself is unchanged (it is still signed the way the desktop app signs it); the reading of the check-in cycle is unchanged; and an upstream answer of "today was already claimed" still counts that grant over the whole day — those points come from the earlier claim and belong to the day anyway.

#### Only the grant that arrives after this check-in counts (issue #32)

- What 0.23.3 fixed was the judgement at the moment the check-in was sent: take a ledger snapshot first, and afterwards count only the grant that was added (or grew). But **that snapshot was not kept with the pending claim**, so an ordinary `/status` refresh afterwards fell back to "add up every grant in the day's window" again and took a grant that had been lying in the ledger before the check-in for this check-in's arrival — upstream had answered "new check-in, 400 points", the ledger did not hold that grant yet, and the plugin still reported success.
- A pending claim now **carries the ledger snapshot taken before the check-in** (deleted once it is confirmed), and the confirmation counts only a grant that was added or grew after that baseline; the "no baseline, so count the whole window" fallback is gone.
- When the ledger before the check-in cannot be read, the plugin **does not send the check-in at all** and writes no record it could not verify; the page says "the credit details cannot be read for now, no check-in was sent, try again later".
- A pending claim left by an older version (without a snapshot) takes the current ledger as its baseline on the next read, is marked as "to be confirmed", and from then on counts only grants that arrive after that baseline; a partly malformed snapshot is dropped whole rather than half-trusted (an empty ledger is a valid baseline).
- The cases live in `tests/accounts.spec.ts` (a pending claim must not be confirmed from a lot already in its picture; no check-in is sent when the ledger cannot be read) and `tests/credits.spec.ts` (baseline and delta, an empty baseline, a malformed snapshot dropped whole).

### 0.23.3 (2026-12-31)

> The version is a **patch**: it fixes the case where "a grant in the credit ledger that came from somewhere else was taken for this check-in's grant" ([#17](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/17)). **No new setting, no interface change**; apart from this fix the plugin behaves exactly like 0.23.2.
>
> **Deliberately not done**: the check-in request itself is unchanged (it is still signed the way the desktop app signs it); the reading of the check-in cycle is unchanged; and a ledger that cannot be read does not fall back to some other evidence — it falls back to counting the whole window, the same as before, so the plugin would rather miss a grant than report one that never came.

#### Only the grant this check-in added to the ledger counts (issue #17)

- Until now "did the points arrive?" was answered by adding up **every** grant in the day's window of the credit ledger and comparing that with the points the day should have brought. **A grant from any source could stand in for this check-in** — another client's own check-in, a plan bonus, a midnight gift — so as long as the amount was large enough and it landed on the same day, the plugin reported the check-in as a success while the points had never arrived.
- Now the ledger is **snapshotted before the check-in request is sent**, and only a grant this check-in **added (or grew)** is counted afterwards; a grant that was already lying in the ledger no longer counts. The later confirmation (the ledger catching up after the fact) now starts its window at **the moment of the check-in** instead of at midnight.
- An upstream answer of "today was already claimed" is a case of its own: the points then come from the earlier claim, so the whole day is still searched — someone who already checked in through the desktop app is not misreported.
- The cases live in `tests/credits.spec.ts` (the snapshot and the delta) and `tests/accounts.spec.ts` (a ledger that already holds a grant of the same size must not report a success).

### 0.23.2 (2026-12-31)

> The version is a **patch**: it fixes the case where "a status read that lands out of order put an older answer back" ([#31](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/31)), and takes in the edge-case tests from [#30](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/30). **No new setting, no interface change**; apart from this fix the plugin behaves exactly like 0.23.1.
>
> **Deliberately not done**: status reads are not cancelled — dropping a late answer is enough; the 20-second poll keeps its rhythm; the rule is not extended to other surfaces — the host's answer is adopted in this one place only.

#### A late status read no longer puts an older answer back (issue #31)

- Until now every status read was adopted as soon as it arrived, and the reads did not know each other: the poll does not wait for the read before it, and the refresh after a finished action overlaps with the reads already on their way. A read that **started earlier but landed later** therefore put its older answer back — the balance pill, the composer's entry and the sidebar console went back to their old shape, and the browser cache was written with the old value.
- Every read now carries a number, and **only the most recently started read may land**; a late answer is dropped. When the reads land in order, nothing changes.
- The reach is limited to this page's display and the browser cache; the older value is never sent back to the host.
- The case that reproduces this path lives in `tests/display-preferences-race.spec.ts`: before the fix it failed (`the late answer undid the newer one: expected true to be false`), after the fix it passes. The eight cases from [#30](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/30) also guard the save queue of the display choices and each surface taking effect at once.

#### The upstream contract was checked against MiniMax Code 3.1.31 (so no code had to change)

- Every upstream interface this plugin uses was checked one by one against the 3.1.31 desktop client: the **model directory and the authentication** (`mmoat_` bearer, `MiniMaxAgent` user agent, `X-Device-Id`, `X-Producer-Type: desktop`), the **check-in trio** (`signin/status|claim|config`), the **credit ledger** (`credit/details`), the **plan credits** (`token_plan_credit`), the **H3 image and video endpoints** and the **web search** (`/v1/coding_plan/search`) all come with **no breaking change**; `agent_generation_controls_config` is **byte for byte the same** as the 12-28 baseline — no new kind of marketplace plugin and no new model id. This release therefore **does not** have to follow the upstream with any code change.
- What 3.1.31 adds is outside what this plugin is for: the third-party plugin marketplace (desktop-local routes only — they do not exist on the public hosts), the WeCom / DingTalk IM bot channels (a different account system of their own), the Bunny assistant surface, and two onboarding remote configurations (`agent_home_logo_config`, `agent_desktop_bunny_onboarding_config`).
- **Deliberately not done**: these new interfaces are not wired in just to "keep up with the version" — they either have nothing to do with a MiniMax account, or they are not available on the public hosts. When one of them really reaches the models or the generation ability, that will be another minor release.

### 0.23.1 (2026-12-30)

> The version is a **patch**: documentation only — the 0.23.0 changelog had not been written into the README, and it is now. **No new setting, no interface change**; the plugin behaves exactly like 0.23.0.

### 0.23.0 (2026-12-30)

> The version is a **minor**: a check-in now tells two things apart — the upstream's own cycle confirming that the day was taken, and the credit ledger confirming that the points landed. A ledger that catches up later is checked again and the record is completed, so a check-in that did not credit anything is no longer reported as a success. The display choices (the balance pill, the composer entry, the sidebar console and the composer mode) are remembered and applied at once. The `status` document gains **no new field**, the `action` route gains **no new action**, and no setting or route changes; the plugin's state file gains two flags on each account's check-in record (`claimed` and `confirmed`).
>
> **Deliberately not done**: the history in older state files is not rewritten (a record without those two flags is read as unconfirmed, and that day is claimed again); no conclusion is drawn about a check-in the upstream has not confirmed; the background clock keeps its rhythm (once 20 seconds after startup, then every 30 minutes, plus once a minute past midnight).

#### A check-in: the day was taken, and the points landed, are two facts

- Until now the only evidence was "the check-in endpoint said it granted them", so the card still reported a success while the ledger had not caught up. The two are now recorded separately: the upstream's **cycle** confirming that the day was taken → `claimed`, and **no second claim** is made for that day; the **credit ledger** showing the grant → `confirmed`, which is what counts as confirmed.
- While the ledger has not caught up, the card says "the check-in is done, the credit details do not show today's grant yet, the plugin will keep checking", and the ledger is read again on every later refresh; when the grant shows up, the plugin completes the record by itself.
- When the cycle still shows today as claimable, the card says "the check-in was submitted, but the upstream's cycle still shows today as not signed in"; when neither the cycle nor the ledger shows it, it says "the check-in endpoint said it granted the points, but the credit details show no grant for today".
- A record written by 0.19.0 or older (neither `claimed` nor `confirmed`) no longer counts as "today is done", so that day is claimed again — the false successes of the older versions are not carried over.

#### The display choices are remembered (part of [#29](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/29))

- The four switches — the balance pill, the composer entry, the sidebar console and the composer mode (image / video) — are kept in the browser (`localStorage`), **land locally and apply at once**, and are then sent to the host; when the host refuses, the choice is **rolled back** and the refusal is reported, so the interface never changes without the host agreeing.
- Two quick choices send only the latest; a late answer cannot undo a newer choice; a page refresh does not lose them.
- The composer entry follows the provider the session **actually** uses (read from the host's model directory): it shows only for sessions that really run on MiniMax, and when the directory service cannot be read the entry is hidden rather than shown unusable.

### 0.22.0 (2026-12-30)

> The version is **minor**: three user-visible capabilities — the composer's "generate" entry now has an **image and a video mode** (and remembers which one you picked), the sidebar console can be **switched off completely**, and MiniMax's own **web search and page reading** are registered into the host's web capability. The `status` document gains a `dockMode` field and the `action` route a `dockMode` action; the meaning of every other field and configuration key is unchanged.
>
> **Deliberately not done**: the host's default search provider is not changed to MiniMax (the host keeps that setting private — the plugin cannot write it, so you name it in the settings); a video is still only generated, opened and downloaded (the host still has no video content block to carry one); the sidebar console is **still on by default** (you can switch it back on).

#### The composer's generate entry can switch to video (issue #27)

- The entry gained a pair of "picture / video" tabs. **Picture** is the default —
  it is what the entry did before it could make videos — and the choice is
  **remembered**: it lives in the plugin's own state file and arrives with the
  status document, so a page reload does not lose it.
- Video mode reuses **the constraints the plugin page already has**: model,
  duration, resolution and ratio are listed per model, and a stored value that
  the chosen model does not allow falls back to a legal one.
- A video is **not sent into the conversation** (the host has no video content
  block); the entry waits for the result and offers an **open / download**
  link. You can **cancel** while it runs, and a failure, a cancellation and a
  timeout each say their own thing instead of all reporting "failed".
- The picture mode is unchanged: it still generates and sends the picture
  straight into the conversation.

#### The sidebar console can be switched off completely (issue #26, [#28](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/28), SpaceRelay)

- The plugin page had a "show the sidebar console" switch, but the icon in the
  sidebar rail **could not be switched off** — the switch only governed the
  panel's content. Now both go together: switching it off removes the icon
  from the rail and closes the console if it was open, leaving no empty button
  or placeholder behind.
- It is still **shown** by default, exactly as before.

#### MiniMax's own web search and page reading reach the host (issue #22)

- The host has a web capability (`ctx.web`) with one provider for search and
  one for page reading. The plugin registers the two MCP tools the MiniMax
  desktop app uses, over the same OAuth login state and the same gateway.
- **No credits are spent**: the allowance window and the credit balance were
  both unchanged after three searches.
- A search gives a title, a link and a snippet; a fetch gives the page text.
  The host's own tool layer turns them into sources the model can cite.
- How to use it is in the "Web search and page reading" section above — pick
  `MiniMax Web Search` / `MiniMax Web Fetch` in the host's web search and fetch
  settings.

### 0.21.0 (2026-12-30)

> The version is **minor**: a check-in record now tells "the check-in endpoint said it was taken" apart from "the credit ledger confirms the grant" — only the latter ends the day, so the false successes left behind by 0.19.0 and older no longer block that day's check-in. The `status` document gains two **read-only** fields (`signin.lastClaimConfirmed`, `accounts[].signin.lastClaimConfirmed`); the meaning of the existing fields is unchanged, and no configuration key or route changed.
>
> **Deliberately not done**: old records in an existing state file are not rewritten (their fields are read as "not confirmed" and the records are kept as they are); "not confirmed" is not turned into an error (when the ledger cannot be read the plugin still says it cannot read the ledger); the check-in's trigger, its signing and the background clock's cadence are unchanged.

#### Only a check-in the ledger confirmed ends the day

- **Root cause**: 0.20.0 made a check-in that was not credited count as a failure, but **older versions** (0.19.0 and before) had already written "the check-in endpoint said it was taken" down as that day's record. The background clock read that record as "today is taken" and did not claim again that day — so for anyone upgrading, the background check-in was still not fixed.
- A check-in record now carries a "the ledger confirmed it" marker: **only a record with that marker ends the day**; an old record without it is read as "not confirmed", and the day is claimed again.
- The card's "last check-in" line follows the same rule: only the one the ledger confirmed is shown (an old record is no longer drawn as "checked in + points").
- **Verification**: new cases in `tests/accounts.spec.ts` ("a day a claim only said it had taken": an unconfirmed old record is claimed again that day, a confirmed one is not), three cases for `claimRecordEndsDay` in `tests/signin.spec.ts`, and one in `tests/card-behaviour.spec.ts` ("names the last check-in only when the ledger confirmed it"); all 51 spec files / 599 cases pass.

### 0.20.0 (2026-12-30)

> The version is **minor**: the check-in goes from "it looked successful" to "it was successful", and it can happen while you are away; the balance pill now follows the provider that is actually in effect. The `status` document's fields and the configuration keys are **unchanged** — what is new is the signature on the check-in request, a background clock, and one ledger check.
>
> **Deliberately not done**: the automatic claim is not switched on by default (you still turn it on yourself on the plugin page); no verification is worked around for the sake of the check-in; when the ledger cannot be read the plugin does not decide the claim's outcome (it reports "the ledger could not be read" rather than "the check-in failed"); no allowance window was reinterpreted.

#### The check-in request is signed the way the desktop app signs it (issue #18)

- **The cause**: the desktop app's check-in endpoints expect a **signed request** (`x-timestamp`, `x-signature` and `yy` in the headers, plus a set of parameters that have to appear in the query string). The plugin used to send a bare **unsigned** request, and the upstream still answered with a claim id and the day's points — it looked claimed, but **not one point was granted**.
- The plugin now signs the request with the same rules the desktop app uses (timestamp, signature salt, parameter table, request path) and sends it to the same hosts the desktop app uses (`code.minimax.cn` in China, `code.minimax.io` elsewhere); when the cycle cannot be read it falls back to the account hosts.

#### Only a grant that shows up in the ledger counts as a check-in

- The claim's answer is not the evidence, the **credit ledger** is: after claiming, the plugin reads whether a grant for the day's points appears (twice at most, 1.5 seconds apart, to leave the upstream's crediting delay time).
- **No grant means no success**: the card says "the check-in said it granted the points, but the credit ledger has no entry for today", and it does **not** write "claimed today" — the day can still be claimed, and the plugin's own record does not block it.
- "Already claimed today" is not a success either: the upstream's `claim_result: 2` grants nothing, and the card says so plainly.

#### The check-in has a clock of its own

- The automatic claim used to be checked only when the **status was read** — if nobody opened the plugin page after startup, that day was never claimed. The plugin now runs a background clock inside the host: once about twenty seconds after startup, then every thirty minutes, and once more a minute after midnight in the account's time zone.
- The clock only reads the status; it claims only when the switch is on and the upstream says the day is claimable. At most once a day, never concurrently, never a quiet retry — when something goes wrong the reason is shown.

#### The balance pill follows the provider that is actually in effect ([#25](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/25), SpaceRelay)

- The pill used to decide from the **raw model projection**, while the model in effect in the conversation may come from another provider — so the pill could be missing while MiniMax was in use, or hang around when it was not.
- The pill now reads the host's model directory state (`modelDirectories`) and follows the **effective provider**; when the directory is not available it falls back to the old check and shows the pill only for an explicit `minimaxcode`.

#### Credential renewal no longer trips over itself ([#21](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/21), SpaceRelay; [#19](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/19), suizhuchen)

- **A locked file no longer crashes the plugin**: the atomic write fails when the target file is held by another program, and it now handles that recoverably (#19).
- **Renewals queue, and a late 401 no longer revokes a fresh credential**: two instances renewing at once overwrote each other, and a request sent with an old token that came back 401 a moment later revoked the credential that had just been renewed — the root cause of "the balance never updates and every model call fails". Renewals now run one after another, and a stale authentication failure no longer revokes the newer grant (#21). **0.19.0 has neither fix** (it was published before #19 and #21 were merged), and installing 0.20.0 restores it.

<details>
<summary>Earlier changelog entries (0.19.0 - 0.10.0)</summary>

### 0.19.0 (2026-12-28)

> The version is **minor**: three interface capabilities are added — the weekly allowance now shows what is **left**, the "generate a picture" entry can be switched off, and the visuals are redone after a community plugin. The `status` document carries a new `showGenerateDock` field and the `action` route a new `dockVisible` action; every other field and configuration key is unchanged.
>
> **Deliberately not done**: the "generate a picture" entry is not switched on by default (it is hidden until ticked under "Display" on the plugin page); the check-in and its automatic trigger are untouched; the contributors stay the real committers — DeepSeek and MiniMax are organisation accounts and cannot appear as commit authors in the contributors graph.

#### The weekly allowance shows what is left

- The pill, the plugin page and the console now write the weekly row as "5h 50% (in 2h) · 50% left": next to how much was used, how much is **still there**, because the weekly window is the one that decides whether anything works.
- The pill itself only shows "weekly 50% left · 5h 50%", without a countdown — the composer should not carry a number that keeps ticking.

#### The "generate a picture" entry can be switched off

- The entry in the composer's tool row is **hidden by default**; it appears once "Show the "generate a picture" entry in the composer" is ticked under "Display" on the plugin page, and the choice is kept in the plugin state (`showGenerateDock`).
- The entry still only appears while a MiniMax model is selected — both conditions must hold.

#### The interface, redone (after dsh-doubao-dock)

- Colours go through one set of named tokens: the host's own CSS variables win, the fallbacks are translucent grays, so the same value reads on a light and on a dark theme. Cards get a 12px radius and a soft shadow, the pill and buttons an 8px radius, and the popover is 360px wide and closes on Escape or on a press outside it.
- The generation panel's mode switch is two underlined tabs instead of two buttons; the failure notice gets an accent-tinted background.
- The plugin page opens with a header: the mark, the name, a one-line summary, and on the far side a **Star link** (opens in a new tab, sends no referrer) and the plugin version. The header is there even when the balance cannot be read.

### 0.18.0 (2026-12-28)

> The version is **minor**: no capability is added, but **the shape of the check-in message changes** — a day that was not claimed used to be reported as "claimed", and is now reported as what it is (the reason it failed, that today was already claimed, or that the upstream cycle does not confirm the claim). The `claim` answer of the `action` route carries a new `outcome` field and every refusal body carries `ok: false`; the `status` route and the existing configuration keys are unchanged.
>
> **Deliberately not done**: "already claimed today" is not treated as a failure (nothing was granted, and saying so is enough); a claim the cycle contradicts is neither retried nor re-sent on the person's behalf; the automatic check-in still only looks once per status read.

#### Fixed: the card said a check-in had succeeded when nothing had been claimed (issue #17)

- **Root cause**: the route and the upstream were right — `claim` returned the failure, or "already claimed today", as it happened. What was wrong was the card's reading of the answer: anything that was not an explicit `ok: false` was reported as a success, including no answer at all, a plain-text 401/403 from the host, a body that could not be parsed, and `claim_result: 2` (already claimed today, nothing granted). The two check-in buttons on the plugin page were worse: they never looked at the answer.
- **Fix**:
  - `act()` can no longer return "no answer": a request that never left, an HTTP refusal and a body that is not JSON all come back as a failure carrying a reason (`network` / `http` with the status / `unreadable`).
  - Only `ok: true` is a success. The `claim` answer carries `outcome` (`credited` / `already` / `unconfirmed`), and the card says it in its own words: "Check-in claimed, N credits granted", "Already claimed today; nothing was granted", "The claim was submitted, but the upstream cycle still shows today as unclaimed".
  - `claimConfirmed()` uses the cycle the claim came back with as evidence: when `claim_result` says the grant was credited while the cycle still shows today as claimable, nothing is reported as a success.
  - The check-in block and the account pool's claim button on the plugin page now show the result under the button.
- **Verified**: new `tests/claim-feedback.spec.ts` (13 cases driving the built client the way the host loads it, reading the Chinese copy a person actually sees), plus server-side cases for `claimConfirmed` and `outcome`; 47 spec files / 561 tests pass.

### 0.17.1 (2026-12-28)

> The version is a **patch**: one defect is fixed, with no new features, configuration keys or API changes.
>
> **Deliberately not done**: M4 request content is neither rewritten nor fitted to the context window; an over-long conversation is still refused upstream with `context window exceeds limit (2013)`. This release fixes the client-side crash `Cannot read properties of undefined (reading 'length')` (`PI_AI_ERROR`) that happened before the request left the machine.

#### Fixed: an old host-resolved `pi-ai` made M4 conversations fail immediately with `PI_AI_ERROR`

- **Root cause**: the plugin left `@earendil-works/pi-ai` as an external dependency, so the installed copy resolved to an old `0.82.1` hoisted into the profile root by another plugin. That version happens to export the same entry points, so loading succeeded, but encoding an Anthropic Messages stream for M4 (with `reasoning` / `thinkingLevelMap`) threw a TypeError before anything was sent; DSH surfaced only `PI_AI_ERROR`. It reproduces reliably with a request reconstructed from the real session, and the same code sends normally with a compatible `1.11+`.
- **Fix**: `tsdown.config.ts` uses `alwaysBundle` to ship `@earendil-works/pi-ai@1.12.0` inside the plugin output (`lib/index.js` and its local chunks), so no `pi-ai` path is imported from the host at runtime. The dev dependency is pinned to `1.12.0` and removed from `peerDependencies`; users do not install it themselves. Verified by static inspection of every emitted chunk (no external `pi-ai` import) and by running the final bundled output from an isolated directory: the reconstructed M4 request no longer throws a TypeError and instead receives upstream's normal HTTP 400 parameter error (that reconstructed session carries 6,540 messages and exceeds the context window, as expected).

### 0.17.0 (2026-12-28)

> The version is **minor**: it **adds** per-request account selection (when the selected account is refused, the next usable account takes the **following** requests), two video models (`MiniMax-H3-Max`, `MiniMax-Hailuo-2.3`), and moves generation to the desktop MCP gateway MiniMax Code 3.1.30 actually uses. The `status` route and its old fields stay backward compatible; **no configuration key is new**.
>
> **Deliberately not done**: no request is ever replayed (a stream that already produced output may have been billed — automatic selection only affects the **next** request); reference images/videos/audios and the AIGC watermark switch are not in the panel; voice, music and transcription tools are not wired; `context_window_option_badges`, `temperature`, `tool_call` and the membership off-peak multiplier subtitle are recorded upstream only and not shown in the UI yet.

#### Fixed: image and video generation work again after app 3.1.30

- **The old chain is gone**: `token_plan_credit` no longer returns `api_key` in 3.1.30 (15 host/parameter variants were probed; only credits and the two switches came back, no key of any kind), and no `sk-cp-` key is stored elsewhere on disk. The old generation endpoints still answer the same OAuth bearer with `HTTP 401` + `1004 login fail`, so the previous panel and model-picker generation failed every time.
- **The plugin now uses the same MCP gateway as the desktop app**:

  ```
  POST https://code.minimax.cn/mavis/api/v1/mcp/image_synthesize          # text to image, synchronous
  POST https://code.minimax.cn/mavis/api/v1/mcp/submit_video_generation   # submit a video task
  POST https://code.minimax.cn/mavis/api/v1/mcp/query_video_generation    # poll the task
  ```

  Authentication is the desktop sign-in's **OAuth bearer** (`Authorization: Bearer …`) plus `User-Agent: MiniMaxAgent`; no open-platform key is needed any more. The URLs and tool names come from the app 3.1.30 asar and were checked with OAuth invalid-parameter probes: authentication passes, the gateway answers with business-level validation errors, and no allowance was consumed.
- **Refusals are judged the way the gateway actually behaves**: a refusal often arrives as `HTTP 200` with top-level `code: 400/404` while `base_resp.status_code` is still 0; either signal now counts as a refusal. Conversely, `error.code` inside a video task body is only the reason that task failed and no longer marks the query as refused; a failed query about an already-submitted task is reported as possibly charged.
- **Partial failures are reported honestly**: image slots are read one by one from `success_items` / `failed_items`; whatever succeeded is delivered, failure reasons are kept, and when every slot failed the gateway's own words are shown.
- **How far this was verified**: gateway authentication, parameter validation and error shapes were measured live; the success fields come from the app's tool contract and decompiled code, and **no full paid generation was run again after the rewrite**. If upstream's success answer differs from that contract, please send the exact text the panel shows.

#### Added: video models and per-model options

- Three video models, each listing its own usable durations, resolutions and ratios: `MiniMax-H3` (default; 4–15 s, 768P/2K, `adaptive` ratio included, native synchronised audio), `MiniMax-H3-Max` (5–15 s, 480P/768P, faster) and `MiniMax-Hailuo-2.3` (lower cost, only 6/10 s, 768P/1080P). Both the panel and the composer pill post the exact enum values the gateway accepts.
- Images still go through `image_synthesize` (no `model` parameter; the service chooses), 12 aspect ratios (including auto), 1K/2K/4K, up to 10 slots per request, each reported as succeeded or failed on its own.

#### Added: the next usable account takes over after a refusal (#15)

- Before each request the plugin picks the selected account if it is usable, otherwise the next one from the accounts file in order. An account that was rate-limited (about a minute) or out of allowance (about an hour) cools down, showing how long is left and why. **Nothing is replayed** — the choice only decides who sends the next request.
- A credential refused by upstream (401/403-like) is not cooled down but marked as needing a new sign-in; the primary account is never removed or dropped automatically. Single-account installs behave exactly as before and never create an accounts file. See `docs/ACCOUNTS.md`.

#### Added: DSH 0.4.0-rc.1 support

- `engines.dsh` and every `@deepseek-ai/dsh-*` peer range gained `>=0.4.0-rc.1 <0.5.0-0`, with a matching CI matrix; the `@earendil-works/pi-ai` dev dependency moved to `^1.11.0` (the `reasoningOptional` `thinkingLevelMap` handling relies on it).

### 0.16.0 (2026-12-17)

> The version is **minor**: this release **adds** a user-visible capability (an optional account pool: manual switching and per-account check-in). The old keys of `status` and the routes are **unchanged**; **no configuration key is new**, and the meaning of the existing ones is unchanged.
>
> What this release **deliberately did not do**: no automatic rotation (switching on 401/402/429 or a balance threshold), no per-account remaining-credit display, and no renaming of accounts.

#### New

- **An optional account pool** (design in [`docs/ACCOUNTS.md`](docs/ACCOUNTS.md)): beside the primary credential you can add **other MiniMax Code accounts you legitimately own**, switch which one is active **by hand** on the plugin page, and **check in per account**.
  - **Nothing exists until you add it**: extra accounts live in their own file, `.minimaxcode-accounts.json`, created only when you add an account yourself; the format, path and resolution chain of `.minimaxcode-auth.json` are unchanged, and a single-account installation sees the same behaviour as before.
  - **The primary account is still the same one**: the reserved id `default` names it (the `.minimaxcode-auth.json` credential or the desktop app's login). When the server refuses an extra account, only that account is marked as needing a new sign-in; if it was the active one the selection falls back to the primary account and the others are untouched. A refused primary account keeps its old behaviour.
  - **A switch covers every surface**: the model gateway, credits/plan/reset cards/spending flags, the advisor mount and check-in all follow the active account; the cached open-platform plan key is cleared on a switch or removal, so an old account's key never pays for a new account.
  - **Refreshes are serialised per account**: concurrent resolutions of one account share a single refresh (a rotating refresh token is never sent twice), while different accounts do not block each other.
- **The accounts section and the risk notice**: the plugin page lists each account's sign-in state, days left and today's check-in state, with switch / check in / remove / add controls (adding reuses the device-code flow and only appends an account, never takes over the active one). With more than one account, or while an account is being added, a risk notice appears in Chinese and English: only add accounts you legitimately own; cycling accounts to get around a single account's free allowance or rate limits may violate MiniMax's terms; the plugin never switches accounts on its own.
- **Verified on DSH `0.3.0-rc.3`**: between rc.1 and rc.3 the host changed no interface the plugin uses (the published packages differ only in version metadata, peer ranges, one comment link and one additive optional slot in the plugin manager), and the 0.3.0 line in the CI matrix now points at `0.3.0-rc.3` (cordis `4.2.1`, schemastery `3.20.1`), running the full typecheck, suite and build alongside the `0.2.2-rc.5` floor.

#### Fixed

- **Plugin state is read at startup**: the process used to not load `PluginState` on start, so settings and check-in records only entered memory on the first write; startup now loads it through one shared read, preserved across restarts and safe under concurrency.

#### Changed

- **The README's "Important notice" wording matches the new capability**: commercial use, bulk account creation/use and cycling accounts to evade a single account's allowance or rate limits remain **forbidden**; the optional account pool is explicitly only for accounts you legitimately own, with switching always manual.

#### Deliberately not done

- **No automatic rotation**: the plugin will not switch accounts for you on 401/402/429 or a balance threshold — that would make switching the plugin's own act, while the quota and terms risk is yours to decide.
- **No per-account remaining credits**: the credit card still describes the active account only.
- **No account renaming**: extra accounts are labelled by list position ("Account 2 / Account 3…"), and removing an earlier one reorders the rest.

### 0.15.0 (2026-12-14)

> The version is **minor**: this release **adds** a user-visible capability (support for the DSH `0.3.0` line). The keys of `status` and the routes are **unchanged**; **no configuration key is new**, and the meaning of the existing ones is unchanged.
>
> What this release **deliberately did not do**: it did not move the floor up to `0.3.0`. The `0.2.2-rc.5` line is still supported, and still verified — someone on an older host should not be shut out because upstream published a new version.

#### New

- **Support for the DSH `0.3.0` line** (tested on `0.3.0-rc.1`): the host changed the field contract of the **resolved route** on `0.3.0` — the per-image byte cap was renamed from `requestImageMaxBytes` to `maxImageBytes`, and a **required** `requestImageBudgetCount` was added (the host divides the aggregate byte budget by it). The plugin builds its route by hand (the host's own `resolveProfiles()` never runs for it), so it carries **both spellings**: the host line that knows a key reads it, and the one that does not ignores it.
  - **Leaving `requestImageBudgetCount` out fails silently**: the host divides by `undefined`, and `NaN < 1` is false, so the host's own `INVALID_CONFIG` guard **does not** fire; the `NaN` travels into the attachment layer and comes back as `INVALID_ATTACHMENT_REF` — which reads as "sending a picture failed" rather than "the configuration is wrong".
  - **The divisor is computed, not picked**: the host resolves the cap as `min(share, explicit cap)`, so a divisor whose share falls below 1 MiB silently replaces the explicit cap with a smaller number nobody chose. On a 20 MiB route the largest legal divisor is **14** (share 1,123,473); **15** lands one byte short (1,048,575), and the host's own default of 20 would cut the cap to 786,432 — a quarter below the declared 1 MiB.
- **Both host lines are verified**: CI runs the same tree against `0.2.2-rc.5` and `0.3.0-rc.1` in a matrix, with the full typecheck, test suite and build on each. Both have to pass — `0.3.0` changed the route's field contract, and compiling on one line alone does not prove the other.

#### Changed

- **The supported host range moved from `>=0.2.2-rc.5 <0.3.0-0` to `>=0.2.2-rc.5 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0`**: the range is written as **two segments** rather than one wider `>=0.2.2-rc.5 <0.4.0-0`, because of npm's own semver rule — **a prerelease version is only admitted by a comparator that names a prerelease of the same tuple**. That wider interval contains `0.3.0` but **not `0.3.0-rc.1`**, so a user on the 0.3.0 prerelease would be refused outright. The first segment keeps the `0.2.x` line; the second picks up the `0.3.0` line from `0.3.0-rc.1` on. The floor **did not move** — it is still `0.2.2-rc.5`.

#### Deliberately not done

- **The floor was not moved up to `0.3.0`**: the `0.2.2-rc.5` line is still supported, and still verified on every release.
- **The range was not rewritten as one segment**: one segment reads cleaner, at the cost of blocking `0.3.0-rc.1` — the release people are most likely running right now.

### 0.14.0 (2026-12-13)

> The version is **minor**: this release **adds** a user-visible capability (the advisor) and raises the host floor from `0.1.6-alpha.2` to `0.2.2-rc.5`. The keys of `status` and the routes are **unchanged**; **three configuration keys are new** (`advisor` / `advisorModel` / `advisorEffort`), and the meaning of the existing ones is unchanged.

#### New

- **Advisor mode (the `advisor` tool)**: the desktop app implements the advisor as a zero-parameter tool the main model calls at its own discretion — the whole conversation is forwarded to a stronger model and the advice comes back as the tool's result. This plugin offers the same tool, consulting its own `minimaxcode` route on `MiniMax-M4` at `high` effort.
  - **Off unless asked for**: enable it with `advisor: true` in a profile's patch config, or `DSH_MINIMAXCODE_ADVISOR=1`; `advisorModel` / `advisorEffort` choose the model consulted and the effort it runs at.
  - **Mounted only while it can actually answer**: the tool is there only while the plugin holds a credential the gateway accepts and the catalog resolves a model; otherwise it is taken away — a tool that always fails costs the main model a turn to discover it is useless.
  - **The host pieces are loaded at mount time**: a host that predates the tool registry still loads the model provider; it simply gets no advisor.

#### Changed

- **The host floor moves to `0.2.2-rc.5`** (cordis `~4.1.0`, schemastery `~3.19.0`, pi-ai `^1.3.0`): `dsh-llm-pi-ai 0.2.2-rc.5` asks for that much itself. The code moves with it: the resolved route now has to name `maxRequestImages` and `imageOffloadCountQuantum` (the library's own defaults — 50 images retained per request, an offload step of 10), a request's messages are `RequestMessage` — a one-shot input carries no provenance — so prompt extraction reads it as such instead of testing for a plugin source the host has dropped, and the adapter's own signatures stay on `GenerateOptions`.
- **The quota notice names DeepSeek Flash too**: M4, DeepSeek Flash, image and video draw on the weekly allowance only — the 5-hour window does not apply to them. Every other model, M3.1 Flash included, draws on both.

#### Fixed

- **CI went red — the reset-card case carried a calendar bomb**: the fixture's card expired at a real moment on 2026-12-11, and the plugin drops cards whose deadline has passed exactly as the desktop app does, so the case turned red by itself after that day (the CI run on 2026-12-13: 1 of 488 tests failed, `expected undefined to be 1`). The fixture now carries a deadline relative to the current moment, and the case still asserts what it was written to assert — that the upstream's own label and the deadline travel with the card.

#### Deliberately not done

- **The advisor is not on by default**: it costs one extra request, and it costs nothing while the main model never calls it.
- **The app's periodic review is not offered**: DSH exposes no step hook, only the on-demand call.

### 0.13.0 (2026-12-13)

> The version is **minor**: this release **adds** a user-visible model (DeepSeek-Flash) and changes the built-in catalog list and the price table. The keys of `status`, the routes and the configuration keys are **all unchanged**. (This version was never published on its own: 0.13.0 and 0.14.0 ship together as 0.14.0.)

#### New

- **DeepSeek-Flash shows up in the model catalog**: M Plan started serving a self-hosted DeepSeek model on 2026-12-13, and upstream put it in the same minimax provider block as its own models — so the plugin's vendor-prefix filter (which lets through `minimax` / `minimax-*` only) dropped it, and the model the account pays for never reached the picker. The plugin now follows **upstream's own list in that provider block**; `enabled` stays the only gate, because the app does not read the block's whitelist.
- **It is a usable one**: a declared window of 1,000,000 tokens (the 400,000 / 512,000 in upstream's `limit` block are billing tier boundaries — the gateway was measured serving up to ~1,050,000 before it refused), tool calls and thinking levels, with text and image as its input modalities.

#### Changed

- **The built-in list follows upstream's `model_order`**: `MiniMax-M4`, `DeepSeek-Flash`, `MiniMax-M3.1-Flash`, `MiniMax-M3`; and **no entry claims to be recommended any more** — the catalog served on 2026-12-13 declares `advisor_recommended` for no model, so neither does the plugin, rather than pointing at a recommendation that is not there.
- **DeepSeek-Flash is priced at DeepSeek's own published peak rates**: input ¥2 / output ¥8 / cache read ¥0.04 per million tokens, each halved off-peak (outside 08:00–22:00). **The meter keeps no clock**, so the peak rates are the ones recorded and an estimate is an upper bound rather than the amount a night-time request actually stood for.

### 0.12.1 (2026-12-08)

> The version is **patch**: this release fixes one defect — 0.12.0 knocked out the plugin's **entire interface half**, taking the credits pill, the image dock and the plugin page's check-in card with it. There is no new configuration key and no interface change; the keys of `status`, the routes and the configuration keys are **all unchanged**.

#### Fixed

- **The plugin's interface half failed as a whole — the credits pill, the image dock and the plugin page's check-in card disappeared**: the sidebar console added in 0.12.0 needs the host's `layout` service, so the code read `context.layout` **as a property**. `layout` is **not** in the client fiber's `inject` list, and Cordis throws on a property read of a service a plugin never declared (`cannot get property "layout" without inject`). That read happened inside `apply`, so the whole client fiber failed: **none** of the plugin's slots mounted and the interface fell back to how the host looks right after startup.
  - The host half was never broken: `/plugins/dsh-connect-minimaxcode/status` still answers 200 with the model catalogue and the sign-in state. So "the credit reminder is gone, I cannot find the check-in" meant the **interface half never mounted**, not that the data was lost — the developer console shows the `without inject` error.
  - The fix reads optional services through the **service reader** `ctx.get(name, false)` instead of as a property: a service that is not there reads as `undefined` and never throws. The sidebar console is no longer withheld when the host does not provide `layout` — registering a slot is optional anyway, and a host without that slot simply renders nothing.
  - The "back to conversation" button does nothing when `layout` is out of reach (it switches a host panel, and without the service there is no panel to switch); with the service it still closes only its own panel.

#### Tests

- New `tests/cordis-guard.spec.ts`: mounts the built client bundle in a **real Cordis context** with a host that provides `layout` — first reproducing the throw on a property read of an undeclared service, then asserting that `apply` does not throw and that the pill, the image dock, the options pill, the plugin page and both sidebar registrations are all in place. The same test is red against the 0.12.0 code, because that is exactly where `cannot get property "layout" without inject` is thrown.
- `tests/sidebar-console.spec.ts` now uses a Cordis-style guarded host (reading an undeclared service throws) and flips "no `layout`, no sidebar entry" into "no `layout`, still registered, and the back button stays quiet".
- `tests/client.spec.ts` picks components **by slot name** instead of "whichever registered last" — the console added two more registrations, which broke that assumption.

#### Deliberately not done

- **`layout` was not added to the required `inject`**: that would make a host unable to provide it park the **whole plugin**, which is a worse symptom.
- **Panel switching was not re-implemented inside the plugin**: opening and closing a panel belongs to the host's layout service, and the plugin does not start a second one.

### 0.12.0 (2026-12-08)

> The version is **minor**: this release **adds** a user-visible capability (the sidebar console) and fixes a defect that unmounted the whole plugin page. The keys of `status`, the routes and the configuration keys are **all unchanged**, and nothing breaks.

#### Fixed

- **The plugin page unmounted on its second render — check-in, limit windows and reset cards disappeared together** ([#10](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/10)): the report was a single sentence, "the check-in feature is gone after the update". The cause is that the plugin page called two sub-blocks that **own `React.useState`** (the spending order and the reset cards) as plain functions, and the call sites sat **after** conditional returns: the render before the data arrives reaches only 2 hooks, the render after it reaches 7, React throws `Rendered more hooks than during the previous render` and unmounts the entire page — the check-in card was never removed, it just vanished with the page. The fix lifts every hook above the render branches and turns the sub-blocks into **components** instead of function calls. After the fix both renders reach 7 hooks and the page stays mounted. The defect has existed since 0.11.0, which introduced those two credit flags.

#### Added

- **A sidebar console**: an icon in the sidebar rail opens a panel carrying the same information as the plugin page (credit balance, plan and expiry, limit windows, the two spending-order flags, reset cards, check-in), but it **deliberately leaves out the generation form** — the sidebar is for a glance at the account, while a generation belongs in the conversation or on the plugin page. The panel header has two buttons, "reload" and "back": back closes only when the active panel really is this plugin's, so it never closes someone else's.
- **The console carries no second copy of the state**: it reads the same `status` as the plugin page and the composer pill, through the same action path, so switching a flag off in the sidebar shows as off on the page and in the pill too.
- **Registered only when the host provides the layout service**: `layout` is deliberately **not** in the client fiber's required `inject` list — a host that cannot provide it never parks the whole plugin; the composer pill and the plugin page register exactly as before, and only the sidebar entry is absent.

#### Tests

- New `tests/sidebar-console.spec.ts`: pins "the hook count does not depend on the status value", "no sidebar entry is registered when the host has no `layout`", and "the back button closes only the panel it owns".
- `tests/page-controls.spec.ts` now calls the sub-blocks as components, which makes the hook order assertable.

#### Deliberately not done

- **The generation form was not moved into the sidebar**: the panel is narrow, while a generation needs a model, an aspect ratio, a resolution and a preview — the plugin page and the composer already have a place for that.
- **The panel's open state and width are not remembered**: open/close belongs to the host's layout service, and the plugin does not persist it.

### 0.11.0 (2026-12-06)

> The version is **minor**: this release **adds** user-visible capability (two credit flags, and actually spending a reset card). `status` only **gains** the `preferences` key and `resetCards.cards[]` only **gains** `outBizNo`; the meaning of every existing key is unchanged, and nothing breaks.

#### What upstream changed

Measured on 2026-12-06 against **MiniMax Code 3.1.24** on this machine (`app.asar`, 28,063 files) and by re-probing the upstream endpoints (China region):

- **The allowance and the credits are no longer a single path**: upstream added an **account-level flag**, `token_plan_credit_fallback_enabled` (the interface calls it "use credits once the allowance is reached"), **off by default**. While it is off, a spent weekly allowance **refuses every model call even when the account still holds credits**: `HTTP 429` with `当前已达到 Token Plan 用量上限……开启积分自动消耗。(2067)`.
- **The second flag depends on the first**: `enable_credit_first_for_high_cost` ("paid credits first for image and video") can only be turned on once the fallback is on; upstream's own notice is "请先开启积分消耗".
- **Both flags and the `api_key` arrive in one document**: `GET /backend/account/token_plan_credit` returns `api_key`, `token_plan_credit_fallback_enabled` and `enable_credit_first_for_high_cost` together. The plugin already read that document for the key; it simply never read the two booleans.
- **A reset card can be spent**: `POST /backend/account/reset_card/use` with a `{source_type, out_biz_no}` body (**snake_case**, and the two have to travel **together** — the `card_id` alone is not enough). A success answers `{"outcome":"SUCCESS"}`; a card upstream no longer knows answers `NOT_FOUND`.
- **The list needs paging**: without `page`/`size`, `/reset_card/list` answers `2013 invalid params`.
- **There is no local implementation in the desktop app**: searching the whole asar for `自动消耗` finds one hit (a comment in the error classifier), and `auto_consume` / `credit_auto` / `quotaPriority` find none. This is a server-side account setting; the client only calls those two `PUT`s.
- **The model gateway carries no allowance-priority header**: the priority is decided server-side per account, so the most the plugin can do is read and write the two flags — it cannot reorder the spending.

#### Added

- **A "Spending order" box on the plugin page**: two switches that map to upstream's two `PUT`s. A change takes effect at once — it touches no login state and nothing needs restarting. A read that fails leaves them at **unknown** rather than showing "off".
- **"Paid credits first for image and video" is disabled while the fallback is off**, with the reason written out (upstream refuses it in the same situation). The request that could only be refused never leaves the plugin.
- **A reset card can actually be spent**: because this is the plugin's **only irreversible action**, it takes two presses — the first arms the card, the button becomes "confirm", and only the second press sends anything. A success re-reads the usage once; a failure (say `NOT_FOUND`) says the card was not spent instead of drawing a refusal as a success.
- **`status.preferences`**: `{fallbackEnabled?, creditFirstForHighCost?, updatedAtMs?, error?}`. A missing boolean means **unknown** (upstream did not say), not `false` — "not known" and "off" are different things.
- **`status.resetCards.cards[].outBizNo`**: spending a card needs both `source_type` and `out_biz_no`, and the latter was not parsed before. A card missing that half still shows its deadline but gets no button.
- **The `api_key` and both flags share one read**: they arrive in the same document, and reading twice would be slower and could straddle two different states. Cached for five minutes and invalidated the moment a write succeeds.

#### Fixed

- **The `generate` route answered an empty reply when the work failed**: both the GET and the POST branch of `src/index.ts` **wrote the response head first and awaited the work afterwards**; when the work threw, the `catch` wrote a second head, Node raised `ERR_HTTP_HEADERS_SENT`, the exception escaped the handler, the connection was destroyed, and the caller got an **empty reply** instead of the error. The result is now computed before the head is written. **This has been there since the route was born** — v0.6.4 through 0.10.0 all wrote it the same way — and it went unnoticed because the route tests used a fake `res` that tolerates a second `writeHead`; only a real `ServerResponse` raises. It is now covered by a real `node:http` server.
- **A request that could only be refused was still sent while the first read had not landed**: `creditFirstForHighCost` only blocked when `preferences` had already been read and was explicitly `false`; on a first read `preferences` is `undefined`, so a doomed request went out. That case now **reads once more** before deciding — "not read yet" is not "off", but it is not "on" either.
- **A refused write was taken as a change**: upstream refuses with a non-zero `base_resp.status_code` while the HTTP status stays `200`. The body is read now, the refusal throws, and the switch keeps its previous position.
- **The injected clock was not passed to the preference read in `refresh()`**: `preferencesAtMs` became the wall clock instead of the injected `now`, which made "how long ago it was read" untestable. A test caught it.

#### Deliberately not done

- **No "prefer the 5-hour allowance" switch** — that **is** the default (upstream's own wording: "消耗顺序：{{plan}} > 积分"). What actually blocks people is the credit fallback being off, so that is the flag that was built.
- **No bulk spending and no automatic card picking**: spending one card loses it, so the plugin lists the deadlines and spends only the card you picked, and only after two presses.
- **No automatic resend after a reset**: upstream only restarts the allowance window; the plugin re-reads the usage and stops.
- **No interception of "free credits have a scope"**: upstream's notice is "免费积分（如签到奖励）不可用于{{models}}", but the plugin does not know which models that means, so it shows the sentence instead of pretending to know.
- **No opinion about which flag you should choose**: the defaults and the combination are upstream's call; the plugin reports and forwards them as they are.

### 0.10.0 (2026-12-04)

> This is a **minor** release: it **adds** a user-visible quota-rule notice and
> new model fields, and **changes** how the plugin treats the desktop app's
> login state (**it no longer renews it for the app**). `status.models` only
> **gains** fields, and no existing key changes meaning. **The one breaking
> change is on the module's export surface**: `refreshOAuthCredential` and
> `writeOAuthCredential` are gone — their entire purpose was to write into the
> desktop app's credential file, which is exactly what this release stopped
> doing.

#### What upstream changed

Read from this machine's **MiniMax Code 3.1.23** (`app.asar`) and re-measured
against the upstream APIs (China region) on 2026-12-04:

- **The APIs themselves did not change at all**: 118 model-catalog paths, 39
  membership paths, 11 `credit/details` paths, 12 `token_plan_credit` paths and
  26 `usage_summary` paths, byte-for-byte identical to the 12-03 baseline. What
  changed is **how the app reads those answers**.
- **`thinking_config.mode` gained two values**: `forced_off` (reasoning must
  stay off) and `hidden` (no thinking control is offered). The plugin used to
  recognise only `switchable` / `forced_on` and treated everything else as
  "reasoning forced on" — for these two values that is **wrong in the opposite
  direction**.
- **Some fields have two spellings**: `contextWindowOptions` /
  `contextWindowOptionHints` / `advisorRecommended`, and
  `thinking.effortOptions` / `thinking.defaultEffort`; when both spellings are
  present and disagree, the app **drops the whole field**.
- **The app filters out models with `enabled: false`**, and `model_order` only
  applies to what survives the filter.
- **The app's validation rejects whole blocks**: a level list with duplicates or
  non-strings is dropped entirely, and `default_effort` goes with it; a window
  hint must point at a window the model really offers and its value must be
  `higher_usage`; a thinking form marked `disabled: true` in `variants` is not
  usable.
- **`capabilities` gained two keys**: `max_images_per_request` (a per-request
  image ceiling, which is not the same thing as the attachment count) and
  `support_json_object_output`.
- **The app's credential gained a state file**: `auth-state.json` (`status` /
  `storeKind` / `generation` / `expiresAtMs`). The app trusts `auth.json` only
  when its `generation` matches, and reports `error` when it does not.
- **The catalog request carries parameters**: the app asks for the model
  catalog with `?region=<region>&buildEnv=prod`. With and without them, the
  answer on 12-04 was byte-for-byte identical.

#### Added

- **The plugin page and the pill detail now show the reset cards**: when a
  window is spent, a reset card is the only way to start a fresh one, so its
  **deadline** matters more than most numbers on the card. The plugin reads
  upstream's `/backend/account/reset_card/list` (measured on 2026-12-05: this
  account holds three, one of them labelled "M4发布" by upstream itself),
  lists each card's expiry in the Plan box, and says that one can restart the
  window once the allowance is spent; when the short window is already used up
  the wording says so outright, naming the window the way the server measures
  it. **The plugin never spends one for you** — using an allowance is the
  person's decision, and upstream's `POST /backend/account/reset_card/use` is
  left alone. A card is named in upstream's own words (`extra`, or its
  `source_type` when there is no label), and a read that fails says so rather
  than pretending the account holds none.
- **The subscription expiry carries a countdown**: the Plan box used to name
  the date only, and now says how many days are left as well — a date is
  something to look up, a day count is something to act on.
- **A notice that "the weekly allowance is not the 5-hour allowance"**: on Go /
  Explore / Build, **M4, image and video draw on the weekly allowance only and
  leave the 5-hour window untouched**, while every other model draws on both;
  on Scale every model is weekly-only. The notice has one wording per
  `plan.tier` and appears in the plugin page's Plan box and in the pill's
  detail panel (the rule comes from the
  [official usage rules](https://platform.minimax.io/docs/m-plan/usage-rules)
  and the [M Plan overview](http://platform.minimax.cn/docs/m-plan/intro), not
  from the plugin).
- **The catalog is requested the way the app requests it**:
  `?region=<region>&buildEnv=prod`. The day upstream answers differently per
  environment, the plugin gets the same answer the app does.
- **The model list shows more upstream fields**: the per-request image ceiling
  (`max_images_per_request`) and upstream's own `hint` text.
- **M4 is in the price list**: the equivalent-cost conversion now covers
  `MiniMax-M4` (input ¥5 / output ¥20 / cache read ¥0.3, per million tokens,
  official China-region prices). **No** high tier was invented for it — only
  M3's ">512k doubles" rule is published.
- **Both spellings are read**, and a conflict drops the whole field exactly as
  the app does; `thinking.effortOptions` / `thinking.defaultEffort` are read
  too.
- **Models with `enabled: false` no longer appear in the picker**.

#### Fixed

- **`forced_off` / `hidden` are no longer treated as "reasoning forced on"**: a
  `forced_off` model offers only "off" — if upstream lists a `none-thinking`
  form the request carries `thinking: {type: "disabled"}`, and if it does not
  the model is published as one that does not reason; a `hidden` model is given
  **no level at all** (not even "off"). The app's own parser answers `invalid
  parameter` to a request that contradicts the mode, so the plugin has to make
  that request **impossible to send**.
- **The plugin no longer renews the desktop app's token** (the most important
  behaviour change in this release): a renewal rotates the refresh token, so a
  successful one has to be written back; and since 3.1.23 the app validates
  `generation` against `auth-state.json`, so writing back outside the app's
  lock leaves the two files disagreeing and the app reports `error` and asks
  you to sign in again. **The cost**: when the app is closed and the token has
  expired, the plugin no longer renews it on its own — open the app once. The
  plugin now **reads** `auth-state.json` and gives a specific reason
  (`desktop-token-expired` / `store-not-file` / `inconsistent`) instead of one
  vague "expired" — and the plugin page shows that sentence.
- **The wrong record was read when the credential file held several**: it used
  to take `Object.values(records)[0]`; it now prefers the record whose
  `clientId` is `mcode-public` and whose `generation` matches the app's state
  file.
- **Validation now matches the app's**: a duplicated or invalid level list, a
  hint pointing at a window that does not exist, and a thinking form marked
  `disabled` are no longer half-read and half-used.

#### Deliberately not done

- **The full "locked renewal + write `auth-state.json` in step + handle the
  `refresh/` log" protocol was not implemented**. It would have to cooperate
  with the app's cross-process lock, and a failure could still cost the user
  their login; read-only is the only approach that cannot break the login
  state.
- **`options.reasoningSummary` is not sent upstream**: pi-ai carries it in each
  request's `thinkingDisplay`, and the plugin's provider profile cannot reach
  that option. **Read and reported in `status.models`, but neither sent nor
  shown in the interface** — sending a guessed value is worse than not sending
  one.
- **M3's reasoning switch was not changed**: it is still `switchable` and
  behaves as in 0.9.0.

</details>

<details>
<summary>The first changelog entries (0.9.0 - 0.2.3)</summary>

### 0.9.0 (2026-12-03)

> This is a **minor** release: upstream updated twice this month, so the plugin
> **adds** user-visible capabilities (a new model, reasoning effort levels) and
> **changes** the order of the model list and one block of the plugin page.
> **No interface changes** — `models` and `plan` in `status` only **gain**
> fields, and the meaning of every existing key is unchanged; `status.activity`
> is a new key of its own.

#### What upstream changed

Measured on 2026-12-03 (`agent.minimax.cn`, China region):

- The model catalog went from two models to **three**, adding
  **`MiniMax-M4`**. Upstream marks it `advisor_recommended` and writes
  `model_order` as `MiniMax-M4, MiniMax-M3.1-Flash, MiniMax-M3` — **the
  recommended model first**.
- Each model now carries more: `capabilities` (attachment count, inline
  image/video size, request body size), `variants` (thinking forms),
  `effort_options` and `default_effort` (reasoning effort),
  `context_window_options` and `context_window_option_hints`, and
  `thinking_config.default_value`.
- The catalog answer now carries a TTL of its own: `ttlSeconds: 300`, plus
  `version: 1.0`.
- The account answer carries more too: `model_display` (the access state of
  each model), `managed_model_group_display` (the limited-time activity), and
  the plan's `plan_type`, `will_renewal`, `can_upgrade`, `next_plan_name`,
  `upgrade_action`, `is_pro_builder`, `is_migrated_to_op`, `op_group_id`,
  `token_plan_combo_id`, `pending_credit`, `purchase_source` and
  `daily_login_gift_credit_remaining`.

#### Added

- **`M4` is in the catalog.** The plugin pulls the catalog live, so `M4`
  appears without waiting for a plugin release. The **built-in fallback
  list** gained it too, so the model picker still offers `M4` when the
  catalog cannot be fetched.
- **The models are in upstream's order.** The plugin used the order the
  models were *keyed* in (`M3`, `M3.1-Flash`, `M4`); upstream's own order is
  `M4` first. The list now follows `model_order`, so the model upstream
  recommends comes first.
- **Reasoning effort is selectable.** `M3.1-Flash` and `M4` declare
  `effort_options: [default, low, medium, high, xhigh, max]`, so the plugin
  sets `compat.forceAdaptiveThinking` and pi-ai sends
  **`thinking: {type: "adaptive"}`** with the chosen level in
  **`output_config.effort`** (the gateway accepts it — measured). pi-ai's
  default was the budget form `thinking: {type: "enabled", budget_tokens}`,
  which carries **no** effort. The host now offers **only** the levels
  upstream declares: `minimal` is hidden, and `xhigh`/`max` appear because
  upstream declares them.
- **The plugin page shows the limited-time activity.** Upstream now publishes
  `managed_model_group_display` (measured as "half price during the quiet
  hours", 23:00 to 09:00), and the plugin shows it — it decides what a
  request costs right now. The documentation used to say "the catalog carries
  no promotion-shaped field, so the plugin draws no activity badge"; that is
  still true **of the catalog**, but the activity arrives in the **account**
  answer, so the badge is taken from there.
- **The plugin page lists the models**, with what upstream now says about
  each: the recommended marker, the reasoning levels, the attachment limit,
  and whether **this account** may use it (`model_display`'s
  `access_state`, passed through verbatim rather than through a vocabulary of
  the plugin's own).
- **The catalog is kept fresh for upstream's own TTL.** Upstream states 300
  seconds in the answer, and the plugin now uses that to decide when to fetch
  again (its own 5 minutes is only a floor).
- **The plan is described in full**: renewal, upgrade, migration state and
  the rest, as upstream states them.

#### Fixed

- **Listing the "turn thinking off" variant does not mean the gateway accepts
  it.** Measured, `M3.1-Flash` and `M4` both list `none-thinking` in
  `variants`, yet the gateway refuses them both with `400 ... requires
  adaptive thinking`. The plugin therefore keeps following
  `thinking_config.mode` (`switchable` may be turned off) and does **not**
  switch to judging by `variants` — doing so would turn the "off" switch on
  those two models into a time bomb.
- **A pre-existing test failure on Windows, unrelated to this change**:
  `tests/image-model.spec.ts` asserted that the Markdown contains the
  *unescaped* path, while the implementation escapes `~`, spaces and
  parentheses by design. A Windows temporary directory is an 8.3 short name
  (`ADMINI~1`) and contains a `~`, so the test failed only here. The
  assertion now escapes the same way the implementation does.

#### Deliberately not done

- **No invented effort levels for `M3`.** Upstream declares no
  `effort_options` for it, so the plugin invents none: its thinking form and
  its levels are left exactly as they were.
- **No "turn thinking off" from `variants`** — see above; `variants` is not
  trustworthy on that point.
- **No translating `access_state` into the plugin's own wording.** Upstream's
  word is passed through unchanged: upstream may add another state at any
  time, and a vocabulary of the plugin's own would simply be wrong.
- **No price display.** The catalog still carries no price field (the
  conclusion in `docs/ACCOUNT-ENDPOINTS.md` stands), so the plugin does not
  say what a request cost.
- **The context window of `M3` is untouched.** `M3` and `M3.1-Flash` have a
  512k default window and a 1M ceiling; `M4` has a 400k default window and
  the same 1M ceiling. The plugin still declares the **ceiling** — declaring
  the default would report every conversation past 512k as a context
  overflow on every turn.

### 0.8.0 (2026-11-25)

> This is a **minor** release: it adds one user-visible capability (choosing
> the video model) and changes the shape of a generation failure's message.
> **No interface changes** — the `generation` block of `status` only **gains**
> fields, and the meaning of every existing key is unchanged.

#### Added

- **The video model is now a choice**: `MiniMax-H3-Max` or `MiniMax-H3`, with
  the former as the default. This is not decoration — measured 2026-11-25, a
  `Go` plan is **refused `MiniMax-H3` outright**: submission answers
  `HTTP 402`, the task ends `failed`, and `error.code` is `2068`, "your Token
  Plan tier does not include this model; upgrade to use it", while four
  `MiniMax-H3-Max` tasks all succeeded at the same moment. The panel used to
  hard-code `MiniMax-H3` into the request, so **anyone on Go pressed "Generate
  video" and it failed, every time**.
- **The video options are listed for the model that was chosen**: H3 takes
  4–15 seconds (the panel used to start at 5 and was missing 4) and offers 2K;
  H3-Max takes 5–15 seconds and stops at 768P. Both take 480P / 720P / 768P.
  Choose H3-Max and **4 seconds and 2K are no longer offered** — it refuses
  them, and an attempt that is certain to be refused is a button pressed for
  nothing.
- **720P appears only with an aspect ratio it accepts**: 720P takes `16:9` and
  `9:16` and nothing else, answering `invalid params, resolution 720P only
  supports ratio 16:9 or 9:16 (2013)` for the rest. Choosing 720P narrows the
  aspect ratios to those two.
- **The `adaptive` aspect ratio** only means something when a first frame is
  given; a text-only call is refused with `t2va … must give an explicit ratio
  and may not use adaptive`, so the panel does not list it.

#### Fixed

- **A failed task now says why, in the upstream's own words**: the task query
  carries `task.error.{code,message}`, which the plugin did not read, so a
  failure could only show a generic "generation failed". The reason is now
  passed through and shown as it arrived — including the 2068 text above. Note
  that the `code` there is the **string** `"2068"`, not a number; it is
  normalised before being classified.
- **The plan gate is classified as a plan gate**: `402` carries both "out of
  balance" and "your plan does not cover this", and classifying by
  `error.type` (which is `insufficient_balance_error` in both cases) said "out
  of balance" every time. The upstream's wording now wins — plan/upgrade words
  mean "plan", balance/exceeded words mean "quota", and only an unrecognised
  402 falls back to "plan".

#### Deliberately not done

- **H3 is not hidden from accounts that cannot use it.** The plugin has no way
  to read "which models this account may use"; hard-coding "Go cannot use H3"
  would turn into a new wrong answer the day someone upgrades. Both models are
  offered and the upstream answers — and its answer is now actually visible.
- **`2K` is not offered on H3-Max.** It is absent from the set the endpoint
  itself lists, and never watched to succeed. Better to show one option fewer
  than one that cannot work.
- **`adaptive` is not accepted quietly.** It holds only for image-to-video, and
  the panel is text-only for now; it comes back when a first-frame entry does.

### 0.7.2 (2026-11-20)

> The version is **patch**: "the model catalog stayed on the built-in list and could not say why" is fixed. No new configuration key, no interface change.

- **Fixed "the catalog was read once"**: the model catalog used to be read **only when the plugin started**. If the credential was not ready at that moment — the desktop app had not written its file yet, or the token was being renewed — the read never happened and the built-in list was served **for the whole session**, with no second attempt and no reason to show. Every status read now brings the catalog up to date in the background (with an interval, so a poll never becomes a request storm), and it recovers as soon as the credential is there.
- **The trust interval and the retry interval are now separate**: a **live** list is trusted for five minutes (the upstream rarely changes it and re-reading costs a request); a list that is **not** live may be re-read every thirty seconds — the retry used to be blocked by the trust interval as well, which amounted to never retrying.
- **The reason for a failure is no longer wiped by the very call that needed it**: the fallback is installed first and the reason written after; the other order let the call that replaced the snapshot take the reason with it.

### 0.7.1 (2026-11-15)

> The version is **patch**: two problems introduced in 0.7.0 are fixed. No new configuration key, no interface change.

- **Fixed "the credit balance disappeared"**: wiring the display switch in 0.7.0 put `useStatus()` after the component's conditional return — React tracks hooks by call order, and a hook whose count differs between renders collapses the whole component in a real React. The collapse is what made the balance vanish. The hook now runs before any conditional return. **The lesson is pinned**: one case asserts the hook-before-return structure, and the balance is verified across the three-render sequence (shown, hidden by provider, back) that used to break. The harness here is a forgiving fake React and cannot reproduce the crash itself — the structural guard is the strongest pin available, and its comment says so honestly.
- **Fixed "the diagnostics section looks wrong"**: it was a monospaced text dump, out of step with the rounded sub-cards around it. It now matches them: the same rounded box, spanning both columns, ordinary rows of label and value in the regular typeface; only the upstream's own words stay collapsed and monospaced — that is quoted evidence, not a style choice.

### 0.7.0 (2026-11-15)

> The version is **minor**: a new "Diagnostics" section and a switch for showing the balance in the composer, and a different shape for the message a failed generation shows. **No interface change**; the meaning of the existing configuration keys is unchanged.

#### Added

- **A "Diagnostics" section on the plugin page**: a read-only list of facts — the plugin version, the region, the upstream hosts, how the plugin is signed in, where the model catalog came from, which pieces of the host it found (eight of them), and **the upstream's own words about its most recent failure**. The one reason it exists is that **it can be copied into an issue as it stands**: there is no control in it that changes anything. The host's own version is **not** in it, because the host does not hand its version to a plugin — a line that had to be guessed would be worse than no line.
- **A "show the credit balance in the composer" switch**: on by default. Turning it off hides the balance in the pill and changes nothing else; it can be turned back on at any time.

#### Changed

- **A failed generation now says three things instead of one**: ① what to do (by the kind of failure); ② **that this request may already have been charged for** (when a video task was submitted and could not be read back); ③ **the upstream's own words**, collapsed, quoted rather than paraphrased.
- **Failures are classified** into `credentials` / `parameters` / `subscription` / `quota` / `rate-limited` / `upstream` / `local`, each with its own remedy. The classification reads the failure's *shape* (the HTTP status and the wording) rather than its code — a code is a number some other system chose, and the day it is renamed or withdrawn, a classifier keyed on it would quietly stop matching, while one keyed on what the failure *is* keeps working.

#### Deliberately not done

- **The session-title requests are not diverted to a lighter model.** The host sends one per new session, and it goes to the main model. Measured (2026-11-15): **our upstream catalog holds two models** (`MiniMax-M3` and `MiniMax-M3.1-Flash`, both with a 512K context, a 128K output and reasoning), there is **no lighter one**, and the catalog carries **no price field** — so there is no way to tell what diverting them would save. A change with no measured evidence behind it is not made.
- **No cooldown for the failures that spent nothing.** Only the ones where the upstream may have accepted the work, and may have charged for it, are held back; a bad parameter, a missing sign-in and a request refused locally cost nothing and may be retried at once.
- **No host version in the diagnostics.** The host does not offer its version to a plugin; that line could only be guessed.
- **No "drop the tools for this model" fallback.** Letting a model quietly lose every tool is harder to notice than an error.

#### Testing

- New: `tests/failure.spec.ts` (9), `tests/generation-cost.spec.ts` (7), `tests/failure-wording.spec.ts` (5), `tests/diagnostics.spec.ts` (6), `tests/control-layers.spec.ts` (6).
- **Mutation checks**: every fix in this release was reverted on its own to confirm the matching case turns red. All seven mutations of the classifier and all four of the cost distinction were caught. One mutation of the cost distinction **survived at first** — the case exercised the HTTP-failure branch while the mutation changed the "the answer was not JSON" one. Adding a case for that road caught it. It is exactly what "the test passed but was not proving what it claimed" looks like.
- The protocol findings moved into `docs/` (published with the package): H3 generation, the account endpoints, the credentials and the error taxonomy, each fact carrying the date it was measured.

### 0.6.9 (2026-11-13)

- **The oldest supported DSH moved from `0.2.1-rc.2` down to `0.1.6-alpha.2`.** The old floor was a conservative value, not a technical one. This release searched the host packages' published history version by version and, for every host capability the plugin uses, found the release it first appeared in.
- **The host publishes its own packages under the same version numbers as the desktop** (DSH `0.2.2-rc.1` ships `0.2.2-rc.1` packages), so "which release first had this API" can be answered straight from npm — every row of the compatibility table was read out of the source that host package version actually shipped.
- **Two things set the real floor**: the `plugins.bundle.config` slot the plugin page lives in, and the `cordis.patch` manifest patch that offers the provider in the model picker. Both begin at `0.1.6-alpha.2`. Older hosts only have the plugin manager's own `settings.plugin.item` — a card inside the settings section, on a keyed slot — which is not a plugin page.
- **Older hosts are not useless, they give up one thing at a time** (the README has the full table): from `0.1.3-alpha.2` the models, the credit pill, the generate entry in the composer and a picture reaching the conversation all work, only the plugin page is missing; from `0.1.2-alpha.2` a picture reaches the conversation too, only the draft channel is missing. A host that does not know a manifest field ignores it (the manifest is not validated strictly), so an old host does not refuse the plugin over `cordis.patch` — it merely has no effect.
- The peer dependency floors for the host packages moved to `>=0.1.6-alpha.2` as well, so an older host's own versions satisfy the range. **The lockfile resolves to `0.1.6-alpha.2`** — so every release compiles, builds and runs the whole suite against that oldest host, and the floor is verified on every release.
- The README gained a "Compatibility: the oldest DSH this works on" section (in both languages), with the evidence table and the degradation ladder.

### 0.6.8 (2026-11-13)


- **The plan tier moved into the Plan box**: the tier and the day it ends used to be a row of their own below the two boxes, stretched into a band of empty space. The tier is now the Plan box's headline line, wearing **the balance's own big-number size and height** (20px), and the day it ends stays the small text it was, on the right and on the tier's baseline; the box itself is named "Plan" rather than "Plan allowance".
- **The grid has no hole any more**: the tier row no longer occupies a grid cell, so the check-in and the expiring grants now sit side by side in the second row and both columns are filled — the empty band under the left column and the hole at the bottom right are gone together. The Plan box did not grow by a row either: the tier line takes the place of the invisible number that used to hold the row height open.
- The tier is still **the value the upstream sends** (`token_plan_tier`), not a fixed label: another plan shows its own name, and only an answer without that field falls back to "M Plan subscription".


- **Fixed "Could not send it to the conversation": the session method was never bound.** Before this release the composer's **Generate an image** entry failed *every* time, reporting "Could not send it to the conversation; generate on the plugin page and download it instead." The plugin took `session.prompt` off the session object and then called it as a standalone function:

  ```ts
  const send = binding?.session?.prompt
  return typeof send === 'function' ? { prompt: send } : undefined
  ```

  The host's own `Session.prompt` reaches the gateway **through `this.remote`**:

  ```ts
  result = await this.remote.session.prompt({ ... })
  ```

  Once the method is taken off the object, `this` no longer points at the session but at the `{ prompt: send }` wrapper, so `this.remote` is `undefined` and the call throws `undefined is not an object (evaluating 'this.remote.session')`. The method is now bound back to its session (`beginSubmission` for the same reason), and the picture actually goes out.

  Worth noting: the draft channel in the same file has always written `create.bind(conversation)` — only the send path missed it. And because the send path is tried first, the draft path never runs, so that correct binding could not rescue it.

- **A sent picture now shows up in the conversation.** The plugin used to invent its own `requestId` (`minimax-h3-${Date.now()}`) and hand it to `prompt()`: the model received the picture, but the **conversation showed no such message** — the host wants a local submission echo registered with `beginSubmission()` first, and the prompt to carry the identity that registration mints. The dock now does what the host's own composer does, and the picture arrives as part of that turn.

- **A refusal is no longer read as a success.** A refused prompt resolves with `{ ok: false }` rather than throwing, and the plugin used to treat that as success and clear the note, leaving nothing on screen. The outcome is now read, and a refusal says so.

- **Three new regression cases.** The mock in `tests/generate-dock.spec.ts` used to be an **arrow function that never reads `this`**, so whether the method was bound could not be observed — while the real host reads `this.remote`, and that is exactly the difference. The new cases make the mock read `this.remote` the way the host does, and pin three things: the call keeps the session as its receiver, the prompt carries the identity `beginSubmission` minted, and a refusal is reported. **Revert the fix and they fail at once.**


### 0.6.7 (2026-11-12)

- **Merged PR [#5](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/5) by [azsora](https://github.com/azsora)**:
  - **The remaining percent the documented quota endpoint sends is read too**. Once a plan is held, the upstream renamed the window field from the share *used* (`"19%"`) to the share *remaining* (`90`); 0.6.5 already reads both shapes. This PR closes the other gap — when the documented endpoint answers **200 but carries a shape that cannot be read**, the older path is tried too, not only when the request throws.
  - **The surfaces are reworked**: the pill detail and the plugin page card are now rounded sub-cards (balance, limit windows, check-in and expiring grants each in their own), and the generation panel wears the same shell.
  - **Why there are no windows is now named**: instead of one "unavailable", each state is told apart — **not signed in / the sign-in expired / no subscription / the read failed** — and a failed read shows the upstream's own words. That is the part a free account needs most.
  - **"Expiring soon" now covers three days**, and the count and the wording agree (the upstream's lots expire day by day over thirty-odd days; the window is a display choice, not an upstream fact).
- Together with the window fix in 0.6.5, a subscribed account now sees both its five-hour window and its weekly window read correctly.

### 0.6.6 (2026-11-12)

- **The README gained a "Feedback and contributions" section**: an email address (1628451685@qq.com), issues and pull requests, and a note that reports from **free accounts** are the ones most wanted — a subscribed account can read the limit windows and the plan tier, so some problems only show up on a free account and I may not be able to reproduce them here. It also lists what is worth including in a report, and invites a PR for anyone who fixes it themselves.

### 0.6.5 (2026-11-12)

- **Fixed "the limit windows never showed up"**: once a plan is held, the upstream changed the quota endpoint's **field names and its meaning** — from the share *used* (the string `"19%"`) to the share *remaining* (the number `90`). The plugin still read the old names, so the windows either could not be read at all or read as the opposite. Both shapes are accepted now, and what leaves the plugin is always the share *used*: 92% remaining is 8% used. The window length is still derived from the answer's own edges (measured: five hours and seven days) rather than assumed.
- **Added the plan to the card**: the membership answer now names the tier and the day it ends (`token_plan_tier`, `token_plan_expires_at`), and the plugin shows one more line in the pill detail and on the plugin page — "Go · until 2026-12-11". It comes from the same answer as the balance, so it costs no extra request.
- **An account without a plan sees exactly what it saw before**: the plan fields are simply absent there, so the plugin shows nothing about a plan; the windows are still absent, and the card still says "No M Plan subscription (credits only), so there are no usage windows". The new `tests/free-account.spec.ts` pins that whole path for a free account (balance, plan, windows), and `tests/plan.spec.ts` covers the new field shape, the old one and the free account.

### 0.6.4 (2026-11-11)

- **Fixed "the self-check report never appeared"**: the previous version put the self-check in the client half (the card reports what the host offered), but **the server half was never landed** — the status document had no field to carry the report and no route to receive it, so the card reported into nowhere. It is complete now: the report is received by the plugin's own route and appears in the status document as `capability`.
- The episode also exposed a process problem: a few anchors in the patch script missed, and its output was covered by another script in the same command, so a partial application was read as a complete one. **Every patch is now checked individually**, and an end-to-end check was added: the report counts as working only once it has travelled from the card through the route and back into the status document.
- The route-count cases were brought up to date (the host now mounts four routes: status, action, capability, generation).

### 0.6.3 (2026-11-11)

- **"Could not send it to the conversation" now names the missing piece**: delivering a picture needs several pieces of the host — the session identifier, the sessions service, the session binding, a way to send or to hold a draft, and the input box's attachment channel — and they arrive in different ways. There used to be one blanket failure message; each absence now has its own: the host named no session / offers no sessions service / this session is not reachable / it cannot send / it cannot hold drafts / the input box takes no attachments.
- **The plugin checks itself and reports**: the card tells the plugin's own route what the host actually offered when it mounts, so the status document carries that report — working on a failure no longer depends only on the sentence on the screen.
- Also fixed a real defect the tests caught at once: the report referred to the session identifier before it was defined, and the host fires effects early, so the script broke.
- `tests/generate-dock.spec.ts` grows to 8 cases, covering the report's content and the wording when no session is named.

### 0.6.2 (2026-11-11)

- **Fixed "could not send it to the conversation"**: the previous version looked for the session among the slot's props, but the host hands the session to the slot's **injection callback** (the slot is session-scoped), so the identifier was always missing and the picture had nowhere to go. The session is now taken the way the host gives it.
- **One more way to deliver**: when the host offers no session face to send with, the plugin falls back to the input box's own attachment channel — the very road a picture dragged in by hand takes, so it appears in the input box and you press send.
- The picture's arrival is the feedback, so nothing is left on screen and the composer stays clean.
- `tests/generate-dock.spec.ts` rewritten to drive the plugin **the way the host does** (6 cases): the session identifier arrives through the injection, the picture travels as `{type:"image", mediaType, data}` with the prompt, the fallback into the input box when there is no way to send, and the message shown when neither is there.

### 0.6.1 (2026-11-11)

- **A generated picture can now go straight into the conversation**: the composer tool row gained a **Generate an image** entry. Write a prompt, press generate, and the picture is sent as part of this turn — through the host's own road (`ctx.sessions.binding(id).session.prompt(content, mode, signal, requestId)`, the very call the send button makes), so the host validates it, commits it as a durable attachment and treats it as an ordinary message.
- A host that exposes no session face gets a plain "could not send it to the conversation" instead of a silent failure, and the plugin page's panel keeps working regardless.
- Added `tests/generate-dock.spec.ts` (4 cases) pinning: the entry is registered in the tool row, it declares the `sessions` service, the picture travels as `{type:"image", mediaType, data}` (raw base64, no data-url prefix) together with the prompt, and the message shown when there is no session to send to. All 252 cases pass.

### 0.6.0 (2026-11-11)

- **Added H3 image and video generation**: the plugin page gained a **Generate** panel that drives MiniMax's `MiniMax-H3-Image` (text to image) and `MiniMax-H3` (video) directly. It goes through the endpoints the open platform's documentation gives (`POST /v1/images/generations`, `POST /v2/video_generation` plus polling `/v2/query/video_generation/{id}`), and **no key has to be configured**: the generation endpoints want the account's own open-platform key, and the plugin gets it by asking `token_plan_credit` with the OAuth bearer — the endpoint it already reads for the balance.
- **Generated pictures are committed to DSH's own attachment store** (`ctx.attachments`), so they live in DSH's storage rather than only in a browser tab.
- The choices (aspect ratio, area, length, resolution) are published by the server, and they are the ones the upstream really serves.
- **Measured** (2026-11-10): a picture in 8.5 s, 1184×880 JPEG / 395 KB / 6401 tokens; a 5 s 768P video whose task reached `succeeded` after 90 s, 162745 tokens. The generation endpoints take only the API key and refuse the OAuth bearer (`1004 login fail`) — every step of that chain is pinned by tests (new `tests/generation.spec.ts`, 12 cases).
- **The differences from the desktop app, stated plainly**: H3 **cannot appear in the model picker like an ordinary model** (the host's `ctx.llm` has a single chat-adapter registration point, and the model descriptor has no output-modality field), and **video has no carrier in DSH at all** (not one video-related declaration across the four packages). A picture can reach a conversation, but the attachment entry point is a browser upload with no library to pick from, so it still has to travel as part of the next prompt — that last hop is planned for the next release.

### 0.5.10 (2026-11-10)

- **Removed the `awesome-dsh-plugin-submission/` directory**: the listings are no longer maintained, the draft entry in it was merged into the official registry long ago, and the rules it described are spelled out in the upstream `contributing.md`. Keeping it only suggests it is still needed. The README's mention of it is gone as well — where the changelog mentions the directory, the text stays but the link does not, so no dead link is left behind.

### 0.5.9 (2026-11-10)

- **README**: every reference to a repository that no longer exists (it now answers 404) is gone — the inspiration section, the sibling-plugin table and its section, and the acknowledgements. The practice it established and the sibling projects that followed it are still described, and every repository link left in the README was checked to be alive.
- **README**: the marketplace section now states the situation as it stands — all twelve listing pull requests are closed, the forks opened for them are cleaned up, those directories are not being worked on, and distribution runs through npm and this repository's releases. The two registries that still carry an entry (the official registry and dshbase) are still listed. The npm package ships the README, so this change needs a release to reach the package page.

### 0.5.8 (2026-11-10)

- **Fixed "M3's reasoning could not be turned off"**: the plugin used to declare "reasoning cannot be disabled" for *every* reasoning model, on the grounds that the gateway refuses `thinking: {type: "disabled"}` with `400 ... requires adaptive thinking`. That refusal only holds for a `forced_on` model: the upstream catalog states `thinking_config.mode` per model, and `MiniMax-M3` is `switchable` (measured: the disabled form is accepted, 200) while `MiniMax-M3.1-Flash` is `forced_on` (measured: 400). Each model is now handled as upstream describes it: **M3's reasoning levels now include "off"**, and picking it really does stop the reasoning — fewer tokens, lower latency. M3.1-Flash is unchanged and the option still does not appear.
  Upstream's `effort_options` (six levels for M3.1-Flash: default/low/medium/high/xhigh/max) are parsed and recorded but **not wired**: pi-ai's level mapping still dispatches the budget form, and reaching those six levels would switch the whole request shape, which this change does not do.
- **New "account usage profile"**: reads the open platform's `GET /backend/account/token_plan/usage_summary` (a constant this plugin had defined and never used). The card shows the consecutive days of use, the active days in the window, the tokens consumed in it, the usage ranking and the busiest day. It describes the *account*'s history, which is a different thing from the token count the pill reports for this host.
- **Says why there are no limit windows**: an account without an M Plan subscription gets `2062 no active token plan subscription` from upstream (already recognised in 0.5.7). The card now states that outright instead of leaving the reader to assume a failed read.
- **Endpoint survey**: every one of the twenty account-domain endpoints the desktop app calls each day was mapped — **nineteen of them are readable with the OAuth bearer and need no subscription at all**. What a subscription buys is not more endpoints but two things: the limit windows and a larger allowance.
- Added `tests/usage-profile.spec.ts` (16 cases) plus reasoning-mode cases in `tests/catalog.spec.ts` / `tests/adapter.spec.ts`. All 236 cases pass.

### 0.5.7 (2026-11-10)

- **The quota readout now uses the open platform's documented endpoint**: the plugin read `/backend/account/token_plan/remains_percent`, and that path now answers every account with an empty `success` — it no longer even carries a `model_remains` field — so the readout showed nothing for anyone and said nothing about why. It now reads `GET /v1/token_plan/remains`, the endpoint the open platform's own M Plan documentation names. That endpoint asks for the **open platform's API key** rather than the OAuth bearer; the key comes from the `token_plan_credit` response and is remembered between reads.
- **"No subscription" is no longer reported as a failed read**: upstream answers an account without an M Plan subscription with `2062 no active token plan subscription` — credit packages carry no rolling windows of their own. The plugin now reports that as what it is. The balance, the check-in and the model calls are untouched by it.
- The older path is kept as a **fallback**: an account whose open platform hands out no key still gets whatever the old path can give.
- Fixed a misfire that came with it: the quota endpoint is asked with the open platform's plan key, so a 401 there means the *key* is wrong, not that the person's credential was revoked. It used to feed the "was this credential revoked" check, which could sign someone out over a bad key. That check now reads only the account-domain endpoints (membership and credit ledger).
- Added `tests/quota-endpoint.spec.ts` (13 cases) pinning: how the plan key is obtained, the documented endpoint being asked with the key rather than the OAuth bearer, `2062` counted as "no subscription" rather than an error, the fallback to the older path when there is no key, and the key being fetched once. All 209 cases pass.

### 0.5.6 (2026-11-09)

- **Fixed "every model request fails while credits and check-in still work"**: the two features read two different credential files. The model gateway only knew the plugin's own sign-in and the **legacy JWT** an older desktop app left behind (`local-runtime.auth.json`), while current installs store an OAuth grant instead (`auth/prod/<region>/mcode-public/auth.json`, an `mmoat_` token). Once the legacy JWT expired, the gateway answered every request with `401 auth failed` — and because credits read the OAuth file, the card showed a healthy balance beside a dead model. The gateway now tries, in order: the plugin's own sign-in → **the desktop app's OAuth grant** → the legacy JWT, taking the first that works.
- **Fixed a revoked token never prompting a new sign-in**: revocation does not change the locally recorded expiry, and the refresh check **looked only at that expiry**, so a dead token was used forever, every request answered `401`, and the card kept claiming a sign-in with no way back. An account endpoint answering `401` now forces one refresh; when the refresh itself is refused (`400`/`401`/`invalid_grant`, or a credential that carries no refresh token) the credential is deleted, the cached views of the account are dropped, and the card asks for a new sign-in. **A network error or a `5xx` is not a revocation** — a bad minute upstream must not sign anyone out.
- **Fixed the status card reporting a working machine as expired**: the card's sign-in state read only the legacy JWT, so it said `expired` even when the gateway worked. It now describes **the credential the gateway will actually use**, and adds `credential-revoked` / `credential-expired` hints that point at the card's own sign-in button instead of "sign in to the desktop app and restart DSH".
- Added `tests/revoked-credential.spec.ts` (6 cases) pinning: the credential is dropped and the card goes signed-out after a `401`, a refusal yields a "sign in again" remedy, a `503` leaves the credential alone, a plugin-only sign-in reports as signed-in, the OAuth grant wins over the legacy JWT, and the status document never leaks a token. All 193 cases pass.

### 0.5.5 (2026-11-06)

- **New "rate-limit windows" readout**: reads the open platform's `GET /backend/account/token_plan/remains_percent` (found in the desktop app's own traffic, likewise undocumented) and shows the plan's **5-hour window** and **weekly window** with used percentages and a reset countdown. Window lengths are derived from the response's own edges, never hard-coded.
- The endpoint belongs to the account domain and **accepts only the OAuth token** (desktop app or plugin sign-in); a JWT answers `1016 invalid api key`. The read rides the credits poller with independent failure handling.
- Shown in the pill detail and the plugin page card; `tests/rate-limit.spec.ts` pins parsing, URL, failure handling and the polling wiring.
### 0.5.4 (2026-10-29)

- **Fixed long conversations being reported as context overflow**: upstream's `limit.context` (512,000) is the *default* window and the billing tier boundary, while the ceiling the gateway enforces is the 1,000,000 in `context_window_options`. Declaring 512,000 meant that once a conversation crossed that line, *every* turn was reported as `pi-ai detected context overflow` — even though the model answered normally and the reply was discarded. The window is now declared as the ceiling the gateway actually enforces.
- The built-in fallback roster (used when the catalog cannot be fetched) now declares 1,000,000 as well.
- Four new cases pin the window parsing: the largest of `context_window_options` wins, upstream's `limit.context` is the fallback, a malformed option list is ignored, and the fallback roster does not claim 512k.

### 0.5.3 (2026-10-25)

- **Fixed image input**: an upload used to fail every time — `pi-ai image input requires the durable attachment service` (`UNSUPPORTED_CONTENT`). The catalog always declared `image` among a model's input modalities, but the plugin built its `PiAiAdapter` without `resolveAttachments` or `resolveImageAccess`, so pi-ai had no way to turn a durable attachment reference into request bytes and refused the call before it reached the gateway. The plugin now reads the host's `attachments` service on demand and maps an attachment's host path into the current execution world with `fs.processPathFromHostPath`; a host that offers no attachment service gets `undefined` for both hooks, and text-only calls are unchanged.
- New `tests/image-input.spec.ts` pins how both hooks resolve, the path mapping, and the "no attachment service still loads" case; `peerDependencies` gains `@deepseek-ai/dsh-attachment`.
- Measured against the live gateway: a 2×2 PNG sent to `M3.1-Flash` came back answered correctly (`inputTokens: 316`).

### 0.5.2 (2026-10-21)

- **An icon for the plugin page**: a new `icon.svg` (48×48, under 800 bytes) ships with the package, declared as `"icon": "./icon.svg"` in `package.json`. The host reads it as a data URL and draws it on the plugin page instead of the default placeholder.
- **Chinese and English title and introduction**: new `locale/en.json` and `locale/zh.json` (the host reads the language files in the package root's `locale/` directory, with the English file as the anchor). The plugin page used to show the package name `dsh-connect-minimaxcode` and the mixed-language description from package.json; the title is now `DSH Connect MiniMax Code` and the introduction comes in both languages.
- **The interface follows the host's language**: neither the composer nor the plugin-page slot carries a translator in its standard props, so the copy always came from the built-in Chinese fallback — Chinese labels even in an English host. The bound locale is now injected into both slots, so an English host shows English.
- `exports` gains `./locale/*` (the host resolves the language files through it) and `files` gains `locale` and `icon.svg`.

### 0.5.1 (2026-10-20)

- **The balance follows the selected model**: moved from the dock below the input box to the **composer tool row beside the model picker**, gated by the host's `modelSelection` projection — the readout is drawn **only while a `minimaxcode` model is selected**, and selecting another connector's model (workbuddy, for instance) hides it entirely, polling included (following `dsh-connect-trae`).
- **`engines.dsh` narrowed to `>=0.2.1-rc.2 <0.3.0-0`**: only the tier actually tested is claimed; the previous `>=0.1.7-rc.1` reached too far.

### 0.5.0 (2026-10-20)

- **Added "sign in on your own"**: the plugin can sign in to MiniMax Code with the OAuth device code flow, so it no longer depends on the desktop app being installed and signed in. You confirm in your own browser, the plugin never sees a password, and the credential lives in the plugin's own file rather than the client's directory.
- **Added "daily check-in"**: reads the upstream seven-day cycle (400/400/400/1000/400/400/1000 = 4000 credits per round), shows the day's state and the expiring grants, and offers a manual "Claim" and a "Claim daily on its own" switch that is **off by default**.
- **Corrected by measurement**: the `mmoat_` token works against **both** the model gateway and the account endpoints (the previous documentation said the OAuth token was refused by the gateway — that was wrong), so one sign-in covers models, credits and the check-in.
- The plugin now mounts two routes: the status route the card reads, and a POST route for the actions (claim, sign-in, the setting), which is **loopback-only**.

### 0.4.2 (2026-10-19)

- **Discoverability**: the npm description is now bilingual, the keywords were completed (`dsh`, `credits`, `usage`, …), and the repository description and topics were updated to match.
- Added `awesome-dsh-plugin-submission/` to the repository: the market entry draft and the rules it has to follow.
- Added an English README ([README.en.md](README.en.md)).

### 0.4.1 (2026-10-19)

- **Fixed the ledger paging parameter**: the endpoint **accepts** `page` and then **ignores** it; the parameter it actually reads is `page_number`. An account with more than a hundred lots used to collect the same page over and over.
- **Corrected the expiry rule**: "29 days after the grant" was an artifact of reading a UTC grant time against a UTC expiry time. The real rule is **thirty calendar days after the day it was granted** (at midnight in the account's own timezone). Some lots run a full year, so the expiry is always read from the response's `expire_at_ms`.
- Two statements were corrected as well: expiry does **not** zero a lot's `remaining_amount` (it can leave a small negative residue) — it excludes the expired lot from the balance instead; and the ledger total equals the balance digit for digit while the account is idle, so a difference between two samples is real consumption in between.

### 0.4.0 (2026-10-19)

- **Added "credits about to expire"**: credits are granted one lot at a time and each lot expires on its own (thirty calendar days after the day it was granted). The plugin reads the credit ledger `GET /minimax-cloud/api/v1/credit/details` and shows, in the **plugin page** and in the pill, the credits expiring within 7 days and within 30 days, the nearest expiry date, and a list of expiring lots.
- **Only lots that still have a balance are counted**, so that lots which are "used up but about to expire" are not counted as a loss.
- **Plugin page card**: a new card under "Settings → Plugins → DSH Connect MiniMax Code" (balance, granted/purchased split, expiry distribution, expiring lots, consumption on this machine and equivalent cost); the list itself shows a one-line summary.
- **The pill and the card share one state store and one poller**, so multiple interfaces do not request the account API repeatedly.

### 0.3.0 (2026-10-19)

- **Added the credit balance display**: the pill under the composer input box shows the remaining MiniMax Code credits (granted/purchased split); expanding it shows the consumption between two reads, the tokens accumulated on this machine, and the equivalent cost converted at the official price list.
- **Added usage metering**: the `usage` of every request is taken from the upstream response itself, accumulated locally and converted into money.
- **Located the account API**: found the `POST /matrix/api/v1/commerce/get_membership_info` the desktop app really calls every day, and **overturned the 0.2.x conclusion that the quota could not be displayed** — the reason is at the end of "Credit balance and usage".
- **Adjusted the token strategy**: the model gateway uses the JWT, the account API uses the desktop app's OAuth token; when the latter expires, the plugin refreshes it with the refresh token the app already stored and writes it back in the client's original format, which leaves the desktop app's login state intact.
- **First release with a browser-side plugin**: adds `lib/client.js` (a classic script) that registers a single composer dock pill. **A DSH restart is required after the upgrade**.

### 0.2.3 (2026-10-19)

- **Synced with upstream model changes**: MiniMax retired the two older models `M2.7` and `M2.7-highspeed`; the test model that had been rolling out anonymously (codename "space bunny" / 太空兔) was released as **`M3.1-Flash`**. The current live upstream catalog is `M3` and `M3.1-Flash`.
- The built-in fallback list and the documentation were updated accordingly. **Signed-in users see the model change without updating the plugin** (the list comes from the live upstream catalog); this release only brings the signed-out fallback, the tests and the docs in line with upstream.

For earlier versions, see [GitHub Releases](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/releases) and the [npm version list](https://www.npmjs.com/package/dsh-connect-minimaxcode?activeTab=versions).

</details>

## Marketplace listing and presentation

The plugin ships an installable `dsh.bundle` manifest and is published to npm — **npm is the installation path**:

```bash
dsh plugin --profile desktop add dsh-connect-minimaxcode
```

The directory of the community plugin marketplace (`dshmarket`) is generated from the [Awesome DSH Plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) registry, and this plugin's entry is in it ([#8110](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/8110) listed, [#8380](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/8380) refreshed), so it also shows up in the DSH plugin centre.

**Other directories**: entries were submitted to several awesome lists as well, but those projects see little maintenance; the entries and the forks opened for them have been cleaned up and are **no longer maintained**. Distribution runs through npm and this repository's Releases.

| Channel | State |
|---|---|
| [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) (the registry behind `dshmarket`) | Listed |
| [dshbase](https://github.com/ylwl1997/dshbase) | Listed (automatic scan) |
| Other awesome lists | No longer maintained; entries and forks cleaned up |

Marketplace screenshots are declared, per the current convention, by the **`screenshots.json` in the plugin's own repository root** (the registry's `data/screenshots.json` is a fallback from the old convention, and no new keys are added there). This repository **does not ship screenshots yet**, so the file does not exist; once there are some, put `screenshots.json` in the repository root (an array of relative image paths) and the marketplace card will pick them up.

> **Since 0.5.1 the readout lives in the composer tool row (beside the model picker) and is gated by the host's `modelSelection` projection**: the balance belongs to the provider the next request will actually use, so it sits where that selection is made — and it hides entirely, polling included, when another connector's model (dsh-connect-workbuddy, for example) is selected. This follows `dsh-connect-trae`, whose `ComposerPointsGate` returns null for every provider but its own.
>
> The tool row is a shared slot and can in principle be crowded out (a sibling plugin lost a reading this way in `workbuddy` issue #62; trae's answer is a second seat). **This plugin registers the tool-row seat only**; the ambient dock is a proven fallback should crowding ever occur.

## Uninstall

```bash
dsh plugin --profile desktop remove dsh-connect-minimaxcode
```

## Development

```bash
pnpm install
pnpm test        # unit tests + host integration tests
pnpm typecheck   # type check
pnpm build       # build
```

The build depends on `@earendil-works/pi-ai`, which must resolve to the same version as the host's `dsh-llm-pi-ai` (currently `0.85.x`), otherwise the types are incompatible.

The UI half (`src/client.ts`) is compiled separately by `tsconfig.client.json` into a **classic script** (`lib/client.js`): the host loads the client bundle with a `<script>` tag, and an ESM output would break Web startup outright (`Cannot use import statement outside a module`), so there is deliberately no bundler here and no bundled React — React comes from the host's browser module table.

**`lib/` is build output that is tracked in version control**, not a generated artifact. This is deliberate: a git-source install gets the repository content as it is, and without `lib/` pnpm decides the package "needs to be built" and triggers `prepare`, which is then blocked by the build-script allowlist. After changing the source, rebuild and commit:

```bash
pnpm build && git add lib
```

## Similar plugins

These plugins follow the same idea — **reuse the login state your local desktop app already has and bring the model into DSH** — with no separate API key to configure. They were written independently by different authors and are not affiliated with this project.

| Plugin | Data source | Daily check-in for free quota | Quota / usage display |
|---|---|---|---|
| **dsh-connect-trae** | Trae (China + international) | ✅ China region | ✅ Work / general credit overview |
| **dsh-qoder-connect** | Qoder (China + international, PAT) | ✅ 100 Credits per day | ✅ Sidebar quota card + breakdown |
| **dsh-llm-codebuddy** | CodeBuddy (Tencent, browser sign-in) | — | ✅ Sidebar quota bar |

> Each plugin's check-in rules, quota basis and limitations are defined by its own documentation. The readings above come from the same machine and only represent the state at that time; they are not a promise.

### [dsh-connect-trae](https://github.com/dingminhua/dsh-connect-trae)

Connects a locally signed-in Trae to DSH; the China and international versions can be used at the same time. The China version supports a daily check-in to claim credits, and provides a read-only overview of Work / general credits. Note that Trae's check-in is limited to "once per device per day".

```bash
dsh plugin --profile desktop add dsh-connect-trae
```

### [dsh-qoder-connect](https://github.com/masknull/dsh-qoder-connect)

Connects Qoder through a personal access token (PAT), with independent configuration for the two regions. It signs in automatically every day to claim 100 Credits of compute quota, the check-in time can be customized (10:00 by default, UTC+8), and it makes up for a missed check-in on startup; it also shows the quota in the sidebar with a per-package breakdown.

```bash
dsh plugin --profile desktop add dsh-qoder-connect
```

### [dsh-llm-codebuddy](https://github.com/shatyuka/dsh-llm-codebuddy)

Connects Tencent CodeBuddy to DSH: sign in once in the browser (no API key needed). The China site and the international site are **billed separately** — the accounts do not overlap, you pick the site at sign-in, and every later request goes to the host that issued the credential. The model list comes from CodeBuddy itself, so models added or removed on the server show up automatically; it also ships a sidebar quota bar and its own web-search / web-fetch providers.

```bash
dsh plugin --profile web add @shatyuka/dsh-llm-codebuddy
```

## Feedback and contributions

If something does not work, or is awkward to use, please reach me in whichever way suits you — **I read all of them**:

- **Email**: <1628451685@qq.com>
- **Open an issue**: <https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues>
- **Fix it and send a PR**: <https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pulls>

**Reports from free accounts are the ones I most want.**

A subscribed account can read more of the upstream (the limit windows, the plan tier and its expiry), so some problems only ever show up on a **free** account and I may not be able to reproduce them here — and the same is true in the other direction. If the free version fails to **connect**, reads nothing, or behaves differently than you expect, that is exactly the half I cannot see on my own, and hearing about it helps far more than a reproduction from a subscribed account.

When you report something, these save a round trip:

- the DSH version and the plugin version
- the full error text (not just "it failed")
- what you did to get there, and what the plugin page showed
- if it is about your account, the status the plugin page reported

Fixing it yourself is even better — just open the PR. The format does not matter much; a commit message and a comment that say what changed and why is enough.

## Contributors

Every entry below points at a concrete issue or pull request: **who** raised it, what it was about, and which version **tried** to fix it. Fixed ones carry a version number; the ones that are not fixed yet are marked "**still open**" — those issues are open too, so please keep the ideas coming, or open a PR and fix it yourself. The last four entries point at a **separate project of the same author** whose ideas this plugin took over.

- **[eghrhegpe](https://github.com/eghrhegpe)** — the plugin-page icon and Chinese/English copy ([#1](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/1), 0.5.2 on); and the report that the plugin never told the MiniMax models that they can see images ([#2](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/2)): every model in the catalog that declares the `image` input modality (M4 / M3 / M3.1-Flash) now accepts images.
- **[qzz19970504](https://github.com/qzz19970504)** — found and fixed the wiring gap that made every image upload fail ([#3](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/3)): the catalog declared the `image` modality, but the adapter never connected the host's durable attachment service, so pi-ai refused image requests before they were sent. 0.5.3.
- **[lulunick](https://github.com/lulunick)** — found the real reason the "Generate an image" entry failed **every** time: the plugin took `session.prompt` off the session object and called it as a standalone function, so `this` pointed at the wrapper instead of the session — and the host's own `Session.prompt` reaches the gateway through `this.remote`, which made the call throw `undefined is not an object`. With the methods bound back to their session the picture actually goes out; he also added the local submission echo the host asks for (`beginSubmission()`) ([#7](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/7)). 0.6.8.
- **[azsora](https://github.com/azsora)** — three changes: wired the plan's 5-hour and weekly usage windows into the credit pill and the plugin page, deriving the window length from the response's own edges rather than hard-coding it ([#4](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/4), 0.5.5); found that the official quota endpoint had renamed its window field and inverted its meaning, and closed the gap where a 200 with an unreadable shape never reached the older path ([#5](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/5), 0.6.7); moved the plan tier into the Plan box as its headline line and left no hole in the grid ([#6](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/6), 0.6.8).
- **[brokenstring777](https://github.com/brokenstring777)** — two changes: made the H3 picture models actually show up in the host's model picker and added the aspect-ratio / resolution pill in the composer ([#8](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/8), 0.8.0); fixed the crash that unmounted the plugin page and brought the sidebar console ([#9](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/9), 0.12.0).
- **[zhaov2012](https://github.com/zhaov2012)** — reported "the check-in feature is gone after the update" ([#10](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/10)): from 0.11.0 on, the plugin page was unmounted by React on the render where the data arrives, and the check-in card went with it — it looked like a removed feature, but it was a hook-order crash. 0.12.0. **Also**: three things from his other project, [dsh-minimax-connect](https://github.com/zhaov2012/dsh-minimax-connect) (author abner), were taken over — picking the account with the most credits left once a day, keeping a balance with the account it was read for, and telling a permanent renewal failure from a temporary one by the OAuth error code. 0.26.0.
- **[coldwinter2](https://github.com/coldwinter2)** — reported `cannot get property "layout" without inject` ([#11](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/11)): the interface half never mounted, so the credit pill, the picture entry and the check-in card disappeared while the host half kept working. Reading optional services through the service reader fixed it. 0.12.1.
- **[xiangyu0](https://github.com/xiangyu0)** — asked for several accounts, an account pool that rotates, and a check-in per account ([#13](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/13)): it became the optional account pool — switch by hand, check in per account, and the switch follows every entry point. 0.16.0.
- **[gabrielzumbi789-wq](https://github.com/gabrielzumbi789-wq)** — asked about the account and terms wording for reusing the desktop login state ([#16](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/16)): the "Important notice" in this README and the risk hint on the plugin page now say it in those words.
- **[lqyiwwx](https://github.com/lqyiwwx)** — reported "the minimax check-in feature stopped working" ([#17](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/17)). From 0.18.0 on the check-in says what the answer actually says: a failure, "already signed in today" and the upstream cycle refusing this sign-in are three different messages, instead of one cheerful success. **Still open**: the issue is open too.
- **[ThomasOscar](https://github.com/ThomasOscar)** — pointed out that an unsigned claim pays out nothing and that nothing triggers the check-in in the background ([#18](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/18)). 0.19.0 keeps "the endpoint said it was signed in" apart from "the credit detail confirms it landed", so an old record no longer blocks today's sign-in; 0.20.0 signs the request the way the desktop app does, trusts the credit detail, and gives the check-in its own background clock. **Still open**: the issue is open too.
- **[suizhuchen](https://github.com/suizhuchen)** — made the plugin's own state file survive a target that Windows holds ([#19](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/19)): a fixed temporary name plus rename fails when two writers share the file or when the target is busy, and it is now handled recoverably. 0.20.0.
- **[henrya2](https://github.com/henrya2)** — reported "cannot use the M Plan's web_search" ([#22](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/22)): 0.22.0 plugs in MiniMax's own web search and web fetch, and both providers can be picked in the host.
- **[SpaceRelay](https://github.com/SpaceRelay)** — six changes: **serialising** credential renewal and ignoring stale authentication failures ([#20](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/20) / [#21](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/21), 0.20.0 — the root cause of "the balance does not update and every model call fails"); making the credit pill follow the provider that is **actually in effect** ([#23](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/23) / [#25](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/25), 0.20.0); making the sidebar console **switch off completely**, icon and panel together and no empty slot left behind ([#26](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/26) / [#28](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/28), 0.22.0); giving the composer's generation entry both a picture and a video mode ([#27](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/27), 0.22.0); caching the display choices locally while the composer's entry follows the channel the session really uses ([#29](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/29), two of those points landed in 0.23.0); and covering the display choices with a full set of edge-case tests ([#30](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/pull/30), 0.23.2 — the save queue, each surface taking effect at once and rolling back, and the release of both sidebar registrations), plus the report that "status reads that land out of order put an older answer back" ([#31](https://github.com/JeffTsuiCUG/dsh-connect-minimaxcode/issues/31), fixed in 0.23.2: only the most recently started read may land).
- **[andyfan1094](https://github.com/andyfan1094)** — his [dsh-minimax-usage-pro](https://github.com/andyfan1094/dsh-minimax-usage-pro) puts the usage in the settings page and reads it through the host's own routes, so the interface follows the host's style; 0.27.0 borrowed that direction: the usage view is painted with the host's own accent, so the colours follow the host.
- **[LaoYueHanNi](https://github.com/LaoYueHanNi)** — his [dsh-token-usage](https://github.com/LaoYueHanNi/dsh-token-usage) turns usage into trend charts, a per-model price breakdown and a quota display; 0.27.0 borrowed that direction: the figures became a row of numbers with a comparison against the seven days before.
- **[liumin1128](https://github.com/liumin1128)** — his [dsh-minimax-usage](https://github.com/liumin1128/dsh-minimax-usage) draws the usage as two concentric rings beside the model picker, visible at a glance; 0.27.0 borrowed that direction: the usage is something you see every day, not a figure buried in one card.
- **[pan17](https://github.com/pan17)** — his [dsh-minimax-usage](https://github.com/pan17/dsh-minimax-usage) shows the usage in a floating bubble; 0.27.0 borrowed that direction: the usage became a picture whose shape can be read at a glance instead of a line of numbers.
- Plugin author: **[JeffTsuiCUG](https://github.com/JeffTsuiCUG)**

## Acknowledgements

- **[dingminhua/dsh-connect-workbuddy](https://github.com/dingminhua/dsh-connect-workbuddy)** — another implementation in the same direction; this plugin's **plugin structure and provider registration** follow it.
- [dingminhua/dsh-connect-trae](https://github.com/dingminhua/dsh-connect-trae) — the same author's DSH plugin, useful as a reference for the DSH plugin structure.
- **[shatyuka/dsh-llm-codebuddy](https://github.com/shatyuka/dsh-llm-codebuddy)** — another implementation in the same direction (Tencent CodeBuddy for DSH). This plugin's **check-in and request signing were reverse-engineered from the MiniMax desktop app's own traffic**, not from that project; but its approach to **ordering and hiding models**, **quota bars with danger thresholds**, **keeping credentials per site**, and **shipping its own web-search / web-fetch providers** are directions this plugin can borrow from next.
- **[zhaov2012/dsh-minimax-connect](https://github.com/zhaov2012/dsh-minimax-connect)** (author abner) — another implementation in the same direction. 0.26.0 took over three of its ideas: **picking the account with the most credits left once a day** (0.9.0), **keeping a balance with the account it was read for** (0.8.1), and **telling a permanent renewal failure from a temporary one by the OAuth error code** (0.8.2).
- **[andyfan1094/dsh-minimax-usage-pro](https://github.com/andyfan1094/dsh-minimax-usage-pro)**, **[LaoYueHanNi/dsh-token-usage](https://github.com/LaoYueHanNi/dsh-token-usage)**, **[liumin1128/dsh-minimax-usage](https://github.com/liumin1128/dsh-minimax-usage)** and **[pan17/dsh-minimax-usage](https://github.com/pan17/dsh-minimax-usage)** — four more implementations in the same direction, all of them about showing the upstream's usage to a person. 0.27.0 borrowed their interface ideas (trends and detail, a compact figure, following the host's theme); the code is still this plugin's own.

> The projects listed under "Similar plugins" are the work of independent developers. They are not affiliated with or endorsed by this project, and each one follows its own license and disclaimer.

## License

[MIT](./LICENSE)
