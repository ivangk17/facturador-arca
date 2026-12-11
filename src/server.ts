// npm run web → abre http://localhost:3737 (solo accesible desde tu compu)
import path from 'node:path';
import { exec } from 'node:child_process';
import express from 'express';
import { loadConfig, rootDir } from './config.js';
import { carpetaFacturas, emitirFactura, guardarMailPredeterminado, reenviarMail, type OpcionesEmision } from './facturar.js';
import { hoyAR } from './util.js';

const app = express();
app.use(express.json());

// Cuenta operaciones en curso (emitir, mails, guardar) para no apagar el servidor en el medio
let ocupado = 0;
app.use('/api', (req, res, next) => {
  if (req.path === '/ping' || req.path === '/chau' || req.method === 'GET') return next();
  ocupado++;
  res.on('close', () => ocupado--);
  next();
});
app.use(express.static(path.join(rootDir, 'public')));
app.use('/facturas', express.static(carpetaFacturas, { setHeaders: (r) => r.setHeader('Cache-Control', 'no-store') }));

app.get('/api/config', (_req, res) => {
  try {
    const cfg = loadConfig();
    res.json({
      entorno: cfg.entorno,
      hoy: hoyAR(),
      puntoVenta: cfg.emisor.puntoVenta,
      emisor: cfg.emisor.razonSocial,
      receptor: `${cfg.receptor.razonSocial} · CUIT ${cfg.receptor.cuit}`,
      items: cfg.itemsPorDefecto,
      para: cfg.mail.para,
      asunto: cfg.mail.asunto,
      cuerpo: cfg.mail.cuerpo,
    });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

const manejar = (vistaPrevia: boolean) => async (req: express.Request, res: express.Response) => {
  try {
    const body = req.body as OpcionesEmision;
    const r = await emitirFactura({ ...body, vistaPrevia });
    res.json({ ...r, url: `/facturas/${encodeURIComponent(r.archivo)}?t=${Date.now()}` });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

app.post('/api/vista-previa', manejar(true));
app.post('/api/emitir', manejar(false));
app.post('/api/reenviar', async (req, res) => {
  try {
    const para = await reenviarMail(String(req.body?.archivo ?? ''), req.body?.mail);
    res.json({ ok: true, para });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});
app.post('/api/mail-predeterminado', (req, res) => {
  try {
    res.json({ ok: true, mail: guardarMailPredeterminado(req.body ?? {}) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// ── Apagado automático ─────────────────────────────────────────────
// Cuando se abre desde el acceso directo, el servidor se apaga solo al cerrar la última pestaña.
// Cada pestaña avisa que sigue abierta (/api/ping) y avisa al cerrarse (/api/chau).
const AUTO_APAGAR = process.env.ABRIR_NAVEGADOR === '1';
const pestanas = new Map<string, number>(); // id → último ping
let timerApagado: NodeJS.Timeout | undefined;

function revisarApagado(esperaMs: number) {
  if (!AUTO_APAGAR) return;
  clearTimeout(timerApagado);
  timerApagado = setTimeout(() => {
    const ahora = Date.now();
    // Una pestaña sin señales por 3 min se da por cerrada (ej. el navegador se cerró de golpe)
    for (const [id, t] of pestanas) if (ahora - t > 180_000) pestanas.delete(id);
    if (pestanas.size === 0 && ocupado === 0) {
      console.log('\nSe cerró la página. Apagando el facturador…');
      process.exit(0);
    }
    if (pestanas.size === 0) revisarApagado(2000); // esperando que termine lo que está en curso
  }, esperaMs);
}

app.post('/api/ping', express.text(), (req, res) => {
  const id = String(req.query.id ?? '');
  if (id) pestanas.set(id, Date.now());
  res.sendStatus(204);
});
app.post('/api/chau', express.text(), (req, res) => {
  pestanas.delete(String(req.query.id ?? ''));
  res.sendStatus(204);
  // 5 s de margen: si fue un F5, la página recargada vuelve a hacer ping antes
  if (pestanas.size === 0) revisarApagado(5000);
});
if (AUTO_APAGAR) setInterval(() => revisarApagado(0), 60_000).unref();

const PORT = Number(process.env.PORT ?? 3737);
app.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Facturador listo en ${url}`);
  // El acceso directo (Facturador.bat) pide abrir el navegador apenas el servidor está listo
  if (process.env.ABRIR_NAVEGADOR === '1') {
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd, (err) => err && console.log(`No pude abrir el navegador, entrá a mano: ${url}`));
  }
});
