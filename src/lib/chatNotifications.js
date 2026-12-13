import { plainTextFromRichHtml } from './chatRichText.js';

export const ORIGINAL_FAVICON_HREF = '/favicon.svg';

export function clampUnreadCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
}

export function formatUnreadCount(value) {
  const count = clampUnreadCount(value);
  return count > 99 ? '99+' : String(count);
}

export function getNotificationPermissionState({ supported = true, permission = 'default', desktopEnabled = false } = {}) {
  if (!supported) return 'unsupported';
  if (permission === 'denied') return 'blocked';
  if (permission === 'granted' && desktopEnabled) return 'enabled';
  return 'disabled';
}

export function shouldSuppressDesktopNotification({
  senderId,
  currentProfileId,
  currentAppwriteUserId,
  senderAppwriteUserId,
  conversationId,
  activeConversationId,
  isDocumentVisible,
  hasWindowFocus,
  mutedUntil,
  now = Date.now(),
}) {
  const isSelf = Boolean(
    (senderId && currentProfileId && senderId === currentProfileId)
    || (senderAppwriteUserId && currentAppwriteUserId && senderAppwriteUserId === currentAppwriteUserId),
  );
  const isMuted = mutedUntil && Number.isFinite(Date.parse(mutedUntil)) && Date.parse(mutedUntil) > now;
  const isActivelyViewing = Boolean(
    conversationId && activeConversationId === conversationId && isDocumentVisible && hasWindowFocus,
  );
  return isSelf || Boolean(isMuted) || isActivelyViewing;
}

export function buildMessageNotificationBody(message, { showPreview = true } = {}) {
  if (!showPreview) return 'New message';
  const attachments = Array.isArray(message?.attachments) ? message.attachments : [];
  if (attachments.length) {
    const first = attachments[0] || {};
    const mime = String(first.mime_type || first.mimeType || '');
    const name = String(first.file_name || first.fileName || 'Attachment');
    if (mime.startsWith('image/')) return attachments.length > 1 ? `Sent ${attachments.length} images` : 'Sent an image';
    return attachments.length > 1 ? `Sent ${attachments.length} files` : `Sent a file: ${name}`;
  }
  const content = plainTextFromRichHtml(message?.content || '').replace(/\s+/g, ' ').trim();
  if (!content) return 'Sent a message';
  return content.length > 120 ? `${content.slice(0, 117)}…` : content;
}

export function buildUnreadFaviconDataUrl(value) {
  const count = clampUnreadCount(value);
  if (!count) return ORIGINAL_FAVICON_HREF;
  const label = formatUnreadCount(count);
  const fontSize = label.length >= 3 ? 5.7 : label.length === 2 ? 7 : 9;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0E1A2B"/><path d="M9 9h14l-10 14h10" fill="none" stroke="#F4B942" stroke-width="3" stroke-linecap="square"/><circle cx="24" cy="8" r="8" fill="#E5484D" stroke="#fff" stroke-width="1.2"/><text x="24" y="10.8" text-anchor="middle" font-family="Arial,sans-serif" font-size="${fontSize}" font-weight="700" fill="#fff">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

let originalFaviconHref = null;

export function applyChatTabIndicator(unreadCount, doc = globalThis.document) {
  if (!doc?.head) return;
  let link = doc.querySelector('link[rel~="icon"]');
  if (!link) {
    link = doc.createElement('link');
    link.rel = 'icon';
    link.href = ORIGINAL_FAVICON_HREF;
    doc.head.appendChild(link);
  }
  if (originalFaviconHref === null) {
    originalFaviconHref = link.getAttribute('href') || ORIGINAL_FAVICON_HREF;
  }
  link.href = clampUnreadCount(unreadCount) > 0
    ? buildUnreadFaviconDataUrl(unreadCount)
    : originalFaviconHref;
}

export function buildTabTitle(baseTitle, unreadCount) {
  const count = clampUnreadCount(unreadCount);
  return count > 0 ? `(${formatUnreadCount(count)}) ${baseTitle}` : baseTitle;
}

/**
 * Cross-tab duplicate guard. It stores only recently notified message IDs (not chat content).
 * Web Locks serialize claims where supported; localStorage is a best-effort fallback.
 */
export function createNotificationDeduper({
  storage = globalThis.localStorage,
  locks = globalThis.navigator?.locks,
  memory = new Set(),
} = {}) {
  const claimOnce = (userId, messageId) => {
    if (!userId || !messageId) return false;
    const key = `zarrar-chat-notified:${userId}`;
    const memoryKey = `${userId}:${messageId}`;
    if (memory.has(memoryKey)) return false;
    let recent = [];
    try {
      const parsed = JSON.parse(storage?.getItem(key) || '[]');
      if (Array.isArray(parsed)) recent = parsed.filter((value) => typeof value === 'string').slice(-100);
    } catch { /* use the in-memory fallback */ }
    if (recent.includes(String(messageId))) return false;
    memory.add(memoryKey);
    recent.push(String(messageId));
    try { storage?.setItem(key, JSON.stringify(recent.slice(-100))); } catch { /* private browsing can block storage */ }
    return true;
  };

  return async (userId, messageId) => {
    if (!userId || !messageId) return false;
    if (locks?.request) {
      try {
        return await locks.request(`zarrar-chat-notification:${userId}:${messageId}`, { ifAvailable: true }, (lock) => (
          lock ? claimOnce(userId, messageId) : false
        ));
      } catch { /* fall back to the localStorage / memory guard */ }
    }
    return claimOnce(userId, messageId);
  };
}

export function clearNotificationDeduperForUser(userId, storage) {
  if (!userId) return;
  try {
    const targetStorage = storage === undefined ? globalThis.localStorage : storage;
    targetStorage?.removeItem(`zarrar-chat-notified:${userId}`);
  } catch { /* storage may be unavailable */ }
}

export function getConversationMuteUntil(member) {
  return member?.muted_until || member?.mutedUntil || null;
}

export function publishChatMessageNotification(message) {
  if (typeof window === 'undefined' || !message || typeof message !== 'object') return;
  window.dispatchEvent(new CustomEvent('zarrar:chat-message', { detail: message }));
}

export function publishChatUnreadCount(count) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('zarrar:chat-unread-count', { detail: { count: clampUnreadCount(count) } }));
}

export function publishActiveChatConversation(conversationId) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('zarrar:chat-active-conversation', { detail: { conversationId: conversationId || null } }));
}
