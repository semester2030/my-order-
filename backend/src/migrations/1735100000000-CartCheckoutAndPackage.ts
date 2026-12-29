import { MigrationInterface, QueryRunner } from 'typeorm';

export class CartCheckoutAndPackage1735100000000 implements MigrationInterface {
  name = 'CartCheckoutAndPackage1735100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cart_add_intents" ADD COLUMN IF NOT EXISTS "quantity" integer NOT NULL DEFAULT 1`);
    await queryRunner.query(`ALTER TABLE "cart_add_intents" ADD COLUMN IF NOT EXISTS "operation" varchar NOT NULL DEFAULT 'cart.add'`);
    await queryRunner.query(`ALTER TABLE "cart_add_intents" ADD COLUMN IF NOT EXISTS "options_hash" varchar(80)`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "order_checkout_intents" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "idempotency_key" varchar NOT NULL,
        "order_id" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "order_checkout_intents_user_key" UNIQUE ("user_id", "idempotency_key")
      )
    `);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "offer_id" uuid`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "offer_title" varchar`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "offer_unit" varchar`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "offer_terms" text`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "private_event_requests" DROP COLUMN IF EXISTS "offer_terms"`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" DROP COLUMN IF EXISTS "offer_unit"`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" DROP COLUMN IF EXISTS "offer_title"`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" DROP COLUMN IF EXISTS "offer_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "order_checkout_intents"`);
  }
}
