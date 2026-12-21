import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { credentialKey, credentialKeyScope, credentialKeyId } from "@deepseek-ai/dsh-credentials";

// Secrets are stored as dsh-credentials "grant" records under the "dsh-vault" scope.
// Values never leave the host through this plugin: the HTTP bridge and the agent tool
// return metadata only. The agent uses a secret through its $DSH_VAULT_<ID> shell
// variable, and every tool result is scrubbed of known secret values.

const name = "dsh-vault";
const inject = [];

const SCOPE = "dsh-vault";
const PREFIX = "/api/dsh-vault";
const ID_PATTERN = /^[a-z][a-z0-9-]{0,47}$/;
const MIN_VALUE_LENGTH = 6;
const MAX_VALUE_LENGTH = 64 * 1024;
const MAX_IDENTIFIER_LENGTH = 512;
const MAX_DESCRIPTION_LENGTH = 300;
const MAX_BODY_BYTES = 128 * 1024;
const REDACTED = "[REDACTED:vault]";

// Activity stats live next to the DSH home rather than inside the credential
// records: a shell call bumps a usage counter and must not rewrite (or reload)
// every stored secret. Updates are kept for a rolling 30-day window so the list
// can rank frequently updated secrets first.
const STATS_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const STATS_UPDATES_CAP = 100;
const statsFilePath = () => process.env.DSH_VAULT_STATS_FILE || path.join(os.homedir(), ".dsh", "dsh-vault-stats.json");

function readStatsFile() {
  try {
    const parsed = JSON.parse(fs.readFileSync(statsFilePath(), "utf8"));
    return parsed && typeof parsed.secrets === "object" && parsed.secrets ? parsed.secrets : {};
  } catch {
    return {};
  }
}

function writeStatsFile(stats) {
  const file = statsFilePath();
  const secrets = {};
  for (const [id, s] of stats) {
    if (s.uses > 0 || s.updates.length > 0) {
      secrets[id] = { uses: s.uses, ...(s.lastUsedAt ? { lastUsedAt: s.lastUsedAt } : {}), updates: s.updates };
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, secrets }), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Does a tool call mention the secret's env variable (or its companion id)? */
function referencesSecret(text, id, entry) {
  if (new RegExp("\\b" + envName(id) + "\\b").test(text)) return true;
  return !!entry.identifier && new RegExp("\\b" + idValueEnvName(id) + "\\b").test(text);
}

const envName = (id) => "DSH_VAULT_" + id.toUpperCase().replace(/-/g, "_");
const idValueEnvName = (id) => envName(id) + "_ID";

/** The optional companion id (AccessKey ID, client id, username) stored next to the secret. */
function normalizeIdentifier(input) {
  if (input === undefined || input === null) return { ok: true, value: undefined };
  const text = String(input).trim();
  if (text.length === 0) return { ok: true, value: "" };
  if (text.length > MAX_IDENTIFIER_LENGTH) return { ok: false, message: "identifier must be at most " + MAX_IDENTIFIER_LENGTH + " characters" };
  if (/[\u0000-\u001f\u007f]/.test(text)) return { ok: false, message: "identifier must not contain control characters" };
  return { ok: true, value: text };
}

function createVaultState(initialStats) {
  const entries = new Map();
  const stats = new Map();
  for (const [id, s] of Object.entries(initialStats ?? {})) {
    if (!s || typeof s !== "object") continue;
    stats.set(id, {
      uses: Number.isSafeInteger(s.uses) && s.uses > 0 ? s.uses : 0,
      lastUsedAt: typeof s.lastUsedAt === "string" ? s.lastUsedAt : undefined,
      updates: Array.isArray(s.updates) ? s.updates.filter((t) => typeof t === "string").slice(-STATS_UPDATES_CAP) : [],
    });
  }
  const statsOf = (id) => {
    let s = stats.get(id);
    if (!s) {
      s = { uses: 0, updates: [] };
      stats.set(id, s);
    }
    return s;
  };
  let patterns = [];
  const listeners = new Set();
  const rebuildPatterns = () => {
    const variants = new Set();
    for (const { value } of entries.values()) {
      variants.add(value);
      variants.add(Buffer.from(value, "utf8").toString("base64"));
      variants.add(Buffer.from(value, "utf8").toString("base64url"));
      variants.add(encodeURIComponent(value));
      variants.add(JSON.stringify(value).slice(1, -1));
    }
    patterns = [...variants].filter((v) => v.length >= MIN_VALUE_LENGTH).sort((a, b) => b.length - a.length);
  };
  return {
    entries,
    stats,
    replace(next) {
      entries.clear();
      for (const [id, entry] of next) entries.set(id, entry);
      rebuildPatterns();
      for (const listener of listeners) listener();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    redactText(text) {
      let out = text;
      for (const p of patterns) if (out.includes(p)) out = out.split(p).join(REDACTED);
      return out;
    },
    noteUpdate(id, at = new Date().toISOString()) {
      const s = statsOf(id);
      s.updates = [...s.updates, at].filter((t) => Date.parse(at) - Date.parse(t) <= STATS_WINDOW_MS).slice(-STATS_UPDATES_CAP);
    },
    noteUse(id, at = new Date().toISOString()) {
      const s = statsOf(id);
      s.uses += 1;
      s.lastUsedAt = at;
    },
    forgetStats(id) {
      stats.delete(id);
    },
  };
}

function redactBlocks(state, blocks) {
  if (!Array.isArray(blocks)) return blocks;
  return blocks.map((block) =>
    block && block.type === "text" && typeof block.text === "string" ? { ...block, text: state.redactText(block.text) } : block
  );
}

function redactJson(state, value) {
  if (typeof value === "string") return state.redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactJson(state, item));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactJson(state, v);
    return out;
  }
  return value;
}

