import { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase01R5LegacyQuoteRepair1766640000000 implements MigrationInterface {
  name = 'Phase01R5LegacyQuoteRepair1766640000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "private_event_requests"
      SET "price_mode" = 'quote', "next_actor" = 'vendor'
      WHERE "status" = 'accepted'
        AND "quoted_amount" IS NULL
        AND "offer_id" IS NULL
        AND ("price_mode" IS NULL OR "price_mode" = '')
    `);
  }

  public async down(): Promise<void> {
    // إصلاح سجلات مطابقة فقط؛ لا يُعاد كتابة الحالة القديمة.
  }
}
