import { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase02EventOfferSort1766700000000 implements MigrationInterface {
  name = 'Phase02EventOfferSort1766700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "event_offers" ADD COLUMN IF NOT EXISTS "sort_order" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "event_offers" DROP COLUMN IF EXISTS "sort_order"`);
  }
}
