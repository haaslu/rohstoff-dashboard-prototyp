/* Rohstoff-Dashboard Prototyp: statisches HTML/JS, Daten aus Supabase. */
(() => {
  "use strict";
  const cfg = window.APP_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const fmtNum = (v, d) => v == null || !isFinite(v) ? "–" : v.toLocaleString("de-CH", { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString("de-CH") : "–";
  const decimals = (v) => Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 2 : 4;
  const pct = (a, b) => (a != null && b) ? (a / b - 1) * 100 : null;
  const pctHtml = (p) => p == null ? "–" : `<span class="${p > 0 ? "up" : p < 0 ? "down" : ""}">${p > 0 ? "+" : ""}${fmtNum(p, 1)} %</span>`;

  const state = {
    materials: [], series: [], obs: {}, news: {}, view: "overview",
    refDate: localStorage.getItem("refDate") || isoMonthsAgo(12),
    chf: localStorage.getItem("chf") === "1",
    charts: [],
  };

  function isoMonthsAgo(m) { const d = new Date(); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 10); }

  // ---------- Auth ----------
  async function init() {
    const { data } = await sb.auth.getSession();
    if (data.session) await showApp(); else showLogin();
    sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") showLogin(); });
  }
  function showLogin() { $("#app-view").hidden = true; $("#login-view").hidden = false; }

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#login-error").textContent = "";
    let user = $("#login-user").value.trim();
    if (!user.includes("@")) user = `${user}@${cfg.loginDomain}`;
    const { error } = await sb.auth.signInWithPassword({ email: user, password: $("#login-pass").value });
    if (error) { $("#login-error").textContent = "Anmeldung fehlgeschlagen. Benutzername oder Passwort prüfen."; return; }
    $("#login-pass").value = "";
    await showApp();
  });
  $("#logout-btn").addEventListener("click", () => sb.auth.signOut());
  $("#pw-btn").addEventListener("click", () => { $("#pw-msg").textContent = ""; $("#pw-dialog").showModal(); });
  $("#pw-cancel").addEventListener("click", () => $("#pw-dialog").close());
  $("#pw-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: $("#pw-new").value });
    $("#pw-msg").textContent = error ? `Fehler: ${error.message}` : "Passwort gespeichert.";
    if (!error) $("#pw-new").value = "";
  });

  // ---------- Daten ----------
  async function fetchAllObs(seriesId) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("observations").select("obs_date,value,comment")
        .eq("series_id", seriesId).order("obs_date").range(from, from + 999);
      if (error) throw error;
      rows.push(...data.map((r) => ({ d: r.obs_date, v: Number(r.value), c: r.comment })));
      if (data.length < 1000) break;
    }
    return rows;
  }

  async function loadData() {
    const [m, s, n, l] = await Promise.all([
      sb.from("materials").select("*").order("sort"),
      sb.from("series").select("*").order("sort"),
      sb.from("news").select("material_id,title,url,source,published_at").order("published_at", { ascending: false }).limit(1000),
      sb.from("ingest_log").select("run_at,job,ok").order("run_at", { ascending: false }).limit(3),
    ]);
    for (const r of [m, s, n, l]) if (r.error) throw r.error;
    state.materials = m.data; state.series = s.data;
    state.news = {};
    for (const it of n.data) (state.news[it.material_id] ??= []).push(it);
    const all = await Promise.all(state.series.map((x) => fetchAllObs(x.id)));
    state.series.forEach((x, i) => { state.obs[x.id] = all[i]; });
    if (l.data.length) {
      const last = l.data[0];
      $("#last-run").textContent = ` · Letzter Datenabruf: ${new Date(last.run_at).toLocaleString("de-CH")}${l.data.some((x) => !x.ok) ? " (mit Fehlern)" : ""}`;
    }
  }

  // Wert am Datum (letzter bekannter Wert davor oder am Datum)
  function valueAt(rows, date) {
    let lo = 0, hi = rows.length - 1, ans = null;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (rows[mid].d <= date) { ans = rows[mid]; lo = mid + 1; } else hi = mid - 1; }
    return ans;
  }

  // Reihe ggf. in CHF umrechnen
  function displayRows(series) {
    const rows = state.obs[series.id] || [];
    if (!state.chf || series.currency !== "USD") return { rows, unit: series.unit };
    const fx = state.obs["fx_usd_chf"] || [];
    const conv = rows.map((r) => { const f = valueAt(fx, r.d) || fx[0]; return f ? { ...r, v: r.v * f.v } : r; });
    return { rows: conv, unit: series.unit.replace("US-Cent", "Rappen").replace("USD", "CHF") + " (umgerechnet)" };
  }

  function stats(rows) {
    if (!rows.length) return null;
    const last = rows[rows.length - 1];
    const dAgo = (m) => { const d = new Date(last.d); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 10); };
    const ref = valueAt(rows, state.refDate);
    return {
      last,
      p3: pct(last.v, valueAt(rows, dAgo(3))?.v),
      p12: pct(last.v, valueAt(rows, dAgo(12))?.v),
      pRef: ref && ref.d !== last.d ? pct(last.v, ref.v) : null,
    };
  }

  // ---------- Rendering ----------
  function disposeCharts() { state.charts.forEach((c) => c.dispose()); state.charts = []; }

  function renderNav() {
    const items = [["overview", "Übersicht"], ...state.materials.map((m) => [m.id, m.name])];
    $("#nav").innerHTML = items.map(([id, name]) =>
      `<button data-view="${esc(id)}" class="${state.view === id ? "active" : ""}">${esc(name)}</button>`).join("");
    $("#nav").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { state.view = b.dataset.view; render(); }));
  }

  function render() {
    disposeCharts();
    renderNav();
    if (state.view === "overview") renderOverview(); else renderMaterial(state.view);
    window.scrollTo(0, 0);
  }

  function mainSeries(materialId) {
    const list = state.series.filter((s) => s.material_id === materialId);
    return list.find((s) => (state.obs[s.id] || []).length) || list[0];
  }

  function renderOverview() {
    const tiles = state.materials.filter((m) => m.id !== "waehrung").map((m) => {
      const s = mainSeries(m.id);
      const { rows, unit } = displayRows(s);
      const st = stats(rows);
      return `<div class="card tile" data-mat="${esc(m.id)}" tabindex="0" role="button">
        <div class="name">${esc(m.name)}</div>
        <div class="sub">${esc(s.name)}${s.is_proxy ? '<span class="proxy">Proxy</span>' : ""}</div>
        ${st ? `<div class="value">${fmtNum(st.last.v, decimals(st.last.v))}</div>
          <div class="sub">${esc(unit)} · Stand ${fmtDate(st.last.d)}</div>
          <div class="deltas"><span>3 M ${pctHtml(st.p3)}</span><span>12 M ${pctHtml(st.p12)}</span><span>seit Ref. ${pctHtml(st.pRef)}</span></div>
          <div class="spark" id="spark-${esc(s.id)}"></div>`
        : `<div class="sub">Noch keine Daten. Manuell erfassen.</div>`}
      </div>`;
    }).join("");

    $("#main").innerHTML = `
      <h2>Marktlage</h2>
      <p class="muted">Veränderungen bis zum letzten verfügbaren Wert. Referenzdatum: ${fmtDate(state.refDate)}.</p>
      <div class="tiles">${tiles}</div>
      <div class="card">
        <h3>Wechselkurse, indexiert (Referenzdatum = 100)</h3>
        <p class="series-meta">Steigt USD/CNY, erhält ein chinesischer Hersteller für denselben USD-Preis mehr Yuan. Quelle: EZB via Frankfurter API, täglich.</p>
        <div id="fx-chart" class="chart"></div>
        <div id="fx-stats" class="stats"></div>
      </div>`;

    document.querySelectorAll(".tile").forEach((t) => {
      const go = () => { state.view = t.dataset.mat; render(); };
      t.addEventListener("click", go);
      t.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    });

    for (const m of state.materials) {
      const s = mainSeries(m.id);
      const el = document.getElementById(`spark-${s.id}`);
      if (!el) continue;
      const { rows } = displayRows(s);
      const cut = isoMonthsAgo(36);
      const data = rows.filter((r) => r.d >= cut).map((r) => [r.d, r.v]);
      const c = echarts.init(el, null, { renderer: "svg" });
      c.setOption({
        animation: false, grid: { left: 0, right: 0, top: 4, bottom: 4 },
        xAxis: { type: "time", show: false }, yAxis: { type: "value", show: false, scale: true },
        series: [{ type: "line", data, showSymbol: false, lineStyle: { width: 2, color: css("--series-1") } }],
      });
      state.charts.push(c);
    }
    renderFx();
  }

  function renderFx() {
    const ids = [["fx_usd_chf", "USD/CHF", "--series-1"], ["fx_usd_cny", "USD/CNY", "--series-2"], ["fx_cny_chf", "CNY/CHF", "--series-3"]];
    const cut = isoMonthsAgo(60);
    const series = []; const statHtml = [];
    for (const [id, name, color] of ids) {
      const rows = state.obs[id] || [];
      const base = valueAt(rows, state.refDate);
      if (!base) continue;
      const data = rows.filter((r) => r.d >= cut).map((r) => [r.d, +(r.v / base.v * 100).toFixed(2)]);
      const last = rows[rows.length - 1];
      const p = pct(last.v, base.v);
      statHtml.push(`<span><b>${name}</b> ${fmtNum(last.v, 4)} · seit Ref. ${p == null ? "–" : (p > 0 ? "+" : "") + fmtNum(p, 1) + " %"}</span>`);
      series.push({
        name, type: "line", data, showSymbol: false, lineStyle: { width: 2, color: css(color) }, itemStyle: { color: css(color) },
        endLabel: { show: true, formatter: name, color: css("--text-primary"), fontSize: 12 },
        emphasis: { focus: "series" },
      });
    }
    if (series.length) series[0].markLine = refMarkLine();
    $("#fx-stats").innerHTML = statHtml.join("");
    const c = echarts.init($("#fx-chart"), null, { renderer: "svg" });
    c.setOption({
      ...baseOption(""),
      grid: { left: 48, right: 72, top: 36, bottom: 30 },
      legend: { top: 0, left: 0, textStyle: { color: css("--text-secondary") }, icon: "roundRect", itemWidth: 12, itemHeight: 4 },
      tooltip: { trigger: "axis", valueFormatter: (v) => fmtNum(v, 1) },
      series,
    });
    state.charts.push(c);
  }

  function refMarkLine() {
    return { symbol: "none", silent: true, label: { formatter: "Referenz", color: css("--text-secondary"), fontSize: 11 },
      lineStyle: { color: css("--ref"), type: "dashed", width: 1 }, data: [{ xAxis: state.refDate }] };
  }

  function baseOption(unit) {
    return {
      animation: false,
      textStyle: { fontFamily: "system-ui, sans-serif" },
      grid: { left: 56, right: 16, top: 36, bottom: 30 },
      xAxis: { type: "time", axisLine: { lineStyle: { color: css("--border") } }, axisLabel: { color: css("--text-secondary") }, splitLine: { show: false } },
      yAxis: { type: "value", scale: true, name: unit, nameTextStyle: { color: css("--text-secondary"), align: "left" },
        axisLabel: { color: css("--text-secondary") }, splitLine: { lineStyle: { color: css("--grid") } } },
      tooltip: { trigger: "axis", axisPointer: { type: "line" } },
    };
  }

  function renderMaterial(id) {
    const m = state.materials.find((x) => x.id === id);
    const list = state.series.filter((s) => s.material_id === id);
    const news = state.news[id] || [];
    $("#main").innerHTML = `
      <h2>${esc(m.name)}</h2>
      <p class="muted">${esc(m.data_note || "")}</p>
      <div class="material">
        <div>${list.map(seriesCard).join("")}</div>
        <aside class="card news">
          <h3>News (letzte 14 Tage)</h3>
          <p class="series-meta">Automatisch per Stichwortsuche (Google News), täglich. Nur Titel und Link.</p>
          ${news.length ? `<ul>${news.slice(0, 40).map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>
            <div class="src">${esc(n.source || "")} · ${fmtDate(n.published_at)}</div></li>`).join("")}</ul>`
          : '<div class="empty">Keine Meldungen gefunden.</div>'}
        </aside>
      </div>`;

    for (const s of list) {
      const { rows, unit } = displayRows(s);
      const el = document.getElementById(`chart-${s.id}`);
      if (el && rows.length) {
        const cut = isoMonthsAgo(60);
        const data = rows.filter((r) => r.d >= cut).map((r) => [r.d, r.v]);
        const c = echarts.init(el, null, { renderer: "svg" });
        c.setOption({
          ...baseOption(unit),
          tooltip: { trigger: "axis", valueFormatter: (v) => `${fmtNum(v, decimals(v))} ${unit}` },
          series: [{ name: s.name, type: "line", data, showSymbol: data.length < 40, symbolSize: 8,
            lineStyle: { width: 2, color: css("--series-1") }, itemStyle: { color: css("--series-1") },
            markLine: refMarkLine() }],
        });
        state.charts.push(c);
      }
      const form = document.getElementById(`form-${s.id}`);
      if (form) form.addEventListener("submit", (e) => saveManual(e, s));
      document.querySelectorAll(`[data-del="${s.id}"]`).forEach((b) => b.addEventListener("click", () => deleteManual(s, b.dataset.date)));
    }
  }

  function seriesCard(s) {
    const { rows, unit } = displayRows(s);
    const st = stats(rows);
    const recent = rows.slice(-12).reverse();
    const src = s.source_url ? `<a href="${esc(s.source_url)}" target="_blank" rel="noopener noreferrer">${esc(s.source)}</a>` : esc(s.source);
    return `<div class="card series-card">
      <div class="series-head">
        <div><h3>${esc(s.name)}${s.is_proxy ? '<span class="proxy">Proxy</span>' : ""}</h3>
          <div class="series-meta">${esc(unit)} · ${esc(s.frequency)} · Quelle: ${src}${s.kind === "manual" ? " · manuelle Erfassung" : ""}</div>
          ${s.note ? `<div class="series-meta">${esc(s.note)}</div>` : ""}</div>
      </div>
      ${st ? `<div class="stats"><span>Letzter Wert <b>${fmtNum(st.last.v, decimals(st.last.v))}</b> (${fmtDate(st.last.d)})</span>
        <span>3 M ${pctHtml(st.p3)}</span><span>12 M ${pctHtml(st.p12)}</span><span>seit Referenz ${pctHtml(st.pRef)}</span></div>
        <div class="chart" id="chart-${esc(s.id)}" role="img" aria-label="Verlauf ${esc(s.name)}"></div>` : '<div class="empty">Noch keine Werte.</div>'}
      ${rows.length ? `<details><summary>Tabelle (letzte 12 Werte)</summary>
        <table class="data"><thead><tr><th>Datum</th><th>Wert</th>${s.kind === "manual" ? "<th>Kommentar / Quelle</th><th></th>" : ""}</tr></thead><tbody>
        ${recent.map((r) => `<tr><td>${fmtDate(r.d)}</td><td class="num">${fmtNum(r.v, decimals(r.v))}</td>${s.kind === "manual"
          ? `<td>${esc(r.c || "")}</td><td><button class="ghost del" data-del="${esc(s.id)}" data-date="${esc(r.d)}">Löschen</button></td>` : ""}</tr>`).join("")}
        </tbody></table></details>` : ""}
      ${s.kind === "manual" ? `<form class="entry" id="form-${esc(s.id)}">
        <label>Datum<input type="date" name="d" required value="${new Date().toISOString().slice(0, 10)}"></label>
        <label>Wert (${esc(s.unit)})<input type="number" name="v" step="any" required></label>
        <label>Kommentar / Quelle<input name="c" maxlength="300" placeholder="z. B. Offerte Lieferant X, Fachartikel"></label>
        <button type="submit">Erfassen</button></form>` : ""}
    </div>`;
  }

  async function saveManual(e, s) {
    e.preventDefault();
    const f = new FormData(e.target);
    const { error } = await sb.from("observations").upsert({
      series_id: s.id, obs_date: f.get("d"), value: Number(f.get("v")), comment: f.get("c") || null,
    }, { onConflict: "series_id,obs_date" });
    if (error) { alertMsg(error.message); return; }
    state.obs[s.id] = await fetchAllObs(s.id);
    render();
  }

  async function deleteManual(s, date) {
    const { error } = await sb.from("observations").delete().eq("series_id", s.id).eq("obs_date", date);
    if (error) { alertMsg(error.message); return; }
    state.obs[s.id] = await fetchAllObs(s.id);
    render();
  }

  function alertMsg(msg) { $("#last-run").textContent = ` · Fehler: ${msg}`; }

  async function showApp() {
    $("#login-view").hidden = true; $("#app-view").hidden = false;
    $("#ref-date").value = state.refDate;
    $("#chf-toggle").checked = state.chf;
    $("#main").innerHTML = '<p class="muted">Daten werden geladen …</p>';
    try { await loadData(); render(); }
    catch (err) { $("#main").innerHTML = `<div class="empty">Daten konnten nicht geladen werden: ${esc(err.message)}</div>`; }
  }

  $("#ref-date").addEventListener("change", (e) => {
    if (!e.target.value) return;
    state.refDate = e.target.value; localStorage.setItem("refDate", state.refDate); render();
  });
  $("#chf-toggle").addEventListener("change", (e) => {
    state.chf = e.target.checked; localStorage.setItem("chf", state.chf ? "1" : "0"); render();
  });
  window.addEventListener("resize", () => state.charts.forEach((c) => c.resize()));

  init();
})();
