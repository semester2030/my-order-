import { MigrationInterface, QueryRunner } from 'typeorm';
import { cartsUserIdUniqueExists, mergeDuplicateCartsSafely } from '../common/phase03-cart-merge';

export class Phase03CartOrderSafety1766900000000 implements MigrationInterface {
  name = 'Phase03CartOrderSafety1766900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "sale_unit" varchar(40)`);
    await queryRunner.query(`ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "sale_unit" varchar(40)`);
    await queryRunner.query(`ALTER TABLE "order_checkout_intents" ADD COLUMN IF NOT EXISTS "payload_hash" text`);
    await queryRunner.query(`ALTER TABLE "order_checkout_intents" ALTER COLUMN "payload_hash" TYPE text`);

    if (!(await cartsUserIdUniqueExists(queryRunner))) {
      await mergeDuplicateCartsSafely(queryRunner);
      await queryRunner.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS "carts_user_id_unique" ON "carts" ("user_id")
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "carts_user_id_unique"`);
    await queryRunner.query(`ALTER TABLE "order_checkout_intents" DROP COLUMN IF EXISTS "payload_hash"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN IF EXISTS "sale_unit"`);
    await queryRunner.query(`ALTER TABLE "cart_items" DROP COLUMN IF EXISTS "sale_unit"`);
  }
}
