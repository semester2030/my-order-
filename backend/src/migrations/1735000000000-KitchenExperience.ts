import { MigrationInterface, QueryRunner } from 'typeorm';

export class KitchenExperience1735000000000 implements MigrationInterface {
  name = 'KitchenExperience1735000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "kitchen_slug" varchar(80)`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "vendors_kitchen_slug_uidx" ON "vendors" ("kitchen_slug") WHERE "kitchen_slug" IS NOT NULL`);
    await queryRunner.query(`ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "offer_kind" varchar(24)`);
    await queryRunner.query(`ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "sale_unit" varchar(40)`);
    await queryRunner.query(`ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "circle_key" varchar(40)`);
    await queryRunner.query(`ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "sort_order" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "ingredients" text`);
    await queryRunner.query(`ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "gallery_images" jsonb`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "kitchen_circles" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "vendor_id" uuid NOT NULL,
        "key" varchar NOT NULL,
        "name_ar" varchar NOT NULL,
        "sort_order" integer NOT NULL DEFAULT 0,
        "published" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "kitchen_circles_vendor_key" UNIQUE ("vendor_id", "key")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "kitchen_likes" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "vendor_id" uuid NOT NULL,
        "target_type" varchar NOT NULL,
        "target_id" varchar NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "kitchen_likes_user_target" UNIQUE ("user_id", "target_type", "target_id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "kitchen_views" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "event_id" varchar NOT NULL UNIQUE,
        "vendor_id" uuid NOT NULL,
        "target_type" varchar NOT NULL,
        "target_id" varchar NOT NULL,
        "user_id" uuid,
        "created_at" TIMESTAMP NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "cart_add_intents" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "idempotency_key" varchar NOT NULL,
        "menu_item_id" uuid NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "cart_add_intents_user_key" UNIQUE ("user_id", "idempotency_key")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "cart_add_intents"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "kitchen_views"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "kitchen_likes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "kitchen_circles"`);
  }
}
