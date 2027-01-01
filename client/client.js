window.__ModuleLoader__.load({
  id: "dsh-safe-cleanup",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useCallback } = React;

    const API_BASE = "dsh-safe-cleanup/api";

    function apiUrl(path) {
      const suffix = String(path || "").replace(/^\/+/, "");
      const relative = suffix ? API_BASE + "/" + suffix : API_BASE;
      if (typeof document === "undefined" || !document.baseURI) return "/" + relative;
      try {
        return new URL(relative, document.baseURI).pathname;
      } catch (e) {
        return "/" + relative;
      }
    }

    async function api(path, method, body) {
      const response = await fetch(apiUrl(path), {
        method: method || "GET",
        headers: {
          "x-dsh-safe-cleanup": "1",
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        credentials: "same-origin",
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }
      if (!response.ok) {
        const err = new Error((data && data.error) || "请求失败（HTTP " + response.status + "）");
        err.status = response.status;
        err.body = data;
        throw err;
      }
      return data;
    }

    function formatSize(bytes) {
      const n = Number(bytes) || 0;
      if (n < 1024) return n + " B";
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
      if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + " MB";
      return (n / 1024 / 1024 / 1024).toFixed(2) + " GB";
    }

    function lookup(dict, key) {
      let cur = dict;
      for (const seg of String(key).split(".")) {
        if (cur == null || typeof cur !== "object") return undefined;
        cur = cur[seg];
      }
      return typeof cur === "string" ? cur : undefined;
    }

    function makeT(locale, fallbackLocale) {
      return function t(key, vars) {
        let out = lookup(locale, key);
        if (out === undefined) out = lookup(fallbackLocale, key);
        if (out === undefined) return key;
        if (!vars) return out;
        return out.replace(/\{(\w+)\}/g, (m, name) => (vars[name] !== undefined ? String(vars[name]) : m));
      };
    }

    function pickLocale(data) {
      const locales = (data && data.locales) || {};
      let code = (data && data.locale) || "zh";
      try {
        if (typeof navigator !== "undefined" && navigator.language) {
          if (/^zh/i.test(navigator.language) && locales.zh) code = "zh";
          else if (!/^zh/i.test(navigator.language) && locales.en) code = "en";
        }
      } catch (e) { /* keep server default */ }
      if (!locales[code]) code = locales.zh ? "zh" : Object.keys(locales)[0] || "zh";
      return { code, locale: locales[code] || {}, en: locales.en || {} };
    }

    const S = {
      root: {
        display: "flex", flexDirection: "column", gap: "14px", maxWidth: "1040px",
        color: "var(--dsw-alias-label-primary, inherit)", fontSize: "13px", lineHeight: 1.55,
        paddingBottom: "24px",
      },
      header: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" },
      title: { margin: 0, fontSize: "18px", fontWeight: 600, letterSpacing: "0.01em" },
      subtitle: { margin: "4px 0 0", fontSize: "12px", color: "var(--dsw-alias-label-secondary, #6b7280)" },
      card: {
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))",
        borderRadius: "var(--dsw-radius-md, 12px)", padding: "14px",
        display: "flex", flexDirection: "column", gap: "10px", background: "transparent", minWidth: 0,
      },
      row: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" },
      between: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" },
      muted: { color: "var(--dsw-alias-label-secondary, #6b7280)", fontSize: "12px", margin: 0 },
      faint: { color: "var(--dsw-alias-label-tertiary, #9ca3af)", fontSize: "12px", margin: 0 },
      strong: { fontSize: "14px", fontWeight: 600 },
      btn: {
        appearance: "none", borderRadius: "8px", padding: "6px 12px", fontSize: "12px", cursor: "pointer",
        whiteSpace: "nowrap", background: "transparent",
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.35))",
        color: "var(--dsw-alias-label-primary, inherit)",
      },
      primaryBtn: {
        appearance: "none", border: "none", borderRadius: "8px", padding: "7px 14px", fontSize: "13px",
        fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap",
        background: "var(--dsw-alias-state-business-primary, #3b82f6)",
        color: "var(--dsw-alias-label-primary-foreground, #fff)",
      },
      dangerBtn: {
        appearance: "none", borderRadius: "8px", padding: "6px 12px", fontSize: "12px", cursor: "pointer",
        whiteSpace: "nowrap", background: "transparent",
        border: "1px solid var(--dsw-alias-state-error-primary, #d14343)",
        color: "var(--dsw-alias-state-error-primary, #d14343)",
      },
      disabled: { opacity: 0.5, cursor: "not-allowed" },
      tabs: {
        display: "flex", gap: "4px", borderBottom: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25))",
      },
      tab: {
        appearance: "none", background: "transparent", border: "none", cursor: "pointer",
        padding: "8px 12px", fontSize: "13px", color: "var(--dsw-alias-label-secondary, #6b7280)",
        borderBottom: "2px solid transparent", marginBottom: "-1px",
      },
      tabActive: {
        color: "var(--dsw-alias-label-primary, inherit)", fontWeight: 600,
        borderBottom: "2px solid var(--dsw-alias-state-business-primary, #3b82f6)",
      },
      badge: {
        display: "inline-flex", alignItems: "center", padding: "1px 7px", borderRadius: "6px", fontSize: "11px",
        background: "var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.14))",
        color: "var(--dsw-alias-label-secondary, #6b7280)", whiteSpace: "nowrap",
      },
      badgeOk: {
        display: "inline-flex", alignItems: "center", padding: "1px 7px", borderRadius: "999px", fontSize: "11px",
        border: "1px solid currentColor", color: "var(--dsw-alias-state-success-primary, #1f9d63)", whiteSpace: "nowrap",
      },
      badgeWarn: {
        display: "inline-flex", alignItems: "center", padding: "1px 7px", borderRadius: "999px", fontSize: "11px",
        border: "1px solid currentColor", color: "var(--dsw-alias-state-warning-primary, #b7791f)", whiteSpace: "nowrap",
      },
      badgeDanger: {
        display: "inline-flex", alignItems: "center", padding: "1px 7px", borderRadius: "999px", fontSize: "11px",
        border: "1px solid currentColor", color: "var(--dsw-alias-state-error-primary, #d14343)", whiteSpace: "nowrap",
      },
      error: {
        border: "1px solid var(--dsw-alias-state-error-primary, #d14343)",
        color: "var(--dsw-alias-state-error-primary, #d14343)",
        borderRadius: "10px", padding: "10px 12px", fontSize: "12px", wordBreak: "break-word",
      },
      notice: {
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28))",
        borderRadius: "10px", padding: "10px 12px", fontSize: "12px", wordBreak: "break-word",
      },
      warnBanner: {
        border: "1px solid var(--dsw-alias-state-warning-primary, #b7791f)",
        color: "var(--dsw-alias-state-warning-primary, #b7791f)",
        borderRadius: "10px", padding: "8px 12px", fontSize: "12px", cursor: "pointer",
      },
      statGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px" },
      stat: {
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22))",
        borderRadius: "10px", padding: "10px 12px", display: "flex", flexDirection: "column", gap: "2px", minWidth: 0,
      },
      statLabel: { fontSize: "11px", color: "var(--dsw-alias-label-secondary, #6b7280)" },
      statValue: { fontSize: "16px", fontWeight: 600 },
      layout: { display: "flex", gap: "14px", alignItems: "flex-start", flexWrap: "wrap" },
      cats: { display: "flex", flexDirection: "column", gap: "4px", width: "240px", flex: "0 0 auto" },
      catItem: {
        appearance: "none", textAlign: "left", background: "transparent", cursor: "pointer",
        border: "1px solid transparent", borderRadius: "8px", padding: "8px 10px", color: "inherit",
        display: "flex", flexDirection: "column", gap: "2px", fontSize: "12px",
      },
      catItemActive: {
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.4))",
        background: "var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.10))",
      },
      catItemReadonly: { opacity: 0.8 },
      detail: { flex: "1 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: "8px" },
      input: {
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.35))",
        borderRadius: "8px", padding: "6px 10px", fontSize: "12px", minWidth: "180px",
        background: "transparent", color: "inherit",
      },
      tableWrap: { overflowX: "auto", border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22))", borderRadius: "10px" },
      table: { width: "100%", borderCollapse: "collapse", fontSize: "12px" },
      th: {
        textAlign: "left", padding: "7px 8px", fontWeight: 500, whiteSpace: "nowrap",
        color: "var(--dsw-alias-label-secondary, #6b7280)",
        borderBottom: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.25))",
      },
      td: {
        padding: "7px 8px", textAlign: "left", verticalAlign: "top",
        borderBottom: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.14))",
      },
      pathCell: { wordBreak: "break-all", fontFamily: "var(--dsw-font-mono, ui-monospace, monospace)", fontSize: "11px" },
      overlay: {
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex",
        alignItems: "center", justifyContent: "center", padding: "16px", zIndex: 1000,
      },
      modal: {
        background: "var(--dsw-alias-bg-layer-1, #fff)", color: "var(--dsw-alias-label-primary, inherit)",
        border: "1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.3))",
        borderRadius: "12px", padding: "18px", maxWidth: "560px", width: "100%",
        maxHeight: "80vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: "10px",
        boxShadow: "0 12px 40px rgba(0,0,0,0.18)",
      },
      empty: { padding: "24px 12px", textAlign: "center", color: "var(--dsw-alias-label-secondary, #6b7280)", fontSize: "12px" },
    };

    function ShieldIcon(props) {
      const size = (props && props.size) || 16;
      return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": true },
        h("path", { d: "M12 3 19 6v5c0 5-3 8.2-7 10-4-1.8-7-5-7-10V6z", stroke: "currentColor", strokeWidth: 1.8, strokeLinejoin: "round" }),
        h("path", { d: "m9 12 2.2 2.2L15.5 10", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" }));
    }

    function riskBadge(t, risk) {
      const style = risk === "safe" ? S.badgeOk : risk === "caution" ? S.badgeWarn : S.badgeDanger;
      return h("span", { style }, t("risk." + (risk || "safe")));
    }

    function formatTime(value) {
      if (!value) return "";
      try { return new Date(value).toLocaleString(); } catch (e) { return String(value); }
    }

    function SafeCleanupPanel() {
      const [data, setData] = useState(null);
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState("");
      const [notice, setNotice] = useState("");
      const [selected, setSelected] = useState([]);
      const [category, setCategory] = useState("all");
      const [query, setQuery] = useState("");
      const [riskOnly, setRiskOnly] = useState(false);
      const [tab, setTab] = useState("scan");
      const [confirmOpen, setConfirmOpen] = useState(false);
      const [result, setResult] = useState(null);
      const [purgeStage, setPurgeStage] = useState(0);

      const picked = pickLocale(data);
      const t = useCallback(makeT(picked.locale, picked.en), [data]);

      const applyState = useCallback((next, keepSelection) => {
        setData(next);
        if (!keepSelection) {
          const ids = next && next.view && Array.isArray(next.view.selections) ? next.view.selections : [];
          setSelected(ids);
        }
      }, []);

      useEffect(() => {
        let alive = true;
        setLoading(true);
        api("state", "GET")
          .then((next) => { if (alive) applyState(next, false); })
          .catch((e) => { if (alive) setError(e && e.message ? e.message : String(e)); })
          .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
      }, [applyState]);

      const report = data && data.report ? data.report : null;
      const view = data && data.view ? data.view : null;
      const items = report && Array.isArray(report.items) ? report.items : [];
      const protectedItems = report && Array.isArray(report.protectedItems) ? report.protectedItems : [];
      const categories = report && Array.isArray(report.categories) ? report.categories : [];
      const selectedSet = new Set(selected);
      const selectable = items.filter((x) => x.selectable);
      const selectedItems = selectable.filter((x) => selectedSet.has(x.id));
      const selectedBytes = selectedItems.reduce((sum, x) => sum + (Number(x.size) || 0), 0);
      const selectedRisky = selectedItems.filter((x) => x.risk === "risk");

      function errText(e) { return e && e.message ? e.message : String(e); }

      function doScan() {
        setBusy(true); setError(""); setNotice(""); setResult(null);
        api("scan", "POST", {})
          .then((next) => {
            applyState(next, false);
            setCategory("all"); setRiskOnly(false); setQuery("");
          })
          .catch((e) => setError(errText(e)))
          .finally(() => setBusy(false));
      }

      function toggleItem(id) {
        setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.concat([id])));
      }

      function selectAllSafe() {
        const ids = selectable.filter((x) => x.risk === "safe").map((x) => x.id);
        setSelected(ids);
      }

      function selectSafeInCategory() {
        if (category === "all" || category === "protected") return;
        const ids = new Set(selected);
        for (const x of selectable) if (x.category === category) ids.add(x.id);
        for (const x of selectable) if (x.category === category && x.risk !== "safe") ids.delete(x.id);
        setSelected([...ids]);
      }

      function doApply() {
        if (!report || !report.planId) { setError(t("messages.noPlan")); return; }
        const ids = selectedItems.map((x) => x.id);
        if (!ids.length) { setError(t("messages.nothingSelected")); return; }
        setBusy(true); setError(""); setNotice("");
        api("apply", "POST", { planId: report.planId, selectedIds: ids })
          .then((res) => {
            setResult(res.result || null);
            applyState(res.state, false);
            setConfirmOpen(false);
          })
          .catch((e) => setError(errText(e)))
          .finally(() => setBusy(false));
      }

      function doRestore(batchId) {
        setBusy(true); setError(""); setNotice(""); setResult(null);
        api("restore", "POST", { batchId })
          .then((res) => {
            const r = res.result || {};
            if (r.ok === false) setError(r.reason || r.message || t("messages.failed"));
            else setNotice(r.message || t("messages.batchRestored", { id: batchId }));
            applyState(res.state, true);
          })
          .catch((e) => setError(errText(e)))
          .finally(() => setBusy(false));
      }

      function doPurge() {
        setBusy(true); setError(""); setNotice("");
        api("purge", "POST", { confirm: true, secondConfirm: true })
          .then((res) => {
            const r = res.result || {};
            if (r.ok === false) setError(r.reason || t("messages.purgeForbidden"));
            else setNotice(r.message || t("messages.purged", { n: r.removed || 0 }));
            applyState(res.state, true);
            setPurgeStage(0);
          })
          .catch((e) => setError(errText(e)))
          .finally(() => setBusy(false));
      }

      const q = query.trim().toLowerCase();
      let rows;
      if (category === "protected") {
        rows = protectedItems.filter((x) => !q || String(x.path || "").toLowerCase().includes(q));
      } else {
        rows = items.filter((x) => {
          if (category !== "all" && x.category !== category) return false;
          if (riskOnly && x.risk === "safe") return false;
          if (!q) return true;
          return String(x.path || "").toLowerCase().includes(q) || String(x.reason || "").toLowerCase().includes(q);
        });
      }
      const readOnlyTable = category === "protected";

      const header = h("div", { style: S.header },
        h("div", null,
          h("h1", { style: S.title }, t("panel.title")),
          h("p", { style: S.subtitle }, t("panel.subtitle"))),
        h("div", { style: S.row },
          h("button", { style: Object.assign({}, S.primaryBtn, busy ? S.disabled : {}), disabled: busy, onClick: doScan },
            t(report ? "actions.rescan" : "actions.scan"))));

      if (loading) {
        return h("div", { style: S.root }, header, h("div", { style: S.empty }, t("status.scanning")));
      }

      const tabs = h("div", { style: S.tabs },
        h("button", { style: Object.assign({}, S.tab, tab === "scan" ? S.tabActive : {}), onClick: () => setTab("scan") },
          t("categories.all")),
        h("button", { style: Object.assign({}, S.tab, tab === "trash" ? S.tabActive : {}), onClick: () => setTab("trash") },
          t("actions.viewTrash") + (data && data.batches && data.batches.length ? " (" + data.batches.length + ")" : "")));

      const errorBox = error
        ? h("div", { style: S.error, role: "alert" }, error, " ",
            h("button", { style: Object.assign({}, S.btn, { padding: "2px 8px", marginLeft: "6px" }), onClick: () => setError("") }, t("actions.cancel")))
        : null;
      const noticeBox = notice ? h("div", { style: S.notice }, notice) : null;

      const stats = report
        ? h("div", { style: S.statGrid },
            h("div", { style: S.stat }, h("span", { style: S.statLabel }, t("status.reclaimable")),
              h("span", { style: S.statValue }, formatSize(report.summary.reclaimableBytes))),
            h("div", { style: S.stat }, h("span", { style: S.statLabel }, t("table.count")),
              h("span", { style: S.statValue }, String(report.summary.totalItems))),
            h("div", { style: S.stat }, h("span", { style: S.statLabel }, t("status.protectedCount")),
              h("span", { style: S.statValue }, String(report.summary.protectedCount))),
            h("div", { style: S.stat }, h("span", { style: S.statLabel }, t("status.discoveredPlugins")),
              h("span", { style: S.statValue }, String(report.summary.pluginsFound))),
            h("div", { style: S.stat }, h("span", { style: S.statLabel }, t("status.elapsedLabel")),
              h("span", { style: S.strong }, t("status.elapsed", { ms: report.summary.elapsedMs }))))
        : null;

      const trashView = h("div", { style: S.card },
        h("div", { style: S.between },
          h("span", { style: S.strong }, t("actions.viewTrash")),
          h("button", {
            style: Object.assign({}, S.dangerBtn, (!data || !data.batches || !data.batches.length || busy) ? S.disabled : {}),
            disabled: busy || !data || !data.batches || !data.batches.length,
            onClick: () => setPurgeStage(1),
          }, t("actions.purgeTrash"))),
        purgeStage > 0
          ? h("div", { style: S.warnBanner },
              h("p", { style: { margin: "0 0 8px" } }, purgeStage === 1 ? t("confirm.purgeBody") : t("confirm.purgeFinal")),
              h("div", { style: S.row },
                h("button", { style: S.dangerBtn, disabled: busy, onClick: () => (purgeStage === 1 ? setPurgeStage(2) : doPurge()) },
                  purgeStage === 1 ? t("actions.confirm") : t("actions.confirmPurge")),
                h("button", { style: S.btn, disabled: busy, onClick: () => setPurgeStage(0) }, t("actions.cancel"))))
          : null,
        !data || !data.batches || !data.batches.length
          ? h("div", { style: S.empty }, t("messages.quarantineEmpty"))
          : h("div", { style: S.tableWrap },
              h("table", { style: S.table },
                h("thead", null, h("tr", null,
                  h("th", { style: S.th }, t("table.path")),
                  h("th", { style: S.th }, t("table.createdAt")),
                  h("th", { style: S.th }, t("table.count")),
                  h("th", { style: S.th }, t("table.size")),
                  h("th", { style: S.th }, ""))),
                h("tbody", null, data.batches.map((b) => h("tr", { key: b.batchId },
                  h("td", { style: S.td }, b.batchId),
                  h("td", { style: S.td }, formatTime(b.createdAt)),
                  h("td", { style: S.td }, String(b.count)),
                  h("td", { style: S.td }, formatSize(b.totalBytes)),
                  h("td", { style: S.td },
                    b.restoredAt
                      ? h("span", { style: S.badgeOk }, t("messages.restored"))
                      : h("button", { style: Object.assign({}, S.btn, busy ? S.disabled : {}), disabled: busy, onClick: () => doRestore(b.batchId) },
                          t("actions.restore")))))))));

      const scanView = !report
        ? h("div", { style: S.card }, h("div", { style: S.empty }, t("status.idle")))
        : h(React.Fragment, null,
            stats,
            view && view.riskBanner
              ? h("div", { style: S.warnBanner, role: "button", onClick: () => setRiskOnly((v) => !v) },
                  t("risk.riskBanner", { n: view.riskyUnchecked }))
              : null,
            result
              ? h("div", { style: S.notice },
                  h("div", { style: { fontWeight: 600, marginBottom: "4px" } }, result.message || ""),
                  Array.isArray(result.results) && result.results.length
                    ? h("div", { style: { maxHeight: "160px", overflowY: "auto" } }, result.results.map((r, i) =>
                        h("div", { key: i, style: { fontSize: "11px", wordBreak: "break-all" } },
                          "[" + r.status + "] " + r.path + (r.reason ? " — " + r.reason : ""))))
                    : null)
              : null,
            h("div", { style: S.layout },
              h("div", { style: S.cats },
                h("button", {
                  style: Object.assign({}, S.catItem, category === "all" ? S.catItemActive : {}),
                  onClick: () => { setCategory("all"); setRiskOnly(false); },
                }, h("span", { style: S.strong }, t("categories.all")),
                   h("span", { style: S.muted }, String(items.length) + " · " + formatSize(report.summary.reclaimableBytes))),
                categories.map((c) => h("button", {
                  key: c.id,
                  style: Object.assign({}, S.catItem, category === c.id ? S.catItemActive : {}, c.readOnly ? S.catItemReadonly : {}),
                  onClick: () => { setCategory(c.id); setRiskOnly(false); },
                },
                  h("span", { style: S.strong }, c.label || t("categories." + c.id)),
                  h("span", { style: S.muted },
                    t("table.count") + " " + String(c.count) + " · " + formatSize(c.size) + (c.readOnly ? " · " + t("protection.readOnly") : ""))))),
              h("div", { style: S.detail },
                h("div", { style: S.between },
                  h("div", { style: S.row },
                    h("input", {
                      style: S.input, type: "search", value: query, placeholder: t("table.search"),
                      onChange: (e) => setQuery(e.target.value),
                    }),
                    riskOnly ? h("span", { style: S.badgeWarn }, t("risk.risk") + " / " + t("risk.caution")) : null),
                  h("div", { style: S.row },
                    h("span", { style: S.muted }, t("table.selected") + ": " + selectedItems.length + " · " + formatSize(selectedBytes)),
                    readOnlyTable ? null : h("button", { style: S.btn, onClick: selectAllSafe, disabled: busy }, t("actions.selectAllSafe")),
                    readOnlyTable || category === "all" ? null : h("button", { style: S.btn, onClick: selectSafeInCategory, disabled: busy }, t("actions.selectSafeInCategory")),
                    readOnlyTable ? null : h("button", { style: S.btn, onClick: () => setSelected([]), disabled: busy || !selected.length }, t("actions.clearSelection")),
                    readOnlyTable ? null : h("button", {
                      style: Object.assign({}, S.primaryBtn, (busy || !selectedItems.length) ? S.disabled : {}),
                      disabled: busy || !selectedItems.length,
                      onClick: () => setConfirmOpen(true),
                    }, t("actions.cleanSelected")))),
                h("div", { style: S.tableWrap },
                  h("table", { style: S.table },
                    h("thead", null, h("tr", null,
                      h("th", { style: S.th }, t("table.selected")),
                      h("th", { style: S.th }, t("table.path")),
                      h("th", { style: S.th }, t("table.size")),
                      h("th", { style: S.th }, t("table.category")),
                      h("th", { style: S.th }, t("table.risk")),
                      h("th", { style: S.th }, t("table.reason")),
                      h("th", { style: S.th }, t("table.protectionReason")))),
                    h("tbody", null,
                      rows.length === 0
                        ? h("tr", null, h("td", { style: S.empty, colSpan: 7 }, t("table.empty")))
                        : rows.map((x) => {
                            const ro = !x.selectable;
                            const checked = !ro && selectedSet.has(x.id);
                            return h("tr", { key: x.id },
                              h("td", { style: S.td },
                                h("input", {
                                  type: "checkbox", checked, disabled: ro || readOnlyTable || busy,
                                  onChange: () => toggleItem(x.id),
                                  "aria-label": x.path,
                                })),
                              h("td", { style: Object.assign({}, S.td, S.pathCell) }, x.path),
                              h("td", { style: S.td }, formatSize(x.size)),
                              h("td", { style: S.td }, t("categories." + x.category)),
                              h("td", { style: S.td }, riskBadge(t, x.risk)),
                              h("td", { style: S.td }, x.reason || "", x.risk !== "safe" && x.riskReason
                                ? h("div", { style: S.faint }, t("risk.whyRisk") + ": " + x.riskReason) : null),
                              h("td", { style: S.td }, x.protectionReason || ""));
                          })))))));

      const confirmDialog = confirmOpen && report
        ? h("div", { style: S.overlay, role: "dialog", "aria-label": t("confirm.title") },
            h("div", { style: S.modal },
              h("h2", { style: { margin: 0, fontSize: "15px" } }, t("confirm.title")),
              h("p", { style: { margin: 0 } }, t("confirm.body", { count: selectedItems.length, size: formatSize(selectedBytes) })),
              h("p", { style: S.muted }, t("confirm.moveToTrash")),
              selectedRisky.length
                ? h("div", { style: S.warnBanner },
                    h("div", { style: { marginBottom: "4px" } }, t("risk.riskyInConfirm")),
                    selectedRisky.map((x) => h("div", { key: x.id, style: { fontSize: "11px", wordBreak: "break-all" } }, x.path)))
                : null,
              h("div", { style: S.row },
                h("button", { style: Object.assign({}, S.primaryBtn, busy ? S.disabled : {}), disabled: busy, onClick: doApply }, t("actions.confirm")),
                h("button", { style: S.btn, disabled: busy, onClick: () => setConfirmOpen(false) }, t("actions.cancel")))))
        : null;

      return h("div", { style: S.root },
        header,
        errorBox,
        noticeBox,
        tabs,
        tab === "scan" ? scanView : trashView,
        confirmDialog);
    }

    const name = "dsh-safe-cleanup";
    const inject = ["slots"];

    function apply(ctx) {
      ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: "dsh-safe-cleanup",
        order: 60,
        label: () => "安全清理",
      }, SafeCleanupPanel));
      ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
        name: "settings.section.icon",
        id: "dsh-safe-cleanup",
      }, (owner) => h(ShieldIcon, { size: (owner && owner.size) || 16 })));
    }

    exports.name = name;
    exports.inject = inject;
    exports.apply = apply;
    exports.__apiUrl = apiUrl;
    exports.__formatSize = formatSize;
    return module.exports;
  },
});
