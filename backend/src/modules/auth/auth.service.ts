import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { User } from '../users/entities/user.entity';
import { Order } from '../orders/entities/order.entity';
import { Cart } from '../cart/entities/cart.entity';
import { CartItem } from '../cart/entities/cart-item.entity';
import { Address } from '../addresses/entities/address.entity';
import { UsersService } from '../users/users.service';
import { OtpCacheService } from './services/otp-cache.service';
import { VendorsService } from '../vendors/vendors.service';
import { EmailService } from '../email/email.service';

@Injectable()
export class AuthService {
  private readonly PIN_SALT_ROUNDS = 10;
  private readonly logger = new Logger(AuthService.name);
  private readonly vendorPwResetCooldownMs = 60_000;
  private readonly vendorPwResetLastRequest = new Map<string, number>();

  constructor(
    private readonly jwtService: JwtService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(Cart)
    private readonly cartRepository: Repository<Cart>,
    @InjectRepository(CartItem)
    private readonly cartItemRepository: Repository<CartItem>,
    @InjectRepository(Address)
    private readonly addressRepository: Repository<Address>,
    private readonly usersService: UsersService,
    private readonly otpCacheService: OtpCacheService,
    private readonly vendorsService: VendorsService,
    private readonly emailService: EmailService,
  ) {}

  async requestOtp(identifier: string) {
    const trimmed = identifier?.trim();
    if (!trimmed) {
      throw new BadRequestException('Phone or email is required');
    }
    const isEmail = trimmed.includes('@');
    if (isEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        throw new BadRequestException('Invalid email format');
      }
    } else {
      if (trimmed.length < 10 || !/^[0-9]{10,15}$/.test(trimmed)) {
        throw new BadRequestException('Invalid phone number');
      }
    }

    const TEST_PHONE = '0500756756';
    const TEST_EMAIL = 'test@example.com';
    const TEST_OTP = '123456';

    let otp: string;
    if (trimmed === TEST_PHONE || trimmed === TEST_EMAIL) {
      otp = TEST_OTP;
    } else {
      otp = this.otpCacheService.generateOtp();
    }

    this.otpCacheService.storeOtp(trimmed, otp);
    this.logger.log(`OTP generated for ${trimmed}`);

