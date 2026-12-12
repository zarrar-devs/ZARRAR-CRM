import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_FILE_LIMIT,
  CHAT_IMAGE_LIMIT,
  formatChatFileSize,
  formatFileSizeShort,
  safeChatFileName,
  validateChatFileContent,
  validateChatFileMetadata,
} from './chatFileValidation.js';

function file(bytes, name, type) {
  return new File([Uint8Array.from(bytes)], name, { type });
}

test('all file extensions and browser MIME types can be shared as downloads', () => {
  assert.equal(validateChatFileMetadata(file([1, 2, 3], 'contract.pdf', 'application/pdf')).ok, true);
  assert.equal(validateChatFileMetadata(file([1, 2, 3], 'contract.zip', 'application/zip')).ok, true);
  assert.equal(validateChatFileMetadata(file([1, 2, 3], 'database.db', 'application/octet-stream')).ok, true);
  assert.equal(validateChatFileMetadata(file([1, 2, 3], 'design.psd', '')).mime, 'application/octet-stream');
  assert.equal(validateChatFileMetadata(file([1, 2, 3], 'image.jpg', 'text/html')).ok, true);
  assert.equal(validateChatFileMetadata(file([1, 2, 3], 'image.jpg', 'text/html')).signatureMime, null);
});

test('one 50 MiB limit applies equally to images, contracts and other files', () => {
  assert.equal(CHAT_FILE_LIMIT, 50 * 1024 * 1024);
  assert.equal(CHAT_IMAGE_LIMIT, CHAT_FILE_LIMIT);
  assert.equal(validateChatFileMetadata({ name: 'image.png', type: 'image/png', size: CHAT_FILE_LIMIT }).ok, true);
  assert.equal(validateChatFileMetadata({ name: 'contract.pdf', type: 'application/pdf', size: CHAT_FILE_LIMIT }).ok, true);
  assert.equal(validateChatFileMetadata({ name: 'archive.zip', type: 'application/zip', size: CHAT_FILE_LIMIT + 1 }).ok, false);
  assert.equal(validateChatFileMetadata({ name: 'empty.txt', type: 'text/plain', size: 0 }).ok, false);
});

test('known file signatures still prevent renamed images or contracts', async () => {
  assert.equal((await validateChatFileContent(file([0xff, 0xd8, 0xff, 0x00], 'photo.jpg', 'image/jpeg'))).ok, true);
  assert.equal((await validateChatFileContent(file([0x4d, 0x5a, 0x90, 0x00], 'photo.jpg', 'image/jpeg'))).ok, false);
  assert.equal((await validateChatFileContent(file([...Buffer.from('%PDF-1.7\n'), 0x25], 'report.pdf', 'application/pdf'))).ok, true);
  assert.equal((await validateChatFileContent(file([0x4d, 0x5a, 0x90, 0x00], 'payload.pdf', 'application/pdf'))).ok, false);
});

test('Office Open XML files need a ZIP signature and the expected Office directory', async () => {
  const docx = new Uint8Array(256);
  docx.set([0x50, 0x4b, 0x03, 0x04], 0);
  docx.set(Buffer.from('word/document.xml'), 120);
  assert.equal((await validateChatFileContent(file(docx, 'document.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))).ok, true);
  const renamedZip = new Uint8Array(256);
  renamedZip.set([0x50, 0x4b, 0x03, 0x04], 0);
  renamedZip.set(Buffer.from('scripts/payload.js'), 120);
  assert.equal((await validateChatFileContent(file(renamedZip, 'document.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))).ok, false);
});

test('the chat reports the exact original byte count and MiB value', () => {
  assert.equal(formatChatFileSize(1048576), '1,048,576 bytes · 1.00 MiB');
  assert.equal(formatChatFileSize(73945), '73,945 bytes · 0.07 MiB');
});

test('sanitized chat object names cannot contain path separators or hidden path prefixes', () => {
  assert.equal(safeChatFileName('../../my budget final.pdf'), 'my_budget_final.pdf');
  assert.equal(safeChatFileName('..'), 'attachment');
});

test('formatFileSizeShort gives compact sizes', () => {
  assert.equal(formatFileSizeShort(13), '13 B');
  assert.equal(formatFileSizeShort(73945), '72.2 KB');
  assert.equal(formatFileSizeShort(5 * 1024 * 1024), '5.0 MB');
});
