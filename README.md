# Facturador ARCA

Emite tu Factura C por el web service oficial de ARCA (WSFE), genera el PDF con QR y lo manda por Gmail.

## Cómo se usa (una vez configurado)

```bash
npm run web          # abre http://localhost:3737: cargás montos, "Vista previa" y "Emitir factura"
```

O por consola:

```bash
npm run facturar -- 100000 60000          # un monto por cada ítem de config.json (Servicio informático, Monotributo)
npm run facturar -- 100000 0              # 0 = no incluir ese ítem
npm run facturar -- 100000 --vista-previa # solo genera el PDF de prueba, no toca ARCA
npm run facturar -- 100000 --sin-mail     # emite pero no manda mail
npm run facturar -- --reenviar 20111111112_011_00002_00000001.pdf
```

Los PDFs quedan en `facturas/`, y `facturas/registro.csv` lleva el historial.

En Windows también podés abrirlo con doble clic en `Facturador.bat` (o un acceso directo a él con el ícono `facturador.ico`): abre la página sola y se apaga al cerrarla.

---

## Configuración inicial (una sola vez)

Necesitás Node 20 o superior y clave fiscal nivel 3.

```bash
npm install
cp .env.example .env
cp config.example.json config.json   # y completalo con tus datos y los de tu cliente
```

### 1. Generar la clave y el pedido de certificado

```bash
npm run generar-csr
```

Esto crea `certs/private.key` (no se comparte con nadie) y `certs/pedido.csr` (es lo que se sube a ARCA).

### 2. Probar primero en homologación (recomendado)

Homologación es el entorno de prueba de ARCA: las facturas no tienen validez fiscal.

1. En ARCA, entrá a **Administrador de Relaciones de Clave Fiscal** y adherite al servicio **WSASS – Autogestión Certificados Homologación**.
2. Entrá a WSASS, creá un certificado nuevo pegando el contenido de `certs/pedido.csr` y guardá el resultado como `certs/homo.crt`.
3. En WSASS, en "Crear autorización a servicio", autorizá ese certificado para el servicio **wsfe**.
4. Dejá `"entorno": "homo"` en `config.json`. En homologación, cualquier número de punto de venta sirve.
5. Corré `npm run probar-conexion`. Si da todo ✔, probá emitir con `npm run web`.

### 3. Pasar a producción

1. **Certificado:** en ARCA, **Administración de Certificados Digitales** → agregá un alias (ej. `facturador`) → subí `certs/pedido.csr` → descargá el certificado y guardalo como `certs/prod.crt`.
2. **Autorizar el servicio:** **Administrador de Relaciones de Clave Fiscal** → Nueva relación → ARCA → WebServices → **Facturación Electrónica**. Como representante elegí el computador fiscal con el alias del paso anterior. (Ojo: la rama es *WebServices*, no *Servicios interactivos*.)
3. **Punto de venta nuevo:** **Administración de puntos de venta y domicilios** → Agregar → sistema **"Factura Electrónica - Monotributo - Web Services"**. El punto de venta 00001 que usás en "Comprobantes en línea" no sirve para esto. El nuevo arranca su propia numeración desde 1.
4. En `config.json` cambiá:
   - `"entorno": "prod"`
   - `"certificado": "certs/prod.crt"`
   - `"emisor.puntoVenta"`: el número del punto de venta que creaste
5. Corré `npm run probar-conexion`. Te tiene que mostrar "última Factura C = 0".

### 4. Gmail

1. Tu cuenta de Google tiene que tener la verificación en 2 pasos activada.
2. Creá una contraseña de aplicación en https://myaccount.google.com/apppasswords.
3. Ponela en `.env` junto con tu mail (`GMAIL_USER`, `GMAIL_APP_PASSWORD`).
4. En `config.json` → `mail.para`, poné los 2 mails de destino. El asunto y el cuerpo también se editan ahí. Admiten las variables `{numero}`, `{total}`, `{fecha}`, `{emisor}` y `{receptor}`.

---

## Qué le manda a ARCA

- **Comprobante:** Factura C (tipo 11), concepto Servicios (2).
- **Receptor:** se identifica por CUIT (tipo de documento 80). Su condición frente al IVA es Responsable Inscripto (`condicionIvaId: 1`), dato obligatorio desde la RG 5616.
- **Importes:** total = neto, sin IVA, en pesos.
- **Ítems:** ARCA no recibe el detalle de ítems, solo el total. El detalle va únicamente en el PDF, igual que en "Comprobantes en línea".
- **Fechas:** por defecto, período, vencimiento y emisión son el día de hoy (como en tus facturas actuales). Se pueden cambiar en la página.

## Archivos

| Archivo | Qué hace |
|---|---|
| `src/wsaa.ts` | Autenticación con el certificado. El ticket se cachea 12 h en `.cache/` |
| `src/wsfe.ts` | Último número autorizado y pedido de CAE |
| `src/pdf.ts` | PDF con el mismo diseño que el de ARCA, más el QR (RG 4892) |
| `src/mail.ts` | Envío por Gmail |
| `src/facturar.ts` | Orquesta todo. Si el mail falla, la factura igual queda emitida y guardada |
| `src/server.ts` + `public/` | Página local (solo escucha en 127.0.0.1) |
| `src/cli.ts` | Uso por consola |

> Nunca subas `certs/`, `.env` ni `config.json` a un repo público. Ya están en `.gitignore`.
