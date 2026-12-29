import { Type } from 'class-transformer';
import { IsArray, IsInt, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AcceptCartReviewItemDto {
  @ApiProperty()
  @IsString()
  id: string;

  @ApiProperty()
  @IsInt()
  quantity: number;

  @ApiPropertyOptional()
  @IsOptional()
  livePrice?: number | string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  liveSaleUnit?: string | null;
}

export class AcceptCartChangesDto {
  @ApiProperty({ description: 'بصمة المراجعة التي عرضها الخادم للعميل' })
  @IsString()
  reviewFingerprint: string;

  @ApiProperty({ type: [AcceptCartReviewItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AcceptCartReviewItemDto)
  items: AcceptCartReviewItemDto[];

  @ApiProperty({ description: 'رسوم التوصيل كما عُرضت على العميل' })
  @Type(() => Number)
  @IsNumber()
  reviewDeliveryFee: number;

  @ApiProperty({ description: 'الإجمالي كما عُرض على العميل وقت الموافقة' })
  @Type(() => Number)
  @IsNumber()
  reviewTotal: number;
}
