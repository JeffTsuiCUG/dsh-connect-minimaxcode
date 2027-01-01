# Accounts beside the primary one

The plugin has always had one sign-in: the desktop app's login, or the
plugin's own OAuth credential from a device-code sign-in, kept in
`.minimaxcode-auth.json`. This note describes the optional pool that sits
beside it: a few more accounts, each with its own credential and its own
daily check-in, selected by hand.

**Selection is per request.** The account a person picks keeps the traffic
while it works; once it is rate-limited or out of allowance it is skipped until
its cooldown ends, and the next usable account serves the request instead. A
manual switch is still a click, and it is still stored in the accounts file —
see "Automatic selection" below for exactly what moves and what does not.

**A failed request is never replayed.** A stream that already produced output
may have been billed, so the pool never sends the same turn to a second
account. What changes is who gets the *next* request.

## What a single-account installation sees

Nothing changes. The primary credential file keeps its format and its path,
the resolution chain (plugin credential, then desktop app's login, then the
legacy token) is the same, and the status document keeps every field it had.
The accounts file is only created when the person adds an account. The status
document carries an `accounts` list (one entry: `default`) for the page to
draw; a pool of one draws no risk notice.

## Storage

`.minimaxcode-accounts.json`, under the Harness home beside the other plugin
files, readable by its owner only:

```json
{
  "schemaVersion": 1,
  "activeId": "acct_1a2b3c4d",
  "accounts": [
    {
      "id": "acct_1a2b3c4d",
      "addedAtMs": 1797469500000,
      "credential": { "schemaVersion": 1, "clientId": "mcode-public", "scopes": ["agent.default"], "audience": "agent-backend", "accessToken": "mmoat_...", "refreshToken": "mmort_...", "expiresAtMs": 1797473100000 },
      "needsLogin": false
    }
  ]
}
```

