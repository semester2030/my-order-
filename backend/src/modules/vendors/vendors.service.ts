import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  InternalServerErrorException,
  Inject,
  forwardRef,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Repository, MoreThanOrEqual, LessThanOrEqual, Between, In } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { EmailService } from '../email/email.service';
import {
  VENDOR_ONBOARDING_JWT_SCOPE,
  LEGAL_TERMS_VERSION_ENV,
  DEFAULT_LEGAL_TERMS_VERSION,
} from './constants/onboarding.constants';
import {
  GENERAL_MENU_OFFERING_TERMS_VERSION_ENV,
  DEFAULT_GENERAL_MENU_OFFERING_TERMS_VERSION,
} from './constants/menu-offering.constants';
import { Vendor, VendorType } from './entities/vendor.entity';
import { VendorCertificate } from './entities/vendor-certificate.entity';
import { VendorStaff } from './entities/vendor-staff.entity';
import { User } from '../users/entities/user.entity';
import { RegisterVendorDto } from './dto/register-vendor.dto';
import { UpdateVendorProfileDto } from './dto/update-vendor-profile.dto';
import { AddCertificateDto } from './dto/add-certificate.dto';
import { VendorStatus, VerificationStatus, StaffRole } from './enums';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../orders/entities/order.entity';
import { MenuItem } from '../menu/entities/menu-item.entity';
import { JobsService } from '../jobs/jobs.service';
import {
  EventRequest,
  EventRequestStatus,
  EventRequestType,
} from '../event-requests/entities/event-request.entity';
import { PrivateEventRequest } from '../private-events/entities/private-event-request.entity';
import { EventOffer } from '../private-events/entities/event-offer.entity';
import { Driver } from '../drivers/entities/driver.entity';
import {
  activateDesignationIfReady,
  activeCategoryKitchens,
  assertNotProtectedAccount,
  claimVerified,
  groupOwnerUserId,
  hasMultiCategoryRecord,
  isDesignatedClaim,
  isSecondaryKitchen,
  markClaimVerified,
  parseVendorActor,
  resolveCategoryKitchen,
  syncGroupFromPrimary,
} from './multi-category';

interface VendorEmailOtpEntry {
  code: string;
  expiresAt: number;
  attempts: number;
}

@Injectable()
export class VendorsService {
  private readonly PASSWORD_SALT_ROUNDS = 10;
  private readonly logger = new Logger(VendorsService.name);
  private readonly vendorEmailOtpCache = new Map<string, VendorEmailOtpEntry>();
  private readonly EMAIL_OTP_MAX_ATTEMPTS = 3;
  private readonly EMAIL_OTP_TTL_MS = 5 * 60 * 1000;

  constructor(
    @InjectRepository(Vendor)
    private readonly vendorRepository: Repository<Vendor>,
    @InjectRepository(VendorCertificate)
    private readonly certificateRepository: Repository<VendorCertificate>,
    @InjectRepository(VendorStaff)
    private readonly staffRepository: Repository<VendorStaff>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(MenuItem)
    private readonly menuItemRepository: Repository<MenuItem>,
    @InjectRepository(EventRequest)
    private readonly eventRequestRepository: Repository<EventRequest>,
    @InjectRepository(PrivateEventRequest)
    private readonly privateEventRequestRepository: Repository<PrivateEventRequest>,
    @InjectRepository(EventOffer)
    private readonly eventOfferRepository: Repository<EventOffer>,
    @InjectRepository(Driver)
    private readonly driverRepository: Repository<Driver>,
    @Inject(forwardRef(() => JobsService))
    private readonly jobsService: JobsService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
  ) {}

  async getVendor(id: string): Promise<Vendor | null> {
    return this.vendorRepository.findOne({
      where: { id },
      relations: ['menuItems', 'certificates', 'staff'],
    });
  }

  async getPublicVendor(id: string): Promise<Vendor | null> {
    return this.vendorRepository.findOne({
      where: { id },
      relations: ['menuItems'],
    });
  }

  async findAll(): Promise<Vendor[]> {
    return this.vendorRepository.find({
      where: { isActive: true, isAcceptingOrders: true },
    });
  }