    if (isEmail) {
      if (this.emailService.isConfigured()) {
        const sent = await this.emailService.sendOtp(trimmed, otp);
        const forceRaw = process.env.OTP_FORCE_WHITELIST ?? '';
        const inForceList = forceRaw
          .split(',')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean)
          .includes(trimmed.toLowerCase());
        if (!sent && !inForceList) {
          throw new InternalServerErrorException(
            'فشل إرسال رمز التحقق إلى بريدك. حاول مرة أخرى.',
          );
        }
      } else {
        // Email service not configured - fallback for testing only
        if (process.env.NODE_ENV === 'production') {
          throw new InternalServerErrorException(
            'خدمة البريد غير مهيأة. يرجى الاتصال بالدعم.',
          );
        }
        const whitelistRaw = process.env.OTP_DEV_WHITELIST ?? '';
        const whitelist = whitelistRaw
          .split(',')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean);
        const inWhitelist = whitelist.includes(trimmed.toLowerCase());
        if (!inWhitelist) {
          this.logger.warn(
            `OTP for ${trimmed}: Set RESEND_API_KEY to send emails, or add to OTP_DEV_WHITELIST for testing`,
          );
        }
      }
    }
    // Return OTP in response: (a) when email not sent, or (b) OTP_FORCE_WHITELIST (when Resend accepts but email doesn't arrive - spam/Outlook)
    const whitelistRaw = process.env.OTP_DEV_WHITELIST ?? '';
    const forceRaw = process.env.OTP_FORCE_WHITELIST ?? '';
    const whitelist = whitelistRaw
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const forceList = forceRaw
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const inWhitelist = whitelist.includes(trimmed.toLowerCase());
    const inForceList = forceList.includes(trimmed.toLowerCase());
    const shouldReturnOtp =
      (isEmail &&
        !this.emailService.isConfigured() &&
        (process.env.NODE_ENV === 'development' || inWhitelist)) ||
      (isEmail && inForceList);

    return {
      message: 'OTP sent successfully',
      expiresIn: 300,
      otp: shouldReturnOtp ? otp : undefined,
    };
  }

  async verifyOtp(identifier: string, code: string) {
    const trimmed = identifier?.trim();
    if (!trimmed || !code) {
      throw new BadRequestException('Phone/email and code are required');
    }

    const isValid = this.otpCacheService.verifyOtp(trimmed, code);
    if (!isValid) {
      throw new UnauthorizedException('Invalid or expired OTP');
    }

    let user = await this.usersService.findByIdentifier(trimmed);
    if (!user) {
      const isEmail = trimmed.includes('@');
      user = await this.usersService.create({
        phone: trimmed,
        ...(isEmail ? { email: trimmed } : {}),
        isVerified: true,
        isActive: true,
      });
    } else {
      user.isVerified = true;
      await this.userRepository.save(user);
    }

    const linkedVendorId = await this.vendorsService.getVendorIdByUserId(
      user.id,
    );
    if (linkedVendorId) {
      await this.vendorsService.assertVendorApprovedForApiAccess(user.id);
    }

    const payload = {
      sub: user.id,
      userId: user.id,
      ...(linkedVendorId ? { vendorId: linkedVendorId } : {}),
      ...(user.phone ? { phone: user.phone } : {}),
      ...(user.email ? { email: user.email } : {}),
    };
    const accessToken = this.jwtService.sign(payload);
    const refreshToken = this.jwtService.sign(payload, { expiresIn: '30d' });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        phone: user.phone ?? null,
        name: user.name ?? null,
        email: user.email ?? null,
        isVerified: user.isVerified,
      },
    };
  }

  async setPin(userId: string, pin: string) {
    // Validate PIN (4 digits)
    if (!pin || pin.length !== 4 || !/^\d{4}$/.test(pin)) {
      throw new BadRequestException('PIN must be 4 digits');
    }

    // Find user
    const user = await this.usersService.findById(userId);

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (await this.vendorsService.hasMultiCategoryRecord(userId)) {
      throw new UnauthorizedException('غيّر كلمة المرور من إعدادات الحساب.');
    }

    // Hash PIN
    const pinHash = await bcrypt.hash(pin, this.PIN_SALT_ROUNDS);

    // Update user
    user.pinHash = pinHash;
    await this.userRepository.save(user);

    return {
      message: 'PIN set successfully',
    };
  }

  async verifyPin(identifier: string, pin: string) {
    const trimmed = identifier?.trim();
    if (!trimmed || !pin) {
      throw new BadRequestException('Phone/email and PIN are required');
    }
    if (pin.length !== 4 || !/^\d{4}$/.test(pin)) {
      throw new BadRequestException('PIN must be 4 digits');
    }

    const user = await this.usersService.findByIdentifier(trimmed);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    if (!user.pinHash) {
      throw new BadRequestException('PIN not set. Please set PIN first.');
    }

    const isPinValid = await bcrypt.compare(pin, user.pinHash);
    if (!isPinValid) {
      throw new UnauthorizedException('Invalid PIN');
    }

    const linkedVendorId = await this.vendorsService.getVendorIdByUserId(
      user.id,
    );
    if (linkedVendorId) {
      await this.vendorsService.assertVendorApprovedForApiAccess(user.id);
    }

    const payload = {
      sub: user.id,
      userId: user.id,
      ...(linkedVendorId ? { vendorId: linkedVendorId } : {}),
      ...(user.phone ? { phone: user.phone } : {}),
      ...(user.email ? { email: user.email } : {}),
    };
    const accessToken = this.jwtService.sign(payload);
    const refreshToken = this.jwtService.sign(payload, { expiresIn: '30d' });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        phone: user.phone ?? null,
        name: user.name ?? null,
        email: user.email ?? null,
        isVerified: user.isVerified,
      },
    };
  }

  async refreshToken(refreshToken: string) {
    if (!refreshToken) {
      throw new BadRequestException('Refresh token is required');
    }

    try {
      const payload = this.jwtService.verify(refreshToken) as {
        sub?: string;
        userId?: string;
        vendorId?: string;
        phone?: string;
        email?: string;
        scope?: string;
      };

      // Verify user still exists
      const user = await this.usersService.findById(
        payload.sub || payload.userId,
      );

      if (!user || !user.isActive) {
        throw new UnauthorizedException('User not found or inactive');
      }

      const isOnboardingRefresh =
        payload.scope === this.vendorsService.getOnboardingJwtScope();

      const vendorIdFromDb = await this.vendorsService.getVendorIdByUserId(
        user.id,
      );

      if (!isOnboardingRefresh && !payload.vendorId && (await this.vendorsService.hasMultiCategoryRecord(user.id))) {
        throw new UnauthorizedException('سجّل الدخول من جديد.');
      }

      if (isOnboardingRefresh) {
        if (!vendorIdFromDb) {
          throw new UnauthorizedException('Invalid onboarding session');
        }
        const ok = await this.vendorsService.isOnboardingTokenStillValid(
          vendorIdFromDb,
        );
        if (!ok) {
          throw new UnauthorizedException(
            'انتهت صلاحية مرحلة إكمال التسجيل. سجّل الدخول بعد اعتماد حسابك.',
          );
        }
      }

      const newPayload = {
        sub: user.id,
        userId: user.id,
        ...(isOnboardingRefresh
          ? { scope: this.vendorsService.getOnboardingJwtScope() }
          : {}),
        ...(user.phone ? { phone: user.phone } : {}),
        ...(user.email ? { email: user.email } : {}),
        ...(!isOnboardingRefresh && vendorIdFromDb
          ? { vendorId: vendorIdFromDb }
          : {}),
      };

      return {
        accessToken: this.jwtService.sign(newPayload),
        refreshToken: this.jwtService.sign(newPayload, { expiresIn: '30d' }),
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }

  async logout() {
    // In a production app, you might want to:
    // - Store refresh tokens in a blacklist
    // - Clear session data
    // For now, client-side token removal is sufficient
    return {
      message: 'Logged out successfully',
    };
  }

  /**
   * تحقق JWT: مستخدم نشط. تقييد «مقدّم معتمد فقط» يُطبَّق عبر [ApprovedVendorGuard] على المسارات الحساسة،
   * بينما يبقى جلب البروفايل متاحاً لمن هم قيد الموافقة أو مرفوعين لعرض الحالة في التطبيق.
   */
  async validateJwtPayload(payload: {
    sub?: string;
    userId?: string;
    scope?: string;
  }): Promise<User> {
    const userId = payload.sub || payload.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    const user = await this.usersService.findById(userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException();
    }
    if (payload.scope === this.vendorsService.getOnboardingJwtScope()) {
      await this.vendorsService.assertOnboardingJwtAllowed(userId);
      return user;
    }
    // جلسات ما قبل ربط الحساب المحمي بمطبخه لا ترث صلاحياته.
    if (!(payload as { vendorId?: string }).vendorId && (await this.vendorsService.hasMultiCategoryRecord(userId))) {
      throw new UnauthorizedException();
    }
    const linkedVendorId = await this.vendorsService.getVendorIdByUserId(userId);
    if (linkedVendorId) {
      const tokenVid = (payload as { vendorId?: string }).vendorId;
      if (tokenVid === linkedVendorId) {
        return user;
      }
      if (tokenVid == null || tokenVid === '') {
        await this.vendorsService.assertVendorApprovedForApiAccess(userId);
        return user;
      }
      throw new UnauthorizedException();
    }
    return user;
  }

  async customerRegister(name: string, email: string, password: string) {
    const nameTrim = (name || '').trim();
    const emailNorm = (email || '').trim().toLowerCase();
    const passwordTrim = (password || '').trim();
    if (!nameTrim) throw new BadRequestException('الاسم مطلوب.');
    if (!emailNorm) throw new BadRequestException('البريد الإلكتروني مطلوب.');
    if (!passwordTrim) throw new BadRequestException('الرمز السري مطلوب.');
    if (passwordTrim.length < 6)
      throw new BadRequestException(
        'الرمز السري يجب أن يكون 6 أحرف على الأقل.',
      );
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm))
      throw new BadRequestException('بريد إلكتروني غير صحيح.');

    const existing = await this.userRepository
      .createQueryBuilder('u')
      .where('LOWER(TRIM(u.email)) = :email', { email: emailNorm })
      .getOne();
    if (existing)
      throw new BadRequestException(
        'البريد مسجّل مسبقاً. سجّل الدخول أو استخدم بريداً آخر.',
      );

    const hashedPassword = await bcrypt.hash(
      passwordTrim,
      this.PIN_SALT_ROUNDS,
    );
    const user = await this.usersService.create({
      phone: null,
      email: emailNorm,
      name: nameTrim,
      pinHash: hashedPassword,
      isVerified: true,
      isActive: true,
    });

    const payload = { sub: user.id, userId: user.id, email: user.email };
    return {
      accessToken: this.jwtService.sign(payload),
      refreshToken: this.jwtService.sign(payload, { expiresIn: '30d' }),
      expiresIn: 3600,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
      },
    };
  }

  async customerLogin(email: string, password: string) {
    const emailNorm = (email || '').trim().toLowerCase();
    const passwordTrim = (password || '').trim();
    if (!emailNorm) throw new UnauthorizedException('البريد الإلكتروني مطلوب.');
    if (!passwordTrim) throw new UnauthorizedException('الرمز السري مطلوب.');

    const user = await this.userRepository
      .createQueryBuilder('u')
      .where('LOWER(TRIM(u.email)) = :email', { email: emailNorm })
      .getOne();
    if (!user)
      throw new UnauthorizedException(
        'البريد غير مسجّل. سجّل حساباً جديداً أولاً.',
      );
    if (!user.pinHash)
      throw new UnauthorizedException('هذا الحساب غير مضبوط. تواصل مع الدعم.');

    const vendorId = await this.vendorsService.getVendorIdByUserId(user.id);
    if (vendorId)
      throw new UnauthorizedException(
        'هذا حساب مقدم خدمة. استخدم تطبيق المورد.',
      );

    const isPasswordValid = await bcrypt.compare(passwordTrim, user.pinHash);
    if (!isPasswordValid)
      throw new UnauthorizedException('الرمز السري غير صحيح.');

    const payload = { sub: user.id, userId: user.id, email: user.email };
    return {
      accessToken: this.jwtService.sign(payload),
      refreshToken: this.jwtService.sign(payload, { expiresIn: '30d' }),
      expiresIn: 3600,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
      },
    };
  }

  async vendorLogin(email: string, password: string) {
    try {
      const emailNorm = (email || '').trim().toLowerCase();
      const passwordTrim = (password || '').trim();
      if (!emailNorm) {
        throw new UnauthorizedException('البريد الإلكتروني مطلوب.');
      }
      if (!passwordTrim) {
        throw new UnauthorizedException('كلمة المرور مطلوبة.');
      }
      // Find user by email (case-insensitive)
      const user = await this.userRepository
        .createQueryBuilder('u')
        .where('LOWER(TRIM(u.email)) = :email', { email: emailNorm })
        .getOne();

      if (!user) {
        throw new UnauthorizedException(
          'البريد الإلكتروني غير مسجّل. تأكد من البريد أو سجّل حساباً جديداً.',
        );
      }

      const vendorId = await this.vendorsService.getVendorIdByUserId(user.id);
      if (!vendorId) {
        throw new UnauthorizedException(
          'هذا الحساب ليس حساب مقدم خدمة. استخدم بريداً مسجلاً من تطبيق مقدم الخدمة.',
        );
      }

      // Test account bypass (يجب أن يكون الملف معتمداً في DB مثل أي مزوّد)
      const TEST_EMAIL = 'cy-20@outlook.com';
      const TEST_PASSWORD = 'test123456';
      if (
        emailNorm === TEST_EMAIL.toLowerCase() &&
        passwordTrim === TEST_PASSWORD
      ) {
        const payload = {
          email: user.email,
          sub: user.id,
          userId: user.id,
          vendorId,
        };
        const accessToken = this.jwtService.sign(payload);
        const refreshToken = this.jwtService.sign(payload, {
          expiresIn: '30d',
        });
        return {
          accessToken,
          refreshToken,
          expiresIn: 3600,
          user: {
            id: user.id,
            email: user.email,
            name: user.name || 'Test Vendor',
            phone: user.phone || '+966501234567',
          },
        };
      }

      if (!user.pinHash) {
        throw new UnauthorizedException(
          'كلمة المرور غير مضبوطة لهذا الحساب. تواصل مع الدعم.',
        );
      }
      const isPasswordValid = await bcrypt.compare(passwordTrim, user.pinHash);
      if (!isPasswordValid) {
        throw new UnauthorizedException(
          'كلمة المرور غير صحيحة. تأكد من كتابة كلمة المرور بشكل صحيح.',
        );
      }

      const payload = {
        email: user.email,
        sub: user.id,
        userId: user.id,
        vendorId,
      };
      const accessToken = this.jwtService.sign(payload);
      const refreshToken = this.jwtService.sign(payload, { expiresIn: '30d' });
      return {
        accessToken,
        refreshToken,
        expiresIn: 3600,
        user: {
          id: user.id,
          email: user.email,
          name: user.name || 'Vendor',
          phone: user.phone || '',
        },
      };
    } catch (err: any) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      this.logger.error(
        `vendorLogin failed: ${err?.message ?? err}`,
        err?.stack,
      );
      throw new InternalServerErrorException(
        'خطأ في الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.',
      );
    }
  }

  private vendorPasswordResetCacheKey(emailNorm: string): string {
    return `vendor_pw_reset:${emailNorm}`;
  }

  /**
   * طلب رمز استعادة كلمة مرور مقدّم الخدمة (بريد). الاستجابة العامة لا تكشف وجود الحساب.
   */
  async requestVendorPasswordReset(rawEmail: string): Promise<{
    message: string;
    code?: string;
  }> {
    const emailNorm = (rawEmail || '').trim().toLowerCase();
    if (!emailNorm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
      throw new BadRequestException('البريد الإلكتروني غير صالح.');
    }

    const now = Date.now();
    const last = this.vendorPwResetLastRequest.get(emailNorm) ?? 0;
    if (now - last < this.vendorPwResetCooldownMs) {
      return {
        message:
          'إن وُجد حساب مرتبط بهذا البريد، ستصلك تعليمات قريباً. انتظر دقيقة قبل طلب رمز جديد.',
      };
    }
    this.vendorPwResetLastRequest.set(emailNorm, now);

    const genericMessage =
      'إن وُجد حساب مقدّم خدمة مرتبط بهذا البريد، ستتلقى رسالة تحتوي رمزاً مكوناً من 6 أرقام. تحقق من مجلد الرسائل غير المرغوب فيها.';

    const user = await this.userRepository
      .createQueryBuilder('u')
      .where('LOWER(TRIM(u.email)) = :email', { email: emailNorm })
      .getOne();

    if (!user) {
      return { message: genericMessage };
    }

    const vendorId = await this.vendorsService.getVendorIdByUserId(user.id);
    if (!vendorId && !(await this.vendorsService.isDesignatedAccount(user.id))) {
      return { message: genericMessage };
    }

    const TEST_EMAIL = 'test@example.com';
    const TEST_OTP = '123456';
    const otp =
      emailNorm === TEST_EMAIL.toLowerCase()
        ? TEST_OTP
        : this.otpCacheService.generateOtp();

    const key = this.vendorPasswordResetCacheKey(emailNorm);
    this.otpCacheService.storeKeyedOtp(key, otp);

    if (this.emailService.isConfigured()) {
      const sent = await this.emailService.sendVendorPasswordResetOtp(
        emailNorm,
        otp,
      );
      const forceRaw = process.env.OTP_FORCE_WHITELIST ?? '';
      const inForceList = forceRaw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
        .includes(emailNorm);
      if (!sent && !inForceList) {
        throw new InternalServerErrorException(
          'فشل إرسال البريد. حاول مرة أخرى لاحقاً.',
        );
      }
    } else {
      if (process.env.NODE_ENV === 'production') {
        throw new InternalServerErrorException(
          'خدمة البريد غير مهيأة. يرجى الاتصال بالدعم.',
        );
      }
      const whitelistRaw = process.env.OTP_DEV_WHITELIST ?? '';
      const whitelist = whitelistRaw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      if (!whitelist.includes(emailNorm)) {
        this.logger.warn(
          `Vendor password reset: set RESEND_API_KEY or add ${emailNorm} to OTP_DEV_WHITELIST for local testing`,
        );
      }
    }

    const whitelistRaw = process.env.OTP_DEV_WHITELIST ?? '';
    const forceRaw = process.env.OTP_FORCE_WHITELIST ?? '';
    const inWhitelist = whitelistRaw
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
      .includes(emailNorm);
    const inForceList = forceRaw
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
      .includes(emailNorm);
    const shouldReturnOtp =
      (!this.emailService.isConfigured() &&
        (process.env.NODE_ENV === 'development' || inWhitelist)) ||
      inForceList;

    return {
      message: genericMessage,
      ...(shouldReturnOtp ? { code: otp } : {}),
    };
  }

  async confirmVendorPasswordReset(
    rawEmail: string,
    code: string,
    newPassword: string,
  ): Promise<{ success: true }> {
    const emailNorm = (rawEmail || '').trim().toLowerCase();
    const passwordTrim = (newPassword || '').trim();
    if (!emailNorm) {
      throw new BadRequestException('البريد الإلكتروني مطلوب.');
    }
    if (!passwordTrim || passwordTrim.length < 6) {
      throw new BadRequestException('كلمة المرور يجب ألا تقل عن 6 أحرف.');
    }

    const key = this.vendorPasswordResetCacheKey(emailNorm);
    const otpOk = this.otpCacheService.verifyKeyedOtp(
      key,
      (code || '').trim(),
    );
    if (!otpOk) {
      throw new UnauthorizedException('الرمز غير صحيح أو منتهي.');
    }

    const user = await this.userRepository
      .createQueryBuilder('u')
      .where('LOWER(TRIM(u.email)) = :email', { email: emailNorm })
      .getOne();
    const vendorId = user
      ? await this.vendorsService.getVendorIdByUserId(user.id)
      : null;
    const designated = !!user && !vendorId && (await this.vendorsService.isDesignatedAccount(user.id));
    if (!user || (!vendorId && !designated)) {
      throw new UnauthorizedException('تعذّر إكمال العملية.');
    }

    user.pinHash = await bcrypt.hash(passwordTrim, this.PIN_SALT_ROUNDS);
    if (designated) {
      user.emailVerifiedAt = new Date();
      user.isVerified = true;
    }
    await this.userRepository.save(user);
    if (designated) await this.vendorsService.markDesignatedAccountVerified(user.id);
    return { success: true };
  }

  /**
   * حذف أو إلغاء تعريف حساب المستخدم بعد التحقق من كلمة المرور.
   * — مالك مقدّم خدمة: حذف المنشأة بالكامل إن سمحت الشروط.
   * — عضو فريق بدون ملكية: إزالة عضوية الفريق ثم معالجة كحساب عميل.
   * — عميل: حذف كامل إن لم توجد طلبات، أو إلغاء تعريف (إخفاء بيانات) مع الإبقاء على سجل الطلبات.
   */
  async deleteMyAccount(userId: string, currentPassword: string): Promise<void> {
    const user = await this.usersService.findById(userId);
    if (!user || !user.pinHash) {
      throw new BadRequestException('لا يمكن إكمال العملية لهذا الحساب.');
    }
    const ok = await bcrypt.compare(
      (currentPassword || '').trim(),
      user.pinHash,
    );
    if (!ok) {
      throw new UnauthorizedException('كلمة المرور غير صحيحة.');
    }

    if (await this.vendorsService.hasMultiCategoryRecord(userId)) {
      throw new BadRequestException('هذا الحساب محمي. تواصل مع الإدارة لإيقافه.');
    }

    const ownerVendorId =
      await this.vendorsService.findStaffOwnerVendorId(userId);
    if (ownerVendorId) {
      await this.vendorsService.deleteVendorBusinessByOwnerUserId(userId);
      return;
    }

    if (await this.vendorsService.hasAnyVendorStaff(userId)) {
      await this.vendorsService.removeAllStaffMembershipsForUser(userId);
    }

    await this.deleteCustomerUserAccount(userId);
  }

  private async deleteCustomerUserAccount(userId: string): Promise<void> {
    const orderCount = await this.orderRepository.count({
      where: { userId },
    });

    if (orderCount > 0) {
      const u = await this.usersService.findById(userId);
      if (!u) return;
      u.email = `deleted_${randomUUID()}@removed.invalid`;
      u.phone = null;
      u.name = null;
      u.pinHash = await bcrypt.hash(randomUUID(), this.PIN_SALT_ROUNDS);
      u.isActive = false;
      u.isVerified = false;
      u.emailVerifiedAt = null;
      await this.userRepository.save(u);

      const carts = await this.cartRepository.find({ where: { userId } });
      for (const c of carts) {
        await this.cartItemRepository.delete({ cartId: c.id });
        await this.cartRepository.delete({ id: c.id });
      }
      await this.addressRepository.delete({ userId });
      return;
    }

    await this.userRepository.manager.transaction(async (em) => {
      const carts = await em.find(Cart, { where: { userId } });
      for (const c of carts) {
        await em.delete(CartItem, { cartId: c.id });
        await em.delete(Cart, { id: c.id });
      }
      await em.delete(Address, { userId });
      await em.delete(User, { id: userId });
    });
  }
}
