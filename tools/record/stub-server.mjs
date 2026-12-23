// A stand-in NOHM server for trying /record without the real one:
//   node tools/record/stub-server.mjs [port]
// then open http://localhost:<port>/record/?t=<token>&api=http://localhost:<port>/api/v1
// Serves public/ and answers what /record calls, in the shapes the real
// server returns (backend src/modules/home-work-records):
//   GET  /api/v1/work-orders/link/:token   the link's summary and lists
//   POST /api/v1/work-orders/link/:token   the form (multipart), once
// Tokens: GOOD opens; anything else is the server's one 404 (used,
// expired, cancelled, unknown, or the feature switched off). A sent
// link is spent. Every POST's field names, values and file names are
// kept at GET /__log.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const MAIN = process.argv[1] === fileURLToPath(import.meta.url);
const PORT = Number((MAIN && process.argv[2]) || process.env.PORT || 8793);
export const GOOD = 'Gd'.padEnd(43, 'A');
export const USED = 'Us'.padEnd(43, 'B');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const log = [];
const spent = new Set();

const items = { HVAC: ['Furnace', 'AC', 'Heat pump', 'Thermostat', 'Ductwork'], PLUMBING: ['Water heater', 'Faucet', 'Toilet', 'Drain', 'Water line'], ELECTRICAL: ['Electrical panel', 'Outlet or switch', 'Light fixture', 'Wiring', 'Ceiling fan'], ROOFING: ['Shingles', 'Leak', 'Flashing', 'Vent', 'Whole roof'], APPLIANCE: ['Refrigerator', 'Washer', 'Dryer', 'Dishwasher', 'Oven or range', 'Microwave'], HANDYMAN: ['Door', 'Drywall', 'Shelving or mounting', 'Caulking', 'Trim'] };
export const SUMMARY = {
  homeownerFirstName: 'Brison',
  address: '412 Maple Ave, Benton, AR',
  note: 'Water heater was leaking in the garage',
  tradeName: 'PLUMBING',
  expiresAt: '2027-01-06T18:00:00.000Z',
  label: 'Entered by the contractor. Not checked by NOHM.',
  trades: [['t_hvac', 'HVAC', 'HVAC'], ['t_plumb', 'PLUMBING', 'Plumbing'], ['t_elec', 'ELECTRICAL', 'Electrical'], ['t_roof', 'ROOFING', 'Roofing'], ['t_appl', 'APPLIANCE', 'Appliance'], ['t_handy', 'HANDYMAN', 'Handyman'], ['t_fence', 'FENCING', 'Fencing']].map(([id, name, label]) => ({ id, name, label, items: [...(items[name] || []), 'Other'] })),
  actions: [{ code: 'REPAIRED', label: 'Repaired' }, { code: 'REPLACED', label: 'Replaced' }, { code: 'SERVICED', label: 'Serviced' }, { code: 'INSPECTED', label: 'Inspected' }],
  priceRanges: [{ code: 'UNDER_100', label: 'Under $100' }, { code: '100_250', label: '$100 to $250' }, { code: '250_500', label: '$250 to $500' }, { code: '500_1000', label: '$500 to $1,000' }, { code: '1000_2500', label: '$1,000 to $2,500' }, { code: '2500_5000', label: '$2,500 to $5,000' }, { code: 'OVER_5000', label: 'Over $5,000' }, { code: 'NOT_SAID', label: 'Rather not say' }],
  limits: { textMax: 1000, warrantyMax: 300, maxFiles: 8, fileMaxBytes: 5 * 1024 * 1024 },
};
const GONE = { statusCode: 404, code: 'LINK_NOT_ACTIVE', message: 'This link has already been used or has expired. Ask the homeowner for a new one.' };

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

/** The parts of a multipart body: text fields as values, files as their names and sizes. */
function parts(buffer, contentType) {
  const boundary = /boundary=(.+)$/.exec(contentType || '')?.[1];
  const out = { fields: {}, files: [] };
  if (!boundary) return out;
  for (const raw of buffer.toString('latin1').split(`--${boundary}`)) {
    const at = raw.indexOf('\r\n\r\n');
    if (at < 0) continue;
    const head = raw.slice(0, at);
    const name = /name="([^"]*)"/.exec(head)?.[1];
    if (!name) continue;
    const body = raw.slice(at + 4).replace(/\r\n$/, '');
    const filename = /filename="([^"]*)"/.exec(head)?.[1];
    if (filename !== undefined) out.files.push({ field: name, filename, type: /Content-Type: (.+)/i.exec(head)?.[1]?.trim(), size: body.length });
    else out.fields[name] = Buffer.from(body, 'latin1').toString('utf8');
  }
  return out;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') return send(res, 204);
  if (u.pathname === '/__log') return send(res, 200, log);
  const m = /^\/api\/v1\/work-orders\/link\/([^/]+)$/.exec(u.pathname);
  if (m) {
    const ok = m[1] === GOOD && !spent.has(m[1]);
    if (req.method === 'GET') return ok ? send(res, 200, SUMMARY) : send(res, 404, GONE);
    if (req.method === 'POST') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (!ok) return send(res, 404, GONE);
        const p = parts(Buffer.concat(chunks), req.headers['content-type']);
        log.push(p);
        if (p.fields.issueFound === 'SERVER SAYS NO') return send(res, 400, { statusCode: 400, code: 'INVALID_RECORD', message: ['Say what the issue was.'], fields: { issueFound: 'Say what the issue was.' } });
        spent.add(m[1]);
        send(res, 200, { sent: true, submittedAt: new Date().toISOString() });
      });
      return;
    }
    return send(res, 405);
  }
  // Static files from public/, clean URLs to index.html.
  let file = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!file.startsWith(ROOT)) return send(res, 403);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

if (MAIN) server.listen(PORT, () => console.log(`stub on http://localhost:${PORT}/record/?t=${GOOD}&api=http://localhost:${PORT}/api/v1`));
export { server };
