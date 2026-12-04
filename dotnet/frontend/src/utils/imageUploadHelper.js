export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

export const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

export const ALLOWED_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';

// 500,000 bytes (<= 500 KB under both decimal KB and binary KiB)
export const MAX_IMAGE_BYTES = 500_000;
const MAX_INCOMING_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const INITIAL_MAX_DIMENSION = 1920;
const MIN_DIMENSION = 240;

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function hasAllowedExtension(fileName = '') {
  const lower = fileName.toLowerCase();
  return ALLOWED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function loadPreviewableImage(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      URL.revokeObjectURL(objectUrl);
      if (width > 0 && height > 0) {
        resolve({ img, width, height });
      } else {
        reject(new Error('ไฟล์รูปภาพไม่ถูกต้อง (ไม่สามารถแสดงตัวอย่างได้)'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          'รองรับเฉพาะไฟล์รูปภาพที่สามารถแสดงตัวอย่างในระบบได้ (JPG, PNG, WebP, GIF) เท่านั้น ไม่สามารถอ่านไฟล์นี้ได้'
        )
      );
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('ไม่สามารถบีบอัดรูปภาพได้'));
      },
      mimeType,
      quality
    );
  });
}

function buildJpegFileName(originalName = 'image.jpg') {
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  return `${base || 'image'}.jpg`;
}

async function encodeImageWithCanvas(img, origWidth, origHeight, maxBytes = MAX_IMAGE_BYTES, fileName = 'image.jpg', transform = null) {
  const rotateDeg = (((transform?.rotateDegrees || 0) % 360) + 360) % 360;
  const flipHorizontal = Boolean(transform?.flipHorizontal);
  const swap = rotateDeg === 90 || rotateDeg === 270;

  let targetW = swap ? origHeight : origWidth;
  let targetH = swap ? origWidth : origHeight;
  const maxSide = Math.max(targetW, targetH);
  if (maxSide > INITIAL_MAX_DIMENSION) {
    const scale = INITIAL_MAX_DIMENSION / maxSide;
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const qualities = [0.88, 0.80, 0.72, 0.64, 0.54, 0.44, 0.34, 0.28];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('เบราว์เซอร์ไม่รองรับการปรับแต่งรูปภาพอัตโนมัติ');
  }

  let bestBlob = null;
  let finalW = targetW;
  let finalH = targetH;

  for (let pass = 0; pass < 8; pass++) {
    canvas.width = targetW;
    canvas.height = targetH;
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.translate(targetW / 2, targetH / 2);
    if (flipHorizontal) {
      ctx.scale(-1, 1);
    }
    if (rotateDeg !== 0) {
      ctx.rotate((rotateDeg * Math.PI) / 180);
    }
    const drawW = swap ? targetH : targetW;
    const drawH = swap ? targetW : targetH;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    for (const q of qualities) {
      const blob = await canvasToBlob(canvas, 'image/jpeg', q);
      bestBlob = blob;
      finalW = targetW;
      finalH = targetH;

      if (blob.size <= maxBytes) {
        return {
          blob,
          width: finalW,
          height: finalH,
          name: buildJpegFileName(fileName),
        };
      }
    }

    if (Math.max(targetW, targetH) <= MIN_DIMENSION) break;
    targetW = Math.max(MIN_DIMENSION, Math.round(targetW * 0.8));
    targetH = Math.max(MIN_DIMENSION, Math.round(targetH * 0.8));
  }

  if (!bestBlob || bestBlob.size > maxBytes) {
    throw new Error('ไม่สามารถลดขนาดรูปภาพให้ไม่เกิน 500 KB ได้ กรุณาเลือกรูปภาพที่มีความละเอียดต่ำลง');
  }

  return {
    blob: bestBlob,
    width: finalW,
    height: finalH,
    name: buildJpegFileName(fileName),
  };
}

/**
 * Rotates and/or horizontally mirrors a local File before upload, returning <= maxBytes JPEG.
 */
export async function transformImageFile(
  file,
  { rotateDegrees = 0, flipHorizontal = false } = {},
  maxBytes = MAX_IMAGE_BYTES
) {
  if (!file) throw new Error('ไม่พบไฟล์รูปภาพ');
  const { img, width, height } = await loadPreviewableImage(file);
  const encoded = await encodeImageWithCanvas(img, width, height, maxBytes, file.name, {
    rotateDegrees,
    flipHorizontal,
  });
  const transformedFile = new File([encoded.blob], encoded.name, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });
  return {
    file: transformedFile,
    originalSize: file.size,
    finalSize: transformedFile.size,
    wasCompressed: encoded.blob.size < file.size || file.size > maxBytes,
    width: encoded.width,
    height: encoded.height,
  };
}

export function formatUploadCorrectionNotice(uploadedFiles = []) {
  if (!Array.isArray(uploadedFiles) || uploadedFiles.length === 0) return '';
  const flipped = uploadedFiles.filter((f) => f?.wasAutoFlipped);
  const rotated = uploadedFiles.filter((f) => f?.wasAutoRotated);
  const parts = [];
  if (flipped.length > 0) {
    parts.push(`กลับภาพซ้าย-ขวาที่กลับด้านจากกล้องหน้าอัตโนมัติ (${flipped.length} ไฟล์)`);
  }
  if (rotated.length > 0) {
    parts.push(`หมุนปรับทิศทางภาพที่กลับหัว/ตะแคงอัตโนมัติ (${rotated.length} ไฟล์)`);
  }
  return parts.length > 0 ? `ระบบตรวจพบและแก้ไข: ${parts.join(' และ ')}` : '';
}

/**
 * Validates that a file is a browser-previewable image (JPG, PNG, WebP, GIF)
 * and automatically resizes/compresses it to <= 500 KB if larger.
 */
export async function prepareImageForUpload(file, maxBytes = MAX_IMAGE_BYTES) {
  if (!file) {
    throw new Error('กรุณาเลือกไฟล์รูปภาพ');
  }

  if (file.size <= 0) {
    throw new Error('ไฟล์รูปภาพว่างเปล่า กรุณาเลือกไฟล์ใหม่');
  }

  if (file.size > MAX_INCOMING_BYTES) {
    throw new Error('ไฟล์ต้นฉบับมีขนาดใหญ่เกิน 25 MB กรุณาเลือกไฟล์ที่เล็กลง');
  }

  const mimeOk = file.type ? ALLOWED_IMAGE_MIME_TYPES.includes(file.type.toLowerCase()) : false;
  const extOk = hasAllowedExtension(file.name);
  if (!mimeOk && !extOk) {
    throw new Error(
      'รองรับเฉพาะไฟล์รูปภาพที่แสดงตัวอย่างในระบบได้ (JPG, PNG, WebP, GIF) เท่านั้น ไม่รองรับไฟล์ประเภทนี้'
    );
  }

  // Strictly verify the browser can actually decode & preview this file
  const { img, width: origWidth, height: origHeight } = await loadPreviewableImage(file);

  // Already within 500 KB limit -> keep original file intact
  if (file.size <= maxBytes) {
    return {
      file,
      originalSize: file.size,
      finalSize: file.size,
      wasCompressed: false,
      width: origWidth,
      height: origHeight,
    };
  }

  // File exceeds 500 KB -> resize & iteratively compress to JPEG <= maxBytes
  const encoded = await encodeImageWithCanvas(img, origWidth, origHeight, maxBytes, file.name, null);
  const compressedFile = new File([encoded.blob], encoded.name, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });
  return {
    file: compressedFile,
    originalSize: file.size,
    finalSize: compressedFile.size,
    wasCompressed: true,
    width: encoded.width,
    height: encoded.height,
  };
}
