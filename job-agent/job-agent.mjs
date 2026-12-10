#!/usr/bin/env node
/**
 * Local Job Aggregator Agent
 * --------------------------
 * Aggregates driver/C-license job listings from PUBLIC sources only:
 *   - Indeed RSS feeds
 *   - Remotive public API (remote jobs)
 *   - EURES (EU-wide, includes Albania-targeted roles)
 *   - Company career pages you configure
 *
 * It does NOT bypass anti-bot protection or scrape protected portals
 * (njoftime.com, duapune.com, punaime.al block automation and are ToS-restricted).
 * For those, use your browser or in-person visits.
 *
 * Usage:
 *   node job-agent.mjs                 # run once, write jobs.json + jobs.csv
 *   node job-agent.mjs --config cfg.json
 *
 * Schedule with cron:  0 8 * * * cd /path && node job-agent.mjs
 */

import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULT_CONFIG = {
  keywords: [
    "shofer",
    "driver",
    "kamion",
    "truck",
    "C category",
    "CE",
    "shofer kamioni",
  ],
  locations: ["Albania", "Tirana", "Durrës", "Kosovo", "North Macedonia"],
  sources: {
    indeed: true,
    remotive: true,
    eures: true,
    companyPages: [],
  },
  // companyPages: [{ name: "Example Logistics", url: "https://example.com/careers", keyword: "driver" }]
  output: { json: "jobs.json", csv: "jobs.csv" },
  delayMs: 1500,
  maxResultsPerSource: 50,
};

function parseArgs() {
  const args = process.argv.slice(2);
  const cfgIdx = args.indexOf("--config");
  if (cfgIdx !== -1 && args[cfgIdx + 1]) {
    const p = resolve(args[cfgIdx + 1]);
    return JSON.parse(readFileSync(p, "utf8"));
  }
  return DEFAULT_CONFIG;
}

const config = parseArgs();
const seen = new Set();
const jobs = [];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchText(url, headers = {}) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; JobAgent/1.0; personal use)",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      ...headers,
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

function addJob(job) {
  if (!job || !job.url || seen.has(job.url)) return;
  seen.add(job.url);
  jobs.push({
    title: (job.title || "").trim(),
    company: (job.company || "").trim(),
    location: (job.location || "").trim(),
    url: job.url.trim(),
    source: job.source,
    posted: job.posted || "",
  });
}

// ---------- Indeed RSS ----------
async function fetchIndeed() {
  if (!config.sources.indeed) return;
  for (const kw of config.keywords) {
    for (const loc of config.locations) {
      const q = encodeURIComponent(kw);
      const l = encodeURIComponent(loc);
      const url = `https://www.indeed.com/rss?q=${q}&l=${l}&sort=date`;
      try {
        const xml = await fetchText(url);
        const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
        for (const m of items.slice(0, config.maxResultsPerSource)) {
          const block = m[1];
          const title =
            (block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/) ||
              block.match(/<title>(.*?)<\/title>/))?.[1] || "";
          const link = block.match(/<link>(.*?)<\/link>/)?.[1] || "";
          const desc =
            (block.match(/<description><!\[CDATA\[(.*?)\]\]><\/description>/) ||
              block.match(/<description>(.*?)<\/description>/))?.[1] || "";
          const company = (desc.match(/Company:\s*([^<]+)/i) || [])[1] || "";
          const location = (desc.match(/Location:\s*([^<]+)/i) || [])[1] || loc;
          const pubDate = block.match(/<pubDate>(.*?)<\/pubDate>/)?.[1] || "";
          if (title && link)
            addJob({
              title,
              company,
              location,
              url: link,
              source: "Indeed",
              posted: pubDate,
            });
        }
        await sleep(config.delayMs);
      } catch (e) {
        console.error(`[Indeed] ${kw}/${loc}: ${e.message}`);
      }
    }
  }
}

