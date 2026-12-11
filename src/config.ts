import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(rootDir, '.env') });

export type Entorno = 'homo' | 'prod';

export interface Item {
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
}

export interface Config {
  entorno: Entorno;
  certificado: string;
  clavePrivada: string;
  emisor: {
    razonSocial: string;
    cuit: string;
    domicilio: string;
    condicionIva: string;
    ingresosBrutos: string;
    inicioActividades: string;
    puntoVenta: number;
  };
  receptor: {
    razonSocial: string;
    cuit: string;
    domicilio: string;
    condicionIva: string;
    condicionIvaId: number;
  };
  condicionVenta: string;
  itemsPorDefecto: Item[];
  mail: { para: string[]; asunto: string; cuerpo: string };
}

export function loadConfig(): Config {
  const p = path.join(rootDir, 'config.json');
  if (!fs.existsSync(p)) throw new Error('Falta config.json en la carpeta del proyecto.');
  const cfg = JSON.parse(fs.readFileSync(p, 'utf8')) as Config;
  if (cfg.entorno !== 'homo' && cfg.entorno !== 'prod') {
    throw new Error('config.json: "entorno" tiene que ser "homo" o "prod".');
  }
  return cfg;
}

export const resolvePath = (p: string) => (path.isAbsolute(p) ? p : path.join(rootDir, p));
