// WSFE (Factura electrónica v1): último número autorizado y solicitud de CAE.
import { XMLParser } from 'fast-xml-parser';
import type { Config } from './config.js';
import type { TicketAcceso } from './wsaa.js';

const WSFE_URL = {
  homo: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx',
  prod: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx',
} as const;

const NS = 'http://ar.gov.afip.dif.FEV1/';

const parser = new XMLParser({
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (name) => ['Obs', 'Err', 'Evt', 'FECAEDetResponse'].includes(name),
});

interface ErrArca {
  Code: string;
  Msg: string;
}
const listar = (errs: ErrArca[] | undefined) => (errs ?? []).map((e) => `[${e.Code}] ${e.Msg}`).join(' | ');

async function llamar(cfg: Config, metodo: string, cuerpo: string): Promise<any> {
  const sobre =
    '<?xml version="1.0" encoding="utf-8"?>' +
    `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${NS}">` +
    `<soap:Body><ar:${metodo}>${cuerpo}</ar:${metodo}></soap:Body></soap:Envelope>`;

  const res = await fetch(WSFE_URL[cfg.entorno], {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `${NS}${metodo}` },
    body: sobre,
  });
  const texto = await res.text();
  const doc = parser.parse(texto);

  const fault = doc?.Envelope?.Body?.Fault;
  if (fault) throw new Error(`WSFE ${metodo}: ${fault.faultstring}`);

  const result = doc?.Envelope?.Body?.[`${metodo}Response`]?.[`${metodo}Result`];
  if (!result) throw new Error(`WSFE ${metodo}: respuesta inesperada (HTTP ${res.status}): ${texto.slice(0, 400)}`);
  return result;
}

const auth = (ta: TicketAcceso, cuit: string) =>
  `<ar:Auth><ar:Token>${ta.token}</ar:Token><ar:Sign>${ta.sign}</ar:Sign><ar:Cuit>${cuit}</ar:Cuit></ar:Auth>`;

export async function ultimoAutorizado(cfg: Config, ta: TicketAcceso, ptoVta: number, cbteTipo: number) {
  const r = await llamar(
    cfg,
    'FECompUltimoAutorizado',
    `${auth(ta, cfg.emisor.cuit)}<ar:PtoVta>${ptoVta}</ar:PtoVta><ar:CbteTipo>${cbteTipo}</ar:CbteTipo>`,
  );
  if (r.Errors?.Err?.length) throw new Error(`ARCA (último comprobante): ${listar(r.Errors.Err)}`);
  return Number(r.CbteNro);
}

export interface SolicitudFacturaC {
  ptoVta: number;
  numero: number;
  fecha: string; // YYYYMMDD
  servDesde: string; // YYYYMMDD
  servHasta: string; // YYYYMMDD
  vtoPago: string; // YYYYMMDD
  total: number;
  docNro: string; // CUIT del receptor
  condicionIvaReceptorId: number;
}

export interface RespuestaCAE {
  cae: string;
  caeVto: string; // YYYYMMDD
  observaciones: string;
}

/** Factura C (tipo 11), concepto Servicios (2), receptor identificado por CUIT (80). */
export async function solicitarCAE(cfg: Config, ta: TicketAcceso, s: SolicitudFacturaC): Promise<RespuestaCAE> {
  const imp = s.total.toFixed(2);
  const det =
    '<ar:FECAEDetRequest>' +
    '<ar:Concepto>2</ar:Concepto>' +
    '<ar:DocTipo>80</ar:DocTipo>' +
    `<ar:DocNro>${s.docNro}</ar:DocNro>` +
    `<ar:CbteDesde>${s.numero}</ar:CbteDesde>` +
    `<ar:CbteHasta>${s.numero}</ar:CbteHasta>` +
    `<ar:CbteFch>${s.fecha}</ar:CbteFch>` +
    `<ar:ImpTotal>${imp}</ar:ImpTotal>` +
    '<ar:ImpTotConc>0</ar:ImpTotConc>' +
    `<ar:ImpNeto>${imp}</ar:ImpNeto>` +
    '<ar:ImpOpEx>0</ar:ImpOpEx>' +
    '<ar:ImpTrib>0</ar:ImpTrib>' +
    '<ar:ImpIVA>0</ar:ImpIVA>' +
    `<ar:FchServDesde>${s.servDesde}</ar:FchServDesde>` +
    `<ar:FchServHasta>${s.servHasta}</ar:FchServHasta>` +
    `<ar:FchVtoPago>${s.vtoPago}</ar:FchVtoPago>` +
    '<ar:MonId>PES</ar:MonId>' +
    '<ar:MonCotiz>1</ar:MonCotiz>' +
    `<ar:CondicionIVAReceptorId>${s.condicionIvaReceptorId}</ar:CondicionIVAReceptorId>` +
    '</ar:FECAEDetRequest>';

  const cuerpo =
    auth(ta, cfg.emisor.cuit) +
    '<ar:FeCAEReq>' +
    `<ar:FeCabReq><ar:CantReg>1</ar:CantReg><ar:PtoVta>${s.ptoVta}</ar:PtoVta><ar:CbteTipo>11</ar:CbteTipo></ar:FeCabReq>` +
    `<ar:FeDetReq>${det}</ar:FeDetReq>` +
    '</ar:FeCAEReq>';

  const r = await llamar(cfg, 'FECAESolicitar', cuerpo);
  const detResp = r.FeDetResp?.FECAEDetResponse?.[0];
  const obs = listar(detResp?.Observaciones?.Obs);
  const errs = listar(r.Errors?.Err);

  if (r.FeCabResp?.Resultado !== 'A' || detResp?.Resultado !== 'A' || !detResp?.CAE) {
    throw new Error(`ARCA rechazó la factura. ${[errs, obs].filter(Boolean).join(' | ') || 'Sin detalle.'}`);
  }
  return { cae: String(detResp.CAE), caeVto: String(detResp.CAEFchVto), observaciones: obs };
}

/** Chequeo rápido de que los servidores de ARCA responden (no requiere certificado). */
export async function dummy(cfg: Config) {
  const r = await llamar(cfg, 'FEDummy', '');
  return { app: r.AppServer, db: r.DbServer, auth: r.AuthServer };
}
