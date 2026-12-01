import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
} from 'typeorm';

/**
 * Registro inmutable de ajustes sensibles (stock, precios, marcajes manuales).
 * Ver B-AUD-06 / AUD3-SEG-042, 043 y 044.
 */
@Entity('auditoria')
export class Auditoria {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  actorId: number;

  @Column({ type: 'varchar', length: 60 })
  accion: string;

  @Column({ type: 'varchar', length: 40 })
  entidad: string;

  @Column({ type: 'int', nullable: true })
  entidadId: number | null;

  @Column({ type: 'jsonb', nullable: true })
  antes: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  despues: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  motivo: string | null;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt: Date;
}
