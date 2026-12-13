export const CHAT_FILE_LIMIT = 50 * 1024 * 1024;
export const CHAT_IMAGE_LIMIT = CHAT_FILE_LIMIT;

export const CHAT_MIME_BY_EXTENSION = Object.freeze({
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv', txt: 'text/plain',
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
});

const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,119}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,119}$/i;

function extensionOf(name) {
  const value = String(name || '').split('.').pop().toLowerCase();
  return value === String(name || '').toLowerCase() ? '' : value;
}
function beginsWith(bytes, signature) {
  return signature.every((value, index) => bytes[index] === value);
}
function decodeAscii(bytes) {
  let value = '';
  for (let index = 0; index < bytes.length; index += 1) value += String.fromCharCode(bytes[index]);
  return value;
}

export function safeChatFileName(name) {
  const base = String(name || 'attachment')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^[._-]+/, '')
    .slice(-120);
  return base || 'attachment';
}

/** Compact human-readable size (B / KB / MB) for chips and badges. */
export function formatFileSizeShort(bytes) {
  const size = Math.max(0, Math.floor(Number(bytes) || 0));
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatChatFileSize(bytes) {
  const size = Math.max(0, Math.floor(Number(bytes) || 0));
  const mib = (size / (1024 * 1024)).toFixed(2);
  return `${size.toLocaleString()} bytes · ${mib} MiB`;
}

/**
 * Any file type can be shared as an attachment. Unknown browser MIME types are
 * preserved, and missing MIME values become application/octet-stream.
 */
export function validateChatFileMetadata(file) {
  if (!file || typeof file.name !== 'string' || !file.name.trim() || !Number.isFinite(Number(file.size))) {
    return { ok: false, error: 'Choose a valid file.' };
  }
  if (Number(file.size) <= 0) return { ok: false, error: 'Empty files cannot be uploaded.' };
  if (Number(file.size) > CHAT_FILE_LIMIT) {
    return { ok: false, error: `Each file can be up to 50 MB on the current Supabase plan. This file is ${formatChatFileSize(file.size)}.` };
  }
  if (file.name.length > 255) return { ok: false, error: 'File names must be 255 characters or fewer.' };

  const extension = extensionOf(file.name);
  const knownMime = CHAT_MIME_BY_EXTENSION[extension];
  const declaredMime = String(file.type || '').trim().toLowerCase();
  if (declaredMime && !MIME_PATTERN.test(declaredMime)) {
    return { ok: false, error: 'The browser supplied an invalid file content type.' };
  }
  const mime = declaredMime && declaredMime !== 'application/octet-stream'
    ? declaredMime
    : (knownMime || 'application/octet-stream');
  const signatureMime = knownMime && (!declaredMime || declaredMime === 'application/octet-stream' || declaredMime === knownMime)
    ? knownMime
    : null;
  return { ok: true, mime, signatureMime, extension, size: Number(file.size) };
}

/**
 * Validate well-known formats when their MIME type is recognized. All other
 * extensions/MIME types remain shareable as opaque downloads and are never
 * executed or embedded by the chat UI.
 */
export async function validateChatFileContent(file) {
  const metadata = validateChatFileMetadata(file);
  if (!metadata.ok) return metadata;
  if (typeof file.slice !== 'function') return { ok: false, error: 'This browser cannot inspect the selected file.' };

  try {
    const head = new Uint8Array(await file.slice(0, Math.min(file.size, 128 * 1024)).arrayBuffer());
    const mime = metadata.signatureMime;
    if (mime === 'image/jpeg' && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
      return { ok: false, error: 'The selected file is not a valid JPEG image.' };
    }
    if (mime === 'image/png' && !beginsWith(head, PNG_SIGNATURE)) {
      return { ok: false, error: 'The selected file is not a valid PNG image.' };
    }
    if (mime === 'image/webp' && !(decodeAscii(head.slice(0, 4)) === 'RIFF' && decodeAscii(head.slice(8, 12)) === 'WEBP')) {
      return { ok: false, error: 'The selected file is not a valid WEBP image.' };
    }
    if (mime === 'image/gif' && !['GIF87a', 'GIF89a'].includes(decodeAscii(head.slice(0, 6)))) {
      return { ok: false, error: 'The selected file is not a valid GIF image.' };
    }
    if (mime === 'application/pdf' && !decodeAscii(head.slice(0, 1024)).trimStart().startsWith('%PDF-')) {
      return { ok: false, error: 'The selected file does not have a valid PDF signature.' };
    }
    if (mime === 'application/msword' || mime === 'application/vnd.ms-excel') {
      if (!beginsWith(head, OLE_SIGNATURE)) return { ok: false, error: 'The selected Office file signature is invalid.' };
    }
    if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
      const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 256 * 1024)).arrayBuffer());
      const zipLike = head[0] === 0x50 && head[1] === 0x4b && [0x03, 0x05, 0x07].includes(head[2]);
      const directory = `${decodeAscii(head)}${decodeAscii(tail)}`;
      const expectedDirectory = mime.includes('wordprocessingml') ? 'word/' : 'xl/';
      if (!zipLike || !directory.includes(expectedDirectory)) {
        return { ok: false, error: 'The selected file is not a valid DOCX/XLSX document.' };
      }
    }
    if (mime === 'text/plain' || mime === 'text/csv') {
      const sample = head.slice(0, Math.min(head.length, 8192));
      if (sample.includes(0)) return { ok: false, error: 'This file contains binary data and cannot be sent as TXT/CSV.' };
    }
    return metadata;
  } catch {
    return { ok: false, error: 'The selected file could not be inspected. Please choose it again.' };
  }
}
