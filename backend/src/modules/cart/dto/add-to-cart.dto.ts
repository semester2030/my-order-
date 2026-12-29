import { IsString, IsInt, Min, IsNotEmpty, IsOptional, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AddToCartDto {
  @ApiProperty({ example: 'uuid', description: 'Menu item ID' })
  @IsString()
  @IsNotEmpty()
  menuItemId: string;

  @ApiProperty({ example: 1, description: 'Quantity', minimum: 1 })
  @IsInt()
  @Min(1)
  quantity: number;

  @ApiProperty({ required: false, description: 'يمنع تكرار الإضافة عند إعادة المحاولة' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  idempotencyKey?: string;

  @ApiProperty({ required: false, description: 'بصمة الخيارات المرتبطة بنية الإضافة' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  optionsHash?: string;
}
