import QRCode from 'qrcode';

/**
 * Compute EMVCo QRIS CRC16-CCITT (polynomial 0x1021, initial value 0xFFFF).
 */
export function computeCrc16Ccitt(payloadWithoutCrc: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payloadWithoutCrc.length; i += 1) {
    crc ^= payloadWithoutCrc.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

interface TlvField {
  tag: string;
  value: string;
}

function parseTopLevelTlv(qris: string): TlvField[] {
  const fields: TlvField[] = [];
  let cursor = 0;
  while (cursor + 4 <= qris.length) {
    const tag = qris.slice(cursor, cursor + 2);
    const lenStr = qris.slice(cursor + 2, cursor + 4);
    if (!/^\d{2}$/.test(lenStr)) {
      throw new Error('Format QRIS tidak valid (panjang TLV tidak terbaca).');
    }
    const len = parseInt(lenStr, 10);
    const valueStart = cursor + 4;
    const valueEnd = valueStart + len;
    if (valueEnd > qris.length) {
      throw new Error('Format QRIS terpotong atau rusak.');
    }
    fields.push({ tag, value: qris.slice(valueStart, valueEnd) });
    cursor = valueEnd;
  }
  if (cursor !== qris.length) {
    throw new Error('Format QRIS memiliki karakter sisa yang tidak valid.');
  }
  return fields;
}

function formatTlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function validateStaticQris(rawPayload: string): {
  valid: boolean;
  merchantName?: string;
  error?: string;
} {
  const cleaned = rawPayload.trim();
  if (cleaned.length < 40 || !cleaned.startsWith('000201')) {
    return { valid: false, error: 'Payload QRIS harus diawali 000201 (standar EMVCo).' };
  }
  try {
    const fields = parseTopLevelTlv(cleaned);
    const crcField = fields.find((f) => f.tag === '63');
    if (!crcField || crcField.value.length !== 4) {
      return { valid: false, error: 'Tag CRC (63) tidak ditemukan pada QRIS.' };
    }
    const bodyWithoutCrc = cleaned.slice(0, cleaned.length - 4);
    const expectedCrc = computeCrc16Ccitt(bodyWithoutCrc);
    if (expectedCrc !== crcField.value.toUpperCase()) {
      return {
        valid: false,
        error: `Checksum CRC16 QRIS tidak cocok (terbaca ${crcField.value}, seharusnya ${expectedCrc}).`,
      };
    }
    const merchantName = fields.find((f) => f.tag === '59')?.value;
    return { valid: true, merchantName };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Format QRIS tidak valid.',
    };
  }
}

/**
 * Convert a static QRIS payload (e.g., DANA Bisnis) into a dynamic EMVCo QRIS
 * with an exact IDR transaction amount (Tag 54) and fresh CRC16-CCITT (Tag 63).
 */
export function buildDynamicQris(staticPayload: string, amountIdr: number): string {
  if (!Number.isInteger(amountIdr) || amountIdr < 1) {
    throw new Error('Nominal QRIS harus bilangan bulat positif.');
  }
  const cleaned = staticPayload.trim();
  const check = validateStaticQris(cleaned);
  if (!check.valid) {
    throw new Error(check.error ?? 'QRIS statis tidak valid.');
  }

  const fields = parseTopLevelTlv(cleaned).filter((f) => f.tag !== '63' && f.tag !== '54');

  const updated: TlvField[] = [];
  let insertedAmount = false;
  let hasPointOfInitiation = false;

  for (const field of fields) {
    if (field.tag === '01') {
      hasPointOfInitiation = true;
      updated.push({ tag: '01', value: '12' }); // 12 = Dynamic QR
      continue;
    }
    // Insert Tag 54 right after Tag 53 (Currency 360 = IDR) or before Tag 58 (Country ID)
    if (!insertedAmount && (field.tag === '58' || field.tag === '59')) {
      updated.push({ tag: '54', value: String(amountIdr) });
      insertedAmount = true;
    }
    updated.push(field);
    if (!insertedAmount && field.tag === '53') {
      updated.push({ tag: '54', value: String(amountIdr) });
      insertedAmount = true;
    }
  }

  if (!hasPointOfInitiation) {
    updated.splice(1, 0, { tag: '01', value: '12' });
  }
  if (!insertedAmount) {
    updated.push({ tag: '54', value: String(amountIdr) });
  }

  const body = updated.map((f) => formatTlv(f.tag, f.value)).join('') + '6304';
  const crc = computeCrc16Ccitt(body);
  return `${body}${crc}`;
}

export async function renderQrisSvg(qrisPayload: string): Promise<string> {
  return QRCode.toString(qrisPayload, {
    type: 'svg',
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}
