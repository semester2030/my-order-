import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import { Vendor } from './entities/vendor.entity';
import { VendorStatus } from './enums';

export const KITCHEN_CATEGORY_HEADER = 'x-kitchen-category';
export const PROVIDER_CATEGORIES = ['home_cooking', 'popular_cooking', 'grilling', 'private_events'] as const;

export type CategoryKitchen = { vendorId: string; category: string; primary: boolean };
type Grant = { user_id: string; primary_vendor_id: string | null; display_name: string; status: string; claim_verified_at: Date | null };

const SEPARATOR = '#';

/** هوية منفّذ الطلب مع الفئة المطلوبة. لا تمنح شيئًا بذاتها؛ الخادم يتحقق منها عند كل حلّ. */
export function vendorActor(req: { user?: { id?: string }; headers?: Record<string, unknown> }): string {
  const userId = req.user?.id as string;
  const raw = req.headers?.[KITCHEN_CATEGORY_HEADER];
  if (raw === undefined || raw === '') return userId;
  return `${userId}${SEPARATOR}${String(raw)}`;
}

export function parseVendorActor(actor: string): { userId: string; category: string | null } {
  const at = String(actor).indexOf(SEPARATOR);
  if (at < 0) return { userId: actor, category: null };
  return { userId: actor.slice(0, at), category: actor.slice(at + 1) };
}

const ACTIVE_JOIN = `
  FROM multi_category_kitchens k
  JOIN multi_category_grants g ON g.user_id = k.user_id AND g.status = 'active'
  JOIN users u ON u.id = g.user_id AND u.is_active AND u.email_verified_at IS NOT NULL
  JOIN vendor_staff s ON s.user_id::text = g.user_id::text AND s.vendor_id::text = g.primary_vendor_id::text
    AND s.role = 'owner' AND s.is_active
  JOIN vendors p ON p.id = g.primary_vendor_id AND p.registration_status = 'approved'
  JOIN vendors v ON v.id = k.vendor_id AND v.provider_category = k.category`;

export async function activeCategoryKitchens(em: EntityManager, userId: string): Promise<CategoryKitchen[]> {
  const rows: { vendor_id: string; category: string; is_primary: boolean }[] = await em.query(
    `SELECT k.vendor_id, k.category, k.vendor_id = g.primary_vendor_id AS is_primary ${ACTIVE_JOIN} WHERE g.user_id = $1`,
    [userId],
  );
  return rows
    .map((r) => ({ vendorId: r.vendor_id, category: r.category, primary: r.is_primary }))
    .sort((a, b) => PROVIDER_CATEGORIES.indexOf(a.category as any) - PROVIDER_CATEGORIES.indexOf(b.category as any));
}

export async function resolveCategoryKitchen(em: EntityManager, userId: string, category: string): Promise<string> {
  const kitchens = await activeCategoryKitchens(em, userId);
  const match = kitchens.find((k) => k.category === category);
  if (!match) throw new ForbiddenException('هذا الحساب لا يملك صلاحية العمل في هذه الفئة');
  return match.vendorId;
}

export async function categoryOfSecondary(em: EntityManager, vendorId: string): Promise<string | null> {
  const rows = await em.query(`SELECT k.category ${ACTIVE_JOIN} WHERE k.vendor_id = $1 AND k.vendor_id <> g.primary_vendor_id`, [vendorId]);
  return rows[0]?.category ?? null;
}

/** مالك المساحة الثانوية الفعّالة، لتوجيه الإشعارات. */
export async function activeOwnerOfSecondary(em: EntityManager, vendorId: string): Promise<string | null> {
  const rows = await em.query(
    `SELECT g.user_id ${ACTIVE_JOIN} WHERE k.vendor_id = $1 AND k.vendor_id <> g.primary_vendor_id`,
    [vendorId],
  );
  return rows[0]?.user_id ?? null;
}

async function grantOf(em: EntityManager, userId: string, lock = false): Promise<Grant | null> {
  const rows = await em.query(`SELECT * FROM multi_category_grants WHERE user_id = $1${lock ? ' FOR UPDATE' : ''}`, [userId]);
  return rows[0] ?? null;
}

async function groupOf(em: EntityManager, vendorId: string): Promise<Grant | null> {
  const rows = await em.query(
    `SELECT g.* FROM multi_category_grants g JOIN multi_category_kitchens k ON k.user_id = g.user_id WHERE k.vendor_id = $1`,
    [vendorId],
  );
  return rows[0] ?? null;
}

export async function groupOwnerUserId(em: EntityManager, vendorId: string): Promise<string | null> {
  return (await groupOf(em, vendorId))?.user_id ?? null;
}

