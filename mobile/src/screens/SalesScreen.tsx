import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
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
import { getProductByBarcode, getProducts } from '../api/products';
import type { Product } from '../types/product';
import { createSale, getNotaVenta, updateSale, getSale, type SaleItem, type SaleInput, type Sale } from '../api/sales';
import { mensajeErrorFinanciero } from '../utils/errorFinanciero';
import { getToken } from '../storage/token';
import {
  colors,
  space,
  radius,
  fontFamily,
  fontSize,
  lineHeight,
  button,
  input,
  componentStyles,
  opacity,
  shadows,
  touchTarget,
  iconSize,
  a11y,
} from '../theme';
import { Header, Badge, TableRow, TableCard, PrimaryCTA, SelectorTiendaActiva } from '../components';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';

const BARCODE_TYPES = ['code128', 'code39', 'ean13', 'ean8', 'upc_a', 'upc_e'] as const;

const PAYMENT_METHODS = ['Efectivo', 'QR', 'Transferencia', 'Crédito'] as const;

const QUICK_PAYMENT_METHODS = [
  { id: 'Efectivo', label: 'Efectivo', icon: 'cash' },
  { id: 'QR', label: 'QR', icon: 'qr-code' },
  { id: 'Transferencia', label: 'Transferencia', icon: 'swap-horizontal' },
  { id: 'Crédito', label: 'Crédito', icon: 'card' },
] as const;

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

interface SalesScreenProps {
  initialSaleId?: number;
}

