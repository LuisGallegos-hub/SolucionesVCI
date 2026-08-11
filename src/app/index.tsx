import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  SafeAreaView,
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  Alert,
  StatusBar,
  Platform,
} from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import { Asset } from "expo-asset";
// Logo real de la empresa (src/img/logo.png) — ajusta la ruta si tu archivo
// index.tsx no está en src/app/ o el logo no está en src/img/
import logoAsset from "../img/logo.png";

// ─── Types ────────────────────────────────────────────────────────────────────

type Screen =
  | "home"
  | "bolsas"
  | "bobinas"
  | "clientes"
  | "cotizaciones"
  | "historial"
  | "configuracion";

interface Cliente {
  id: string;
  nombre: string;
  empresa: string;
  telefono: string;
  correo: string;
  direccion: string;
}

// Un renglón / producto dentro de una cotización (puede haber varios, como en
// el formato de "Soluciones VCI" con varias filas en la misma cotización).
interface CotizacionItem {
  id: string;
  producto: string;
  medidas: string;
  calibre?: string;
  color?: string;
  presentacion?: string;
  cantidad: string;
  precioUnitario: string; // precio de VENTA (lo que ve el cliente)
  precioTotal: string;
  // SOLO uso interno / historial propio — NUNCA se incluye en el PDF del cliente
  costoPieza?: string;
  gananciaInfo?: string;
}

interface Cotizacion {
  id: string;
  numero: string;
  cliente: string;
  fecha: string;
  items: CotizacionItem[];
  observaciones: string;
  // Campos adicionales para el formato profesional tipo "Soluciones VCI"
  atencion?: string;
  proyecto?: string;
  condicionesPago?: string;
  tiempoEntrega?: string;
  entrega?: string;
  clienteEmpresa?: string;
  clienteDomicilio?: string;
  clienteTelefono?: string;
  clienteEmail?: string;
}

