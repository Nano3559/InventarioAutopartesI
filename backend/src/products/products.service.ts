import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { createClient } from '@supabase/supabase-js';
import * as path from 'path';
import { Product } from '../entities/product.entity';
import { Inventory } from '../entities/inventory.entity';
import { Location } from '../entities/location.entity';
import { Auditoria } from '../entities/auditoria.entity';
import {
  MARGEN_MINIMO_VENTA,
  TOLERANCIA_PRECIO_CLIENTE,
} from '../common/constants';
import { computeHash, hammingDistance } from '../common/image-hash';
import { verificarImagenReal } from '../common/image-upload';
import { buildCodigoBarras, renderCodigoBarrasPng } from '../common/barcode';
import { validarSemantica } from './product-guardrails';

export interface ProductFilters {
  search?: string;
  marca?: string;
  fabricante?: string;
  producto?: string;
  modelo?: string;
  anio?: string;
  codigoOem?: string;
  codigoFabrica?: string;
  codigo?: string;
  locationId?: number;
  activo?: string;
  /** Paginación opcional (AUD3-SEG-022). Sin `limit` se mantiene el contrato antiguo. */
  limit?: number;
  offset?: number;
}

@Injectable()
export class ProductsService {
  private supabase: ReturnType<typeof createClient>;
  private bucket: string;

  constructor(
    @InjectDataSource() private dataSource: DataSource,
    private config: ConfigService,
  ) {
    this.supabase = createClient(
      this.config.get<string>('SUPABASE_URL')!,
      this.config.get<string>('SUPABASE_KEY')!,
    );
    this.bucket = this.config.get<string>('SUPABASE_BUCKET') || 'products';
  }

  private repo() {
    return this.dataSource.getRepository(Product);
  }

  private invRepo() {
    return this.dataSource.getRepository(Inventory);
  }

  private locRepo() {
    return this.dataSource.getRepository(Location);
  }

  async findAll(filters: ProductFilters) {
    const qb = this.repo().createQueryBuilder('p');
    if (filters.search) {
      const s = `%${filters.search}%`;
      qb.andWhere(
        '(p.producto LIKE :s OR p.marca LIKE :s OR p.modelo LIKE :s OR p.codigoOem LIKE :s OR p.codigoFabrica LIKE :s OR p.codigo LIKE :s)',
        { s },
      );
    }
    if (filters.marca)
      qb.andWhere('p.marca = :marca', { marca: filters.marca });
    if (filters.fabricante)
      qb.andWhere('p.fabricante = :f', { f: filters.fabricante });
    if (filters.producto)
      qb.andWhere('p.producto LIKE :prod', { prod: `%${filters.producto}%` });
    if (filters.modelo)
      qb.andWhere('p.modelo LIKE :m', { m: `%${filters.modelo}%` });
    if (filters.anio) qb.andWhere('p.anio LIKE :a', { a: `%${filters.anio}%` });
    if (filters.codigoOem)
      qb.andWhere('p.codigoOem LIKE :o', { o: `%${filters.codigoOem}%` });
    if (filters.codigoFabrica)
      qb.andWhere('p.codigoFabrica LIKE :cf', {
        cf: `%${filters.codigoFabrica}%`,
      });
    if (filters.codigo)
      qb.andWhere('p.codigo LIKE :c', { c: `%${filters.codigo}%` });

    if (filters.activo !== undefined) {
      qb.andWhere('p.activo = :act', { act: filters.activo === 'true' });
    } else {
      qb.andWhere('p.activo = :act', { act: true });
    }

    const limit = Number(filters.limit);
    if (Number.isFinite(limit) && limit > 0) {
      const take = Math.min(Math.trunc(limit), 100);
      const offset = Math.max(0, Math.trunc(Number(filters.offset) || 0));
      const [products, total] = await qb
        .orderBy('p.id', 'DESC')
        .skip(offset)
        .take(take)
        .getManyAndCount();
      return {
        items: await this.attachStock(products),
        total,
        limit: take,
        offset,
      };
    }

    const products = await qb.orderBy('p.id', 'DESC').getMany();

    return this.attachStock(products);
  }

