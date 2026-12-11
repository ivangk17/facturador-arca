/** Fecha de hoy en Argentina, formato YYYY-MM-DD */
export function hoyAR(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const esFechaIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** YYYY-MM-DD -> YYYYMMDD (formato ARCA) */
export const isoAArca = (iso: string) => iso.replaceAll('-', '');

/** YYYYMMDD -> YYYY-MM-DD */
export const arcaAIso = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

/** YYYY-MM-DD -> DD/MM/YYYY */
export function isoADMY(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** 160000 -> "160000,00" (mismo formato que el PDF de ARCA) */
export const montoAR = (n: number) => n.toFixed(2).replace('.', ',');

/** 160000 -> "160.000,00" (para mails y pantallas) */
export const montoLindo = (n: number) =>
  n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const pad = (n: number, len: number) => String(n).padStart(len, '0');

export const numeroComprobante = (ptoVta: number, nro: number) => `${pad(ptoVta, 5)}-${pad(nro, 8)}`;
