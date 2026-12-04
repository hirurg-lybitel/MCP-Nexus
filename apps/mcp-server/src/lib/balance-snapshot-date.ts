import { nextSaldoDate } from './saldo-date.js';

export async function readBalanceSnapshotDate(db: {
  executeSql: { run(sql: string): Promise<{ rows: Record<string, unknown>[] }> };
}): Promise<string> {
  const { rows } = await db.executeSql.run(`
SELECT CAST(CAST(DATE '1858-11-17' + GEN_ID(gd_g_entry_balance_date, 0) AS DATE) AS VARCHAR(10)) AS close_date
FROM rdb$database`);
  const date = rows[0]?.CLOSE_DATE ?? rows[0]?.close_date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('AC_ENTRY_BALANCE snapshot date is unavailable');
  }
  return date;
}
export function balanceSnapshotWindow(dateBegin: string, dateEnd: string, closeDate: string) {
  const endExclusive = nextSaldoDate(dateEnd);
  const date = (value: string) => `DATE '${value}'`;
  const begin = date(dateBegin);
  const end = date(endExclusive);
  const close = date(closeDate);
  const from = dateBegin < closeDate ? begin : close;
  const until = endExclusive > closeDate ? end : close;

  const adjustment = (boundary: string) => {
    if (boundary === closeDate) return '0';
    const before = boundary < closeDate;
    const lower = before ? date(boundary) : close;
    const upper = before ? close : date(boundary);
    const movement = before ? 'e.creditncu - e.debitncu' : 'e.debitncu - e.creditncu';
    return lower === from && upper === until
      ? `SUM(${movement})`
      : `SUM(CASE WHEN e.entrydate >= ${lower} AND e.entrydate < ${upper} THEN ${movement} ELSE 0 END)`;
  };

  return { begin, end, from, until, opening: adjustment(dateBegin), closing: adjustment(endExclusive) };
}
