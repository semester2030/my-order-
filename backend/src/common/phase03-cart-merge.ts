import { QueryRunner } from 'typeorm';

async function tableColumns(queryRunner: QueryRunner, table: string): Promise<Set<string>> {
  const rows: Array<{ column_name: string }> = await queryRunner.query(
    `
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = $1
    `,
    [table],
  );
  return new Set(rows.map((row) => row.column_name));
}

async function withMergeTransaction(queryRunner: QueryRunner, work: () => Promise<void>): Promise<void> {
  const runner = queryRunner as QueryRunner & {
    isTransactionActive?: boolean;
    startTransaction?: () => Promise<void>;
    commitTransaction?: () => Promise<void>;
    rollbackTransaction?: () => Promise<void>;
  };
  const alreadyActive = runner.isTransactionActive === true;
  const canManage =
    typeof runner.startTransaction === 'function' &&
    typeof runner.commitTransaction === 'function' &&
    typeof runner.rollbackTransaction === 'function';

  if (alreadyActive) {
    await work();
    return;
  }

  if (canManage) {
    await runner.startTransaction!();
    try {
      await work();
      await runner.commitTransaction!();
    } catch (error) {
      await runner.rollbackTransaction!();
      throw error;
    }
    return;
  }

  await queryRunner.query('BEGIN');
  try {
    await work();
    await queryRunner.query('COMMIT');
  } catch (error) {
    try {
      await queryRunner.query('ROLLBACK');
    } catch {
      // الإبقاء على خطأ الدمج الأصلي.
    }
    throw error;
  }
}

async function assertMergeable(queryRunner: QueryRunner): Promise<{
  itemColumns: Set<string>;
  cartColumns: Set<string>;
  hasSaleUnit: boolean;
}> {
  const conflicts: Array<{ user_id: string; vendors: string }> = await queryRunner.query(`
    SELECT user_id, string_agg(DISTINCT vendor_id::text, ', ') AS vendors
    FROM carts
    WHERE vendor_id IS NOT NULL
    GROUP BY user_id
    HAVING COUNT(DISTINCT vendor_id) > 1
  `);
  if (conflicts.length) {
    const detail = conflicts
      .map((row) => `${row.user_id} (${row.vendors})`)
      .join('؛ ');
    throw new Error(
      `ترقية السلة متوقفة قبل أي حذف: حسابات تملك سلالاً لمطبخين مختلفين: ${detail}. فرّغ أو وحّد السلال يدويًا ثم أعد التشغيل.`,
    );
  }

  const orphanLines: Array<{ n: string }> = await queryRunner.query(`
    SELECT COUNT(*)::text AS n
    FROM cart_items i
    LEFT JOIN carts c ON c.id = i.cart_id
    WHERE c.id IS NULL
  `);
  if (Number(orphanLines[0]?.n || 0) > 0) {
    throw new Error('ترقية السلة متوقفة قبل أي حذف: توجد أسطر لا تنتمي إلى سلة مملوكة.');
  }

  const itemColumns = await tableColumns(queryRunner, 'cart_items');
  const cartColumns = await tableColumns(queryRunner, 'carts');
  const hasSaleUnit = itemColumns.has('sale_unit');
  const unitExpr = hasSaleUnit ? `COALESCE(i.sale_unit, '')` : `''`;

  const valueConflicts: Array<{ user_id: string; menu_item_id: string }> = await queryRunner.query(`
    SELECT c.user_id, i.menu_item_id
    FROM cart_items i
    JOIN carts c ON c.id = i.cart_id
    GROUP BY c.user_id, i.menu_item_id
    HAVING COUNT(DISTINCT i.price) > 1
       OR COUNT(DISTINCT ${unitExpr}) > 1
  `);
  if (valueConflicts.length) {
    const detail = valueConflicts
      .map((row) => `${row.user_id}/${row.menu_item_id}`)
      .join('؛ ');
    throw new Error(
      `ترقية السلة متوقفة قبل أي حذف: أسعار أو وحدات مختلفة للصنف نفسه: ${detail}. وحّد السعر والوحدة يدويًا ثم أعد التشغيل.`,
    );
  }

  return { itemColumns, cartColumns, hasSaleUnit };
}

