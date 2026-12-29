import { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase01BookingIdempotencyIndex1766643600000 implements MigrationInterface {
  name = 'Phase01BookingIdempotencyIndex1766643600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM private_event_booking_events
      WHERE request_id::text IN (
        SELECT newer.id::text
        FROM private_event_requests newer
        JOIN private_event_requests older
          ON older.user_id = newer.user_id
         AND older.idempotency_key = newer.idempotency_key
         AND older.created_at < newer.created_at
        WHERE newer.idempotency_key IS NOT NULL
          AND newer.payment_declared_at IS NULL
          AND newer.payment_verified_at IS NULL
      )
    `);
    await queryRunner.query(`
      DELETE FROM private_event_requests newer
      USING private_event_requests older
      WHERE newer.user_id = older.user_id
        AND newer.idempotency_key = older.idempotency_key
        AND newer.idempotency_key IS NOT NULL
        AND older.created_at < newer.created_at
        AND newer.payment_declared_at IS NULL
        AND newer.payment_verified_at IS NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "private_event_requests_user_idem_uidx"
      ON "private_event_requests" ("user_id", "idempotency_key")
      WHERE "idempotency_key" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "private_event_requests_user_idem_uidx"`);
  }
}
