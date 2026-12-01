import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Location } from './location.entity';
import type { UserRole } from '../common/constants';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  nombre: string;

  @Column({ unique: true })
  email: string;

  @Column({ select: false })
  password: string;

  @Column({ type: 'varchar' })
  rol: UserRole;

  @ManyToOne(() => Location, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'tiendaId' })
  tienda: Location | null;

  @Column({ type: 'int', nullable: true })
  tiendaId: number | null;

  /** Apellido del personal. Nullable: los usuarios previos al Hito 3 solo tienen `nombre`. */
  @Column({ type: 'varchar', nullable: true })
  apellido: string | null;

  /** Vector de identidad facial (512 floats normalizados). Lo produce `FaceService` in-process; null = sin rostro registrado. */
  @Column({ type: 'jsonb', nullable: true, select: false })
  embedding: number[] | null;

  /** Ruta del objeto de la foto de referencia en el bucket privado `faces` (`user-<id>.jpg`), no una URL: las firmadas expiran. */
  @Column({ type: 'text', nullable: true, select: false })
  facePhoto: string | null;

  @Column({ type: 'timestamp', nullable: true })
  faceRegisteredAt: Date | null;

  /**
   * Versión de consentimiento biométrico aceptada (B-AUD-04). Se guarda la
   * versión del texto y la fecha para poder demostrar el consentimiento
   * informado exigido por la Ley 26935.
   */
  @Column({ type: 'varchar', nullable: true })
  faceConsentVersion: string | null;

  @Column({ type: 'timestamp', nullable: true })
  faceConsentAt: Date | null;

  @Column({ type: 'boolean', default: true })
  activo: boolean;

  /**
   * Se incrementa para revocar todos los JWT vigentes del usuario
   * (cambio de contraseña/rol/baja). Ver `JwtStrategy` (AUD3-SEG-007).
   */
  @Column({ type: 'int', default: 0 })
  tokenVersion: number;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;
}