export async function assertNotProtectedAccount(em: EntityManager, vendorId: string) {
  if (await groupOf(em, vendorId)) {
    throw new BadRequestException('هذا الحساب محمي ولا يُحذف ضمن التنظيف. استخدم الإيقاف أو سحب الصلاحية.');
  }
}

export async function hasMultiCategoryRecord(em: EntityManager, userId: string): Promise<boolean> {
  return !!(await grantOf(em, userId));
}

export async function isDesignatedClaim(em: EntityManager, userId: string): Promise<boolean> {
  const grant = await grantOf(em, userId);
  return grant?.status === 'designated' && !grant.primary_vendor_id;
}

export async function claimVerified(em: EntityManager, userId: string): Promise<boolean> {
  const grant = await grantOf(em, userId);
  return grant?.status === 'designated' && !grant.primary_vendor_id && !!grant.claim_verified_at;
}

export async function markClaimVerified(em: EntityManager, userId: string) {
  await em.query(`UPDATE multi_category_grants SET claim_verified_at = now() WHERE user_id = $1 AND status = 'designated'`, [userId]);
}

const SHARED: (keyof Vendor)[] = [
  'name', 'type', 'description', 'phoneNumber', 'website', 'latitude', 'longitude', 'address', 'city',
  'district', 'postalCode', 'deliveryZones', 'deliveryFee', 'deliveryRadius', 'estimatedDeliveryTime',
  'ownerName', 'ownerPhone', 'ownerEmail', 'bankName', 'bankAccountNumber', 'iban', 'accountHolderName',
  'swiftCode', 'logo', 'cover', 'workingHours', 'minPreparationMinutes', 'legalAcceptedAt',
  'legalDocumentVersion', 'menuOfferingTermsAcceptedAt', 'menuOfferingTermsVersion',
];

function sharedFields(primary: Vendor): Partial<Vendor> {
  const out: Record<string, unknown> = {};
  for (const key of SHARED) out[key] = primary[key];
  return out as Partial<Vendor>;
}

export async function syncGroupFromPrimary(em: EntityManager, primary: Vendor, syncAccepting = false) {
  const grant = await groupOf(em, primary.id);
  if (!grant || grant.primary_vendor_id !== primary.id) return;
  const rows: { vendor_id: string }[] = await em.query(
    `SELECT vendor_id FROM multi_category_kitchens WHERE user_id = $1 AND vendor_id <> $2`,
    [grant.user_id, primary.id],
  );
  const patch = sharedFields(primary);
  if (syncAccepting) patch.isAcceptingOrders = primary.isAcceptingOrders;
  for (const row of rows) await em.getRepository(Vendor).update(row.vendor_id, patch as any);
}

export async function isSecondaryKitchen(em: EntityManager, vendorId: string): Promise<boolean> {
  const grant = await groupOf(em, vendorId);
  return !!grant && grant.primary_vendor_id !== vendorId;
}

async function eligibleOwner(em: EntityManager, userId: string): Promise<Vendor> {
  const rows = await em.query(
    `SELECT s.vendor_id, u.email_verified_at, u.is_active FROM users u
     JOIN vendor_staff s ON s.user_id::text = u.id::text AND s.role = 'owner' AND s.is_active WHERE u.id = $1`,
    [userId],
  );
  const owner = rows[0];
  if (!owner || !owner.is_active) throw new BadRequestException('الحساب ليس مالكًا نشطًا لمطبخ');
  if (!owner.email_verified_at) throw new BadRequestException('يجب أن يتحقق صاحب الحساب من بريده أولًا');
  const vendor = await em.getRepository(Vendor).findOne({ where: { id: owner.vendor_id }, lock: { mode: 'pessimistic_write' } });
  if (!vendor || vendor.registrationStatus !== VendorStatus.APPROVED || !vendor.isActive) {
    throw new BadRequestException('يجب اعتماد المطبخ أولًا');
  }
  if (!PROVIDER_CATEGORIES.includes(vendor.providerCategory as any)) throw new BadRequestException('فئة المطبخ غير معروفة');
  return vendor;
}