  async register(
    dto: RegisterVendorDto,
    files?: {
      commercialRegistration?: any[];
      ownerId?: any[];
      logo?: any[];
      cover?: any[];
      restaurantImages?: any[];
    },
  ): Promise<{
    vendorId: string;
    status: string;
    message: string;
    onboardingAccessToken: string;
    onboardingExpiresInSeconds: number;
    requiredLegalDocumentVersion: string;
  }> {
    const emailNorm = (dto.email || '').trim().toLowerCase();
    const passwordTrim = (dto.password || '').trim();
    const nameTrim = (dto.name || '').trim();
    if (!emailNorm) throw new BadRequestException('البريد الإلكتروني مطلوب.');
    if (!passwordTrim) throw new BadRequestException('كلمة المرور مطلوبة.');
    if (nameTrim.length < 2)
      throw new BadRequestException(
        'اسم مقدم الخدمة يجب أن يكون حرفين على الأقل.',
      );

    const addrTrim = (dto.address ?? '').trim();
    const cityTrim = (dto.city ?? '').trim();
    if (addrTrim.length < 3) {
      throw new BadRequestException(
        'عنوان موقع مقدم الخدمة مطلوب (ثلاثة أحرف على الأقل) ليظهر للعميل ويُحسب البعد.',
      );
    }
    if (cityTrim.length < 2) {
      throw new BadRequestException('المدينة مطلوبة.');
    }
    const latNum = Number(dto.latitude);
    const lngNum = Number(dto.longitude);
    if (
      dto.latitude === undefined ||
      dto.longitude === undefined ||
      Number.isNaN(latNum) ||
      Number.isNaN(lngNum)
    ) {
      throw new BadRequestException(
        'خط العرض وخط الطول مطلوبان (يمكن نسخهما من خرائط جوجل) لحساب المسافة للعميل.',
      );
    }
    if (Math.abs(latNum) < 1e-9 && Math.abs(lngNum) < 1e-9) {
      throw new BadRequestException(
        'إحداثيات الموقع غير صالحة — حدد موقعاً حقيقياً على الخريطة (لا يقبل ٠،٠).',
      );
    }
    const category = (dto.providerCategory || '').trim();
    if (!/^(home_cooking|popular_cooking|private_events|grilling)$/.test(category)) {
      throw new BadRequestException('نوع الخدمة مطلوب ويجب أن يكون أحد الأنواع الأربعة.');
    }
    if (dto.popularCookingAddOns?.trim() && category !== 'popular_cooking') {
      throw new BadRequestException('إضافات الطبخ الشعبي تظهر وتُحفظ فقط لمطبخ طبخ الذبائح.');
    }

    // 1. Check email uniqueness (vendor + user), case-insensitive
    const existingVendorByEmail = await this.vendorRepository
      .createQueryBuilder('v')
      .where('LOWER(TRIM(v.email)) = :email', { email: emailNorm })
      .getOne();
    if (existingVendorByEmail) {
      throw new ConflictException(
        'هذا البريد مسجّل مسبقاً كمقدّم خدمة — لا يُنشأ حساب ثانٍ بنفس البريد. ' +
          'إن كنت قد سجّلت من قبل: استخدم «تسجيل الدخول» بنفس البريد وكلمة المرور؛ ' +
          'إن كان طلبك بانتظار موافقة الإدارة ستظهر لك شاشة «قيد المراجعة» بعد الدخول. ' +
          'رسالة التأكيد على البريد تعتمد على إعدادات الخادم (قد لا تصل إن لم يُفعّل الإرسال). ' +
          'لحذف الطلب القديم أو إعادة التسجيل: يتواصل فريق الدعم/الإدارة معك أو يُلغى الطلب من لوحة الإدارة.',
      );
    }
    const existingUserByEmail = await this.userRepository
      .createQueryBuilder('u')
      .where('LOWER(TRIM(u.email)) = :email', { email: emailNorm })
      .getOne();
    const claimedUser =
      existingUserByEmail && (await isDesignatedClaim(this.vendorRepository.manager, existingUserByEmail.id))
        ? existingUserByEmail
        : null;
    if (claimedUser) {
      const proven =
        claimedUser.isActive &&
        !!claimedUser.pinHash &&
        (await claimVerified(this.vendorRepository.manager, claimedUser.id)) &&
        !(await this.hasAnyVendorStaff(claimedUser.id)) &&
        (await bcrypt.compare(passwordTrim, claimedUser.pinHash));
      if (!proven) {
        throw new ConflictException(
          'هذا البريد مرتبط بحساب قائم. استخدم «نسيت كلمة المرور» لتأكيد ملكية البريد وتعيين كلمة مرور، ثم سجّل بكلمة المرور نفسها.',
        );
      }
    }
    if (existingUserByEmail && !claimedUser) {
      throw new ConflictException(
        'البريد مستخدم مسبقاً (مثلاً حساب عميل أو مستخدم آخر). لمقدّم خدمة جديد استخدم بريداً غير مستخدم، أو سجّل الدخول إن كان لديك حساب.',
      );
    }

    const contactPhone = dto.phoneNumber?.trim() || '';
    const phoneOrEmail = contactPhone || emailNorm;

    const existingUserByPhone = await this.userRepository.findOne({
      where: { phone: phoneOrEmail },
    });
    if (existingUserByPhone && existingUserByPhone.id !== claimedUser?.id) {
      throw new ConflictException(
        'رقم الجوال أو البريد مستخدم مسبقاً. جرّب تسجيل الدخول أو استخدم بريداً/رقماً آخر.',
      );
    }

    // 2. Optional: commercial registration uniqueness
    if (dto.commercialRegistrationNumber?.trim()) {
      const existingVendorByReg = await this.vendorRepository.findOne({
        where: {
          commercialRegistrationNumber: dto.commercialRegistrationNumber.trim(),
        },
      });
      if (existingVendorByReg) {
        throw new ConflictException(
          'Commercial registration number already exists',
        );
      }
    }

    // 3. Optional: owner ID uniqueness (use email as fallback for minimal registration)
    const ownerIdValue = dto.ownerIdNumber?.trim() || emailNorm;
    const existingVendorById = await this.vendorRepository.findOne({
      where: { ownerIdNumber: ownerIdValue },
    });
    if (existingVendorById) {
      throw new ConflictException(
        'تعذّر إكمال التسجيل: بيانات مالك مرتبطة بحساب آخر. جرّب بريداً إلكترونياً مختلفاً أو تواصل مع الدعم.',
      );
    }

    // 4. Hash password (use trimmed)
    const hashedPassword = await bcrypt.hash(
      passwordTrim,
      this.PASSWORD_SALT_ROUNDS,
    );

    // 5. Create vendor — موقع مؤكد من dto (مطلوب عند التسجيل)
    const vendor = this.vendorRepository.create({
      name: nameTrim,
      tradeName: dto.tradeName?.trim() || null,
      type: dto.type ?? VendorType.PREMIUM_CASUAL,
      description: dto.description?.trim() || null,
      email: emailNorm,
      phoneNumber: contactPhone,
      website: dto.website?.trim() || null,
      commercialRegistrationNumber:
        dto.commercialRegistrationNumber?.trim() || null,
      commercialRegistrationIssueDate: dto.commercialRegistrationIssueDate
        ? new Date(dto.commercialRegistrationIssueDate)
        : null,
      commercialRegistrationExpiryDate: dto.commercialRegistrationExpiryDate
        ? new Date(dto.commercialRegistrationExpiryDate)
        : null,
      commercialRegistrationImage:
        files?.commercialRegistration?.[0]?.filename || null,
      commercialRegistrationStatus: VerificationStatus.PENDING,
      latitude: latNum,
      longitude: lngNum,
      address: addrTrim,
      city: cityTrim,
      district: dto.district?.trim() || null,
      postalCode: dto.postalCode?.trim() || null,
      deliveryFee: dto.deliveryFee ?? 0,
      deliveryRadius: dto.deliveryRadius ?? 10,
      estimatedDeliveryTime: dto.estimatedDeliveryTime ?? 30,
      ownerName: (dto.ownerName?.trim() || nameTrim).trim(),
      ownerPhone: dto.ownerPhone?.trim() || contactPhone || '',
      ownerEmail: dto.ownerEmail?.trim() || emailNorm,
      ownerIdNumber: ownerIdValue,
      ownerIdImage: files?.ownerId?.[0]?.filename || '',
      ownerNationality: dto.ownerNationality?.trim() || null,
      ownerAddress: dto.ownerAddress?.trim() || null,
      bankName: dto.bankName?.trim() || null,
      bankAccountNumber: dto.bankAccountNumber?.trim() || null,
      iban: dto.iban?.trim() || null,
      accountHolderName: dto.accountHolderName?.trim() || null,
      swiftCode: dto.swiftCode?.trim() || null,
      logo: files?.logo?.[0]?.filename || null,
      cover: files?.cover?.[0]?.filename || null,
      restaurantImages: files?.restaurantImages?.map((f) => f.filename) || null,
      registrationStatus: VendorStatus.PENDING_APPROVAL,
      isActive: false,
      isAcceptingOrders: false,
      providerCategory: category,
      popularCookingAddOns: (() => {
        if (category !== 'popular_cooking' || !dto.popularCookingAddOns?.trim()) return null;
        try {
          const parsed = JSON.parse(dto.popularCookingAddOns) as unknown;
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      })(),
    });

    try {
      const savedVendor = claimedUser
        ? await this.vendorRepository.manager.transaction(async (em) => {
            const [used] = await em.query(
              `UPDATE multi_category_grants SET claim_verified_at = NULL WHERE user_id = $1 AND status = 'designated' AND claim_verified_at IS NOT NULL RETURNING user_id`,
              [claimedUser.id],
            );
            if (!used?.length) throw new ConflictException('انتهت صلاحية تأكيد الحساب');
            return em.getRepository(Vendor).save(vendor);
          })
        : await this.vendorRepository.save(vendor);

      // 6. Create user account for vendor (login by email + password)
      const vendorUser = claimedUser ?? this.userRepository.create({
        phone: phoneOrEmail,
        name: (dto.ownerName?.trim() || nameTrim).trim(),
        email: emailNorm,
        pinHash: hashedPassword,
        isVerified: false,
        isActive: true,
      });

      if (!claimedUser) await this.userRepository.save(vendorUser);

      // 9. Create staff record (owner role)
      const ownerStaff = this.staffRepository.create({
        vendorId: savedVendor.id,
        userId: vendorUser.id,
        role: StaffRole.OWNER,
        permissions: ['*'], // All permissions for owner
        isActive: true,
        acceptedAt: new Date(),
      });

      await this.staffRepository.save(ownerStaff);

      // بريد تأكيد للمقدّم + إشعار اختياري للإدارة (لا يعطل التسجيل عند الفشل)
      void this.emailService
        .sendVendorRegistrationSubmitted(emailNorm, nameTrim)
        .then((ok) => {
          if (!ok) {
            this.logger.warn(
              `Vendor registration ack not delivered to ${emailNorm} — check RESEND_API_KEY / RESEND_FROM on server`,
            );
          }
        })
        .catch((e) => this.logger.error('sendVendorRegistrationSubmitted', e));

      const notifyRaw = this.configService.get<string>(
        'VENDOR_REGISTRATION_NOTIFY_EMAIL',
      );
      if (notifyRaw?.trim()) {
        const adminList = notifyRaw
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter((s) => s.includes('@'));
        if (adminList.length > 0) {
          void this.emailService
            .notifyAdminsVendorRegistrationPending(adminList, {
              vendorName: nameTrim,
              vendorEmail: emailNorm,
              vendorId: savedVendor.id,
            })
            .catch((e) => this.logger.error('notifyAdminsVendorRegistrationPending', e));
        }
      }

      const onboardingAccessToken = this.jwtService.sign(
        {
          sub: vendorUser.id,
          userId: vendorUser.id,
          scope: VENDOR_ONBOARDING_JWT_SCOPE,
        },
        { expiresIn: '7d' },
      );

      return {
        vendorId: savedVendor.id,
        status: savedVendor.registrationStatus,
        message:
          'Registration submitted successfully. Your application is under review.',
        onboardingAccessToken,
        onboardingExpiresInSeconds: 7 * 24 * 60 * 60,
        requiredLegalDocumentVersion: this.getRequiredLegalDocumentVersion(),
      };
    } catch (err: any) {
      const code = err?.driverError?.code;
      const detail = err?.driverError?.detail ?? err?.message;
      this.logger.error(
        `Vendor register failed: ${err?.message ?? err} | code=${code} | detail=${detail}`,
        err?.stack,
      );
      if (err?.driverError) {
        this.logger.error(`driverError: ${JSON.stringify(err.driverError)}`);
      }
      if (err?.driverError?.code === '23505') {
        const detailStr = String(err?.driverError?.detail ?? '');
        if (detailStr.includes('(name)=')) {
          throw new ConflictException(
            'اسم مقدم الخدمة مستخدم مسبقاً. اختر اسماً آخر أو سجّل الدخول بالحساب الحالي.',
          );
        }
        if (detailStr.includes('(email)=')) {
          throw new ConflictException(
            'البريد الإلكتروني مسجّل مسبقاً. استخدم بريداً آخر أو سجّل الدخول.',
          );
        }
        if (
          detailStr.includes('(phone') ||
          detailStr.includes('(phone_number)')
        ) {
          throw new ConflictException('رقم الجوال أو البريد مسجّل مسبقاً.');
        }
        throw new ConflictException('البريد أو رقم الجوال مسجّل مسبقاً.');
      }
      if (
        err?.driverError?.code === '42703' ||
        (detail &&
          String(detail).includes('column') &&
          String(detail).includes('does not exist'))
      ) {
        this.logger.error(
          'DB schema may be missing columns. Run migrations on the database.',
        );
        throw new InternalServerErrorException(
          'Server database is not up to date. Please contact support.',
        );
      }
      throw new InternalServerErrorException(
        'Registration failed. Please try again or contact support.',
      );
    }
  }

  async getRegistrationStatus(vendorId: string): Promise<{
    status: string;
    submittedAt: Date;
    approvedAt: Date | null;
    message: string;
  }> {
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: ['id', 'registrationStatus', 'createdAt', 'approvedAt'],
    });

    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    const messages = {
      [VendorStatus.PENDING_APPROVAL]:
        'Your registration is pending review. We will contact you soon.',
      [VendorStatus.UNDER_REVIEW]:
        'Your registration is under review. Please wait for approval.',
      [VendorStatus.APPROVED]:
        'Your registration has been approved. You can now log in.',
      [VendorStatus.REJECTED]:
        'Your registration has been rejected. Please contact support.',
      [VendorStatus.SUSPENDED]:
        'Your account has been suspended. Please contact support.',
    };

