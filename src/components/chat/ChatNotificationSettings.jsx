import { Bell, BellOff, Eye, EyeOff, Volume2, VolumeX, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useChatNotifications } from '../../context/ChatNotificationsContext';
import { Button, Card } from '../ui';

const STATUS = {
  enabled: { label: 'Enabled', className: 'text-good', icon: CheckCircle2 },
  disabled: { label: 'Disabled', className: 'text-muted', icon: BellOff },
  blocked: { label: 'Blocked by browser settings', className: 'text-warn', icon: AlertTriangle },
  unsupported: { label: 'Not supported by this browser', className: 'text-warn', icon: AlertTriangle },
};

function PreferenceRow({ icon: Icon, title, description, checked, onChange, disabled = false }) {
  return (
    <label className={`flex items-center justify-between gap-4 py-3 ${disabled ? 'opacity-55' : ''}`}>
      <span className="flex min-w-0 items-start gap-3">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="mt-0.5 block text-xs text-muted">{description}</span>
        </span>
      </span>
      <input
        type="checkbox"
        className="h-4 w-4 shrink-0 accent-[rgb(var(--accent))]"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export default function ChatNotificationSettings({ standalone = false }) {
  const chat = useChatNotifications();
  if (!chat) return null;
  const status = STATUS[chat.permissionState] || STATUS.disabled;
  const StatusIcon = status.icon;

  return (
    <Card title="Message notifications" className={standalone ? '' : 'max-w-3xl'}>
      <p className="text-sm text-muted">
        These preferences apply only to Messages. Existing closing announcements and CRM notifications are not affected.
      </p>
      {chat.preferencesError && (
        <div className="mt-3 rounded-lg border border-warn/30 bg-warn/10 p-3 text-xs text-warn" role="status">
          {chat.preferencesError} Check that the Supabase identity provider and notification-preferences migration are configured.
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-sunken p-3">
        <span className={`flex items-center gap-2 text-sm font-semibold ${status.className}`}>
          <StatusIcon className="h-4 w-4" /> Desktop notifications: {status.label}
        </span>
        {chat.permissionState === 'enabled' ? (
          <Button variant="ghost" onClick={() => chat.setDesktopNotifications(false)} disabled={chat.preferencesLoading}>
            <BellOff className="h-4 w-4" /> Disable
          </Button>
        ) : chat.permissionState === 'disabled' ? (
          <Button onClick={() => chat.setDesktopNotifications(true)} loading={chat.preferencesLoading}>
            <Bell className="h-4 w-4" /> Enable desktop notifications
          </Button>
        ) : null}
      </div>
      {chat.permissionState === 'blocked' && (
        <p className="mt-2 text-xs text-muted">
          Allow notifications for this site in your browser’s site permissions, then return here. The app will not repeatedly request permission.
        </p>
      )}
      {chat.permissionState === 'unsupported' && (
        <p className="mt-2 text-xs text-muted">Use a supported desktop browser to receive native notifications. In-app unread indicators remain available.</p>
      )}
      <div className="mt-3 divide-y divide-line">
        <PreferenceRow
          icon={chat.preferences.sound_enabled ? Volume2 : VolumeX}
          title="Notification sound"
          description="Play a short sound for incoming messages. Browser sound settings may also apply."
          checked={chat.preferences.sound_enabled}
          disabled={chat.preferencesLoading}
          onChange={(checked) => chat.updatePreference('sound_enabled', checked)}
        />
        <PreferenceRow
          icon={chat.preferences.show_preview ? Eye : EyeOff}
          title="Show message previews"
          description="Include message text or attachment details in desktop notifications."
          checked={chat.preferences.show_preview}
          disabled={chat.preferencesLoading}
          onChange={(checked) => chat.updatePreference('show_preview', checked)}
        />
      </div>
      <p className="mt-3 text-xs text-muted">
        Preferences are saved to your own Supabase chat profile. Native notifications work while the CRM tab/session remains open; they do not run after the browser is completely closed.
      </p>
    </Card>
  );
}