async function activate(em: EntityManager, userId: string, displayName: string, actor: string) {
  const primary = await eligibleOwner(em, userId);
  const repo = em.getRepository(Vendor);
  const taken = await em.query(`SELECT 1 FROM vendors WHERE name = $1 AND id <> $2 AND category_scope_parent_id IS NULL`, [displayName, primary.id]);
  if (taken.length) throw new ConflictException('الاسم المعتمد مستخدم لمطبخ آخر');
  await repo.update(primary.id, { name: displayName, tradeName: null });
  primary.name = displayName;
  primary.tradeName = null;
  await em.query(
    `UPDATE multi_category_grants SET primary_vendor_id = $2, display_name = $3, status = 'active', activated_at = now(), revoked_at = NULL WHERE user_id = $1`,
    [userId, primary.id, displayName],
  );
  const existing: { category: string }[] = await em.query(`SELECT category FROM multi_category_kitchens WHERE user_id = $1`, [userId]);
  const have = new Set(existing.map((r) => r.category));
  for (const category of PROVIDER_CATEGORIES) {
    if (have.has(category)) continue;
    let vendorId = primary.id;
    if (category !== primary.providerCategory) {
      vendorId = randomUUID();
      const internal = `scope-${vendorId}@internal.invalid`;
      const child = repo.create({
        ...sharedFields(primary),
        id: vendorId,
        name: internal,
        email: internal,
        ownerIdNumber: internal,
        ownerIdImage: '',
        providerCategory: category,
        offersEventBuffet: false,
        eventBuffetAdminSuspended: primary.eventBuffetAdminSuspended,
        eventBuffetAdminReason: primary.eventBuffetAdminReason,
        eventBuffetAdminActorId: primary.eventBuffetAdminActorId,
        eventBuffetAdminActorName: primary.eventBuffetAdminActorName,
        eventBuffetAdminAt: primary.eventBuffetAdminAt,
        registrationStatus: VendorStatus.APPROVED,
        isActive: true,
        isAcceptingOrders: primary.isAcceptingOrders,
        approvedAt: new Date(),
        approvedBy: actor,
      });
      await repo.insert(child as any);
      await em.query(`UPDATE vendors SET category_scope_parent_id = $2, name = $3 WHERE id = $1`, [vendorId, primary.id, displayName]);
    }
    await em.query(`INSERT INTO multi_category_kitchens (vendor_id, user_id, category) VALUES ($1, $2, $3)`, [vendorId, userId, category]);
  }
  await restoreSecondaries(em, userId);
}

async function hideSecondaries(em: EntityManager, userId: string) {
  await em.query(
    `WITH hidden AS (
       UPDATE vendors v SET registration_status = 'suspended', is_active = false, is_accepting_orders = false, updated_at = now()
       FROM multi_category_kitchens k JOIN multi_category_grants g ON g.user_id = k.user_id
       WHERE k.user_id = $1 AND v.id = k.vendor_id AND v.id <> g.primary_vendor_id AND v.registration_status = 'approved'
       RETURNING v.id)
     UPDATE multi_category_kitchens SET suspended_with_primary = true WHERE vendor_id IN (SELECT id FROM hidden)`,
    [userId],
  );
}

async function restoreSecondaries(em: EntityManager, userId: string) {
  await em.query(
    `WITH restored AS (
       UPDATE multi_category_kitchens k SET suspended_with_primary = false
       FROM multi_category_grants g JOIN vendors p ON p.id = g.primary_vendor_id
       WHERE k.user_id = $1 AND g.user_id = k.user_id AND g.status = 'active'
         AND p.registration_status = 'approved' AND k.suspended_with_primary
       RETURNING k.vendor_id, p.is_accepting_orders)
     UPDATE vendors v SET registration_status = 'approved', is_active = true, is_accepting_orders = r.is_accepting_orders, updated_at = now()
     FROM restored r WHERE v.id = r.vendor_id AND v.registration_status = 'suspended'`,
    [userId],
  );
}

function cleanName(name: unknown): string {
  const value = typeof name === 'string' ? name.trim() : '';
  if (value.length < 2 || value.length > 120) throw new BadRequestException('الاسم المعتمد مطلوب');
  return value;
}

export async function grantMultiCategory(em: EntityManager, userId: string, displayName: unknown, actor: string, reason: string) {
  const name = cleanName(displayName);
  await em.transaction(async (tx) => {
    const users = await tx.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    if (!users.length) throw new NotFoundException('الحساب غير موجود');
    await tx.query(
      `INSERT INTO multi_category_grants (user_id, display_name, status, granted_by, reason) VALUES ($1, $2, 'designated', $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET granted_by = $3, reason = $4, granted_at = now()`,
      [userId, name, actor, reason],
    );
    await activate(tx, userId, name, actor);
  });
}

/** تعيين مسبق لمعرّف حساب قائم. لا يسري قبل التحقق من البريد واعتماد المطبخ. */
export async function designateMultiCategory(em: EntityManager, userId: string, displayName: unknown, actor: string, reason: string) {
  const name = cleanName(displayName);
  await em.transaction(async (tx) => {
    const users = await tx.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    if (!users.length) throw new NotFoundException('الحساب غير موجود');
    const grant = await grantOf(tx, userId, true);
    if (grant?.primary_vendor_id) throw new ConflictException('للحساب صلاحية سابقة؛ استخدم المنح المباشر');
    await tx.query(
      `INSERT INTO multi_category_grants (user_id, display_name, status, granted_by, reason) VALUES ($1, $2, 'designated', $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET display_name = $2, status = 'designated', granted_by = $3, reason = $4, revoked_at = NULL`,
      [userId, name, actor, reason],
    );
  });
}

