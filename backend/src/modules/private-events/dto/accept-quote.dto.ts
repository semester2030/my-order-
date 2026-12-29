import { IsNumber, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AcceptQuoteDto {
  @ApiProperty({ description: 'المبلغ الذي ظهر للعميل عند الموافقة' })
  @IsNumber()
  @Min(0.01)
  quotedAmount: number;

  @ApiProperty({ description: 'نسخة العرض التي ظهرت للعميل' })
  @IsNumber()
  quoteVersion: number;
}
