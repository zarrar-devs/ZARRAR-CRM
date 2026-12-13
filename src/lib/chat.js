import { getSupabaseEmployeeDirectory, supabaseFetch, supabaseStorageFetch, supabaseStorageUploadWithProgress, supabaseStorageResumableUploadWithProgress } from './supabase';
import { validateChatFileContent, validateChatFileMetadata, safeChatFileName } from './chatFileValidation';
import { MAX_CHAT_MESSAGE_HTML, MAX_CHAT_MESSAGE_TEXT, isRichTextEmpty, plainTextFromRichHtml, sanitizeRichTextHtml } from './chatRichText';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function paramsPath(table, values = {}) {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null) params.set(key, String(value));
  });
  return `${table}?${params.toString()}`;
}
function inFilter(ids) { return `in.(${ids.join(',')})`; }

async function jsonResponse(response) {
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (!response.ok) {
    const detail = body?.message || body?.error_description || body?.error || body?.hint;
    throw new Error(detail || `Chat request failed (${response.status}).`);
  }
  return body;
}

async function rest(path, options) {
  return jsonResponse(await supabaseFetch(path, options));
}
async function rpc(name, payload = {}) {
  return rest(`rpc/${name}`, { method: 'POST', body: JSON.stringify(payload) });
}

export async function syncChatDirectory() {
  return getSupabaseEmployeeDirectory();
}

export async function getMyChatProfile(appwriteUserId) {
  const rows = await rest(paramsPath('chat_profiles', {
    appwrite_user_id: `eq.${appwriteUserId}`,
    select: 'id,appwrite_user_id,display_name,email,role,is_active',
    limit: 1,
  }));
  const profile = Array.isArray(rows) ? rows[0] : null;
  if (!profile?.id || !profile.is_active) throw new Error('Your verified employee chat profile is not active.');
  return profile;
}

export async function listEmployees(directory = null) {
  const employees = directory || await syncChatDirectory();
  return [...employees].sort((a, b) => String(a.display_name).localeCompare(String(b.display_name)));
}

export async function createDirectConversation(profileId) {
  if (!UUID.test(profileId)) throw new Error('Invalid employee selection.');
  return rpc('chat_get_or_create_direct', { p_other_profile_id: profileId });
}
export async function createGroupConversation(name, memberIds) {
  return rpc('chat_create_group', { p_name: name, p_member_ids: memberIds });
}
export async function addGroupMember(conversationId, profileId) {
  return rpc('chat_add_group_member', { p_conversation_id: conversationId, p_profile_id: profileId });
}
export async function removeGroupMember(conversationId, profileId) {
  return rpc('chat_remove_group_member', { p_conversation_id: conversationId, p_profile_id: profileId });
}
export async function renameGroup(conversationId, name) {
  return rpc('chat_rename_group', { p_conversation_id: conversationId, p_name: name });
}
export async function setGroupMemberRole(conversationId, profileId, memberRole) {
  if (!['admin', 'member'].includes(memberRole)) throw new Error('Invalid group role.');
  return rpc('chat_set_group_member_role', {
    p_conversation_id: conversationId,
    p_profile_id: profileId,
    p_member_role: memberRole,
  });
}
export async function markConversationRead(conversationId) {
  return rpc('chat_mark_read', { p_conversation_id: conversationId });
}

export async function getUnreadTotal() {
  const value = await rpc('chat_unread_count');
  return Math.max(0, Math.floor(Number(value) || 0));
}

