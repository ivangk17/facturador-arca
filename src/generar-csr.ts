// npm run generar-csr → crea certs/private.key y certs/pedido.csr (sin necesitar openssl).
// El .csr se sube a ARCA para obtener el certificado (.crt). La clave privada NUNCA sale de tu compu.
import fs from 'node:fs';
import path from 'node:path';
import forge from 'node-forge';
import { loadConfig, rootDir } from './config.js';

const cfg = loadConfig();
const dir = path.join(rootDir, 'certs');
const keyPath = path.join(dir, 'private.key');
const csrPath = path.join(dir, 'pedido.csr');

if (fs.existsSync(keyPath) && !process.argv.includes('--forzar')) {
  console.error('✘ Ya existe certs/private.key. Si de verdad querés generar otra, usá: npm run generar-csr -- --forzar');
  process.exit(1);
}

const alias = process.argv.find((a) => a.startsWith('--alias='))?.split('=')[1] ?? 'facturador';
console.log('Generando clave RSA de 2048 bits…');
const keys = forge.pki.rsa.generateKeyPair(2048);
const csr = forge.pki.createCertificationRequest();
csr.publicKey = keys.publicKey;
csr.setSubject([
  { name: 'countryName', value: 'AR' },
  { name: 'organizationName', value: cfg.emisor.razonSocial },
  { name: 'commonName', value: alias },
  { type: '2.5.4.5', value: `CUIT ${cfg.emisor.cuit}` }, // serialNumber
]);
csr.sign(keys.privateKey, forge.md.sha256.create());

fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(keyPath, forge.pki.privateKeyToPem(keys.privateKey), { mode: 0o600 });
fs.writeFileSync(csrPath, forge.pki.certificationRequestToPem(csr));
console.log(`✔ Clave privada: ${keyPath}  (guardala, no la compartas)`);
console.log(`✔ Pedido de certificado: ${csrPath}  (este es el que subís a ARCA)`);
console.log(`  Alias usado: "${alias}"`);