- `id` is opaque (`acct_` plus random hex) and never derived from a token.
  `default` is reserved: it names the primary account (the single credential
  file, or the desktop app's login), which is never stored in this file.
- `activeId` names the account requests use. Absent or `default` means the
  primary account; an id that is no longer in `accounts` also means the
  primary account.
- `needsLogin` is set when the server refused an extra account's credential.
  The entry stays in the file so the page can say which account needs a new
  sign-in, and the selection falls back to the primary account when the
  refused account was the selected one. Other accounts are untouched. The
  primary account keeps its old refusal behaviour: its single credential file
  is deleted and a sign-in is asked for, and its row in the list reports
  `needsLogin` as well.
- An entry that is not a whole account (no id, the reserved id, no valid
  credential) is dropped on read; a file that is not JSON reads as empty.
- Refreshes are serialised per account: two concurrent resolutions of the
  same account share one refresh request, so a rotating refresh token is
  never sent twice. Different accounts refresh independently.

## Adding and switching

- **Add** starts the same device-code flow the plugin's own sign-in uses
  (`startDeviceLogin` / `pollDeviceLogin`). The pending session lives in the
  plugin state as `accountLogin`, separate from the primary `deviceLogin`.
  On success the new credential is appended to the accounts file and the
  selection stays where it was — the new account is used only after the
  person switches to it.
- **Switch** (`switchAccount`) writes `activeId`, drops the cached views of
  the previous account, and lets the next read resolve the new one. The
  model gateway, the account endpoints (balance, plan, reset cards, spending
  preferences), the advisor mount and the check-in all follow the selected
  account.
- **Remove** (`account-remove`) deletes an extra account; the primary
  account cannot be removed this way. Removing the selected account hands the
  selection back to the primary account.

## Per-account check-in

Daily check-in is read and claimed per account with that account's own
credential:

- panels, last claim results and errors are kept per account;
- `POST .../signin/claim` is made once per account per local day, recorded
  in `PluginState.claims[accountId]`; the primary account also keeps the old
  top-level `lastClaimDay` / `lastClaimAtMs` / `lastClaimPoints` fields so a
  state file from before the pool still reads the same way;
- `claim` without `accountId` claims for the selected account; with
  `accountId` it claims for that account alone, so a failed account can be
  retried on its own;
- with automatic check-in on, every signed-in account is claimed once a day.

## Automatic selection

The pool chooses the account for each call, from what it already knows:

- **Order.** The selected account first, then the rest in the order the file
  lists them. The default policy is therefore "priority": a person's choice
  keeps the traffic while it is healthy.
- **What is skipped.** An account whose credential the server refused
  (`needsLogin`), one the server has no credential for, and one whose cooldown
  has not elapsed.
- **Cooldowns.** A rate-limit refusal keeps the account out for a minute; a
  spent allowance keeps it out for an hour. The hour is a deliberate
  underestimate of the reset window: a successful request clears the cooldown
  at once, so a recharged account comes back on its own instead of waiting for
  a click.
- **Credential refusals** are a sign-in problem rather than a wait, so they do
  not cool an account down. An extra account refused twice in a row is marked
  as needing a new sign-in; the primary account is left to the person, because
  dropping it would delete the plugin's only credential file.
- **Nothing usable.** The selected account is used anyway, so its refusal is
  what the person sees, rather than a request that vanishes into a fallback.
- **A single account** resolves exactly as it did before this phase: no
  selection, no skipping, and nothing new written to the state file.

What is recorded, and where: `.minimaxcode-state.json` gains a `rotation`
block — `cooldowns` per account, `strikes` for consecutive credential
refusals, and the last few choices (`lastSelection`, `recent`). It lives
beside the settings rather than in the accounts file so that a single-account
installation still never creates that file. The card reads it back: a cooling
account says how long it has left and why, and the block shows which account
the last request went to.

## The daily choice

Once a day the plugin may pick, by itself, the account with the most credits
 left. It is off by default and switched on in the page's account block
 (`autoSelect` in the accounts file).

- **What it reads.** Each account's remaining credits, read with that
  account's own credential. An account the server refused, or one still
  cooling down, is not a candidate.
- **What it picks.** The candidate with the most credits left. Ties are broken
  at random, so two equal accounts do not always give the same one the
  traffic.
- **When it runs.** Once per local day, before the status document is built.
  The day it ran is recorded as `lastAutoSelectDay`, so a restart in the
  afternoon does not choose again. Turning the switch on chooses at once.
- **What it does not do.** If any candidate's balance cannot be read, no
  choice is made and the day is not recorded: a half-read set of balances is
  not a reason to move the traffic. The attempt is retried in a minute.
- **What follows.** The choice writes `activeId`, drops the views cached for
  the previous account, and the next read resolves the new account — the
  model gateway, the account endpoints, the advisor mount and the check-in
  all follow, exactly as they follow a manual switch.

The idea came from [zhaov2012/dsh-minimax-connect](https://github.com/zhaov2012/dsh-minimax-connect)
(see the acknowledgements in the README).

## What this phase does not do

- **No round-robin policy.** The order is the file's order; an account is
  skipped for a refusal or a wait, not for being low on credits. The daily
  choice below is a single deliberate switch, not a rotation.
- **No transparent retry.** A failed call is reported; the next call is the one
  that may go elsewhere.
- **Per-model availability is not tracked.** A model the account cannot use is
  refused per request, and that refusal cools the whole account down even if
  other models would still work.
- **Balances belong to the account they were read for.** The balance, plan,
  reset cards and usage boxes describe the selected account; the account list
  shows each account's sign-in state and check-in state, not its balance. A
  balance read for one account is never shown against another: when the
  selected account changes, the views cached for the previous account are
  dropped rather than carried over.
- **No rename.** An unlabelled extra account is named by its position in the
  list (`账号 2`, `账号 3`, …); removing an earlier account renumbers the
  ones after it.
- **No real upstream traffic was exercised by the test suite.** The cases stub
  `fetch`; whether the authorization server allows several grants for the
  same `client_id` is expected (tokens are account-scoped) but has not been
  verified against the live server here.

## Risk notice

The page shows this notice whenever the pool is in use (more than one account,
or an add-account login waiting):

> 风险提示：请仅添加你本人合法拥有的账号。通过多个账号轮流使用来绕过单账号的每日免费额度或限流，可能违反 MiniMax 的使用条款，并导致账号被限制或封禁，后果由你自行承担。某个账号被限流或额度用尽后，插件会把下一次请求交给下一个可用账号；你也可以随时手动切换。

The English wording is in `src/client.ts` beside it.
