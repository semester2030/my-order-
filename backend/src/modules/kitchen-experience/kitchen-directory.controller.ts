import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ApiTags } from '@nestjs/swagger';
import { isUUID } from 'class-validator';
import { Repository } from 'typeorm';
import { Vendor } from '../vendors/entities/vendor.entity';
import { VendorStatus } from '../vendors/enums';
import { CIRCLE_TEMPLATES } from './kitchen-experience.policy';

const PAGE_SIZE = 24;
const nameColumn = "COALESCE(NULLIF(TRIM(v.tradeName), ''), v.name)";

type DirectoryEntry = {
  id: string;
  name: string;
  city: string;
  logo: string | null;
  acceptingOrders: boolean;
};

function readCursor(raw?: string): [string, string] | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === 'string' && raw.length > 0 && raw.length <= 4096) {
    try {
      const pair: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
      if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string' &&
          typeof pair[1] === 'string' && isUUID(pair[1])) return [pair[0], pair[1]];
    } catch {
      // Invalid pagination cursor.
    }
  }
  throw new BadRequestException('مؤشر صفحة المطابخ غير صالح');
}

@ApiTags('kitchen-experience')
@Controller('kitchen-experience/directory')
export class KitchenDirectoryController {
  constructor(@InjectRepository(Vendor) private readonly vendors: Repository<Vendor>) {}

  @Get(':category')
  async byCategory(@Param('category') category: string, @Query('after') after?: string) {
    if (!Object.prototype.hasOwnProperty.call(CIRCLE_TEMPLATES, category)) {
      throw new BadRequestException('فئة المطبخ غير معروفة');
    }
    const query = this.vendors.createQueryBuilder('v')
      .select('v.id', 'id')
      .addSelect(nameColumn, 'name')
      .addSelect('v.city', 'city')
      .addSelect('v.logo', 'logo')
      .addSelect('v.isAcceptingOrders', 'acceptingOrders')
      .where('v.providerCategory = :category', { category })
      .andWhere('v.registrationStatus = :approved', { approved: VendorStatus.APPROVED })
      .andWhere('v.isActive = true');
    const cursor = readCursor(after);
    if (cursor) {
      query.andWhere('(' + nameColumn + ', v.id) > (:name, :id)', {
        name: cursor[0], id: cursor[1],
      });
    }
    const rows = await query.orderBy(nameColumn, 'ASC').addOrderBy('v.id', 'ASC')
      .limit(PAGE_SIZE + 1).getRawMany<DirectoryEntry>();
    const items = rows.slice(0, PAGE_SIZE);
    const last = items[items.length - 1];
    const next = rows.length > PAGE_SIZE
      ? Buffer.from(JSON.stringify([last.name, last.id])).toString('base64url')
      : null;
    return { items, next };
  }
}