interface Config {
  empresa: string;
  telefono: string;
  correo: string;
  direccion: string;
  moneda: string;
  iva: string;
  rfc?: string;
  sitioWeb?: string;
  // Data URI del logo (data:image/png;base64,....) — se agrega en Configuración
  logoBase64?: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const COLORS = {
  primary: "#0B4A7D",
  secondary: "#1E88E5",
  bg: "#F4F6F8",
  card: "#FFFFFF",
  text: "#1A2B45",
  textLight: "#6B7A8D",
  border: "#DDE3EC",
  success: "#27AE60",
  danger: "#E74C3C",
  warning: "#F39C12",
  accent: "#00B4D8",
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const n = (v: string) => parseFloat(v) || 0;
const fmt = (v: number, dec = 4) => (isNaN(v) ? "—" : v.toFixed(dec));
const fmtMoney = (v: number) => (isNaN(v) ? "—" : `$${v.toFixed(2)}`);
const parseMoney = (s: string) => parseFloat((s ?? "").replace(/[^\d.-]/g, "")) || 0;
const uid = () => Math.random().toString(36).slice(2, 9).toUpperCase();
const today = () => new Date().toLocaleDateString("es-MX");

// Escapa texto para insertarlo de forma segura dentro del HTML del PDF
const escapeHtml = (s: string) =>
  (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ─── Generación de PDF de Cotización (solo info. de producto para el cliente) ─
// IMPORTANTE: este documento es lo que ve el cliente. Nunca debe incluir
// costos internos, precio por kilo, rendimientos, kg por millar ni ganancias:
// solo producto, medidas, cantidad, precio unitario y precio total.

function buildCotizacionHTML(cot: Cotizacion, config: Config): string {
  const moneda = config.moneda || "MXN";
  const subtotal = cot.items.reduce((sum, it) => sum + parseMoney(it.precioTotal), 0);
  const ivaPct = n(config.iva || "0");
  const ivaMonto = subtotal * (ivaPct / 100);
  const totalFinal = subtotal + ivaMonto;

  const logoHtml = config.logoBase64
    ? `<img src="${config.logoBase64}" style="height:56px;object-fit:contain;" />`
    : `<div style="width:56px;height:56px;border-radius:50%;background:#0B4A7D;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:22px;">${escapeHtml((config.empresa || "SV").slice(0, 2).toUpperCase())}</div>`;

  const filasProductos = cot.items
    .map(
      (it) => `
          <tr>
            <td>
              <div class="descMain">${escapeHtml(it.producto)}</div>
              ${it.medidas ? `<div class="descSub">${escapeHtml(it.medidas)}</div>` : ""}
            </td>
            <td class="center">${escapeHtml(it.calibre || "—")}</td>
            <td class="center">${escapeHtml(it.color || "—")}</td>
            <td class="center">${escapeHtml(it.presentacion || "—")}</td>
            <td class="center">${escapeHtml(it.cantidad)}</td>
            <td class="right">${escapeHtml(it.precioUnitario)}</td>
            <td class="right"><b>${escapeHtml(it.precioTotal)}</b></td>
          </tr>`
    )
    .join("");

  return `
  <html>
    <head>
      <meta charset="utf-8" />
      <style>
        * { box-sizing: border-box; font-family: Helvetica, Arial, sans-serif; }
        body { padding: 26px; color: #1A2B45; font-size: 12px; }
        .headerTop { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 10px; }
        .headerLeft { display: flex; align-items: center; gap: 12px; }
        .empresaNombre { font-size: 17px; font-weight: 800; color: #0B4A7D; letter-spacing: 0.5px; }
        .empresaSub { font-size: 10px; color: #6B7A8D; }
        .headerRight { text-align: right; font-size: 10px; color: #4A5A6E; line-height: 1.5; }
        .headerRight b { color: #1A2B45; }

        .bannerRow { display: flex; gap: 10px; margin-top: 14px; }
        .banner { flex: 1; background: #0B4A7D; color: #fff; border-radius: 4px; display: flex; overflow: hidden; }
        .bannerLabel { background: #08375E; padding: 8px 12px; font-weight: 700; font-size: 11px; display: flex; align-items: center; white-space: nowrap; }
        .bannerValue { padding: 8px 12px; font-weight: 600; font-size: 12px; display: flex; align-items: center; }

        .infoTable { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 11px; }
        .infoTable td { border: 1px solid #DDE3EC; padding: 6px 10px; vertical-align: top; }
        .infoLbl { background: #EEF3F8; font-weight: 700; color: #0B4A7D; width: 16%; }

        .prodTable { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 11px; }
        .prodTable th { background: #0B4A7D; color: #fff; padding: 8px 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; }
        .prodTable td { border-bottom: 1px solid #EEF1F5; padding: 8px 6px; vertical-align: top; }
        .descMain { font-weight: 700; color: #1A2B45; }
        .descSub { color: #6B7A8D; font-size: 10px; margin-top: 2px; }
        .center { text-align: center; }
        .right { text-align: right; }

        .bottomRow { display: flex; justify-content: space-between; margin-top: 16px; gap: 20px; }
        .obsBox { flex: 1.4; border: 1px solid #DDE3EC; border-radius: 4px; padding: 10px 12px; font-size: 10px; color: #4A5A6E; }
        .obsTitle { font-weight: 700; color: #0B4A7D; font-size: 11px; margin-bottom: 4px; text-transform: uppercase; }
        .firmaLine { margin-top: 26px; font-weight: 700; color: #C0392B; font-size: 11px; }

        .totalsBox { flex: 1; }
        .totalsTable { width: 100%; border-collapse: collapse; font-size: 12px; }
        .totalsTable td { border: 1px solid #DDE3EC; padding: 7px 10px; }
        .totalsLbl { background: #EEF3F8; font-weight: 700; color: #0B4A7D; }
        .totalsFinal td { background: #0B4A7D; color: #fff; font-weight: 800; font-size: 13px; }

        .footer { margin-top: 24px; font-size: 9px; color: #9AA6B5; text-align: center; }
      </style>
    </head>
    <body>
      <div class="headerTop">
        <div class="headerLeft">
          ${logoHtml}
          <div>
            <div class="empresaNombre">${escapeHtml(config.empresa || "SOLUCIONES VCI")}</div>
            <div class="empresaSub">CORROSION INHIBITING PRODUCTS</div>
          </div>
        </div>
        <div class="headerRight">
          ${config.rfc ? `<div>RFC <b>${escapeHtml(config.rfc)}</b></div>` : ""}
          ${config.correo ? `<div>${escapeHtml(config.correo)}</div>` : ""}
          ${config.sitioWeb ? `<div>${escapeHtml(config.sitioWeb)}</div>` : ""}
          ${config.direccion ? `<div>${escapeHtml(config.direccion)}</div>` : ""}
        </div>
      </div>

      <div class="bannerRow">
        <div class="banner">
          <div class="bannerLabel">COTIZACIÓN</div>
          <div class="bannerValue">${escapeHtml(cot.numero)}</div>
        </div>
        ${cot.atencion ? `
        <div class="banner">
          <div class="bannerLabel">ATENCIÓN</div>
          <div class="bannerValue">${escapeHtml(cot.atencion)}</div>
        </div>` : ""}
      </div>

      <table class="infoTable">
        <tr>
          <td class="infoLbl">FECHA</td><td>${escapeHtml(cot.fecha)}</td>
          <td class="infoLbl">PROYECTO</td><td>${escapeHtml(cot.proyecto || "—")}</td>
        </tr>
        <tr>
          <td class="infoLbl">CLIENTE</td>
          <td colspan="3">
            <b>${escapeHtml(cot.cliente)}</b>${cot.clienteEmpresa ? ` — ${escapeHtml(cot.clienteEmpresa)}` : ""}
            ${cot.clienteDomicilio ? `<br/><span style="color:#6B7A8D;">${escapeHtml(cot.clienteDomicilio)}</span>` : ""}
          </td>
        </tr>
        ${(cot.clienteTelefono || cot.clienteEmail) ? `
        <tr>
          <td class="infoLbl">TELÉFONO</td><td>${escapeHtml(cot.clienteTelefono || "—")}</td>
          <td class="infoLbl">EMAIL</td><td>${escapeHtml(cot.clienteEmail || "—")}</td>
        </tr>` : ""}
        <tr>
          <td class="infoLbl">TIEMPO ENTREGA</td><td>${escapeHtml(cot.tiempoEntrega || "—")}</td>
          <td class="infoLbl">COND. PAGO</td><td>${escapeHtml(cot.condicionesPago || "—")}</td>
        </tr>
        ${cot.entrega ? `
        <tr>
          <td class="infoLbl">ENTREGA</td><td colspan="3">${escapeHtml(cot.entrega)}</td>
        </tr>` : ""}
      </table>

      <table class="prodTable">
        <thead>
          <tr>
            <th style="text-align:left;">Descripción</th>
            <th>Calibre</th>
            <th>Color</th>
            <th>Presentación</th>
            <th>Cantidad</th>
            <th>Precio Unit.</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          ${filasProductos}
        </tbody>
      </table>

      <div class="bottomRow">
        <div class="obsBox">
          <div class="obsTitle">Observaciones</div>
          ${escapeHtml(cot.observaciones || "Esta cotización tiene una validez de 15 días a partir de su expedición.")}
          <div class="firmaLine">CLIENTE:</div>
        </div>
        <div class="totalsBox">
          <table class="totalsTable">
            <tr><td class="totalsLbl">SUBTOTAL</td><td class="right">${fmtMoney(subtotal)}</td></tr>
            <tr><td class="totalsLbl">IVA (${escapeHtml(String(ivaPct))}%)</td><td class="right">${fmtMoney(ivaMonto)}</td></tr>
            <tr class="totalsFinal"><td>TOTAL (${escapeHtml(moneda)})</td><td class="right">${fmtMoney(totalFinal)}</td></tr>
          </table>
        </div>
      </div>

      <div class="footer">Cotización generada por ${escapeHtml(config.empresa || "SOLUCIONES VCI")} · ${escapeHtml(cot.fecha)}</div>
    </body>
  </html>`;
}

async function compartirCotizacion(cot: Cotizacion, config: Config) {
  try {
    const html = buildCotizacionHTML(cot, config);
    const { base64 } = await Print.printToFileAsync({ html, base64: true });

    if (!base64) {
      throw new Error("No se recibió el contenido del PDF en base64");
    }

    // Escribimos el PDF directamente desde el base64 en una ruta propia.
    // Evitamos copyAsync sobre el archivo temporal de expo-print porque
    // en algunos dispositivos Android (dentro del sandbox de Expo Go)
    // ese archivo temporal no es legible para copiar ("isn't readable").
    const destino = `${FileSystem.documentDirectory}Cotizacion_${cot.numero}.pdf`;
    await FileSystem.writeAsStringAsync(destino, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const disponible = await Sharing.isAvailableAsync();
    if (!disponible) {
      Alert.alert("No disponible", "Compartir no está disponible en este dispositivo");
      return;
    }

    await Sharing.shareAsync(destino, {
      mimeType: "application/pdf",
      dialogTitle: `Cotización ${cot.numero}`,
      UTI: "com.adobe.pdf",
    });
  } catch (e: any) {
    console.error("Error al compartir cotización:", e);
    Alert.alert(
      "Error al generar PDF",
      `No se pudo generar/compartir el PDF.\n\nDetalle: ${e?.message ?? String(e)}`
    );
  }
}

// ─── Sub-components (inline) ──────────────────────────────────────────────────

function Header({ title, onBack }: { title: string; onBack?: () => void }) {
  return (
    <View style={styles.header}>
      {onBack && (
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Text style={styles.backBtnText}>‹</Text>
        </TouchableOpacity>
      )}
      <View style={styles.headerTitleWrap}>
        <Text style={styles.headerBrand}>SOLUCIONES VCI</Text>
        <Text style={styles.headerTitle}>{title}</Text>
      </View>
    </View>
  );
}

function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

function Label({ text }: { text: string }) {
  return <Text style={styles.label}>{text}</Text>;
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  multiline,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  keyboardType?: "default" | "numeric" | "email-address" | "phone-pad";
  multiline?: boolean;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Label text={label} />
      <TextInput
        style={[styles.input, multiline && styles.inputMulti]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder ?? label}
        placeholderTextColor={COLORS.textLight}
        keyboardType={keyboardType ?? "default"}
        multiline={multiline}
      />
    </View>
  );
}

function ResultRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <View style={[styles.resultRow, highlight && styles.resultRowHL]}>
      <Text style={[styles.resultLabel, highlight && styles.resultLabelHL]}>{label}</Text>
      <Text style={[styles.resultValue, highlight && styles.resultValueHL]}>{value}</Text>
    </View>
  );
}

function Btn({
  label,
  onPress,
  color,
  small,
}: {
  label: string;
  onPress: () => void;
  color?: string;
  small?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.btn, { backgroundColor: color ?? COLORS.primary }, small && styles.btnSmall]}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <Text style={[styles.btnText, small && styles.btnTextSmall]}>{label}</Text>
    </TouchableOpacity>
  );
}

