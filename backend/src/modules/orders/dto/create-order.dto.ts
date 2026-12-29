import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateOrderReviewItemDto {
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

export class CreateOrderDto {
  @ApiProperty({ example: 'uuid', description: 'Address ID for delivery' })
  @IsString()
  @IsNotEmpty()
  addressId: string;

  @ApiPropertyOptional({
    example: 'Special instructions',
    description: 'Order notes',
  })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({
    example: '2025-01-29T14:00:00.000Z',
    description: 'When customer wants order ready (ISO string)',
  })
  @IsOptional()
  @IsString()
  requestedReadyAt?: string;

  @ApiPropertyOptional({
    example: 'ready_now',
    description: 'ready_now | scheduled',
  })
  @IsOptional()
  @IsIn(['ready_now', 'scheduled'])
  orderType?: 'ready_now' | 'scheduled';

  @ApiPropertyOptional({ description: 'يمنع إنشاء طلب ثانٍ عند إعادة التأكيد' })
  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @ApiPropertyOptional({ description: 'معرّف السلة التي شاهدها العميل' })
  @IsOptional()
  @IsString()
  cartId?: string;

  @ApiPropertyOptional({ description: 'بصمة السلة التي شاهدها العميل قبل التأكيد النهائي' })
  @IsOptional()
  @IsString()
  reviewFingerprint?: string;

  @ApiPropertyOptional({ type: [CreateOrderReviewItemDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderReviewItemDto)
  items?: CreateOrderReviewItemDto[];

  @ApiPropertyOptional({ description: 'رسوم التوصيل كما عُرضت على العميل' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  reviewDeliveryFee?: number;

  @ApiPropertyOptional({ description: 'الإجمالي كما عُرض على العميل وقت التأكيد' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  reviewTotal?: number;
}
