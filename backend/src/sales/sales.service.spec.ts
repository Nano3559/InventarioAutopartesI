import { DataSource } from 'typeorm';
import { getMetadataArgsStorage } from 'typeorm';
import { SalesService } from './sales.service';
import { ProductsService } from '../products/products.service';
import { LocationsService } from '../locations/locations.service';
import { User } from '../entities/user.entity';

describe('SalesService — B-AUD-02 & M-AUD-01', () => {
  it('User entity oculta password, embedding y facePhoto con select: false', () => {
    const columns = getMetadataArgsStorage().columns.filter(
      (c) => c.target === User,
    );
    const byName = new Map(columns.map((c) => [c.propertyName, c.options]));

    expect(byName.get('password')?.select).toBe(false);
    expect(byName.get('embedding')?.select).toBe(false);
    expect(byName.get('facePhoto')?.select).toBe(false);
  });

  it('findAll y findOne seleccionan solo columnas públicas del usuario', async () => {
    const addSelect = jest.fn().mockReturnThis();
    const leftJoin = jest.fn().mockReturnThis();
    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoin,
      addSelect,
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
      getOne: jest.fn().mockResolvedValue({ id: 1 }),
    };
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource;

    const service = new SalesService(
      dataSource,
      {} as ProductsService,
      {} as LocationsService,
    );

    await service.findAll({});
    await service.findOne(1);

    expect(leftJoin).toHaveBeenCalledWith('s.usuario', 'usuario');
    expect(addSelect).toHaveBeenCalledWith([
      'usuario.id',
      'usuario.nombre',
      'usuario.apellido',
      'usuario.email',
      'usuario.rol',
    ]);
    const selectedCols = addSelect.mock.calls.flat(2);
    expect(selectedCols).not.toContain('usuario.password');
    expect(selectedCols).not.toContain('usuario.embedding');
    expect(selectedCols).not.toContain('usuario.facePhoto');
  });

  it('notaVenta escapa payloads HTML en cliente, observaciones y producto', async () => {
    const saleMock = {
      id: 42,
      codigo: 'V-042<script>',
      fecha: '2026-12-01T10:00:00.000Z',
      total: 150,
      requiereFactura: true,
      lugarEntrega: '<img src=x onerror=alert(1)>',
      paraQuien: 'Juan "Admin" & Cía',
      location: { nombre: 'Tienda <b>Central</b>' },
      usuario: { nombre: 'Marco <script>x</script>' },
      cliente: {
        nombre: '<script>alert("xss")</script>',
        ciNit: '1234567<tag>',
        celular: '70000000',
      },
      items: [
        {
          cantidad: 1,
          precio: 150,
          subtotal: 150,
          product: {
            producto: 'Radiador <script>bad()</script>',
            marca: 'Toyota',
            modelo: 'Hilux',
          },
        },
      ],
      pagos: [{ metodo: 'efectivo<b>', monto: 150 }],
    };

    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(saleMock),
    };
    const dataSource = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    } as unknown as DataSource;

    const service = new SalesService(
      dataSource,
      {} as ProductsService,
      {} as LocationsService,
    );

    const html = await service.notaVenta(42);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;',
    );
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('Juan &quot;Admin&quot; &amp; Cía');
  });
});
