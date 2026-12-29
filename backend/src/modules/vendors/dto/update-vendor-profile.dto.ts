import {
  IsString,
  IsEmail,
  IsOptional,
  IsEnum,
  IsNumber,
  IsBoolean,
  Matches,
  MinLength,
  IsUrl,
  Min,
  Max,
  IsArray,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { VendorType } from '../entities/vendor.entity';

export class PopularCookingAddOnItemDto {
  @ApiProperty({ example: 'جريش', description: 'اسم الطبق الجانبي' })
  @IsString()
  @MinLength(1)
  name: string;

  @ApiProperty({ example: 50, description: 'السعر' })
  @IsNumber()
  @Min(0)
  price: number;
}

export class UpdateVendorProfileDto {
  @ApiPropertyOptional({
    example: 'مطبخ أم سارة',
    description: 'اسم مقدّم الخدمة / العلامة الظاهرة للعملاء',
  })
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @ApiPropertyOptional({
    example: 'Al Baik Trading Co.',
    description: 'Trade name',
  })
  @IsOptional()
  @IsString()
  @MinLength(2)
  tradeName?: string;

  @ApiPropertyOptional({
    example: 'premium_casual',
    enum: VendorType,
    description:
      'تصنيف مخزّن (ENUM قديم). يُفضّل توضيح نوع الخدمة عبر providerCategory: منزلي، شعبي، شواء، مناسبات/بوفيه',
  })
  @IsOptional()
  @IsEnum(VendorType)
  type?: VendorType;

  @ApiPropertyOptional({
    example: 'home_cooking',
    description: 'يُسمح باستكمال النوع فقط إذا كان الحساب بلا نوع محفوظ',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(home_cooking|popular_cooking|private_events|grilling)$/, {
    message:
      'providerCategory must be one of: home_cooking, popular_cooking, private_events, grilling',
  })
  providerCategory?: string;

  @ApiPropertyOptional({
    example: 'Best fried chicken in town',
    description: 'Description',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    example: 'chef@example.com',
    description: 'البريد الإلكتروني',
  })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '0501234567', description: 'Phone number' })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9+\-\s()]+$/, {
    message:
      'Phone number must contain only digits, +, -, spaces, or parentheses',
  })
  phoneNumber?: string;

  @ApiPropertyOptional({
    example: 'https://example.com',
    description: 'موقع إلكتروني (اختياري)',
  })
  @IsOptional()
  @IsUrl()
  website?: string;

  // Location
  @ApiPropertyOptional({ example: 24.7136, description: 'Latitude' })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 46.6753, description: 'Longitude' })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({
    example: '123 Main Street',
    description: 'Full address',
  })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ example: 'Riyadh', description: 'City' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ example: 'Al Olaya', description: 'District' })
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional({ example: '12345', description: 'Postal code' })
  @IsOptional()
  @IsString()
  postalCode?: string;

  // Delivery
  @ApiPropertyOptional({ example: 15.0, description: 'Delivery fee' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  deliveryFee?: number;

  @ApiPropertyOptional({
    example: 10,
    description: 'Delivery radius in kilometers',
  })
  @IsOptional()
  @IsNumber()
  @Min(1)
  deliveryRadius?: number;

  @ApiPropertyOptional({
    example: 30,
    description: 'Estimated delivery time in minutes',
  })
  @IsOptional()
  @IsNumber()
  @Min(5)
  estimatedDeliveryTime?: number;

  // Working Hours
  @ApiPropertyOptional({
    example: [
      { day: 'monday', open: '09:00', close: '22:00', isOpen: true },
      { day: 'tuesday', open: '09:00', close: '22:00', isOpen: true },
    ],
    description: 'Working hours',
  })
  @IsOptional()
  @IsArray()
  workingHours?: Array<{
    day: string;
    open: string;
    close: string;
    isOpen: boolean;
  }>;

  // Status
  @ApiPropertyOptional({ example: true, description: 'Is accepting orders' })
  @IsOptional()
  @IsBoolean()
  isAcceptingOrders?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Is active (for development/testing)',
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** للطبخ الشعبي فقط: الطلبات الجانبية (جريش، قرصان، ادامات…) */
  @ApiPropertyOptional({
    description: 'Popular cooking: side orders (name + price each)',
    type: [PopularCookingAddOnItemDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PopularCookingAddOnItemDto)
  popularCookingAddOns?: { name: string; price: number }[];

  /** بيانات التحويل البنكي — يُستخدمها النظام عند تفعيل التحويلات الحقيقية (آيبان سعودي). */
  @ApiPropertyOptional({ example: 'البنك الأهلي' })
  @IsOptional()
  @IsString()
  bankName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  bankAccountNumber?: string;

  @ApiPropertyOptional({
    example: 'SA0380000000608010167519',
    description: 'SA + 22 رقماً',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === null) return null;
    if (value === undefined) return undefined;
    if (typeof value === 'string' && value.trim() === '') return null;
    return String(value).trim().replace(/\s+/g, '').toUpperCase();
  })
  @ValidateIf((_o, v) => v != null && String(v).length > 0)
  @Matches(/^SA\d{22}$/, {
    message: 'يجب أن يكون الآيبان بصيغة SA متبوعاً بـ 22 رقماً',
  })
  iban?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  accountHolderName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  swiftCode?: string;
}
