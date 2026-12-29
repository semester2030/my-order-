import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * مقدم خدمة متعدد الفئات: صلاحية مربوطة بمعرّف المستخدم، ومساحة داخلية لكل فئة
 * تحمل الاسم الظاهر نفسه. تفرّد الاسم يبقى قائمًا لكل المطابخ العادية.
 */
export class MultiCategoryProvider1767100000000 implements MigrationInterface {
  name = 'MultiCategoryProvider1767100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "vendors" ADD COLUMN IF NOT EXISTS "category_scope_parent_id" uuid REFERENCES "vendors"("id") ON DELETE RESTRICT`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "vendors_primary_name_uidx" ON "vendors" ("name") WHERE "category_scope_parent_id" IS NULL`);
    await q.query(`
      DO $$
      DECLARE c record;
      BEGIN
        FOR c IN
          SELECT con.conname FROM pg_constraint con
          JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
          WHERE con.conrelid = 'vendors'::regclass AND con.contype = 'u'
            AND array_length(con.conkey, 1) = 1 AND a.attname = 'name'
        LOOP
          EXECUTE format('ALTER TABLE "vendors" DROP CONSTRAINT %I', c.conname);
        END LOOP;
      END $$;
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "multi_category_grants" (
        "user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE RESTRICT,
        "primary_vendor_id" uuid UNIQUE REFERENCES "vendors"("id") ON DELETE RESTRICT,
        "display_name" varchar(120) NOT NULL,
        "status" varchar(16) NOT NULL CHECK ("status" IN ('designated', 'active', 'revoked')),
        "claim_verified_at" timestamptz,
        "granted_by" varchar NOT NULL,
        "reason" text,
        "granted_at" timestamptz NOT NULL DEFAULT now(),
        "activated_at" timestamptz,
        "revoked_at" timestamptz
      )
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "multi_category_kitchens" (
        "vendor_id" uuid PRIMARY KEY REFERENCES "vendors"("id") ON DELETE RESTRICT,
        "user_id" uuid NOT NULL REFERENCES "multi_category_grants"("user_id") ON DELETE RESTRICT,
        "category" varchar(32) NOT NULL CHECK ("category" IN ('home_cooking', 'popular_cooking', 'grilling', 'private_events')),
        "suspended_with_primary" boolean NOT NULL DEFAULT false,
        UNIQUE ("user_id", "category")
      )
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    const rows = await q.query(`SELECT 1 FROM "vendors" WHERE "category_scope_parent_id" IS NOT NULL LIMIT 1`);
    if (rows.length) throw new Error('Cannot revert while category kitchens exist');
    await q.query(`DROP TABLE IF EXISTS "multi_category_kitchens"`);
    await q.query(`DROP TABLE IF EXISTS "multi_category_grants"`);
    await q.query(`ALTER TABLE "vendors" ADD CONSTRAINT "UQ_vendors_name" UNIQUE ("name")`);
    await q.query(`DROP INDEX IF EXISTS "vendors_primary_name_uidx"`);
    await q.query(`ALTER TABLE "vendors" DROP COLUMN IF EXISTS "category_scope_parent_id"`);
  }
}
