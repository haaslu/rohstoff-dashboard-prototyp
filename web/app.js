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
    range: JSON.parse(localStorage.getItem("range") || '{"preset":"3J"}'),
    charts: [],
  };

  function isoMonthsAgo(m) { const d = new Date(); d.setMonth(d.getMonth() - m); return d.toISOString().slice(0, 10); }
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------- Zeitraum ----------
  const PRESETS = [["6M", "6 Monate", 6], ["1J", "1 Jahr", 12], ["3J", "3 Jahre", 36], ["5J", "5 Jahre", 60], ["MAX", "Alles", null]];
  function rangeBounds() {
    const r = state.range;
    if (r.preset === "CUSTOM" && r.from) return { from: r.from, to: r.to || today() };
    const p = PRESETS.find((x) => x[0] === r.preset) || PRESETS[2];
    return { from: p[2] ? isoMonthsAgo(p[2]) : "1900-01-01", to: today() };
  }
  function rangeLabel() {
    const r = state.range;
    if (r.preset === "CUSTOM") { const b = rangeBounds(); return `${fmtDate(b.from)} bis ${fmtDate(b.to)}`; }
    return (PRESETS.find((x) => x[0] === r.preset) || PRESETS[2])[1];
  }
  function inRange(rows) { const b = rangeBounds(); return rows.filter((r) => r.d >= b.from && r.d <= b.to); }
  function setRange(r) { state.range = r; localStorage.setItem("range", JSON.stringify(r)); render(); }

  function rangeBarHtml(opts = { ref: true, chf: true }) {
    const r = state.range; const b = rangeBounds();
    return `<div class="rangebar card" role="group" aria-label="Ansicht einstellen">
      <span class="rangebar-label">Zeitraum</span>
      <div class="seg">${PRESETS.map(([id, label]) =>
        `<button type="button" data-preset="${id}" class="${r.preset === id ? "on" : ""}">${label}</button>`).join("")}</div>
      <span class="rangebar-custom">
        <label>Von <input type="date" id="rng-from" value="${b.from > "1900-01-01" ? b.from : ""}"></label>
        <label>Bis <input type="date" id="rng-to" value="${b.to}"></label>
      </span>
      ${opts.ref ? `<span class="rb-sep"></span>
      <label class="rb-item" title="z. B. Datum der letzten Lieferantenverhandlung. Alle Angaben «seit Referenz» beziehen sich darauf.">Referenzdatum
        <input type="date" id="ref-date" value="${esc(state.refDate)}"></label>` : ""}
      ${opts.chf ? `<label class="rb-item rb-check" title="USD-Preise mit dem jeweiligen Tageskurs in CHF umrechnen"><input type="checkbox" id="chf-toggle" ${state.chf ? "checked" : ""}> Preise in CHF</label>` : ""}
    </div>`;
  }
  function bindRangeBar() {
    document.querySelectorAll(".rangebar [data-preset]").forEach((btn) =>
      btn.addEventListener("click", () => setRange({ preset: btn.dataset.preset })));
    const upd = () => {
      const from = $("#rng-from").value, to = $("#rng-to").value;
      if (from && (!to || from < to)) setRange({ preset: "CUSTOM", from, to: to || today() });
    };
    $("#rng-from")?.addEventListener("change", upd);
    $("#rng-to")?.addEventListener("change", upd);
    $("#ref-date")?.addEventListener("change", (e) => {
      if (!e.target.value) return;
      state.refDate = e.target.value; localStorage.setItem("refDate", state.refDate); render();
    });
    $("#chf-toggle")?.addEventListener("change", (e) => {
      state.chf = e.target.checked; localStorage.setItem("chf", state.chf ? "1" : "0"); render();
    });
  }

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
  $("#pw-btn").addEventListener("click", () => { closeMenus(); $("#pw-msg").textContent = ""; $("#pw-dialog").showModal(); });
  function closeMenus() { document.querySelectorAll(".menu-list").forEach((m) => { m.hidden = true; }); document.querySelectorAll("[aria-expanded]").forEach((b) => b.setAttribute("aria-expanded", "false")); }
  function toggleMenu(btn, list) { const open = list.hidden; closeMenus(); list.hidden = !open; btn.setAttribute("aria-expanded", String(open)); }
  $("#user-btn").addEventListener("click", (e) => { e.stopPropagation(); toggleMenu($("#user-btn"), $("#user-menu")); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".menu")) closeMenus(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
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
    const rr = inRange(rows);
    const vals = rr.map((r) => r.v);
    return {
      last,
      pRange: rr.length > 1 ? pct(rr[rr.length - 1].v, rr[0].v) : null,
      min: vals.length ? Math.min(...vals) : null,
      max: vals.length ? Math.max(...vals) : null,
      p3: pct(last.v, valueAt(rows, dAgo(3))?.v),
      p12: pct(last.v, valueAt(rows, dAgo(12))?.v),
      pRef: ref && ref.d !== last.d ? pct(last.v, ref.v) : null,
    };
  }

  // ---------- Rendering ----------
  function disposeCharts() { state.charts.forEach((c) => c.dispose()); state.charts = []; }

  function renderNav() {
    const rohstoffe = state.materials.filter((m) => m.id !== "waehrung");
    const isMat = rohstoffe.some((m) => m.id === state.view);
    const curMat = rohstoffe.find((m) => m.id === state.view);
    const tab = (id, label) => `<button data-view="${esc(id)}" class="${state.view === id ? "active" : ""}">${esc(label)}</button>`;
    $("#nav").innerHTML = `
      ${tab("overview", "Übersicht")}
      <div class="menu">
        <button id="mat-btn" class="${isMat ? "active" : ""}" aria-haspopup="true" aria-expanded="false">${esc(curMat ? `Rohstoffe: ${curMat.name}` : "Rohstoffe")} ▾</button>
        <div class="menu-list" id="mat-menu" hidden>
          ${rohstoffe.map((m) => `<button data-view="${esc(m.id)}" class="${state.view === m.id ? "active" : ""}">${esc(m.name)}</button>`).join("")}
        </div>
      </div>
      ${tab("waehrung", "Wechselkurse")}
      ${tab("vergleich", "Vergleich")}
      ${tab("rechner", "Teuerungsrechner")}`;
    $("#nav").querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { closeMenus(); state.view = b.dataset.view; render(); }));
    $("#mat-btn").addEventListener("click", (e) => { e.stopPropagation(); toggleMenu($("#mat-btn"), $("#mat-menu")); });
  }

  function render() {
    disposeCharts();
    renderNav();
    if (state.view === "overview") renderOverview();
    else if (state.view === "vergleich") renderCompare();
    else if (state.view === "rechner") renderCalc();
    else renderMaterial(state.view);
    renderPrintHead();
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
          <div class="deltas"><span title="Veränderung im gewählten Zeitraum">Zeitraum ${pctHtml(st.pRange)}</span><span title="Veränderung seit dem Referenzdatum oben rechts">seit Ref. ${pctHtml(st.pRef)}</span></div>
          <div class="spark" id="spark-${esc(s.id)}"></div>
          <div class="tile-cta">Details ansehen →</div>`
        : `<div class="sub">Noch keine Daten. Manuell erfassen.</div>`}
      </div>`;
    }).join("");

    $("#main").innerHTML = `
      <div class="page-head"><div><h2>Marktlage</h2>
      <p class="muted">Klicken Sie auf ein Material für Details und News. Zeitraum: ${esc(rangeLabel())} · Referenzdatum: ${fmtDate(state.refDate)}.</p></div></div>
      ${rangeBarHtml()}
      <div class="tiles">${tiles}</div>
      <div class="card">
        <h3>Wechselkurse, indexiert (Referenzdatum = 100)</h3>
        <p class="series-meta">Steigt USD/CNY, erhält ein chinesischer Hersteller für denselben USD-Preis mehr Yuan. Quelle: EZB via Frankfurter API, täglich.</p>
        <div id="fx-chart" class="chart"></div>
        <div id="fx-stats" class="stats"></div>
      </div>`;

    bindRangeBar();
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
      const data = inRange(rows).map((r) => [r.d, r.v]);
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
    const series = []; const statHtml = [];
    for (const [id, name, color] of ids) {
      const rows = state.obs[id] || [];
      const base = valueAt(rows, state.refDate);
      if (!base) continue;
      const data = inRange(rows).map((r) => [r.d, +(r.v / base.v * 100).toFixed(2)]);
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
    const b = rangeBounds();
    if (state.refDate < b.from || state.refDate > b.to) return undefined;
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
      <div class="page-head"><button type="button" class="ghost back" id="back-btn">← Übersicht</button>
      <div><h2>${esc(m.name)}</h2><p class="muted">${esc(m.data_note || "")}</p></div></div>
      ${rangeBarHtml()}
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

    bindRangeBar();
    $("#back-btn").addEventListener("click", () => { state.view = "overview"; render(); });
    for (const s of list) {
      const { rows, unit } = displayRows(s);
      const el = document.getElementById(`chart-${s.id}`);
      if (el && rows.length) {
        const data = inRange(rows).map((r) => [r.d, r.v]);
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
        <span title="Erster bis letzter Wert im gewählten Zeitraum">Im Zeitraum ${pctHtml(st.pRange)}</span>
        <span>Spanne ${fmtNum(st.min, decimals(st.min ?? 0))} – ${fmtNum(st.max, decimals(st.max ?? 0))}</span>
        <span>12 M ${pctHtml(st.p12)}</span><span title="Seit dem Referenzdatum oben rechts">seit Referenz ${pctHtml(st.pRef)}</span></div>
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

  // ---------- PDF / Druck ----------
  function viewTitle() {
    if (state.view === "overview") return "Marktlage";
    if (state.view === "vergleich") return "Vergleich";
    if (state.view === "rechner") return "Teuerungsrechner";
    return state.materials.find((m) => m.id === state.view)?.name || "";
  }
  function renderPrintHead() {
    const el = document.createElement("div");
    el.className = "print-head";
    el.innerHTML = `<div class="row">${cfg.logoUrl ? `<img src="${esc(cfg.logoUrl)}" alt="">` : ""}<b>Rohstoff-Dashboard · ${esc(viewTitle())}</b></div>
      <div>Zeitraum: ${esc(rangeLabel())} · Referenz: ${fmtDate(state.refDate)} · erstellt ${new Date().toLocaleDateString("de-CH")}</div>`;
    $("#main").prepend(el);
  }
  $("#pdf-btn").addEventListener("click", () => {
    const old = document.title;
    document.title = `Rohstoff-Dashboard_${viewTitle().replace(/[^\wäöüÄÖÜ-]+/g, "_")}_${today()}`;
    state.charts.forEach((c) => c.resize());
    window.print();
    document.title = old;
  });

  // ---------- Vergleich ----------
  const SLOTS = ["--series-1", "--series-2", "--series-3", "--series-4", "--series-5", "--series-6", "--series-7", "--series-8"];
  function compareSel() {
    let sel = JSON.parse(localStorage.getItem("cmpSel") || "null");
    if (!sel) sel = { cotton_imf: 0, wool_fine_imf: 1, brent_imf: 2, fx_usd_cny: 3 };
    return sel;
  }
  function renderCompare() {
    const sel = compareSel();
    const avail = state.series.filter((s) => (state.obs[s.id] || []).length > 1);
    const used = new Set(Object.values(sel));
    $("#main").innerHTML = `
      <div class="page-head"><div><h2>Vergleich</h2>
      <p class="muted">Mehrere Reihen auf einer gemeinsamen Basis: erster Wert im Zeitraum = 100. Bis zu 8 Reihen gleichzeitig.</p></div></div>
      ${rangeBarHtml({ ref: false, chf: true })}
      <div class="material">
        <div class="card"><div id="cmp-chart" class="chart chart-lg"></div><div id="cmp-stats" class="stats"></div></div>
        <aside class="card no-print"><h3>Reihen wählen</h3>
          ${state.materials.map((m) => {
            const list = avail.filter((s) => s.material_id === m.id);
            if (!list.length) return "";
            return `<div class="pick-group"><div class="pick-title">${esc(m.name)}</div>${list.map((s) => `
              <label class="pick"><input type="checkbox" data-sid="${esc(s.id)}" ${s.id in sel ? "checked" : ""} ${!(s.id in sel) && used.size >= 8 ? "disabled" : ""}>
              <span class="swatch" style="background:${s.id in sel ? css(SLOTS[sel[s.id]]) : "transparent"}"></span>${esc(s.name)}</label>`).join("")}</div>`;
          }).join("")}
        </aside>
      </div>`;
    bindRangeBar();
    document.querySelectorAll("[data-sid]").forEach((cb) => cb.addEventListener("change", () => {
      const cur = compareSel();
      if (cb.checked) { const free = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !Object.values(cur).includes(i)); if (free == null) return; cur[cb.dataset.sid] = free; }
      else delete cur[cb.dataset.sid];
      localStorage.setItem("cmpSel", JSON.stringify(cur)); render();
    }));
    const series = []; const st = [];
    for (const [sid, slot] of Object.entries(sel)) {
      const s = state.series.find((x) => x.id === sid); if (!s) continue;
      const rr = inRange(displayRows(s).rows); if (rr.length < 2) continue;
      const base = rr[0].v;
      const color = css(SLOTS[slot]);
      const short = s.name.replace(/\s*\(.*?\)\s*/g, " ").replace(/ – Proxy/, "").trim();
      series.push({ name: short, type: "line", showSymbol: false, data: rr.map((r) => [r.d, +(r.v / base * 100).toFixed(2)]),
        lineStyle: { width: 2, color }, itemStyle: { color }, emphasis: { focus: "series" } });
      st.push(`<span><span class="swatch" style="background:${color}"></span>${esc(short)} ${pctHtml(pct(rr[rr.length - 1].v, base))}</span>`);
    }
    $("#cmp-stats").innerHTML = st.join("");
    const c = echarts.init($("#cmp-chart"), null, { renderer: "svg" });
    c.setOption({ ...baseOption("Index (Beginn = 100)"),
      legend: { top: 0, left: 0, type: "scroll", textStyle: { color: css("--text-secondary") }, icon: "roundRect", itemWidth: 12, itemHeight: 4 },
      grid: { left: 56, right: 16, top: 56, bottom: 30 },
      tooltip: { trigger: "axis", valueFormatter: (v) => fmtNum(v, 1) },
      series: series.length ? [...series.slice(0, 1).map((x) => ({ ...x, markLine: { symbol: "none", silent: true, label: { show: false },
        lineStyle: { color: css("--text-secondary"), type: "dashed", width: 1 }, data: [{ yAxis: 100 }] } })), ...series.slice(1)] : [] });
    state.charts.push(c);
  }

  // ---------- Teuerungsrechner (Kostentreiber-Korb) ----------
  const DEFAULT_W = { rohstoff: 35, energie: 10, lohn: 30, rest: 25 };
  function calcState() {
    const saved = JSON.parse(localStorage.getItem("calc") || "{}");
    const b = rangeBounds();
    return { sid: saved.sid || "cotton_imf", from: b.from, to: b.to,
      price: saved.price ?? "", demand: saved.demand ?? "", w: { ...DEFAULT_W, ...(saved.w || {}) } };
  }
  function saveCalc(cs) { localStorage.setItem("calc", JSON.stringify(cs)); }

  function compute(cs) {
    const pick = (sid) => {
      const s = state.series.find((x) => x.id === sid); const rows = state.obs[sid] || [];
      const a = valueAt(rows, cs.from) || rows[0]; const b = valueAt(rows, cs.to);
      return s && a && b ? { s, a, b, ratio: b.v / a.v } : null;
    };
    const R = pick(cs.sid), E = pick("brent_imf"), C = pick("cn_cpi_imf"), FX = pick("fx_usd_cny"), CH = pick("fx_usd_chf");
    if (!R || !E || !C || !FX || !CH) return null;
    const w = Object.fromEntries(Object.entries(cs.w).map(([k, v]) => [k, (Number(v) || 0) / 100]));
    const x = FX.a.v / FX.b.v; // >1: Yuan hat aufgewertet, CNY-Kosten werden in USD teurer
    const parts = [
      { key: "rohstoff", label: "Rohstoff", ind: R, contrib: w.rohstoff * (R.ratio - 1) },
      { key: "energie", label: "Energie (Brent)", ind: E, contrib: w.energie * (E.ratio - 1) },
      { key: "lohn", label: "Teuerung China", ind: C, contrib: w.lohn * (C.ratio - 1) },
      { key: "fx", label: "Währung CNY/USD", ind: FX, contrib: (w.lohn * C.ratio + w.rest) * (x - 1), inverse: true },
    ];
    const usd = parts.reduce((a, p) => a + p.contrib, 0);
    const y = CH.b.v / CH.a.v;
    const chf = (1 + usd) * y - 1;
    return { parts, usd, chf, chfEffect: chf - usd, CH, wsum: Object.values(cs.w).reduce((a, v) => a + (Number(v) || 0), 0) };
  }

  const infoBtn = (id) => `<button type="button" class="info-btn" data-info="${id}" aria-expanded="false" aria-controls="info-${id}" title="Erklärung anzeigen">i</button>`;
  const infoBox = (id, html) => `<div class="infobox" id="info-${id}" hidden>${html}</div>`;
  function bindInfo() {
    document.querySelectorAll(".info-btn").forEach((b) => b.addEventListener("click", () => {
      const box = document.getElementById(`info-${b.dataset.info}`); if (!box) return;
      box.hidden = !box.hidden; b.setAttribute("aria-expanded", String(!box.hidden));
    }));
  }

  function renderCalc() {
    const cs = calcState();
    // Pro Material die Hauptreihe mit Daten
    const mats = state.materials.filter((m) => !["waehrung", "china"].includes(m.id))
      .map((m) => ({ m, s: state.series.filter((x) => x.material_id === m.id && (state.obs[x.id] || []).length > 1)[0] }))
      .filter((x) => x.s);
    if (!mats.some((x) => x.s.id === cs.sid)) cs.sid = mats[0]?.s.id;
    const res = compute(cs);
    const pp = (v) => v == null ? "–" : `${v > 0 ? "+" : ""}${fmtNum(v * 100, 1)}`;
    const price = Number(cs.price) || null;
    const demand = cs.demand === "" || cs.demand == null ? null : Number(cs.demand) / 100;
    const matName = mats.find((x) => x.s.id === cs.sid)?.m.name || "Rohstoff";
    const lbl = { rohstoff: matName, energie: "Energie", lohn: "Löhne & Teuerung China", fx: "Wechselkurs Yuan" };
    const why = res ? {
      rohstoff: `${matName} ${res.parts[0].ind.ratio >= 1 ? "stieg" : "sank"} um ${fmtNum(Math.abs(res.parts[0].ind.ratio - 1) * 100, 1)} %.`,
      energie: `Öl (Brent) ${res.parts[1].ind.ratio >= 1 ? "stieg" : "sank"} um ${fmtNum(Math.abs(res.parts[1].ind.ratio - 1) * 100, 1)} %.`,
      lohn: `Die Preise in China stiegen um ${fmtNum((res.parts[2].ind.ratio - 1) * 100, 1)} %.`,
      fx: (() => { const c = res.parts[3].ind.a.v / res.parts[3].ind.b.v - 1; return `Der Yuan ${c >= 0 ? "wurde" : "verlor"} ${fmtNum(Math.abs(c) * 100, 1)} % ${c >= 0 ? "teurer" : "an Wert"} gegenüber dem Dollar.`; })(),
    } : {};

    const ex = res ? (() => {
      const p0 = 100, pUsd = p0 * (1 + res.usd), k0 = res.CH.a.v, k1 = res.CH.b.v;
      return { p0, pUsd, k0, k1, c0: p0 * k0, c1: pUsd * k1 };
    })() : null;
    const info = res ? {
      rohstoff: `Veränderung des Marktpreises für ${esc(matName)} im gewählten Zeitraum, gewichtet mit dem angenommenen Rohstoffanteil am Herstellerpreis (${esc(cs.w.rohstoff)} %). Beispiel: Steigt der Rohstoff um 20 % und macht er 35 % des Preises aus, steigt der Preis dadurch um rund 7 %.`,
      energie: `Energie und Vorprodukte aus Erdöl (z. B. für Polyester, Färben, Transport im Werk), gemessen am Ölpreis Brent, gewichtet mit ${esc(cs.w.energie)} %.`,
      lohn: `Löhne und lokale Kosten des Herstellers in China. Gemessen an der allgemeinen Teuerung in China (IMF), gewichtet mit ${esc(cs.w.lohn)} %.`,
      fx: `Der Hersteller bezahlt Löhne und übrige Kosten in Yuan, verkauft aber in Dollar. Wird der Yuan gegenüber dem Dollar teurer, braucht er mehr Dollar für dieselben Yuan-Kosten und muss den USD-Preis erhöhen. Wird der Yuan billiger, ist es umgekehrt.`,
      chf: `PKZ bezahlt die Lieferanten in <b>US-Dollar</b>, rechnet aber in <b>Franken</b>. Der Franken-Effekt zeigt, wie sich der Dollarkurs auf den Preis in Franken auswirkt.
        <br><br><b>Beispiel mit Ihren Werten:</b> Ein Artikel kostet am Anfang USD ${fmtNum(ex.p0, 2)}. Bei einem Kurs von ${fmtNum(ex.k0, 4)} CHF pro USD sind das CHF ${fmtNum(ex.c0, 2)}.
        Durch die Kostentreiber steigt der Preis auf USD ${fmtNum(ex.pUsd, 2)} (${pp(res.usd)} %). Gleichzeitig ändert sich der Kurs auf ${fmtNum(ex.k1, 4)}. In Franken kostet der Artikel nun CHF ${fmtNum(ex.c1, 2)}, also ${pp(res.chf)} %.
        <br>Die Differenz zwischen ${pp(res.usd)} % (USD) und ${pp(res.chf)} % (CHF) ist der Franken-Effekt: <b>${pp(res.chfEffect)} %-Punkte</b>.
        <br><br>Sinkt der Dollar, wird Ware für PKZ günstiger (negativer Effekt). Steigt er, wird sie teurer. Nicht berücksichtigt sind Devisenabsicherungen von PKZ.`,
    } : {};

    $("#main").innerHTML = `
      <div class="page-head"><div><h2>Teuerungsrechner</h2>
      <p class="muted">Wählen Sie Rohstoff und Zeitraum. Das Diagramm zeigt, wie stark die Kosten eines Herstellers in China gestiegen sind und woher die Erhöhung kommt.</p></div></div>
      <div class="card calc-pick no-print" id="calc-pick">
        <span class="rangebar-label">Rohstoff</span>
        <div class="chips">${mats.map((x) => `<button type="button" class="chip ${x.s.id === cs.sid ? "on" : ""}" data-sid="${esc(x.s.id)}">${esc(x.m.name)}</button>`).join("")}</div>
      </div>
      ${rangeBarHtml({ ref: false, chf: false })}
      ${!res ? '<div class="empty">Für diesen Zeitraum fehlen Daten.</div>' : `
      <div class="card">
        <div class="calc-hero">
          <div><div class="series-meta">Kostenanstieg ${esc(matName)} · ${fmtDate(cs.from > "1900-01-01" ? cs.from : res.parts[0].ind.a.d)} bis ${fmtDate(cs.to)}</div>
            <div class="kpi-xl ${res.usd > 0 ? "up" : "down"}">${pp(res.usd)} %</div>
            <div class="series-meta">in USD, so wie der Hersteller verrechnet${price ? ` · ≈ USD ${fmtNum(price * res.usd, 2)} pro Stück` : ""}</div></div>
          <div class="calc-hero-side"><div class="series-meta">Für PKZ in Franken ${infoBtn("chf2")}</div>${infoBox("chf2", res ? info.chf : "")}
            <div class="kpi ${res.chf > 0 ? "up" : "down"}">${pp(res.chf)} %</div>
            <div class="series-meta">inkl. Dollarkurs ${pp(res.CH.b.v / res.CH.a.v - 1)} %</div></div>
          ${demand != null ? `<div class="calc-hero-side"><div class="series-meta">Forderung Lieferant</div><div class="kpi">${pp(demand)} %</div>
            <div class="series-meta">${demand - res.usd > 0.0005 ? `<span class="up">${pp(demand - res.usd)} %-Punkte nicht erklärt</span>` : `<span class="down">durch Kosten gedeckt</span>`}</div></div>` : ""}
        </div>
        <div id="calc-chart" class="chart calc-chart"></div>
        <p class="series-meta calc-hint">Die Total-Balken sind aus den farbigen Komponenten darüber zusammengesetzt; der schwarze Strich markiert die Summe. Werte unter null (Entlastung) zeigen nach links.</p>
        <ul class="why">${res.parts.map((p) => `<li><b>${esc(lbl[p.key])} ${pp(p.contrib)} %</b> · ${esc(why[p.key])} ${infoBtn(p.key)}${infoBox(p.key, info[p.key])}</li>`).join("")}
          <li><b>Franken-Effekt ${pp(res.chfEffect)} %</b> · Der Dollar ${res.CH.b.v >= res.CH.a.v ? "stieg" : "sank"} gegenüber dem Franken um ${fmtNum(Math.abs(res.CH.b.v / res.CH.a.v - 1) * 100, 1)} %. ${infoBtn("chf")}${infoBox("chf", info.chf)}</li></ul>
      </div>`}
      <details class="card calc-more no-print">
        <summary>Erweiterte Einstellungen (optional): Preis, Forderung, Kostenanteile</summary>
        <form id="calc-form" class="calc-form">
          <div class="three">
            <label>Bisheriger Preis (USD)<input type="number" step="any" name="price" value="${esc(cs.price)}" placeholder="z. B. 24.50"></label>
            <label>Forderung Lieferant (%)<input type="number" step="any" name="demand" value="${esc(cs.demand)}" placeholder="z. B. 8"></label>
          </div>
          <p class="series-meta">Annahme, wie sich der Preis beim Hersteller zusammensetzt (Summe 100 %). Ohne bessere Angaben die Standardwerte belassen.</p>
          <div class="four">
            <label>Rohstoff %<input type="number" name="w_rohstoff" value="${esc(cs.w.rohstoff)}"></label>
            <label>Energie %<input type="number" name="w_energie" value="${esc(cs.w.energie)}"></label>
            <label>Löhne China %<input type="number" name="w_lohn" value="${esc(cs.w.lohn)}"></label>
            <label>Übrige Kosten, Marge %<input type="number" name="w_rest" value="${esc(cs.w.rest)}"></label>
          </div>
          <div class="row"><span class="${res && res.wsum !== 100 ? "error" : "series-meta"}">Summe: ${res ? res.wsum : "–"} %</span>
            <button type="button" class="ghost" id="calc-reset">Standardwerte</button></div>
        </form>
      </details>
      ${res ? `<details class="card calc-more">
        <summary>Herleitung und Datenquellen</summary>
        <table class="data"><thead><tr><th>Komponente</th><th>Indikator</th><th class="num">von</th><th class="num">bis</th><th class="num">Veränderung</th><th class="num">Anteil</th><th class="num">Beitrag</th></tr></thead><tbody>
        ${res.parts.map((p) => `<tr><td>${esc(lbl[p.key])}</td><td>${esc(p.ind.s.name)}<div class="series-meta">${fmtDate(p.ind.a.d)} → ${fmtDate(p.ind.b.d)}</div></td>
          <td class="num">${fmtNum(p.ind.a.v, decimals(p.ind.a.v))}</td><td class="num">${fmtNum(p.ind.b.v, decimals(p.ind.b.v))}</td>
          <td class="num">${p.inverse ? `Yuan ${pp(p.ind.a.v / p.ind.b.v - 1)} %` : `${pp(p.ind.ratio - 1)} %`}</td>
          <td class="num">${p.key === "fx" ? `${Number(cs.w.lohn) + Number(cs.w.rest)} %` : `${cs.w[p.key]} %`}</td><td class="num"><b>${pp(p.contrib)} %</b></td></tr>`).join("")}
        <tr><td>Franken-Effekt</td><td>${esc(res.CH.s.name)}</td><td class="num">${fmtNum(res.CH.a.v, 4)}</td><td class="num">${fmtNum(res.CH.b.v, 4)}</td><td class="num">${pp(res.CH.b.v / res.CH.a.v - 1)} %</td><td class="num">100 %</td><td class="num"><b>${pp(res.chfEffect)} %</b></td></tr>
        </tbody></table>
        <p class="series-meta">Beitrag = Anteil × Veränderung des Indikators. Kosten in Yuan (Löhne, übrige Kosten) werden in USD teurer, wenn der Yuan aufwertet. Monatswerte gelten bis zum letzten verfügbaren Stand; die Teuerung China ist eine Jahresrate des IMF (laufendes Jahr geschätzt). Die Kostenanteile sind Annahmen, keine Herstellerkalkulation.</p>
      </details>` : ""}`;

    bindRangeBar();
    bindInfo();
    document.querySelectorAll(".chip[data-sid]").forEach((b) => b.addEventListener("click", () => {
      const sv = JSON.parse(localStorage.getItem("calc") || "{}"); sv.sid = b.dataset.sid; saveCalc(sv); render();
    }));
    const form = $("#calc-form");
    form.querySelectorAll("input").forEach((el) => el.addEventListener("change", () => {
      const f = new FormData(form); const sv = JSON.parse(localStorage.getItem("calc") || "{}");
      Object.assign(sv, { price: f.get("price"), demand: f.get("demand"),
        w: { rohstoff: f.get("w_rohstoff"), energie: f.get("w_energie"), lohn: f.get("w_lohn"), rest: f.get("w_rest") } });
      saveCalc(sv); state.calcOpen = true; render();
    }));
    if (state.calcOpen) form.closest("details").open = true;
    $("#calc-reset").addEventListener("click", () => { const sv = JSON.parse(localStorage.getItem("calc") || "{}"); sv.w = { ...DEFAULT_W }; saveCalc(sv); state.calcOpen = true; render(); });

    if (res) {
      // Komponenten als eigene Balken; die Total-Balken sind aus denselben farbigen Teilen gestapelt
      const cats = [...res.parts.map((p) => lbl[p.key]), "Total in USD", "Franken-Effekt", "Total in CHF"];
      const nCat = cats.length, iUSD = 4, iFX = 5, iCHF = 6;
      const comp = [css("--series-1"), css("--series-2"), css("--series-3"), css("--series-4")];
      const fxCol = css("--series-7"), usdCol = css("--text-secondary");
      const arr = (pairs) => { const a = Array(nCat).fill("-"); for (const [k, v] of pairs) a[k] = +(v * 100).toFixed(4); return a; };
      const valLabel = (pos) => ({ show: true, position: pos, color: css("--text-primary"), fontWeight: 600,
        formatter: (p) => [iUSD, iCHF].includes(p.dataIndex) ? "" : `${pp(p.value / 100)} %` });
      const series = res.parts.map((p, k) => ({
        name: lbl[p.key], type: "bar", stack: "s", barWidth: "55%",
        data: arr([[k, p.contrib], [iUSD, p.contrib]]),
        itemStyle: { color: comp[k], borderColor: css("--surface-1"), borderWidth: 1 },
        label: valLabel(p.contrib >= 0 ? "right" : "left"),
      }));
      series.push({ name: "Total in USD", type: "bar", stack: "s", data: arr([[iCHF, res.usd]]),
        itemStyle: { color: usdCol, borderColor: css("--surface-1"), borderWidth: 1 }, label: { show: false } });
      series.push({ name: "Franken-Effekt", type: "bar", stack: "s", data: arr([[iFX, res.chfEffect], [iCHF, res.chfEffect]]),
        itemStyle: { color: fxCol, borderColor: css("--surface-1"), borderWidth: 1 }, label: valLabel(res.chfEffect >= 0 ? "right" : "left") });
      // Netto-Summe: schwarzer Strich an der Summe, Wert rechts neben dem Balken
      const posExt = (vals) => vals.filter((v) => v > 0).reduce((a, v) => a + v, 0);
      const extUSD = posExt(res.parts.map((p) => p.contrib));
      const extCHF = posExt([res.usd, res.chfEffect]);
      series.push({ name: "Summe", type: "scatter", symbol: "rect", symbolSize: [4, 34], z: 10, silent: true,
        data: [[+(res.usd * 100).toFixed(4), iUSD], [+(res.chf * 100).toFixed(4), iCHF]], itemStyle: { color: css("--accent") } });
      series.push({ name: "Summenwert", type: "scatter", symbolSize: 0, silent: true,
        data: [[+(extUSD * 100).toFixed(4), iUSD, res.usd], [+(extCHF * 100).toFixed(4), iCHF, res.chf]],
        label: { show: true, position: "right", distance: 10, color: css("--text-primary"), fontWeight: 700, fontSize: 13,
          formatter: (p) => `= ${pp(p.value[2])} %` } });
      const c = echarts.init($("#calc-chart"), null, { renderer: "svg" });
      c.setOption({
        animation: false, textStyle: { fontFamily: "system-ui, sans-serif" },
        grid: { left: 190, right: 90, top: 8, bottom: 24 },
        tooltip: { trigger: "axis", axisPointer: { type: "shadow" },
          formatter: (ps) => { const i = ps[0].dataIndex;
            const lines = ps.filter((x) => x.seriesType === "bar" && x.value !== "-" && x.value != null)
              .map((x) => `${x.marker}${esc(x.seriesName)}: ${pp(x.value / 100)} %`);
            const tot = i === iUSD ? res.usd : i === iCHF ? res.chf : null;
            return `<b>${esc(cats[i])}</b><br>${lines.join("<br>")}${tot != null ? `<br><b>= ${pp(tot)} %</b>` : ""}`; } },
        xAxis: { type: "value", axisLabel: { color: css("--text-secondary"), formatter: (v) => `${v} %` }, splitLine: { lineStyle: { color: css("--grid") } } },
        yAxis: { type: "category", data: cats, inverse: true, axisTick: { show: false }, axisLine: { lineStyle: { color: css("--border") } },
          axisLabel: { color: css("--text-primary"), fontSize: 13, formatter: (v) => v.startsWith("Total") ? `{b|${v}}` : v,
            rich: { b: { fontWeight: 700, color: css("--text-primary"), fontSize: 13 } } } },
        series: [...series, ...(demand != null ? [{ type: "line", data: [], markLine: { symbol: "none", silent: true, data: [{ xAxis: +(demand * 100).toFixed(2) }],
          lineStyle: { color: css("--text-primary"), type: "dashed" }, label: { formatter: "Forderung", position: "end", color: css("--text-primary") } } }] : [])],
      });
      state.charts.push(c);
    }
  }

  function applyBranding() {
    document.querySelectorAll("img.logo").forEach((img) => {
      if (!cfg.logoUrl) { img.remove(); return; }
      img.src = cfg.logoUrl;
      img.addEventListener("error", () => img.remove());
    });
  }
  applyBranding();

  async function showApp() {
    $("#login-view").hidden = true; $("#app-view").hidden = false;
    const { data: ses } = await sb.auth.getSession();
    const email = ses?.session?.user?.email || "";
    $("#user-name").textContent = email ? email.split("@")[0] : "Konto";
    $("#main").innerHTML = '<p class="muted">Daten werden geladen …</p>';
    try { await loadData(); render(); }
    catch (err) { $("#main").innerHTML = `<div class="empty">Daten konnten nicht geladen werden: ${esc(err.message)}</div>`; }
  }

  window.addEventListener("resize", () => state.charts.forEach((c) => c.resize()));

  init();
})();
