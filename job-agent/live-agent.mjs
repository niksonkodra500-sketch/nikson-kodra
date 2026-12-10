#!/usr/bin/env node
/**
 * Live Job Agent — long-running daemon + live dashboard
 * ------------------------------------------------------
 * Polls the same public sources as job-agent.mjs on an interval,
 * detects NEW jobs (persisted in seen.json), appends them to jobs.json,
 * and serves a live dashboard on http://localhost:PORT.
 *
 * Usage:
 *   node live-agent.mjs                 # default port 8787, interval 10 min
 *   node live-agent.mjs --port 9000 --interval 5
 *
 * Stop with Ctrl+C. State persists in ./seen.json and ./jobs.json.
 */

import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";

const args = process.argv.slice(2);
function arg(name, def) {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : def;
}
const PORT = Number(arg("port", "8787"));
const INTERVAL_MIN = Number(arg("interval", "10"));

const CONFIG = existsSync("config.json")
  ? JSON.parse(readFileSync("config.json", "utf8"))
  : JSON.parse(readFileSync("config.example.json", "utf8"));

const seenFile = resolve("seen.json");
const jobsFile = resolve("jobs.json");
const logFile = resolve("agent.log");

let seen = new Set(
  existsSync(seenFile) ? JSON.parse(readFileSync(seenFile, "utf8")) : [],
);
let jobs = existsSync(jobsFile)
  ? JSON.parse(readFileSync(jobsFile, "utf8"))
  : [];
let status = {
  running: true,
  lastRun: null,
  lastNew: 0,
  total: jobs.length,
  errors: [],
};
let logLines = [];

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  logLines.push(line);
  if (logLines.length > 200) logLines.shift();
  console.log(line);
  try {
    writeFileSync(logFile, logLines.join("\n") + "\n");
  } catch {}
}

function saveState() {
  writeFileSync(seenFile, JSON.stringify([...seen]));
  writeFileSync(jobsFile, JSON.stringify(jobs, null, 2));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; LiveJobAgent/1.0)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function addJob(job) {
  if (!job?.url || seen.has(job.url)) return false;
  seen.add(job.url);
  jobs.push({ ...job, firstSeen: new Date().toISOString() });
  return true;
}

async function pollOnce() {
  status.errors = [];
  let newCount = 0;
  log("Polling sources…");

  // Indeed RSS
  if (CONFIG.sources?.indeed) {
    for (const kw of CONFIG.keywords) {
      for (const loc of CONFIG.locations) {
        try {
          const url = `https://www.indeed.com/rss?q=${encodeURIComponent(kw)}&l=${encodeURIComponent(loc)}&sort=date`;
          const xml = await fetchText(url);
          for (const m of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]) {
            const b = m[1];
            const title =
              (b.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/) ||
                b.match(/<title>(.*?)<\/title>/))?.[1] || "";
            const link = b.match(/<link>(.*?)<\/link>/)?.[1] || "";
            if (
              title &&
              link &&
              addJob({
                title,
                company: "",
                location: loc,
                url: link,
                source: "Indeed",
              })
            )
              newCount++;
          }
          await sleep(800);
        } catch (e) {
          status.errors.push(`Indeed ${kw}/${loc}: ${e.message}`);
        }
      }
    }
  }

  // Remotive
  if (CONFIG.sources?.remotive) {
    try {
      const data = JSON.parse(
        await fetchText("https://remotive.com/api/remote-jobs?limit=200"),
      );
      const kws = CONFIG.keywords.map((k) => k.toLowerCase());
      for (const j of data.jobs || []) {
        const hay =
          `${j.title} ${j.company_name} ${j.description || ""}`.toLowerCase();
        if (!kws.some((k) => hay.includes(k))) continue;
        if (
          addJob({
            title: j.title,
            company: j.company_name,
            location: j.candidate_required_location || "Remote",
            url: j.url,
            source: "Remotive",
          })
        )
          newCount++;
      }
    } catch (e) {
      status.errors.push(`Remotive: ${e.message}`);
    }
  }

  // Company pages
  for (const p of CONFIG.sources?.companyPages || []) {
    try {
      const html = await fetchText(p.url);
      const kw = (p.keyword || "driver").toLowerCase();
      for (const a of [
        ...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi),
      ]) {
        const text = a[2].replace(/<[^>]+>/g, "").trim();
        if (!text.toLowerCase().includes(kw)) continue;
        let href = a[1];
        if (href.startsWith("/")) {
          const u = new URL(p.url);
          href = `${u.protocol}//${u.host}${href}`;
        }
        if (!href.startsWith("http")) continue;
        if (
          addJob({
            title: text,
            company: p.name,
            location: "",
            url: href,
            source: p.name,
          })
        )
          newCount++;
      }
    } catch (e) {
      status.errors.push(`${p.name}: ${e.message}`);
    }
  }

  saveState();
  status.lastRun = new Date().toISOString();
  status.lastNew = newCount;
  status.total = jobs.length;
  log(
    `Poll done. New: ${newCount}, total: ${jobs.length}, errors: ${status.errors.length}`,
  );
}

