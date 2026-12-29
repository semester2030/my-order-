import { MigrationInterface, QueryRunner } from 'typeorm';

export class HomeKitchenBuffet1735200000000 implements MigrationInterface {
  name = 'HomeKitchenBuffet1735200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "offers_event_buffet" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "event_buffet_admin_suspended" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "event_buffet_admin_reason" text`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "price_mode" varchar(16)`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "quoted_amount" numeric(10,2)`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(80)`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "payment_declared_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "payment_verified_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "ready_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "handed_over_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "next_actor" varchar(24)`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "private_event_requests_user_idem_uidx" ON "private_event_requests" ("user_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "private_event_booking_events" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "request_id" uuid NOT NULL,
        "actor_type" varchar NOT NULL,
        "actor_id" varchar,
        "action" varchar NOT NULL,
        "from_status" varchar,
        "to_status" varchar,
        "note" text,
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "private_event_booking_events"`);
  }
}
