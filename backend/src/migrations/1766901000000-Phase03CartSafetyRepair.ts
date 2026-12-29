import { MigrationInterface, QueryRunner } from 'typeorm';
import { cartsUserIdUniqueExists, mergeDuplicateCartsSafely } from '../common/phase03-cart-merge';

/**
 * للبيئات التي طُبّق عليها ترحيل المرحلة الثالثة السابق.
 * لا يستعيد أسطرًا حُذفت سابقًا إلا من نسخة احتياطية.
 */
export class Phase03CartSafetyRepair1766901000000 implements MigrationInterface {
  name = 'Phase03CartSafetyRepair1766901000000';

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
    await queryRunner.query(`ALTER TABLE "order_checkout_intents" ALTER COLUMN "payload_hash" TYPE varchar(120)`);
  }
}
