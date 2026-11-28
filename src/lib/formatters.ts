import type { ApplicationStatus, DocumentStatus } from '../types/lending';

export function formatCurrency(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${safe.toLocaleString('en-IN', {
    maximumFractionDigits: 0,
  })}`;
}

export function formatCurrencyExact(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCompactCurrency(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (safe >= 10000000) {
    return `${symbol}${(safe / 10000000).toFixed(2)} Cr`;
  }
  if (safe >= 100000) {
    return `${symbol}${(safe / 100000).toFixed(2)} L`;
  }
  return formatCurrency(safe, symbol);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getApplicationStatusTone(status: ApplicationStatus): string {
  switch (status) {
    case 'Disbursed':
    case 'Sanctioned':
    case 'Credit Approved':
      return 'text-emerald-700 font-semibold';
    case 'Under Processing':
    case 'Documents Pending':
      return 'text-amber-700 font-semibold';
    case 'Rejected':
    case 'Cancelled':
      return 'text-red-700 font-semibold';
    default:
      return 'text-slate-700 font-medium';
  }
}

export function getDocumentStatusTone(status: DocumentStatus): string {
  switch (status) {
    case 'Verified':
      return 'text-emerald-700 font-semibold';
    case 'Received':
      return 'text-blue-700 font-semibold';
    case 'Rejected':
      return 'text-red-700 font-semibold';
    default:
      return 'text-amber-700 font-medium';
  }
}
