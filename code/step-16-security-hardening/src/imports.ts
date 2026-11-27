import type { TenantDatabase } from "./db";
import type { TenantEnvelope } from "./tenant";

export interface ImportRow {
  rowNumber: number;
  customerId: string;
  productId: string;
  quantity: number;
}

export interface ImportQueueMessage {
  envelope: TenantEnvelope;
  importId: string;
  rows: ImportRow[];
}

export function parseCsvRows(csv: string): { rows: ImportRow[]; error?: string } {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return { rows: [], error: "CSV must include header and at least one row." };
  }
  if (lines[0]?.toLowerCase() !== "customerid,productid,quantity") {
    return {
      rows: [],
      error: 'Invalid CSV header. Expected "customerId,productId,quantity".',
    };
  }
  if (lines.length - 1 > 500) {
    return { rows: [], error: "CSV exceeds maximum of 500 rows per import." };
  }

  const rows: ImportRow[] = lines.slice(1).map((line, idx) => {
    const [customerId = "", productId = "", qtyStr = "0"] = line
      .split(",")
      .map((s) => s.trim());
    return {
      rowNumber: idx + 1,
      customerId,
      productId,
      quantity: Number(qtyStr),
    };
  });
  return { rows };
}

export async function processImportMessage(
  msg: ImportQueueMessage,
  db: TenantDatabase,
  authDb: D1Database,
): Promise<{ status: "completed" | "refused"; done: number; failed: number }> {
  const { envelope, importId, rows } = msg;

  // Authority at run time: re-check current membership in D1 before writing.
  const membership = await authDb
    .prepare(
      `SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1`,
    )
    .bind(envelope.orgId, envelope.userId)
    .first<{ role: string }>();

  if (!membership) {
    await db.forTenant(envelope.orgId, (tx) =>
      tx.query(
        `UPDATE imports SET status = 'refused', reason = $3
         WHERE org_id = $1 AND import_id = $2`,
        [envelope.orgId, importId, "Starter is no longer a member of the company."],
      ),
    );
    return { status: "refused", done: 0, failed: rows.length };
  }

  let done = 0;
  const failures: Array<{ rowNumber: number; reason: string }> = [];

  await db.forTenant(envelope.orgId, async (tx) => {
    for (const row of rows) {
      if (!row.customerId || !row.productId || !Number.isInteger(row.quantity) || row.quantity <= 0) {
        failures.push({ rowNumber: row.rowNumber, reason: "Invalid customerId, productId, or positive integer quantity" });
        continue;
      }

      const prod = await tx.query<{ catalog_price_cents: number }>(
        `SELECT catalog_price_cents FROM products WHERE org_id = $1 AND product_id = $2`,
        [envelope.orgId, row.productId],
      );
      if (prod.length === 0) {
        failures.push({ rowNumber: row.rowNumber, reason: `Product "${row.productId}" not found` });
        continue;
      }

      const orderId = `ord_${importId}_${row.rowNumber}`;
      await tx.query(
        `INSERT INTO orders (org_id, order_id, customer_id, order_date, status)
         VALUES ($1, $2, $3, CURRENT_DATE, 'confirmed')
         ON CONFLICT (org_id, order_id) DO NOTHING`,
        [envelope.orgId, orderId, row.customerId],
      );
      await tx.query(
        `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price_cents)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (org_id, order_id, product_id) DO NOTHING`,
        [envelope.orgId, orderId, row.productId, row.quantity, prod[0]!.catalog_price_cents],
      );
      done++;
    }

    await tx.query(
      `UPDATE imports
       SET status = 'completed',
           done_rows = done_rows + $3,
           failed_rows = failed_rows + $4,
           failures = failures || $5::jsonb
       WHERE org_id = $1 AND import_id = $2`,
      [envelope.orgId, importId, done, failures.length, JSON.stringify(failures)],
    );
  });

  return { status: "completed", done, failed: failures.length };
}
