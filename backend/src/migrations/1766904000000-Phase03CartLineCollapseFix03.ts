import { MigrationInterface, QueryRunner } from 'typeorm';
import { cartsUserIdUniqueExists, mergeDuplicateCartsSafely } from '../common/phase03-cart-merge';

/**
 * يجمع الأسطر المتطابقة بما فيها تكرار الصنف داخل السلة المحتفظ بها.
 * البيئة التي عليها الفهرس الفريد تُعالَج بجمع أسطر السلة الواحدة دون دمج سلال محذوفة سابقًا.
 * لا يستعيد أسطرًا حُذفت سابقًا إلا من نسخة احتياطية.
 */
export class Phase03CartLineCollapseFix031766904000000 implements MigrationInterface {
  name = 'Phase03CartLineCollapseFix031766904000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "sale_unit" varchar(40)`);
    await mergeDuplicateCartsSafely(queryRunner);
    if (!(await cartsUserIdUniqueExists(queryRunner))) {
      await queryRunner.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS "carts_user_id_unique" ON "carts" ("user_id")
      `);
    }
  }

  public async down(): Promise<void> {
    // التراجع لا يعيد الأسطر أو السلال المدموجة.
  }
}
