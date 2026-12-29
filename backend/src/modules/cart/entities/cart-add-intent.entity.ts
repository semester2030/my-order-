import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

@Entity('cart_add_intents')
@Unique(['userId', 'idempotencyKey'])
export class CartAddIntent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @Column({ name: 'idempotency_key' })
  idempotencyKey: string;

  @Column({ name: 'menu_item_id' })
  menuItemId: string;

  @Column({ default: 1 })
  quantity: number;

  @Column({ default: 'cart.add' })
  operation: string;

  @Column({ name: 'options_hash', type: 'varchar', length: 80, nullable: true })
  optionsHash: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
