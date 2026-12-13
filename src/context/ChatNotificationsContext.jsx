import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useToast } from '../components/ui';
import { supabaseFetch } from '../lib/supabase';
import { fetchNewMessages } from '../lib/chat';
import { publishChatMessageNotification } from '../lib/chatNotifications';
import {
  applyChatTabIndicator,
  buildMessageNotificationBody,
  clearNotificationDeduperForUser,
  createNotificationDeduper,
  getConversationMuteUntil,
  getNotificationPermissionState,
  shouldSuppressDesktopNotification,
} from '../lib/chatNotifications';

const DEFAULT_PREFERENCES = Object.freeze({
  desktop_enabled: false,
  sound_enabled: false,
  show_preview: true,
});

const ChatNotificationsContext = createContext(null);
export const useChatNotifications = () => useContext(ChatNotificationsContext);

function getBrowserPermission() {
  return typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported';
}

function buildQuery(table, values) {
  const params = new URLSearchParams(values);
  return `${table}?${params.toString()}`;
}

async function readJson(response) {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.message || body?.error || `Supabase request failed (${response.status}).`);
  return body;
}

function playChatSound() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const audio = new AudioContextClass();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 740;
    gain.gain.setValueAtTime(0.0001, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, audio.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.18);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.19);
    oscillator.onended = () => audio.close().catch(() => {});
  } catch { /* browsers may require an earlier user gesture */ }
}

