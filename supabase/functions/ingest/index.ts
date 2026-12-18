// Täglicher Datenabruf für das Rohstoff-Dashboard (Prototyp).
// Jobs: fx (EZB via Frankfurter), fred (IMF/BLS-Reihen via FRED), imf (Teuerung China, IMF WEO), news (Google News RSS).
// Aufruf: POST /functions/v1/ingest?jobs=fx,fred,news  mit Header x-ingest-secret.
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const START = "2020-01-01";
const UA = { "User-Agent": "Mozilla/5.0 (compatible; rohstoff-prototyp/0.1)" };
const NEWS_KEEP_DAYS = 180;

type Obs = { series_id: string; obs_date: string; value: number };

async function log(job: string, ok: boolean, rows: number | null, message: string) {
  await sb.from("ingest_log").insert({ job, ok, rows, message: message.slice(0, 1000) });
}

async function upsertObs(rows: Obs[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from("observations")
      .upsert(rows.slice(i, i + 500), { onConflict: "series_id,obs_date" });
    if (error) throw new Error(error.message);
  }
  return rows.length;
}

async function getText(url: string) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
  return await r.text();
}

// ---------- FX ----------
async function jobFx() {
  const today = new Date().toISOString().slice(0, 10);
  const txt = await getText(`https://api.frankfurter.dev/v1/${START}..${today}?base=USD&symbols=CHF,CNY`);
  const data = JSON.parse(txt) as { rates: Record<string, { CHF: number; CNY: number }> };
  const rows: Obs[] = [];
  for (const [d, r] of Object.entries(data.rates)) {
    if (!r.CHF || !r.CNY) continue;
    rows.push({ series_id: "fx_usd_chf", obs_date: d, value: r.CHF });
    rows.push({ series_id: "fx_usd_cny", obs_date: d, value: r.CNY });
    rows.push({ series_id: "fx_cny_chf", obs_date: d, value: +(r.CHF / r.CNY).toFixed(6) });
  }
  return await upsertObs(rows);
}

// ---------- FRED ----------
async function jobFred() {
  const { data: series, error } = await sb.from("series")
    .select("id, source_key").eq("kind", "auto").eq("source", "FRED");
  if (error) throw new Error(error.message);
  let n = 0;
  const problems: string[] = [];
  for (const s of series ?? []) {
    try {
      const csv = await getText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${s.source_key}&cosd=${START}`);
      const rows: Obs[] = [];
      for (const line of csv.trim().split("\n").slice(1)) {
        const [d, v] = line.split(",");
        const val = Number(v);
        if (!d || d < START || v === "." || !Number.isFinite(val)) continue;
        rows.push({ series_id: s.id, obs_date: d, value: val });
      }
      n += await upsertObs(rows);
    } catch (e) {
      problems.push(`${s.id}: ${e}`);
    }
  }
  if (problems.length) throw new Error(`${n} Zeilen, Fehler: ${problems.join("; ")}`);
  return n;
}

// ---------- IMF WEO: Teuerung (Jahreswerte, monatlich interpoliert) ----------
// Konsumentenpreis-Teuerung in % p.a. (PCPIPCH). Jahre ab dem laufenden Jahr sind IMF-Schätzungen.
async function jobImf() {
  const map: Record<string, string> = { cn_cpi_imf: "CHN" };
  const txt = await getText("https://www.imf.org/external/datamapper/api/v1/PCPIPCH/CHN");
  const vals = (JSON.parse(txt).values?.PCPIPCH ?? {}) as Record<string, Record<string, number>>;
  const rows: Obs[] = [];
  const nowYear = new Date().getUTCFullYear();
  for (const [sid, iso] of Object.entries(map)) {
    const byYear = vals[iso];
    if (!byYear) throw new Error(`IMF: keine Daten für ${iso}`);
    let idx = 100; // Index 01.01.2019 = 100
    for (let y = 2019; y <= nowYear; y++) {
      const r = byYear[String(y)];
      if (r == null) break;
      for (let m = 0; m < 12; m++) {
        const v = idx * Math.pow(1 + r / 100, m / 12);
        rows.push({ series_id: sid, obs_date: `${y}-${String(m + 1).padStart(2, "0")}-01`, value: +v.toFixed(4) });
      }
      idx = idx * (1 + r / 100);
    }
  }
  return await upsertObs(rows);
}

// ---------- News ----------
function decode(s: string) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&apos;/g, "'").replace(/&amp;/g, "&")
    .trim();
}
function tag(item: string, name: string) {
  const m = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : "";
}

async function jobNews() {
  const { data: mats, error } = await sb.from("materials").select("id, news_query").not("news_query", "is", null);
  if (error) throw new Error(error.message);
  let n = 0;
  const problems: string[] = [];
  for (const m of mats ?? []) {
    try {
      const q = encodeURIComponent(`${m.news_query} when:14d`);
      const xml = await getText(`https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`);
      const items = xml.split("<item>").slice(1, 21);
      const rows = items.map((it) => {
        const source = tag(it, "source");
        let title = tag(it, "title");
        if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
        const pub = tag(it, "pubDate");
        return {
          material_id: m.id,
          title,
          url: tag(it, "link"),
          source,
          published_at: pub ? new Date(pub).toISOString() : null,
          provider: "Google News RSS",
        };
      }).filter((r) => r.title && r.url);
      if (rows.length) {
        const { error: e2 } = await sb.from("news")
          .upsert(rows, { onConflict: "material_id,url", ignoreDuplicates: true });
        if (e2) throw new Error(e2.message);
      }
      n += rows.length;
    } catch (e) {
      problems.push(`${m.id}: ${e}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  const cutoff = new Date(Date.now() - NEWS_KEEP_DAYS * 864e5).toISOString();
  await sb.from("news").delete().lt("published_at", cutoff);
  if (problems.length) throw new Error(`${n} Meldungen, Fehler: ${problems.join("; ")}`);
  return n;
}

const JOBS: Record<string, () => Promise<number>> = { fx: jobFx, fred: jobFred, imf: jobImf, news: jobNews };

Deno.serve(async (req) => {
  // Das Secret liegt im Supabase Vault (Name: ingest_secret), nicht im Code.
  const given = req.headers.get("x-ingest-secret") ?? "";
  const { data: valid } = await sb.rpc("check_ingest_secret", { s: given });
  if (!given || valid !== true) {
    return new Response("forbidden", { status: 403 });
  }
  const url = new URL(req.url);
  const wanted = (url.searchParams.get("jobs") ?? "fx,fred,imf,news").split(",");
  const result: Record<string, unknown> = {};
  for (const j of wanted) {
    const fn = JOBS[j.trim()];
    if (!fn) continue;
    try {
      const rows = await fn();
      result[j] = { ok: true, rows };
      await log(j, true, rows, "ok");
    } catch (e) {
      result[j] = { ok: false, error: String(e) };
      await log(j, false, null, String(e));
    }
  }
  return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
});
