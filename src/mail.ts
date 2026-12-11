import nodemailer from 'nodemailer';
import type { Config } from './config.js';

export function completar(plantilla: string, vars: Record<string, string>) {
  return plantilla.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
}

export interface MailPersonalizado {
  para?: string[];
  asunto?: string;
  cuerpo?: string;
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Combina lo que vino de la página con lo de config.json y valida. */
export function resolverMail(cfg: Config, m?: MailPersonalizado) {
  const para = (m?.para?.length ? m.para : cfg.mail.para).map((s) => s.trim()).filter(Boolean);
  const asunto = m?.asunto?.trim() ? m.asunto : cfg.mail.asunto;
  const cuerpo = m?.cuerpo?.trim() ? m.cuerpo : cfg.mail.cuerpo;
  if (!para.length) throw new Error('No hay ningún destinatario para el mail.');
  const malos = para.filter((p) => !EMAIL.test(p));
  if (malos.length) throw new Error(`Mail inválido: ${malos.join(', ')}`);
  return { para, asunto, cuerpo };
}

export async function enviarFactura(
  cfg: Config,
  pdf: Buffer,
  nombreArchivo: string,
  vars: Record<string, string>,
  personalizado?: MailPersonalizado,
): Promise<string[]> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!user || !pass) throw new Error('Faltan GMAIL_USER o GMAIL_APP_PASSWORD en el archivo .env');
  const { para, asunto, cuerpo } = resolverMail(cfg, personalizado);

  const transporte = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
  await transporte.sendMail({
    from: `"${cfg.emisor.razonSocial}" <${user}>`,
    to: para.join(', '),
    subject: completar(asunto, vars),
    text: completar(cuerpo, vars),
    attachments: [{ filename: nombreArchivo, content: pdf, contentType: 'application/pdf' }],
  });
  return para;
}
