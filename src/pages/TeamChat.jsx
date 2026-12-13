import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, Bell, MessageCircle, RefreshCw, Search, Users, X, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useChatNotifications } from '../context/ChatNotificationsContext';
import { Button, Modal, Spinner, useToast } from '../components/ui';
import ConversationList from '../components/chat/ConversationList';
import NewConversationModal from '../components/chat/NewConversationModal';
import ChatHeader from '../components/chat/ChatHeader';
import MessageComposer from '../components/chat/MessageComposer';
import RichTextContent from '../components/chat/RichTextContent';
import MessageList from '../components/chat/MessageList';
import GroupDetails from '../components/chat/GroupDetails';
import ChatNotificationSettings from '../components/chat/ChatNotificationSettings';
import {
  createDirectConversation, createGroupConversation, deleteMessage, editMessage,
  getMyChatProfile, getUnreadTotal, listConversations, loadMessages, loadMessagesAround, markConversationRead,
  searchConversationMessages, sendMessage, syncChatDirectory, toggleReaction, uploadChatAttachment,
} from '../lib/chat';
import { publishActiveChatConversation } from '../lib/chatNotifications';

function mergeMessages(existing, incoming) {
  const map = new Map(existing.map((message) => [message.id, message]));
  incoming.forEach((message) => map.set(message.id, message));
  return [...map.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

export default function TeamChat() {
  const { user } = useAuth();
  const notifications = useChatNotifications();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('conversation');
  const [profile, setProfile] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [messages, setMessages] = useState([]);
  const [booting, setBooting] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [messageLoading, setMessageLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [pageError, setPageError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [notificationSettingsOpen, setNotificationSettingsOpen] = useState(false);
  const closeNotificationSettings = useCallback(() => setNotificationSettingsOpen(false), []);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadLabel, setUploadLabel] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [failedUploads, setFailedUploads] = useState([]);
  const [messageSearchOpen, setMessageSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const scrollRef = useRef(null);
  const atBottomRef = useRef(true);
  const selectedConversationRef = useRef(null);

  const selectedConversation = useMemo(() => conversations.find((item) => item.id === selectedId) || null, [conversations, selectedId]);
  selectedConversationRef.current = selectedConversation;
  const selectedFailedUploads = useMemo(() => failedUploads.filter((item) => item.conversationId === selectedId), [failedUploads, selectedId]);

  useEffect(() => {
    if (!booting && selectedId && !selectedConversation) {
      setSearchParams({}, { replace: true });
      toast('This conversation is unavailable or your membership has changed.', 'err');
    }
  }, [booting, selectedId, selectedConversation, setSearchParams, toast]);

  const refreshConversations = useCallback(async (profileId, showSpinner = false) => {
    if (!profileId) return;
    if (showSpinner) setListLoading(true);
    try { setConversations(await listConversations(profileId)); }
    finally { if (showSpinner) setListLoading(false); }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setBooting(true); setPageError('');
      try {
        const [directory, me] = await Promise.all([syncChatDirectory(), getMyChatProfile(user.$id)]);
        if (cancelled) return;
        setEmployees(directory);
        setProfile(me);
        const list = await listConversations(me.id);
        if (!cancelled) setConversations(list);
      } catch (error) {
        if (!cancelled) setPageError(error.message || 'Messages could not be initialized.');
      } finally { if (!cancelled) setBooting(false); }
    }
    if (user?.$id) boot();
    return () => { cancelled = true; };
  }, [user?.$id]);

  useEffect(() => {
    if (!selectedId) {
      publishActiveChatConversation(null);
      setMessages([]); setReplyTo(null); setDetailsOpen(false);
      return undefined;
    }
    publishActiveChatConversation(selectedId);
    if (!profile?.id) return undefined;
    let cancelled = false;
    let inFlight = false;
    let readMarkerSet = false;
    let lastReadAt = Date.parse(selectedConversationRef.current?.last_read_at || '') || 0;
    // A different conversation must never show the previous one's messages while it loads.
    setMessages([]); setHasMore(true); atBottomRef.current = true;
    const loadLatest = async (initial = false) => {
      if (inFlight || cancelled) return;
      inFlight = true;
      if (initial) setMessageLoading(true);
      try {
        const latest = await loadMessages(selectedId, { limit: 30 });
        if (cancelled) return;
        setHasMore(latest.length === 30);
        setMessages((current) => initial ? latest : mergeMessages(current, latest));
        if (initial) {
          requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; });
        } else if (atBottomRef.current) {
          requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; });
        }
        const activelyViewing = document.visibilityState === 'visible' && document.hasFocus();
        const hasUnreadInSelectedConversation = !readMarkerSet && Number(selectedConversationRef.current?.unread_count) > 0;
        const hasIncomingAfterRead = latest.some((message) =>
          message.sender_id !== profile.id && new Date(message.created_at).getTime() > lastReadAt,
        );
        if (activelyViewing && (hasUnreadInSelectedConversation || hasIncomingAfterRead)) {
          const readAt = await markConversationRead(selectedId).catch(() => null);
          if (cancelled) return;
          const parsedReadAt = Date.parse(readAt || '');
          if (Number.isFinite(parsedReadAt)) {
            lastReadAt = Math.max(lastReadAt, parsedReadAt);
            readMarkerSet = true;
            getUnreadTotal().then((count) => window.dispatchEvent(new CustomEvent('zarrar:chat-unread-count', { detail: { count } }))).catch(() => {});
            refreshConversations(profile.id).catch(() => {});
          }
        }
      } catch (error) {
        if (!cancelled && initial) toast(error.message || 'Messages could not be loaded.', 'err');
      } finally {
        inFlight = false;
        if (!cancelled && initial) setMessageLoading(false);
      }
    };
    loadLatest(true);
    const timer = window.setInterval(() => loadLatest(false), 4000);
    const onWake = () => { if (document.visibilityState === 'visible') loadLatest(false); };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
      publishActiveChatConversation(null);
    };
  }, [selectedId, profile?.id, refreshConversations, toast]);

  useEffect(() => {
    if (!profile?.id) return undefined;
    const timer = window.setInterval(() => refreshConversations(profile.id).catch(() => {}), 12000);
    return () => clearInterval(timer);
  }, [profile?.id, refreshConversations]);

  const chooseConversation = (conversationId) => {
    setSearchParams({ conversation: conversationId });
    setReplyTo(null); setSearchResults(null); setDetailsOpen(false);
    publishActiveChatConversation(conversationId);
  };
  const backToList = () => { setSearchParams({}); publishActiveChatConversation(null); };

  const createDirect = async (person) => {
    const conversationId = await createDirectConversation(person.id);
    if (profile?.id) await refreshConversations(profile.id);
    chooseConversation(conversationId);
    toast(`Opened conversation with ${person.display_name}.`);
  };
  const createGroup = async (name, memberIds) => {
    const conversationId = await createGroupConversation(name, memberIds);
    if (profile?.id) await refreshConversations(profile.id);
    chooseConversation(conversationId);
    toast('Group conversation created.');
  };

  const reloadSelectedMessages = async () => {
    if (!selectedId) return;
    const latest = await loadMessages(selectedId, { limit: 30 });
    setMessages((current) => mergeMessages(current, latest));
    if (profile?.id) await refreshConversations(profile.id);
  };

  const handleSend = async ({ content, files }) => {
    if (!selectedConversation || !profile?.id) return;
    const created = await sendMessage({
      conversationId: selectedConversation.id,
      profileId: profile.id,
      content,
      replyTo: replyTo?.id || null,
      attachmentOnly: files.length > 0,
    });
    let failedCount = 0;
    if (files.length) {
      setUploading(true);
      setUploadProgress(0);
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        setUploadLabel(`Uploading ${index + 1}/${files.length}: ${file.name} · ${file.size.toLocaleString()} bytes`);
        try {
          await uploadChatAttachment({ file, conversationId: selectedConversation.id, messageId: created.id, profileId: profile.id, onProgress: setUploadProgress });
        } catch (error) {
          failedCount += 1;
          setFailedUploads((items) => [...items, { file, conversationId: selectedConversation.id, messageId: created.id, error: error.message }]);
        }
      }
      setUploading(false); setUploadLabel(''); setUploadProgress(0);
    }
    setReplyTo(null);
    await reloadSelectedMessages();
    if (failedCount) toast(`Message sent, but ${failedCount} of ${files.length} attachment${files.length > 1 ? 's' : ''} could not be uploaded. Use “Retry upload” below the chat.`, 'err');
    else if (files.length) toast(files.length > 1 ? 'Message and attachments sent.' : 'Message and attachment sent.');
  };

  const retryUpload = async (failed) => {
    setUploading(true); setUploadProgress(0); setUploadLabel(`Retrying ${failed.file.name} · ${failed.file.size.toLocaleString()} bytes`);
    try {
      await uploadChatAttachment({ ...failed, profileId: profile.id, onProgress: setUploadProgress });
      setFailedUploads((items) => items.filter((item) => item !== failed));
      await reloadSelectedMessages();
      toast('Attachment uploaded.');
    } catch (error) { toast(error.message || 'Attachment upload failed again.', 'err'); }
    finally { setUploading(false); setUploadLabel(''); setUploadProgress(0); }
  };

  const handleEdit = async (messageId, content) => {
    try { await editMessage(messageId, content); await reloadSelectedMessages(); }
    catch (error) { toast(error.message || 'Message could not be edited.', 'err'); }
  };
  const handleDelete = async (message) => {
    try { await deleteMessage(message); await reloadSelectedMessages(); toast('Message deleted.'); }
    catch (error) { toast(error.message || 'Message could not be deleted.', 'err'); }
  };
  const handleReaction = async (messageId, emoji, active) => {
    try { await toggleReaction(messageId, profile.id, emoji, active); await reloadSelectedMessages(); }
    catch (error) { toast(error.message || 'Reaction could not be saved.', 'err'); }
  };

  const loadOlder = async () => {
    if (!messages.length || messageLoading || !hasMore) return;
    const previousHeight = scrollRef.current?.scrollHeight || 0;
    setMessageLoading(true);
    try {
      const older = await loadMessages(selectedId, { before: messages[0].created_at, limit: 30 });
      setHasMore(older.length === 30);
      setMessages((current) => mergeMessages(older, current));
      requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight - previousHeight; });
    } catch (error) { toast(error.message || 'Older messages could not be loaded.', 'err'); }
    finally { setMessageLoading(false); }
  };

  const runMessageSearch = async () => {
    if (!messageSearch.trim()) { setSearchResults(null); return; }
    try { setSearchResults(await searchConversationMessages(selectedId, messageSearch)); }
    catch (error) { toast(error.message || 'Message search failed.', 'err'); }
  };

  const showLatestMessages = () => {
    setSearchResults(null);
    const down = () => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; };
    requestAnimationFrame(() => requestAnimationFrame(down));
  };

  const refreshEverything = async () => {
    if (!profile?.id) return;
    setRefreshing(true);
    try { await refreshConversations(profile.id, true); if (selectedId) await reloadSelectedMessages(); }
    catch (error) { toast(error.message || 'Refresh failed.', 'err'); }
    finally { setRefreshing(false); }
  };

  if (booting) return <Spinner label="Loading Messages"/>;
  if (pageError) return <div className="card max-w-2xl p-6"><div className="flex items-start gap-3"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-bad"/><div><h2 className="font-bold">Messages could not start</h2><p className="mt-1 text-sm text-muted">{pageError}</p><p className="mt-3 text-xs text-muted">Confirm that your Appwrite CRM session is active and that your employee record is enabled for Messages.</p><Button className="mt-4" onClick={() => window.location.reload()}><RefreshCw className="h-4 w-4"/> Retry</Button></div></div></div>;

  const connected = notifications.connectionStatus === 'connected';
  const listActions = (
    <>
      <span className={`mr-1 inline-flex items-center gap-1 text-[10px] font-semibold ${connected ? 'text-good' : 'text-warn'}`} title={connected ? 'Connected · auto refresh' : 'Reconnecting…'}>
        <span className={`h-1.5 w-1.5 rounded-full bg-current ${connected ? '' : 'animate-pulse'}`}/><span className="hidden xl:inline">{connected ? 'Live' : 'Reconnecting'}</span>
      </span>
      <button type="button" onClick={refreshEverything} disabled={refreshing} className="grid h-8 w-8 place-items-center rounded-md text-muted transition-colors hover:bg-sunken hover:text-ink" aria-label="Refresh messages" title="Refresh conversations and messages"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}/></button>
      <button type="button" onClick={() => setNotificationSettingsOpen(true)} className="grid h-8 w-8 place-items-center rounded-md text-muted transition-colors hover:bg-sunken hover:text-ink" aria-label="Notification settings" title="Notification settings"><Bell className="h-4 w-4"/></button>
    </>
  );

  return (
    <div className="team-chat-page flex h-full min-h-0 min-w-0 flex-col">
      <h1 className="sr-only">Messages</h1>
      <section className="team-chat-workspace relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-lg border border-line bg-surface" aria-label="Messages workspace">
        <div className={`${selectedId ? 'hidden lg:flex' : 'flex'} min-h-0 min-w-0 w-full flex-col border-r border-line lg:w-[300px] lg:shrink-0 xl:w-[320px]`}>
          <ConversationList conversations={conversations} selectedId={selectedId} onSelect={chooseConversation} onNew={() => setModalOpen(true)} loading={listLoading} headerActions={listActions}/>
        </div>
        <div className={`${selectedId ? 'flex' : 'hidden lg:flex'} team-chat-conversation min-h-0 min-w-0 flex-1 flex-col bg-surface`}>
          {selectedConversation ? <>
            <ChatHeader conversation={selectedConversation} profileId={profile?.id} onBack={backToList} detailsOpen={detailsOpen} onToggleDetails={() => setDetailsOpen((value) => !value)} onToggleSearch={() => { setMessageSearchOpen((value) => !value); showLatestMessages(); }} showSearch={messageSearchOpen} onMuteChange={() => { if (profile?.id) refreshConversations(profile.id).catch(() => {}); }}/>
            {messageSearchOpen && (
              <div className="flex shrink-0 items-center gap-2 border-b border-line bg-sunken/40 px-3 py-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-[9px] h-3.5 w-3.5 text-muted"/>
                  <input autoFocus className="input h-8 pl-8 text-[13px]" placeholder="Search messages in this conversation…" value={messageSearch} onChange={(e) => setMessageSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') runMessageSearch(); if (e.key === 'Escape') { setMessageSearchOpen(false); showLatestMessages(); setMessageSearch(''); } }} aria-label="Search messages"/>
                </div>
                <Button className="btn-sm" onClick={runMessageSearch}>Search</Button>
                <button type="button" className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-sunken" onClick={() => { setMessageSearchOpen(false); showLatestMessages(); setMessageSearch(''); }} aria-label="Close message search"><X className="h-4 w-4"/></button>
              </div>
            )}
            {searchResults ? (
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <div className="mb-2 flex items-center justify-between gap-3"><p className="text-xs font-bold text-muted">{searchResults.length} result{searchResults.length === 1 ? '' : 's'}</p><button className="text-xs font-semibold text-accent hover:underline" type="button" onClick={showLatestMessages}>Back to messages</button></div>
                {searchResults.length === 0 && <p className="py-8 text-center text-sm text-muted">No messages match your search.</p>}
                {searchResults.map((message) => (
                  <button key={message.id} type="button" className="mb-1.5 block w-full rounded-md border border-line bg-surface px-3 py-2 text-left transition-colors hover:border-accent/40 hover:bg-sunken" onClick={async () => { try { const around = await loadMessagesAround(selectedId, message); setMessages(around); setSearchResults(null); requestAnimationFrame(() => { const target = document.getElementById(`chat-message-${message.id}`); target?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }); } catch (error) { toast(error.message || 'Could not open this message.', 'err'); } }}>
                    <p className="text-[11px] font-bold text-muted">{message.sender?.display_name} · {new Date(message.created_at).toLocaleString()}</p>
                    <RichTextContent content={message.content} className="mt-1 text-[13px] leading-5"/>
                  </button>
                ))}
              </div>
            ) : <MessageList
              messages={messages} profileId={profile?.id} scrollRef={scrollRef} loading={messageLoading} hasMore={hasMore} onLoadOlder={loadOlder} isGroupAdmin={selectedConversation.member_role === 'owner' || selectedConversation.member_role === 'admin'} onBottomChange={(value) => { atBottomRef.current = value; }}
              onReply={setReplyTo} onEdit={handleEdit} onDelete={handleDelete} onReact={handleReaction} onImageClick={(url, name) => setLightbox({ url, name })}
            />}
            {uploading && (
              <div className="shrink-0 border-t border-line bg-surface px-4 py-2" role="status" aria-live="polite">
                <div className="mb-1 flex items-center justify-between gap-3 text-xs"><span className="truncate font-semibold text-ink">{uploadLabel || 'Uploading attachment…'}</span><span className="shrink-0 font-bold tabular-nums text-accent">{uploadProgress}%</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${uploadProgress}%` }}/></div>
              </div>
            )}
            {selectedFailedUploads.length > 0 && (
              <div className="shrink-0 border-t border-warn/30 bg-warn/10 px-4 py-1.5">
                {selectedFailedUploads.map((failed, index) => (
                  <div key={`${failed.messageId}-${index}`} className="flex items-center justify-between gap-3 py-0.5 text-xs">
                    <span className="min-w-0 truncate text-warn">Upload failed: {failed.file.name} · {failed.error}</span>
                    <button type="button" className="btn btn-sm shrink-0 text-accent" onClick={() => retryUpload(failed)} disabled={uploading}>Retry upload</button>
                  </div>
                ))}
              </div>
            )}
            {!searchResults && <MessageComposer disabled={!selectedConversation} uploading={uploading} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onSend={handleSend}/>}
          </> : (
            <div className="grid min-h-0 flex-1 place-items-center p-6 text-center">
              <div className="max-w-sm">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent/10 text-accent"><MessageCircle className="h-6 w-6"/></span>
                <h2 className="mt-3 text-base font-extrabold">Select a conversation</h2>
                <p className="mt-1 text-[13px] leading-5 text-muted">Pick a conversation from the list, or start a direct message or a group. Files keep their original quality.</p>
                <Button className="mt-4" onClick={() => setModalOpen(true)}><Users className="h-4 w-4"/> New message</Button>
                <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted"><ShieldCheck className="h-3.5 w-3.5 text-good"/> Private · {conversations.length} conversation{conversations.length === 1 ? '' : 's'}</p>
              </div>
            </div>
          )}
        </div>
        {selectedConversation && detailsOpen && <GroupDetails key={selectedConversation.id} conversation={selectedConversation} profileId={profile?.id} employees={employees} onClose={() => setDetailsOpen(false)} onUpdated={async () => { await refreshConversations(profile.id); }}/>}
      </section>

      <NewConversationModal open={modalOpen} onClose={() => setModalOpen(false)} employees={employees} currentProfileId={profile?.id} onDirect={createDirect} onGroup={createGroup}/>
      <Modal open={notificationSettingsOpen} title="Message notification settings" onClose={closeNotificationSettings} wide>
        <ChatNotificationSettings standalone />
      </Modal>
      {lightbox && <div className="fixed inset-0 z-[90] grid place-items-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label={lightbox.name} onClick={() => setLightbox(null)}><button type="button" className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white" onClick={() => setLightbox(null)} aria-label="Close image"><X className="h-5 w-5"/></button><img src={lightbox.url} alt={lightbox.name || 'Chat image'} className="max-h-[90vh] max-w-[95vw] rounded-lg object-contain"/></div>}
    </div>
  );
}