export async function listConversations(profileId) {
  const summaries = await rpc('chat_list_conversations');
  if (!Array.isArray(summaries) || !summaries.length) return [];
  const ids = summaries.map((item) => item.conversation_id);
  const members = await rest(paramsPath('chat_members', {
    conversation_id: inFilter(ids),
    select: 'conversation_id,profile_id,member_role,chat_profiles(id,appwrite_user_id,display_name,email,role)',
    limit: 1000,
  }));
  const memberMap = new Map();
  (members || []).forEach((member) => {
    if (!memberMap.has(member.conversation_id)) memberMap.set(member.conversation_id, []);
    if (member.chat_profiles) memberMap.get(member.conversation_id).push({
      ...member.chat_profiles,
      member_role: member.member_role,
    });
  });

  return summaries.map((summary) => {
    const participants = memberMap.get(summary.conversation_id) || [];
    const other = participants.find((person) => person.id !== profileId);
    const lastMessage = summary.last_message_id ? {
      id: summary.last_message_id,
      content: summary.last_message_content,
      sender_id: summary.last_message_sender_id,
      created_at: summary.last_message_created_at,
      deleted_at: summary.last_message_deleted_at,
    } : null;
    return {
      id: summary.conversation_id,
      type: summary.type,
      name: summary.name,
      created_at: summary.created_at,
      last_message_at: summary.last_message_at,
      member_role: summary.member_role,
      last_read_at: summary.last_read_at,
      muted_until: summary.muted_until,
      participants,
      other,
      last_message: lastMessage,
      unread_count: Number(summary.unread_count) || 0,
      title: summary.type === 'group' ? summary.name : (other?.display_name || 'Direct message'),
    };
  });
}

async function hydrateMessages(rows) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const profileIds = [...new Set(rows.map((row) => row.sender_id))];
  const [attachments, reactions, profiles] = await Promise.all([
    rest(paramsPath('chat_attachments', {
      message_id: inFilter(ids),
      select: 'id,message_id,file_name,mime_type,size_bytes,object_path,created_at',
      order: 'created_at.asc',
    })),
    rest(paramsPath('chat_reactions', {
      message_id: inFilter(ids),
      select: 'id,message_id,profile_id,emoji,created_at',
    })),
    rest(paramsPath('chat_profiles', {
      id: inFilter(profileIds),
      select: 'id,appwrite_user_id,display_name,role',
    })),
  ]);
  const attachmentMap = new Map();
  (attachments || []).forEach((item) => {
    if (!attachmentMap.has(item.message_id)) attachmentMap.set(item.message_id, []);
    attachmentMap.get(item.message_id).push(item);
  });
  const reactionMap = new Map();
  (reactions || []).forEach((item) => {
    if (!reactionMap.has(item.message_id)) reactionMap.set(item.message_id, []);
    reactionMap.get(item.message_id).push(item);
  });
  const profileMap = new Map((profiles || []).map((person) => [person.id, person]));
  return rows.map((message) => ({
    ...message,
    sender: profileMap.get(message.sender_id) || { id: message.sender_id, display_name: 'Employee' },
    attachments: attachmentMap.get(message.id) || [],
    reactions: reactionMap.get(message.id) || [],
  }));
}

export async function loadMessages(conversationId, { before = null, limit = 30 } = {}) {
  if (!UUID.test(conversationId)) throw new Error('Invalid conversation.');
  const values = {
    conversation_id: `eq.${conversationId}`,
    select: 'id,conversation_id,sender_id,content,reply_to_message_id,created_at,edited_at,deleted_at',
    order: 'created_at.desc,id.desc',
    limit: Math.min(50, Math.max(1, Number(limit) || 30)),
  };
  if (before) values.created_at = `lt.${before}`;
  const rows = await rest(paramsPath('chat_messages', values));
  const hydrated = await hydrateMessages(Array.isArray(rows) ? rows : []);
  return hydrated.reverse();
}