async function mergeDuplicateCartsInTransaction(queryRunner: QueryRunner): Promise<void> {
  const { itemColumns, cartColumns, hasSaleUnit } = await assertMergeable(queryRunner);
  const timestampOrder = itemColumns.has('created_at')
    ? 'i.created_at ASC NULLS LAST, i.id ASC'
    : 'i.id ASC';

  const pending: Array<{ dup_carts: boolean; dup_lines: boolean }> = await queryRunner.query(`
    SELECT
      EXISTS (
        SELECT 1 FROM carts GROUP BY user_id HAVING COUNT(*) > 1
      ) AS dup_carts,
      EXISTS (
        SELECT 1 FROM cart_items GROUP BY cart_id, menu_item_id HAVING COUNT(*) > 1
      ) AS dup_lines
  `);
  if (!pending[0]?.dup_carts && !pending[0]?.dup_lines) {
    return;
  }

  await queryRunner.query(`DROP TABLE IF EXISTS phase03_cart_keepers`);
  await queryRunner.query(`
    CREATE TEMP TABLE phase03_cart_keepers AS
    SELECT DISTINCT ON (user_id) id AS keeper_id, user_id
    FROM carts
    ORDER BY user_id, created_at ASC, id ASC
  `);

  await queryRunner.query(`
    UPDATE carts keeper
    SET vendor_id = extra.vendor_id
    FROM carts extra
    JOIN phase03_cart_keepers k ON k.user_id = extra.user_id
    WHERE keeper.id = k.keeper_id
      AND extra.id <> k.keeper_id
      AND keeper.vendor_id IS NULL
      AND extra.vendor_id IS NOT NULL
  `);

  await queryRunner.query(`DROP TABLE IF EXISTS phase03_line_totals`);
  await queryRunner.query(`
    CREATE TEMP TABLE phase03_line_totals AS
    SELECT
      k.keeper_id,
      i.menu_item_id,
      SUM(i.quantity)::int AS qty,
      MIN(i.price) AS price
      ${hasSaleUnit ? ', MIN(i.sale_unit) AS sale_unit' : ''}
    FROM cart_items i
    JOIN carts c ON c.id = i.cart_id
    JOIN phase03_cart_keepers k ON k.user_id = c.user_id
    GROUP BY k.keeper_id, i.menu_item_id
  `);

  await queryRunner.query(`DROP TABLE IF EXISTS phase03_keeper_lines`);
  await queryRunner.query(`
    CREATE TEMP TABLE phase03_keeper_lines AS
    SELECT DISTINCT ON (i.cart_id, i.menu_item_id)
      i.id,
      i.cart_id,
      i.menu_item_id
    FROM cart_items i
    JOIN phase03_cart_keepers k ON k.keeper_id = i.cart_id
    ORDER BY i.cart_id, i.menu_item_id, ${timestampOrder}
  `);

  await queryRunner.query(`
    UPDATE cart_items keeper_item
    SET quantity = totals.qty
    FROM phase03_keeper_lines kl
    JOIN phase03_line_totals totals
      ON totals.keeper_id = kl.cart_id
     AND totals.menu_item_id = kl.menu_item_id
    WHERE keeper_item.id = kl.id
  `);

  await queryRunner.query(`
    DELETE FROM cart_items extra_keeper
    USING phase03_keeper_lines kl
    WHERE extra_keeper.cart_id = kl.cart_id
      AND extra_keeper.menu_item_id = kl.menu_item_id
      AND extra_keeper.id <> kl.id
  `);

  await queryRunner.query(`
    DELETE FROM cart_items extra_item
    USING carts extra_cart, phase03_cart_keepers k, cart_items keeper_item
    WHERE extra_item.cart_id = extra_cart.id
      AND extra_cart.user_id = k.user_id
      AND extra_cart.id <> k.keeper_id
      AND keeper_item.cart_id = k.keeper_id
      AND keeper_item.menu_item_id = extra_item.menu_item_id
  `);

  const saleUnitInsert = hasSaleUnit ? ', sale_unit' : '';
  const saleUnitSelect = hasSaleUnit ? ', totals.sale_unit' : '';
  const timestampInsert = itemColumns.has('created_at') ? ', created_at, updated_at' : '';
  const timestampSelect = itemColumns.has('created_at') ? ', NOW(), NOW()' : '';

  await queryRunner.query(`
    INSERT INTO cart_items (id, cart_id, menu_item_id, quantity, price${saleUnitInsert}${timestampInsert})
    SELECT
      (md5(random()::text || clock_timestamp()::text || totals.menu_item_id::text || totals.keeper_id::text))::uuid,
      totals.keeper_id,
      totals.menu_item_id,
      totals.qty,
      totals.price
      ${saleUnitSelect}
      ${timestampSelect}
    FROM phase03_line_totals totals
    WHERE NOT EXISTS (
      SELECT 1
      FROM cart_items keeper_item
      WHERE keeper_item.cart_id = totals.keeper_id
        AND keeper_item.menu_item_id = totals.menu_item_id
    )
  `);

  await queryRunner.query(`
    DELETE FROM cart_items extra_item
    USING carts extra_cart, phase03_cart_keepers k
    WHERE extra_item.cart_id = extra_cart.id
      AND extra_cart.user_id = k.user_id
      AND extra_cart.id <> k.keeper_id
  `);

  if (cartColumns.has('subtotal') && cartColumns.has('delivery_fee') && cartColumns.has('total')) {
    await queryRunner.query(`
      UPDATE carts keeper
      SET
        subtotal = COALESCE(lines.subtotal, 0),
        delivery_fee = CASE WHEN keeper.vendor_id IS NOT NULL AND COALESCE(lines.subtotal, 0) > 0 THEN 10 ELSE 0 END,
        total = COALESCE(lines.subtotal, 0) + CASE WHEN keeper.vendor_id IS NOT NULL AND COALESCE(lines.subtotal, 0) > 0 THEN 10 ELSE 0 END
      FROM phase03_cart_keepers k
      LEFT JOIN (
        SELECT cart_id, SUM(price * quantity) AS subtotal
        FROM cart_items
        GROUP BY cart_id
      ) lines ON lines.cart_id = k.keeper_id
      WHERE keeper.id = k.keeper_id
    `);
  }

  await queryRunner.query(`
    DELETE FROM carts extra
    USING phase03_cart_keepers k
    WHERE extra.user_id = k.user_id
      AND extra.id <> k.keeper_id
  `);

  await queryRunner.query(`DROP TABLE IF EXISTS phase03_keeper_lines`);
  await queryRunner.query(`DROP TABLE IF EXISTS phase03_line_totals`);
  await queryRunner.query(`DROP TABLE IF EXISTS phase03_cart_keepers`);
}

/** دمج السلال المكررة مع جمع كل كمية متطابقة مرة واحدة، بما فيها أسطر السلة المحتفظ بها. */
export async function mergeDuplicateCartsSafely(queryRunner: QueryRunner): Promise<void> {
  await withMergeTransaction(queryRunner, () => mergeDuplicateCartsInTransaction(queryRunner));
}

export async function cartsUserIdUniqueExists(queryRunner: QueryRunner): Promise<boolean> {
  const rows: Array<{ exists: boolean }> = await queryRunner.query(`
    SELECT EXISTS (
      SELECT 1
      FROM pg_index i
      JOIN pg_class t ON t.oid = i.indrelid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY (i.indkey)
      WHERE t.relname = 'carts'
        AND i.indisunique
        AND i.indnkeyatts = 1
        AND a.attname = 'user_id'
    ) AS exists
  `);
  return rows[0]?.exists === true;
}
