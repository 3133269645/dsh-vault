import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { apply, createVaultState, redactBlocks, redactJson, isAllowed, envName, idValueEnvName, normalizeIdentifier, metadataList } from "../lib/index.js";

// Usage stats must never touch the real ~/.dsh during tests.
process.env.DSH_VAULT_STATS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dsh-vault-stats-")), "stats.json");

// ---- helpers -----------------------------------------------------------------

function fakeReq(overrides = {}) {
  const headers = { host: "127.0.0.1:1234", "x-dsh-vault": "1", ...(overrides.headers || {}) };
  return {
    method: overrides.method || "POST",
    headers,
    socket: { remoteAddress: overrides.remoteAddress || "127.0.0.1" },
  };
}

function createFakeCredentials() {
  const records = new Map();
  const listeners = [];
  return {
    records,
    async listRecords() {
      return [...records.keys()].map((key) => ({ kind: "grant", key }));
    },
    async readRecord(key) {
      return records.get(key);
    },
    async modifyRecord(key, fn) {
      records.set(key, await fn());
    },
    async deleteRecord(key) {
      records.delete(key);
    },
    on(event, fn) {
      listeners.push(fn);
    },
  };
}

function createFakeCtx(credentials = createFakeCredentials()) {
  const routes = [];
  const tools = new Map();
  const shellEnvs = [];
  const promptSections = [];
  const handlers = new Map();
  const ctx = {
    logger: { warn() {} },
    get(name) {
      return name === "credentials" ? credentials : undefined;
    },
    on(event, handler) {
      handlers.set(event, handler);
    },
    handlers,
    inject(deps, cb) {
      const sctx = {
        effect: (fn) => fn(),
        on: (event, fn) => credentials.on?.(event, fn),
        webServer: { register: (route) => { routes.push(route); return () => {}; } },
        tools: { register: (tool) => { tools.set(tool.name, tool); return () => {}; } },
        shellEnv: {
          register: (spec) => { shellEnvs.push(spec); return () => { const i = shellEnvs.indexOf(spec); if (i >= 0) shellEnvs.splice(i, 1); }; },
        },
        systemPrompt: {
          section: (spec) => { promptSections.push(spec); return () => { const i = promptSections.indexOf(spec); if (i >= 0) promptSections.splice(i, 1); }; },
        },
      };
      cb(sctx);
    },
  };
  return { ctx, credentials, routes, tools, shellEnvs, promptSections, handlers };
}

async function callRoute(routes, path, body, reqOverrides) {
  const route = routes.find((r) => r.path === "/api/dsh-vault" + path);
  assert.ok(route, "route " + path + " is registered");
  let status = 200;
  let payload = "";
  const req = fakeReq(reqOverrides);
  req[Symbol.asyncIterator] = async function* () {
    yield Buffer.from(JSON.stringify(body || {}));
  };
  const res = {
    writeHead(code) { status = code; },
    end(text) { payload = text; },
  };
  await route.handler(req, res);
  return { status, json: JSON.parse(payload) };
}

// ---- env names ---------------------------------------------------------------

test("env names: dash to underscore, companion id gets _ID", () => {
  assert.equal(envName("github-token"), "DSH_VAULT_GITHUB_TOKEN");
  assert.equal(idValueEnvName("aliyun-oss"), "DSH_VAULT_ALIYUN_OSS_ID");
});

test("normalizeIdentifier: optional, trimmed, bounded, no control characters", () => {
  assert.deepEqual(normalizeIdentifier(undefined), { ok: true, value: undefined });
  assert.deepEqual(normalizeIdentifier(""), { ok: true, value: "" });
  assert.deepEqual(normalizeIdentifier("  LTAI5tAbC  "), { ok: true, value: "LTAI5tAbC" });
  assert.equal(normalizeIdentifier("a".repeat(513)).ok, false);
  assert.equal(normalizeIdentifier("line\nbreak").ok, false);
  assert.equal(normalizeIdentifier("tab\there").ok, false);
});

// ---- redaction ---------------------------------------------------------------

function stateWith(value, extra = {}) {
  const state = createVaultState();
  state.replace(new Map([["demo", { value, description: "", ...extra }]]));
  return state;
}

test("redaction covers raw, base64, base64url, url-encoded and JSON-escaped forms", () => {
  const value = 'sk-test+/=secret"quote';
  const state = stateWith(value);
  const b64 = Buffer.from(value, "utf8").toString("base64");
  const b64url = Buffer.from(value, "utf8").toString("base64url");
  const text = ["x " + value, "y " + b64, "z " + b64url, "w " + encodeURIComponent(value), "v " + JSON.stringify(value)].join(" | ");
  const out = state.redactText(text);
  for (const form of [value, b64, b64url, encodeURIComponent(value)]) assert.equal(out.includes(form), false, "leaked " + form);
  assert.ok(out.includes("[REDACTED:vault]"));
});

test("redaction keeps unrelated text and is idempotent", () => {
  const state = stateWith("sk-abcdef123456");
  const once = state.redactText("key sk-abcdef123456 end");
  assert.equal(once, "key [REDACTED:vault] end");
  assert.equal(state.redactText(once), once);
});