export default function SalesScreen({ initialSaleId }: SalesScreenProps) {
  const navigation = useNavigation();
  const { user, loading: authLoading } = useAuth();
  const { tiendaId: tiendaActivaId } = useTiendaActiva();
  // Tienda contra la que se vende: la fija del rol `tienda` o, para el admin
  // (que supervisa las 7), la que eligió en el selector del POS/dashboard.
  const tiendaIdEfectiva = user?.tiendaId ?? tiendaActivaId ?? null;
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<Array<{ product: any; stock: number }>>([]);
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [payments, setPayments] = useState<{ metodo: string; monto: number }[]>([{ metodo: 'Efectivo', monto: 0 }]);
  const [cliente, setCliente] = useState({ nombre: '', ciNit: '', celular: '' });
  const [requiereFactura, setRequiereFactura] = useState(false);
  const [lugarEntrega, setLugarEntrega] = useState('');
  const [paraQuien, setParaQuien] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [searchFocused, setSearchFocused] = useState(false);
  const [lastSaleId, setLastSaleId] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  const [loadingSale, setLoadingSale] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);
  const [stockErrorProductId, setStockErrorProductId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [clientErrors, setClientErrors] = useState<{ nombre?: string; ciNit?: string; celular?: string }>({});
  const [scannerVisible, setScannerVisible] = useState(false);
  const [scannerBusy, setScannerBusy] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{ message: string; error?: boolean }>({ message: 'Apunta al código de barras' });
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const scanLock = useRef(false);
  const scanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editingSaleId = initialSaleId ?? null;
  const isEditing = editingSaleId !== null;

  useEffect(() => () => { if (scanTimer.current) clearTimeout(scanTimer.current); }, []);

  const loadProducts = useCallback(async (searchTerm?: string) => {
    try {
      const token = await getToken();
      if (!token) {
        setProducts([]);
        return;
      }
      const tiendaId = tiendaIdEfectiva ?? undefined;
      const data = await getProducts({ search: searchTerm || undefined, locationId: tiendaId }, token);
      setProducts(data.map(p => ({
        product: p,
        stock: (tiendaId && p.stockByLocation) ? (p.stockByLocation[tiendaId] ?? 0) : p.stockTotal,
      })));
    } catch (e) {
      console.error('Error cargando productos:', e);
    } finally {
      setLoadingProducts(false);
    }
  }, [tiendaIdEfectiva]);

  useEffect(() => {
    if (!authLoading) {
      loadProducts(search);
    }
  }, [authLoading, loadProducts, search]);

  // Cargar venta existente si estamos en modo edición
  useEffect(() => {
    if (!isEditing || editingSaleId === null) return;
    
    async function loadSale() {
      setLoadingSale(true);
      try {
        const token = await getToken();
        if (!token) throw new Error('No hay sesión activa');
        const sale = await getSale(editingSaleId as number, token);
        
        // Poblar carrito con items de la venta
        const cartItems: SaleItem[] = sale.items.map((item: any) => ({
          productId: item.productId,
          cantidad: item.cantidad,
          precio: item.precio,
        }));
        setCart(cartItems);
        
        // Poblar pagos
        const paymentItems = sale.pagos.map((p: any) => ({
          metodo: p.metodo,
          monto: p.monto,
        }));
        setPayments(paymentItems.length > 0 ? paymentItems : [{ metodo: 'Efectivo', monto: 0 }]);
        
        // Poblar cliente
        if (sale.cliente) {
          setCliente({
            nombre: sale.cliente.nombre,
            ciNit: sale.cliente.ciNit ?? '',
            celular: sale.cliente.celular ?? '',
          });
        }
        
        // Poblar campos adicionales
        setRequiereFactura(sale.requiereFactura);
        setLugarEntrega(sale.lugarEntrega ?? '');
        setParaQuien(sale.paraQuien ?? '');
        
        setLastSaleId(sale.id);
      } catch (e) {
        console.error('Error loading sale:', e);
        showToast('Error al cargar la venta para editar', 'error');
      } finally {
        setLoadingSale(false);
      }
    }
    
    loadSale();
  }, [isEditing, editingSaleId]);

  const filteredProducts = useMemo(() => {
    if (!search.trim()) return products;
    const q = search.toLowerCase();
    return products.filter(p =>
      p.product.producto.toLowerCase().includes(q) ||
      p.product.marca.toLowerCase().includes(q) ||
      p.product.modelo.toLowerCase().includes(q) ||
      p.product.codigoFabrica.toLowerCase().includes(q) ||
      p.product.codigoOem?.toLowerCase().includes(q)
    );
  }, [products, search]);

  const total = useMemo(() =>
    cart.reduce((sum, item) => sum + item.cantidad * item.precio, 0),
    [cart]
  );

  const totalPagado = useMemo(() =>
    payments.reduce((sum, p) => sum + p.monto, 0),
    [payments]
  );

  const change = totalPagado - total;
  const canSubmit = tiendaIdEfectiva !== null
    && cart.length > 0 && payments.length > 0 && Math.abs(totalPagado - total) < 0.01
    && Object.keys(clientErrors).length === 0
    && !(requiereFactura && (!cliente.nombre || !cliente.ciNit));
  const hasStockViolation = cart.some((item) => {
    const p = products.find(pr => pr.product.id === item.productId);
    return p && item.cantidad > (p.stock ?? 0);
  });
  const canSubmitFinal = canSubmit && !hasStockViolation;
  const paymentMismatch = Math.abs(totalPagado - total) > 0.01;
  const remaining = total - totalPagado;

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

  const handleClientChange = (field: 'nombre' | 'ciNit' | 'celular', value: string) => {
    setCliente({ ...cliente, [field]: value });
    validateClientField(field, value);
  };

  const addToCart = (product: any, availableStock: number) => {
    if (!tiendaIdEfectiva) {
      showToast('Primero elige la tienda donde estás vendiendo', 'error');
      return;
    }

    const inCart = cart.find(i => i.productId === product.id)?.cantidad ?? 0;

    if (inCart >= availableStock) {
      showToast(`Sin stock: ${product.producto} (disponible: ${availableStock})`, 'error');
      return;
    }

    setCart(prev => {
      const existing = prev.find(i => i.productId === product.id);
      if (existing) {
        if (existing.cantidad >= availableStock) {
          showToast(`Sin stock: "${product.producto}". Disponible: ${availableStock}`, 'error');
          return prev;
        }
        return prev.map(i => i.productId === product.id
          ? { ...i, cantidad: i.cantidad + 1 }
          : i
        );
      }
      return [...prev, { productId: product.id, cantidad: 1, precio: product.precio1 || 0 }];
    });
    showToast(`Agregado: ${product.producto}`);
  };

  const stockForStore = useCallback((product: Product) => {
    if (!tiendaIdEfectiva) return 0;
    return product.stockByLocation?.[tiendaIdEfectiva]
      ?? product.stockLocationDetails?.find(location => location.locationId === tiendaIdEfectiva)?.cantidad
      ?? 0;
  }, [tiendaIdEfectiva]);

  const closeScanner = useCallback(() => {
    if (scanTimer.current) clearTimeout(scanTimer.current);
    scanLock.current = false;
    setScannerBusy(false);
    setTorchEnabled(false);
    setScanFeedback({ message: 'Apunta al código de barras' });
    setScannerVisible(false);
  }, []);

  const handleBarcodeScanned = useCallback(async ({ data }: BarcodeScanningResult) => {
    const codigo = data.trim();
    if (!codigo || scanLock.current) return;
    scanLock.current = true;
    setScannerBusy(true);
    setScanFeedback({ message: `Buscando ${codigo}…` });
    try {
      if (!tiendaIdEfectiva) throw new Error('Selecciona una tienda antes de escanear');
      const token = await getToken();
      if (!token) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
      const product = await getProductByBarcode(codigo, token);
      const stock = stockForStore(product);
      setProducts(previous => {
        const scanned = { product, stock };
        return previous.some(item => item.product.id === product.id)
          ? previous.map(item => item.product.id === product.id ? scanned : item)
          : [scanned, ...previous];
      });
      const quantity = cart.find(item => item.productId === product.id)?.cantidad ?? 0;
      if (stock <= 0) throw new Error(`${product.producto}: sin stock en esta tienda`);
      if (quantity >= stock) throw new Error(`${product.producto}: stock máximo alcanzado (${stock})`);
      addToCart(product, stock);
      setScanFeedback({ message: `${product.producto} agregado · ${quantity + 1} en el carrito` });
    } catch (error: any) {
      const message = error?.status === 404
        ? `No existe un producto activo con el código ${codigo}`
        : error?.message || 'No se pudo consultar el producto';
      setScanFeedback({ message, error: true });
      showToast(message, 'error');
    } finally {
      scanTimer.current = setTimeout(() => {
        scanLock.current = false;
        setScannerBusy(false);
      }, 1000);
    }
  }, [cart, stockForStore, tiendaIdEfectiva]);

  const updateCartQty = (productId: number, cantidad: number) => {
    if (cantidad <= 0) {
      setCart(prev => prev.filter(i => i.productId !== productId));
    } else {
      setCart(prev => prev.map(i => i.productId === productId ? { ...i, cantidad } : i));
    }
    setStockError(null);
    setStockErrorProductId(null);
  };

  const updateCartPrice = (productId: number, precio: number) => {
    setCart(prev => prev.map(i => i.productId === productId ? { ...i, precio } : i));
  };

  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Efectivo');

  const addPayment = () => {
    setPaymentAmount('');
    setPaymentMethod('Efectivo');
    setPaymentModalVisible(true);
  };

  const confirmAddPayment = () => {
    const monto = parseFloat(paymentAmount);
    if (isNaN(monto) || monto <= 0) {
      showToast('Monto inválido', 'error');
      return;
    }
    setPayments(prev => [...prev, { metodo: paymentMethod, monto }]);
    setPaymentModalVisible(false);
  };

  const removePayment = (index: number) => {
    setPayments(prev => prev.filter((_, i) => i !== index));
  };

  const handleQuickPayment = (method: string) => {
    setPayments([{ metodo: method, monto: total }]);
  };

  const handlePrintNota = async () => {
    if (!lastSaleId) return;
    setPrinting(true);
    try {
      const token = await getToken();
      if (!token) throw new Error('No hay sesión activa');
      const html = await getNotaVenta(lastSaleId, token);
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Guardar/Imprimir Nota de Venta' });
    } catch (e) {
      showToast('No se pudo generar la nota de venta', 'error');
    } finally {
      setPrinting(false);
    }
  };

  const handleSubmit = async () => {
    if (!tiendaIdEfectiva) {
      showToast('Selecciona una tienda antes de confirmar la venta', 'error');
      return;
    }
    if (!canSubmitFinal) return;

    if (cliente.nombre && !validateName(cliente.nombre)) {
      showToast('El nombre solo debe contener letras', 'error');
      return;
    }
    if (cliente.ciNit && !validateCI(cliente.ciNit)) {
      showToast('Formato de CI/NIT inválido', 'error');
      return;
    }
    if (cliente.celular && !validatePhone(cliente.celular)) {
      showToast('Celular inválido: 8 dígitos, empieza con 6 o 7', 'error');
      return;
    }

    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const input: SaleInput = {
        tipo: 'menor',
        items: cart,
        pagos: payments,
        cliente: cliente.nombre ? cliente : undefined,
        requiereFactura,
        lugarEntrega: lugarEntrega || undefined,
        paraQuien: paraQuien || undefined,
        locationId: tiendaIdEfectiva,
      };
      const token = await getToken();
      if (!token) throw new Error('No hay sesión activa');

      let sale: Sale;
      if (isEditing && editingSaleId !== null) {
        sale = await updateSale(editingSaleId, input, token);
        showToast(`¡Venta ${sale.codigo} actualizada exitosamente!`);
      } else {
        sale = await createSale(input, token);
        showToast(`¡Venta ${sale.codigo} registrada exitosamente!`);
      }
      
      setLastSaleId(sale.id);
      
      // Si no estamos editando, limpiar formulario para nueva venta
      if (!isEditing) {
        setCart([]);
        setPayments([{ metodo: 'Efectivo', monto: 0 }]);
        setCliente({ nombre: '', ciNit: '', celular: '' });
        setRequiereFactura(false);
        setLugarEntrega('');
        setParaQuien('');
      }
    } catch (e: unknown) {
      showToast(mensajeErrorFinanciero(e, 'venta'), 'error');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const renderProductItem = useCallback((item: { product: any; stock: number }) => {
    const outOfStock = item.stock <= 0;
    const inCartQty = cart.find(i => i.productId === item.product.id)?.cantidad ?? 0;
    return (
    <TableRow
      key={String(item.product.id)}
      onPress={() => !outOfStock && addToCart(item.product, item.stock)}
      accessibilityLabel={`${item.product.producto}, ${item.product.marca} ${item.product.modelo}, ${item.stock === 0 ? 'Sin stock' : item.stock <= (item.product.stockMinimo || 1) ? `Stock bajo: ${item.stock}` : `Disponible: ${item.stock}`}, Bs ${item.product.precio1?.toFixed(2) || '—'}`}
      accessibilityHint={outOfStock ? 'Sin stock disponible' : "Tocar para agregar al carrito"}
    >
      <View style={styles.productInfo}>
        <View style={styles.productNameRow}>
          <Text style={styles.productName} numberOfLines={1}>{item.product.producto}</Text>
          {inCartQty > 0 && (
            <View style={styles.cartBadge}>
              <Text style={styles.cartBadgeText}>{inCartQty}</Text>
            </View>
          )}
        </View>
        <Text style={styles.productDetail}>
          {item.product.marca} {item.product.modelo} · {item.product.codigoFabrica}
        </Text>
        <View style={styles.productMeta}>
          <Badge
            variant={
              item.stock === 0 ? 'danger' :
              item.stock > 0 && item.stock <= (item.product.stockMinimo || 1) ? 'warning' :
              'success'
            }
            size="sm"
          >
            {item.stock === 0 ? 'Sin stock' :
             item.stock <= (item.product.stockMinimo || 1) ? `Stock bajo: ${item.stock}` :
             `${item.stock} disp.`}
          </Badge>
          <Text style={styles.priceText}>Bs {item.product.precio1?.toFixed(2) || '—'}</Text>
        </View>
      </View>
      <View style={styles.productAction}>
        {!outOfStock ? (
          inCartQty > 0 ? (
            <View style={styles.addedIndicator}>
              <Ionicons name="checkmark-circle" size={iconSize.xl} color={colors.success} />
            </View>
          ) : (
            <Ionicons name="add-circle" size={iconSize.xl} color={colors.primary} />
          )
        ) : (
          <Ionicons name="close-circle" size={iconSize.xl} color={colors.danger} />
        )}
      </View>
    </TableRow>
    );
  }, [cart]);

  const renderCartItem = useCallback((item: SaleItem) => {
    const prod = products.find(p => p.product.id === item.productId)?.product;
    const productStock = products.find(p => p.product.id === item.productId)?.stock ?? 0;
    const hasError = stockErrorProductId === item.productId;
    const atMaxStock = item.cantidad >= productStock;

    return (
      <TableRow key={String(item.productId)} borderTop={true} accessibilityLabel={`${prod?.producto || 'Producto'}, cantidad ${item.cantidad}, precio unitario Bs ${item.precio.toFixed(2)}`}>
        <View style={styles.cartItemInfo}>
          <Text style={styles.cartItemName}>{prod?.producto || 'Producto'}</Text>
          <View style={styles.cartItemControls}>
            <View style={styles.qtyControl}>
              <Pressable
                onPress={() => updateCartQty(item.productId, item.cantidad - 1)}
                style={styles.qtyBtn}
                accessibilityRole={a11y.button}
                accessibilityLabel="Disminuir cantidad"
                accessibilityState={{ disabled: item.cantidad <= 1 }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                android_ripple={{ color: colors.primarySoft }}
              >
                <Ionicons name="remove" size={iconSize.md} color={colors.text} />
              </Pressable>
              <TextInput
                style={styles.qtyInput}
                value={String(item.cantidad)}
                onChangeText={t => updateCartQty(item.productId, parseInt(t) || 0)}
                keyboardType="numeric"
                maxLength={3}
                accessibilityLabel="Cantidad"
                editable={!submitting}
              />
              <Pressable
                onPress={atMaxStock ? undefined : () => updateCartQty(item.productId, item.cantidad + 1)}
                style={[
                  styles.qtyBtn,
                  atMaxStock && styles.qtyBtnDisabled
                ]}
                accessibilityRole={a11y.button}
                accessibilityLabel="Aumentar cantidad"
                accessibilityState={{ disabled: atMaxStock }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                android_ripple={{ color: colors.primarySoft }}
              >
                <Ionicons name="add" size={iconSize.md} color={atMaxStock ? colors.textMuted : colors.text} />
              </Pressable>
            </View>
            <View style={styles.priceControl}>
              <Text style={styles.priceLabel}>Precio unit.</Text>
              <TextInput
                style={styles.priceInput}
                value={String(item.precio)}
                onChangeText={t => updateCartPrice(item.productId, parseFloat(t) || 0)}
                keyboardType="decimal-pad"
                accessibilityLabel="Precio unitario"
                editable={!submitting}
              />
            </View>
          </View>
          <View style={styles.stockInfo}>
            <Text style={[
              styles.stockInfoText,
              atMaxStock && styles.stockInfoTextMax,
            ]}>
              {atMaxStock ? `Máximo: ${productStock} uds.` : `Stock: ${productStock} · ${productStock - item.cantidad} restantes`}
            </Text>
            {hasError && (
              <Text style={styles.stockErrorText}>{stockError}</Text>
            )}
          </View>
        </View>
        <View style={styles.cartItemTotal}>
          <Text style={styles.subtotalText}>Bs {(item.cantidad * item.precio).toFixed(2)}</Text>
          <Pressable
            onPress={() => updateCartQty(item.productId, 0)}
            style={styles.removeBtn}
            accessibilityRole={a11y.button}
            accessibilityLabel="Eliminar del carrito"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            android_ripple={{ color: colors.dangerSoft }}
          >
            <Ionicons name="trash" size={iconSize.md} color={colors.danger} />
          </Pressable>
        </View>
      </TableRow>
    );
  }, [products, submitting, stockError, stockErrorProductId]);

  const renderPaymentItem = useCallback((item: { metodo: string; monto: number }, index: number) => (
    <TableRow key={`${item.metodo}-${index}`} borderTop={index > 0} accessibilityLabel={`Pago ${item.metodo}, Bs ${item.monto.toFixed(2)}`}>
      <View style={styles.paymentInfo}>
        <Text style={styles.paymentMetodo}>{item.metodo}</Text>
        <Text style={styles.paymentMonto}>Bs {item.monto.toFixed(2)}</Text>
      </View>
      <Pressable
        onPress={() => removePayment(index)}
        style={styles.removePaymentBtn}
        accessibilityRole={a11y.button}
        accessibilityLabel="Eliminar este pago"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        android_ripple={{ color: colors.dangerSoft }}
      >
        <Ionicons name="trash" size={iconSize.md} color={colors.danger} />
      </Pressable>
    </TableRow>
  ), []);

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
      >
        <Header title="Nueva Venta" onMenuPress={() => navigation.dispatch(DrawerActions.openDrawer())} />

        {toast && (
          <View style={[
            styles.toast,
            toast.type === 'error' ? styles.toastError : styles.toastSuccess
          ]}>
            <Text style={styles.toastText}>{toast.message}</Text>
          </View>
        )}

        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Tienda activa (solo admin: el rol `tienda` ya tiene la suya) */}
          {!user?.tiendaId && (
            <View style={styles.section}>
              <SelectorTiendaActiva />
              {!tiendaIdEfectiva && (
                <View style={styles.noTiendaNotice}>
                  <Ionicons name="alert-circle" size={iconSize.lg} color={colors.warning} />
                  <Text style={styles.noTiendaText}>
                    Elige la tienda donde estás vendiendo: de ahí sale el stock mostrado y el registro de la venta.
                  </Text>
                </View>
              )}
            </View>
          )}

          {/* Search */}
          <View style={styles.section}>
            <View style={styles.searchHeader}>
              <View style={styles.searchHeaderCopy}>
                <Text style={styles.sectionTitle}>Buscar producto</Text>
                <Text style={styles.searchHint}>Busca o escanea una etiqueta</Text>
              </View>
              <Pressable
                style={[styles.scanButton, !tiendaIdEfectiva && styles.disabled]}
                onPress={() => setScannerVisible(true)}
                disabled={!tiendaIdEfectiva}
                accessibilityRole={a11y.button}
                accessibilityLabel="Escanear código de barras"
                accessibilityHint="Abre la cámara y agrega productos al carrito"
                accessibilityState={{ disabled: !tiendaIdEfectiva }}
              >
                <Ionicons name="barcode-outline" size={iconSize.md} color={colors.textOnPrimary} />
                <Text style={styles.scanButtonText}>Escanear</Text>
              </Pressable>
            </View>
            <TextInput
              style={[
                styles.searchInput,
                componentStyles.inputBase,
                searchFocused && componentStyles.inputFocused,
                { fontFamily: fontFamily.sans },
              ]}
              placeholder="Código, nombre, marca, modelo, OEM..."
              value={search}
              onChangeText={setSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholderTextColor={colors.textPlaceholder}
              accessibilityLabel="Buscar producto"
              accessibilityHint="Escribe para filtrar productos"
              autoComplete="off"
            />
          </View>

          {/* Product List */}
          {loadingProducts ? (
            <View style={styles.loadingList}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.loadingText}>Cargando productos...</Text>
            </View>
          ) : (
            <TableCard>
              {filteredProducts.length === 0 ? (
                <View style={styles.emptyList}>
                  <Ionicons name="search" size={iconSize['2xl']} color={colors.textMuted} />
                  <Text style={styles.emptyText}>No se encontraron productos</Text>
                </View>
              ) : (
                filteredProducts.map((item) => renderProductItem(item))
              )}
            </TableCard>
          )}

          {/* Cart */}
          {cart.length > 0 && (
            <View style={styles.section}>
              <View style={styles.cartHeader}>
                <Text style={styles.sectionTitle}>Carrito ({cart.length})</Text>
                <Text style={styles.cartTotal}>Total: Bs {total.toFixed(2)}</Text>
              </View>
              <TableCard>
                {cart.map((item) => renderCartItem(item))}
              </TableCard>
            </View>
          )}

          {/* Payments */}
          {cart.length > 0 && (
            <View style={styles.section}>
              <View style={styles.paymentHeader}>
                <Text style={styles.sectionTitle}>Pagos</Text>
                <Text style={[
                  styles.paymentTotal,
                  paymentMismatch && styles.paymentMismatch
                ]}>
                  Pagado: Bs {totalPagado.toFixed(2)} / Bs {total.toFixed(2)}
                </Text>
              </View>

              {/* Quick Payment Buttons */}
              <View style={styles.quickPayments}>
                {QUICK_PAYMENT_METHODS.map((method) => (
                  <Pressable
                    key={method.id}
                    style={[
                      styles.quickPayBtn,
                      payments.length === 1 && payments[0].metodo === method.id && payments[0].monto === total
                        ? styles.quickPayBtnActive
                        : null,
                    ]}
                    onPress={() => handleQuickPayment(method.id)}
                    disabled={cart.length === 0}
                    accessibilityRole={a11y.button}
                    accessibilityLabel={`Pagar total con ${method.label}`}
                    android_ripple={{ color: colors.primarySoft }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name={method.icon} size={iconSize.lg} color={colors.primary} />
                    <Text style={styles.quickPayBtnText}>{method.label}</Text>
                  </Pressable>
                ))}
              </View>

              {payments.length === 0 ? (
                <Pressable
                  style={styles.addPaymentBtn}
                  onPress={addPayment}
                  accessibilityRole={a11y.button}
                  accessibilityLabel="Agregar primer pago"
                  android_ripple={{ color: colors.primarySoft }}
                >
                  <Ionicons name="add" size={iconSize.md} color={colors.primary} />
                  <Text style={styles.addPaymentBtnText}>Agregar primer pago</Text>
                </Pressable>
              ) : (
                <>
                  <TableCard>
                    {payments.map((item, index) => renderPaymentItem(item, index))}
                  </TableCard>
                  <Pressable
                    style={styles.addPaymentBtn}
                    onPress={addPayment}
                    accessibilityRole={a11y.button}
                    accessibilityLabel="Agregar otro pago"
                    android_ripple={{ color: colors.primarySoft }}
                  >
                    <Ionicons name="add" size={iconSize.md} color={colors.primary} />
                    <Text style={styles.addPaymentBtnText}>Agregar otro pago</Text>
                  </Pressable>
                  {paymentMismatch && (
                    <Text style={styles.paymentError}>
                      {remaining > 0 ? `Faltan Bs ${remaining.toFixed(2)}` : `Exceso: Bs ${Math.abs(remaining).toFixed(2)}`}
                    </Text>
                  )}
                  {/* Vuelto/Cambio Display */}
                  {change !== 0 && (
                    <View style={styles.changeRow}>
                      <Text style={styles.changeLabel}>Vuelto:</Text>
                      <Text style={[
                        styles.changeValue,
                        change >= 0 ? styles.changePositive : styles.changeNegative
                      ]}>
                        Bs {Math.abs(change).toFixed(2)}
                      </Text>
                    </View>
                  )}
                </>
              )}
            </View>
          )}

          {/* Facturación */}
          {cart.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Facturación</Text>
              <Pressable
                style={({ pressed }) => [
                  styles.checkboxRow,
                  pressed && styles.checkboxRowPressed,
                ]}
                onPress={() => setRequiereFactura(!requiereFactura)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: requiereFactura }}
                accessibilityLabel="Requiere factura"
                android_ripple={{ color: colors.primarySoft }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <View style={[
                  styles.checkbox,
                  requiereFactura && styles.checkboxChecked,
                ]} />
                <Text style={styles.checkboxLabel}>Requiere factura</Text>
              </Pressable>

              {requiereFactura && (
                <>
                  <TextInput
                    style={[styles.input, componentStyles.inputBase, { fontFamily: fontFamily.sans }]}
                    placeholder="Nombre cliente"
                    value={cliente.nombre}
                    onChangeText={t => handleClientChange('nombre', t)}
                    placeholderTextColor={colors.textPlaceholder}
                    accessibilityLabel="Nombre del cliente"
                    autoComplete="name"
                    editable={!submitting}
                  />
                  {clientErrors.nombre && (
                    <Text style={styles.clientErrorText}>{clientErrors.nombre}</Text>
                  )}
                  <TextInput
                    style={[styles.input, componentStyles.inputBase, { fontFamily: fontFamily.monoMedium }]}
                    placeholder="CI/NIT"
                    value={cliente.ciNit}
                    onChangeText={t => handleClientChange('ciNit', t)}
                    placeholderTextColor={colors.textPlaceholder}
                    accessibilityLabel="CI o NIT del cliente"
                    autoComplete="off"
                    editable={!submitting}
                    maxLength={15}
                  />
                  {clientErrors.ciNit && (
                    <Text style={styles.clientErrorText}>{clientErrors.ciNit}</Text>
                  )}
                  <TextInput
                    style={[styles.input, componentStyles.inputBase, { fontFamily: fontFamily.monoMedium }]}
                    placeholder="Celular"
                    value={cliente.celular}
                    onChangeText={t => handleClientChange('celular', t.replace(/[^0-9]/g, ''))}
                    placeholderTextColor={colors.textPlaceholder}
                    keyboardType="phone-pad"
                    accessibilityLabel="Celular del cliente"
                    autoComplete="tel"
                    editable={!submitting}
                    maxLength={8}
                  />
                  {clientErrors.celular && (
                    <Text style={styles.clientErrorText}>{clientErrors.celular}</Text>
                  )}
                </>
              )}

              <TextInput
                style={[styles.input, componentStyles.inputBase, { fontFamily: fontFamily.sans }]}
                placeholder="Lugar de entrega (opcional)"
                value={lugarEntrega}
                onChangeText={setLugarEntrega}
                placeholderTextColor={colors.textPlaceholder}
                accessibilityLabel="Lugar de entrega"
                editable={!submitting}
              />
              <TextInput
                style={[styles.input, componentStyles.inputBase, { fontFamily: fontFamily.sans }]}
                placeholder="Para quién es el pedido (opcional)"
                value={paraQuien}
                onChangeText={setParaQuien}
                placeholderTextColor={colors.textPlaceholder}
                accessibilityLabel="Para quién es el pedido"
                editable={!submitting}
              />
            </View>
          )}

          {/* Submit */}
          {cart.length > 0 && (
            <View style={styles.actionsSection}>
              {isEditing && (
                <View style={styles.editModeBanner}>
                  <Ionicons name="create" size={iconSize.md} color={colors.primary} />
                  <Text style={styles.editModeBannerText}>
                    Editando venta <Text style={styles.editModeBannerStrong}>#{editingSaleId}</Text> — Los cambios actualizarán la venta existente
                  </Text>
                </View>
              )}
              {lastSaleId && (
                <Pressable
                  style={({ pressed }) => [
                    styles.printBtn,
                    pressed && styles.printBtnPressed,
                    printing && styles.printBtnDisabled,
                  ]}
                  onPress={handlePrintNota}
                  disabled={printing}
                  accessibilityRole={a11y.button}
                  accessibilityLabel="Imprimir/guardar última nota de venta"
                  android_ripple={{ color: colors.primarySoft }}
                  hitSlop={{ top: 8, bottom: 8, left: 16, right: 16 }}
                >
                  {printing ? (
                    <ActivityIndicator color={colors.textOnPrimary} size="small" />
                  ) : (
                    <>
                      <Ionicons name="print" size={iconSize.md} color={colors.textOnPrimary} style={styles.printBtnIcon} />
                      <Text style={styles.printBtnText}>Imprimir Nota</Text>
                    </>
                  )}
                </Pressable>
              )}
              <PrimaryCTA
                label={isEditing ? 'Actualizar Venta' : 'Confirmar Venta'}
                hint={`Total: Bs ${total.toFixed(2)}`}
                iconName="checkmark-circle"
                color={canSubmitFinal ? colors.success : colors.textMuted}
                onPress={handleSubmit}
                disabled={!canSubmitFinal || submitting || loadingSale}
                accessibilityLabel={isEditing ? 'Actualizar la venta' : 'Confirmar y registrar la venta'}
                accessibilityHint={canSubmitFinal ? (isEditing ? 'Presiona para actualizar la venta' : 'Presiona para finalizar la venta') : 'Completa el carrito y los pagos para continuar'}
              />
            </View>
          )}
        </ScrollView>

        {/* Floating Cart Bar */}
        {cart.length > 0 && (
          <View style={styles.floatingCartBar}>
            <View style={styles.floatingCartInfo}>
              <Ionicons name="cart" size={iconSize.md} color={colors.primary} />
              <Text style={styles.floatingCartCount}>{cart.length} {cart.length === 1 ? 'producto' : 'productos'}</Text>
            </View>
            <Text style={styles.floatingCartTotal}>Bs {total.toFixed(2)}</Text>
          </View>
        )}
      </KeyboardAvoidingView>

      <Modal visible={scannerVisible} animationType="slide" presentationStyle="fullScreen" onRequestClose={closeScanner}>
        <SafeAreaView style={styles.scannerSafe}>
          <View style={styles.scannerHeader}>
            <View style={styles.searchHeaderCopy}>
              <Text style={styles.scannerTitle}>Escanear productos</Text>
              <Text style={styles.scannerSubtitle}>Cada lectura suma una unidad al carrito</Text>
            </View>
            <Pressable style={styles.closeButton} onPress={closeScanner} accessibilityRole={a11y.button} accessibilityLabel="Cerrar escáner">
              <Ionicons name="close" size={iconSize.lg} color={colors.text} />
            </Pressable>
          </View>
          {!cameraPermission ? (
            <View style={styles.permissionBox}><ActivityIndicator color={colors.primary} /></View>
          ) : !cameraPermission.granted ? (
            <View style={styles.permissionBox}>
              <Ionicons name="camera-outline" size={56} color={colors.primary} />
              <Text style={styles.permissionTitle}>Permite usar la cámara</Text>
              <Text style={styles.permissionText}>Se usa únicamente para leer etiquetas de productos.</Text>
              <Pressable style={styles.permissionButton} onPress={requestCameraPermission} accessibilityRole={a11y.button} accessibilityLabel="Permitir cámara">
                <Text style={styles.permissionButtonText}>Permitir cámara</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.cameraBox}>
                <CameraView
                  style={styles.camera}
                  facing="back"
                  active={scannerVisible}
                  enableTorch={torchEnabled}
                  barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }}
                  onBarcodeScanned={scannerBusy ? undefined : handleBarcodeScanned}
                  onMountError={({ message }) => setScanFeedback({ message: `No se pudo abrir la cámara: ${message}`, error: true })}
                />
                <View style={styles.scanOverlay} pointerEvents="none"><View style={styles.scanFrame} /></View>
                <Pressable style={[styles.torchButton, torchEnabled && styles.torchActive]} onPress={() => setTorchEnabled(value => !value)} accessibilityRole={a11y.button} accessibilityLabel={torchEnabled ? 'Apagar linterna' : 'Encender linterna'}>
                  <Ionicons name={torchEnabled ? 'flash' : 'flash-outline'} size={iconSize.md} color={colors.white} />
                </Pressable>
              </View>
              <View style={[styles.scanFeedback, scanFeedback.error && styles.scanFeedbackError]} accessibilityLiveRegion="polite">
                {scannerBusy ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name={scanFeedback.error ? 'alert-circle' : 'barcode-outline'} size={iconSize.lg} color={scanFeedback.error ? colors.danger : colors.primary} />}
                <Text style={styles.scanFeedbackText}>{scanFeedback.message}</Text>
              </View>
              <View style={styles.scannerSummary}>
                <Ionicons name="cart" size={iconSize.md} color={colors.primary} />
                <Text style={styles.summaryText}>{cart.reduce((sum, item) => sum + item.cantidad, 0)} unidades · Bs {total.toFixed(2)}</Text>
                <Pressable style={styles.doneButton} onPress={closeScanner} accessibilityRole={a11y.button} accessibilityLabel="Terminar de escanear"><Text style={styles.doneText}>Listo</Text></Pressable>
              </View>
            </>
          )}
        </SafeAreaView>
      </Modal>

      {/* Payment Modal */}
      <Modal visible={paymentModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Agregar Pago</Text>
            <Text style={styles.modalLabel}>Monto (Bs)</Text>
            <TextInput
              style={styles.modalInput}
              value={paymentAmount}
              onChangeText={setPaymentAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={colors.textPlaceholder}
              autoFocus
            />
            <Text style={styles.modalLabel}>Método de pago</Text>
            <View style={styles.modalMethods}>
              {PAYMENT_METHODS.map((m) => (
                <Pressable
                  key={m}
                  style={[styles.modalMethod, paymentMethod === m && styles.modalMethodActive]}
                  onPress={() => setPaymentMethod(m)}
                >
                  <Text style={[styles.modalMethodText, paymentMethod === m && styles.modalMethodTextActive]}>{m}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.modalActions}>
              <Pressable style={styles.modalCancelBtn} onPress={() => setPaymentModalVisible(false)}>
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </Pressable>
              <Pressable style={styles.modalConfirmBtn} onPress={confirmAddPayment}>
                <Text style={styles.modalConfirmText}>Agregar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.xl },
  section: { gap: space.sm },
  sectionTitle: { fontSize: fontSize.headline, fontFamily: fontFamily.sansSemiBold, color: colors.text },
  searchHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  searchHeaderCopy: { flex: 1, minWidth: 0 },
  searchHint: { color: colors.textMuted, fontSize: fontSize.caption, fontFamily: fontFamily.sans },
  scanButton: { minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: colors.primary },
  scanButtonText: { color: colors.textOnPrimary, fontSize: fontSize.body, fontFamily: fontFamily.sansSemiBold },
  disabled: { opacity: opacity.disabled },
  scannerSafe: { flex: 1, backgroundColor: colors.bg },
  scannerHeader: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
  scannerTitle: { color: colors.text, fontSize: fontSize.headline, fontFamily: fontFamily.sansBold },
  scannerSubtitle: { color: colors.textMuted, fontSize: fontSize.caption, fontFamily: fontFamily.sans },
  closeButton: { width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: colors.bg },
  permissionBox: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  permissionTitle: { color: colors.text, fontSize: fontSize.headline, fontFamily: fontFamily.sansBold, textAlign: 'center' },
  permissionText: { color: colors.textMuted, fontSize: fontSize.body, fontFamily: fontFamily.sans, textAlign: 'center' },
  permissionButton: { minHeight: touchTarget.min, justifyContent: 'center', paddingHorizontal: space.xl, borderRadius: radius.md, backgroundColor: colors.primary },
  permissionButtonText: { color: colors.textOnPrimary, fontSize: fontSize.body, fontFamily: fontFamily.sansSemiBold },
  cameraBox: { flex: 1, minHeight: 280, backgroundColor: '#0b0f14' },
  camera: { flex: 1 },
  scanOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  scanFrame: { width: '76%', maxWidth: 390, height: 180, borderWidth: 3, borderColor: colors.primary, borderRadius: radius.md },
  torchButton: { position: 'absolute', top: space.md, right: space.md, width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: 'rgba(0,0,0,0.55)' },
  torchActive: { backgroundColor: colors.primary },
  scanFeedback: { minHeight: 74, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, backgroundColor: colors.primarySoft },
  scanFeedbackError: { backgroundColor: colors.dangerSoft },
  scanFeedbackText: { flex: 1, minWidth: 0, color: colors.text, fontSize: fontSize.body, fontFamily: fontFamily.sansSemiBold },
  scannerSummary: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border },
  summaryText: { flex: 1, minWidth: 0, color: colors.text, fontSize: fontSize.body, fontFamily: fontFamily.monoBold },
  doneButton: { minHeight: touchTarget.min, justifyContent: 'center', paddingHorizontal: space.lg, borderRadius: radius.md, backgroundColor: colors.primary },
  doneText: { color: colors.textOnPrimary, fontSize: fontSize.body, fontFamily: fontFamily.sansBold },
  searchInput: {
    // inputBase provides styling
  },
  loadingList: { padding: space.xl, alignItems: 'center', gap: space.md },
  loadingText: { fontSize: fontSize.caption, fontFamily: fontFamily.sans, color: colors.textMuted },
  noTiendaNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: colors.warning,
    borderRadius: radius.md,
  },
  noTiendaText: {
    flex: 1,
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: colors.text,
  },
  emptyList: { padding: space.xl, alignItems: 'center', gap: space.md },
  emptyText: { fontSize: fontSize.body, fontFamily: fontFamily.sans, color: colors.textMuted },
  productInfo: { flex: 1, marginRight: space.md, minWidth: 0 },
  productNameRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  productName: { fontSize: fontSize.body, fontFamily: fontFamily.sansSemiBold, color: colors.text, flex: 1 },
  cartBadge: {
    backgroundColor: colors.primary,
    borderRadius: radius.full,
    minWidth: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  cartBadgeText: {
    color: colors.white,
    fontSize: 11,
    fontFamily: fontFamily.monoBold,
  },
  addedIndicator: {
    opacity: 0.9,
  },
  productDetail: { fontSize: fontSize.caption, fontFamily: fontFamily.sans, color: colors.textMuted, marginTop: 2 },
  productMeta: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xs, flexWrap: 'wrap' },
  priceText: { fontSize: fontSize.data, fontFamily: fontFamily.monoBold, color: colors.primary },
  productAction: { paddingHorizontal: space.md, paddingVertical: space.sm },
  cartHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm },
  cartTotal: { fontSize: fontSize.dataLg, fontFamily: fontFamily.monoBold, color: colors.primary },
  cartItemInfo: { flex: 1, minWidth: 0 },
  cartItemName: { fontSize: fontSize.body, fontFamily: fontFamily.sansSemiBold, color: colors.text },
  cartItemControls: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xs, flexWrap: 'wrap' },
  qtyControl: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.white },
  qtyBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  qtyInput: { width: 56, height: 44, textAlign: 'center', fontSize: fontSize.data, fontFamily: fontFamily.monoMedium, color: colors.text, backgroundColor: 'transparent' },
  priceControl: { marginLeft: 0, minWidth: 80, flexShrink: 1 },
  priceLabel: { fontSize: fontSize.caption, fontFamily: fontFamily.sans, color: colors.textMuted },
  priceInput: { width: 80, height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 8, fontSize: fontSize.data, fontFamily: fontFamily.monoMedium, color: colors.text, backgroundColor: colors.white },
  cartItemTotal: { alignItems: 'flex-end', paddingLeft: space.md },
  subtotalText: { fontSize: fontSize.data, fontFamily: fontFamily.monoBold, color: colors.primary },
  removeBtn: { padding: space.sm },
  paymentHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm },
  paymentTotal: { fontSize: fontSize.data, fontFamily: fontFamily.monoBold, color: colors.text },
  paymentMismatch: { color: colors.danger },
  paymentInfo: { flex: 1, minWidth: 0, gap: 2 },
  paymentMetodo: { fontSize: fontSize.body, fontFamily: fontFamily.sansSemiBold, color: colors.text },
  paymentMonto: { fontSize: fontSize.data, fontFamily: fontFamily.monoMedium, color: colors.primary },
  removePaymentBtn: { padding: space.sm },
  addPaymentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: space.md,
    ...shadows.level1,
  },
  addPaymentBtnText: { color: colors.primary, fontFamily: fontFamily.sansSemiBold },
  paymentError: { color: colors.danger, fontSize: fontSize.caption, fontFamily: fontFamily.monoMedium, marginTop: space.xs, textAlign: 'center' },
  input: { marginTop: space.sm },
  clientErrorText: {
    color: colors.danger,
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    marginTop: 2,
    marginLeft: 4,
  },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
  checkboxRowPressed: { opacity: opacity.pressed },
  checkbox: { width: 24, height: 24, borderWidth: 2, borderColor: colors.border, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  checkboxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkboxLabel: { marginLeft: space.sm, fontSize: fontSize.body, fontFamily: fontFamily.sans, color: colors.text },
  quickPayments: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  quickPayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    ...shadows.level1,
  },
  quickPayBtnActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  quickPayBtnText: { color: colors.primary, fontFamily: fontFamily.sansSemiBold, fontSize: fontSize.captionStrong },
  changeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    marginTop: space.sm,
  },
  changeLabel: { fontSize: fontSize.data, fontFamily: fontFamily.monoMedium, color: colors.text },
  changeValue: { fontSize: fontSize.dataLg, fontFamily: fontFamily.monoBold },
  changePositive: { color: colors.success },
  changeNegative: { color: colors.danger },
  actionsSection: { flexDirection: 'row', gap: space.md, marginTop: space.md },
  printBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    height: button.height.lg,
    borderRadius: button.radius,
    backgroundColor: colors.primary,
    paddingHorizontal: button.paddingX.lg,
    ...shadows.level2,
  },
  printBtnPressed: { opacity: opacity.pressed },
  printBtnDisabled: { opacity: 0.6 },
  printBtnIcon: { marginTop: 1 },
  printBtnText: { color: colors.textOnPrimary, fontSize: fontSize.body, fontFamily: fontFamily.sansSemiBold },
  editModeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.md,
    marginBottom: space.md,
  },
  editModeBannerText: {
    flex: 1,
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: colors.primary,
  },
  editModeBannerStrong: {
    fontFamily: fontFamily.sansSemiBold,
    color: colors.primary,
  },
  stockErrorText: {
    color: colors.danger,
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    marginTop: space.xs,
  },
  stockInfo: {
    marginTop: space.xs,
    gap: space.xs,
  },
  stockInfoText: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sans,
    color: colors.textMuted,
  },
  stockInfoTextMax: {
    color: colors.danger,
    fontWeight: '600' as const,
  },
  qtyBtnDisabled: {
    opacity: 0.4,
  },
  floatingCartBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    ...shadows.level2,
  },
  floatingCartInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  floatingCartCount: {
    fontSize: fontSize.body,
    fontFamily: fontFamily.sansSemiBold,
    color: colors.text,
  },
  floatingCartTotal: {
    fontSize: fontSize.dataLg,
    fontFamily: fontFamily.monoBold,
    color: colors.primary,
  },
  toast: {
    marginHorizontal: space.lg,
    marginTop: space.md,
    padding: space.md,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    ...shadows.level2,
  },
  toastSuccess: {
    backgroundColor: colors.successSoft,
    borderWidth: 1,
    borderColor: colors.success,
  },
  toastError: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  toastText: {
    fontSize: fontSize.body,
    fontFamily: fontFamily.sans,
    color: colors.text,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: space.xl,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space.xl,
    width: '100%',
    maxWidth: 360,
    gap: space.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTitle: {
    fontSize: fontSize.headline,
    fontFamily: fontFamily.sansSemiBold,
    color: colors.text,
    textAlign: 'center',
  },
  modalLabel: {
    fontSize: fontSize.captionStrong,
    fontFamily: fontFamily.sansSemiBold,
    color: colors.text,
  },
  modalInput: {
    height: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    fontSize: fontSize.body,
    fontFamily: fontFamily.monoMedium,
    color: colors.text,
    backgroundColor: colors.white,
  },
  modalMethods: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
  },
  modalMethod: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  modalMethodActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modalMethodText: {
    fontSize: fontSize.caption,
    fontFamily: fontFamily.sansMedium,
    color: colors.text,
  },
  modalMethodTextActive: {
    color: colors.white,
  },
  modalActions: {
    flexDirection: 'row',
    gap: space.sm,
    marginTop: space.sm,
  },
  modalCancelBtn: {
    flex: 1,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelText: {
    color: colors.text,
    fontFamily: fontFamily.sansSemiBold,
    fontSize: fontSize.body,
  },
  modalConfirmBtn: {
    flex: 1,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalConfirmText: {
    color: colors.white,
    fontFamily: fontFamily.sansSemiBold,
    fontSize: fontSize.body,
  },
});
