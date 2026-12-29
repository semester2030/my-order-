import { MigrationInterface, QueryRunner } from 'typeorm';
import { cartsUserIdUniqueExists, mergeDuplicateCartsSafely } from '../common/phase03-cart-merge';

/**
 * للبيئات التي لم تُغلق فهرس السلة الفريد بعد.
 * لا يستعيد أسطرًا حُذفت سابقًا إلا من نسخة احتياطية.
 */
export class Phase03CartMergeFix021766903000000 implements MigrationInterface {
  name = 'Phase03CartMergeFix021766903000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "sale_unit" varchar(40)`);
    if (!(await cartsUserIdUniqueExists(queryRunner))) {
      await mergeDuplicateCartsSafely(queryRunner);
      await queryRunner.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS "carts_user_id_unique" ON "carts" ("user_id")
      `);
    }
  }

  public async down(): Promise<void> {
    // الفهرس الفريد يبقى؛ التراجع لا يعيد السلال المدموجة.
  }
}