  async attachStock(
    products: Product[],
    locationId?: number,
  ): Promise<
    Array<
      Product & {
        stockTotal: number;
        stockByLocation: Record<number, number>;
        stockLocationDetails: Array<{
          locationId: number;
          ubicacion: string;
          tipo: string;
          cantidad: number;
        }>;
      }
    >
  > {
    if (products.length === 0) return [];
    const ids = products.map((p) => p.id);
    const stockQuery = this.invRepo()
      .createQueryBuilder('i')
      .select('i."productId"', 'productId')
      .addSelect('SUM(i.cantidad)', 'total')
      .where('i."productId" IN (:...ids)', { ids })
      .groupBy('i."productId"');
    if (locationId) {
      stockQuery.andWhere('i."locationId" = :locationId', { locationId });
    }
    const inv = await stockQuery.getRawMany<{
      productId: number;
      total: number;
    }>();
    const map = new Map(inv.map((r) => [Number(r.productId), Number(r.total)]));

    const allInv = await this.invRepo()
      .createQueryBuilder('i')
      .leftJoin(Location, 'loc', 'loc.id = i."locationId"')
      .select('i."productId"', 'productId')
      .addSelect('i."locationId"', 'locationId')
      .addSelect('i.cantidad', 'cantidad')
      .addSelect('loc.nombre', 'ubicacion')
      .addSelect('loc.tipo', 'tipo')
      .where('i."productId" IN (:...ids)', { ids })
      .getRawMany<{
        productId: number;
        locationId: number;
        cantidad: number;
        ubicacion: string;
        tipo: string;
      }>();
    const locMap = new Map<number, Record<number, number>>();
    const detailsMap = new Map<
      number,
      Array<{
        locationId: number;
        ubicacion: string;
        tipo: string;
        cantidad: number;
      }>
    >();
    for (const row of allInv) {
      const pid = Number(row.productId);
      if (!locMap.has(pid)) locMap.set(pid, {});
      locMap.get(pid)![Number(row.locationId)] = Number(row.cantidad);
      if (!detailsMap.has(pid)) detailsMap.set(pid, []);
      detailsMap.get(pid)!.push({
        locationId: Number(row.locationId),
        ubicacion: row.ubicacion,
        tipo: row.tipo,
        cantidad: Number(row.cantidad),
      });
    }

    return products.map((p) => ({
      ...p,
      stockTotal: map.get(p.id) ?? 0,
      stockByLocation: locMap.get(p.id) ?? {},
      stockLocationDetails: detailsMap.get(p.id) ?? [],
    }));
  }

