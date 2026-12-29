import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity('order_checkout_intents')
@Unique(['userId', 'idempotencyKey'])
export class OrderCheckoutIntent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @Column({ name: 'idempotency_key' })
  idempotencyKey: string;

  @Column({ name: 'order_id', type: 'uuid', nullable: true })
  orderId: string | null;

  @Column({ name: 'payload_hash', type: 'text', nullable: true })
  payloadHash: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
