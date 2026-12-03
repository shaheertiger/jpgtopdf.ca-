#!/usr/bin/env node
// Tells Bing, Yandex and other IndexNow engines about new or changed URLs. Run after a deploy:
//   node scripts/indexnow.mjs                 every URL whose <lastmod> is today
//   node scripts/indexnow.mjs --all           every URL in sitemap.xml
//   node scripts/indexnow.mjs /compress-pdf/  specific paths
//   node scripts/indexnow.mjs --since <sha>   also URLs removed since <sha> (see below)
//   node scripts/indexnow.mjs --urls-file docs/indexnow-removed-2026-12-03.txt   one-off list of paths/URLs
//   --dry-run                                 print the URLs, post nothing
//
// Removed URLs (Dec 3, 2026, Bing Webmaster: "Notify IndexNow of dead links"): a page that left sitemap.xml or
// became a redirect source in vercel.json answers 308/404 and is never in the sitemap again, so Bing keeps
// recrawling it until told. --since <sha> adds those (sitemap URLs dropped and redirect sources added since
// <sha>, e.g. the commit of the previous deploy). The one-time list of older ones is docs/indexnow-removed-2026-12-03.txt.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const HOST = 'www.jpgtopdf.ca';
const KEY = '9c365f8adf2945da934a5ff951181f57';
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const dry = argv.includes('--dry-run') && argv.splice(argv.indexOf('--dry-run'), 1).length > 0;
const since = opt('--since');
const urlsFile = opt('--urls-file');
const args = argv;
const toUrl = (p) => (p.startsWith('http') ? p.replace(/^https?:\/\/(www\.)?jpgtopdf\.ca/, `https://${HOST}`) : `https://${HOST}${p.startsWith('/') ? p : '/' + p}`);
const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
const entries = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)].map((m) => ({ url: m[1], lastmod: m[2] }));
const today = new Date().toISOString().slice(0, 10);
let urls = urlsFile
  ? fs.readFileSync(urlsFile, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('/') || l.startsWith('http')).map(toUrl)
  : args.length && args[0] !== '--all'
    ? args.map(toUrl)
    : entries.filter((e) => args[0] === '--all' || e.lastmod === today).map((e) => e.url);
if (since) {
  const git = (c) => execSync(c, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
  const at = (f) => { try { return git(`git show ${since}:${f}`); } catch { return ''; } };
  const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => toUrl(m[1]));
  const sources = (json) => { try { return (JSON.parse(json).redirects || []).map((r) => r.source).filter((s) => s.startsWith('/') && !/[:*(]/.test(s)); } catch { return []; } };
  const live = new Set(locs(sitemap));
  const oldSources = new Set(sources(at('vercel.json')));
  const gone = new Set([
    ...locs(at('sitemap.xml')).filter((u) => !live.has(u)),
    ...sources(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')).filter((s) => !oldSources.has(s)).map(toUrl),
  ]);
  for (const u of urls) gone.delete(u);
  console.log(`${gone.size} URL(s) removed since ${since.slice(0, 7)}`);
  urls = [...urls, ...gone];
}
urls = [...new Set(urls)];
if (!urls.length) { console.log('No URLs to submit (nothing changed today). Use --all or pass paths.'); process.exit(0); }
if (dry) { urls.forEach((u) => console.log(`  ${u}`)); process.exit(0); }
const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList: urls }),
});
console.log(`IndexNow: HTTP ${res.status} for ${urls.length} URL(s)`);
