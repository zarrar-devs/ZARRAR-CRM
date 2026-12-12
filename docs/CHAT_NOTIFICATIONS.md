# Team Chat browser notification foundation

## What is included

- Native Notifications API wrapper, requested only from an explicit Settings action.
- Correct permission states: enabled, disabled, blocked, unsupported.
- Message previews can be disabled. Image and document attachments receive suitable notification text.
- Self messages, actively viewed conversations and muted conversations are suppressed.
- Message IDs are de-duplicated per employee across tabs using Web Locks where available and a bounded localStorage fallback. Message bodies are not persisted by the de-duplication feature.
- Dynamic SVG data-URL favicon badge; the original `/favicon.svg` stays unchanged and is restored at zero unread and logout.
- Tab title displays the route title with unread count.
- Preferences saved in `public.chat_notification_preferences`; RLS limits each employee to their own row.
- Invoker-only `chat_unread_count()` RPC derives unread counts from `chat_members.last_read_at`.

## Settings and permissions

Open CRM Settings → Team Chat notifications. The browser permission request is triggered only by clicking **Enable desktop notifications**. A denied browser permission is presented as blocked; the app does not repeatedly prompt. Sound and preview settings are persisted separately.

Notifications can run when the CRM page remains open in a background tab or minimized browser. They do not continue after the browser is fully closed; that would require a separately designed Push API and service-worker subscription.

## Future Team Chat event wiring

When the Team Chat page and authorized Supabase Realtime subscription are present, call these helpers from the authenticated conversation event layer:

- `publishChatMessageNotification(message)` for a new message. Include `id`, `conversation_id`, `sender_id`, `sender_name`, `conversation_name`, optional `sender_appwrite_user_id`, `attachments`, and member `muted_until`.
- `publishChatUnreadCount(count)` after authoritative unread count changes.
- `publishActiveChatConversation(conversationId)` when opening or leaving a conversation.
- Dispatch `zarrar:chat-conversation-read` with `{ unreadCount }` after a successful read marker update.

The current source archive does not yet include `TeamChat.jsx`, the `chat_conversations`, `chat_members`, `chat_messages`, `chat_attachments` tables, or a Realtime subscription. The event bridge therefore cannot receive actual chat messages until that underlying feature exists. Notification clicks are prepared for `/team-chat?conversation=<id>`, but that route is not yet present.

## Database changes

Apply the additive SQL files under `supabase/migrations/` in order. The preferences migration references `chat_profiles`; the unread count RPC intentionally returns zero before `chat_members` and `chat_messages` are installed. It uses invoker privileges and does not create permanent notification-delivery records.

## Credentials

No new environment variables were added. Existing credential configuration and API implementations are retained as in the original uploaded CRM source. Do not copy private signing keys, Supabase secret/service-role credentials, or Gemini private API credentials into client-side source. A Supabase publishable key is designed for browser exposure, but it is not an authorization boundary; RLS and user JWT claims remain essential.
