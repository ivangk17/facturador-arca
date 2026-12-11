// Uso:
//   npm run facturar                         → usa los montos por defecto de config.json
//   npm run facturar -- 100000 60000         → un monto por cada ítem por defecto (0 = no incluir ese ítem)
//   npm run facturar -- 100000 --vista-previa
//   npm run facturar -- 100000 60000 --sin-mail --si
//   npm run facturar -- --reenviar 20111111112_011_00002_00000001.pdf
import readline from 'node:readline/promises';
import { loadConfig, type Item } from './config.js';
import { calcularTotal, emitirFactura, reenviarMail } from './facturar.js';
import { hoyAR, isoADMY, montoLindo } from './util.js';

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const valor = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  const reenviar = valor('--reenviar');
  if (reenviar) {
    await reenviarMail(reenviar);
    console.log(`✔ Mail reenviado con ${reenviar}`);
    return;
  }

  const cfg = loadConfig();
  const usados = new Set(['--fecha', '--reenviar'].map((f) => valor(f)).filter(Boolean));
  const montos = args.filter((a) => !a.startsWith('--') && !usados.has(a)).map((a) => Number(a.replace(/\./g, '').replace(',', '.')));
  if (montos.some((n) => Number.isNaN(n))) throw new Error('Los montos tienen que ser números, ej: 100000 o 100.000,50');
  if (montos.length > cfg.itemsPorDefecto.length) {
    throw new Error(`Pasaste ${montos.length} montos pero hay ${cfg.itemsPorDefecto.length} ítems en config.json.`);
  }

  const items: Item[] = cfg.itemsPorDefecto
    .map((it, i) => (i < montos.length ? { ...it, precioUnitario: montos[i] } : it))
    .filter((it) => it.precioUnitario > 0);

  const vistaPrevia = flag('--vista-previa');
  const enviarMail = !flag('--sin-mail');
  const fecha = valor('--fecha') ?? hoyAR();
  const total = calcularTotal(items);

  console.log('\n  Factura C');
  console.log(`  Entorno:   ${cfg.entorno === 'prod' ? 'PRODUCCIÓN (válida fiscalmente)' : 'homologación (prueba)'}`);
  console.log(`  Cliente:   ${cfg.receptor.razonSocial} (${cfg.receptor.cuit})`);
  console.log(`  Fecha:     ${isoADMY(fecha)}`);
  for (const it of items) console.log(`  · ${it.descripcion.padEnd(24)} $ ${montoLindo(it.cantidad * it.precioUnitario)}`);
  console.log(`  TOTAL:     $ ${montoLindo(total)}`);
  if (!vistaPrevia) console.log(`  Mail a:    ${enviarMail ? cfg.mail.para.join(', ') : '(no se envía)'}`);
  console.log('');

  if (!vistaPrevia && !flag('--si')) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const r = await rl.question('¿Emitir la factura? Esto no se puede deshacer (s/N): ');
    rl.close();
    if (!/^s(i|í)?$/i.test(r.trim())) {
      console.log('Cancelado.');
      return;
    }
  }

  const res = await emitirFactura({ items, fecha, enviarMail, vistaPrevia });
  if (res.vistaPrevia) {
    console.log(`✔ Vista previa generada: ${res.rutaPdf}`);
    return;
  }
  console.log(`✔ Factura ${res.comprobante} emitida. CAE ${res.cae} (vence ${isoADMY(res.caeVto)})`);
  if (res.observaciones) console.log(`  Observaciones de ARCA: ${res.observaciones}`);
  console.log(`  PDF: ${res.rutaPdf}`);
  if (res.mailEnviado) console.log(`✔ Enviada por mail a ${cfg.mail.para.join(', ')}`);
  if (res.errorMail) {
    console.log(`✘ La factura se emitió pero el mail falló: ${res.errorMail}`);
    console.log(`  Reenviala con: npm run facturar -- --reenviar ${res.archivo}`);
  }
}

main().catch((e) => {
  console.error(`✘ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
