import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Request,
  Param,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PrivateEventsService } from './private-events.service';
import { CreatePrivateEventRequestDto } from './dto/create-private-event-request.dto';
import { AcceptQuoteDto } from './dto/accept-quote.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { User } from '../users/entities/user.entity';

@ApiTags('private-event-requests')
@Controller('private-event-requests')
export class PrivateEventsController {
  constructor(private readonly privateEventsService: PrivateEventsService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'إنشاء طلب مناسبة خاصة' })
  async create(
    @Request() req: { user: User },
    @Body() dto: CreatePrivateEventRequestDto,
  ) {
    return this.privateEventsService.createPrivateEventRequest(req.user.id, dto);
  }

  @Get('quote')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'مراجعة مبلغ الحجز قبل التأكيد' })
  async quote(
    @Query('vendorId') vendorId: string,
    @Query('offerId') offerId: string,
    @Query('guestsCount') guestsCount: string,
  ) {
    return this.privateEventsService.previewBookingQuote(vendorId, offerId, Number(guestsCount || 1));
  }

  @Get('attempt/:key')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'استرجاع حجز مناسبة محفوظ بمفتاح المحاولة' })
  async getAttempt(@Request() req: { user: User }, @Param('key') key: string) {
    return this.privateEventsService.findByAttemptKey(req.user.id, key);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'طلبات المناسبات والحفلات الخاصة بي' })
  async getMine(@Request() req: { user: User }) {
    return this.privateEventsService.findPrivateEventRequestsByUser(req.user.id);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async getOne(@Request() req: { user: User }, @Param('id') id: string) {
    return this.privateEventsService.findPrivateEventRequestForUser(req.user.id, id);
  }

  @Post(':id/accept-quote')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  acceptQuote(@Request() req: { user: User }, @Param('id') id: string, @Body() dto: AcceptQuoteDto) {
    return this.privateEventsService.customerAcceptQuote(req.user.id, id, dto);
  }

  @Post(':id/declare-payment')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  declarePayment(@Request() req: { user: User }, @Param('id') id: string) {
    return this.privateEventsService.customerDeclarePayment(req.user.id, id);
  }

  @Post(':id/complete')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  complete(@Request() req: { user: User }, @Param('id') id: string) {
    return this.privateEventsService.customerComplete(req.user.id, id);
  }

  @Post(':id/cancel')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  cancel(@Request() req: { user: User }, @Param('id') id: string) {
    return this.privateEventsService.customerCancel(req.user.id, id);
  }
}
