import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Proveedor } from './proveedor.entity';
import { FacturaItem } from './factura-item.entity';
import { numericTransformer } from '../common/numeric-transformer';

@Entity('facturas')
export class Factura {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  proveedorId: number;

  @ManyToOne(() => Proveedor)
  @JoinColumn({ name: 'proveedorId' })
  proveedor: Proveedor;

  @Column()
  numero: string;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 4,
    default: 1,
    transformer: numericTransformer,
  })
  tipoCambio: number;

  @Column({
    type: 'numeric',
    precision: 7,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  porcentaje: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  monto: number;

  @Column({ type: 'text', nullable: true })
  archivo: string | null;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  fecha: Date;

  @OneToMany(() => FacturaItem, (item) => item.factura)
  items: FacturaItem[];
}