    return {
      status: vendor.registrationStatus,
      submittedAt: vendor.createdAt,
      approvedAt: vendor.approvedAt,
      message: messages[vendor.registrationStatus] || 'Unknown status',
    };
  }

  /** إعادة إرسال بريد تأكيد التسجيل لطلبات معلقة (من لوحة الإدارة). */
  async resendPendingVendorRegistrationEmail(
    vendorId: string,
  ): Promise<{ emailSent: boolean }> {
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: ['id', 'email', 'name', 'registrationStatus'],
    });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    if (
      vendor.registrationStatus !== VendorStatus.PENDING_APPROVAL &&
      vendor.registrationStatus !== VendorStatus.UNDER_REVIEW
    ) {
      throw new BadRequestException(
        'إعادة الإرسال متاحة فقط لطلبات بانتظار الموافقة أو قيد المراجعة.',
      );
    }
    const emailSent = await this.emailService.sendVendorRegistrationSubmitted(
      vendor.email,
      vendor.name,
    );
    return { emailSent };
  }

  async updateProfile(
    vendorId: string,
    dto: UpdateVendorProfileDto,
  ): Promise<Vendor> {
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
    });

    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    const em = this.vendorRepository.manager;
    const grouped = !!(await groupOwnerUserId(em, vendorId));
    if (grouped && (await isSecondaryKitchen(em, vendorId))) {
      // المساحة الثانوية تقبل إعدادات فئتها فقط؛ بيانات الهوية مشتركة من الملف الأساسي.
      if (dto.popularCookingAddOns !== undefined) {
        if (vendor.providerCategory !== 'popular_cooking') {
          throw new BadRequestException('إضافات الطبخ الشعبي تُحفظ فقط لمطبخ طبخ الذبائح.');
        }
        vendor.popularCookingAddOns = dto.popularCookingAddOns;
      }
      if (dto.isAcceptingOrders !== undefined) vendor.isAcceptingOrders = dto.isAcceptingOrders;
      return this.vendorRepository.save(vendor);
    }
    if (grouped) {
      if (dto.name !== undefined && dto.name.trim() !== vendor.name) {
        throw new BadRequestException('الاسم المعتمد لهذا الحساب تغيّره الإدارة فقط.');
      }
      dto = { ...dto, tradeName: undefined } as UpdateVendorProfileDto;
    }

    // Update fields
    if (dto.name !== undefined) vendor.name = dto.name;
    if (dto.tradeName !== undefined) vendor.tradeName = dto.tradeName;
    if (dto.type !== undefined) vendor.type = dto.type;
    if (dto.providerCategory !== undefined) {
      const next = dto.providerCategory.trim();
      if (!vendor.providerCategory) {
        vendor.providerCategory = next;
      } else if (vendor.providerCategory !== next) {
        throw new BadRequestException('لا يمكن تغيير نوع الخدمة بعد حفظه. يمكن استكمال النوع الناقص فقط.');
      }
    }
    if (dto.description !== undefined) vendor.description = dto.description;
    if (dto.email !== undefined) vendor.email = dto.email;
    if (dto.phoneNumber !== undefined) vendor.phoneNumber = dto.phoneNumber;
    if (dto.website !== undefined) vendor.website = dto.website;
    if (dto.latitude !== undefined) vendor.latitude = dto.latitude;
    if (dto.longitude !== undefined) vendor.longitude = dto.longitude;
    if (dto.address !== undefined) vendor.address = dto.address;
    if (dto.city !== undefined) vendor.city = dto.city;
    if (dto.district !== undefined) vendor.district = dto.district;
    if (dto.postalCode !== undefined) vendor.postalCode = dto.postalCode;
    if (dto.deliveryFee !== undefined) vendor.deliveryFee = dto.deliveryFee;
    if (dto.deliveryRadius !== undefined)
      vendor.deliveryRadius = dto.deliveryRadius;
    if (dto.estimatedDeliveryTime !== undefined)
      vendor.estimatedDeliveryTime = dto.estimatedDeliveryTime;
    if (dto.workingHours !== undefined) vendor.workingHours = dto.workingHours;
    if (dto.isAcceptingOrders !== undefined)
      vendor.isAcceptingOrders = dto.isAcceptingOrders;
    if (dto.isActive !== undefined) vendor.isActive = dto.isActive;
    if (dto.popularCookingAddOns !== undefined) {
      if (vendor.providerCategory && vendor.providerCategory !== 'popular_cooking') {
        throw new BadRequestException('إضافات الطبخ الشعبي تُحفظ فقط لمطبخ طبخ الذبائح.');
      }
      vendor.popularCookingAddOns = dto.popularCookingAddOns;
    }
    if (dto.bankName !== undefined) {
      vendor.bankName = dto.bankName?.trim() || null;
    }
    if (dto.bankAccountNumber !== undefined) {
      vendor.bankAccountNumber = dto.bankAccountNumber?.trim() || null;
    }
    if (dto.iban !== undefined) {
      const t = dto.iban?.trim().toUpperCase() ?? '';
      vendor.iban = t.length > 0 ? t : null;
    }
    if (dto.accountHolderName !== undefined) {
      vendor.accountHolderName = dto.accountHolderName?.trim() || null;
    }
    if (dto.swiftCode !== undefined) {
      vendor.swiftCode = dto.swiftCode?.trim() || null;
    }

    const saved = await this.vendorRepository.save(vendor);
    if (grouped) await syncGroupFromPrimary(em, saved, dto.isAcceptingOrders !== undefined);
    return saved;
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Verify current password
    if (user.pinHash) {
      const isPasswordValid = await bcrypt.compare(
        currentPassword,
        user.pinHash,
      );
      if (!isPasswordValid) {
        throw new UnauthorizedException('Current password is incorrect');
      }
    } else {
      // If no password is set, allow setting a new one
      // In production, you might want to require email verification first
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update password (using pinHash field for now)
    user.pinHash = hashedPassword;
    await this.userRepository.save(user);

    return { message: 'Password changed successfully' };
  }

  async addCertificate(
    vendorId: string,
    dto: AddCertificateDto,
    file?: any,
  ): Promise<VendorCertificate> {
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
    });

    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    const certificate = this.certificateRepository.create({
      vendorId: vendor.id,
      type: dto.type,
      certificateNumber: dto.certificateNumber,
      issueDate: new Date(dto.issueDate),
      expiryDate: new Date(dto.expiryDate),
      certificateImage: file?.filename || '',
      status: VerificationStatus.PENDING,
    });

    return this.certificateRepository.save(certificate);
  }

  async getCertificates(vendorId: string): Promise<VendorCertificate[]> {
    return this.certificateRepository.find({
      where: { vendorId },
      order: { createdAt: 'DESC' },
    });
  }

  async getProfile(vendorId: string): Promise<Vendor> {
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
      relations: ['certificates', 'staff'],
    });

    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    return vendor;
  }

  async getVendorIdByUserId(actor: string): Promise<string | null> {
    const { userId, category } = parseVendorActor(actor);
    if (category !== null) return resolveCategoryKitchen(this.vendorRepository.manager, userId, category);
    const staff = await this.staffRepository.findOne({
      where: { userId },
      select: ['vendorId'],
    });

    return staff?.vendorId || null;
  }

  async multiCategoryAccess(userId: string) {
    const em = this.vendorRepository.manager;
    await activateDesignationIfReady(em, userId);
    const kitchens = await activeCategoryKitchens(em, userId);
    if (!kitchens.length) return { enabled: false, categories: [] as { category: string; vendorId: string; primary: boolean; available: boolean }[], name: null as string | null };
    const vendors = await this.vendorRepository.find({ where: { id: In(kitchens.map((k) => k.vendorId)) } });
    const byId = new Map(vendors.map((v) => [v.id, v]));
    return {
      enabled: true,
      name: byId.get(kitchens[0].vendorId)?.name ?? null,
      categories: kitchens.map((k) => {
        const v = byId.get(k.vendorId);
        return { ...k, available: v?.registrationStatus === VendorStatus.APPROVED && v.isActive === true };
      }),
    };
  }

  async requireMultiCategoryKitchens(userId: string) {
    const access = await this.multiCategoryAccess(userId);
    if (!access.enabled) throw new ForbiddenException('هذا الحساب لا يملك صلاحية الفئات المتعددة');
    return access.categories.filter((c) => c.available);
  }

  hasMultiCategoryRecord(userId: string) {
    return hasMultiCategoryRecord(this.vendorRepository.manager, userId);
  }

  isDesignatedAccount(userId: string) {
    return isDesignatedClaim(this.vendorRepository.manager, userId);
  }

  markDesignatedAccountVerified(userId: string) {
    return markClaimVerified(this.vendorRepository.manager, userId);
  }

  async kitchenAccess(actor: string): Promise<{ vendorId: string; canEdit: boolean; isActive: boolean }> {
    const { userId, category } = parseVendorActor(actor);
    if (category !== null) {
      const vendorId = await resolveCategoryKitchen(this.vendorRepository.manager, userId, category);
      return { vendorId, canEdit: true, isActive: true };
    }
    const staff = await this.staffRepository.findOne({ where: { userId } });
    if (!staff?.vendorId) {
      throw new NotFoundException('ملف المطبخ غير موجود');
    }
    const permissions = staff.permissions || [];
    const editorRole = staff.role === StaffRole.OWNER || staff.role === StaffRole.MANAGER;
    const editorPermission = permissions.includes('*') || permissions.includes('edit') || permissions.includes('menu');
    return {
      vendorId: staff.vendorId,
      isActive: staff.isActive === true,
      canEdit: staff.isActive === true && (editorRole || editorPermission),
    };
  }

  /** الكتابة في المشهد تتطلب عضوية نشطة ودورًا أو صلاحية تحرير. القراءة لا تكفي. */
  async assertKitchenEditor(userId: string): Promise<string> {
    const access = await this.kitchenAccess(userId);
    if (!access.isActive) {
      throw new ForbiddenException('عضوية فريق المطبخ غير نشطة');
    }
    if (!access.canEdit) {
      throw new ForbiddenException('هذا الحساب للقراءة فقط ولا يملك صلاحية التحرير');
    }
    return access.vendorId;
  }

  /**
   * يمنع استخدام واجهات مقدّم الخدمة قبل اعتماد الإدارة (تسجيل دخول + JWT + تحديث التوكن).
   */
  async assertVendorApprovedForApiAccess(userId: string): Promise<void> {
    const vendorId = await this.getVendorIdByUserId(userId);
    if (!vendorId) {
      throw new UnauthorizedException('هذا الحساب غير مرتبط بملف مقدّم خدمة.');
    }
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: ['id', 'registrationStatus'],
    });
    if (!vendor) {
      throw new UnauthorizedException('ملف مقدّم الخدمة غير موجود.');
    }
    if (vendor.registrationStatus === VendorStatus.APPROVED) {
      return;
    }
    if (parseVendorActor(userId).category !== null) {
      throw new ForbiddenException('هذه الفئة موقوفة من الإدارة.');
    }
    const byStatus: Partial<Record<VendorStatus, string>> = {
      [VendorStatus.PENDING_APPROVAL]:
        'طلبك ما زال بانتظار موافقة الإدارة. لا يمكن استخدام التطبيق كمقدّم خدمة قبل الاعتماد من لوحة الإدارة.',
      [VendorStatus.UNDER_REVIEW]:
        'طلبك قيد المراجعة. انتظر موافقة الإدارة قبل استخدام الخدمة بالكامل.',
      [VendorStatus.REJECTED]:
        'تم رفض طلب التسجيل. تواصل مع الدعم لمزيد من التفاصيل.',
      [VendorStatus.SUSPENDED]: 'تم إيقاف حسابك. تواصل مع الإدارة.',
    };
    throw new UnauthorizedException(
      byStatus[vendor.registrationStatus] ??
        'حالة الحساب لا تسمح بالدخول. تواصل مع الدعم.',
    );
  }

  // Vendor Orders Management
  async getVendorOrders(
    vendorId: string,
    status?: OrderStatus,
  ): Promise<Order[]> {
    const where: any = { vendorId };
    if (status) {
      where.status = status;
    }

    return this.orderRepository.find({
      where,
      relations: ['items', 'items.menuItem', 'user', 'address'],
      order: { createdAt: 'DESC' },
    });
  }

  async getVendorOrder(vendorId: string, orderId: string): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id: orderId, vendorId },
      relations: ['items', 'items.menuItem', 'user', 'address', 'payments'],
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    return order;
  }

  async acceptOrder(vendorId: string, orderId: string): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id: orderId, vendorId },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status !== OrderStatus.PENDING) {
      throw new BadRequestException(
        'Order cannot be accepted. Invalid status.',
      );
    }

    order.status = OrderStatus.CONFIRMED;
    return this.orderRepository.save(order);
  }

  async rejectOrder(
    vendorId: string,
    orderId: string,
    _reason: string,
  ): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id: orderId, vendorId },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.status !== OrderStatus.PENDING) {
      throw new BadRequestException(
        'Order cannot be rejected. Invalid status.',
      );
    }

    order.status = OrderStatus.CANCELLED;
    void _reason;
    // TODO: Persist rejection reason on order when a notes/reason column exists
    return this.orderRepository.save(order);
  }

  async updateOrderStatus(
    vendorId: string,
    orderId: string,
    status: OrderStatus,
  ): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id: orderId, vendorId },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    // Validate status transition
    const validTransitions: Record<OrderStatus, OrderStatus[]> = {
      [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
      [OrderStatus.CONFIRMED]: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
      [OrderStatus.PREPARING]: [OrderStatus.READY, OrderStatus.CANCELLED],
      [OrderStatus.READY]: [OrderStatus.OUT_FOR_DELIVERY],
      [OrderStatus.OUT_FOR_DELIVERY]: [OrderStatus.DELIVERED],
      [OrderStatus.DELIVERED]: [],
      [OrderStatus.CANCELLED]: [],
    };

    const allowedStatuses = validTransitions[order.status] || [];
    if (!allowedStatuses.includes(status)) {
      throw new BadRequestException(
        `Cannot change status from ${order.status} to ${status}`,
      );
    }

    order.status = status;
    if (status === OrderStatus.DELIVERED) {
      order.deliveredAt = new Date();
    }

    const savedOrder = await this.orderRepository.save(order);

    // If order status changed to READY, create job offer for drivers
    if (status === OrderStatus.READY) {
      try {
        await this.jobsService.createJobOfferFromOrder(savedOrder.id);
      } catch (error) {
        // Log error but don't fail the status update
        // Job offer might already exist, which is fine
        console.error('Failed to create job offer:', error);
      }
    }

    return savedOrder;
  }

  // Vendor Menu Management
  async getVendorMenu(vendorId: string): Promise<any[]> {
    const menuItems = await this.menuItemRepository.find({
      where: { vendorId },
      order: { createdAt: 'DESC' },
      relations: ['videoAssets'], // Include video assets
    });

    // Transform to ensure price is number and format videoAssets
    return menuItems.map((item) => ({
      id: item.id,
      vendorId: item.vendorId,
      name: item.name,
      description: item.description,
      price:
        item.price === null || item.price === undefined
          ? null
          : typeof item.price === 'string'
            ? parseFloat(item.price)
            : item.price,
      image: item.image,
      isSignature: item.isSignature,
      isAvailable: item.isAvailable,
      profilePromo: item.profilePromo,
      offerKind: item.offerKind,
      circleKey: item.circleKey,
      saleUnit: item.saleUnit,
      orderCount: item.orderCount,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
      videoAssets: [...(item.videoAssets ?? [])]
        .sort((a, b) => {
          if (a.isPrimary && !b.isPrimary) return -1;
          if (!a.isPrimary && b.isPrimary) return 1;
          const statusOrder = (s: string) =>
            s === 'ready' ? 0 : s === 'processing' ? 1 : 2;
          return statusOrder(String(a.status)) - statusOrder(String(b.status));
        })
        .map((video) => ({
          id: video.id,
          menuItemId: video.menuItemId,
          cloudflareAssetId: video.cloudflareAssetId,
          playbackUrl: video.playbackUrl,
          thumbnailUrl: video.thumbnailUrl,
          duration: video.duration,
          status: video.status,
          isPrimary: video.isPrimary,
          createdAt: video.createdAt.toISOString(),
          updatedAt: video.updatedAt.toISOString(),
        })),
    }));
  }

  async addMenuItem(
    vendorId: string,
    data: {
      name: string;
      description?: string;
      price?: number;
      image?: string;
      isSignature?: boolean;
      isAvailable?: boolean;
      /** إعلان تعريفي — صورة اختيارية */
      profilePromo?: boolean;
    },
  ): Promise<MenuItem> {
    await this.assertMenuOfferingTermsAcceptedForAddMenuItem(vendorId);
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
    });
    if (!vendor) {
      throw new NotFoundException('المورّد غير موجود');
    }
    const isHomeCooking = vendor.providerCategory === 'home_cooking';
    const profilePromo = data.profilePromo === true;

    if (isHomeCooking) {
      const desc = (data.description ?? '').trim();
      if (desc.length < 3) {
        throw new BadRequestException(
          'الوصف إلزامي لمطبخ منزلي (ثلاثة أحرف على الأقل)',
        );
      }
      if (!profilePromo && !data.image?.trim()) {
        throw new BadRequestException('صورة الطبق إلزامية لوجبات المعرض');
      }
      if (
        data.price !== undefined &&
        (!Number.isFinite(data.price) || data.price < 0)
      ) {
        throw new BadRequestException('السعر غير صالح');
      }
    } else {
      if (data.price == null || !Number.isFinite(data.price) || data.price < 0.01) {
        throw new BadRequestException('السعر مطلوب (0.01 ر.س على الأقل)');
      }
    }

    const priceCol: number | null = isHomeCooking
      ? data.price !== undefined && Number.isFinite(data.price)
        ? Number(data.price)
        : null
      : Number(data.price);

    const menuItem = this.menuItemRepository.create({
      vendorId,
      name: data.name,
      description: data.description?.trim() || null,
      price: priceCol,
      image: data.image,
      isSignature: data.isSignature || false,
      isAvailable: data.isAvailable ?? true,
      profilePromo: isHomeCooking ? profilePromo : false,
    });

    return this.menuItemRepository.save(menuItem);
  }

  async updateMenuItem(
    vendorId: string,
    menuItemId: string,
    data: {
      name?: string;
      description?: string;
      price?: number | null;
      image?: string;
      isSignature?: boolean;
      isAvailable?: boolean;
    },
  ): Promise<MenuItem> {
    const menuItem = await this.menuItemRepository.findOne({
      where: { id: menuItemId, vendorId },
    });

    if (!menuItem) {
      throw new NotFoundException('Menu item not found');
    }

    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
    });
    const isHomeCooking = vendor?.providerCategory === 'home_cooking';

    if (data.name !== undefined) menuItem.name = data.name;
    if (data.description !== undefined) menuItem.description = data.description;
    if (data.price !== undefined) {
      if (data.price === null) {
        if (!isHomeCooking) {
          throw new BadRequestException('لا يمكن إزالة السعر إلا لمطبخ منزلي');
        }
        menuItem.price = null;
      } else {
        menuItem.price = data.price;
      }
    }
    if (data.image !== undefined) menuItem.image = data.image;
    if (data.isSignature !== undefined) menuItem.isSignature = data.isSignature;
    if (data.isAvailable !== undefined) menuItem.isAvailable = data.isAvailable;

    if (isHomeCooking) {
      const desc = (menuItem.description ?? '').trim();
      if (desc.length < 3) {
        throw new BadRequestException(
          'الوصف إلزامي لمطبخ منزلي (ثلاثة أحرف على الأقل)',
        );
      }
      if (!menuItem.profilePromo && !menuItem.image?.trim()) {
        throw new BadRequestException('صورة الطبق إلزامية لوجبات المعرض');
      }
      if (
        menuItem.price !== null &&
        (!Number.isFinite(Number(menuItem.price)) || Number(menuItem.price) < 0)
      ) {
        throw new BadRequestException('السعر غير صالح');
      }
    } else {
      if (
        menuItem.price === null ||
        !Number.isFinite(Number(menuItem.price)) ||
        Number(menuItem.price) < 0.01
      ) {
        throw new BadRequestException('السعر مطلوب (0.01 ر.س على الأقل)');
      }
    }

    return this.menuItemRepository.save(menuItem);
  }

  async deleteMenuItem(vendorId: string, menuItemId: string): Promise<void> {
    const menuItem = await this.menuItemRepository.findOne({
      where: { id: menuItemId, vendorId },
    });

    if (!menuItem) {
      throw new NotFoundException('Menu item not found');
    }

    await this.menuItemRepository.remove(menuItem);
  }

  /**
   * تعيين توفر الوجبة — إن وُجد isAvailable في الطلب نستخدمه، وإلا نبدّل القيمة الحالية.
   */
  async setMenuItemAvailability(
    vendorId: string,
    menuItemId: string,
    isAvailable?: boolean,
  ): Promise<MenuItem> {
    const menuItem = await this.menuItemRepository.findOne({
      where: { id: menuItemId, vendorId },
    });

    if (!menuItem) {
      throw new NotFoundException('Menu item not found');
    }

    if (typeof isAvailable === 'boolean') {
      menuItem.isAvailable = isAvailable;
    } else {
      menuItem.isAvailable = !menuItem.isAvailable;
    }
    return this.menuItemRepository.save(menuItem);
  }

  // Vendor Analytics
  async getVendorAnalytics(vendorId: string, startDate?: Date, endDate?: Date) {
    const whereConditions: any = { vendorId };

    if (startDate && endDate) {
      whereConditions.createdAt = Between(startDate, endDate);
    } else if (startDate) {
      whereConditions.createdAt = MoreThanOrEqual(startDate);
    } else if (endDate) {
      whereConditions.createdAt = LessThanOrEqual(endDate);
    }

    const orders = await this.orderRepository.find({
      where: whereConditions,
      relations: ['items', 'items.menuItem'],
    });

    const hcWhere: any = {
      vendorId,
      requestType: In([
        EventRequestType.HOME_COOKING,
        EventRequestType.POPULAR_COOKING,
        EventRequestType.GRILLING,
      ]),
    };
    if (startDate && endDate) {
      hcWhere.createdAt = Between(startDate, endDate);
    } else if (startDate) {
      hcWhere.createdAt = MoreThanOrEqual(startDate);
    } else if (endDate) {
      hcWhere.createdAt = LessThanOrEqual(endDate);
    }

    const paidServiceEventRows = await this.eventRequestRepository.find({
      where: hcWhere,
    });

    const totalOrders = orders.length;
    const revenueDelivered = orders
      .filter((o) => o.status === OrderStatus.DELIVERED)
      .reduce((sum, o) => sum + parseFloat(o.total.toString()), 0);

    const completedDeliveryOrders = orders.filter(
      (o) => o.status === OrderStatus.DELIVERED,
    ).length;

    const paidCompleted = paidServiceEventRows.filter(
      (r) => r.status === EventRequestStatus.COMPLETED,
    );
    const completedPaidServiceEvents = paidCompleted.length;
    const revenuePaidServiceEvents = paidCompleted.reduce((sum, r) => {
      if (r.quotedAmount == null) return sum;
      const q = parseFloat(String(r.quotedAmount));
      return sum + (Number.isFinite(q) ? q : 0);
    }, 0);

    const totalRevenue = revenueDelivered + revenuePaidServiceEvents;

    /** طلبات السلة/التوصيل النشطة (قبل التسليم النهائي) */
    const pendingCartPipeline = orders.filter((o) =>
      [
        OrderStatus.PENDING,
        OrderStatus.CONFIRMED,
        OrderStatus.PREPARING,
        OrderStatus.READY,
        OrderStatus.OUT_FOR_DELIVERY,
      ].includes(o.status),
    ).length;

    /** طلبات طبخ منزلي لم تُغلق بعد */
    const pendingPaidServicePipeline = paidServiceEventRows.filter((r) =>
      [
        EventRequestStatus.PENDING,
        EventRequestStatus.QUOTED,
        EventRequestStatus.PAYMENT_PENDING,
        EventRequestStatus.ACCEPTED,
        EventRequestStatus.READY,
        EventRequestStatus.HANDED_OVER,
      ].includes(r.status),
    ).length;

    const pendingOrders = pendingCartPipeline + pendingPaidServicePipeline;

    const completedOrders =
      completedDeliveryOrders + completedPaidServiceEvents;

    const menuItemsCount = await this.menuItemRepository.count({
      where: { vendorId },
    });

    const preparingOrders = orders.filter(
      (o) => o.status === OrderStatus.PREPARING,
    ).length;
    const readyOrders = orders.filter(
      (o) => o.status === OrderStatus.READY,
    ).length;

    // Top menu items
    const itemCounts: Record<
      string,
      { name: string; count: number; revenue: number }
    > = {};
    orders.forEach((order) => {
      if (order.items) {
        order.items.forEach((item) => {
          const menuItemId = item.menuItem?.id || 'unknown';
          if (!itemCounts[menuItemId]) {
            itemCounts[menuItemId] = {
              name: item.menuItem?.name || 'Unknown',
              count: 0,
              revenue: 0,
            };
          }
          itemCounts[menuItemId].count += item.quantity;
          itemCounts[menuItemId].revenue +=
            parseFloat(item.price.toString()) * item.quantity;
        });
      }
    });

    const topItems = Object.values(itemCounts)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const completedCountForAvg = completedOrders;
    const averageOrderValue =
      completedCountForAvg > 0 ? totalRevenue / completedCountForAvg : 0;

    return {
      totalOrders,
      totalRevenue,
      pendingOrders,
      preparingOrders,
      readyOrders,
      topItems,
      averageOrderValue,
      /** حقول يتوقعها تطبيق المزوّد (لوحة التحكم / التحليلات) */
      completedOrders,
      menuItemsCount,
    };
  }

  // Vendor Staff Management
  async getVendorStaff(vendorId: string): Promise<VendorStaff[]> {
    return this.staffRepository.find({
      where: { vendorId },
      relations: ['user'],
      order: { createdAt: 'DESC' },
    });
  }

  async addStaff(
    vendorId: string,
    data: {
      email: string;
      name: string;
      phone: string;
      role: StaffRole;
      permissions?: string[];
    },
  ): Promise<VendorStaff> {
    if (await groupOwnerUserId(this.vendorRepository.manager, vendorId)) {
      throw new ForbiddenException('إضافة فريق غير متاحة لهذا الحساب');
    }
    // Check if user exists
    let user = await this.userRepository.findOne({
      where: { email: data.email },
    });

    if (user && (await this.vendorRepository.manager.query('SELECT 1 FROM multi_category_grants WHERE user_id = $1', [user.id])).length) {
      throw new ConflictException('لا يمكن إضافة هذا الحساب إلى فريق مطبخ آخر');
    }

    if (!user) {
      // Create new user account for staff
      user = this.userRepository.create({
        email: data.email,
        phone: data.phone,
        name: data.name,
      });
      user = await this.userRepository.save(user);
    }

    // Check if staff already exists for this vendor
    const existingStaff = await this.staffRepository.findOne({
      where: { vendorId, userId: user.id },
    });

    if (existingStaff) {
      throw new ConflictException(
        'Staff member already exists for this vendor',
      );
    }

    const staff = this.staffRepository.create({
      vendorId,
      userId: user.id,
      role: data.role,
      permissions: data.permissions || [],
      isActive: true,
    });

    return this.staffRepository.save(staff);
  }

  async updateStaff(
    vendorId: string,
    staffId: string,
    data: {
      role?: StaffRole;
      permissions?: string[];
      isActive?: boolean;
    },
  ): Promise<VendorStaff> {
    const staff = await this.staffRepository.findOne({
      where: { id: staffId, vendorId },
    });

    if (!staff) {
      throw new NotFoundException('Staff member not found');
    }

    if (data.role !== undefined) staff.role = data.role;
    if (data.permissions !== undefined) staff.permissions = data.permissions;
    if (data.isActive !== undefined) staff.isActive = data.isActive;

    return this.staffRepository.save(staff);
  }

  async removeStaff(vendorId: string, staffId: string): Promise<void> {
    const staff = await this.staffRepository.findOne({
      where: { id: staffId, vendorId },
    });

    if (!staff) {
      throw new NotFoundException('Staff member not found');
    }

    // Don't allow removing owner
    if (staff.role === StaffRole.OWNER) {
      throw new BadRequestException('Cannot remove owner');
    }

    await this.staffRepository.remove(staff);
  }

  getOnboardingJwtScope(): string {
    return VENDOR_ONBOARDING_JWT_SCOPE;
  }

  getRequiredLegalDocumentVersion(): string {
    return (
      this.configService.get<string>(LEGAL_TERMS_VERSION_ENV) ||
      DEFAULT_LEGAL_TERMS_VERSION
    );
  }

  /** يُسمح بتوكن الإكمال طالما الحساب لم يُعتمد بعد */
  async isOnboardingTokenStillValid(vendorId: string): Promise<boolean> {
    const v = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: ['id', 'registrationStatus'],
    });
    return (
      !!v &&
      v.registrationStatus !== VendorStatus.APPROVED &&
      v.registrationStatus !== VendorStatus.REJECTED
    );
  }

  async assertOnboardingJwtAllowed(userId: string): Promise<void> {
    const vid = await this.getVendorIdByUserId(userId);
    if (!vid) {
      throw new UnauthorizedException();
    }
    const ok = await this.isOnboardingTokenStillValid(vid);
    if (!ok) {
      throw new UnauthorizedException(
        'انتهت مرحلة إكمال التسجيل. إن كان حسابك معتمداً استخدم تسجيل الدخول العادي.',
      );
    }
  }

  /**
   * قبل اعتماد الإدارة: يكفي وجود مالك مرتبط.
   * التحقق من البريد وقبول اللوائح تُفرض لاحقاً على العمليات (وجبات، فيديو، …).
   */
  async assertVendorComplianceForAdminApproval(vendorId: string): Promise<void> {
    const ownerStaff = await this.staffRepository.findOne({
      where: { vendorId, role: StaffRole.OWNER },
    });
    if (!ownerStaff) {
      throw new BadRequestException('لا يوجد مالك مسجّل لهذا المقدّم.');
    }
  }

  /**
   * بعد اعتماد الإدارة — لإضافة وجبات، رفع فيديو، شهادات بصور، إلخ.
   * التحقق من البريد (OTP) غير مُشترط حالياً؛ يبقى قبول اللوائح على المنصّة.
   */
  async assertVendorOperationalCompliance(userId: string): Promise<void> {
    const vendorId = await this.getVendorIdByUserId(userId);
    if (!vendorId) {
      throw new ForbiddenException('هذا الحساب غير مرتبط بملف مقدّم خدمة.');
    }
    const ownerStaff = await this.staffRepository.findOne({
      where: { vendorId, role: StaffRole.OWNER },
    });
    if (!ownerStaff && !(await isSecondaryKitchen(this.vendorRepository.manager, vendorId))) {
      throw new ForbiddenException('لا يوجد مالك مسجّل لهذا المقدّم.');
    }
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: ['id', 'legalAcceptedAt'],
    });
    if (!vendor?.legalAcceptedAt) {
      throw new ForbiddenException(
        'اقبل اللوائح/الاتفاقية من التطبيق قبل إضافة الوجبات أو رفع الفيديو.',
      );
    }
  }

  async getVendorOnboardingSnapshotForAdmin(vendorId: string): Promise<{
    ownerEmailVerified: boolean;
    ownerEmailVerifiedAt: Date | null;
    legalAccepted: boolean;
    legalAcceptedAt: Date | null;
    legalDocumentVersion: string | null;
    requiredLegalDocumentVersion: string;
  }> {
    const ownerStaff = await this.staffRepository.findOne({
      where: { vendorId, role: StaffRole.OWNER },
    });
    const ownerUserId = ownerStaff?.userId ?? (await groupOwnerUserId(this.vendorRepository.manager, vendorId));
    const ownerUser = ownerUserId
      ? await this.userRepository.findOne({
          where: { id: ownerUserId },
          select: ['id', 'emailVerifiedAt'],
        })
      : null;
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: ['legalAcceptedAt', 'legalDocumentVersion'],
    });
    return {
      ownerEmailVerified: !!ownerUser?.emailVerifiedAt,
      ownerEmailVerifiedAt: ownerUser?.emailVerifiedAt ?? null,
      legalAccepted: !!vendor?.legalAcceptedAt,
      legalAcceptedAt: vendor?.legalAcceptedAt ?? null,
      legalDocumentVersion: vendor?.legalDocumentVersion ?? null,
      requiredLegalDocumentVersion: this.getRequiredLegalDocumentVersion(),
    };
  }

  async requestVendorEmailVerificationOtp(userId: string): Promise<{
    sent: boolean;
    message: string;
    code?: string;
  }> {
    const vendorId = await this.getVendorIdByUserId(userId);
    if (!vendorId) {
      throw new NotFoundException('مقدّم خدمة غير مرتبط بهذا الحساب');
    }
    const user = await this.userRepository.findOne({ where: { id: userId } });
    const email = user?.email?.trim().toLowerCase();
    if (!email) {
      throw new BadRequestException('لا يوجد بريد إلكتروني على الحساب');
    }
    if (user.emailVerifiedAt) {
      throw new BadRequestException('البريد مُحقق مسبقاً');
    }
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    this.vendorEmailOtpCache.set(email, {
      code,
      expiresAt: Date.now() + this.EMAIL_OTP_TTL_MS,
      attempts: 0,
    });
    setTimeout(() => {
      this.vendorEmailOtpCache.delete(email);
    }, this.EMAIL_OTP_TTL_MS);

    const sent = await this.emailService.sendOtp(email, code);
    if (!sent) {
      this.logger.warn(`Vendor email OTP not sent (email disabled?): ${email}`);
    }

    const whitelistRaw =
      this.configService.get<string>('OTP_DEV_WHITELIST') ??
      process.env.OTP_DEV_WHITELIST ??
      '';
    const forceRaw =
      this.configService.get<string>('OTP_FORCE_WHITELIST') ??
      process.env.OTP_FORCE_WHITELIST ??
      '';
    const inWhitelist = whitelistRaw
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
      .includes(email);
    const inForceList = forceRaw
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
      .includes(email);
    const nodeEnv = this.configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
    const shouldReturnOtp =
      (!this.emailService.isConfigured() &&
        (nodeEnv === 'development' || inWhitelist)) ||
      inForceList;

    return {
      sent,
      message: sent
        ? 'تم إرسال رمز التحقق إلى بريدك.'
        : 'تعذّر إرسال البريد. تأكد من إعدادات الخادم أو جرّب لاحقاً.',
      ...(shouldReturnOtp ? { code } : {}),
    };
  }

  async confirmVendorEmailWithOtp(userId: string, code: string): Promise<void> {
    const vendorId = await this.getVendorIdByUserId(userId);
    if (!vendorId) {
      throw new NotFoundException('مقدّم خدمة غير مرتبط بهذا الحساب');
    }
    const user = await this.userRepository.findOne({ where: { id: userId } });
    const email = user?.email?.trim().toLowerCase();
    if (!email) {
      throw new BadRequestException('لا يوجد بريد');
    }
    if (user.emailVerifiedAt) {
      return;
    }
    const entry = this.vendorEmailOtpCache.get(email);
    if (!entry || Date.now() > entry.expiresAt) {
      this.vendorEmailOtpCache.delete(email);
      throw new BadRequestException('الرمز منتهٍ أو غير صالح. اطلب رمزاً جديداً.');
    }
    if (entry.attempts >= this.EMAIL_OTP_MAX_ATTEMPTS) {
      this.vendorEmailOtpCache.delete(email);
      throw new BadRequestException('تجاوزت عدد المحاولات. اطلب رمزاً جديداً.');
    }
    entry.attempts += 1;
    if (entry.code !== code.trim()) {
      if (entry.attempts >= this.EMAIL_OTP_MAX_ATTEMPTS) {
        this.vendorEmailOtpCache.delete(email);
      }
      throw new BadRequestException('رمز التحقق غير صحيح.');
    }
    this.vendorEmailOtpCache.delete(email);
    user.emailVerifiedAt = new Date();
    user.isVerified = true;
    await this.userRepository.save(user);
    await activateDesignationIfReady(this.vendorRepository.manager, userId);
  }

  async acceptVendorLegalDocument(
    userId: string,
    documentVersion: string,
  ): Promise<void> {
    const required = this.getRequiredLegalDocumentVersion().trim();
    if ((documentVersion || '').trim() !== required) {
      throw new BadRequestException(
        `يجب الموافقة على إصدار اللوائح الحالي (${required}).`,
      );
    }
    const vendorId = await this.getVendorIdByUserId(userId);
    if (!vendorId) {
      throw new NotFoundException('مقدّم خدمة غير مرتبط بهذا الحساب');
    }
    const vendor = await this.vendorRepository.findOne({ where: { id: vendorId } });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    vendor.legalAcceptedAt = new Date();
    vendor.legalDocumentVersion = required;
    await this.vendorRepository.save(vendor);
    await syncGroupFromPrimary(this.vendorRepository.manager, vendor);
  }

  async getVendorOnboardingChecklist(userId: string): Promise<{
    emailVerified: boolean;
    emailVerifiedAt: Date | null;
    legalAccepted: boolean;
    legalAcceptedAt: Date | null;
    legalDocumentVersion: string | null;
    requiredLegalDocumentVersion: string;
    registrationStatus: string;
    vendorId: string;
  }> {
    const vendorId = await this.getVendorIdByUserId(userId);
    if (!vendorId) {
      throw new NotFoundException('مقدّم خدمة غير مرتبط بهذا الحساب');
    }
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: [
        'id',
        'registrationStatus',
        'legalAcceptedAt',
        'legalDocumentVersion',
      ],
    });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: ['emailVerifiedAt'],
    });
    return {
      emailVerified: !!user?.emailVerifiedAt,
      emailVerifiedAt: user?.emailVerifiedAt ?? null,
      legalAccepted: !!vendor.legalAcceptedAt,
      legalAcceptedAt: vendor.legalAcceptedAt,
      legalDocumentVersion: vendor.legalDocumentVersion,
      requiredLegalDocumentVersion: this.getRequiredLegalDocumentVersion(),
      registrationStatus: vendor.registrationStatus,
      vendorId,
    };
  }

  getRequiredMenuOfferingTermsVersion(): string {
    const fromEnv = this.configService
      .get<string>(GENERAL_MENU_OFFERING_TERMS_VERSION_ENV)
      ?.trim();
    return fromEnv || DEFAULT_GENERAL_MENU_OFFERING_TERMS_VERSION;
  }

  async getMenuOfferingTermsStatus(vendorId: string): Promise<{
    requiredVersion: string;
    acceptedAt: Date | null;
    acceptedVersion: string | null;
    isCurrent: boolean;
  }> {
    const required = this.getRequiredMenuOfferingTermsVersion();
    const v = await this.vendorRepository.findOne({
      where: { id: vendorId },
      select: [
        'id',
        'menuOfferingTermsAcceptedAt',
        'menuOfferingTermsVersion',
      ],
    });
    const acceptedVersion = v?.menuOfferingTermsVersion?.trim() ?? null;
    const isCurrent =
      !!v?.menuOfferingTermsAcceptedAt && acceptedVersion === required;
    return {
      requiredVersion: required,
      acceptedAt: v?.menuOfferingTermsAcceptedAt ?? null,
      acceptedVersion,
      isCurrent,
    };
  }

  async acceptMenuOfferingTerms(
    vendorId: string,
    documentVersion: string,
  ): Promise<void> {
    const required = this.getRequiredMenuOfferingTermsVersion();
    if ((documentVersion || '').trim() !== required) {
      throw new BadRequestException(
        `يجب الموافقة على إصدار الشروط الحالي (${required}).`,
      );
    }
    const vendor = await this.vendorRepository.findOne({
      where: { id: vendorId },
    });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    vendor.menuOfferingTermsAcceptedAt = new Date();
    vendor.menuOfferingTermsVersion = required;
    await this.vendorRepository.save(vendor);
    const em = this.vendorRepository.manager;
    if (await isSecondaryKitchen(em, vendorId)) {
      await em.query(
        `UPDATE vendors SET menu_offering_terms_accepted_at = $2, menu_offering_terms_version = $3
         WHERE id IN (SELECT vendor_id FROM multi_category_kitchens WHERE user_id = $1)`,
        [await groupOwnerUserId(em, vendorId), vendor.menuOfferingTermsAcceptedAt, required],
      );
    } else {
      await syncGroupFromPrimary(em, vendor);
    }
  }

  async assertMenuOfferingTermsAcceptedForAddMenuItem(
    vendorId: string,
  ): Promise<void> {
    const { isCurrent } = await this.getMenuOfferingTermsStatus(vendorId);
    if (!isCurrent) {
      throw new BadRequestException(
        'يجب الموافقة على الشروط العامة لعرض الوجبات قبل إضافة وجبة.',
      );
    }
  }

  /** مالك المنشأة فقط (صف staff بدور owner). */
  async findStaffOwnerVendorId(userId: string): Promise<string | null> {
    const row = await this.staffRepository.findOne({
      where: { userId, role: StaffRole.OWNER },
      select: ['vendorId'],
    });
    return row?.vendorId ?? null;
  }

  async hasAnyVendorStaff(userId: string): Promise<boolean> {
    const n = await this.staffRepository.count({ where: { userId } });
    return n > 0;
  }

  async removeAllStaffMembershipsForUser(userId: string): Promise<void> {
    await this.staffRepository.delete({ userId });
  }

  /**
   * حذف منشأة مقدّم الخدمة بالكامل من قبل المالك (بدون طلبات/ارتباطات تمنع الحذف).
   * يحذف سجلات المستخدمين المرتبطين كفريق لتلك المنشأة.
   */
  async deleteVendorBusinessByOwnerUserId(userId: string): Promise<void> {
    const vendorId = await this.findStaffOwnerVendorId(userId);
    if (!vendorId) {
      throw new ForbiddenException(
        'يمكن لمالك الحساب فقط حذف منشأة مقدّم الخدمة بالكامل.',
      );
    }

    const vendor = await this.vendorRepository.findOne({ where: { id: vendorId } });
    if (!vendor) {
      throw new NotFoundException('مقدّم الخدمة غير موجود');
    }

    await assertNotProtectedAccount(this.vendorRepository.manager, vendorId);

    const orderCount = await this.orderRepository.count({
      where: { vendorId },
    });
    if (orderCount > 0) {
      throw new BadRequestException(
        'لا يمكن حذف الحساب تلقائياً مع وجود طلبات مرتبطة بمنشأتك. تواصل مع الدعم لإتمام الإغلاق.',
      );
    }

    const [evReqV, pevReqV, offersV] = await Promise.all([
      this.eventRequestRepository.count({ where: { vendorId } }),
      this.privateEventRequestRepository.count({ where: { vendorId } }),
      this.eventOfferRepository.count({ where: { vendorId } }),
    ]);
    if (evReqV + pevReqV + offersV > 0) {
      throw new BadRequestException(
        'لا يمكن الحذف: يوجد طلبات أو عروض مناسبات مرتبطة بهذا المقدّم.',
      );
    }

    const staff = await this.staffRepository.find({ where: { vendorId } });
    const userIds = [...new Set(staff.map((s) => s.userId))];

    for (const uid of userIds) {
      const driver = await this.driverRepository.findOne({
        where: { userId: uid },
      });
      if (driver) {
        throw new BadRequestException(
          'لا يمكن الحذف: أحد الحسابات مرتبط كسائق.',
        );
      }
      const custOrders = await this.orderRepository.count({
        where: { userId: uid },
      });
      if (custOrders > 0) {
        throw new BadRequestException(
          'لا يمكن الحذف: أحد حسابات الفريق له طلبات كعميل.',
        );
      }
      const evU = await this.eventRequestRepository.count({
        where: { userId: uid },
      });
      const pevU = await this.privateEventRequestRepository.count({
        where: { userId: uid },
      });
      if (evU + pevU > 0) {
        throw new BadRequestException(
          'لا يمكن الحذف: أحد الحسابات له طلبات مناسبات كعميل.',
        );
      }
    }

    await this.vendorRepository.manager.transaction(async (em) => {
      await em.delete(EventOffer, { vendorId });
      await em.delete(EventRequest, { vendorId });
      await em.delete(PrivateEventRequest, { vendorId });
      await em.delete(Vendor, { id: vendorId });
      for (const uid of userIds) {
        await em.delete(User, { id: uid });
      }
    });
  }
}
