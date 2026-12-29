import { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase01R5Upgrade1766553600000 implements MigrationInterface {
  name = 'Phase01R5Upgrade1766553600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "event_buffet_admin_actor_id" varchar`);
    await queryRunner.query(`ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "event_buffet_admin_actor_name" varchar`);
    await queryRunner.query(`ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "event_buffet_admin_at" TIMESTAMP`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" ADD COLUMN IF NOT EXISTS "quote_version" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "event_offers" ADD COLUMN IF NOT EXISTS "image" varchar`);
    await queryRunner.query(`ALTER TABLE "event_offers" ADD COLUMN IF NOT EXISTS "gallery_images" jsonb`);
    await queryRunner.query(`ALTER TABLE "event_offers" ADD COLUMN IF NOT EXISTS "clip_playback_url" varchar`);
    await queryRunner.query(`ALTER TABLE "event_offers" ADD COLUMN IF NOT EXISTS "clip_thumbnail_url" varchar`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "fcm_token" varchar`);
    await queryRunner.query(`ALTER TABLE "vendor_staff" ADD COLUMN IF NOT EXISTS "fcm_token" varchar`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "vendor_staff" DROP COLUMN IF EXISTS "fcm_token"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "fcm_token"`);
    await queryRunner.query(`ALTER TABLE "event_offers" DROP COLUMN IF EXISTS "clip_thumbnail_url"`);
    await queryRunner.query(`ALTER TABLE "event_offers" DROP COLUMN IF EXISTS "clip_playback_url"`);
    await queryRunner.query(`ALTER TABLE "event_offers" DROP COLUMN IF EXISTS "gallery_images"`);
    await queryRunner.query(`ALTER TABLE "event_offers" DROP COLUMN IF EXISTS "image"`);
    await queryRunner.query(`ALTER TABLE "private_event_requests" DROP COLUMN IF EXISTS "quote_version"`);
    await queryRunner.query(`ALTER TABLE "vendors" DROP COLUMN IF EXISTS "event_buffet_admin_at"`);
    await queryRunner.query(`ALTER TABLE "vendors" DROP COLUMN IF EXISTS "event_buffet_admin_actor_name"`);
    await queryRunner.query(`ALTER TABLE "vendors" DROP COLUMN IF EXISTS "event_buffet_admin_actor_id"`);
  }
}
