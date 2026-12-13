// Servidor de teste: abre o app em http://localhost:5178 com banco e IA falsos (sem senha, sem nuvem).
// Uso: node testes/servir.mjs   (a partir da pasta celular)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.join(aqui, '..');
const require = createRequire(import.meta.url);
const PORTA = +process.env.PORT || 5178;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function semente() {
  delete require.cache[require.resolve('./catalogo-exemplo.cjs')];
  delete require.cache[require.resolve('./plano-exemplo.cjs')];
  const catalogo = require('./catalogo-exemplo.cjs');
  const { RECEITAS, PLANO } = require('./plano-exemplo.cjs');
  return 'window.SEMENTE=' + JSON.stringify({ catalogo, receitas: RECEITAS, plano: PLANO }) + ';';
}

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let corpo, arq;
  if (url === '/testes/semente.js') corpo = semente();
  else if (url === '/pwa.js') arq = path.join(aqui, 'pwa-falso.js');
  else if (url === '/sw.js') { res.writeHead(404); return res.end(); }
  else arq = path.join(raiz, url === '/' ? 'index.html' : url);
  if (arq) {
    if (!arq.startsWith(raiz) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) { res.writeHead(404); return res.end('não achei'); }
    corpo = fs.readFileSync(arq);
  }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arq || '.js')] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(corpo);
}).listen(PORTA, () => console.log('app de teste em http://localhost:' + PORTA));
