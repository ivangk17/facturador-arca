// Orquesta todo: valida, pide CAE a ARCA, genera el PDF, lo guarda y lo manda por mail.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, rootDir, type Item } from './config.js';
import { obtenerTicket } from './wsaa.js';
import { solicitarCAE, ultimoAutorizado } from './wsfe.js';
import { generarPDF } from './pdf.js';
import { enviarFactura, resolverMail, type MailPersonalizado } from './mail.js';
import { arcaAIso, esFechaIso, hoyAR, isoADMY, isoAArca, montoLindo, numeroComprobante } from './util.js';

export const carpetaFacturas = path.join(rootDir, 'facturas');

export interface OpcionesEmision {
  items: Item[];
  fecha?: string; // YYYY-MM-DD, por defecto hoy
  servDesde?: string;
  servHasta?: string;
  vtoPago?: string;
  enviarMail?: boolean;
  vistaPrevia?: boolean;
  /** Destinatarios/asunto/mensaje para esta factura. Lo que falte se toma de config.json. */
  mail?: MailPersonalizado;
}

export interface ResultadoEmision {
  vistaPrevia: boolean;
  entorno: string;
  comprobante: string;
  total: number;
  cae: string;
  caeVto: string;
  archivo: string;
  rutaPdf: string;
  mailEnviado: boolean;
  mailPara?: string[];
  errorMail?: string;
  observaciones?: string;
}

export function calcularTotal(items: Item[]): number {
  const centavos = items.reduce((acc, it) => acc + Math.round(it.cantidad * it.precioUnitario * 100), 0);
  return centavos / 100;
}

function validar(o: OpcionesEmision) {
  if (!o.items?.length) throw new Error('La factura no tiene ítems.');
  for (const it of o.items) {
    if (!it.descripcion?.trim()) throw new Error('Hay un ítem sin descripción.');
    if (!(it.cantidad > 0)) throw new Error(`"${it.descripcion}": la cantidad tiene que ser mayor a 0.`);
    if (!(it.precioUnitario > 0)) throw new Error(`"${it.descripcion}": el precio tiene que ser mayor a 0.`);
  }
  for (const [k, v] of Object.entries({ fecha: o.fecha, servDesde: o.servDesde, servHasta: o.servHasta, vtoPago: o.vtoPago })) {
    if (v !== undefined && !esFechaIso(v)) throw new Error(`${k} tiene que tener formato AAAA-MM-DD.`);
  }
}

let emitiendo = false;