  async findOne(id: number) {
    const product = await this.repo().findOne({ where: { id } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    return this.conDetalle(product);
  }

  private async conDetalle(product: Product) {
    const stock = await this.stockByLocation(product.id);
    const [withStock] = await this.attachStock([product]);
    const stockByLocation: Record<number, number> = {};
    for (const s of stock) {
      stockByLocation[s.locationId] = s.cantidad;
    }
    return { ...withStock, stock, stockByLocation };
  }

  /** Identifica el producto escaneado. Solo devuelve productos activos. */
  async findByCodigo(codigo: string) {
    const limpio = codigo?.trim();
    if (!limpio)
      throw new BadRequestException('El código de barras es obligatorio');
    const product = await this.repo().findOne({
      where: { codigo: limpio, activo: true },
    });
    if (!product)
      throw new NotFoundException(
        `Código de barras no registrado o producto inactivo: ${limpio}`,
      );
    return this.conDetalle(product);
  }

  /** Asigna el código interno la primera vez que se genera la etiqueta. */
  private async ensureCodigo(product: Product): Promise<string> {
    const actual = product.codigo?.trim();
    if (actual) return actual;
    const codigo = buildCodigoBarras(product.id, product.codigoFabrica);
    product.codigo = codigo;
    await this.repo().save(product);
    return codigo;
  }

  /** Genera el PNG de la etiqueta, creando el código si aún no existe. */
  async renderBarcode(id: number): Promise<{ png: Buffer; codigo: string }> {
    const product = await this.repo().findOne({ where: { id } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    const codigo = await this.ensureCodigo(product);
    const png = await renderCodigoBarrasPng(codigo);
    return { png, codigo };
  }

  /**
   * Genera y persiste el código de todos los productos que no lo tengan.
   * Necesario para dejar el catálogo completo etiquetado de una sola vez.
   */
  async generarCodigosPendientes(): Promise<{
    pendientes: number;
    generados: number;
    codigos: string[];
  }> {
    const productos = await this.repo().find({ where: { codigo: IsNull() } });
    const codigos: string[] = [];
    for (const p of productos) {
      const codigo = buildCodigoBarras(p.id, p.codigoFabrica);
      const choque = await this.repo().findOne({ where: { codigo } });
      if (choque && choque.id !== p.id) continue;
      p.codigo = codigo;
      await this.repo().save(p);
      codigos.push(codigo);
    }
    return {
      pendientes: productos.length,
      generados: codigos.length,
      codigos,
    };
  }

  async stockByLocation(id: number) {
    const inv = await this.invRepo().find({
      where: { productId: id },
      relations: { location: true },
      order: { id: 'ASC' },
    });
    return inv.map((i) => ({
      locationId: i.locationId,
      ubicacion: i.location.nombre,
      tipo: i.location.tipo,
      cantidad: i.cantidad,
    }));
  }

  async create(data: Partial<Product> & { stock?: Record<number, number> }) {
    if (!data.producto?.trim())
      throw new BadRequestException('El nombre del producto es obligatorio');
    if (!data.fabricante?.trim())
      throw new BadRequestException('El fabricante es obligatorio');
    if (!data.marca?.trim())
      throw new BadRequestException('La marca del vehículo es obligatoria');
    if (!data.modelo?.trim())
      throw new BadRequestException('El modelo del vehículo es obligatorio');
    if (!data.codigoFabrica?.trim())
      throw new BadRequestException('El código de fábrica es obligatorio');

    const existing = await this.repo().findOne({
      where: { codigoFabrica: data.codigoFabrica.trim() },
    });
    if (existing)
      throw new BadRequestException(
        `Ya existe un producto con el código fábrica ${data.codigoFabrica}`,
      );

    const codigo = data.codigo?.trim() || null;
    if (codigo) {
      const dupCodigo = await this.repo().findOne({ where: { codigo } });
      if (dupCodigo)
        throw new BadRequestException(
          `Ya existe un producto con el código de barras ${codigo}`,
        );
    }

    const costo = Number(data.costo);
    if (!Number.isFinite(costo) || costo <= 0)
      throw new BadRequestException('El costo debe ser un número mayor a 0');
    const precio1 = data.precio1 != null ? Number(data.precio1) : null;
    const precio2 = data.precio2 != null ? Number(data.precio2) : null;
    const precioMayor =
      data.precioMayor != null ? Number(data.precioMayor) : null;
    if (precio1 !== null && (!Number.isFinite(precio1) || precio1 <= 0))
      throw new BadRequestException('El precio 1 debe ser un número mayor a 0');
    if (precio2 !== null && (!Number.isFinite(precio2) || precio2 <= 0))
      throw new BadRequestException('El precio 2 debe ser un número mayor a 0');
    if (
      precioMayor !== null &&
      (!Number.isFinite(precioMayor) || precioMayor <= 0)
    )
      throw new BadRequestException(
        'El precio mayorista debe ser un número mayor a 0',
      );
    if (precio1 !== null && precioMayor !== null && precioMayor > precio1)
      throw new BadRequestException(
        'El precio mayorista no puede superar al precio de mostrador',
      );

    const stockMinimo = Number(data.stockMinimo) || 1;
    if (stockMinimo < 0)
      throw new BadRequestException('El stock mínimo no puede ser negativo');

    const semantica = validarSemantica({
      producto: data.producto ?? '',
      modelo: data.modelo ?? '',
      categoriaRepuesto: data.categoriaRepuesto,
      tipoDesgaste: data.tipoDesgaste,
      segmentoParque: data.segmentoParque,
    });
    if (
      (data.categoriaRepuesto?.trim() || data.tipoDesgaste?.trim()) &&
      !semantica.coherente
    ) {
      throw new BadRequestException(semantica.advertencias.join(' '));
    }

    const product = this.repo().create({
      producto: data.producto.trim(),
      fabricante: data.fabricante.trim(),
      empresaFabricante: data.empresaFabricante?.trim() || null,
      marca: data.marca.trim(),
      modelo: data.modelo.trim(),
      anio: data.anio?.trim() || null,
      detalle: data.detalle?.trim() || null,
      codigoOem: data.codigoOem?.trim() || null,
      codigoFabrica: data.codigoFabrica.trim(),
      codigo,
      imagen: data.imagen?.trim() || null,
      costo,
      precio1,
      precio2,
      precioMayor,
      stockMinimo,
      activo: true,
      categoriaRepuesto: semantica.categoriaUsada,
      tipoDesgaste: semantica.tipoDesgasteUsado,
      segmentoParque: semantica.segmentoUsado,
    });
    const saved = await this.repo().save(product);
    if (data.stock) {
      for (const [locId, cantidad] of Object.entries(data.stock)) {
        const qty = Number(cantidad);
        if (qty > 0) {
          await this.setStock(saved.id, Number(locId), qty);
        }
      }
    }
    return this.findOne(saved.id);
  }

  async update(id: number, data: Partial<Product>) {
    const product = await this.repo().findOne({ where: { id } });
    if (!product) throw new NotFoundException('Producto no encontrado');

    if (data.costo !== undefined) {
      const costo = Number(data.costo);
      if (!Number.isFinite(costo) || costo <= 0)
        throw new BadRequestException('El costo debe ser un número mayor a 0');
      product.costo = costo;
    }
    if (data.precio1 !== undefined) {
      if (data.precio1 === null) {
        product.precio1 = null;
      } else {
        const p = Number(data.precio1);
        if (!Number.isFinite(p) || p <= 0)
          throw new BadRequestException(
            'El precio 1 debe ser un número mayor a 0',
          );
        product.precio1 = p;
      }
    }
    if (data.precio2 !== undefined) {
      if (data.precio2 === null) {
        product.precio2 = null;
      } else {
        const p = Number(data.precio2);
        if (!Number.isFinite(p) || p <= 0)
          throw new BadRequestException(
            'El precio 2 debe ser un número mayor a 0',
          );
        product.precio2 = p;
      }
    }
    if (data.precioMayor !== undefined) {
      if (data.precioMayor === null) {
        product.precioMayor = null;
      } else {
        const p = Number(data.precioMayor);
        if (!Number.isFinite(p) || p <= 0)
          throw new BadRequestException(
            'El precio mayorista debe ser un número mayor a 0',
          );
        product.precioMayor = p;
      }
    }
    if (data.stockMinimo !== undefined) {
      const sm = Number(data.stockMinimo);
      if (isNaN(sm) || sm < 0)
        throw new BadRequestException('El stock mínimo no puede ser negativo');
      product.stockMinimo = sm;
    }
    if (data.codigo !== undefined) {
      const nuevo =
        typeof data.codigo === 'string' ? data.codigo.trim() || null : null;
      if (nuevo && nuevo !== product.codigo) {
        const dupCodigo = await this.repo().findOne({
          where: { codigo: nuevo },
        });
        if (dupCodigo)
          throw new BadRequestException(
            `Ya existe un producto con el código de barras ${nuevo}`,
          );
      }
      product.codigo = nuevo;
    }

    const textFields: Array<keyof Product> = [
      'producto',
      'fabricante',
      'empresaFabricante',
      'marca',
      'modelo',
      'anio',
      'detalle',
      'codigoOem',
      'codigoFabrica',
      'imagen',
    ];
    for (const field of textFields) {
      const val = data[field];
      if (val !== undefined) {
        const target = product as unknown as Record<string, unknown>;
        target[field] = typeof val === 'string' ? val.trim() || null : val;
      }
    }

    if (
      product.precio1 !== null &&
      product.precioMayor !== null &&
      product.precioMayor > product.precio1
    ) {
      throw new BadRequestException(
        'El precio mayorista no puede superar al precio de mostrador',
      );
    }

    const camposSemanticos =
      data.producto !== undefined ||
      data.modelo !== undefined ||
      data.categoriaRepuesto !== undefined ||
      data.tipoDesgaste !== undefined ||
      data.segmentoParque !== undefined;

    if (camposSemanticos) {
      const semantica = validarSemantica({
        producto: product.producto,
        modelo: product.modelo,
        categoriaRepuesto: data.categoriaRepuesto ?? product.categoriaRepuesto,
        tipoDesgaste: data.tipoDesgaste ?? product.tipoDesgaste,
        segmentoParque: data.segmentoParque ?? product.segmentoParque,
      });
      if (
        (data.categoriaRepuesto?.trim() || data.tipoDesgaste?.trim()) &&
        !semantica.coherente
      ) {
        throw new BadRequestException(semantica.advertencias.join(' '));
      }
      product.categoriaRepuesto = semantica.categoriaUsada;
      product.tipoDesgaste = semantica.tipoDesgasteUsado;
      product.segmentoParque = semantica.segmentoUsado;
    }

    const saved = await this.repo().save(product);
    return this.findOne(saved.id);
  }

  async remove(id: number) {
    const product = await this.repo().findOne({ where: { id } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    product.activo = false;
    await this.repo().save(product);
    return { ok: true };
  }

  async toggleActive(id: number) {
    const product = await this.repo().findOne({ where: { id } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    product.activo = !product.activo;
    await this.repo().save(product);
    return { id: product.id, activo: product.activo };
  }

  async setStock(productId: number, locationId: number, cantidad: number) {
    if (
      !Number.isFinite(cantidad) ||
      !Number.isInteger(cantidad) ||
      cantidad < 0
    )
      throw new BadRequestException(
        'La cantidad de stock debe ser un entero no negativo',
      );
    const product = await this.repo().findOne({ where: { id: productId } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    const location = await this.locRepo().findOne({
      where: { id: locationId },
    });
    if (!location) throw new BadRequestException('Ubicación inválida');
    const inv = await this.invRepo().findOne({
      where: { productId, locationId },
    });
    if (inv) {
      inv.cantidad = cantidad;
      return this.invRepo().save(inv);
    }
    const created = this.invRepo().create({ productId, locationId, cantidad });
    return this.invRepo().save(created);
  }

  async adjustStock(
    productId: number,
    locationId: number,
    delta: number,
    manager?: EntityManager,
    auditor?: { actorId: number; motivo?: string },
  ): Promise<Inventory> {
    if (!Number.isFinite(delta) || delta === 0) {
      throw new BadRequestException(
        'El delta debe ser un número distinto de cero',
      );
    }

    const repo = manager ? manager.getRepository(Inventory) : this.invRepo();
    let inv: Inventory | null;
    if (manager) {
      // Bloqueo de fila: dos ventas simultáneas no pueden vender el mismo stock.
      inv = await repo
        .createQueryBuilder('i')
        .setLock('pessimistic_write')
        .where('i.productId = :productId AND i.locationId = :locationId', {
          productId,
          locationId,
        })
        .getOne();
    } else {
      inv = await repo.findOne({ where: { productId, locationId } });
    }

    let guardado: Inventory;
    if (inv) {
      const newCantidad = inv.cantidad + delta;
      if (newCantidad < 0) {
        throw new BadRequestException(
          `Stock insuficiente. Stock actual: ${inv.cantidad}, intentando reducir: ${Math.abs(delta)}`,
        );
      }
      inv.cantidad = newCantidad;
      guardado = await repo.save(inv);
    } else if (delta < 0) {
      throw new BadRequestException(
        'No existe registro de inventario para este producto en esta ubicación',
      );
    } else {
      const created = repo.create({
        productId,
        locationId,
        cantidad: delta,
      });
      guardado = await repo.save(created);
    }

    if (auditor) {
      await this.registrarAuditoria(
        {
          actorId: auditor.actorId,
          accion: 'ajuste-stock',
          entidad: 'inventory',
          entidadId: guardado.id,
          antes: {
            productId,
            locationId,
            cantidad: guardado.cantidad - delta,
          },
          despues: { productId, locationId, cantidad: guardado.cantidad },
          motivo: auditor.motivo ?? null,
        },
        manager,
      );
    }
    return guardado;
  }

  async stockAt(
    productId: number,
    locationId: number,
    manager?: EntityManager,
  ): Promise<number> {
    const repo = manager ? manager.getRepository(Inventory) : this.invRepo();
    const inv = await repo.findOne({ where: { productId, locationId } });
    return inv ? inv.cantidad : 0;
  }

  /**
   * Precio de catálogo según el tipo de venta; el cliente ya no decide el
   * precio final (B-AUD-07).
   */
  precioCatalogo(product: Product, tipo: 'menor' | 'mayor'): number {
    const candidatos =
      tipo === 'mayor'
        ? [product.precioMayor, product.precio2, product.precio1]
        : [product.precio1, product.precio2, product.precioMayor];
    for (const valor of candidatos) {
      if (valor !== null && valor !== undefined && Number(valor) > 0) {
        return this.redondear2(Number(valor));
      }
    }
    return 0;
  }

  /**
   * Valida el precio que llega del cliente contra el catálogo y el costo.
   * Devuelve el precio seguro a persistir.
   */
  validarPrecioVenta(
    product: Product,
    tipo: 'menor' | 'mayor',
    precioSolicitado: number,
    rol: string,
    motivo?: string,
  ): number {
    const precio = Number(precioSolicitado);
    if (!Number.isFinite(precio) || precio <= 0) {
      throw new BadRequestException(
        `Precio inválido para el producto ${product.id}`,
      );
    }
    const catalogo = this.precioCatalogo(product, tipo);
    const costo = Number(product.costo) || 0;
    const minimo = this.redondear2(costo * MARGEN_MINIMO_VENTA);
    if (costo > 0 && precio < minimo) {
      throw new BadRequestException(
        `El precio ${precio} del producto ${product.id} está por debajo del costo + margen mínimo (${minimo}).`,
      );
    }
    if (rol !== 'admin' && catalogo > 0) {
      const delta = Math.abs(precio - catalogo) / catalogo;
      if (delta > TOLERANCIA_PRECIO_CLIENTE) {
        throw new BadRequestException(
          `El precio ${precio} se aparta más de ${TOLERANCIA_PRECIO_CLIENTE * 100}% del catálogo (${catalogo}).`,
        );
      }
    }
    if (rol === 'admin' && motivo !== undefined && !motivo.trim()) {
      throw new BadRequestException(
        'Un precio fuera de catálogo requiere motivo de auditoría.',
      );
    }
    return this.redondear2(precio);
  }

  async ajustarStockManual(
    productId: number,
    locationId: number,
    delta: number,
    actorId: number,
    motivo?: string,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const producto = await manager
        .getRepository(Product)
        .findOne({ where: { id: productId } });
      if (!producto) throw new NotFoundException('Producto no encontrado');
      return this.adjustStock(productId, locationId, delta, manager, {
        actorId,
        motivo,
      });
    });
  }

  async registrarAuditoria(
    data: {
      actorId: number;
      accion: string;
      entidad: string;
      entidadId?: number | null;
      antes?: Record<string, unknown> | null;
      despues?: Record<string, unknown> | null;
      motivo?: string | null;
    },
    manager?: EntityManager,
  ) {
    const repo = manager
      ? manager.getRepository(Auditoria)
      : this.dataSource.getRepository(Auditoria);
    const registro = repo.create({
      actorId: data.actorId,
      accion: data.accion,
      entidad: data.entidad,
      entidadId: data.entidadId ?? null,
      antes: data.antes ?? null,
      despues: data.despues ?? null,
      motivo: data.motivo ?? null,
    });
    return repo.save(registro);
  }

  private redondear2(n: number): number {
    return Math.round(n * 100) / 100;
  }

  async stockByLocationForProduct(
    productId: number,
  ): Promise<Record<number, number>> {
    const inv = await this.invRepo().find({ where: { productId } });
    const map: Record<number, number> = {};
    for (const i of inv) {
      map[i.locationId] = i.cantidad;
    }
    return map;
  }

  async uploadImage(id: number, file: Express.Multer.File): Promise<Product> {
    const product = await this.repo().findOne({ where: { id } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    if (!file) throw new BadRequestException('No se recibió ninguna imagen');
    try {
      await verificarImagenReal(file);
    } catch {
      throw new BadRequestException('El archivo no es una imagen válida');
    }

    const ext = path.extname(file.originalname) || '.png';
    const filename = `product-${id}-${Date.now()}${ext}`;

    console.log(
      `[Upload] Subiendo imagen: ${filename} (${file.size} bytes, ${file.mimetype}) al bucket "${this.bucket}"`,
    );

    const { data: uploadData, error: uploadError } = await this.supabase.storage
      .from(this.bucket)
      .upload(filename, file.buffer, {
        contentType: file.mimetype || `image/${ext.replace('.', '')}`,
        upsert: false,
      });

    if (uploadError) {
      console.error('[Upload] Error de Supabase al subir:', uploadError);
      throw new BadRequestException(
        `Error al subir imagen a Supabase: ${uploadError.message} (bucket: ${this.bucket})`,
      );
    }

    console.log('[Upload] Imagen subida exitosamente:', uploadData?.path);

    const { data: urlData } = this.supabase.storage
      .from(this.bucket)
      .getPublicUrl(filename);

    const publicUrl = urlData?.publicUrl || '';
    console.log('[Upload] URL pública generada:', publicUrl);

    product.imagen = publicUrl;
    try {
      product.imagenHash = await computeHash(file.buffer);
    } catch (hashErr) {
      console.warn('[Upload] No se pudo calcular hash perceptual:', hashErr);
    }
    return this.repo().save(product);
  }

  async searchByImage(file: Express.Multer.File, limit = 5) {
    if (!file) throw new BadRequestException('No se recibió ninguna imagen');
    try {
      await verificarImagenReal(file);
    } catch {
      throw new BadRequestException('El archivo no es una imagen válida');
    }
    let hash: string;
    try {
      hash = await computeHash(file.buffer);
    } catch {
      throw new BadRequestException(
        'No se pudo procesar la imagen para búsqueda',
      );
    }
    const products = await this.repo().find({ where: { activo: true } });
    const results = products
      .filter((p) => p.imagenHash)
      .map((p) => ({
        product: p,
        distancia: hammingDistance(hash, p.imagenHash!),
      }))
      .sort((a, b) => a.distancia - b.distancia)
      .slice(0, limit);
    const withStock = await this.attachStock(results.map((r) => r.product));
    const stockMap = new Map(withStock.map((p) => [p.id, p.stockTotal]));
    return results.map((r) => ({
      ...r.product,
      stockTotal: stockMap.get(r.product.id) ?? 0,
      similitud: Math.round((1 - r.distancia / 64) * 100),
    }));
  }
}