// ---------- Remotive API ----------
async function fetchRemotive() {
  if (!config.sources.remotive) return;
  const url =
    "https://remotive.com/api/remote-jobs?category=software-dev&limit=100";
  // Remotive categories are fixed; we fetch all and filter by keyword
  try {
    const text = await fetchText(
      "https://remotive.com/api/remote-jobs?limit=200",
    );
    const data = JSON.parse(text);
    const jobsList = data.jobs || [];
    const kwLower = config.keywords.map((k) => k.toLowerCase());
    for (const j of jobsList) {
      const haystack =
        `${j.title} ${j.company_name} ${j.description || ""}`.toLowerCase();
      if (!kwLower.some((k) => haystack.includes(k.toLowerCase()))) continue;
      addJob({
        title: j.title,
        company: j.company_name,
        location: j.candidate_required_location || "Remote",
        url: j.url,
        source: "Remotive",
        posted: j.publication_date,
      });
    }
  } catch (e) {
    console.error(`[Remotive] ${e.message}`);
  }
}

// ---------- EURES (EU-wide) ----------
async function fetchEures() {
  if (!config.sources.eures) return;
  // EURES public search endpoint (may change; check https://eures.ec.europa.eu)
  const kw = encodeURIComponent(config.keywords.join(" OR "));
  const url = `https://eures.ec.europa.eu/portal/jv-se/jv-search?keywords=${kw}&location=Albania&resultsPerPage=${config.maxResultsPerSource}`;
  try {
    const html = await fetchText(url);
    // Extract job links heuristically
    const links = [
      ...html.matchAll(/href="(\/portal\/jv-se\/[^"]*job[^"]*)"/gi),
    ];
    for (const m of links.slice(0, config.maxResultsPerSource)) {
      const path = m[1];
      const full = path.startsWith("http")
        ? path
        : `https://eures.ec.europa.eu${path}`;
      addJob({
        title: "EURES listing",
        company: "",
        location: "EU/Albania",
        url: full,
        source: "EURES",
        posted: "",
      });
    }
  } catch (e) {
    console.error(`[EURES] ${e.message}`);
  }
}

// ---------- Company career pages ----------
async function fetchCompanyPages() {
  const pages = config.sources.companyPages || [];
  for (const p of pages) {
    try {
      const html = await fetchText(p.url);
      // Extract anchor tags whose text contains the keyword
      const kw = (p.keyword || "driver").toLowerCase();
      const anchors = [
        ...html.matchAll(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi),
      ];
      for (const a of anchors) {
        const text = a[2].replace(/<[^>]+>/g, "").trim();
        if (!text.toLowerCase().includes(kw)) continue;
        let href = a[1];
        if (href.startsWith("/")) {
          const base = new URL(p.url);
          href = `${base.protocol}//${base.host}${href}`;
        }
        if (!href.startsWith("http")) continue;
        addJob({
          title: text,
          company: p.name,
          location: "",
          url: href,
          source: p.name,
          posted: "",
        });
      }
      await sleep(config.delayMs);
    } catch (e) {
      console.error(`[${p.name}] ${e.message}`);
    }
  }
}

// ---------- Output ----------
function toCsv(rows) {
  const header = ["title", "company", "location", "url", "source", "posted"];
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  return [
    header.join(","),
    ...rows.map((r) => header.map((h) => esc(r[h])).join(",")),
  ].join("\n");
}

async function main() {
  console.log("Job Agent starting…");
  console.log(`Keywords: ${config.keywords.join(", ")}`);
  console.log(`Locations: ${config.locations.join(", ")}`);

  await fetchIndeed();
  await sleep(config.delayMs);
  await fetchRemotive();
  await sleep(config.delayMs);
  await fetchEures();
  await sleep(config.delayMs);
  await fetchCompanyPages();

  console.log(`\nFound ${jobs.length} unique jobs.`);

  writeFileSync(config.output.json, JSON.stringify(jobs, null, 2));
  writeFileSync(config.output.csv, toCsv(jobs));
  console.log(`Wrote ${config.output.json} and ${config.output.csv}`);

  // Print top 10
  console.log("\n--- Top results ---");
  for (const j of jobs.slice(0, 10)) {
    console.log(
      `• ${j.title} @ ${j.company || "?"} — ${j.location} [${j.source}]`,
    );
    console.log(`  ${j.url}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