export async function loadMessagesAround(conversationId, targetMessage, { beforeLimit = 10, afterLimit = 20 } = {}) {
  if (!UUID.test(conversationId) || !UUID.test(targetMessage?.id)) throw new Error('Invalid conversation message.');
  const base = {
    conversation_id: `eq.${conversationId}`,
    select: 'id,conversation_id,sender_id,content,reply_to_message_id,created_at,edited_at,deleted_at',
    deleted_at: 'is.null',
  };
  const [beforeRows, targetRows, afterRows] = await Promise.all([
    rest(paramsPath('chat_messages', {
      ...base,
      created_at: `lt.${targetMessage.created_at}`,
      order: 'created_at.desc,id.desc',
      limit: Math.min(20, Math.max(0, beforeLimit)),
    })),
    rest(paramsPath('chat_messages', { ...base, id: `eq.${targetMessage.id}`, limit: 1 })),
    rest(paramsPath('chat_messages', {
      ...base,
      created_at: `gte.${targetMessage.created_at}`,
      order: 'created_at.asc,id.asc',
      limit: Math.min(40, Math.max(1, afterLimit)),
    })),
  ]);
  const unique = new Map();
  [...(beforeRows || []), ...(targetRows || []), ...(afterRows || [])].forEach((row) => unique.set(row.id, row));
  const rows = [...unique.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  return hydrateMessages(rows);
}

export async function searchConversationMessages(conversationId, term) {
  const normalized = String(term || '').trim().replace(/[,*()]/g, ' ').slice(0, 100);
  if (!normalized) return [];
  const rows = await rest(paramsPath('chat_messages', {
    conversation_id: `eq.${conversationId}`,
    content: `ilike.*${normalized}*`,
    deleted_at: 'is.null',
    select: 'id,conversation_id,sender_id,content,reply_to_message_id,created_at,edited_at,deleted_at',
    order: 'created_at.desc',
    limit: 50,
  }));
  return hydrateMessages(rows || []);
}

export async function sendMessage({ conversationId, profileId, content, replyTo = null, attachmentOnly = false }) {
  const text = sanitizeRichTextHtml(String(content || '').trim());
  const plainText = plainTextFromRichHtml(text);
  if ((isRichTextEmpty(text) && !attachmentOnly) || plainText.length > MAX_CHAT_MESSAGE_TEXT || text.length > MAX_CHAT_MESSAGE_HTML) {
    throw new Error(`Write a message up to ${MAX_CHAT_MESSAGE_TEXT.toLocaleString()} text characters or attach a file.`);
  }
  const rows = await rest('chat_messages?select=id,conversation_id,sender_id,content,reply_to_message_id,created_at,edited_at,deleted_at', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      conversation_id: conversationId,
      sender_id: profileId,
      content: text,
      reply_to_message_id: replyTo || null,
    }),
  });
  const message = Array.isArray(rows) ? rows[0] : rows;
  if (!message?.id) throw new Error('Your message was not saved.');
  return message;
}

export async function uploadChatAttachment({ file, conversationId, messageId, profileId, onProgress }) {
  if (!file) throw new Error('Choose a file first.');
  const validation = await validateChatFileContent(file);
  if (!validation.ok) throw new Error(validation.error);

  // Send the original File directly. Never resize, transcode, recompress, or
  // replace its bytes; the saved byte count is the selected file.size.
  const actualMime = validation.mime || 'application/octet-stream';
  const objectName = `${crypto.randomUUID()}_${safeChatFileName(file.name).toLowerCase()}`;
  const objectPath = `${conversationId}/${messageId}/${objectName}`;
  const objectUrl = `object/chat-attachments/${objectPath.split('/').map(encodeURIComponent).join('/')}`;
  if (file.size > 6 * 1024 * 1024) {
    await supabaseStorageResumableUploadWithProgress(objectPath, file, {
      contentType: actualMime,
      onProgress,
    });
  } else {
    await supabaseStorageUploadWithProgress(objectUrl, file, {
      contentType: actualMime,
      onProgress,
    });
  }

  try {
    const rows = await rest('chat_attachments?select=id,message_id,conversation_id,uploaded_by,bucket_id,object_path,file_name,mime_type,size_bytes,created_at', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        message_id: messageId,
        conversation_id: conversationId,
        uploaded_by: profileId,
        bucket_id: 'chat-attachments',
        object_path: objectPath,
        file_name: file.name,
        mime_type: actualMime,
        size_bytes: file.size,
      }),
    });
    return Array.isArray(rows) ? rows[0] : rows;
  } catch (error) {
    await supabaseStorageFetch('object/chat-attachments', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [objectPath] }),
    }).catch(() => {});
    throw error;
  }
}

