export const ALLOWED_AVATAR_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_AVATAR_DATA_URL_CHARS = 350_000;
const TARGET_AVATAR_SIZE = 256;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Không đọc được tệp ảnh đã chọn.'));
      }
    };
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh đã chọn.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Tệp ảnh không hợp lệ hoặc bị hỏng.'));
    img.src = src;
  });
}

/**
 * Validates an avatar image file, center-crops and scales it to <= 256px
 * on a canvas when supported, and returns a compact base64 data URL.
 */
export async function prepareAvatarDataUrl(file: File): Promise<string> {
  const normalizedType = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_AVATAR_MIME_TYPES.has(normalizedType)) {
    throw new Error('Chỉ hỗ trợ ảnh PNG, JPG, WebP hoặc GIF.');
  }
  if (file.size > MAX_AVATAR_FILE_BYTES) {
    throw new Error('Ảnh đại diện không được vượt quá 5 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (normalizedType === 'image/gif' && rawDataUrl.length <= MAX_AVATAR_DATA_URL_CHARS) {
    return rawDataUrl;
  }

  if (typeof document === 'undefined') {
    if (rawDataUrl.length > MAX_AVATAR_DATA_URL_CHARS) {
      throw new Error('Dung lượng ảnh sau xử lý vượt quá giới hạn cho phép.');
    }
    return rawDataUrl;
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (rawDataUrl.length > MAX_AVATAR_DATA_URL_CHARS) {
      throw new Error('Dung lượng ảnh sau xử lý vượt quá giới hạn cho phép.');
    }
    return rawDataUrl;
  }

  const img = await loadImage(rawDataUrl);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error('Không đọc được kích thước ảnh.');
  }

  const cropSize = Math.min(srcWidth, srcHeight);
  const sx = Math.floor((srcWidth - cropSize) / 2);
  const sy = Math.floor((srcHeight - cropSize) / 2);
  const outSize = Math.min(TARGET_AVATAR_SIZE, cropSize);

  canvas.width = outSize;
  canvas.height = outSize;
  ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, outSize, outSize);

  const candidates = [
    canvas.toDataURL('image/webp', 0.86),
    canvas.toDataURL('image/jpeg', 0.84),
    canvas.toDataURL('image/jpeg', 0.68),
  ];
  const compact = candidates.find(
    (entry) => entry.startsWith('data:image/') && entry.length <= MAX_AVATAR_DATA_URL_CHARS,
  );
  if (!compact) {
    throw new Error('Ảnh quá lớn sau khi nén, vui lòng chọn ảnh nhẹ hơn.');
  }
  return compact;
}
