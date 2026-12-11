// npm run probar-conexion → verifica servidores de ARCA, certificado y punto de venta, sin emitir nada.
import { loadConfig } from './config.js';
import { obtenerTicket } from './wsaa.js';
import { dummy, ultimoAutorizado } from './wsfe.js';

async function main() {
  const cfg = loadConfig();
  console.log(`Entorno: ${cfg.entorno}`);

  const d = await dummy(cfg);
  console.log(`✔ Servidores ARCA: app=${d.app} db=${d.db} auth=${d.auth}`);

  const ta = await obtenerTicket(cfg);
  console.log(`✔ Certificado OK, ticket válido hasta ${ta.expiration}`);

  const ultimo = await ultimoAutorizado(cfg, ta, cfg.emisor.puntoVenta, 11);
  console.log(`✔ Punto de venta ${cfg.emisor.puntoVenta}: última Factura C = ${ultimo}. La próxima será la ${ultimo + 1}.`);
}

main().catch((e) => {
  console.error(`✘ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
