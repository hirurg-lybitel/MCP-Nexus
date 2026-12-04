import { isoDateParam } from './report-params.js';

export function nextSaldoDate(dateEnd: string): string {
  const date = new Date(`${dateEnd}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== dateEnd ||
    dateEnd < '0001-01-01' ||
    dateEnd >= '9999-12-31'
  ) {
    throw new RangeError('Saldo date must be a calendar date with a following Firebird date');
  }
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
export const saldoDateParam = isoDateParam('Saldo at the end of this day, including postings on this date')
  .refine((value) => {
    try {
      nextSaldoDate(value);
      return true;
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
  }, 'Expected a calendar date with a following Firebird date');
