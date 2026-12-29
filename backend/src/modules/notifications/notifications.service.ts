import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, QueryFailedError, Repository } from 'typeorm';
import { activeCategoryKitchens, activeOwnerOfSecondary, categoryOfSecondary } from '../vendors/multi-category';
import { PrivateEventRequest } from '../private-events/entities/private-event-request.entity';
import { VendorStaff } from '../vendors/entities/vendor-staff.entity';
import { User } from '../users/entities/user.entity';
import { FcmService } from './fcm/fcm.service';
import { InboxNotification } from './entities/inbox-notification.entity';

const ISOLATION_VENDOR_ID = '22222222-2222-4222-8222-222222222222';
const TEST_DEVICE_TOKEN = 'phase01-test-token';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(PrivateEventRequest)
    private readonly privateEvents: Repository<PrivateEventRequest>,
    @InjectRepository(VendorStaff)
    private readonly staff: Repository<VendorStaff>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    @InjectRepository(InboxNotification)
    private readonly inbox: Repository<InboxNotification>,
    private readonly fcm: FcmService,
  ) {}

  async getNotifications(userId: string) {
    const staff = await this.staff.findOne({ where: { userId }, select: ['vendorId'] });
    if (staff?.vendorId) {
      const group = await activeCategoryKitchens(this.staff.manager, userId);
      const requests = await this.privateEvents.find({
        where: { vendorId: group.length ? In(group.map((k) => k.vendorId)) : staff.vendorId },
        order: { createdAt: 'DESC' },
        take: 50,
      });
      return {
        notifications: requests.map((request) => ({
          id: request.id,
          requestId: request.id,
          title: request.status === 'pending' ? 'طلب مناسبة جديد' : 'تحديث حجز مناسبة',
          body: request.offerTitle || 'حجز مناسبة',
          destination: `/event-requests?id=${request.id}${request.vendorId !== staff.vendorId ? `&category=${group.find((k) => k.vendorId === request.vendorId)?.category}` : ''}`,
          status: request.status,
          createdAt: request.createdAt,
        })),
      };
    }

    const stored = await this.inbox.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
    const requests = await this.privateEvents.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
    const storedRows = stored.map((row) => ({
      id: row.id,
      requestId: row.requestId,
      kind: row.kind,
      quoteVersion: row.quoteVersion,
      title: row.title,
      body: row.body,
      destination: row.destination,
      createdAt: row.createdAt,
    }));
    const bookingRows = requests.map((request) => ({
      id: request.id,
      requestId: request.id,
      kind: 'booking',
      quoteVersion: request.quoteVersion ?? null,
      title: 'حجز مناسبة',
      body: request.offerTitle || request.status,
      destination: `/my-private-event-requests/${request.id}`,
      status: request.status,
      createdAt: request.createdAt,
    }));
    return { notifications: [...storedRows, ...bookingRows] };
  }

  private async recordInbox(row: {
    userId: string;
    requestId: string;
    kind: string;
    quoteVersion?: number | null;
    dedupeKey: string;
    title: string;
    body: string;
    destination: string;
  }) {
    try {
      await this.inbox.insert({
        userId: row.userId,
        requestId: row.requestId,
        kind: row.kind,
        quoteVersion: row.quoteVersion ?? null,
        dedupeKey: row.dedupeKey,
        title: row.title,
        body: row.body,
        destination: row.destination,
      });
    } catch (error) {
      const code = error instanceof QueryFailedError
        ? String((error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code)
        : '';
      if (code !== '23505') throw error;
    }
  }

  async registerDeviceToken(userId: string, token: string) {
    const trimmed = token?.trim();
    const staff = await this.staff.findOne({ where: { userId } });
    const user = await this.users.findOne({ where: { id: userId } });
    if (!trimmed) {
      if (staff) {
        staff.fcmToken = null;
        await this.staff.save(staff);
      }
      if (user) {
        user.fcmToken = null;
        await this.users.save(user);
      }
      return { registered: false, cleared: true };
    }
    if (trimmed === TEST_DEVICE_TOKEN && staff?.vendorId !== ISOLATION_VENDOR_ID) {
      throw new ConflictException('رمز اختبار القبول معزول عن حساب الجهاز');
    }
    if (staff) {
      staff.fcmToken = trimmed;
      await this.staff.save(staff);
    }
    if (user) {
      user.fcmToken = trimmed;
      await this.users.save(user);
    }
    return { registered: true };
  }

  async notifyVendorBooking(vendorId: string, requestId: string, title: string, body: string) {
    const owner = await activeOwnerOfSecondary(this.staff.manager, vendorId);
    const staff = await this.staff.find({ where: owner ? { userId: owner, isActive: true } : { vendorId, isActive: true } });
    const tokens = staff.map((row) => row.fcmToken).filter((token): token is string => Boolean(token));
    return this.send(tokens, title, body, {
      requestId,
      destination: `/event-requests?id=${requestId}${owner ? `&category=${await categoryOfSecondary(this.staff.manager, vendorId)}` : ''}`,
    });
  }

  async notifyCustomerBooking(
    userId: string,
    requestId: string,
    title: string,
    body: string,
    extra?: { kind?: string; quoteVersion?: number | null; dedupeKey?: string },
  ) {
    const kind = extra?.kind || 'booking';
    const quoteVersion = extra?.quoteVersion ?? null;
    await this.recordInbox({
      userId,
      requestId,
      kind,
      quoteVersion,
      dedupeKey: extra?.dedupeKey || `${kind}:${requestId}:${quoteVersion ?? 'na'}`,
      title,
      body,
      destination: `/my-private-event-requests/${requestId}`,
    });
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user?.fcmToken) {
      return { configured: this.fcmReady(), attempted: 0, sent: 0, failed: 0, reason: 'no-device-token' };
    }
    return this.send([user.fcmToken], title, body, {
      requestId,
      destination: `/my-private-event-requests/${requestId}`,
    });
  }

  private fcmReady() {
    return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
  }

  private async send(tokens: string[], title: string, body: string, data: Record<string, string>) {
    const result = { configured: this.fcmReady(), attempted: tokens.length, sent: 0, failed: 0 };
    for (const token of tokens) {
      try {
        const ok = await this.fcm.sendNotification({
          token,
          notification: { title, body },
          data,
        });
        if (ok) result.sent += 1;
        else result.failed += 1;
      } catch {
        result.failed += 1;
      }
    }
    return result;
  }
}
