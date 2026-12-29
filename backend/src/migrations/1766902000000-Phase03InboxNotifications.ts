import { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase03InboxNotifications1766902000000 implements MigrationInterface {
  name = 'Phase03InboxNotifications1766902000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inbox_notifications" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "request_id" uuid,
        "kind" varchar(40) NOT NULL DEFAULT 'booking',
        "quote_version" int,
        "dedupe_key" varchar(180) NOT NULL,
        "title" varchar NOT NULL,
        "body" text NOT NULL,
        "destination" varchar(240) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "inbox_notifications_user_dedupe" UNIQUE ("user_id", "dedupe_key")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "inbox_notifications"`);
  }
}