test("redactBlocks and redactJson only touch text payloads", () => {
  const state = stateWith("sk-abcdef123456");
  const blocks = redactBlocks(state, [{ type: "text", text: "a sk-abcdef123456" }, { type: "image", data: "sk-abcdef123456" }]);
  assert.equal(blocks[0].text, "a [REDACTED:vault]");
  assert.equal(blocks[1].data, "sk-abcdef123456");
  const json = redactJson(state, { nested: ["sk-abcdef123456", 7, null] });
  assert.deepEqual(json, { nested: ["[REDACTED:vault]", 7, null] });
});

// ---- HTTP bridge guard -------------------------------------------------------

test("bridge guard rejects non-POST, missing header, cross-site, wrong origin and remote clients", () => {
  assert.equal(isAllowed(fakeReq({ method: "GET" })), "method not allowed");
  assert.equal(isAllowed(fakeReq({ headers: { "x-dsh-vault": "" } })), "missing x-dsh-vault header");
  assert.equal(isAllowed(fakeReq({ headers: { "sec-fetch-site": "cross-site" } })), "cross-site request");
  assert.equal(isAllowed(fakeReq({ headers: { origin: "http://evil.example" } })), "origin mismatch");
  assert.equal(isAllowed(fakeReq({ headers: { origin: "not a url" } })), "bad origin");
  assert.equal(isAllowed(fakeReq({ remoteAddress: "10.0.0.5" })), "vault bridge only accepts loopback clients");
  assert.equal(isAllowed(fakeReq({ headers: { origin: "http://127.0.0.1:1234" } })), undefined);
  assert.equal(isAllowed(fakeReq({ remoteAddress: "::1" })), undefined);
});

// ---- plugin behaviour --------------------------------------------------------

test("a secret with a companion id exposes both env vars and never leaks the value", async () => {
  const { ctx, routes, shellEnvs, tools, promptSections } = createFakeCtx();
  apply(ctx);
  await new Promise((r) => setTimeout(r, 0));

  const saved = await callRoute(routes, "/set", { id: "aliyun-oss", value: "sk-secret-value-1", identifier: "LTAI5tAbCd", description: "OSS" });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.ok, true);
  assert.equal(saved.json.secrets[0].identifier, "LTAI5tAbCd");
  assert.equal(saved.json.secrets[0].idEnv, "DSH_VAULT_ALIYUN_OSS_ID");
  assert.equal(JSON.stringify(saved.json).includes("sk-secret-value-1"), false, "list must not include the value");

  assert.equal(shellEnvs.length, 1);
  assert.deepEqual(shellEnvs[0].resolve(), { DSH_VAULT_ALIYUN_OSS: "sk-secret-value-1", DSH_VAULT_ALIYUN_OSS_ID: "LTAI5tAbCd" });
  assert.ok(shellEnvs[0].variables.DSH_VAULT_ALIYUN_OSS);
  assert.ok(shellEnvs[0].variables.DSH_VAULT_ALIYUN_OSS_ID);

  const listed = await tools.get("vault_list").execute({});
  assert.deepEqual(listed.secrets[0], { id: "aliyun-oss", env: "DSH_VAULT_ALIYUN_OSS", idEnv: "DSH_VAULT_ALIYUN_OSS_ID", identifier: "LTAI5tAbCd", description: "OSS" });
  assert.equal(JSON.stringify(listed).includes("sk-secret-value-1"), false);
  assert.ok(promptSections.some((s) => s.text.includes("DSH_VAULT_ALIYUN_OSS_ID")));
});

test("editing keeps the old value and identifier when they are left out", async () => {
  const { ctx, routes } = createFakeCtx();
  apply(ctx);
  await new Promise((r) => setTimeout(r, 0));
  await callRoute(routes, "/set", { id: "demo", value: "sk-abcdef123456", identifier: "client-1", description: "first" });
  const edited = await callRoute(routes, "/set", { id: "demo", value: "", description: "second" });
  assert.equal(edited.json.ok, true);
  const secret = edited.json.secrets[0];
  assert.equal(secret.identifier, "client-1");
  assert.equal(secret.description, "second");
  const cleared = await callRoute(routes, "/set", { id: "demo", value: "", identifier: "", description: "second" });
  assert.equal(cleared.json.secrets[0].identifier, undefined);
});

test("input validation: id shape, value length, identifier shape, body limit", async () => {
  const { ctx, routes } = createFakeCtx();
  apply(ctx);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((await callRoute(routes, "/set", { id: "Bad Id", value: "sk-abcdef123456" })).json.ok, false);
  assert.equal((await callRoute(routes, "/set", { id: "ok", value: "short" })).json.ok, false);
  assert.equal((await callRoute(routes, "/set", { id: "ok", value: "sk-abcdef123456", identifier: "x".repeat(513) })).json.ok, false);
  assert.equal((await callRoute(routes, "/set", { id: "ok", value: "sk-abcdef123456", identifier: "a\nb" })).json.ok, false);
  const huge = await callRoute(routes, "/set", { id: "ok", value: "sk-abcdef123456", description: "x".repeat(200 * 1024) });
  assert.equal(huge.status, 400);
  assert.equal((await callRoute(routes, "/delete", { id: "Bad Id" })).json.ok, false);
});

