import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Devolucion } from '../entities/devolucion.entity';
import { Product } from '../entities/product.entity';
import { Sale } from '../entities/sale.entity';
import { SaleItem } from '../entities/sale-item.entity';
import { Payment } from '../entities/payment.entity';
import { ProductsService } from '../products/products.service';
import { LocationsService } from '../locations/locations.service';
import { AuthUser } from '../auth/current-user.decorator';

@Injectable()
export class DevolucionesService {
  constructor(
    @InjectDataSource() private dataSource: DataSource,
    private productsService: ProductsService,
    private locationsService: LocationsService,
  ) {}

  private repo() {
    return this.dataSource.getRepository(Devolucion);
  }

  private saleRepo() {
    return this.dataSource.getRepository(Sale);
  }

  private saleItemRepo() {
    return this.dataSource.getRepository(SaleItem);
  }

  async findAll(user?: AuthUser) {
    const qb = this.repo()
      .createQueryBuilder('d')
      .leftJoinAndSelect('d.product', 'product')
      .leftJoinAndSelect('d.location', 'location')
      .leftJoin('d.usuario', 'usuario')
      .addSelect([
        'usuario.id',
        'usuario.nombre',
        'usuario.apellido',
        'usuario.email',
        'usuario.rol',
      ])
      .leftJoinAndSelect('d.venta', 'venta')
      .orderBy('d.id', 'DESC');
    if (user?.rol === 'tienda' && user.tiendaId) {
      qb.where('d.locationId = :tiendaId', { tiendaId: user.tiendaId });
    }
    return qb.getMany();
  }

  async findSales(search?: string, user?: AuthUser) {
    const qb = this.saleRepo()
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.cliente', 'cliente')
      .leftJoinAndSelect('s.items', 'items')
      .leftJoinAndSelect('s.location', 'location')
      .orderBy('s.fecha', 'DESC');

    if (search) {
      const s = `%${search}%`;
      qb.andWhere(
        '(s.codigo LIKE :s OR cliente.nombre LIKE :s OR cliente.ciNit LIKE :s)',
        { s },
      );
    }
    if (user?.rol === 'tienda' && user.tiendaId) {
      qb.andWhere('s.locationId = :tiendaId', { tiendaId: user.tiendaId });
    }

    const sales = await qb.getMany();
    return sales.map((sale) => ({
      id: sale.id,
      codigo: sale.codigo,
      fecha: sale.fecha,
      tipo: sale.tipo,
      total: sale.total,
      cliente: sale.cliente
        ? {
            id: sale.cliente.id,
            nombre: sale.cliente.nombre,
            ciNit: sale.cliente.ciNit,
          }
        : null,
      ubicacion: sale.location?.nombre || null,
      items: sale.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        cantidad: item.cantidad,
        precio: item.precio,
        subtotal: item.subtotal,
      })),
    }));
  }

  async create(
    input: {
      productId: number;
      motivo: string;
      cantidad: number;
      monto: number;
      metodo: string;
      locationId?: number;
      ventaId?: number;
      saleItemId?: number;
    },
    user: AuthUser,
  ) {
    const product = await this.dataSource
      .getRepository(Product)
      .findOne({ where: { id: input.productId } });
    if (!product) throw new NotFoundException('Producto no encontrado');
    if (
      !Number.isFinite(input.cantidad) ||
      !Number.isInteger(input.cantidad) ||
      input.cantidad <= 0 ||
      !Number.isFinite(input.monto) ||
      input.monto <= 0
    ) {
      throw new BadRequestException(
        'Cantidad debe ser entera y monto debe ser mayor a 0',
      );
    }

    const locationId = input.locationId ?? user.tiendaId ?? 1;
    const location = await this.locationsService.findOne(locationId);
    if (!location) throw new BadRequestException('Ubicación inválida');
    if (user.rol === 'tienda' && user.tiendaId !== locationId) {
      throw new BadRequestException(
        'La tienda no puede registrar devoluciones en otra ubicación',
      );
    }

    const excepcionAdmin = user.rol === 'admin' && !!input.motivo?.trim();
    // AUD3-SEG-013: reembolso sin venta/ítem solo como excepción auditada.
    if ((!input.ventaId || !input.saleItemId) && !excepcionAdmin) {
      throw new BadRequestException(
        'Una devolución con reembolso debe indicar ventaId y saleItemId. Solo un admin puede usar la excepción con motivo.',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const devRepo = manager.getRepository(Devolucion);

      let saleItem: SaleItem | null = null;
      if (input.ventaId && input.saleItemId) {
        const saleRepo = manager.getRepository(Sale);
        const sale = await saleRepo.findOne({
          where: { id: input.ventaId },
          relations: { items: true, pagos: true },
        });
        if (!sale) throw new NotFoundException('Venta no encontrada');
        if (sale.locationId !== locationId) {
          throw new BadRequestException(
            'La ubicación de la devolución no coincide con la venta',
          );
        }

        saleItem = await manager.getRepository(SaleItem).findOne({
          where: { id: input.saleItemId, saleId: input.ventaId },
        });
        if (!saleItem) {
          throw new NotFoundException('El producto no pertenece a esta venta');
        }
        if (saleItem.productId !== input.productId) {
          throw new BadRequestException(
            'El producto no coincide con el ítem de la venta',
          );
        }

        const previas = await devRepo
          .createQueryBuilder('d')
          .select('COALESCE(SUM(d.cantidad), 0)', 'cantidad')
          .where('d.saleItemId = :saleItemId', {
            saleItemId: input.saleItemId,
          })
          .getRawOne<{ cantidad: string }>();
        const yaDevuelto = Number(previas?.cantidad ?? 0);
        if (yaDevuelto + input.cantidad > saleItem.cantidad) {
          throw new BadRequestException(
            `La devolución acumulada (${yaDevuelto + input.cantidad}) excede lo vendido (${saleItem.cantidad}).`,
          );
        }

        const maximo = this.redondear2(
          Number(saleItem.precio) * input.cantidad,
        );
        if (input.monto > maximo + 0.01) {
          throw new BadRequestException(
            `El monto a devolver (Bs ${input.monto}) excede el máximo del ítem (Bs ${maximo}).`,
          );
        }

        const metodos = new Set(
          (sale.pagos ?? []).map((p: Payment) => p.metodo),
        );
        if (metodos.size > 0 && !metodos.has(input.metodo) && !excepcionAdmin) {
          throw new BadRequestException(
            `El método de devolución "${input.metodo}" no coincide con los pagos de la venta.`,
          );
        }
      }

      const dev = devRepo.create({
        productId: input.productId,
        motivo: input.motivo,
        cantidad: input.cantidad,
        monto: input.monto,
        metodo: input.metodo,
        locationId,
        usuarioId: user.id,
        ventaId: input.ventaId ?? null,
        saleItemId: input.saleItemId ?? null,
      });
      const saved = await devRepo.save(dev);

      await this.productsService.adjustStock(
        input.productId,
        locationId,
        input.cantidad,
        manager,
      );

      if (!input.ventaId || !input.saleItemId) {
        await this.productsService.registrarAuditoria(
          {
            actorId: user.id,
            accion: 'devolucion-sin-venta',
            entidad: 'devolucion',
            entidadId: saved.id,
            despues: {
              productId: input.productId,
              cantidad: input.cantidad,
              monto: input.monto,
            },
            motivo: input.motivo,
          },
          manager,
        );
      }

      return saved;
    });
  }

  private redondear2(n: number): number {
    return Math.round(n * 100) / 100;
  }
}