export function ChatNotificationsProvider({ children }) {
  const { user } = useAuth();
  const toast = useToast();
  const [profileId, setProfileId] = useState('');
  const [preferences, setPreferences] = useState({ ...DEFAULT_PREFERENCES });
  const [preferencesLoading, setPreferencesLoading] = useState(false);
  const [preferencesError, setPreferencesError] = useState('');
  const [permission, setPermission] = useState(getBrowserPermission);
  const [unreadCount, setUnreadCount] = useState(0);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [activeConversationId, setActiveConversationId] = useState(null);
  const deduperRef = useRef(null);
  const preferencesRef = useRef(preferences);
  const profileIdRef = useRef(profileId);
  const activeConversationRef = useRef(activeConversationId);
  const previousUserIdRef = useRef(user?.$id || '');

  useEffect(() => { preferencesRef.current = preferences; }, [preferences]);
  useEffect(() => { profileIdRef.current = profileId; }, [profileId]);
  useEffect(() => { activeConversationRef.current = activeConversationId; }, [activeConversationId]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try { deduperRef.current = createNotificationDeduper(); } catch { deduperRef.current = createNotificationDeduper({ storage: null, locks: null }); }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadPreferences() {
      const currentUserId = user?.$id || '';
      if (previousUserIdRef.current && previousUserIdRef.current !== currentUserId) {
        clearNotificationDeduperForUser(previousUserIdRef.current);
      }
      previousUserIdRef.current = currentUserId;
      setProfileId('');
      setPreferences({ ...DEFAULT_PREFERENCES });
      setPreferencesError('');
      setUnreadCount(0);
      setActiveConversationId(null);
      setPermission(getBrowserPermission());
      applyChatTabIndicator(0);
      if (!user?.$id) return;

      setPreferencesLoading(true);
      try {
        const profilePath = buildQuery('chat_profiles', {
          appwrite_user_id: `eq.${user.$id}`,
          select: 'id',
          limit: '1',
        });
        const profiles = await readJson(await supabaseFetch(profilePath));
        const id = Array.isArray(profiles) ? profiles[0]?.id : null;
        if (!id) throw new Error('Your employee chat profile is not available yet.');
        if (cancelled) return;
        setProfileId(id);

        const prefsPath = buildQuery('chat_notification_preferences', {
          profile_id: `eq.${id}`,
          select: 'desktop_enabled,sound_enabled,show_preview',
          limit: '1',
        });
        const rows = await readJson(await supabaseFetch(prefsPath));
        let saved = Array.isArray(rows) ? rows[0] : null;
        if (!saved) {
          const created = await readJson(await supabaseFetch('chat_notification_preferences', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ profile_id: id, ...DEFAULT_PREFERENCES }),
          }));
          saved = Array.isArray(created) ? created[0] : created;
        }
        if (!cancelled) {
          setPreferences({
            desktop_enabled: Boolean(saved?.desktop_enabled),
            sound_enabled: Boolean(saved?.sound_enabled),
            show_preview: saved?.show_preview !== false,
          });
          try {
            const unread = await readJson(await supabaseFetch('rpc/chat_unread_count', { method: 'POST', body: '{}' }));
            if (!cancelled) {
              const count = Math.max(0, Math.floor(Number(unread) || 0));
              setUnreadCount(count);
              applyChatTabIndicator(count);
            }
          } catch { /* the chat message tables are optional until the Team Chat migration is installed */ }
        }
      } catch (error) {
        if (!cancelled) setPreferencesError(error.message || 'Chat notification preferences could not be loaded.');
      } finally {
        if (!cancelled) setPreferencesLoading(false);
      }
    }
    loadPreferences();
    return () => { cancelled = true; };
  }, [user?.$id]);

  const savePreferences = useCallback(async (next) => {
    if (!profileIdRef.current) throw new Error('Your verified chat profile is not ready yet.');
    const normalized = {
      desktop_enabled: Boolean(next.desktop_enabled),
      sound_enabled: Boolean(next.sound_enabled),
      show_preview: Boolean(next.show_preview),
    };
    const response = await supabaseFetch(buildQuery('chat_notification_preferences', {
      profile_id: `eq.${profileIdRef.current}`,
    }), {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(normalized),
    });
    await readJson(response);
    setPreferences(normalized);
    setPreferencesError('');
    return normalized;
  }, []);

  const setDesktopNotifications = useCallback(async (enabled) => {
    const supported = typeof window !== 'undefined' && 'Notification' in window;
    if (enabled && !supported) {
      toast('This browser does not support desktop notifications.', 'err');
      return false;
    }

    let nextPermission = getBrowserPermission();
    if (enabled && nextPermission === 'default') {
      // This is the only permission request, and it is invoked by the settings button.
      nextPermission = await window.Notification.requestPermission();
      setPermission(nextPermission);
    }
    if (enabled && nextPermission !== 'granted') {
      setPermission(nextPermission);
      toast(nextPermission === 'denied'
        ? 'Desktop notifications are blocked in browser settings. In-app unread indicators remain available.'
        : 'Desktop notification permission was not granted.', 'err');
      return false;
    }
    try {
      await savePreferences({ ...preferencesRef.current, desktop_enabled: Boolean(enabled) });
      setPermission(nextPermission);
      toast(enabled ? 'Desktop chat notifications enabled.' : 'Desktop chat notifications disabled.');
      return true;
    } catch (error) {
      toast(error.message || 'Could not save notification preference.', 'err');
      return false;
    }
  }, [savePreferences, toast]);

  const updatePreference = useCallback(async (key, value) => {
    if (!['sound_enabled', 'show_preview'].includes(key)) return false;
    try {
      await savePreferences({ ...preferencesRef.current, [key]: Boolean(value) });
      return true;
    } catch (error) {
      toast(error.message || 'Could not save notification preference.', 'err');
      return false;
    }
  }, [savePreferences, toast]);

  const setConversationMuted = useCallback(async (conversationId, muted) => {
    if (!profileIdRef.current || !conversationId) return false;
    const path = buildQuery('chat_members', {
      profile_id: `eq.${profileIdRef.current}`,
      conversation_id: `eq.${conversationId}`,
    });
    try {
      const response = await supabaseFetch(path, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ muted_until: muted ? '9999-12-31T23:59:59.999Z' : null }),
      });
      await readJson(response);
      return true;
    } catch (error) {
      toast(error.message || 'Could not update this conversation mute setting.', 'err');
      return false;
    }
  }, [toast]);

  const refreshUnreadCount = useCallback((count) => {
    const next = Math.max(0, Math.floor(Number(count) || 0));
    setUnreadCount(next);
    applyChatTabIndicator(next);
  }, []);


  // Secure polling fallback: message rows are returned only when the current Supabase JWT
  // can read them through conversation-membership RLS. A short overlap plus message-ID
  // deduplication prevents missed inserts and duplicate desktop notifications.
  useEffect(() => {
    if (!user?.$id || !profileId) {
      setConnectionStatus('disconnected');
      return undefined;
    }
    let stopped = false;
    let inFlight = false;
    let lastPollAt = Date.now();
    const poll = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      const querySince = new Date(Math.max(0, lastPollAt - 2500)).toISOString();
      try {
        const messages = await fetchNewMessages(profileId, querySince);
        if (stopped) return;
        messages.forEach((message) => publishChatMessageNotification(message));
        const unread = await readJson(await supabaseFetch('rpc/chat_unread_count', { method: 'POST', body: '{}' }));
        if (!stopped) {
          refreshUnreadCount(unread);
          setConnectionStatus('connected');
          lastPollAt = Date.now();
        }
      } catch {
        if (!stopped) setConnectionStatus('reconnecting');
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(poll, 4500);
    const onWake = () => poll();
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    poll();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [user?.$id, profileId, refreshUnreadCount]);

  useEffect(() => {
    if (!user?.$id) {
      applyChatTabIndicator(0);
      document.title = 'ZARRAR CRM';
      return undefined;
    }
    const handleCount = (event) => refreshUnreadCount(event.detail?.count);
    const handleActiveConversation = (event) => setActiveConversationId(event.detail?.conversationId || null);
    const handleRead = (event) => {
      if (Number.isFinite(Number(event.detail?.unreadCount))) refreshUnreadCount(event.detail.unreadCount);
    };
    const refreshFromServer = async () => {
      setPermission(getBrowserPermission());
      if (document.visibilityState !== 'visible' || !profileIdRef.current) return;
      try {
        const result = await readJson(await supabaseFetch('rpc/chat_unread_count', { method: 'POST', body: '{}' }));
        refreshUnreadCount(result);
      } catch { /* the chat message tables may not yet be installed */ }
    };
    const handleMessage = async (event) => {
      const message = event.detail || {};
      if (!message.id || !message.conversation_id) return;
      const claim = deduperRef.current ? await deduperRef.current(user.$id, message.id) : true;
      if (!claim) return;
      const prefs = preferencesRef.current;
      const mutedUntil = getConversationMuteUntil(message.member || message);
      const suppressed = shouldSuppressDesktopNotification({
        senderId: message.sender_id,
        currentProfileId: profileIdRef.current,
        currentAppwriteUserId: user.$id,
        senderAppwriteUserId: message.sender_appwrite_user_id,
        conversationId: message.conversation_id,
        activeConversationId: activeConversationRef.current,
        isDocumentVisible: document.visibilityState === 'visible',
        hasWindowFocus: document.hasFocus(),
        mutedUntil,
      });
      if (suppressed) return;

      const supported = 'Notification' in window;
      const currentPermission = getBrowserPermission();
      setPermission(currentPermission);
      const canNotify = supported && currentPermission === 'granted' && prefs.desktop_enabled;

      const sender = String(message.sender_name || 'New message');
      const conversation = String(message.conversation_name || 'Messages');
      if (canNotify) {
        const notification = new window.Notification(`${sender} · ${conversation}`, {
          body: buildMessageNotificationBody(message, { showPreview: prefs.show_preview }),
          icon: '/favicon.svg',
          tag: `zarrar-chat-${message.id}`,
          renotify: false,
          silent: !prefs.sound_enabled,
        });
        notification.onclick = () => {
          notification.close();
          window.focus();
          window.dispatchEvent(new CustomEvent('zarrar:open-chat-conversation', {
            detail: { conversationId: message.conversation_id },
          }));
          window.location.assign(`/team-chat?conversation=${encodeURIComponent(message.conversation_id)}`);
        };
        if (prefs.sound_enabled && document.visibilityState === 'visible' && document.hasFocus()) playChatSound();
      } else if (document.visibilityState === 'visible') {
        const preview = prefs.show_preview ? `: ${buildMessageNotificationBody(message, { showPreview: true })}` : '';
        toast(`${sender} in ${conversation}${preview}`, 'ok');
      }
    };

    window.addEventListener('zarrar:chat-message', handleMessage);
    window.addEventListener('focus', refreshFromServer);
    document.addEventListener('visibilitychange', refreshFromServer);
    window.addEventListener('zarrar:chat-unread-count', handleCount);
    window.addEventListener('zarrar:chat-active-conversation', handleActiveConversation);
    window.addEventListener('zarrar:chat-conversation-read', handleRead);
    return () => {
      window.removeEventListener('zarrar:chat-message', handleMessage);
      window.removeEventListener('focus', refreshFromServer);
      document.removeEventListener('visibilitychange', refreshFromServer);
      window.removeEventListener('zarrar:chat-unread-count', handleCount);
      window.removeEventListener('zarrar:chat-active-conversation', handleActiveConversation);
      window.removeEventListener('zarrar:chat-conversation-read', handleRead);
    };
  }, [user?.$id, refreshUnreadCount, toast]);

  useEffect(() => {
    applyChatTabIndicator(unreadCount);
  }, [unreadCount]);

  const permissionState = getNotificationPermissionState({
    supported: typeof window !== 'undefined' && 'Notification' in window,
    permission,
    desktopEnabled: preferences.desktop_enabled,
  });

  const value = useMemo(() => ({
    profileId,
    preferences,
    preferencesLoading,
    preferencesError,
    permission,
    permissionState,
    unreadCount,
    connectionStatus,
    setDesktopNotifications,
    updatePreference,
    setConversationMuted,
    refreshUnreadCount,
  }), [
    profileId, preferences, preferencesLoading, preferencesError, permission,
    permissionState, unreadCount, connectionStatus, setDesktopNotifications, updatePreference,
    setConversationMuted, refreshUnreadCount,
  ]);

  return <ChatNotificationsContext.Provider value={value}>{children}</ChatNotificationsContext.Provider>;
}

export function useOptionalChatNotifications() {
  return useContext(ChatNotificationsContext);
}
