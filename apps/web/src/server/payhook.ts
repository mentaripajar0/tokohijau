import { sha256Hex, verifyHmacSha256 } from './crypto';

export interface ParsedPayhookEvent {
  eventId: string;
  eventType: string;
  invoiceCode: string | null;
  amount: number | null;
  provider: string;
  rawSummary: string;
}

const MAX_TIMESTAMP_SKEW_SECONDS = 300; // 5 minutes replay protection window

/**
 * Extract IDR integer amount from DANA Bisnis / QRIS notification text or numeric fields.
 * Examples handled:
 *  - "Anda menerima pembayaran sebesar Rp 44.123 dari Budi" -> 44123
 *  - "Pembayaran QRIS berhasil Rp44.123,00" -> 44123
 *  - "Rp 125.000" -> 125000
 */
export function parseAmountFromText(text: string): number | null {
  if (!text) return null;
  // Match Rp followed by Indonesian formatted digits (dot thousands, optional ,00 decimal)
  const rpMatch = text.match(/Rp\.?\s*([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]+)(?:,[0-9]{1,2})?/i);
  if (rpMatch?.[1]) {
    const digits = rpMatch[1].replace(/\./g, '');
    const parsed = Number.parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  // Fallback: IDR 44,123 or IDR 44123
  const idrMatch = text.match(/IDR\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]+)/i);
  if (idrMatch?.[1]) {
    const digits = idrMatch[1].replace(/[.,]/g, '');
    const parsed = Number.parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export function extractInvoiceCode(text: string): string | null {
  if (!text) return null;
  const match = text.match(/\b(TH-\d{8}-[A-Z0-9]{4,8})\b/i);
  return match ? match[1].toUpperCase() : null;
}

export function validateWebhookTimestamp(headerVal: string | null, nowSeconds: number): boolean {
  if (!headerVal) return true; // Optional header; if provided, strictly enforce window
  const numeric = Number.parseInt(headerVal.trim(), 10);
  if (!Number.isFinite(numeric)) return false;
  // Normalize milliseconds to seconds if > 1e12
  const tsSeconds = numeric > 1_000_000_000_000 ? Math.floor(numeric / 1000) : numeric;
  return Math.abs(nowSeconds - tsSeconds) <= MAX_TIMESTAMP_SKEW_SECONDS;
}

export async function verifyPayhookSignature(
  rawBody: string,
  headers: Headers,
  secret: string,
): Promise<boolean> {
  if (!secret) return false;
  const sig =
    headers.get('x-payhook-signature') ??
    headers.get('x-signature') ??
    headers.get('x-hub-signature-256') ??
    '';

  if (!sig) return false;

  // Support signing raw body directly OR `${timestamp}.${rawBody}`
  if (await verifyHmacSha256(rawBody, sig, secret)) {
    return true;
  }
  const ts = headers.get('x-payhook-timestamp') ?? headers.get('x-timestamp');
  if (ts && (await verifyHmacSha256(`${ts}.${rawBody}`, sig, secret))) {
    return true;
  }
  return false;
}

export async function parsePayhookPayload(rawBody: string): Promise<ParsedPayhookEvent> {
  const hashId = await sha256Hex(rawBody);
  let parsed: Record<string, unknown> = {};
  try {
    const json = JSON.parse(rawBody);
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      parsed = json as Record<string, unknown>;
    }
  } catch {
    // Plain text fallback (some notification forwarders send raw text)
    return {
      eventId: hashId,
      eventType: 'notification.text',
      invoiceCode: extractInvoiceCode(rawBody),
      amount: parseAmountFromText(rawBody),
      provider: 'dana_bisnis',
      rawSummary: rawBody.slice(0, 1500),
    };
  }

  const dataObj =
    parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
      ? (parsed.data as Record<string, unknown>)
      : parsed;

  const eventIdCandidate =
    String(
      parsed.event_id ??
        parsed.eventId ??
        parsed.id ??
        dataObj.transaction_id ??
        dataObj.reference_id ??
        '',
    ).trim() || hashId;

  const eventType = String(parsed.event ?? parsed.type ?? 'payment.paid').trim();

  const textBundle = [
    parsed.title,
    parsed.text,
    parsed.message,
    parsed.body,
    dataObj.text,
    dataObj.message,
    dataObj.description,
  ]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .join(' ');

  const rawInvoice =
    parsed.invoice_code ??
    parsed.invoiceCode ??
    parsed.invoice ??
    dataObj.invoice_code ??
    dataObj.invoiceCode ??
    dataObj.order_id;
  const invoiceCode =
    typeof rawInvoice === 'string' && rawInvoice.trim().length > 0
      ? rawInvoice.trim().toUpperCase()
      : extractInvoiceCode(textBundle);

  const rawAmount = parsed.amount ?? parsed.nominal ?? dataObj.amount ?? dataObj.nominal;
  let amount: number | null = null;
  if (typeof rawAmount === 'number' && Number.isFinite(rawAmount) && rawAmount > 0) {
    amount = Math.round(rawAmount);
  } else if (typeof rawAmount === 'string') {
    const parsedFromField = parseAmountFromText(rawAmount);
    if (parsedFromField !== null) {
      amount = parsedFromField;
    } else {
      const digits = rawAmount.replace(/[^\d]/g, '');
      const n = Number.parseInt(digits, 10);
      if (Number.isFinite(n) && n > 0) amount = n;
    }
  }
  if (amount === null && textBundle) {
    amount = parseAmountFromText(textBundle);
  }

  const provider = String(parsed.app ?? parsed.provider ?? dataObj.app ?? 'dana_bisnis');

  return {
    eventId: eventIdCandidate.slice(0, 128),
    eventType: eventType.slice(0, 64),
    invoiceCode,
    amount,
    provider: provider.slice(0, 64),
    rawSummary: rawBody.slice(0, 2000),
  };
}