export async function activateDesignationIfReady(em: EntityManager, userId: string) {
  const grant = await grantOf(em, userId);
  if (grant?.status !== 'designated') return;
  try {
    await em.transaction(async (tx) => {
      const locked = await grantOf(tx, userId, true);
      if (locked?.status !== 'designated') return;
      await activate(tx, userId, locked.display_name, (locked as any).granted_by);
    });
  } catch (error) {
    if (!(error instanceof BadRequestException || error instanceof ConflictException)) throw error;
  }
}

export async function revokeMultiCategory(em: EntityManager, userId: string, reason: string) {
  await em.transaction(async (tx) => {
    const grant = await grantOf(tx, userId, true);
    if (!grant) throw new NotFoundException('لا توجد صلاحية لهذا الحساب');
    await tx.query(`UPDATE multi_category_grants SET status = 'revoked', revoked_at = now(), reason = $2, claim_verified_at = NULL WHERE user_id = $1`, [userId, reason]);
    await hideSecondaries(tx, userId);
  });
}

export async function onVendorSuspensionChanged(em: EntityManager, vendorId: string, suspended: boolean) {
  const grant = await groupOf(em, vendorId);
  if (!grant) return;
  if (grant.primary_vendor_id !== vendorId) {
    await em.query(`UPDATE multi_category_kitchens SET suspended_with_primary = false WHERE vendor_id = $1`, [vendorId]);
    return;
  }
  if (suspended) await hideSecondaries(em, grant.user_id);
  else await restoreSecondaries(em, grant.user_id);
}

/** تعليق البوفيه قرار على الحساب كله، فلا يُتجاوز عبر فئة أخرى. */
export async function spreadBuffetSuspension(em: EntityManager, vendorId: string, patch: Partial<Vendor>) {
  const grant = await groupOf(em, vendorId);
  if (!grant) return;
  const rows: { vendor_id: string }[] = await em.query(`SELECT vendor_id FROM multi_category_kitchens WHERE user_id = $1`, [grant.user_id]);
  for (const row of rows) await em.getRepository(Vendor).update(row.vendor_id, patch as any);
}

export async function assertSecondaryMayReactivate(em: EntityManager, vendorId: string) {
  const grant = await groupOf(em, vendorId);
  if (!grant || grant.primary_vendor_id === vendorId) return;
  if (grant.status !== 'active') {
    throw new BadRequestException('صلاحية الفئات المتعددة مسحوبة لهذا الحساب');
  }
  const primary = await em.query(`SELECT 1 FROM vendors WHERE id = $1 AND registration_status = 'approved'`, [grant.primary_vendor_id]);
  if (!primary.length) throw new BadRequestException('أعد تفعيل الحساب الأساسي أولًا');
}

export async function multiCategoryAdminView(em: EntityManager, vendorId: string) {
  let userId = await groupOwnerUserId(em, vendorId);
  if (!userId) {
    const rows = await em.query(`SELECT user_id FROM vendor_staff WHERE vendor_id = $1 AND role = 'owner' LIMIT 1`, [vendorId]);
    userId = rows[0]?.user_id ?? null;
  }
  if (!userId) return null;
  const grant = await grantOf(em, userId);
  const kitchens = await em.query(
    `SELECT k.vendor_id AS "vendorId", k.category, v.registration_status AS status FROM multi_category_kitchens k JOIN vendors v ON v.id = k.vendor_id WHERE k.user_id = $1 ORDER BY k.category`,
    [userId],
  );
  return {
    ownerUserId: userId,
    status: grant?.status ?? 'none',
    displayName: grant?.display_name ?? null,
    primaryVendorId: grant?.primary_vendor_id ?? null,
    kitchens,
  };
}

const ACCOUNT_COLUMNS = `u.id AS "userId", u.email, u.email_verified_at IS NOT NULL AS "emailVerified",
  g.status, g.display_name AS "displayName", g.primary_vendor_id AS "primaryVendorId"`;

export async function listMultiCategoryAccounts(em: EntityManager, email?: string) {
  const lookup = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const accounts = await em.query(
    `SELECT ${ACCOUNT_COLUMNS} FROM multi_category_grants g JOIN users u ON u.id = g.user_id ORDER BY g.granted_at DESC`,
  );
  const found = lookup
    ? await em.query(
        `SELECT ${ACCOUNT_COLUMNS} FROM users u LEFT JOIN multi_category_grants g ON g.user_id = u.id WHERE LOWER(TRIM(u.email)) = $1`,
        [lookup],
      )
    : [];
  return { accounts, match: found[0] ?? null };
}
