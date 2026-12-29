import { MigrationInterface, QueryRunner } from 'typeorm';

/** ترحيل إضافي: مفتاح محاولة حجز الشيف، ومسودة البرومو. لا يعيد كتابة السجلات القديمة. */
export class R1BookingAttemptAndPromoDraft1767000000000 implements MigrationInterface {
  name = 'R1BookingAttemptAndPromoDraft1767000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "event_requests" ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(80)`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "event_requests_user_idem_uidx"
      ON "event_requests" ("user_id", "idempotency_key")
      WHERE "idempotency_key" IS NOT NULL
    `);
    await queryRunner.query(`ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "promo_pending" boolean NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "event_requests_user_idem_uidx"`);
    await queryRunner.query(`ALTER TABLE "event_requests" DROP COLUMN IF EXISTS "idempotency_key"`);
    await queryRunner.query(`ALTER TABLE "menu_items" DROP COLUMN IF EXISTS "promo_pending"`);
  }
}
