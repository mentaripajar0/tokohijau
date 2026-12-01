const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_RAW_BYTES = 8 * 1024 * 1024; // 8 MB input limit
const MAX_DATA_URL_LENGTH = 460_000; // comfortably under 500k server limit (~345 KB binary)

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gambar tidak dapat dibaca.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Gagal membaca file gambar.'));
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

function encodeCanvas(
  img: HTMLImageElement,
  maxEdge: number,
  quality: number,
): string {
  const scale = Math.min(1, maxEdge / Math.max(img.width, img.height, 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');

  // Paint white backdrop for transparent PNGs if browser falls back to JPEG
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp;base64,')) {
    return webp;
  }
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Validates and compresses a user-selected raster image into a compact data URL
 * suitable for storing directly on ticket chat messages without external media config.
 */
export async function compressTicketImage(file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Format gambar harus JPG, PNG, WEBP, atau GIF.');
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error('Ukuran file gambar maksimal 8 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);

  // Preserve small GIFs (including animated GIFs) as-is if already compact
  if (file.type === 'image/gif' && rawDataUrl.length <= MAX_DATA_URL_LENGTH) {
    return rawDataUrl;
  }

  const img = await loadImageElement(rawDataUrl);

  const attempts: Array<[number, number]> = [
    [1280, 0.82],
    [1024, 0.72],
    [820, 0.62],
    [640, 0.55],
  ];

  for (const [maxEdge, quality] of attempts) {
    const encoded = encodeCanvas(img, maxEdge, quality);
    if (encoded.length <= MAX_DATA_URL_LENGTH) {
      return encoded;
    }
  }

  throw new Error('Gambar terlalu kompleks untuk dikompres. Coba crop atau gunakan gambar lebih kecil.');
}
