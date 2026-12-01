import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Location } from './location.entity';

/**
 * Sesión de terminal (kiosco/Tiqueador). Reemplaza el uso de un token de
 * administrador completo en la tablet: tiene rol limitado, sede fija y
 * revocación independiente (AUD3-SEG-024 / B-AUD-03).
 */
@Entity('terminal_sessions')
export class TerminalSession {
  @PrimaryGeneratedColumn()
  id: number;

  /** Sede fija del kiosco; el token no puede cambiarla. */
  @Column({ type: 'int' })
  locationId: number;

  @ManyToOne(() => Location, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'locationId' })
  location: Location;

  /** Administrador que emitió la sesión. */
  @Column({ type: 'int' })
  creadoPorId: number;

  @Column({ type: 'boolean', default: true })
  activo: boolean;

  @Column({ type: 'varchar', nullable: true })
  etiqueta: string | null;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  revokedAt: Date | null;
}