// Campos adicionales para armar la cotización con formato profesional
// (Atención, Proyecto, datos de contacto del cliente, tiempo de entrega,
// condiciones de pago y entrega). Color/Presentación ahora van por producto.
function CamposExtra({
  atencion, setAtencion,
  proyecto, setProyecto,
  clienteEmpresa, setClienteEmpresa,
  clienteDomicilio, setClienteDomicilio,
  clienteTelefono, setClienteTelefono,
  clienteEmail, setClienteEmail,
  tiempoEntrega, setTiempoEntrega,
  condicionesPago, setCondicionesPago,
  entrega, setEntrega,
}: {
  atencion: string; setAtencion: (v: string) => void;
  proyecto: string; setProyecto: (v: string) => void;
  clienteEmpresa: string; setClienteEmpresa: (v: string) => void;
  clienteDomicilio: string; setClienteDomicilio: (v: string) => void;
  clienteTelefono: string; setClienteTelefono: (v: string) => void;
  clienteEmail: string; setClienteEmail: (v: string) => void;
  tiempoEntrega: string; setTiempoEntrega: (v: string) => void;
  condicionesPago: string; setCondicionesPago: (v: string) => void;
  entrega: string; setEntrega: (v: string) => void;
}) {
  return (
    <Card style={{ marginTop: 12 }}>
      <Text style={styles.sectionTitle}>Datos para Cotización Formal</Text>
      <View style={styles.row2}>
        <View style={styles.halfField}>
          <Field label="Atención (contacto)" value={atencion} onChangeText={setAtencion} />
        </View>
        <View style={styles.halfField}>
          <Field label="Proyecto" value={proyecto} onChangeText={setProyecto} />
        </View>
      </View>
      <Field label="Empresa del Cliente" value={clienteEmpresa} onChangeText={setClienteEmpresa} />
      <Field label="Domicilio del Cliente" value={clienteDomicilio} onChangeText={setClienteDomicilio} multiline />
      <View style={styles.row2}>
        <View style={styles.halfField}>
          <Field label="Teléfono Cliente" value={clienteTelefono} onChangeText={setClienteTelefono} keyboardType="phone-pad" />
        </View>
        <View style={styles.halfField}>
          <Field label="Email Cliente" value={clienteEmail} onChangeText={setClienteEmail} keyboardType="email-address" />
        </View>
      </View>
      <View style={styles.row2}>
        <View style={styles.halfField}>
          <Field label="Tiempo de Entrega" value={tiempoEntrega} onChangeText={setTiempoEntrega} />
        </View>
        <View style={styles.halfField}>
          <Field label="Condiciones de Pago" value={condicionesPago} onChangeText={setCondicionesPago} />
        </View>
      </View>
      <Field label="Entrega" value={entrega} onChangeText={setEntrega} />
    </Card>
  );
}

// ─── Screen: Home ─────────────────────────────────────────────────────────────

const HOME_CARDS = [
  { key: "bolsas" as Screen, icon: "📦", title: "Cotizador de Bolsas", desc: "Calcula precios para bolsas VCI" },
  { key: "bobinas" as Screen, icon: "🎞", title: "Cotizador de Bobinas", desc: "Calcula precios para bobinas VCI" },
  { key: "historial" as Screen, icon: "📚", title: "Cotizaciones Guardadas", desc: "Consulta y comparte tus cotizaciones" },
];