export async function getAttachmentBlob(attachment) {
  const path = String(attachment.object_path || '').split('/').map(encodeURIComponent).join('/');
  const response = await supabaseStorageFetch(`object/authenticated/chat-attachments/${path}`);
  if (!response.ok) throw new Error('This attachment is no longer available or you no longer have access.');
  return response.blob();
}

export async function removeAttachmentObjects(attachments) {
  const paths = (attachments || []).map((item) => item.object_path).filter(Boolean);
  if (!paths.length) return;
  const response = await supabaseStorageFetch('object/chat-attachments', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  });
  await jsonResponse(response);
  const ids = (attachments || []).map((item) => item.id).filter(Boolean);
  if (ids.length) {
    await jsonResponse(await supabaseFetch(paramsPath('chat_attachments', { id: inFilter(ids) }), { method: 'DELETE' }));
  }
}

export async function editMessage(messageId, content) {
  const text = sanitizeRichTextHtml(String(content || '').trim());
  const plainText = plainTextFromRichHtml(text);
  if (isRichTextEmpty(text) || plainText.length > MAX_CHAT_MESSAGE_TEXT || text.length > MAX_CHAT_MESSAGE_HTML) {
    throw new Error(`Message must contain 1 to ${MAX_CHAT_MESSAGE_TEXT.toLocaleString()} text characters.`);
  }
  const rows = await rest(paramsPath('chat_messages', { id: `eq.${messageId}`, select: 'id,content,edited_at' }), {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ content: text }),
  });
  return Array.isArray(rows) ? rows[0] : rows;
}

export async function deleteMessage(message) {
  if (message.attachments?.length) await removeAttachmentObjects(message.attachments);
  const rows = await rest(paramsPath('chat_messages', { id: `eq.${message.id}`, select: 'id' }), {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ deleted_at: new Date().toISOString() }),
  });
  return Array.isArray(rows) ? rows[0] : rows;
}

export async function toggleReaction(messageId, profileId, emoji, active) {
  if (active) {
    await rest('chat_reactions', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ message_id: messageId, profile_id: profileId, emoji }),
    });
  } else {
    await rest(paramsPath('chat_reactions', {
      message_id: `eq.${messageId}`, profile_id: `eq.${profileId}`, emoji: `eq.${emoji}`,
    }), { method: 'DELETE' });
  }
}

export async function fetchNewMessages(profileId, since) {
  const memberships = await rest(paramsPath('chat_members', {
    profile_id: `eq.${profileId}`,
    select: 'conversation_id,muted_until,chat_conversations(id,name,type)',
    limit: 500,
  }));
  const membershipMap = new Map((memberships || []).map((item) => [item.conversation_id, item]));
  const ids = [...membershipMap.keys()];
  if (!ids.length) return [];
  const rows = await rest(paramsPath('chat_messages', {
    conversation_id: inFilter(ids),
    created_at: `gt.${since}`,
    sender_id: `neq.${profileId}`,
    deleted_at: 'is.null',
    select: 'id,conversation_id,sender_id,content,created_at,deleted_at',
    order: 'created_at.asc,id.asc',
    limit: 200,
  }));
  if (!rows?.length) return [];
  const hydrated = await hydrateMessages(rows);
  return hydrated.map((message) => {
    const member = membershipMap.get(message.conversation_id);
    return {
      ...message,
      sender_name: message.sender?.display_name || 'Employee',
      sender_appwrite_user_id: null,
      conversation_name: member?.chat_conversations?.type === 'direct'
      ? `Direct message with ${message.sender?.display_name || 'employee'}`
      : (member?.chat_conversations?.name || 'Group message'),
      member: { muted_until: member?.muted_until },
    };
  });
}

export async function searchDirectoryEmployees(directory, term) {
  const normalized = String(term || '').trim().toLocaleLowerCase();
  if (!normalized) return directory || [];
  return (directory || []).filter((item) => `${item.display_name} ${item.email || ''} ${item.role}`.toLocaleLowerCase().includes(normalized));
}

export function validateChatFile(file) {
  return validateChatFileMetadata(file);
}
