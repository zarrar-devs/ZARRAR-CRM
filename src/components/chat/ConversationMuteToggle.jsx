import { Bell, BellOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useChatNotifications } from '../../context/ChatNotificationsContext';

/** Reusable conversation-level control for the Messages conversation header/details panel. */
export default function ConversationMuteToggle({ conversationId, muted = false, onChange }) {
  const chat = useChatNotifications();
  const [isMuted, setIsMuted] = useState(Boolean(muted));
  useEffect(() => { setIsMuted(Boolean(muted)); }, [muted, conversationId]);
  if (!chat || !conversationId) return null;

  const toggle = async () => {
    const next = !isMuted;
    const saved = await chat.setConversationMuted(conversationId, next);
    if (saved) { setIsMuted(next); onChange?.(next); }
  };

  return (
    <button type="button" className={`grid h-8 w-8 place-items-center rounded-md transition-colors hover:bg-sunken ${isMuted ? 'bg-warn/12 text-warn' : 'text-muted hover:text-ink'}`} onClick={toggle} aria-pressed={isMuted} aria-label={isMuted ? 'Unmute conversation' : 'Mute conversation'} title={isMuted ? 'Muted. Click to unmute' : 'Mute notifications for this conversation'}>
      {isMuted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
    </button>
  );
}