function HomeScreen({ onNav }: { onNav: (s: Screen) => void }) {
  return (
    <View style={styles.flex}>
      <View style={styles.homeBanner}>
        <Text style={styles.homeBannerTitle}>SOLUCIONES VCI</Text>
        <Text style={styles.homeBannerSub}>Sistema Profesional de Cotizaciones</Text>
      </View>
      <ScrollView contentContainerStyle={styles.homeGrid} showsVerticalScrollIndicator={false}>
        {HOME_CARDS.map((c) => (
          <TouchableOpacity
            key={c.key}
            style={styles.homeCard}
            onPress={() => onNav(c.key)}
            activeOpacity={0.88}
          >
            <View style={styles.homeCardIconWrap}>
              <Text style={styles.homeCardIcon}>{c.icon}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.homeCardTitle}>{c.title}</Text>
              <Text style={styles.homeCardDesc}>{c.desc}</Text>
            </View>
            <Text style={styles.homeCardArrowText}>›</Text>
          </TouchableOpacity>
        ))}
        <View style={{ height: 90 }} />
      </ScrollView>

      <TouchableOpacity
        style={styles.configFab}
        onPress={() => onNav("configuracion")}
        activeOpacity={0.85}
      >
        <Text style={styles.configFabIcon}>⚙</Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Screen: Bolsas ───────────────────────────────────────────────────────────

function BolsasScreen({
  clientes,
  config,
  getPreviewNumero,
  commitNumero,
  onBack,
  onSaveCotizacion,
}: {
  clientes: Cliente[];
  config: Config;
  getPreviewNumero: () => string;
  commitNumero: () => string;
  onBack: () => void;
  onSaveCotizacion: (c: Cotizacion) => void;
}) {
  const [numero, setNumero] = useState(() => getPreviewNumero());
  const [cliente, setCliente] = useState("");
  const [precioKilo, setPrecioKilo] = useState("");
  const [ancho, setAncho] = useState("");
  const [largo, setLargo] = useState("");
  const [fuelle, setFuelle] = useState("");
  const [calibre, setCalibre] = useState("");
  const [color, setColor] = useState("");
  const [presentacion, setPresentacion] = useState("");
  const [ganancia, setGanancia] = useState("");
  const [obs, setObs] = useState("");
  const [items, setItems] = useState<CotizacionItem[]>([]);

  const [atencion, setAtencion] = useState("");
  const [proyecto, setProyecto] = useState("");
  const [clienteEmpresa, setClienteEmpresa] = useState("");
  const [clienteDomicilio, setClienteDomicilio] = useState("");
  const [clienteTelefono, setClienteTelefono] = useState("");
  const [clienteEmail, setClienteEmail] = useState("");
  const [tiempoEntrega, setTiempoEntrega] = useState("");
  const [condicionesPago, setCondicionesPago] = useState("");
  const [entrega, setEntrega] = useState("");

  const calc = useMemo(() => {
    const anchoTotal = n(ancho) + (n(fuelle) * 2);
    // "pesoMillar": peso (en kg) que se necesita para producir 1000 piezas (un millar)
    const pesoMillar = (n(largo) * anchoTotal * (n(calibre) / 20)) / 1000;
    // Peso real de UNA sola bolsa, en gramos (X kg/1000 piezas = X gramos/pieza)
    const pesoPiezaG = pesoMillar;
    const kgMillar = pesoMillar;
    const precioMillar = n(precioKilo) * kgMillar;
    const costoPieza = precioMillar / 1000; // costo por bolsa
    const rendimiento = kgMillar > 0 ? 1000 / kgMillar : 0;
    const bolsasporkilo = rendimiento;
    // Mínimo de producción = bolsas por kilo × 100 kilos
    const minimoProduccion = bolsasporkilo * 100;
    // Ganancia: costo ÷ lo que ponga el usuario (ej. 2.1 / 0.7 = 3 de venta)
    const gananciaDiv = n(ganancia);
    const precioVenta = gananciaDiv > 0 ? costoPieza / gananciaDiv : 0;
    const gananciaPorBolsa = precioVenta - costoPieza;
    const precioTotal = precioVenta * minimoProduccion;

    return { anchoTotal, pesoMillar, pesoPiezaG, kgMillar, precioMillar, costoPieza, rendimiento, bolsasporkilo, minimoProduccion, precioVenta, gananciaPorBolsa, precioTotal };
  }, [precioKilo, ancho, largo, fuelle, calibre, ganancia]);

  const tieneMedidas = !!(ancho && largo && calibre);

  const buildItem = (): CotizacionItem => ({
    id: uid(),
    producto: "Bolsa VCI",
    medidas: `${ancho}+${fuelle || 0}x2x${largo}`,
    calibre, color, presentacion,
    cantidad: fmt(calc.minimoProduccion, 0),
    precioUnitario: fmtMoney(calc.precioVenta),
    precioTotal: fmtMoney(calc.precioTotal),
    costoPieza: fmtMoney(calc.costoPieza),
    gananciaInfo: `$${fmt(calc.gananciaPorBolsa, 2)} por bolsa`,
  });

  const limpiarMedidas = () => {
    setAncho(""); setLargo(""); setFuelle(""); setCalibre("");
    setPrecioKilo(""); setColor(""); setPresentacion(""); setGanancia("");
  };

  const handleAgregarOtra = () => {
    if (!tieneMedidas) return Alert.alert("Faltan datos", "Ingresa al menos Ancho, Largo y Calibre");
    setItems((p) => [...p, buildItem()]);
    limpiarMedidas();
  };

  const handleQuitarItem = (id: string) => setItems((p) => p.filter((it) => it.id !== id));

  // Junta los items ya agregados + el que está en pantalla (si tiene medidas)
  const itemsFinal = (): CotizacionItem[] => {
    const extra = tieneMedidas ? [buildItem()] : [];
    return [...items, ...extra];
  };

  const buildCot = (numeroFinal: string): Cotizacion => ({
    id: uid(),
    numero: numeroFinal,
    cliente,
    fecha: today(),
    items: itemsFinal(),
    observaciones: obs,
    atencion, proyecto,
    condicionesPago, tiempoEntrega, entrega,
    clienteEmpresa, clienteDomicilio, clienteTelefono, clienteEmail,
  });

  const handleSave = () => {
    const finales = itemsFinal();
    if (finales.length === 0) return Alert.alert("Faltan datos", "Ingresa al menos las medidas de una bolsa");
    const numeroFinal = commitNumero(); // el folio SOLO avanza aquí, al guardar
    onSaveCotizacion(buildCot(numeroFinal));
    setItems([]);
    limpiarMedidas();
    setNumero(getPreviewNumero());
    Alert.alert("Éxito", "Cotización guardada");
  };

  const handleShare = () => {
    const finales = itemsFinal();
    if (finales.length === 0) return Alert.alert("Faltan datos", "Ingresa al menos las medidas de una bolsa");
    compartirCotizacion(buildCot(numero), config);
  };

  return (
    <View style={styles.flex}>
      <Header title="Cotizador de Bolsas" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.screenPad} showsVerticalScrollIndicator={false}>
        <Card>
          <View style={styles.cotHeader}>
            <Text style={styles.sectionTitle}>Datos del Cliente</Text>
            <Text style={styles.cotNumValue}>{numero}</Text>
          </View>
          <Field label="Cliente (opcional para probar)" value={cliente} onChangeText={setCliente} />
          <Field label="Precio por Kilo ($)" value={precioKilo} onChangeText={setPrecioKilo} keyboardType="numeric" />
        </Card>

        <Card style={{ marginTop: 12 }}>
          <Text style={styles.sectionTitle}>Medidas</Text>
          <View style={styles.row2}>
            <View style={styles.halfField}>
              <Field label="Ancho (cm)" value={ancho} onChangeText={setAncho} keyboardType="numeric" />
            </View>
            <View style={styles.halfField}>
              <Field label="Largo (cm)" value={largo} onChangeText={setLargo} keyboardType="numeric" />
            </View>
          </View>
          <View style={styles.row2}>
            <View style={styles.halfField}>
              <Field label="Fuelle (cm)" value={fuelle} onChangeText={setFuelle} keyboardType="numeric" />
            </View>
            <View style={styles.halfField}>
              <Field label="Calibre" value={calibre} onChangeText={setCalibre} keyboardType="numeric" />
            </View>
          </View>
          <View style={styles.row2}>
            <View style={styles.halfField}>
              <Field label="Color" value={color} onChangeText={setColor} />
            </View>
            <View style={styles.halfField}>
              <Field label="Presentación" value={presentacion} onChangeText={setPresentacion} />
            </View>
          </View>
          <Field label="Ganancia (divide el costo entre esto)" value={ganancia} onChangeText={setGanancia} keyboardType="numeric" placeholder="ej. 0.7" />
          <Field label="Observaciones" value={obs} onChangeText={setObs} multiline />
        </Card>

        <View style={styles.actionRow}>
          <Btn label="➕ Agregar Otra Bolsa a esta Cotización" onPress={handleAgregarOtra} color={COLORS.accent} />
        </View>

        {items.length > 0 && (
          <Card style={{ marginTop: 12 }}>
            <Text style={styles.sectionTitle}>Bolsas Agregadas ({items.length})</Text>
            {items.map((it) => (
              <View key={it.id} style={styles.itemRow}>
                <View style={styles.flex}>
                  <Text style={styles.itemRowTitle}>{it.medidas} · Cal.{it.calibre || "—"}</Text>
                  <Text style={styles.itemRowSub}>{it.cantidad} pzas · {it.precioUnitario} c/u · {it.precioTotal}</Text>
                </View>
                <TouchableOpacity onPress={() => handleQuitarItem(it.id)}>
                  <Text style={styles.itemRowRemove}>✕</Text>
                </TouchableOpacity>
              </View>
            ))}
          </Card>
        )}

        <CamposExtra
          atencion={atencion} setAtencion={setAtencion}
          proyecto={proyecto} setProyecto={setProyecto}
          clienteEmpresa={clienteEmpresa} setClienteEmpresa={setClienteEmpresa}
          clienteDomicilio={clienteDomicilio} setClienteDomicilio={setClienteDomicilio}
          clienteTelefono={clienteTelefono} setClienteTelefono={setClienteTelefono}
          clienteEmail={clienteEmail} setClienteEmail={setClienteEmail}
          tiempoEntrega={tiempoEntrega} setTiempoEntrega={setTiempoEntrega}
          condicionesPago={condicionesPago} setCondicionesPago={setCondicionesPago}
          entrega={entrega} setEntrega={setEntrega}
        />

        <Card style={{ marginTop: 12 }}>
          <Text style={styles.sectionTitle}>Resultados (bolsa actual)</Text>
          <ResultRow label="Ancho Total" value={`${fmt(calc.anchoTotal, 2)} cm`} />
          <ResultRow label="Peso por Pieza" value={`${fmt(calc.pesoPiezaG, 2)} g`} />
          <ResultRow label="Kg por Millar" value={`${fmt(calc.kgMillar, 4)} kg`} />
          <ResultRow label="Costo por Millar" value={fmtMoney(calc.precioMillar)} />
          <ResultRow label="Costo por Pieza" value={fmtMoney(calc.costoPieza)} />
          <ResultRow label="Bolsas por Kilo" value={fmt(calc.bolsasporkilo, 2)} />
          <ResultRow label="Mínimo de Producción" value={`${fmt(calc.minimoProduccion, 0)} pzas`} />
          <ResultRow label="Precio de Venta (por bolsa)" value={fmtMoney(calc.precioVenta)} />
          <ResultRow label="Ganancia por Bolsa" value={fmtMoney(calc.gananciaPorBolsa)} />
          <ResultRow label="Precio Total (venta)" value={fmtMoney(calc.precioTotal)} highlight />
        </Card>

        <View style={styles.actionRow}>
          <Btn label="💾 Guardar Cotización" onPress={handleSave} />
          <Btn label="📤 Compartir PDF" onPress={handleShare} color={COLORS.secondary} />
        </View>
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

// ─── Screen: Bobinas ──────────────────────────────────────────────────────────

function BobinasScreen({
  config,
  getPreviewNumero,
  commitNumero,
  onBack,
  onSaveCotizacion,
}: {
  config: Config;
  getPreviewNumero: () => string;
  commitNumero: () => string;
  onBack: () => void;
  onSaveCotizacion: (c: Cotizacion) => void;
}) {
  const [numero, setNumero] = useState(() => getPreviewNumero());
  const [cliente, setCliente] = useState("");
  const [precioKilo, setPrecioKilo] = useState("");
  const [ancho, setAncho] = useState("");
  const [metros, setMetros] = useState("");
  const [calibre, setCalibre] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [color, setColor] = useState("");
  const [presentacion, setPresentacion] = useState("");
  const [ganancia, setGanancia] = useState("");
  const [obs, setObs] = useState("");
  const [items, setItems] = useState<CotizacionItem[]>([]);

  const [atencion, setAtencion] = useState("");
  const [proyecto, setProyecto] = useState("");
  const [clienteEmpresa, setClienteEmpresa] = useState("");
  const [clienteDomicilio, setClienteDomicilio] = useState("");
  const [clienteTelefono, setClienteTelefono] = useState("");
  const [clienteEmail, setClienteEmail] = useState("");
  const [tiempoEntrega, setTiempoEntrega] = useState("");
  const [condicionesPago, setCondicionesPago] = useState("");
  const [entrega, setEntrega] = useState("");

  const calc = useMemo(() => {
    const peso = (n(ancho) * n(metros) * n(calibre)) / 20000;
    const kgMillar = peso;
    const costoMetro = kgMillar > 0 ? (n(precioKilo) * kgMillar) / n(metros || "1") : 0;
    // Ganancia: costo ÷ lo que ponga el usuario (ej. 2.1 / 0.7 = 3 de venta)
    const gananciaDiv = n(ganancia);
    const precioVenta = gananciaDiv > 0 ? costoMetro / gananciaDiv : 0;
    const gananciaPorMetro = precioVenta - costoMetro;
    const precioTotal = peso * n(precioKilo) * n(cantidad || "0") > 0
      ? precioVenta * n(cantidad || "0")
      : 0;
    return { peso, kgMillar, costoMetro, precioVenta, gananciaPorMetro, precioTotal };
  }, [precioKilo, ancho, metros, calibre, cantidad, ganancia]);

  const tieneMedidas = !!(ancho && metros && calibre);

  const buildItem = (): CotizacionItem => ({
    id: uid(),
    producto: "Bobina VCI",
    medidas: `${ancho}cm x ${metros}m`,
    calibre, color, presentacion,
    cantidad,
    precioUnitario: fmtMoney(calc.precioVenta),
    precioTotal: fmtMoney(calc.precioTotal),
    costoPieza: fmtMoney(calc.costoMetro),
    gananciaInfo: `$${fmt(calc.gananciaPorMetro, 2)} por metro`,
  });

  const limpiarMedidas = () => {
    setAncho(""); setMetros(""); setCalibre(""); setCantidad("");
    setPrecioKilo(""); setColor(""); setPresentacion(""); setGanancia("");
  };

  const handleAgregarOtra = () => {
    if (!tieneMedidas) return Alert.alert("Faltan datos", "Ingresa al menos Ancho, Metros y Calibre");
    setItems((p) => [...p, buildItem()]);
    limpiarMedidas();
  };

  const handleQuitarItem = (id: string) => setItems((p) => p.filter((it) => it.id !== id));

  const itemsFinal = (): CotizacionItem[] => {
    const extra = tieneMedidas ? [buildItem()] : [];
    return [...items, ...extra];
  };

  const buildCot = (numeroFinal: string): Cotizacion => ({
    id: uid(),
    numero: numeroFinal,
    cliente,
    fecha: today(),
    items: itemsFinal(),
    observaciones: obs,
    atencion, proyecto,
    condicionesPago, tiempoEntrega, entrega,
    clienteEmpresa, clienteDomicilio, clienteTelefono, clienteEmail,
  });

  const handleSave = () => {
    const finales = itemsFinal();
    if (finales.length === 0) return Alert.alert("Faltan datos", "Ingresa al menos las medidas de una bobina");
    const numeroFinal = commitNumero(); // el folio SOLO avanza aquí, al guardar
    onSaveCotizacion(buildCot(numeroFinal));
    setItems([]);
    limpiarMedidas();
    setNumero(getPreviewNumero());
    Alert.alert("Éxito", "Cotización guardada");
  };

  const handleShare = () => {
    const finales = itemsFinal();
    if (finales.length === 0) return Alert.alert("Faltan datos", "Ingresa al menos las medidas de una bobina");
    compartirCotizacion(buildCot(numero), config);
  };

  return (
    <View style={styles.flex}>
      <Header title="Cotizador de Bobinas" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.screenPad} showsVerticalScrollIndicator={false}>
        <Card>
          <View style={styles.cotHeader}>
            <Text style={styles.sectionTitle}>Datos del Cliente</Text>
            <Text style={styles.cotNumValue}>{numero}</Text>
          </View>
          <Field label="Cliente (opcional para probar)" value={cliente} onChangeText={setCliente} />
          <Field label="Precio por Kilo ($)" value={precioKilo} onChangeText={setPrecioKilo} keyboardType="numeric" />
        </Card>

        <Card style={{ marginTop: 12 }}>
          <Text style={styles.sectionTitle}>Especificaciones</Text>
          <View style={styles.row2}>
            <View style={styles.halfField}>
              <Field label="Ancho (cm)" value={ancho} onChangeText={setAncho} keyboardType="numeric" />
            </View>
            <View style={styles.halfField}>
              <Field label="Metros" value={metros} onChangeText={setMetros} keyboardType="numeric" />
            </View>
          </View>
          <View style={styles.row2}>
            <View style={styles.halfField}>
              <Field label="Calibre" value={calibre} onChangeText={setCalibre} keyboardType="numeric" />
            </View>
            <View style={styles.halfField}>
              <Field label="Cantidad" value={cantidad} onChangeText={setCantidad} keyboardType="numeric" />
            </View>
          </View>
          <View style={styles.row2}>
            <View style={styles.halfField}>
              <Field label="Color" value={color} onChangeText={setColor} />
            </View>
            <View style={styles.halfField}>
              <Field label="Presentación" value={presentacion} onChangeText={setPresentacion} />
            </View>
          </View>
          <Field label="Ganancia (divide el costo entre esto)" value={ganancia} onChangeText={setGanancia} keyboardType="numeric" placeholder="ej. 0.7" />
          <Field label="Observaciones" value={obs} onChangeText={setObs} multiline />
        </Card>

        <View style={styles.actionRow}>
          <Btn label="➕ Agregar Otra Bobina a esta Cotización" onPress={handleAgregarOtra} color={COLORS.accent} />
        </View>

        {items.length > 0 && (
          <Card style={{ marginTop: 12 }}>
            <Text style={styles.sectionTitle}>Bobinas Agregadas ({items.length})</Text>
            {items.map((it) => (
              <View key={it.id} style={styles.itemRow}>
                <View style={styles.flex}>
                  <Text style={styles.itemRowTitle}>{it.medidas} · Cal.{it.calibre || "—"}</Text>
                  <Text style={styles.itemRowSub}>{it.cantidad} · {it.precioUnitario} c/u · {it.precioTotal}</Text>
                </View>
                <TouchableOpacity onPress={() => handleQuitarItem(it.id)}>
                  <Text style={styles.itemRowRemove}>✕</Text>
                </TouchableOpacity>
              </View>
            ))}
          </Card>
        )}

        <CamposExtra
          atencion={atencion} setAtencion={setAtencion}
          proyecto={proyecto} setProyecto={setProyecto}
          clienteEmpresa={clienteEmpresa} setClienteEmpresa={setClienteEmpresa}
          clienteDomicilio={clienteDomicilio} setClienteDomicilio={setClienteDomicilio}
          clienteTelefono={clienteTelefono} setClienteTelefono={setClienteTelefono}
          clienteEmail={clienteEmail} setClienteEmail={setClienteEmail}
          tiempoEntrega={tiempoEntrega} setTiempoEntrega={setTiempoEntrega}
          condicionesPago={condicionesPago} setCondicionesPago={setCondicionesPago}
          entrega={entrega} setEntrega={setEntrega}
        />

        <Card style={{ marginTop: 12 }}>
          <Text style={styles.sectionTitle}>Resultados (bobina actual)</Text>
          <ResultRow label="Peso (kg)" value={fmt(calc.peso)} />
          <ResultRow label="Costo por Metro" value={fmtMoney(calc.costoMetro)} />
          <ResultRow label="Precio de Venta (por metro)" value={fmtMoney(calc.precioVenta)} />
          <ResultRow label="Ganancia por Metro" value={fmtMoney(calc.gananciaPorMetro)} />
          <ResultRow label="Precio Total (venta)" value={fmtMoney(calc.precioTotal)} highlight />
        </Card>

        <View style={styles.actionRow}>
          <Btn label="💾 Guardar Cotización" onPress={handleSave} />
          <Btn label="📤 Compartir PDF" onPress={handleShare} color={COLORS.secondary} />
        </View>
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

// ─── Screen: Clientes ─────────────────────────────────────────────────────────

function ClientesScreen({
  clientes,
  onAdd,
  onDelete,
  onBack,
}: {
  clientes: Cliente[];
  onAdd: (c: Cliente) => void;
  onDelete: (id: string) => void;
  onBack: () => void;
}) {
  const [nombre, setNombre] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [telefono, setTelefono] = useState("");
  const [correo, setCorreo] = useState("");
  const [direccion, setDireccion] = useState("");
  const [showForm, setShowForm] = useState(false);

  const handleSave = () => {
    if (!nombre) return Alert.alert("Error", "El nombre es requerido");
    onAdd({ id: uid(), nombre, empresa, telefono, correo, direccion });
    setNombre(""); setEmpresa(""); setTelefono(""); setCorreo(""); setDireccion("");
    setShowForm(false);
    Alert.alert("Éxito", "Cliente guardado");
  };

  return (
    <View style={styles.flex}>
      <Header title="Clientes" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.screenPad} showsVerticalScrollIndicator={false}>
        <Btn label={showForm ? "✕ Cancelar" : "+ Nuevo Cliente"} onPress={() => setShowForm((v) => !v)} color={showForm ? COLORS.danger : COLORS.primary} />

        {showForm && (
          <Card style={{ marginTop: 12 }}>
            <Text style={styles.sectionTitle}>Nuevo Cliente</Text>
            <Field label="Nombre *" value={nombre} onChangeText={setNombre} />
            <Field label="Empresa" value={empresa} onChangeText={setEmpresa} />
            <Field label="Teléfono" value={telefono} onChangeText={setTelefono} keyboardType="phone-pad" />
            <Field label="Correo" value={correo} onChangeText={setCorreo} keyboardType="email-address" />
            <Field label="Dirección" value={direccion} onChangeText={setDireccion} multiline />
            <View style={{ marginTop: 8 }}>
              <Btn label="Guardar Cliente" onPress={handleSave} color={COLORS.success} />
            </View>
          </Card>
        )}

        <Text style={[styles.sectionTitle, { marginTop: 20 }]}>
          {clientes.length} Cliente{clientes.length !== 1 ? "s" : ""} registrado{clientes.length !== 1 ? "s" : ""}
        </Text>

        {clientes.length === 0 && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>👤</Text>
            <Text style={styles.emptyText}>No hay clientes registrados</Text>
          </View>
        )}

        {clientes.map((c) => (
          <Card key={c.id} style={{ marginTop: 10 }}>
            <View style={styles.clienteRow}>
              <View style={styles.clienteAvatar}>
                <Text style={styles.clienteAvatarText}>{c.nombre[0]?.toUpperCase()}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.clienteNombre}>{c.nombre}</Text>
                {!!c.empresa && <Text style={styles.clienteInfo}>🏢 {c.empresa}</Text>}
                {!!c.telefono && <Text style={styles.clienteInfo}>📞 {c.telefono}</Text>}
                {!!c.correo && <Text style={styles.clienteInfo}>✉️ {c.correo}</Text>}
              </View>
              <TouchableOpacity onPress={() => Alert.alert("Eliminar", `¿Eliminar a ${c.nombre}?`, [
                { text: "Cancelar" },
                { text: "Eliminar", style: "destructive", onPress: () => onDelete(c.id) },
              ])}>
                <Text style={styles.deleteBtn}>🗑</Text>
              </TouchableOpacity>
            </View>
          </Card>
        ))}
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

// ─── Screen: Historial ────────────────────────────────────────────────────────

function HistorialScreen({
  cotizaciones,
  config,
  onDelete,
  onDuplicate,
  onBack,
}: {
  cotizaciones: Cotizacion[];
  config: Config;
  onDelete: (id: string) => void;
  onDuplicate: (c: Cotizacion) => void;
  onBack: () => void;
}) {
  const [selected, setSelected] = useState<Cotizacion | null>(null);

  const totalCot = (c: Cotizacion) => c.items.reduce((s, it) => s + parseMoney(it.precioTotal), 0);

  if (selected) {
    return (
      <View style={styles.flex}>
        <Header title="Detalle Cotización" onBack={() => setSelected(null)} />
        <ScrollView contentContainerStyle={styles.screenPad}>
          <Card>
            <View style={styles.detailBadge}>
              <Text style={styles.detailBadgeText}>{selected.numero}</Text>
            </View>
            <ResultRow label="Cliente" value={selected.cliente || "—"} />
            {!!selected.clienteEmpresa && <ResultRow label="Empresa Cliente" value={selected.clienteEmpresa} />}
            {!!selected.clienteDomicilio && <ResultRow label="Domicilio Cliente" value={selected.clienteDomicilio} />}
            {!!selected.clienteTelefono && <ResultRow label="Teléfono Cliente" value={selected.clienteTelefono} />}
            {!!selected.clienteEmail && <ResultRow label="Email Cliente" value={selected.clienteEmail} />}
            {!!selected.atencion && <ResultRow label="Atención" value={selected.atencion} />}
            {!!selected.proyecto && <ResultRow label="Proyecto" value={selected.proyecto} />}
            <ResultRow label="Fecha" value={selected.fecha} />
            {!!selected.tiempoEntrega && <ResultRow label="Tiempo de Entrega" value={selected.tiempoEntrega} />}
            {!!selected.condicionesPago && <ResultRow label="Condiciones de Pago" value={selected.condicionesPago} />}
            {!!selected.entrega && <ResultRow label="Entrega" value={selected.entrega} />}
            {!!selected.observaciones && <ResultRow label="Observaciones" value={selected.observaciones} />}
          </Card>

          <Text style={[styles.sectionTitle, { marginTop: 14 }]}>Productos ({selected.items.length})</Text>
          {selected.items.map((it, idx) => (
            <Card key={it.id} style={{ marginTop: 8 }}>
              <ResultRow label="Producto" value={it.producto} />
              <ResultRow label="Medidas" value={it.medidas} />
              {!!it.calibre && <ResultRow label="Calibre" value={it.calibre} />}
              {!!it.color && <ResultRow label="Color" value={it.color} />}
              {!!it.presentacion && <ResultRow label="Presentación" value={it.presentacion} />}
              <ResultRow label="Cantidad" value={it.cantidad} />
              <ResultRow label="Precio Unitario" value={it.precioUnitario} />
              {!!it.costoPieza && <ResultRow label="Costo (interno)" value={it.costoPieza} />}
              {!!it.gananciaInfo && <ResultRow label="Ganancia (interno)" value={it.gananciaInfo} />}
              <ResultRow label="Total" value={it.precioTotal} highlight />
            </Card>
          ))}

          <Card style={{ marginTop: 8 }}>
            <ResultRow label="TOTAL GENERAL" value={fmtMoney(totalCot(selected))} highlight />
          </Card>

          <View style={styles.actionRow}>
            <Btn label="📤 Compartir PDF" onPress={() => compartirCotizacion(selected, config)} />
          </View>
          <View style={[styles.row2, { marginTop: 12, gap: 8 }]}>
            <Btn label="Duplicar" onPress={() => { onDuplicate(selected); setSelected(null); Alert.alert("Duplicada"); }} color={COLORS.secondary} />
            <Btn label="Eliminar" onPress={() => { Alert.alert("Eliminar", "¿Seguro?", [{ text: "Cancelar" }, { text: "Eliminar", style: "destructive", onPress: () => { onDelete(selected.id); setSelected(null); } }]); }} color={COLORS.danger} />
          </View>
          <View style={{ height: 40 }} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <Header title="Cotizaciones" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.screenPad} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionTitle}>{cotizaciones.length} Cotización{cotizaciones.length !== 1 ? "es" : ""}</Text>
        {cotizaciones.length === 0 && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>📚</Text>
            <Text style={styles.emptyText}>Aún no hay cotizaciones guardadas</Text>
          </View>
        )}
        {[...cotizaciones].reverse().map((c) => (
          <TouchableOpacity key={c.id} onPress={() => setSelected(c)} activeOpacity={0.85}>
            <Card style={{ marginTop: 10 }}>
              <View style={styles.histRow}>
                <View style={styles.histBadge}>
                  <Text style={styles.histBadgeText}>{c.numero.slice(-4)}</Text>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.histNumero}>{c.numero}</Text>
                  <Text style={styles.histCliente}>{c.cliente || "Sin nombre"}</Text>
                  <Text style={styles.histInfo}>{c.items.length} producto{c.items.length !== 1 ? "s" : ""} · {c.fecha}</Text>
                </View>
                <View style={styles.histTotal}>
                  <Text style={styles.histTotalText}>{fmtMoney(totalCot(c))}</Text>
                  <Text style={styles.histVerText}>Ver ›</Text>
                </View>
              </View>
            </Card>
          </TouchableOpacity>
        ))}
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

// ─── Screen: Configuracion ────────────────────────────────────────────────────

function ConfiguracionScreen({
  config,
  onChange,
  onBack,
}: {
  config: Config;
  onChange: (c: Config) => void;
  onBack: () => void;
}) {
  const [local, setLocal] = useState(config);
  const set = (k: keyof Config) => (v: string) => setLocal((p) => ({ ...p, [k]: v }));

  return (
    <View style={styles.flex}>
      <Header title="Configuración" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.screenPad} showsVerticalScrollIndicator={false}>
        <Card>
          <Text style={styles.sectionTitle}>Datos de la Empresa</Text>
          <Field label="Nombre de Empresa" value={local.empresa} onChangeText={set("empresa")} />
          <Field label="RFC" value={local.rfc ?? ""} onChangeText={set("rfc")} />
          <Field label="Teléfono" value={local.telefono} onChangeText={set("telefono")} keyboardType="phone-pad" />
          <Field label="Correo (ventas)" value={local.correo} onChangeText={set("correo")} keyboardType="email-address" />
          <Field label="Sitio Web" value={local.sitioWeb ?? ""} onChangeText={set("sitioWeb")} />
          <Field label="Dirección" value={local.direccion} onChangeText={set("direccion")} multiline />
        </Card>

        <Card style={{ marginTop: 12 }}>
          <Text style={styles.sectionTitle}>Preferencias Fiscales</Text>
          <Field label="Moneda" value={local.moneda} onChangeText={set("moneda")} />
          <Field label="IVA %" value={local.iva} onChangeText={set("iva")} keyboardType="numeric" />
        </Card>

        <View style={styles.actionRow}>
          <Btn label="💾 Guardar Configuración" onPress={() => { onChange(local); Alert.alert("Éxito", "Configuración guardada"); }} color={COLORS.success} />
        </View>
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

// ─── Root Component ───────────────────────────────────────────────────────────

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cotizaciones, setCotizaciones] = useState<Cotizacion[]>([]);
  const folioRef = useRef(1);
  const [config, setConfig] = useState<Config>({
    empresa: "SOLUCIONES VCI",
    telefono: "449-978-72-29",
    correo: "ventas@solucionesvci.com",
    direccion: "Col. Fidel Velázquez Infonavit, CP 20199, Aguascalientes, Ags",
    moneda: "MXN",
    iva: "16",
    rfc: "MECC820514B37",
    sitioWeb: "www.solucionesvci.com",
  });

  // Carga el logo real (src/img/logo.png) una sola vez al abrir la app y lo
  // convierte a base64 para poder insertarlo en el PDF (Print/HTML necesita
  // una data URI, no puede usar el require() directo de la imagen).
  useEffect(() => {
    (async () => {
      try {
        const asset = Asset.fromModule(logoAsset);
        await asset.downloadAsync();
        if (!asset.localUri) return;
        const base64 = await FileSystem.readAsStringAsync(asset.localUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        setConfig((prev) => ({ ...prev, logoBase64: `data:image/png;base64,${base64}` }));
      } catch (e) {
        console.warn("No se pudo cargar el logo para el PDF:", e);
      }
    })();
  }, []);

  // Folio autoincremental: SVCI-0001, SVCI-0002, SVCI-0003...
  // - getPreviewNumero(): SOLO consulta el próximo folio, sin consumirlo
  //   (para mostrarlo en pantalla mientras el usuario está llenando datos).
  // - commitNumero(): consume/avanza el folio. Se llama ÚNICAMENTE cuando
  //   la cotización se GUARDA de verdad, para que folios no usados no se pierdan.
  // Usamos useRef (no useState) porque esto se lee mientras se está
  // renderizando otra pantalla, y usar setState ahí produce el error
  // "Cannot update a component while rendering a different component".
  const getPreviewNumero = () => `SVCI-${String(folioRef.current).padStart(4, "0")}`;
  const commitNumero = () => {
    const numero = getPreviewNumero();
    folioRef.current += 1;
    return numero;
  };

  const addCliente = (c: Cliente) => setClientes((p) => [...p, c]);
  const delCliente = (id: string) => setClientes((p) => p.filter((c) => c.id !== id));
  const saveCotizacion = (c: Cotizacion) => setCotizaciones((p) => [...p, c]);
  const delCotizacion = (id: string) => setCotizaciones((p) => p.filter((c) => c.id !== id));
  const dupCotizacion = (c: Cotizacion) => setCotizaciones((p) => [...p, { ...c, id: uid(), numero: commitNumero() }]);

  const goHome = () => setScreen("home");

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      {screen === "home" && <HomeScreen onNav={setScreen} />}
      {screen === "bolsas" && <BolsasScreen clientes={clientes} config={config} getPreviewNumero={getPreviewNumero} commitNumero={commitNumero} onBack={goHome} onSaveCotizacion={saveCotizacion} />}
      {screen === "bobinas" && <BobinasScreen config={config} getPreviewNumero={getPreviewNumero} commitNumero={commitNumero} onBack={goHome} onSaveCotizacion={saveCotizacion} />}
      {screen === "historial" && <HistorialScreen cotizaciones={cotizaciones} config={config} onDelete={delCotizacion} onDuplicate={dupCotizacion} onBack={goHome} />}
      {screen === "configuracion" && <ConfiguracionScreen config={config} onChange={setConfig} onBack={goHome} />}
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  flex: { flex: 1 },

  // Header
  header: {
    backgroundColor: COLORS.primary,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    ...Platform.select({ ios: { shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }, android: { elevation: 6 } }),
  },
  backBtn: { marginRight: 12, padding: 4 },
  backBtnText: { color: "#fff", fontSize: 28, fontWeight: "300", lineHeight: 32 },
  headerTitleWrap: { flex: 1 },
  headerBrand: { color: "rgba(255,255,255,0.65)", fontSize: 10, letterSpacing: 2, fontWeight: "700", textTransform: "uppercase" },
  headerTitle: { color: "#fff", fontSize: 18, fontWeight: "700", marginTop: 1 },

  // Home
  homeBanner: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 30,
    alignItems: "center",
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    ...Platform.select({ ios: { shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } }, android: { elevation: 6 } }),
  },
  homeBannerTitle: { color: "#fff", fontSize: 26, fontWeight: "800", letterSpacing: 2 },
  homeBannerSub: { color: "rgba(255,255,255,0.75)", fontSize: 13, marginTop: 6, letterSpacing: 0.3 },
  homeGrid: { padding: 18, paddingTop: 22, gap: 14 } as any,
  homeCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 18,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(11,74,125,0.06)",
    ...Platform.select({ ios: { shadowColor: "#0B4A7D", shadowOpacity: 0.1, shadowRadius: 14, shadowOffset: { width: 0, height: 6 } }, android: { elevation: 3 } }),
  },
  homeCardIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: "rgba(11,74,125,0.08)",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 16,
  },
  homeCardIcon: { fontSize: 26 },
  homeCardTitle: { fontSize: 16, fontWeight: "700", color: COLORS.text },
  homeCardDesc: { fontSize: 12, color: COLORS.textLight, marginTop: 3 },
  homeCardArrow: { marginLeft: "auto" as any },
  homeCardArrowText: { fontSize: 26, color: COLORS.secondary, fontWeight: "300", marginLeft: 8 },

  configFab: {
    position: "absolute",
    right: 20,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({ ios: { shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }, android: { elevation: 6 } }),
  },
  configFabIcon: { fontSize: 24, color: "#fff" },

  // Items agregados (multi-producto por cotización)
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  itemRowTitle: { fontSize: 13, fontWeight: "700", color: COLORS.text },
  itemRowSub: { fontSize: 12, color: COLORS.textLight, marginTop: 2 },
  itemRowRemove: { fontSize: 18, color: COLORS.danger, paddingHorizontal: 10 },

  // Card
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    ...Platform.select({ ios: { shadowColor: "#000", shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } }, android: { elevation: 2 } }),
  },

  // Screen
  screenPad: { padding: 16 },
  sectionTitle: { fontSize: 14, fontWeight: "700", color: COLORS.primary, marginBottom: 12, textTransform: "uppercase", letterSpacing: 0.8 },

  // Fields
  fieldWrap: { marginBottom: 10 },
  label: { fontSize: 12, color: COLORS.textLight, fontWeight: "600", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.5 },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.text,
    backgroundColor: "#FAFBFC",
  },
  inputMulti: { minHeight: 72, textAlignVertical: "top" },

  // Layout helpers
  row2: { flexDirection: "row", gap: 10 } as any,
  halfField: { flex: 1 },

  // Results
  resultRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: "#F0F3F7" },
  resultRowHL: { backgroundColor: COLORS.primary, marginHorizontal: -16, paddingHorizontal: 16, borderRadius: 8, borderBottomWidth: 0, marginTop: 4 },
  resultLabel: { fontSize: 13, color: COLORS.textLight, fontWeight: "500" },
  resultLabelHL: { color: "rgba(255,255,255,0.85)", fontWeight: "600" },
  resultValue: { fontSize: 14, color: COLORS.text, fontWeight: "600" },
  resultValueHL: { color: "#fff", fontSize: 16, fontWeight: "800" },

  // Button
  btn: { borderRadius: 12, paddingVertical: 14, alignItems: "center", marginTop: 4 },
  btnSmall: { paddingVertical: 8, borderRadius: 8 },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  btnTextSmall: { fontSize: 13 },
  actionRow: { marginTop: 16 },

  // Clientes
  clienteRow: { flexDirection: "row", alignItems: "center", gap: 12 } as any,
  clienteAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.primary, justifyContent: "center", alignItems: "center" },
  clienteAvatarText: { color: "#fff", fontWeight: "800", fontSize: 18 },
  clienteNombre: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  clienteInfo: { fontSize: 12, color: COLORS.textLight, marginTop: 2 },
  deleteBtn: { fontSize: 20, padding: 4 },

  // Cotizacion header
  cotHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  cotEmpresa: { fontSize: 16, fontWeight: "800", color: COLORS.primary },
  cotEmpresaInfo: { fontSize: 12, color: COLORS.textLight, marginTop: 2 },
  cotNumBox: { alignItems: "flex-end" },
  cotNumLabel: { fontSize: 10, color: COLORS.textLight, letterSpacing: 1, textTransform: "uppercase" },
  cotNumValue: { fontSize: 18, fontWeight: "800", color: COLORS.secondary },
  cotNumDate: { fontSize: 11, color: COLORS.textLight, marginTop: 2 },

  // Historial
  histRow: { flexDirection: "row", alignItems: "center", gap: 12 } as any,
  histBadge: { width: 44, height: 44, borderRadius: 10, backgroundColor: "#EBF3FB", justifyContent: "center", alignItems: "center" },
  histBadgeText: { color: COLORS.primary, fontWeight: "800", fontSize: 12 },
  histNumero: { fontSize: 13, fontWeight: "700", color: COLORS.text },
  histCliente: { fontSize: 12, color: COLORS.textLight, marginTop: 2 },
  histInfo: { fontSize: 11, color: COLORS.textLight },
  histTotal: { alignItems: "flex-end" },
  histTotalText: { fontSize: 14, fontWeight: "700", color: COLORS.primary },
  histVerText: { fontSize: 11, color: COLORS.secondary, marginTop: 2 },

  // Detail
  detailBadge: { backgroundColor: COLORS.primary, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, alignSelf: "flex-start", marginBottom: 14 },
  detailBadgeText: { color: "#fff", fontWeight: "700", fontSize: 13, letterSpacing: 1 },

  // Empty state
  emptyState: { alignItems: "center", paddingVertical: 40 },
  emptyIcon: { fontSize: 48, marginBottom: 12 },
  emptyText: { color: COLORS.textLight, fontSize: 15 },
});