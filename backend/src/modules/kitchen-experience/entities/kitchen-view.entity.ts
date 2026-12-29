import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('kitchen_views')
export class KitchenView {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'event_id', unique: true })
  eventId: string;

  @Column({ name: 'vendor_id' })
  vendorId: string;

  @Column({ name: 'target_type' })
  targetType: 'kitchen' | 'offer' | 'clip';

  @Column({ name: 'target_id' })
  targetId: string;

  @Column({ name: 'user_id', nullable: true })
  userId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