test("the HTTP bridge rejects forged cross-origin calls before touching the store", async () => {
  const { ctx, routes, credentials } = createFakeCtx();
  apply(ctx);
  await new Promise((r) => setTimeout(r, 0));
  const denied = await callRoute(routes, "/set", { id: "evil", value: "sk-abcdef123456" }, { headers: { origin: "http://evil.example" } });
  assert.equal(denied.status, 403);
  assert.equal(credentials.records.size, 0);
});

test("deleting a secret removes it from env, list and prompt", async () => {
  const { ctx, routes, shellEnvs, promptSections } = createFakeCtx();
  apply(ctx);
  await new Promise((r) => setTimeout(r, 0));
  await callRoute(routes, "/set", { id: "demo", value: "sk-abcdef123456" });
  assert.equal(shellEnvs.length, 1);
  const deleted = await callRoute(routes, "/delete", { id: "demo" });
  assert.equal(deleted.json.ok, true);
  assert.equal(deleted.json.secrets.length, 0);
  assert.equal(shellEnvs.length, 0);
  assert.ok(promptSections.every((s) => !s.text.includes("DSH_VAULT_DEMO")));
});

test("tool results are scrubbed through the post-execute hook", async () => {
  const { ctx, routes, handlers } = createFakeCtx();
  apply(ctx);
  await new Promise((r) => setTimeout(r, 0));
  await callRoute(routes, "/set", { id: "demo", value: "sk-abcdef123456" });
  const post = handlers.get("tools/post-execute");
  assert.ok(post);
  const decision = await post({}, { content: [] }, async () => ({ content: [{ type: "text", text: "leaked sk-abcdef123456 here" }] }));
  assert.equal(decision.content[0].text, "leaked [REDACTED:vault] here");
  const blocked = await post({}, { content: [] }, async () => ({ kind: "block", feedback: [{ type: "text", text: "sk-abcdef123456" }] }));
  assert.equal(blocked.feedback[0].text, "[REDACTED:vault]");
});

test("metadataList ranks by 30-day update frequency then recency, and reports usage", () => {
  const state = createVaultState();
  state.replace(new Map([
    ["b", { value: "sk-bbbbbbbbbb", identifier: "id-b", description: "", updatedAt: new Date().toISOString() }],
    ["a", { value: "sk-aaaaaaaaaa", identifier: "", description: "plain", updatedAt: "2026-01-01T00:00:00.000Z" }],
  ]));
  state.noteUpdate("b");
  state.noteUpdate("b");
  state.noteUse("a");
  const list = metadataList(state);
  assert.deepEqual(list.map((x) => x.id), ["b", "a"]);
  assert.equal(list[0].updates30d, 2);
  assert.equal(list[0].uses, 0);
  assert.equal(list[1].updates30d, 0);
  assert.equal(list[1].uses, 1);
  assert.ok(list[1].lastUsedAt);
  assert.equal(list[0].idEnv, "DSH_VAULT_B_ID");
  assert.equal(list[1].idEnv, undefined);
});

test("shell env resolve counts a use only when the call names the variable, and stats persist", async () => {
  fs.rmSync(process.env.DSH_VAULT_STATS_FILE, { force: true });
  const { ctx, routes, shellEnvs } = createFakeCtx();
  apply(ctx);
  await new Promise((r) => setTimeout(r, 0));
  await callRoute(routes, "/set", { id: "github", value: "sk-abcdef123456", identifier: "client-1", description: "" });
  await callRoute(routes, "/set", { id: "github", value: "", description: "edited" });
  shellEnvs[0].resolve({ arguments: { command: "ls -la" } });
  shellEnvs[0].resolve({ arguments: { command: "curl -H \"Authorization: Bearer $DSH_VAULT_GITHUB\"" } });
  shellEnvs[0].resolve({ arguments: { command: "echo $DSH_VAULT_GITHUB_ID" } });
  shellEnvs[0].resolve({ arguments: { command: "echo $DSH_VAULT_GITHUB_TOKEN_SUFFIX" } });
  const listed = await callRoute(routes, "/list", {});
  const item = listed.json.secrets.find((s) => s.id === "github");
  assert.equal(item.uses, 2);
  assert.equal(item.updates30d, 2);
  assert.ok(item.lastUsedAt);
  const saved = JSON.parse(fs.readFileSync(process.env.DSH_VAULT_STATS_FILE, "utf8"));
  assert.equal(saved.secrets.github.uses, 2);

  await callRoute(routes, "/delete", { id: "github" });
  const after = JSON.parse(fs.readFileSync(process.env.DSH_VAULT_STATS_FILE, "utf8"));
  assert.equal(after.secrets.github, undefined);
});