function updatesInWindow(entry, st, now) {
  const recent = (st?.updates ?? []).filter((t) => now - Date.parse(t) <= STATS_WINDOW_MS).length;
  if (recent > 0) return recent;
  // Secrets saved before update history existed still count their last update.
  return entry.updatedAt && now - Date.parse(entry.updatedAt) <= STATS_WINDOW_MS ? 1 : 0;
}

function metadataList(state) {
  const now = Date.now();
  return [...state.entries.entries()]
    .map(([id, e]) => {
      const st = state.stats?.get(id);
      const item = {
        id,
        env: envName(id),
        description: e.description,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
        updates30d: updatesInWindow(e, st, now),
        uses: st?.uses ?? 0,
        lastUsedAt: st?.lastUsedAt,
      };
      if (e.identifier) {
        item.identifier = e.identifier;
        item.idEnv = idValueEnvName(id);
      }
      return item;
    })
    // Activity ranking: frequently updated (30d) first, then most recent update.
    .sort((a, b) =>
      (b.updates30d - a.updates30d) ||
      ((Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)) ||
      a.id.localeCompare(b.id));
}

// ---- HTTP bridge guard -------------------------------------------------------

function isLoopbackAddress(address) {
  const v = String(address ?? "");
  return v === "::1" || v === "::ffff:127.0.0.1" || /^127\./.test(v) || /^::ffff:127\./.test(v);
}

function isAllowed(req) {
  if (req.method !== "POST") return "method not allowed";
  // A custom header forces a CORS preflight, so other origins cannot forge calls.
  if (req.headers["x-dsh-vault"] !== "1") return "missing x-dsh-vault header";
  if (req.headers["sec-fetch-site"] === "cross-site") return "cross-site request";
  const host = req.headers.host;
  const origin = req.headers.origin;
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== host) return "origin mismatch";
    } catch {
      return "bad origin";
    }
  }
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return "vault bridge only accepts loopback clients";
  return undefined;
}

