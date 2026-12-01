import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { useTiendaActiva } from '../context/TiendaActivaContext';
import { getProducts } from '../api/products';
import {
  createSale,
  importExcel,
  previewExcel,
  type SaleItem,
  type WholesalePreviewResult,
} from '../api/sales';
import { mensajeErrorFinanciero } from '../utils/errorFinanciero';
import { getToken } from '../storage/token';
import { colors, componentStyles, fontFamily, fontSize, iconSize, radius, shadows, space } from '../theme';
import { Header, Badge, PrimaryCTA, TableCard, TableRow, SelectorTiendaActiva } from '../components';
import Ionicons from '@expo/vector-icons/Ionicons';

type Mode = 'manual' | 'excel';
type Product = {
  id: number;
  producto: string;
  marca: string;
  modelo: string;
  codigoFabrica: string;
  codigoOem?: string;
  precioMayor?: number;
  precio1?: number;
  costo?: number;
  stockTotal?: number;
  stockByLocation?: Record<number, number>;
  stockLocationDetails?: Array<{ locationId: number; cantidad: number }>;
};
type Payment = { metodo: string; monto: number };
type PickedFile = { uri: string; name: string; type: string };

const paymentMethods = ['Efectivo', 'QR', 'Transferencia', 'Crédito'];

const validateCI = (value: string): boolean => {
  if (!value) return true;
  const trimmed = value.trim().toUpperCase();
  const ciPattern = /^\d{7,8}$/;
  const ciExtPattern = /^\d{7,8}(LP|CH|CB|OR|TJ|SC|BE|PA|PO|PT|ON|SA|DA|SU)$/;
  const nitPattern = /^\d{10,12}$/;
  return ciPattern.test(trimmed) || ciExtPattern.test(trimmed) || nitPattern.test(trimmed);
};

const validatePhone = (value: string): boolean => {
  if (!value) return true;
  const trimmed = value.trim();
  return /^[67]\d{7}$/.test(trimmed);
};

const validateName = (value: string): boolean => {
  if (!value) return true;
  return /^[a-zA-ZáéíóúñüÁÉÍÓÚÑÜ\s]+$/.test(value.trim());
};

