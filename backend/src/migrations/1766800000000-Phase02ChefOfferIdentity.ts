import { MigrationInterface, QueryRunner } from 'typeorm';

export class Phase02ChefOfferIdentity1766800000000 implements MigrationInterface {
  name = 'Phase02ChefOfferIdentity1766800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "event_requests" ADD COLUMN IF NOT EXISTS "offer_id" uuid`);
    await queryRunner.query(`ALTER TABLE "event_requests" ADD COLUMN IF NOT EXISTS "offer_title" varchar(180)`);
    await queryRunner.query(`ALTER TABLE "event_requests" ADD COLUMN IF NOT EXISTS "offer_unit" varchar(40)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "event_requests" DROP COLUMN IF EXISTS "offer_unit"`);
    await queryRunner.query(`ALTER TABLE "event_requests" DROP COLUMN IF EXISTS "offer_title"`);
    await queryRunner.query(`ALTER TABLE "event_requests" DROP COLUMN IF EXISTS "offer_id"`);
  }
}
