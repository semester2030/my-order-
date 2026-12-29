import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity('inbox_notifications')
@Unique(['userId', 'dedupeKey'])
export class InboxNotification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @Column({ name: 'request_id', type: 'uuid', nullable: true })
  requestId: string | null;

  @Column({ type: 'varchar', length: 40, default: 'booking' })
  kind: string;

  @Column({ name: 'quote_version', type: 'int', nullable: true })
  quoteVersion: number | null;

  @Column({ name: 'dedupe_key', type: 'varchar', length: 180 })
  dedupeKey: string;

  @Column()
  title: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'varchar', length: 240 })
  destination: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
