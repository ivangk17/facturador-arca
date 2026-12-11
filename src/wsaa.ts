// WSAA: autenticación contra ARCA con el certificado. Devuelve un Ticket de Acceso (token + sign)
// válido por ~12 h. Se cachea en disco porque ARCA rechaza pedir otro mientras el anterior siga vigente.
import fs from 'node:fs';
import path from 'node:path';
import forge from 'node-forge';
import { XMLParser } from 'fast-xml-parser';
import { rootDir, resolvePath, type Config } from './config.js';

const WSAA_URL = {
  homo: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms',
  prod: 'https://wsaa.afip.gov.ar/ws/services/LoginCms',
} as const;

export interface TicketAcceso {
  token: string;
  sign: string;
  expiration: string;
}

const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false });

const isoSinMs = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

function crearTRA(servicio: string): string {
  const ahora = Date.now();
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<loginTicketRequest version="1.0"><header>' +
    `<uniqueId>${Math.floor(ahora / 1000)}</uniqueId>` +
    `<generationTime>${isoSinMs(new Date(ahora - 10 * 60_000))}</generationTime>` +
    `<expirationTime>${isoSinMs(new Date(ahora + 10 * 60_000))}</expirationTime>` +
    `</header><service>${servicio}</service></loginTicketRequest>`
  );
}

/** Firma el TRA como CMS (PKCS#7 SignedData con contenido incluido) y lo devuelve en base64. */
function firmarTRA(tra: string, certPem: string, keyPem: string): string {
  const cert = forge.pki.certificateFromPem(certPem);
  const key = forge.pki.privateKeyFromPem(keyPem);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(tra, 'utf8');
  p7.addCertificate(cert);
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      // @ts-expect-error forge acepta Date en signingTime
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign();
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

function rutaCache(cfg: Config) {
  return path.join(rootDir, '.cache', `ta-wsfe-${cfg.entorno}-${cfg.emisor.cuit}.json`);
}

export async function obtenerTicket(cfg: Config): Promise<TicketAcceso> {
  const cache = rutaCache(cfg);
  if (fs.existsSync(cache)) {
    const ta = JSON.parse(fs.readFileSync(cache, 'utf8')) as TicketAcceso;
    if (new Date(ta.expiration).getTime() - Date.now() > 5 * 60_000) return ta;
  }

  const certPath = resolvePath(cfg.certificado);
  const keyPath = resolvePath(cfg.clavePrivada);
  if (!fs.existsSync(certPath)) throw new Error(`No encuentro el certificado en ${certPath}`);
  if (!fs.existsSync(keyPath)) throw new Error(`No encuentro la clave privada en ${keyPath}`);

  const cms = firmarTRA(crearTRA('wsfe'), fs.readFileSync(certPath, 'utf8'), fs.readFileSync(keyPath, 'utf8'));
  const sobre =
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><soapenv:Header/><soapenv:Body>' +
    `<wsaa:loginCms><wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`;

  const res = await fetch(WSAA_URL[cfg.entorno], {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""' },
    body: sobre,
  });
  const texto = await res.text();
  const doc = parser.parse(texto);

  const fault = doc?.Envelope?.Body?.Fault;
  if (fault) {
    const msg = String(fault.faultstring ?? 'error desconocido');
    if (/ya posee un TA valido/i.test(msg)) {
      throw new Error(
        'ARCA dice que ya hay un ticket vigente para este certificado, pero no está en la caché local ' +
          '(¿se borró la carpeta .cache?). Esperá a que venza (hasta 12 h) o usá otro certificado.',
      );
    }
    throw new Error(`WSAA: ${msg}`);
  }

  const ret = doc?.Envelope?.Body?.loginCmsResponse?.loginCmsReturn;
  if (!ret) throw new Error(`WSAA: respuesta inesperada (HTTP ${res.status}): ${texto.slice(0, 400)}`);

  const ltr = parser.parse(String(ret)).loginTicketResponse;
  const ta: TicketAcceso = {
    token: ltr.credentials.token,
    sign: ltr.credentials.sign,
    expiration: ltr.header.expirationTime,
  };
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.writeFileSync(cache, JSON.stringify(ta, null, 2));
  return ta;
}
