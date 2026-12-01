import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as XLSX from 'xlsx';
import { Sale } from '../entities/sale.entity';
import { SaleItem } from '../entities/sale-item.entity';
import { Payment } from '../entities/payment.entity';
import { Product } from '../entities/product.entity';
import { Cliente } from '../entities/cliente.entity';
import { Solicitud } from '../entities/solicitud.entity';
import { ProductsService } from '../products/products.service';
import { LocationsService } from '../locations/locations.service';
import { AuthUser } from '../auth/current-user.decorator';
import { verificarExcelReal } from '../common/image-upload';

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(
  value: string | number | boolean | null | undefined,
): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

export interface WholesaleExcelRow {
  'Código Fábrica': string;
  'Código OEM'?: string;
  Cantidad: number | string;
  'Precio Mayor'?: number | string;
}

export interface WholesaleImportResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  items: {
    productId: number;
    producto: string;
    codigoFabrica: string;
    cantidad: number;
    precio: number;
    stockDisponible: number;
  }[];
  total: number;
  saleId?: number;
}

export interface SaleInput {
  tipo?: 'menor' | 'mayor';
  items: { productId: number; cantidad: number; precio: number }[];
  pagos: { metodo: string; monto: number }[];
  cliente?: { nombre: string; ciNit?: string; celular?: string };
  requiereFactura?: boolean;
  lugarEntrega?: string;
  paraQuien?: string;
  locationId?: number;
}

@Injectable()
export class SalesService {
  constructor(
    @InjectDataSource() private dataSource: DataSource,
    private productsService: ProductsService,
    private locationsService: LocationsService,
  ) {}

  private saleRepo() {
    return this.dataSource.getRepository(Sale);
  }

