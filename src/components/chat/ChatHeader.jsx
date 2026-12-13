import { ArrowLeft, Info, Search, Users, ShieldCheck } from 'lucide-react';
import Avatar from '../Avatar';
import ConversationMuteToggle from './ConversationMuteToggle';

export default function ChatHeader({ conversation, profileId, onBack, onToggleDetails, detailsOpen = false, onToggleSearch, showSearch, onMuteChange }) {
  const other = conversation?.other;
  const isGroup = conversation?.type === 'group';
  const muted = conversation?.muted_until && Date.parse(conversation.muted_until) > Date.now();
  const iconBtn = (active) => `grid h-8 w-8 place-items-center rounded-md text-muted transition-colors hover:bg-sunken hover:text-ink ${active ? 'bg-accent/12 text-accent' : ''}`;
  return (
    <header className="team-chat-header flex h-12 shrink-0 items-center gap-2.5 border-b border-line bg-surface px-3">
      <button type="button" className={`${iconBtn(false)} lg:hidden`} onClick={onBack} aria-label="Back to conversations"><ArrowLeft className="h-4 w-4"/></button>
      {isGroup
        ? <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-accent/12 text-accent"><Users className="h-4 w-4"/></span>
        : <Avatar id={other?.appwrite_user_id || other?.id || profileId} size="sm" className="!h-7 !w-7"/>}
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <h2 className="truncate text-sm font-extrabold">{conversation?.title || 'Conversation'}</h2>
        <p className="hidden min-w-0 shrink-0 items-center gap-1 truncate text-xs text-muted sm:flex">
          {isGroup ? <>{conversation.participants?.length || 0} members</> : <><ShieldCheck className="h-3 w-3 shrink-0 text-good"/><span className="capitalize">{other?.role || 'Employee'}</span></>}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <ConversationMuteToggle conversationId={conversation?.id} muted={Boolean(muted)} onChange={onMuteChange}/>
        <button type="button" className={iconBtn(showSearch)} onClick={onToggleSearch} aria-label="Search messages" aria-pressed={Boolean(showSearch)} title="Search messages"><Search className="h-4 w-4"/></button>
        <button type="button" className={iconBtn(detailsOpen)} onClick={onToggleDetails} aria-label={isGroup ? 'Members and details' : 'Message details'} aria-pressed={detailsOpen} title={isGroup ? 'Members and details' : 'Message details'}>{isGroup ? <Users className="h-4 w-4"/> : <Info className="h-4 w-4"/>}</button>
      </div>
    </header>
  );
}
