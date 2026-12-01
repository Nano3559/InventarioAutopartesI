import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Location } from './location.entity';
import { User } from './user.entity';
import { Cliente } from './cliente.entity';
import { SaleItem } from './sale-item.entity';
import { Payment } from './payment.entity';
import { numericTransformer } from '../common/numeric-transformer';

export type TipoVenta = 'menor' | 'mayor';

@Entity('sales')
export class Sale {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  codigo: string;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  fecha: Date;

  @Column({ type: 'varchar', default: 'menor' })
  tipo: TipoVenta;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: numericTransformer,
  })
  total: number;

  @Column({ default: false })
  requiereFactura: boolean;

  @Column({ type: 'varchar', nullable: true })
  lugarEntrega: string | null;

  @Column({ type: 'varchar', nullable: true })
  paraQuien: string | null;

  @Column()
  locationId: number;

  @ManyToOne(() => Location)
  @JoinColumn({ name: 'locationId' })
  location: Location;

  @Column()
  usuarioId: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'usuarioId' })
  usuario: User;

  @Column({ type: 'int', nullable: true })
  clienteId: number | null;

  @ManyToOne(() => Cliente, { nullable: true })
  @JoinColumn({ name: 'clienteId' })
  cliente: Cliente | null;

  @OneToMany(() => SaleItem, (s) => s.sale, { cascade: true })
  items: SaleItem[];

  @OneToMany(() => Payment, (p) => p.sale, { cascade: true })
  pagos: Payment[];
}
