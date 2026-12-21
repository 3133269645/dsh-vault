# dsh-vault

A write-only secret vault for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`). Store API keys and credentials in the settings UI; the agent uses them in bash through environment variables, never sees the values, and every tool result is scrubbed of them.

[中文说明](README.zh-CN.md)

## Why

Giving an agent a key usually means pasting it into the chat or into a file in the workspace. Both leave the secret in the transcript. dsh-vault keeps the value on the host, hands the agent only a variable name, and redacts the value from tool output in case the agent prints it anyway.

## Features

- **Write-only.** Values are stored as `grant` records in `~/.dsh/.credentials.yaml` (mode 0600). The UI, the HTTP bridge and the `vault_list` tool return metadata only.
- **Environment injection.** Each secret `<name>` becomes `$DSH_VAULT_<NAME>` in the agent's shell.
- **Companion ID.** Many credentials come as an id + secret pair (AccessKey ID, OAuth client id, username). Fill in the optional **ID value** and it is injected as `$DSH_VAULT_<NAME>_ID` and listed in `vault_list`; the ID is not treated as a secret.
- **Output redaction.** Every tool result (text blocks and JSON values) is scrubbed of each secret value in raw, base64, base64url, URL-encoded and JSON-escaped form, replaced by `[REDACTED:vault]`.
- **Loopback-only bridge.** `/api/dsh-vault/{list,set,delete}` accepts POST only, requires the `x-dsh-vault: 1` header (forces a CORS preflight), rejects cross-site requests and mismatched origins, and refuses non-loopback clients.
- **Update frequency and usage.** The list is ranked by 30-day update count (frequently updated first, then most recent), and each secret shows its 30-day update count and how many agent calls used it; sort by usage or name. Counters live in `~/.dsh/dsh-vault-stats.json` (0600) and hold names and counts only, never secret values.
- UI: a session-header popover and a settings page; light/dark via DSH theme tokens; Chinese and English.

## Install

```sh
dsh plugin add github:3133269645/dsh-vault
```

Or from source:

```sh
git clone https://github.com/3133269645/dsh-vault
cd dsh-vault
dsh plugin --profile web add "$PWD"
```

Requires dsh >= 0.2.0-rc.1. The plugin ships `lib/` and `cordis.patch.yml`; it is installed as a bundle (`dsh.bundle`).

## Usage

1. Open the lock button in the session header (or Plugins → dsh-vault) and click **Add**.
2. Fill in:
   - **Name** — lowercase slug, e.g. `aliyun-oss`. Becomes `$DSH_VAULT_ALIYUN_OSS`.
   - **ID value** (optional) — e.g. `LTAI5t...`, `client-id`, a username. Becomes `$DSH_VAULT_ALIYUN_OSS_ID`.
   - **Secret value** — 6 to 64 KiB.
   - **Description** (optional) — visible to the agent.
3. In the chat:

```bash
curl -s -H "Authorization: Bearer $DSH_VAULT_GITHUB_TOKEN" https://api.github.com/user
curl -s -u "$DSH_VAULT_ALIYUN_OSS_ID:$DSH_VAULT_ALIYUN_OSS" https://example.com/
```

The agent can call `vault_list` to see names, variable names, companion IDs and descriptions. Values are never returned.

## Security model

| Concern | Behaviour |
| --- | --- |
| Storage | dsh-credentials records under the `dsh-vault` scope in `~/.dsh/.credentials.yaml` (0600), shared with dsh's own credential store |
| Reading values back | Not possible through the UI, HTTP bridge or agent tool — metadata only |
| Printing in bash | The value reaches the process through the environment; any tool result containing it is replaced with `[REDACTED:vault]` |
| Encoded forms | base64, base64url, URL-encoded and JSON-escaped variants are also redacted |
| Short values | Values shorter than 6 characters are rejected, because short strings cannot be redacted without wrecking normal text |
| Forged HTTP calls | POST only, `x-dsh-vault: 1` header required, `Sec-Fetch-Site: cross-site` rejected, `Origin` host must equal `Host`, loopback clients only, body limited to 128 KiB |
| Companion ID | Treated as public: listed by `vault_list`, shown in the UI, included in the system prompt as a variable name, **not** redacted |

The redaction hook is registered innermost on `tools/post-execute`, so history, logs and spill files only ever see redacted text. It is a best-effort safety net: the system prompt still tells the agent never to print or send a secret except to the service it belongs to.

## Configuration

No configuration is required. Limits are constants in `lib/index.js`: name pattern `/^[a-z][a-z0-9-]{0,47}$/`, value 6 – 65536 characters, ID value up to 512 characters, description up to 300 characters.

## HTTP bridge

All three endpoints are `POST` with `content-type: application/json` and the `x-dsh-vault: 1` header:

- `/api/dsh-vault/list` → `{ ok, available, secrets: [{ id, env, idEnv?, identifier?, description, createdAt, updatedAt, updates30d, uses, lastUsedAt? }] }`
- `/api/dsh-vault/set` ← `{ id, value?, identifier?, description? }`; an empty value keeps the current secret, an omitted `identifier` keeps the current ID, an empty string clears it
- `/api/dsh-vault/delete` ← `{ id }`

## Development

```sh
npm test
```

`test/vault.test.js` runs with `node --test` and covers env naming, input validation, redaction of all encoded forms, the bridge guard, the companion-ID flow, editing without re-entering the secret, deletion, and the post-execute redaction hook.

## License

MIT
