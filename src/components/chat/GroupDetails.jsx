import { useMemo, useState } from 'react';
import { Check, Edit3, Plus, Shield, ShieldCheck, UserMinus, Users, X } from 'lucide-react';
import Avatar from '../Avatar';
import RankTag from '../RankBadge';
import { Button, Input } from '../ui';
import { addGroupMember, removeGroupMember, renameGroup, setGroupMemberRole } from '../../lib/chat';

export default function GroupDetails({ conversation, profileId, employees, onUpdated, onClose }) {
  const [name, setName] = useState(conversation.name || '');
  const [editing, setEditing] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isGroup = conversation.type === 'group';
  const isAdmin = ['owner', 'admin'].includes(conversation.member_role);
  const isOwner = conversation.member_role === 'owner';
  const available = useMemo(() => employees.filter((person) => !conversation.participants?.some((member) => member.id === person.id) && person.id !== profileId), [employees, conversation.participants, profileId]);

  const saveName = async () => {
    setBusy(true); setError('');
    try { await renameGroup(conversation.id, name); setEditing(false); await onUpdated(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const add = async () => {
    if (!selectedEmployee) return;
    setBusy(true); setError('');
    try { await addGroupMember(conversation.id, selectedEmployee); setSelectedEmployee(''); await onUpdated(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const remove = async (member) => {
    const leaving = member.id === profileId;
    if (!window.confirm(leaving ? 'Leave this group? You will lose access to its future messages.' : `Remove ${member.display_name} from this group?`)) return;
    setBusy(true); setError('');
    try { await removeGroupMember(conversation.id, member.id); await onUpdated(); if (leaving) onClose(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const changeRole = async (member) => {
    const nextRole = member.member_role === 'admin' ? 'member' : 'admin';
    setBusy(true); setError('');
    try { await setGroupMemberRole(conversation.id, member.id, nextRole); await onUpdated(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  return (
    <aside className="absolute inset-y-0 right-0 z-30 flex w-[min(88vw,300px)] min-h-0 flex-col border-l border-line bg-surface shadow-pop 2xl:relative 2xl:inset-auto 2xl:z-auto 2xl:w-[290px] 2xl:shrink-0 2xl:shadow-none">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4"><div className="min-w-0"><h3 className="text-sm font-extrabold">Details</h3><p className="truncate text-[11px] text-muted">{isGroup ? 'Group members and settings' : 'Private conversation'}</p></div><button type="button" className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-sunken" onClick={onClose} aria-label="Close details"><X className="h-4 w-4"/></button></div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {isGroup ? <>
          <div className="mb-3 rounded-md bg-sunken p-2.5">
            {editing ? <div className="flex gap-2"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80}/><Button className="px-2" onClick={saveName} disabled={busy}><Check className="h-4 w-4"/></Button></div>
              : <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><p className="text-xs text-muted">Group name</p><p className="truncate text-sm font-bold">{conversation.name}</p></div>{isAdmin && <button type="button" className="btn btn-ghost px-2" onClick={() => setEditing(true)} aria-label="Rename group"><Edit3 className="h-4 w-4"/></button>}</div>}
          </div>
          <div className="mb-2 flex items-center justify-between"><p className="text-[11px] font-extrabold uppercase tracking-wide text-muted">Members · {conversation.participants?.length || 0}</p><Users className="h-4 w-4 text-muted"/></div>
          <div className="space-y-1">{(conversation.participants || []).map((member) => <div key={member.id} className="flex items-center gap-2 rounded-md px-1.5 py-1.5 hover:bg-sunken"><Avatar id={member.appwrite_user_id || member.id} size="sm"/><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{member.display_name}{member.id === profileId ? ' · You' : ''}</span><span className="flex items-center gap-1.5 text-xs capitalize text-muted">{member.member_role}<RankTag id={member.appwrite_user_id || member.id}/></span></span>{isOwner && member.id !== profileId && member.member_role !== 'owner' && <button type="button" className="rounded p-1.5 text-muted hover:bg-accent/10 hover:text-accent" onClick={() => changeRole(member)} disabled={busy} aria-label={member.member_role === 'admin' ? `Make ${member.display_name} a member` : `Make ${member.display_name} an admin`} title={member.member_role === 'admin' ? 'Demote to member' : 'Promote to admin'}>{member.member_role === 'admin' ? <Shield className="h-3.5 w-3.5"/> : <ShieldCheck className="h-3.5 w-3.5"/>}</button>}{(member.id === profileId && member.member_role !== 'owner' || isAdmin && member.id !== profileId && member.member_role !== 'owner') && <button type="button" className="rounded p-1.5 text-muted hover:bg-bad/10 hover:text-bad" onClick={() => remove(member)} disabled={busy} aria-label={member.id === profileId ? 'Leave group' : `Remove ${member.display_name}`} title={member.id === profileId ? 'Leave group' : 'Remove member'}><UserMinus className="h-3.5 w-3.5"/></button>}</div>)}</div>
          {isAdmin && <div className="mt-4 border-t border-line pt-3"><p className="mb-2 text-xs font-bold">Add an employee</p><div className="flex gap-2"><select className="input min-w-0 flex-1" value={selectedEmployee} onChange={(e) => setSelectedEmployee(e.target.value)}><option value="">Select employee…</option>{available.map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}</select><Button className="px-2.5" disabled={!selectedEmployee || busy} onClick={add}><Plus className="h-4 w-4"/></Button></div></div>}
        </> : <div className="flex flex-col items-center py-4 text-center"><Avatar id={conversation.other?.appwrite_user_id || conversation.other?.id || conversation.id} size="xl"/><p className="mt-3 text-sm font-bold">{conversation.other?.display_name || 'CRM employee'}</p><div className="mt-1 flex justify-center text-xs text-muted">{<RankTag id={conversation.other?.appwrite_user_id || conversation.other?.id} variant="full"/> || null}</div><p className="mt-4 text-xs text-muted">Only the two participants can access this private conversation.</p></div>}
        {error && <p className="mt-3 rounded-lg bg-bad/10 p-2 text-xs text-bad" role="alert">{error}</p>}
      </div>
    </aside>
  );
}
