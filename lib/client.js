window.__ModuleLoader__.load({
  id: "dsh-vault",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    const react = require("react");
    const jsx = require("react/jsx-runtime");
    const h = (type, props, ...children) =>
      jsx.jsx(type, { ...(props || {}), children: children.length <= 1 ? children[0] : children });

    // ---------- bridge ----------
    const PREFIX = "/api/dsh-vault";
    async function call(path, body) {
      const res = await fetch(PREFIX + path, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "x-dsh-vault": "1" },
        body: JSON.stringify(body || {}),
      });
      return res.json();
    }
    const isZh = () => {
      const l = typeof navigator === "undefined" ? "zh" : String(navigator.language || "zh").toLowerCase();
      return !l.startsWith("en");
    };
    const T = (z, e) => (isZh() ? z : e);
    const ago = (iso) => {
      if (!iso) return "";
      const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
      if (s < 60) return T("刚刚", "just now");
      if (s < 3600) return Math.floor(s / 60) + T(" 分钟前", "m ago");
      if (s < 86400) return Math.floor(s / 3600) + T(" 小时前", "h ago");
      if (s < 86400 * 30) return Math.floor(s / 86400) + T(" 天前", "d ago");
      return new Date(iso).toLocaleDateString();
    };

    // ---------- styles (scoped by .dv- prefix, themed by DSH alias tokens) ----------
    const CSS = String.raw`
.dv-root{--dv-bg:var(--dsw-alias-bg-base,#fff);--dv-l1:var(--dsw-alias-bg-layer-1,#f7f8fa);--dv-b1:var(--dsw-alias-border-l1,#e5e6eb);
 --dv-b2:var(--dsw-alias-border-l2,#d9dce1);--dv-t1:var(--dsw-alias-label-primary,#1d2129);--dv-t2:var(--dsw-alias-label-secondary,#4e5969);
 --dv-t3:var(--dsw-alias-label-tertiary,#86909c);--dv-hover:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04));
 --dv-brand:var(--dsw-alias-brand-primary,#4d6bfe);--dv-err:var(--dsw-alias-state-error-primary,#f54a45);
 color:var(--dv-t1);font-size:13px;line-height:1.5;-webkit-font-smoothing:antialiased}
.dv-root *{box-sizing:border-box}
.dv-mono{font-family:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,monospace}
.dv-trigger{position:relative;display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 8px;border-radius:6px;border:1px solid transparent;
 background:transparent;color:var(--dv-t2);cursor:pointer;transition:background .12s,color .12s}
.dv-trigger:hover,.dv-trigger[data-open=true]{background:var(--dv-hover);color:var(--dv-t1)}
.dv-trigger[data-pinned=true]{border-color:var(--dv-b2)}
.dv-count{min-width:16px;padding:0 4px;border-radius:4px;background:var(--dv-l1);border:1px solid var(--dv-b1);color:var(--dv-t2);font-size:11px;
 line-height:16px;text-align:center}
.dv-pop{position:absolute;top:calc(100% + 6px);right:-4px;z-index:1000;width:440px;max-height:min(640px,76vh);display:flex;flex-direction:column;
 background:var(--dv-bg);border:1px solid var(--dv-b1);border-radius:10px;box-shadow:0 8px 24px rgba(15,23,42,.12),0 2px 6px rgba(15,23,42,.05);
 overflow:hidden;text-align:left}
.dv-head{display:flex;align-items:center;gap:10px;padding:14px 16px 10px}
.dv-title{font-size:14px;font-weight:600}
.dv-sub{font-size:12px;color:var(--dv-t3);margin-top:1px}
.dv-head-r{margin-left:auto;display:flex;align-items:center;gap:4px}
.dv-ib{width:26px;height:26px;border-radius:6px;border:none;background:transparent;color:var(--dv-t3);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:background .12s,color .12s}
.dv-ib:hover{background:var(--dv-hover);color:var(--dv-t1)}
.dv-ib.dv-danger:hover{color:var(--dv-err)}
.dv-ib[data-on=true]{color:var(--dv-t1)}
.dv-tools{display:flex;gap:8px;padding:0 16px 10px}
.dv-sort{height:32px;padding:0 8px;border-radius:6px;border:1px solid var(--dv-b1);background:var(--dv-l1);color:var(--dv-t2);font:inherit;cursor:pointer;outline:none;flex:none}
.dv-sort:focus{border-color:var(--dv-brand)}
.dv-stats{display:flex;gap:10px;margin-top:4px;font-size:11px;color:var(--dv-t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dv-stats b{font-weight:600;color:var(--dv-t2)}
.dv-search{flex:1;position:relative}
.dv-search svg{position:absolute;left:8px;top:50%;transform:translateY(-50%);color:var(--dv-t3)}
.dv-input{width:100%;height:32px;padding:0 9px;border-radius:6px;border:1px solid var(--dv-b1);background:var(--dv-bg);color:var(--dv-t1);font:inherit;outline:none;transition:border-color .12s}
.dv-input:focus{border-color:var(--dv-brand)}
.dv-input::placeholder{color:var(--dv-t3)}
.dv-search .dv-input{padding-left:28px;background:var(--dv-l1)}
textarea.dv-input{height:auto;min-height:60px;padding:7px 32px 7px 9px;resize:vertical}
.dv-btn{height:30px;padding:0 12px;border-radius:6px;border:1px solid var(--dv-b1);background:var(--dv-bg);color:var(--dv-t1);font:inherit;cursor:pointer;
 display:inline-flex;align-items:center;gap:5px;white-space:nowrap;transition:background .12s}
.dv-btn:hover{background:var(--dv-hover)}
.dv-btn:disabled{opacity:.5;cursor:default}
.dv-primary{background:var(--dv-brand);border-color:var(--dv-brand);color:#fff}
.dv-primary:hover{background:color-mix(in srgb,var(--dv-brand) 88%,#000)}
.dv-dangerbtn{background:var(--dv-err);border-color:var(--dv-err);color:#fff}
.dv-dangerbtn:hover{background:color-mix(in srgb,var(--dv-err) 88%,#000)}
.dv-list{flex:1;overflow:auto;padding:0 8px 6px}
.dv-row{display:flex;align-items:flex-start;gap:10px;padding:9px 8px;border-radius:6px;transition:background .12s}
.dv-row + .dv-row{border-top:1px solid var(--dv-b1)}
.dv-row:hover{background:var(--dv-l1)}
.dv-main{flex:1;min-width:0}
.dv-id{font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dv-desc{font-size:12px;color:var(--dv-t3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dv-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
.dv-chip{display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:4px;background:var(--dv-l1);border:1px solid var(--dv-b1);color:var(--dv-t2);font-size:11px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dv-chip svg{flex:none}
.dv-chip:hover{color:var(--dv-t1);border-color:var(--dv-b2)}
.dv-chip[data-kind=id]{background:transparent;color:var(--dv-t3);cursor:default}
.dv-meta{font-size:11px;color:var(--dv-t3);white-space:nowrap;padding-top:1px}
.dv-acts{display:flex;gap:0;flex:none}
.dv-confirm{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dv-err);flex:none}
.dv-confirm .dv-btn{height:26px;padding:0 9px;font-size:12px}
.dv-empty{padding:26px 16px 30px;text-align:center;color:var(--dv-t3)}
.dv-empty b{display:block;color:var(--dv-t1);font-size:13px;margin-bottom:4px}
.dv-form{margin:0 16px 12px;padding:12px;border-radius:8px;border:1px solid var(--dv-b1);background:var(--dv-l1)}
.dv-form-t{font-weight:600;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between}
.dv-field{display:block;margin-bottom:9px}
.dv-label{display:block;font-size:12px;color:var(--dv-t2);margin-bottom:3px}
.dv-hint{font-size:11px;color:var(--dv-t3);margin-top:3px}
.dv-wrap{position:relative}
.dv-eye{position:absolute;right:4px;top:4px}
.dv-masked{-webkit-text-security:disc}
.dv-form-a{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}
.dv-foot{display:flex;align-items:center;gap:6px;padding:9px 16px;border-top:1px solid var(--dv-b1);background:var(--dv-l1);font-size:11px;color:var(--dv-t3)}
.dv-foot svg{flex:none}
.dv-err{margin:0 16px 8px;padding:7px 10px;border-radius:6px;font-size:12px;color:var(--dv-err);background:color-mix(in srgb,var(--dv-err) 8%,transparent)}
.dv-toast{position:absolute;left:50%;bottom:48px;transform:translateX(-50%);padding:5px 11px;border-radius:6px;background:var(--dsw-alias-toast-bg,#1d2129);color:var(--dsw-alias-toast-label,#fff);font-size:12px;pointer-events:none;white-space:nowrap}
.dv-pop>.dv-root{display:flex;flex-direction:column;min-height:0;flex:1;overflow:hidden}
.dv-pop .dv-list{min-height:0}
.dv-page{position:relative;max-width:760px}
.dv-page .dv-card{position:relative;display:flex;flex-direction:column;border:1px solid var(--dv-b1);border-radius:10px;overflow:hidden;background:var(--dv-bg)}
.dv-page .dv-list{max-height:none}
`;
    function ensureStyles() {
      if (typeof document === "undefined" || document.getElementById("dsh-vault-style")) return;
      const el = document.createElement("style");
      el.id = "dsh-vault-style";
      el.textContent = CSS;
      document.head.appendChild(el);
    }

    // ---------- icons ----------
    const svg = (size, ...kids) => h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }, ...kids);
    const P = (d) => h("path", { d });
    const I = {
      lock: (s = 15) => svg(s, h("rect", { x: 4, y: 11, width: 16, height: 10, rx: 2 }), P("M8 11V7a4 4 0 0 1 8 0v4")),
      plus: (s = 14) => svg(s, P("M12 5v14M5 12h14")),
      search: (s = 13) => svg(s, h("circle", { cx: 11, cy: 11, r: 7 }), P("m20 20-3.5-3.5")),
      edit: (s = 14) => svg(s, P("M12 20h9"), P("M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z")),
      trash: (s = 14) => svg(s, P("M3 6h18"), P("M8 6V4h8v2"), P("M19 6l-1 14H6L5 6")),
      eye: (s = 14) => svg(s, P("M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"), h("circle", { cx: 12, cy: 12, r: 3 })),
      eyeOff: (s = 14) => svg(s, P("M3 3l18 18"), P("M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"), P("M9.9 9.9a3 3 0 0 0 4.2 4.2")),
      shield: (s = 13) => svg(s, P("M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6Z")),
      copy: (s = 10) => svg(s, h("rect", { x: 9, y: 9, width: 12, height: 12, rx: 2 }), P("M5 15V5a2 2 0 0 1 2-2h10")),
      pin: (s = 13) => svg(s, P("M12 17v5"), P("M9 3h6l-1 6 3 3v2H7v-2l3-3Z")),
      x: (s = 13) => svg(s, P("M18 6 6 18M6 6l12 12")),
      key: (s = 14) => svg(s, h("circle", { cx: 8, cy: 15, r: 4 }), P("m10.8 12.2 9.2-9.2"), P("m17 6 3 3"), P("m14 9 2 2")),
    };

    // ---------- vault panel ----------
    const EMPTY_FORM = { id: "", identifier: "", value: "", description: "" };
    function VaultPanel(props) {
      const page = !!(props && props.page);
      const [secrets, setSecrets] = react.useState([]);
      const [loaded, setLoaded] = react.useState(false);
      const [error, setError] = react.useState("");
      const [query, setQuery] = react.useState("");
      const [sortBy, setSortBy] = react.useState("updates");
      const [form, setForm] = react.useState(null); // null | { mode: "add" | "edit", ...fields }
      const [show, setShow] = react.useState(false);
      const [confirm, setConfirm] = react.useState(null);
      const [busy, setBusy] = react.useState(false);
      const [toast, setToast] = react.useState("");
      const toastTimer = react.useRef(null);

      react.useEffect(ensureStyles, []);
      const flash = (msg) => { setToast(msg); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(""), 1600); };
      const take = (r) => {
        if (r && r.ok) { setSecrets(r.secrets || []); setError(""); props && props.onCount && props.onCount((r.secrets || []).length); return true; }
        setError((r && r.message) || T("操作失败", "Operation failed"));
        return false;
      };
      react.useEffect(() => { call("/list").then((r) => { take(r); setLoaded(true); }, (e) => { setError(String(e)); setLoaded(true); }); }, []);

      const openAdd = () => { setForm({ mode: "add", ...EMPTY_FORM }); setShow(false); setConfirm(null); };
      const openEdit = (s) => { setForm({ mode: "edit", id: s.id, identifier: s.identifier || "", value: "", description: s.description || "" }); setShow(false); setConfirm(null); };
      const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const ok = take(await call("/set", { id: form.id, identifier: form.identifier, value: form.value, description: form.description }));
          if (ok) { flash(form.mode === "add" ? T("已保存 ", "Saved ") + form.id : T("已更新 ", "Updated ") + form.id); setForm(null); }
        } catch (err) { setError(String(err)); }
        setBusy(false);
      };
      const remove = async (id) => {
        setBusy(true);
        try { if (take(await call("/delete", { id }))) flash(T("已删除 ", "Deleted ") + id); } catch (err) { setError(String(err)); }
        setConfirm(null);
        setBusy(false);
      };
      const copyEnv = (env) => {
        try { navigator.clipboard.writeText("$" + env); flash(T("已复制 $", "Copied $") + env); } catch {}
      };

      const q = query.trim().toLowerCase();
      const SORTERS = {
        updates: (a, b) => (b.updates30d || 0) - (a.updates30d || 0) || (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || a.id.localeCompare(b.id),
        uses: (a, b) => (b.uses || 0) - (a.uses || 0) || (b.updates30d || 0) - (a.updates30d || 0) || a.id.localeCompare(b.id),
        name: (a, b) => a.id.localeCompare(b.id),
      };
      const shown = (q ? secrets.filter((s) => (s.id + " " + (s.description || "") + " " + s.env + " " + (s.identifier || "")).toLowerCase().includes(q)) : secrets)
        .slice()
        .sort(SORTERS[sortBy] || SORTERS.updates);

      const head = h("div", { className: "dv-head" },
        h("div", null,
          h("div", { className: "dv-title" }, T("密钥保险库", "Secret vault")),
          h("div", { className: "dv-sub" }, loaded ? secrets.length + T(" 个密钥 · 只写不读 · 工具输出自动打码", " secrets · write-only · tool output redacted") : T("加载中…", "Loading…"))),
        h("div", { className: "dv-head-r" },
          props && props.headerExtra,
          h("button", { type: "button", className: "dv-btn dv-primary", onClick: openAdd, disabled: busy }, I.plus(), T("新增密钥", "Add"))));

      const tools = secrets.length > 1 || q
        ? h("div", { className: "dv-tools" },
            h("div", { className: "dv-search" }, I.search(),
              h("input", { className: "dv-input", value: query, placeholder: T("搜索名称、说明、变量名或 ID 值", "Search name, description, variable or id"), onChange: (e) => setQuery(e.target.value) })),
            h("select", { className: "dv-sort", value: sortBy, title: T("排序", "Sort"), onChange: (e) => setSortBy(e.target.value) },
              h("option", { value: "updates" }, T("更新频率", "Update frequency")),
              h("option", { value: "uses" }, T("调用量", "Usage")),
              h("option", { value: "name" }, T("名称", "Name"))))
        : null;

      const formView = form && h("form", { className: "dv-form", onSubmit: submit, autoComplete: "off" },
        h("div", { className: "dv-form-t" },
          h("span", null, form.mode === "add" ? T("新增密钥", "New secret") : T("编辑 ", "Edit ") + form.id),
          h("button", { type: "button", className: "dv-ib", onClick: () => setForm(null), "aria-label": "close" }, I.x())),
        form.mode === "add" ? h("label", { className: "dv-field" },
          h("span", { className: "dv-label" }, T("名称", "Name")),
          h("input", { className: "dv-input dv-mono", autoFocus: true, value: form.id, placeholder: "github-token", required: true, pattern: "[a-z][a-z0-9-]{0,47}",
            title: T("小写字母开头，只含小写字母、数字和 -", "start with a letter; lowercase letters, digits and -"),
            onChange: (e) => setForm({ ...form, id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") }) }),
          h("div", { className: "dv-hint" }, T("Agent 在 shell 中通过 ", "Agent reads it in bash as "), h("span", { className: "dv-mono" }, "$DSH_VAULT_" + (form.id || "<NAME>").toUpperCase().replace(/-/g, "_")))) : null,
        h("label", { className: "dv-field" },
          h("span", { className: "dv-label" }, T("ID 值（可选）", "ID value (optional)")),
          h("input", { className: "dv-input dv-mono", value: form.identifier, spellCheck: false, autoComplete: "off", placeholder: T("例如 AccessKey ID、client id、用户名", "e.g. AccessKey ID, client id, username"),
            onChange: (e) => setForm({ ...form, identifier: e.target.value }) }),
          h("div", { className: "dv-hint" }, T("和密钥成对的公开 ID，注入为 ", "Companion id injected as "), h("span", { className: "dv-mono" }, "$DSH_VAULT_" + (form.id || "<NAME>").toUpperCase().replace(/-/g, "_") + "_ID"), T("，对 Agent 可见，不打码", "; visible to the agent, not redacted"))),
        h("label", { className: "dv-field" },
          h("span", { className: "dv-label" }, T("密钥值", "Secret value") + (form.mode === "edit" ? T("（留空保持不变）", " (blank keeps current)") : "")),
          h("div", { className: "dv-wrap" },
            h("textarea", { className: "dv-input dv-mono" + (show ? "" : " dv-masked"), value: form.value, required: form.mode === "add", spellCheck: false, autoComplete: "off",
              autoFocus: form.mode === "edit", "data-lpignore": "true", "data-1p-ignore": "true", placeholder: form.mode === "edit" ? "••••••••" : "sk-…",
              onChange: (e) => setForm({ ...form, value: e.target.value }) }),
            h("button", { type: "button", className: "dv-ib dv-eye", onClick: () => setShow(!show), title: show ? T("隐藏", "Hide") : T("显示", "Show") }, show ? I.eyeOff() : I.eye()))),
        h("label", { className: "dv-field" },
          h("span", { className: "dv-label" }, T("说明（可选）", "Description (optional)")),
          h("input", { className: "dv-input", value: form.description, maxLength: 300, placeholder: T("例如：GitHub PAT，repo 权限", "e.g. GitHub PAT, repo scope"),
            onChange: (e) => setForm({ ...form, description: e.target.value }) }),
          h("div", { className: "dv-hint" }, T("说明对 Agent 可见，不要写敏感信息", "Visible to the agent — keep secrets out of it"))),
        h("div", { className: "dv-form-a" },
          h("button", { type: "button", className: "dv-btn", onClick: () => setForm(null) }, T("取消", "Cancel")),
          h("button", { type: "submit", className: "dv-btn dv-primary", disabled: busy }, busy ? T("保存中…", "Saving…") : T("保存", "Save"))));

      const rows = shown.map((s) =>
        h("div", { key: s.id, className: "dv-row", "data-confirm": confirm === s.id },
          h("div", { className: "dv-main" },
            h("div", { className: "dv-id" }, s.id),
            s.description ? h("div", { className: "dv-desc", title: s.description }, s.description) : null,
            h("div", { className: "dv-chips" },
              h("button", { type: "button", className: "dv-chip dv-mono", onClick: () => copyEnv(s.env), title: T("复制变量名", "Copy variable name") }, "$" + s.env, I.copy()),
              s.idEnv ? h("button", { type: "button", className: "dv-chip dv-mono", onClick: () => copyEnv(s.idEnv), title: T("复制变量名", "Copy variable name") }, "$" + s.idEnv, I.copy()) : null,
              s.identifier ? h("span", { className: "dv-chip dv-mono", "data-kind": "id", title: T("ID 值（对 Agent 可见）", "ID value (visible to the agent)") }, s.identifier) : null),
            h("div", { className: "dv-stats" },
              h("span", null, T("近 30 天更新 ", "Updated (30d) "), h("b", null, s.updates30d || 0), T(" 次", "")),
              h("span", { title: s.lastUsedAt ? T("最近调用：", "Last used: ") + new Date(s.lastUsedAt).toLocaleString() : T("尚未被 Agent 调用", "Not used by the agent yet") },
                T("调用 ", "Used "), h("b", null, s.uses || 0), T(" 次", "")))),
          confirm === s.id
            ? h("div", { className: "dv-confirm" }, T("删除？", "Delete?"),
                h("button", { type: "button", className: "dv-btn", onClick: () => setConfirm(null) }, T("取消", "No")),
                h("button", { type: "button", className: "dv-btn dv-dangerbtn", disabled: busy, onClick: () => remove(s.id) }, T("删除", "Delete")))
            : h(react.Fragment, null,
                h("span", { className: "dv-meta" }, ago(s.updatedAt)),
                h("div", { className: "dv-acts" },
                  h("button", { type: "button", className: "dv-ib", onClick: () => openEdit(s), title: T("编辑", "Edit") }, I.edit()),
                  h("button", { type: "button", className: "dv-ib dv-danger", onClick: () => setConfirm(s.id), title: T("删除", "Delete") }, I.trash())))));

      const empty = loaded && secrets.length === 0 && !form
        ? h("div", { className: "dv-empty" },
            h("b", null, T("保险库还是空的", "Your vault is empty")),
            h("div", null, T("添加 API Key、Token 等凭证，Agent 即可通过环境变量安全使用", "Add API keys or tokens; the agent uses them through environment variables")),
            h("div", { style: { marginTop: 12 } }, h("button", { type: "button", className: "dv-btn dv-primary", onClick: openAdd }, I.plus(), T("添加第一个密钥", "Add your first secret"))))
        : q && shown.length === 0 ? h("div", { className: "dv-empty" }, T("没有匹配的密钥", "No matching secrets")) : null;

      const body = h(react.Fragment, null,
        head,
        error ? h("div", { className: "dv-err" }, error) : null,
        formView,
        tools,
        h("div", { className: "dv-list" }, rows, empty),
        h("div", { className: "dv-foot" }, I.shield(),
          h("span", null, T("保存在 ~/.dsh/.credentials.yaml（仅本用户可读）；界面和 Agent 都读不回密钥值；工具输出中的值会自动打码", "Stored in ~/.dsh/.credentials.yaml (0600); the UI and agent cannot read values back; tool output is redacted"))),
        toast ? h("div", { className: "dv-toast" }, toast) : null);

      return page
        ? h("div", { className: "dv-root dv-page" }, h("div", { className: "dv-card" }, body))
        : h("div", { className: "dv-root" }, body);
    }

    // ---------- header trigger + popover ----------
    function VaultHeaderButton() {
      const [open, setOpen] = react.useState(false);
      const [pinned, setPinned] = react.useState(false);
      const [count, setCount] = react.useState(null);
      const rootRef = react.useRef(null);
      const timer = react.useRef(null);
      react.useEffect(ensureStyles, []);
      react.useEffect(() => { call("/list").then((r) => r && r.ok && setCount((r.secrets || []).length), () => {}); }, []);
      react.useEffect(() => {
        if (!open) return undefined;
        const onDown = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) { setOpen(false); setPinned(false); } };
        const onKey = (e) => { if (e.key === "Escape") { setOpen(false); setPinned(false); } };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey);
        return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
      }, [open]);
      const enter = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(true), 220); };
      const leave = () => { clearTimeout(timer.current); if (!pinned) timer.current = setTimeout(() => setOpen(false), 280); };
      const click = () => { clearTimeout(timer.current); if (pinned) { setPinned(false); setOpen(false); } else { setPinned(true); setOpen(true); } };
      const pinBtn = h("button", { type: "button", className: "dv-ib", "data-on": pinned, onClick: () => setPinned(!pinned), title: pinned ? T("取消固定", "Unpin") : T("固定", "Pin") }, I.pin());
      return h("div", { ref: rootRef, className: "dv-root", style: { position: "relative", display: "inline-flex" }, onMouseEnter: enter, onMouseLeave: leave },
        h("button", { type: "button", className: "dv-trigger", "data-open": open, "data-pinned": pinned, onClick: click, "aria-expanded": open, title: T("密钥保险库", "Secret vault") },
          I.lock(15),
          count === null ? null : h("span", { className: "dv-count" }, String(count))),
        open ? h("div", { className: "dv-pop", role: "dialog", "aria-label": T("密钥保险库", "Secret vault") },
          jsx.jsx(VaultPanel, { onCount: setCount, headerExtra: pinBtn })) : null);
    }

    const summary = () => T("密钥保险库 · 只写不读 · 输出自动打码", "Secret vault · write-only · output redaction");
    const render = (props) => (props && props.view === "summary" ? summary() : jsx.jsx(VaultPanel, { page: true }));

    function apply(ctx) {
      ctx.slots.inject("plugins.row.config", () =>
        ctx.slots.register({ name: "plugins.row.config", key: "dsh-vault#vault" }, render));
      ctx.slots.inject("plugins.bundle.config", () =>
        ctx.slots.register({ name: "plugins.bundle.config", key: "dsh-vault" }, render));
      ctx.slots.inject("conversation.session.header.utilities", () =>
        ctx.slots.register({ name: "conversation.session.header.utilities", id: "dsh-vault", order: 50 }, VaultHeaderButton));
    }
    exports.apply = apply;
    exports.inject = ["slots"];
    return module.exports;
  },
});