  async create(input: SaleInput, user: AuthUser) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException(
        'La venta debe incluir al menos un producto',
      );
    }
    if (!input.pagos || input.pagos.length === 0) {
      throw new BadRequestException(
        'Debe registrar al menos un método de pago',
      );
    }
    if (
      input.tipo !== undefined &&
      input.tipo !== 'menor' &&
      input.tipo !== 'mayor'
    ) {
      throw new BadRequestException('Tipo de venta inválido');
    }

    const locationId = input.locationId ?? (user.tiendaId as number) ?? 1;
    const location = await this.locationsService.findOne(locationId);
    if (!location) throw new BadRequestException('Ubicación inválida');
    if (user.rol === 'tienda' && user.tiendaId !== locationId) {
      throw new BadRequestException(
        'La tienda no puede vender desde otra ubicación',
      );
    }

    for (const payment of input.pagos) {
      if (
        !payment.metodo?.trim() ||
        !Number.isFinite(payment.monto) ||
        payment.monto <= 0
      ) {
        throw new BadRequestException(
          'Cada pago requiere método y monto mayor a 0',
        );
      }
    }

    const savedId = await this.dataSource.transaction(async (manager) => {
      const productRepo = manager.getRepository(Product);
      const saleRepo = manager.getRepository(Sale);
      const itemRepo = manager.getRepository(SaleItem);
      const paymentRepo = manager.getRepository(Payment);
      const clienteRepo = manager.getRepository(Cliente);

      const totalPagos = this.redondear2(
        input.pagos.reduce((a, p) => a + p.monto, 0),
      );
      let total = 0;
      const items: SaleItem[] = [];
      const requestedByProduct = new Map<number, number>();

      for (const it of input.items) {
        if (!it.productId || it.productId <= 0) {
          throw new BadRequestException('ID de producto inválido');
        }
        if (
          !Number.isFinite(it.cantidad) ||
          it.cantidad <= 0 ||
          !Number.isInteger(it.cantidad)
        ) {
          throw new BadRequestException(
            'La cantidad debe ser un número entero mayor a 0',
          );
        }
        if (!Number.isFinite(it.precio) || it.precio < 0) {
          throw new BadRequestException('El precio no puede ser negativo');
        }

        const product = await productRepo.findOne({
          where: { id: it.productId },
        });
        if (!product) throw new BadRequestException('Producto inexistente');

        const precio = this.productsService.validarPrecioVenta(
          product,
          input.tipo ?? 'menor',
          it.precio,
          user.rol,
        );

        const requested =
          (requestedByProduct.get(it.productId) ?? 0) + it.cantidad;
        requestedByProduct.set(it.productId, requested);
        const stock = await this.productsService.stockAt(
          it.productId,
          locationId,
          manager,
        );
        if (requested > stock) {
          throw new BadRequestException(
            `Stock insuficiente de "${product.producto}" en ${location.nombre}. Disponible: ${stock}, Solicita: ${requested}`,
          );
        }

        const subtotal = this.redondear2(it.cantidad * precio);
        total = this.redondear2(total + subtotal);
        items.push(
          itemRepo.create({
            productId: it.productId,
            cantidad: it.cantidad,
            precio,
            subtotal,
          }),
        );
      }

      if (Math.abs(totalPagos - total) > 0.01) {
        throw new BadRequestException(
          `El total de pagos (Bs ${totalPagos.toFixed(2)}) no coincide con el total de la venta (Bs ${total.toFixed(2)})`,
        );
      }

      let cliente: Cliente | null = null;
      if (input.cliente && input.cliente.nombre) {
        cliente = clienteRepo.create({
          nombre: input.cliente.nombre,
          ciNit: input.cliente.ciNit ?? null,
          celular: input.cliente.celular ?? null,
        });
        cliente = await clienteRepo.save(cliente);
      }

      const count = await saleRepo.count();
      const sale = saleRepo.create({
        codigo: `NV-${String(count + 1).padStart(6, '0')}`,
        tipo: input.tipo ?? 'menor',
        total,
        requiereFactura: input.requiereFactura ?? false,
        lugarEntrega: input.lugarEntrega ?? null,
        paraQuien: input.paraQuien ?? null,
        locationId,
        usuarioId: user.id,
        clienteId: cliente ? cliente.id : null,
        items,
        pagos: input.pagos.map((p) =>
          paymentRepo.create({
            metodo: p.metodo,
            monto: p.monto,
          }),
        ),
      });
      const saved = await saleRepo.save(sale);

      for (const it of input.items) {
        const newStock = await this.productsService.adjustStock(
          it.productId,
          locationId,
          -it.cantidad,
          manager,
        );
        if (location.tipo === 'tienda' && newStock.cantidad === 0) {
          await this.createAutoRestock(
            it.productId,
            locationId,
            user.id,
            manager,
          );
        }
      }

      return saved.id;
    });

    return this.findOne(savedId);
  }

  private async createAutoRestock(
    productId: number,
    tiendaId: number,
    usuarioId: number,
    manager?: import('typeorm').EntityManager,
  ) {
    const product = await (manager ?? this.dataSource)
      .getRepository(Product)
      .findOne({ where: { id: productId } });
    if (!product) return;
    const solicitudRepo = (manager ?? this.dataSource).getRepository(Solicitud);
    const pending = await solicitudRepo.findOne({
      where: { productId, tiendaId, estado: 'Pendiente' },
    });
    if (pending) return;
    const s = solicitudRepo.create({
      productId,
      tiendaId,
      cantidad: Math.max(1, product.stockMinimo),
      usuarioId,
      estado: 'Pendiente',
      auto: true,
    });
    await solicitudRepo.save(s);
  }

  async findAll(
    filters: {
      desde?: string;
      hasta?: string;
      tiendaId?: number;
      tipo?: string;
      search?: string;
    },
    user?: AuthUser,
  ) {
    let qb = this.saleRepo()
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.location', 'location')
      .leftJoin('s.usuario', 'usuario')
      .addSelect([
        'usuario.id',
        'usuario.nombre',
        'usuario.apellido',
        'usuario.email',
        'usuario.rol',
      ])
      .leftJoinAndSelect('s.cliente', 'cliente')
      .leftJoinAndSelect('s.pagos', 'pagos')
      .leftJoinAndSelect('s.items', 'items')
      .leftJoinAndSelect('items.product', 'product')
      .orderBy('s.id', 'DESC');

    if (filters.search) {
      qb = qb.andWhere('(s.codigo LIKE :s OR cliente.nombre LIKE :s)', {
        s: `%${filters.search}%`,
      });
    }
    const tiendaId = user?.rol === 'tienda' ? user.tiendaId : filters.tiendaId;
    if (user?.rol === 'tienda' && !tiendaId) {
      throw new BadRequestException(
        'La tienda no está asignada a una ubicación',
      );
    }
    if (tiendaId) {
      qb = qb.andWhere('s.locationId = :tiendaId', {
        tiendaId,
      });
    }
    if (filters.tipo) {
      qb = qb.andWhere('s.tipo = :tipo', { tipo: filters.tipo });
    }
    if (filters.desde || filters.hasta) {
      const desde = filters.desde
        ? `${filters.desde} 00:00:00`
        : '1970-01-01 00:00:00';
      const hasta = filters.hasta
        ? `${filters.hasta} 23:59:59`
        : '2999-12-31 23:59:59';
      qb = qb.andWhere('s.fecha BETWEEN :desde AND :hasta', { desde, hasta });
    }
    return qb.getMany();
  }

  async findOne(id: number, user?: AuthUser) {
    const sale = await this.saleRepo()
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.location', 'location')
      .leftJoin('s.usuario', 'usuario')
      .addSelect([
        'usuario.id',
        'usuario.nombre',
        'usuario.apellido',
        'usuario.email',
        'usuario.rol',
      ])
      .leftJoinAndSelect('s.cliente', 'cliente')
      .leftJoinAndSelect('s.pagos', 'pagos')
      .leftJoinAndSelect('s.items', 'items')
      .leftJoinAndSelect('items.product', 'product')
      .where('s.id = :id', { id })
      .getOne();
    if (!sale) throw new NotFoundException('Venta no encontrada');
    // AUD3-SEG-011: una tienda no puede leer ventas de otra sede.
    if (user?.rol === 'tienda' && sale.locationId !== user.tiendaId) {
      throw new NotFoundException('Venta no encontrada');
    }
    return sale;
  }

  async update(id: number, input: SaleInput, user: AuthUser) {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException(
        'La venta debe incluir al menos un producto',
      );
    }
    if (!input.pagos || input.pagos.length === 0) {
      throw new BadRequestException(
        'Debe registrar al menos un método de pago',
      );
    }
    if (
      input.tipo !== undefined &&
      input.tipo !== 'menor' &&
      input.tipo !== 'mayor'
    ) {
      throw new BadRequestException('Tipo de venta inválido');
    }

    const locationIdInicial = input.locationId ?? 0;
    const location = locationIdInicial
      ? await this.locationsService.findOne(locationIdInicial)
      : null;
    if (locationIdInicial && !location) {
      throw new BadRequestException('Ubicación inválida');
    }

    const savedId = await this.dataSource.transaction(async (manager) => {
      const saleRepo = manager.getRepository(Sale);
      const productRepo = manager.getRepository(Product);
      const itemRepo = manager.getRepository(SaleItem);
      const paymentRepo = manager.getRepository(Payment);
      const clienteRepo = manager.getRepository(Cliente);

      const sale = await saleRepo.findOne({
        where: { id },
        relations: {
          items: true,
          pagos: true,
          cliente: true,
          location: true,
        },
      });
      if (!sale) throw new NotFoundException('Venta no encontrada');

      const locationId = input.locationId ?? sale.locationId;
      if (user.rol === 'tienda') {
        if (!user.tiendaId || sale.locationId !== user.tiendaId) {
          throw new BadRequestException(
            'La tienda no puede modificar ventas de otra ubicación',
          );
        }
        if (locationId !== user.tiendaId) {
          throw new BadRequestException(
            'La tienda no puede vender desde otra ubicación',
          );
        }
      }
      const ubicacion = location ?? sale.location;
      if (!ubicacion) {
        throw new BadRequestException('Ubicación inválida');
      }
      const tipo = input.tipo ?? sale.tipo;

      for (const payment of input.pagos) {
        if (
          !payment.metodo?.trim() ||
          !Number.isFinite(payment.monto) ||
          payment.monto <= 0
        ) {
          throw new BadRequestException(
            'Cada pago requiere método y monto mayor a 0',
          );
        }
      }

      const totalPagos = this.redondear2(
        input.pagos.reduce((a, p) => a + p.monto, 0),
      );
      let total = 0;
      const items: SaleItem[] = [];
      const requestedByProduct = new Map<number, number>();
      const restoredByProduct = new Map<number, number>();
      if (sale.locationId === locationId) {
        for (const item of sale.items) {
          restoredByProduct.set(
            item.productId,
            (restoredByProduct.get(item.productId) ?? 0) + item.cantidad,
          );
        }
      }

      for (const it of input.items) {
        if (!it.productId || it.productId <= 0) {
          throw new BadRequestException('ID de producto inválido');
        }
        if (
          !Number.isFinite(it.cantidad) ||
          it.cantidad <= 0 ||
          !Number.isInteger(it.cantidad)
        ) {
          throw new BadRequestException(
            'La cantidad debe ser un número entero mayor a 0',
          );
        }
        if (!Number.isFinite(it.precio) || it.precio < 0) {
          throw new BadRequestException('El precio no puede ser negativo');
        }

        const product = await productRepo.findOne({
          where: { id: it.productId },
        });
        if (!product) throw new BadRequestException('Producto inexistente');

        const precio = this.productsService.validarPrecioVenta(
          product,
          tipo,
          it.precio,
          user.rol,
        );

        const requested =
          (requestedByProduct.get(it.productId) ?? 0) + it.cantidad;
        requestedByProduct.set(it.productId, requested);
        const stock = await this.productsService.stockAt(
          it.productId,
          locationId,
          manager,
        );
        const available = stock + (restoredByProduct.get(it.productId) ?? 0);
        if (requested > available) {
          throw new BadRequestException(
            `Stock insuficiente de "${product.producto}" en ${location?.nombre ?? 'la ubicación'}. Disponible: ${available}, Solicita: ${requested}`,
          );
        }

        const subtotal = this.redondear2(it.cantidad * precio);
        total = this.redondear2(total + subtotal);
        items.push(
          itemRepo.create({
            productId: it.productId,
            cantidad: it.cantidad,
            precio,
            subtotal,
          }),
        );
      }

      if (Math.abs(totalPagos - total) > 0.01) {
        throw new BadRequestException(
          `El total de pagos (Bs ${totalPagos.toFixed(2)}) no coincide con el total de la venta (Bs ${total.toFixed(2)})`,
        );
      }

      // Devolver el stock anterior antes de reasignar (misma transacción).
      for (const item of sale.items) {
        await this.productsService.adjustStock(
          item.productId,
          sale.locationId,
          item.cantidad,
          manager,
        );
      }

      let cliente: Cliente | null = sale.cliente ?? null;
      if (input.cliente && input.cliente.nombre) {
        if (cliente) {
          Object.assign(cliente, {
            nombre: input.cliente.nombre,
            ciNit: input.cliente.ciNit ?? null,
            celular: input.cliente.celular ?? null,
          });
          cliente = await clienteRepo.save(cliente);
        } else {
          cliente = clienteRepo.create({
            nombre: input.cliente.nombre,
            ciNit: input.cliente.ciNit ?? null,
            celular: input.cliente.celular ?? null,
          });
          cliente = await clienteRepo.save(cliente);
        }
      } else if (!input.cliente || !input.cliente.nombre) {
        if (cliente) {
          await clienteRepo.remove(cliente);
          cliente = null;
        }
      }

      await itemRepo.delete({ saleId: id });
      await paymentRepo.delete({ saleId: id });

      Object.assign(sale, {
        tipo,
        total,
        requiereFactura: input.requiereFactura ?? sale.requiereFactura,
        lugarEntrega: input.lugarEntrega ?? sale.lugarEntrega,
        paraQuien: input.paraQuien ?? sale.paraQuien,
        locationId,
        clienteId: cliente ? cliente.id : null,
        items,
        pagos: input.pagos.map((p) =>
          paymentRepo.create({ metodo: p.metodo, monto: p.monto }),
        ),
      });

      const saved = await saleRepo.save(sale);

      for (const it of input.items) {
        const newStock = await this.productsService.adjustStock(
          it.productId,
          locationId,
          -it.cantidad,
          manager,
        );
        if (ubicacion.tipo === 'tienda' && newStock.cantidad === 0) {
          await this.createAutoRestock(
            it.productId,
            locationId,
            user.id,
            manager,
          );
        }
      }

      return saved.id;
    });

    return this.findOne(savedId);
  }

  async notaVenta(id: number, user?: AuthUser): Promise<string> {
    const sale = await this.findOne(id, user);
    const fecha = new Date(sale.fecha).toLocaleString('es-BO');
    const filas = sale.items
      .map(
        (it) => `<tr>
          <td>${escapeHtml(it.product.producto)}</td>
          <td>${escapeHtml(it.product.marca)} ${escapeHtml(it.product.modelo)}</td>
          <td>${escapeHtml(it.cantidad)}</td>
          <td>${escapeHtml(it.precio.toFixed(2))}</td>
          <td>${escapeHtml(it.subtotal.toFixed(2))}</td>
        </tr>`,
      )
      .join('');
    const pagos = sale.pagos
      .map(
        (p) =>
          `<tr><td style="text-transform: capitalize;">${escapeHtml(p.metodo)}</td><td>Bs ${escapeHtml(p.monto.toFixed(2))}</td></tr>`,
      )
      .join('');
    return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Nota de venta ${escapeHtml(sale.codigo)}</title>
<style>
  body{font-family:Arial,sans-serif;max-width:720px;margin:20px auto;color:#1f2937}
  h1{color:#166534}.box{border:1px solid #ddd;border-radius:8px;padding:16px;margin-bottom:16px}
  table{width:100%;border-collapse:collapse;font-size:14px}
  th,td{border:1px solid #e5e7eb;padding:8px;text-align:left}
  th{background:#f0fdf4}.right{text-align:right}.total{font-size:18px;font-weight:bold}
  .muted{color:#6b7280;font-size:13px}
  @media print{body{margin:0}}
</style></head><body>
  <h1>Sistema de Inventario y Ventas</h1>
  <h2>NOTA DE VENTA ${escapeHtml(sale.codigo)}</h2>
  <div class="box">
    <div><strong>Fecha:</strong> ${escapeHtml(fecha)}</div>
    <div><strong>Tienda:</strong> ${escapeHtml(sale.location.nombre)}</div>
    <div><strong>Vendedor:</strong> ${escapeHtml(sale.usuario.nombre)}</div>
    ${sale.cliente ? `<div><strong>Cliente:</strong> ${escapeHtml(sale.cliente.nombre)}${sale.cliente.ciNit ? ` (CI/NIT: ${escapeHtml(sale.cliente.ciNit)})` : ''}${sale.cliente.celular ? ` - Cel: ${escapeHtml(sale.cliente.celular)}` : ''}</div>` : ''}
    ${sale.lugarEntrega ? `<div><strong>Lugar de entrega:</strong> ${escapeHtml(sale.lugarEntrega)}</div>` : ''}
    ${sale.paraQuien ? `<div><strong>Para quién es el pedido:</strong> ${escapeHtml(sale.paraQuien)}</div>` : ''}
    ${sale.requiereFactura ? '<div class="muted">Requiere factura</div>' : ''}
  </div>
  <table>
    <thead><tr><th>Producto</th><th>Marca / Modelo</th><th>Cant.</th><th>Precio</th><th>Subtotal</th></tr></thead>
    <tbody>${filas}</tbody>
    <tfoot><tr><td colspan="4" class="right total">TOTAL</td><td class="total">Bs ${escapeHtml(sale.total.toFixed(2))}</td></tr></tfoot>
  </table>
  <h3>Pagos</h3>
  <table><tbody>${pagos}</tbody></table>
  <p class="muted">Generado por el Sistema de Inventario y Ventas.</p>
</body></html>`;
  }

  async previewExcel(
    file: Express.Multer.File,
    locationId = 1,
  ): Promise<WholesaleImportResult> {
    if (!file) {
      throw new BadRequestException('No se recibió ningún archivo Excel');
    }
    try {
      verificarExcelReal(file);
    } catch {
      throw new BadRequestException('El archivo no es un Excel .xlsx válido');
    }

    const workbook = XLSX.read(file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      throw new BadRequestException('El archivo Excel está vacío');
    }
    const rows = XLSX.utils.sheet_to_json<WholesaleExcelRow>(
      workbook.Sheets[sheetName],
    );

    if (rows.length === 0) {
      throw new BadRequestException('El archivo Excel no contiene datos');
    }

    const errors: string[] = [];
    const warnings: string[] = [];
    const items: WholesaleImportResult['items'] = [];
    const requestedByProduct = new Map<number, number>();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 2;

      const codigoFabrica = String(row['Código Fábrica'] || '').trim();
      const codigoOem = String(row['Código OEM'] || '').trim();
      const rawCantidad = row.Cantidad;
      const rawPrecio = row['Precio Mayor'];

      if (!codigoFabrica && !codigoOem) {
        errors.push(
          `Fila ${rowNum}: No se especificó código fábrica ni código OEM`,
        );
        continue;
      }

      const cantidad = Number(rawCantidad);
      if (
        !Number.isFinite(cantidad) ||
        cantidad <= 0 ||
        !Number.isInteger(cantidad)
      ) {
        errors.push(`Fila ${rowNum}: Cantidad inválida ("${rawCantidad}")`);
        continue;
      }

      const productRepo = this.dataSource.getRepository(Product);
      let product: Product | null = null;

      if (codigoFabrica) {
        product = await productRepo.findOne({ where: { codigoFabrica } });
      }
      if (!product && codigoOem) {
        product = await productRepo.findOne({ where: { codigoOem } });
      }

      if (!product) {
        const ident = codigoFabrica || codigoOem;
        errors.push(
          `Fila ${rowNum}: Producto con código "${ident}" no encontrado`,
        );
        continue;
      }

      const stockDisponible = await this.productsService.stockAt(
        product.id,
        locationId,
      );
      const requested = (requestedByProduct.get(product.id) ?? 0) + cantidad;
      requestedByProduct.set(product.id, requested);

      if (requested > stockDisponible) {
        errors.push(
          `Fila ${rowNum}: Stock insuficiente de "${product.producto}" (${product.codigoFabrica}). Solicita acumulada: ${requested}, Disponible: ${stockDisponible}`,
        );
        continue;
      }

      const catalogo = this.productsService.precioCatalogo(product, 'mayor');
      let precio: number;
      if (rawPrecio !== undefined && rawPrecio !== null && rawPrecio !== '') {
        const solicitado = Number(rawPrecio);
        try {
          precio = this.productsService.validarPrecioVenta(
            product,
            'mayor',
            solicitado,
            'admin',
          );
        } catch {
          warnings.push(
            `Fila ${rowNum}: Precio mayor inválido o bajo el costo ("${rawPrecio}"), se usará el catálogo`,
          );
          precio = catalogo;
        }
      } else {
        precio = catalogo;
        if (precio === 0) {
          warnings.push(
            `Fila ${rowNum}: "${product.producto}" no tiene precio mayor definido, se usará 0`,
          );
        }
      }

      items.push({
        productId: product.id,
        producto: product.producto,
        codigoFabrica: product.codigoFabrica,
        cantidad,
        precio,
        stockDisponible,
      });
    }

    const total = items.reduce((sum, it) => sum + it.cantidad * it.precio, 0);

    return {
      ok: errors.length === 0,
      errors,
      warnings,
      items,
      total,
    };
  }

  async importExcel(
    file: Express.Multer.File,
    meta: {
      cliente?: { nombre: string; ciNit?: string; celular?: string };
      requiereFactura?: boolean;
      lugarEntrega?: string;
      paraQuien?: string;
      locationId?: number;
      pagos?: { metodo: string; monto: number }[];
    },
    user: AuthUser,
  ): Promise<Sale> {
    const locationId = meta.locationId ?? (user.tiendaId as number) ?? 1;
    const preview = await this.previewExcel(file, locationId);

    if (!preview.ok) {
      throw new BadRequestException({
        message: 'El archivo contiene errores que impiden crear la venta',
        errors: preview.errors,
        warnings: preview.warnings,
      });
    }

    if (preview.items.length === 0) {
      throw new BadRequestException(
        'No se encontraron productos válidos en el Excel',
      );
    }

    const location = await this.locationsService.findOne(locationId);
    if (!location) throw new BadRequestException('Ubicación inválida');
    if (user.rol === 'tienda' && user.tiendaId !== locationId) {
      throw new BadRequestException(
        'La tienda no puede vender desde otra ubicación',
      );
    }

    const total = preview.total;
    const pagos =
      meta.pagos && meta.pagos.length > 0
        ? meta.pagos
        : [{ metodo: 'efectivo', monto: total }];
    for (const payment of pagos) {
      if (
        !payment.metodo?.trim() ||
        !Number.isFinite(payment.monto) ||
        payment.monto <= 0
      ) {
        throw new BadRequestException(
          'Cada pago requiere método y monto mayor a 0',
        );
      }
    }

    const totalPagos = pagos.reduce((a, p) => a + p.monto, 0);
    if (Math.abs(totalPagos - total) > 0.01) {
      throw new BadRequestException(
        `El total de pagos (Bs ${totalPagos.toFixed(2)}) no coincide con el total de la venta (Bs ${total.toFixed(2)})`,
      );
    }

    const savedId = await this.dataSource.transaction(async (manager) => {
      const clienteRepo = manager.getRepository(Cliente);
      const saleRepo = manager.getRepository(Sale);
      const itemRepo = manager.getRepository(SaleItem);
      const paymentRepo = manager.getRepository(Payment);

      let cliente: Cliente | null = null;
      if (meta.cliente && meta.cliente.nombre) {
        cliente = clienteRepo.create({
          nombre: meta.cliente.nombre,
          ciNit: meta.cliente.ciNit ?? null,
          celular: meta.cliente.celular ?? null,
        });
        cliente = await clienteRepo.save(cliente);
      }

      const saleItems: SaleItem[] = preview.items.map((it) =>
        itemRepo.create({
          productId: it.productId,
          cantidad: it.cantidad,
          precio: it.precio,
          subtotal: this.redondear2(it.cantidad * it.precio),
        }),
      );

      const count = await saleRepo.count();
      const sale = saleRepo.create({
        codigo: `NV-${String(count + 1).padStart(6, '0')}`,
        tipo: 'mayor',
        total,
        requiereFactura: meta.requiereFactura ?? false,
        lugarEntrega: meta.lugarEntrega ?? null,
        paraQuien: meta.paraQuien ?? null,
        locationId,
        usuarioId: user.id,
        clienteId: cliente ? cliente.id : null,
        items: saleItems,
        pagos: pagos.map((p) =>
          paymentRepo.create({ metodo: p.metodo, monto: p.monto }),
        ),
      });
      const saved = await saleRepo.save(sale);

      for (const it of preview.items) {
        const newStock = await this.productsService.adjustStock(
          it.productId,
          locationId,
          -it.cantidad,
          manager,
        );
        if (location.tipo === 'tienda' && newStock.cantidad === 0) {
          await this.createAutoRestock(
            it.productId,
            locationId,
            user.id,
            manager,
          );
        }
      }

      return saved.id;
    });

    return this.findOne(savedId);
  }

  private redondear2(n: number): number {
    return Math.round(n * 100) / 100;
  }
}