export async function emitirFactura(o: OpcionesEmision): Promise<ResultadoEmision> {
  if (emitiendo) throw new Error('Ya hay una factura emitiéndose, esperá a que termine.');
  emitiendo = true;
  try {
    validar(o);
    const cfg = loadConfig();
    const items = o.items.map((it) => ({ ...it, descripcion: it.descripcion.trim() }));
    const total = calcularTotal(items);
    const fecha = o.fecha ?? hoyAR();
    const servDesde = o.servDesde ?? fecha;
    const servHasta = o.servHasta ?? fecha;
    const vtoPago = o.vtoPago ?? fecha;
    if (servHasta < servDesde) throw new Error('El período facturado "hasta" es anterior al "desde".');
    if (vtoPago < fecha) throw new Error('La fecha de vencimiento del pago no puede ser anterior a la de emisión.');
    // Validar los mails ANTES de emitir, así un mail mal escrito no deja una factura emitida sin enviar.
    if (o.enviarMail && !o.vistaPrevia) resolverMail(cfg, o.mail);

    const ptoVta = cfg.emisor.puntoVenta;
    let numero = 0;
    let cae = '00000000000000';
    let caeVto = fecha;
    let observaciones = '';

    if (!o.vistaPrevia) {
      const ta = await obtenerTicket(cfg);
      numero = (await ultimoAutorizado(cfg, ta, ptoVta, 11)) + 1;
      const r = await solicitarCAE(cfg, ta, {
        ptoVta,
        numero,
        fecha: isoAArca(fecha),
        servDesde: isoAArca(servDesde),
        servHasta: isoAArca(servHasta),
        vtoPago: isoAArca(vtoPago),
        total,
        docNro: cfg.receptor.cuit,
        condicionIvaReceptorId: cfg.receptor.condicionIvaId,
      });
      cae = r.cae;
      caeVto = arcaAIso(r.caeVto);
      observaciones = r.observaciones;
    }

    const comprobante = numeroComprobante(ptoVta, numero);
    const pdf = await generarPDF({
      cfg, items, ptoVta, numero, fecha, servDesde, servHasta, vtoPago, total, cae, caeVto,
      vistaPrevia: o.vistaPrevia,
    });

    const prefijoEntorno = cfg.entorno === 'homo' && !o.vistaPrevia ? 'PRUEBA_' : '';
    const archivo = o.vistaPrevia
      ? 'VISTA_PREVIA.pdf'
      : `${prefijoEntorno}${cfg.emisor.cuit}_011_${comprobante.replace('-', '_')}.pdf`;
    fs.mkdirSync(carpetaFacturas, { recursive: true });
    const rutaPdf = path.join(carpetaFacturas, archivo);
    fs.writeFileSync(rutaPdf, pdf);

    const res: ResultadoEmision = {
      vistaPrevia: !!o.vistaPrevia,
      entorno: cfg.entorno,
      comprobante,
      total,
      cae,
      caeVto,
      archivo,
      rutaPdf,
      mailEnviado: false,
      observaciones: observaciones || undefined,
    };

    if (!o.vistaPrevia) {
      const registro = path.join(carpetaFacturas, 'registro.csv');
      if (!fs.existsSync(registro)) fs.writeFileSync(registro, 'fecha_emision;entorno;comprobante;total;cae;vto_cae;archivo\n');
      fs.appendFileSync(registro, `${fecha};${cfg.entorno};${comprobante};${total.toFixed(2)};${cae};${caeVto};${archivo}\n`);

      if (o.enviarMail) {
        try {
          res.mailPara = await enviarFactura(
            cfg,
            pdf,
            archivo,
            {
              numero: comprobante,
              total: montoLindo(total),
              fecha: isoADMY(fecha),
              emisor: cfg.emisor.razonSocial,
              receptor: cfg.receptor.razonSocial,
            },
            o.mail,
          );
          res.mailEnviado = true;
        } catch (e) {
          // La factura ya está emitida: no se pierde, se informa el error del mail.
          res.errorMail = (e as Error).message;
        }
      }
    }
    return res;
  } finally {
    emitiendo = false;
  }
}

/** Reenvía por mail un PDF ya emitido (por si falló el envío). */
export async function reenviarMail(archivo: string, personalizado?: MailPersonalizado): Promise<string[]> {
  const cfg = loadConfig();
  const ruta = path.join(carpetaFacturas, path.basename(archivo));
  if (!fs.existsSync(ruta)) throw new Error(`No existe ${ruta}`);
  const m = path.basename(archivo).match(/_011_(\d{5})_(\d{8})\.pdf$/);
  const comprobante = m ? `${m[1]}-${m[2]}` : path.basename(archivo);
  const fila = fs.existsSync(path.join(carpetaFacturas, 'registro.csv'))
    ? fs.readFileSync(path.join(carpetaFacturas, 'registro.csv'), 'utf8').split('\n').find((l) => l.endsWith(`;${path.basename(archivo)}`))
    : undefined;
  const [fecha, , , total] = fila?.split(';') ?? [];
  return enviarFactura(
    cfg,
    fs.readFileSync(ruta),
    path.basename(archivo),
    {
      numero: comprobante,
      total: total ? montoLindo(Number(total)) : '',
      fecha: fecha ? isoADMY(fecha) : '',
      emisor: cfg.emisor.razonSocial,
      receptor: cfg.receptor.razonSocial,
    },
    personalizado,
  );
}

/** Guarda destinatarios/asunto/mensaje como predeterminados en config.json (sin tocar el resto). */
export function guardarMailPredeterminado(m: MailPersonalizado) {
  const cfg = loadConfig();
  const nuevo = resolverMail(cfg, m);
  const ruta = path.join(rootDir, 'config.json');
  const json = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  json.mail = { ...json.mail, ...nuevo };
  fs.writeFileSync(ruta, JSON.stringify(json, null, 2) + '\n');
  return nuevo;
}