// ---------- HTTP dashboard ----------
const server = createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.url === "/") {
    try {
      const html = readFileSync(resolve("site/index.html"), "utf8");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(html);
    } catch {}
  }
  if (req.url === "/api/status") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify(status));
  }
  if (req.url === "/api/jobs") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify(jobs.slice().reverse()));
  }
  if (req.url === "/api/log") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify(logLines));
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(DASHBOARD_HTML);
});
server.listen(PORT, () => log(`Dashboard live at http://localhost:${PORT}`));

// ---------- Dashboard HTML ----------
const DASHBOARD_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Live Job Agent</title>
<style>
body{font-family:system-ui,sans-serif;background:#0f1115;color:#e6e6e6;margin:0;padding:20px}
h1{margin:0 0 10px} .bar{display:flex;gap:12px;flex-wrap:wrap;margin:10px 0 20px}
.card{background:#1a1d24;padding:12px 16px;border-radius:8px;min-width:120px}
.card b{display:block;font-size:22px}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{padding:8px;border-bottom:1px solid #2a2e38;text-align:left;vertical-align:top}
th{color:#9aa;position:sticky;top:0;background:#0f1115}
a{color:#6ea8fe}
.status-ok{color:#4ade80}.status-err{color:#f87171}
.log{background:#1a1d24;padding:10px;border-radius:8px;font-family:monospace;font-size:12px;max-height:160px;overflow:auto;margin-top:16px}
</style></head><body>
<h1>Live Job Agent</h1>
<div class="bar" id="stats"></div>
<input id="q" placeholder="filter title/company/source…" style="padding:8px;width:100%;max-width:400px;background:#1a1d24;color:#e6e6e6;border:1px solid #2a2e38;border-radius:6px;margin-bottom:12px">
<table><thead><tr><th>Title</th><th>Company</th><th>Location</th><th>Source</th><th>First seen</th></tr></thead><tbody id="rows"></tbody></table>
<div class="log" id="log"></div>
<script>
async function tick(){
  const s=await fetch('/api/status').then(r=>r.json());
  document.getElementById('stats').innerHTML=
    '<div class="card"><span>Total jobs</span><b>'+s.total+'</b></div>'+
    '<div class="card"><span>Last run</span><b style="font-size:13px">'+(s.lastRun||'—')+'</b></div>'+
    '<div class="card"><span>New last run</span><b>'+s.lastNew+'</b></div>'+
    '<div class="card"><span>Errors</span><b class="'+(s.errors.length?'status-err':'status-ok')+'">'+s.errors.length+'</b></div>';
  const jobs=await fetch('/api/jobs').then(r=>r.json());
  const q=document.getElementById('q').value.toLowerCase();
  const filt=jobs.filter(j=>(j.title+j.company+j.source+j.location).toLowerCase().includes(q));
  document.getElementById('rows').innerHTML=filt.slice(0,300).map(j=>
    '<tr><td><a href="'+j.url+'" target="_blank">'+escape(j.title)+'</a></td><td>'+escape(j.company||'')+'</td><td>'+escape(j.location||'')+'</td><td>'+escape(j.source)+'</td><td>'+ (j.firstSeen||'').slice(0,16).replace('T',' ')+'</td></tr>').join('');
  const l=await fetch('/api/log').then(r=>r.json());
  document.getElementById('log').innerHTML=l.slice(-15).map(x=>escape(x)).join('<br>');
}
function escape(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
setInterval(tick,3000); tick();
</script></body></html>`;

// ---------- Main loop ----------
(async () => {
  await pollOnce();
  setInterval(pollOnce, INTERVAL_MIN * 60 * 1000);
})();
process.on("SIGINT", () => {
  log("Shutting down.");
  saveState();
  process.exit(0);
});
