// Genera el PDF de la Factura C con el mismo diseño que el de "Comprobantes en línea", más el QR obligatorio.
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { Config, Item } from './config.js';
import { isoADMY, montoAR, pad } from './util.js';

export interface DatosPDF {
  cfg: Config;
  items: Item[];
  ptoVta: number;
  numero: number;
  fecha: string; // YYYY-MM-DD
  servDesde: string;
  servHasta: string;
  vtoPago: string;
  total: number;
  cae: string;
  caeVto: string; // YYYY-MM-DD
  vistaPrevia?: boolean;
}

/** URL del QR según la especificación de ARCA (RG 4892). */
export function urlQR(d: DatosPDF): string {
  const datos = {
    ver: 1,
    fecha: d.fecha,
    cuit: Number(d.cfg.emisor.cuit),
    ptoVta: d.ptoVta,
    tipoCmp: 11,
    nroCmp: d.numero,
    importe: Number(d.total.toFixed(2)),
    moneda: 'PES',
    ctz: 1,
    tipoDocRec: 80,
    nroDocRec: Number(d.cfg.receptor.cuit),
    tipoCodAut: 'E',
    codAut: Number(d.cae),
  };
  return `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(datos)).toString('base64')}`;
}

export async function generarPDF(d: DatosPDF): Promise<Buffer> {
  const { cfg } = d;
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Factura C ${pad(d.ptoVta, 5)}-${pad(d.numero, 8)}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const fin = new Promise<Buffer>((ok) => doc.on('end', () => ok(Buffer.concat(chunks))));

  const X = 15;
  const W = 565;
  const R = X + W;
  const MID = X + W / 2;
  const B = 'Helvetica-Bold';
  const N = 'Helvetica';

  doc.lineWidth(0.8).strokeColor('#000').fillColor('#000');

  // Etiqueta en negrita + valor normal en la misma línea
  const par = (x: number, y: number, label: string, valor: string, size = 8) => {
    doc.font(B).fontSize(size).text(label, x, y, { continued: true, lineBreak: false });
    doc.font(N).text(` ${valor}`, { lineBreak: false });
  };

  // ── ORIGINAL ──────────────────────────────────────────
  doc.rect(X, 10, W, 20).stroke();
  doc.font(B).fontSize(12).text('ORIGINAL', X, 15, { width: W, align: 'center' });

  // ── Cabecera ─────────────────────────────────────────
  const hTop = 30;
  const hBot = 170;
  doc.rect(X, hTop, W, hBot - hTop).stroke();
  // Recuadro de la letra
  const lw = 40;
  doc.rect(MID - lw / 2, hTop, lw, 38).stroke();
  doc.moveTo(MID, hTop + 38).lineTo(MID, hBot).stroke();
  doc.font(B).fontSize(22).text('C', MID - lw / 2, hTop + 4, { width: lw, align: 'center' });
  doc.font(B).fontSize(6).text('COD. 011', MID - lw / 2, hTop + 29, { width: lw, align: 'center' });

  // Emisor (izquierda)
  doc.font(B).fontSize(10).text(cfg.emisor.razonSocial, X, hTop + 26, { width: MID - lw / 2 - X, align: 'center' });
  par(X + 6, hTop + 70, 'Razón Social:', cfg.emisor.razonSocial);
  par(X + 6, hTop + 92, 'Domicilio Comercial:', cfg.emisor.domicilio);
  par(X + 6, hTop + 120, 'Condición frente al IVA:', '');
  doc.font(B).fontSize(8).text(cfg.emisor.condicionIva, X + 117, hTop + 120, { lineBreak: false });

  // Comprobante (derecha)
  const rx = MID + 32;
  doc.font(B).fontSize(18).text('FACTURA', rx, hTop + 10);
  doc.font(B).fontSize(8).text('Punto de Venta:', rx, hTop + 48, { continued: true, lineBreak: false });
  doc.fontSize(9).text(`  ${pad(d.ptoVta, 5)}`, { continued: true, lineBreak: false });
  doc.fontSize(8).text('      Comp. Nro:', { continued: true, lineBreak: false });
  doc.fontSize(9).text(`  ${pad(d.numero, 8)}`, { lineBreak: false });
  doc.font(B).fontSize(8).text('Fecha de Emisión:', rx, hTop + 64, { continued: true, lineBreak: false });
  doc.fontSize(9).text(`  ${isoADMY(d.fecha)}`, { lineBreak: false });
  par(rx, hTop + 86, 'CUIT:', cfg.emisor.cuit);
  par(rx, hTop + 97, 'Ingresos Brutos:', cfg.emisor.ingresosBrutos);
  par(rx, hTop + 108, 'Fecha de Inicio de Actividades:', cfg.emisor.inicioActividades);

  // ── Período facturado ────────────────────────────────
  doc.rect(X, hBot, W, 23).stroke();
  par(X + 6, hBot + 8, 'Período Facturado Desde:', isoADMY(d.servDesde), 9);
  par(X + 220, hBot + 8, 'Hasta:', isoADMY(d.servHasta), 9);
  par(X + 360, hBot + 8, 'Fecha de Vto. para el pago:', isoADMY(d.vtoPago), 9);

  // ── Receptor ─────────────────────────────────────────
  const rTop = hBot + 23;
  doc.rect(X, rTop, W, 63).stroke();
  par(X + 6, rTop + 6, 'CUIT:', cfg.receptor.cuit, 8);
  par(X + 210, rTop + 6, 'Apellido y Nombre / Razón Social:', cfg.receptor.razonSocial, 7);
  par(X + 6, rTop + 24, 'Condición frente al IVA:', cfg.receptor.condicionIva, 7);
  par(X + 300, rTop + 24, 'Domicilio:', cfg.receptor.domicilio, 7);
  par(X + 6, rTop + 44, 'Condición de venta:', cfg.condicionVenta, 7);

  // ── Tabla de ítems ───────────────────────────────────
  const tTop = rTop + 66;
  const cols = [
    { t: 'Código', x: X, w: 40, a: 'left' as const },
    { t: 'Producto / Servicio', x: X + 40, w: 150, a: 'left' as const },
    { t: 'Cantidad', x: X + 190, w: 60, a: 'right' as const },
    { t: 'U. Medida', x: X + 250, w: 45, a: 'left' as const },
    { t: 'Precio Unit.', x: X + 295, w: 75, a: 'right' as const },
    { t: '% Bonif', x: X + 370, w: 35, a: 'right' as const },
    { t: 'Imp. Bonif.', x: X + 405, w: 60, a: 'right' as const },
    { t: 'Subtotal', x: X + 465, w: 100, a: 'right' as const },
  ];
  doc.rect(X, tTop, W, 16).fillAndStroke('#d9d9d9', '#000');
  doc.fillColor('#000');
  for (const c of cols) {
    doc.rect(c.x, tTop, c.w, 16).stroke();
    doc.font(B).fontSize(7).text(c.t, c.x + 3, tTop + 5, { width: c.w - 6, align: 'center', lineBreak: false });
  }

  let y = tTop + 22;
  for (const it of d.items) {
    const sub = Math.round(it.cantidad * it.precioUnitario * 100) / 100;
    const vals = ['', it.descripcion, montoAR(it.cantidad), 'unidades', montoAR(it.precioUnitario), '0,00', '0,00', montoAR(sub)];
    vals.forEach((v, i) => {
      const c = cols[i];
      doc.font(N).fontSize(i === 3 ? 6.5 : 7.5).text(v, c.x + 4, y, { width: c.w - 8, align: c.a, lineBreak: false });
    });
    y += 13;
  }

  // ── Totales ──────────────────────────────────────────
  const totTop = 520;
  doc.rect(X, totTop, W, 94).stroke();
  const filaTot = (yy: number, label: string, valor: string, size: number) => {
    doc.font(B).fontSize(size).text(label, X + 300, yy, { width: 190, align: 'right', lineBreak: false });
    doc.font(B).fontSize(size).text(valor, X + 495, yy, { width: 64, align: 'right', lineBreak: false });
  };
  filaTot(totTop + 24, 'Subtotal: $', montoAR(d.total), 8);
  filaTot(totTop + 44, 'Importe Otros Tributos: $', montoAR(0), 8);
  filaTot(totTop + 64, 'Importe Total: $', montoAR(d.total), 9.5);

  // ── Pie: QR + CAE ────────────────────────────────────
  const pTop = 640;
  const qr = await QRCode.toBuffer(urlQR(d), { margin: 0, width: 300, errorCorrectionLevel: 'M' });
  doc.image(qr, X + 10, pTop, { width: 72 });
  doc.font(B).fontSize(8.5).text('Comprobante Autorizado', X + 95, pTop + 46, { oblique: true } as any);
  doc.font(B).fontSize(5).text('Esta Agencia no se responsabiliza por los datos ingresados en el detalle de la operación', X + 95, pTop + 60, { lineBreak: false });
  doc.font(B).fontSize(8).text('Pág. 1/1', X + 255, pTop + 6, { lineBreak: false });
  doc.font(B).fontSize(9).text('CAE N°:', X + 350, pTop + 2, { width: 100, align: 'right', continued: false, lineBreak: false });
  doc.font(N).fontSize(9).text(d.cae, X + 455, pTop + 2, { lineBreak: false });
  doc.font(B).fontSize(9).text('Fecha de Vto. de CAE:', X + 330, pTop + 16, { width: 120, align: 'right', lineBreak: false });
  doc.font(N).fontSize(9).text(isoADMY(d.caeVto), X + 455, pTop + 16, { lineBreak: false });

  if (d.vistaPrevia) {
    doc.save();
    doc.rotate(-35, { origin: [297, 420] });
    doc.font(B).fontSize(46).fillColor('#d00000').fillOpacity(0.18);
    doc.text('VISTA PREVIA', 0, 360, { width: 595, align: 'center' });
    doc.fontSize(22).text('SIN VALIDEZ FISCAL', 0, 415, { width: 595, align: 'center' });
    doc.restore();
  }

  doc.end();
  return fin;
}