function writeJson(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    return parsed && typeof parsed === "object" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

// ---- plugin ------------------------------------------------------------------

function apply(ctx) {
  const state = createVaultState(readStatsFile());
  const getCredentials = () => ctx.get("credentials");
  const log = ctx.logger;
  const saveStats = () => {
    try {
      writeStatsFile(state.stats);
    } catch (error) {
      log?.warn?.("dsh-vault: saving usage stats failed: " + String(error?.message ?? error));
    }
  };

  async function reload() {
    const credentials = getCredentials();
    if (!credentials) return;
    const next = new Map();
    for (const entry of await credentials.listRecords()) {
      if (entry.kind !== "grant" || credentialKeyScope(entry.key) !== SCOPE) continue;
      const record = await credentials.readRecord(entry.key);
      const p = record && record.kind === "grant" ? record.payload : undefined;
      if (!p || typeof p.value !== "string" || p.value.length === 0) continue;
      next.set(credentialKeyId(entry.key), {
        value: p.value,
        identifier: typeof p.identifier === "string" ? p.identifier : "",
        description: typeof p.description === "string" ? p.description : "",
        createdAt: typeof p.createdAt === "string" ? p.createdAt : undefined,
        updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : undefined,
      });
    }
    for (const id of [...state.stats.keys()]) if (!next.has(id)) state.forgetStats(id);
    state.replace(next);
  }
  const safeReload = () => reload().catch((error) => log?.warn?.("dsh-vault: reload failed: " + String(error?.message ?? error)));

  ctx.inject(["credentials"], (sctx) => {
    safeReload();
    sctx.on("credentials/record-updated", (key) => {
      if (credentialKeyScope(key) === SCOPE) safeReload();
    });
  });

  // Scrub secret values from every tool result. Registered without prepend so it
  // runs innermost: outer policies (spill files, logs) only ever see redacted text.
  ctx.on("tools/post-execute", async (_exec, result, next) => {
    const decision = await next();
    if (state.entries.size === 0) return decision;
    if (decision.kind === "block") return { ...decision, feedback: redactBlocks(state, decision.feedback) };
    if (Object.hasOwn(decision, "value")) return { ...decision, value: redactJson(state, decision.value) };
    return { ...decision, content: redactBlocks(state, decision.content ?? result.content) };
  });
  ctx.on("tools/ptc-dispatch-log", async (_dispatch, next) => redactBlocks(state, await next()));

  // Expose each secret to model shell calls as $DSH_VAULT_<ID>, and its optional
  // companion id as $DSH_VAULT_<ID>_ID.
  ctx.inject(["shellEnv"], (sctx) => {
    sctx.effect(() => {
      let dispose;
      const register = () => {
        dispose?.();
        dispose = undefined;
        const variables = {};
        for (const [id, e] of state.entries) {
          variables[envName(id)] = { description: "Vault secret \"" + id + "\"" + (e.description ? ": " + e.description : "") + ". Never print or encode it." };
          if (e.identifier) variables[idValueEnvName(id)] = { description: "Companion id for vault secret \"" + id + "\" (not secret)." };
        }
        if (Object.keys(variables).length === 0) return;
        dispose = sctx.shellEnv.register({
          name: "dsh-vault",
          variables,
          resolve: (execution) => {
            const out = {};
            for (const [id, e] of state.entries) {
              if (variables[envName(id)]) out[envName(id)] = e.value;
              if (e.identifier && variables[idValueEnvName(id)]) out[idValueEnvName(id)] = e.identifier;
            }
            // Count a use when this tool call actually names the variable.
            const args = execution?.arguments;
            if (args !== undefined && args !== null) {
              const text = typeof args === "string" ? args : JSON.stringify(args);
              if (text) {
                let touched = false;
                for (const [id, e] of state.entries) {
                  if (referencesSecret(text, id, e)) {
                    state.noteUse(id);
                    touched = true;
                  }
                }
                if (touched) saveStats();
              }
            }
            return out;
          },
        });
      };
      const off = state.onChange(register);
      register();
      return () => {
        off();
        dispose?.();
      };
    }, "dsh-vault: shell env");
  });

  ctx.inject(["tools"], (sctx) => {
    sctx.effect(
      () =>
        sctx.tools.register(
          defineTool({
            name: "vault_list",
            description:
              "List secrets stored in the user's DSH vault: id, shell variable, optional companion id and description. Secret values are never returned. " +
              "Use a secret inside bash through its variable, e.g. curl -H \"Authorization: Bearer $DSH_VAULT_GITHUB_TOKEN\". " +
              "When a secret has a companion id (AccessKey ID, client id, username), it is exposed as $DSH_VAULT_<ID>_ID and listed here. " +
              "Never print, echo, encode, write to files, or send a secret anywhere the user did not ask for. The user adds secrets in the DSH Plugins page.",
            parameters: {},
            output: {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  secrets: {
                    type: "array",
                    items: {
                      type: "object",
                      additionalProperties: false,
                      properties: {
                        id: { type: "string" },
                        env: { type: "string" },
                        idEnv: { type: "string" },
                        identifier: { type: "string" },
                        description: { type: "string" },
                      },
                    },
                  },
                },
              },
              render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }],
            },
            isConcurrencySafe: () => true,
            async execute() {
              return { secrets: metadataList(state).map(({ id, env, idEnv, identifier, description }) => ({ id, env, idEnv, identifier, description })) };
            },
          })
        ),
      "dsh-vault: vault_list tool"
    );
  });

  ctx.inject(["systemPrompt"], (sctx) => {
    sctx.effect(() => {
      let dispose;
      const refresh = () => {
        dispose?.();
        const names = metadataList(state).map((e) => "$" + e.env + (e.idEnv ? " (companion id in $" + e.idEnv + ")" : "") + (e.description ? " (" + e.description + ")" : ""));
        dispose = sctx.systemPrompt.section({
          name: "dsh-vault",
          order: 510,
          text:
            "## Secret vault (dsh-vault)\n" +
            (names.length ? "Secrets available to bash as environment variables: " + names.join(", ") + "." : "The vault is empty; ask the user to add secrets on the Plugins page.") +
            "\nReference secrets only through these variables. Never print, encode, copy, or transmit a value except to the service it belongs to. Tool output is scrubbed, but do not rely on that.",
        });
      };
      const off = state.onChange(refresh);
      refresh();
      return () => {
        off();
        dispose?.();
      };
    }, "dsh-vault: system prompt");
  });

  async function writeSecret(body) {
    const credentials = getCredentials();
    if (!credentials) return { ok: false, message: "credentials service is not available" };
    const id = String(body.id ?? "").trim();
    if (!ID_PATTERN.test(id)) return { ok: false, message: "id must be lowercase letters, digits and '-', starting with a letter (max 48)" };
    const description = String(body.description ?? "").trim().slice(0, MAX_DESCRIPTION_LENGTH);
    const identifierResult = normalizeIdentifier(body.identifier);
    if (!identifierResult.ok) return { ok: false, message: identifierResult.message };
    const hasValue = typeof body.value === "string" && body.value.length > 0;
    if (hasValue && (body.value.length < MIN_VALUE_LENGTH || body.value.length > MAX_VALUE_LENGTH)) {
      return { ok: false, message: "value must be " + MIN_VALUE_LENGTH + " to " + MAX_VALUE_LENGTH + " characters (short values cannot be redacted safely)" };
    }
    const existing = state.entries.get(id);
    if (!hasValue && !existing) return { ok: false, message: "value is required for a new secret" };
    const identifier = identifierResult.value === undefined ? (existing?.identifier ?? "") : identifierResult.value;
    const now = new Date().toISOString();
    await credentials.modifyRecord(credentialKey(SCOPE, id), async () => ({
      kind: "grant",
      payload: {
        value: hasValue ? body.value : existing.value,
        identifier,
        description,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      },
    }));
    await reload();
    state.noteUpdate(id);
    saveStats();
    return { ok: true, secrets: metadataList(state) };
  }

  async function deleteSecret(body) {
    const credentials = getCredentials();
    if (!credentials) return { ok: false, message: "credentials service is not available" };
    const id = String(body.id ?? "").trim();
    if (!ID_PATTERN.test(id)) return { ok: false, message: "invalid id" };
    await credentials.deleteRecord(credentialKey(SCOPE, id));
    await reload();
    state.forgetStats(id);
    saveStats();
    return { ok: true, secrets: metadataList(state) };
  }

  const route = (path, handler) => ({
    kind: "exact",
    path: PREFIX + path,
    handler: async (req, res) => {
      const denied = isAllowed(req);
      if (denied) return writeJson(res, 403, { ok: false, message: denied });
      const body = await readJsonBody(req);
      if (body === undefined) return writeJson(res, 400, { ok: false, message: "malformed JSON body" });
      try {
        writeJson(res, 200, await handler(body));
      } catch (error) {
        log?.warn?.("dsh-vault: " + path + " failed: " + String(error?.message ?? error));
        writeJson(res, 500, { ok: false, message: "vault operation failed" });
      }
    },
  });

  ctx.inject(["webServer"], (sctx) => {
    sctx.effect(() => {
      const disposers = [
        route("/list", async () => ({ ok: true, available: !!getCredentials(), secrets: metadataList(state) })),
        route("/set", writeSecret),
        route("/delete", deleteSecret),
      ].map((r) => sctx.webServer.register(r));
      return () => disposers.forEach((d) => d());
    }, "dsh-vault: settings bridge");
  });
}

export { name, inject, apply, createVaultState, redactBlocks, redactJson, isAllowed, envName, idValueEnvName, normalizeIdentifier, metadataList };
