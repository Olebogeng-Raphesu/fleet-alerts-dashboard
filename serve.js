// serve.js — a tiny local web server, no installs needed (Node 18+).
// Run from the fleet-alerts folder:   node serve.js
// Then open:  http://localhost:8080/v3-tested/   (or v1-live/, v2-notes/)
//
// Why: map tiles from OpenStreetMap's servers are blocked for pages opened
// straight from a file, because such pages send no Referer header. Served
// from http://localhost, the browser sends one and the tiles load.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8'
};

http.createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch (e) { res.writeHead(400); return res.end('Bad request'); }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = path.normalize(path.join(ROOT, urlPath));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end('Forbidden'); } // stay inside this folder
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<p>Not found. Try <a href="/v3-tested/">/v3-tested/</a>, <a href="/v2-notes/">/v2-notes/</a> or <a href="/v1-live/">/v1-live/</a>.</p>');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log('Fleet Alerts running. Open one of these in Chrome or Edge:');
  console.log('  http://localhost:' + PORT + '/v3-tested/');
  console.log('  http://localhost:' + PORT + '/v2-notes/');
  console.log('  http://localhost:' + PORT + '/v1-live/');
  console.log('Press Ctrl+C to stop.');
});