export default function VentaMayorScreen() {
  const navigation = useNavigation();
  const { user } = useAuth();
  const { tiendaId: tiendaActivaId } = useTiendaActiva();
  const tiendaIdEfectiva = user?.tiendaId ?? tiendaActivaId ?? null;
  const [mode, setMode] = useState<Mode>('manual');
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [payments, setPayments] = useState<Payment[]>([{ metodo: 'Efectivo', monto: 0 }]);
  const [clientName, setClientName] = useState('');
  const [clientCiNit, setClientCiNit] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [deliveryPlace, setDeliveryPlace] = useState('');
  const [forWhom, setForWhom] = useState('');
  const [requiresInvoice, setRequiresInvoice] = useState(false);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [preview, setPreview] = useState<WholesalePreviewResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const workingRef = useRef(false);
  const [lastSaleId, setLastSaleId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [clientErrors, setClientErrors] = useState<{ nombre?: string; ciNit?: string; celular?: string }>({});

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const validateClientField = (field: 'nombre' | 'ciNit' | 'celular', value: string) => {
    const newErrors = { ...clientErrors };
    if (field === 'nombre' && value && !validateName(value)) {
      newErrors.nombre = 'Solo se permiten letras y espacios';
    } else if (field === 'nombre') {
      delete newErrors.nombre;
    }
    if (field === 'ciNit' && value && !validateCI(value)) {
      newErrors.ciNit = 'CI: 7-8 dígitos. NIT: 10-12 dígitos';
    } else if (field === 'ciNit') {
      delete newErrors.ciNit;
    }
    if (field === 'celular' && value && !validatePhone(value)) {
      newErrors.celular = 'Celular: 8 dígitos, empieza con 6 o 7';
    } else if (field === 'celular') {
      delete newErrors.celular;
    }
    setClientErrors(newErrors);
  };

  const handleClientNameChange = (value: string) => {
    setClientName(value);
    validateClientField('nombre', value);
  };

  const handleClientCiChange = (value: string) => {
    setClientCiNit(value);
    validateClientField('ciNit', value);
  };

  const handleClientPhoneChange = (value: string) => {
    const numericValue = value.replace(/[^0-9]/g, '');
    setClientPhone(numericValue);
    validateClientField('celular', numericValue);
  };

  const loadProducts = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) {
        setProducts([]);
        return;
      }
      setProducts(await getProducts({ locationId: tiendaIdEfectiva ?? undefined }, token));
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo cargar el catálogo', 'error');
    } finally {
      setLoading(false);
    }
  }, [tiendaIdEfectiva]);

  useEffect(() => { void loadProducts(); }, [loadProducts]);

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return products;
    return products.filter((product) => [product.producto, product.marca, product.modelo, product.codigoFabrica, product.codigoOem].some((value) => value?.toLowerCase().includes(query)));
  }, [products, search]);

  const stockForStore = useCallback((product?: Product): number => {
    if (!product || !tiendaIdEfectiva) return 0;
    return (
      product.stockByLocation?.[tiendaIdEfectiva] ??
      product.stockLocationDetails?.find((loc) => loc.locationId === tiendaIdEfectiva)?.cantidad ??
      0
    );
  }, [tiendaIdEfectiva]);

  const total = useMemo(() => cart.reduce((sum, item) => sum + item.cantidad * item.precio, 0), [cart]);
  const previewTotal = preview?.total ?? 0;
  const activeTotal = mode === 'manual' ? total : previewTotal;
  const paid = payments.reduce((sum, payment) => sum + payment.monto, 0);
  const hasPaymentMismatch = Math.abs(paid - activeTotal) > 0.01;
  const hasStockError = cart.some((item) => item.cantidad > stockForStore(products.find((product) => product.id === item.productId)));
  const hasClientErrors = Object.keys(clientErrors).length > 0;
  const requiresFacturaFields = requiresInvoice && (!clientName || !clientCiNit);
  const canSubmitManual = tiendaIdEfectiva !== null && mode === 'manual' && cart.length > 0 && !hasStockError && !hasPaymentMismatch && !hasClientErrors && !requiresFacturaFields;
  const canSubmitExcel = tiendaIdEfectiva !== null && mode === 'excel' && !!file && preview?.ok === true && preview.items.length > 0 && !hasPaymentMismatch;
  const canSubmit = canSubmitManual || canSubmitExcel;

  function addProduct(product: Product) {
    if (!tiendaIdEfectiva) {
      showToast('Primero elige la tienda desde donde estás vendiendo.', 'error');
      return;
    }
    const available = stockForStore(product);
    if (available < 1) {
      showToast(`${product.producto} no tiene stock disponible en esta tienda.`, 'error');
      return;
    }
    setCart((current) => {
      const existing = current.find((item) => item.productId === product.id);
      if (existing) {
        if (existing.cantidad >= available) return current;
        return current.map((item) => item.productId === product.id ? { ...item, cantidad: item.cantidad + 1 } : item);
      }
      return [...current, { productId: product.id, cantidad: 1, precio: product.precioMayor ?? product.precio1 ?? product.costo ?? 0 }];
    });
  }

  function changeQuantity(productId: number, delta: number) {
    setCart((current) => current.flatMap((item) => {
      if (item.productId !== productId) return [item];
      const available = stockForStore(products.find((product) => product.id === productId));
      const quantity = Math.min(available, item.cantidad + delta);
      return quantity > 0 ? [{ ...item, cantidad: quantity }] : [];
    }));
  }

  function setQuickPayment(method: string) {
    setPayments([{ metodo: method, monto: activeTotal }]);
  }

  async function pickExcel() {
    const result = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv'], copyToCacheDirectory: true });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setFile({ uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'application/octet-stream' });
      setPreview(null);
    }
  }

  async function handlePreview() {
    if (!file) return;
    setWorking(true);
    try {
      const token = await getToken();
      setPreview(await previewExcel(file, token ?? ''));
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo procesar el archivo', 'error');
    } finally {
      setWorking(false);
    }
  }

  async function submitSale() {
    if (!tiendaIdEfectiva) {
      showToast('Selecciona una tienda antes de confirmar la venta.', 'error');
      return;
    }
    if (mode === 'manual' && (cart.length === 0 || hasStockError)) {
      showToast('Agrega productos válidos y verifica el stock.', 'error');
      return;
    }
    if (mode === 'excel' && (!file || !preview?.ok || preview.items.length === 0)) {
      showToast('Selecciona un archivo válido y genera su vista previa.', 'error');
      return;
    }
    if (hasPaymentMismatch) {
      showToast(`El total pagado debe coincidir con Bs ${activeTotal.toFixed(2)}.`, 'error');
      return;
    }
    if (requiresInvoice && (!clientName || !clientCiNit)) {
      showToast('Para factura requiere: Nombre y CI/NIT', 'error');
      return;
    }
    if (clientName && !validateName(clientName)) {
      showToast('El nombre solo debe contener letras', 'error');
      return;
    }
    if (clientCiNit && !validateCI(clientCiNit)) {
      showToast('Formato de CI/NIT inválido', 'error');
      return;
    }
    if (clientPhone && !validatePhone(clientPhone)) {
      showToast('Celular inválido: 8 dígitos, empieza con 6 o 7', 'error');
      return;
    }
    if (workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    try {
      const token = await getToken();
      const client = clientName ? { nombre: clientName, ciNit: clientCiNit || undefined, celular: clientPhone || undefined } : undefined;
      const meta = { cliente: client, requiereFactura: requiresInvoice, lugarEntrega: deliveryPlace || undefined, paraQuien: forWhom || undefined, locationId: tiendaIdEfectiva, pagos: payments };
      const sale = mode === 'manual' ? await createSale({ tipo: 'mayor', items: cart, ...meta }, token ?? '') : await importExcel(file!, meta, token ?? '');
      setLastSaleId(sale.id);
      setCart([]);
      setFile(null);
      setPreview(null);
      setPayments([{ metodo: 'Efectivo', monto: 0 }]);
      showToast(`${sale.codigo} fue registrada correctamente.`);
    } catch (error) {
      showToast(mensajeErrorFinanciero(error, 'venta'), 'error');
    } finally {
      workingRef.current = false;
      setWorking(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <Header title="Venta por Mayor" subtitle="Pedido manual o importación Excel" onMenuPress={() => navigation.dispatch(DrawerActions.openDrawer())} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {toast && (
          <View style={[styles.toast, toast.type === 'error' ? styles.toastError : styles.toastSuccess]}>
            <Text style={styles.toastText}>{toast.message}</Text>
          </View>
        )}
        <SelectorTiendaActiva />
        {!tiendaIdEfectiva && (
          <View style={[styles.toast, styles.toastError]}>
            <Text style={styles.toastText}>Elegí una tienda activa para ver el stock de esa sede y confirmar ventas.</Text>
          </View>
        )}
        <View style={styles.modeRow}>
          <Pressable style={[styles.modeButton, mode === 'manual' && styles.modeActive]} onPress={() => setMode('manual')}><Ionicons name="cart" size={iconSize.md} color={mode === 'manual' ? colors.white : colors.primary} /><Text style={[styles.modeText, mode === 'manual' && styles.modeTextActive]}>Manual</Text></Pressable>
          <Pressable style={[styles.modeButton, mode === 'excel' && styles.modeActive]} onPress={() => setMode('excel')}><Ionicons name="document-text" size={iconSize.md} color={mode === 'excel' ? colors.white : colors.primary} /><Text style={[styles.modeText, mode === 'excel' && styles.modeTextActive]}>Excel</Text></Pressable>
        </View>

        {mode === 'manual' ? (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>Agregar productos</Text>
            <TextInput style={componentStyles.inputBase} value={search} onChangeText={setSearch} placeholder="Nombre, marca, OEM o código fábrica" placeholderTextColor={colors.textPlaceholder} />
            {loading ? <ActivityIndicator color={colors.primary} style={styles.loader} /> : filteredProducts.slice(0, 12).map((product) => {
              const stockSede = stockForStore(product);
              return (
                <Pressable key={product.id} style={styles.productRow} onPress={() => addProduct(product)}>
                  <View style={styles.flex}><Text style={styles.productName}>{product.producto}</Text><Text style={styles.muted}>{product.marca} {product.modelo} · {product.codigoFabrica}</Text></View><Badge variant={stockSede > 0 ? 'success' : 'danger'} size="sm">{stockSede}</Badge><Ionicons name="add-circle" size={iconSize.lg} color={colors.primary} />
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>Importar pedido Excel</Text>
            <Pressable style={styles.uploadButton} onPress={pickExcel}><Ionicons name="cloud-upload" size={iconSize.xl} color={colors.primary} /><Text style={styles.uploadText}>{file ? file.name : 'Seleccionar .xlsx, .xls o .csv'}</Text></Pressable>
            <PrimaryCTA label="Generar vista previa" iconName="eye" color={colors.primary} onPress={handlePreview} accessibilityLabel="Generar vista previa del Excel" />
            {preview && <View style={styles.previewBox}><Text style={styles.sectionTitle}>{preview.ok ? 'Archivo válido' : 'Archivo con errores'}</Text>{preview.errors.map((message) => <Text key={message} style={styles.errorText}>{message}</Text>)}{preview.items.map((item) => <Text key={`${item.productId}-${item.codigoFabrica}`} style={styles.muted}>{item.producto} · {item.cantidad} x Bs {item.precio.toFixed(2)}</Text>)}<Text style={styles.total}>Total: Bs {preview.total.toFixed(2)}</Text></View>}
          </View>
        )}

        {mode === 'manual' && <View style={styles.panel}><Text style={styles.sectionTitle}>Pedido ({cart.length} productos)</Text>{cart.length === 0 ? <Text style={styles.muted}>Todavía no agregaste productos.</Text> : <TableCard>{cart.map((item, index) => { const product = products.find((candidate) => candidate.id === item.productId); return <TableRow key={item.productId} borderTop={index > 0}><View style={styles.flex}><Text style={styles.productName}>{product?.producto ?? `Producto #${item.productId}`}</Text><Text style={styles.muted}>Bs {item.precio.toFixed(2)} · Subtotal Bs {(item.precio * item.cantidad).toFixed(2)}</Text></View><Pressable onPress={() => changeQuantity(item.productId, -1)}><Ionicons name="remove-circle-outline" size={iconSize.lg} color={colors.primary} /></Pressable><Text style={styles.quantity}>{item.cantidad}</Text><Pressable onPress={() => changeQuantity(item.productId, 1)}><Ionicons name="add-circle-outline" size={iconSize.lg} color={colors.primary} /></Pressable></TableRow>; })}</TableCard>}<Text style={styles.total}>Total: Bs {total.toFixed(2)}</Text></View>}

        <View style={styles.panel}>
          <Text style={styles.sectionTitle}>Cliente y entrega</Text>
          <TextInput style={componentStyles.inputBase} value={clientName} onChangeText={handleClientNameChange} placeholder="Nombre del cliente" placeholderTextColor={colors.textPlaceholder} />
          {clientErrors.nombre && <Text style={styles.clientErrorText}>{clientErrors.nombre}</Text>}
          <TextInput style={componentStyles.inputBase} value={clientCiNit} onChangeText={handleClientCiChange} placeholder="CI/NIT" placeholderTextColor={colors.textPlaceholder} maxLength={15} />
          {clientErrors.ciNit && <Text style={styles.clientErrorText}>{clientErrors.ciNit}</Text>}
          <TextInput style={componentStyles.inputBase} value={clientPhone} onChangeText={handleClientPhoneChange} placeholder="Celular" placeholderTextColor={colors.textPlaceholder} keyboardType="phone-pad" maxLength={8} />
          {clientErrors.celular && <Text style={styles.clientErrorText}>{clientErrors.celular}</Text>}
          <TextInput style={componentStyles.inputBase} value={forWhom} onChangeText={setForWhom} placeholder="Para quién es el pedido" placeholderTextColor={colors.textPlaceholder} />
          <TextInput style={componentStyles.inputBase} value={deliveryPlace} onChangeText={setDeliveryPlace} placeholder="Lugar de entrega" placeholderTextColor={colors.textPlaceholder} />
          <Pressable style={styles.checkRow} onPress={() => setRequiresInvoice(!requiresInvoice)}><Ionicons name={requiresInvoice ? 'checkbox' : 'square-outline'} size={iconSize.lg} color={colors.primary} /><Text style={styles.muted}>Requiere factura</Text></Pressable>
        </View>

        <View style={styles.panel}><Text style={styles.sectionTitle}>Pagos</Text><View style={styles.quickPayments}>{paymentMethods.map((method) => <Pressable key={method} style={styles.quickPayment} onPress={() => setQuickPayment(method)}><Text style={styles.muted}>{method}</Text></Pressable>)}</View>{payments.map((payment, index) => <View key={index} style={styles.paymentRow}><TextInput style={[componentStyles.inputBase, styles.paymentMethod]} value={payment.metodo} onChangeText={(value) => setPayments((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, metodo: value } : entry))} /><TextInput style={[componentStyles.inputBase, styles.paymentAmount]} value={String(payment.monto || '')} onChangeText={(value) => setPayments((current) => current.map((entry, entryIndex) => entryIndex === index ? { ...entry, monto: Number(value) || 0 } : entry))} keyboardType="decimal-pad" placeholder="Monto" placeholderTextColor={colors.textPlaceholder} /></View>)}<Text style={[styles.muted, hasPaymentMismatch && styles.errorText]}>Pagado: Bs {paid.toFixed(2)} · Falta: Bs {Math.max(0, activeTotal - paid).toFixed(2)}</Text></View>

        {working ? <ActivityIndicator color={colors.primary} size="large" /> : <PrimaryCTA label="Confirmar venta por mayor" iconName="checkmark-circle" color={canSubmit ? colors.success : colors.textMuted} onPress={submitSale} disabled={!canSubmit} accessibilityLabel="Confirmar venta por mayor" />}
        {lastSaleId && <Text style={styles.successText}>Venta #{lastSaleId} confirmada. Puedes generar su nota desde ventas.</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.lg },
  panel: { backgroundColor: colors.card, borderRadius: radius.md, padding: space.lg, gap: space.md, ...shadows.level1 },
  modeRow: { flexDirection: 'row', gap: space.sm },
  modeButton: { flex: 1, minHeight: 48, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: space.sm },
  modeActive: { backgroundColor: colors.primary },
  modeText: { color: colors.primary, fontFamily: fontFamily.sansSemiBold, fontSize: fontSize.body },
  modeTextActive: { color: colors.white },
  sectionTitle: { color: colors.text, fontFamily: fontFamily.sansSemiBold, fontSize: fontSize.headline },
  productRow: { minHeight: 58, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  productName: { color: colors.text, fontFamily: fontFamily.sansSemiBold, fontSize: fontSize.body },
  muted: { color: colors.textMuted, fontFamily: fontFamily.sans, fontSize: fontSize.caption },
  flex: { flex: 1, minWidth: 0 },
  loader: { padding: space.lg },
  uploadButton: { minHeight: 100, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.primary, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.lg },
  uploadText: { color: colors.text, fontFamily: fontFamily.sansMedium, textAlign: 'center' },
  previewBox: { backgroundColor: colors.primarySoft, padding: space.md, borderRadius: radius.sm, gap: space.xs },
  errorText: { color: colors.danger, fontFamily: fontFamily.sans, fontSize: fontSize.caption },
  clientErrorText: { color: colors.danger, fontSize: fontSize.caption, fontFamily: fontFamily.sans, marginTop: 2, marginLeft: 4 },
  total: { color: colors.text, fontFamily: fontFamily.sansBold, fontSize: fontSize.title, textAlign: 'right' },
  quantity: { color: colors.text, fontFamily: fontFamily.sansSemiBold, minWidth: 24, textAlign: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  quickPayments: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  quickPayment: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.sm, padding: space.sm },
  paymentRow: { flexDirection: 'row', gap: space.sm },
  paymentMethod: { flex: 1 },
  paymentAmount: { width: 120 },
  successText: { color: colors.success, fontFamily: fontFamily.sansMedium, textAlign: 'center' },
  toast: { padding: space.md, borderRadius: radius.md, marginBottom: space.md },
  toastSuccess: { backgroundColor: colors.successSoft, borderWidth: 1, borderColor: colors.success },
  toastError: { backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.danger },
  toastText: { color: colors.text, fontSize: fontSize.body, fontFamily: fontFamily.sans, textAlign: 'center' },
});
