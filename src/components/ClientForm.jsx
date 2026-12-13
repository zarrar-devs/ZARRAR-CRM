import { useEffect, useState } from 'react';
import { Field, FormModal, Input, Select, Textarea } from './ui';
import { CLIENT_STATUS, cleanUrl, nn } from '../lib/forms';
import { loadEmployees } from '../context/AuthContext';

export function useEmployees() {
  const [list, setList] = useState([]);
  useEffect(() => { loadEmployees().then(setList).catch(() => setList([])); }, []);
  return list;
}

export const empOptions = (employees, roles) => employees.filter((e) => e.status === 'active' && (!roles || roles.includes(e.role))).map((e) => [e.userId, e.name]);

export default function ClientForm({ open, onClose, initial, onSave }) {
  const employees = useEmployees();
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={initial?.$id ? 'Edit client' : 'Add client'}
      wide
      validate={(v) => ({
        name: !v.name?.trim() ? 'Enter the client name.' : '',
        email: v.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()) ? 'Enter a valid email address, e.g. name@company.com.' : '',
      })}
      initial={initial ? { ...initial } : { status: 'active' }}
      onSave={(v) => onSave(nn({
        name: v.name?.trim(), company: v.company, email: v.email?.trim().toLowerCase(), phone: v.phone, country: v.country,
        website: cleanUrl(v.website), linkedin: cleanUrl(v.linkedin), source: v.source, status: v.status || 'active',
        assignedTo: v.assignedTo, notes: v.notes,
      }))}
    >
      {(v, set, errors = {}) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client name *" error={errors.name}><Input value={v.name || ''} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="Company / brand"><Input value={v.company || ''} onChange={(e) => set('company', e.target.value)} /></Field>
          <Field label="Email" error={errors.email}><Input type="email" value={v.email || ''} onChange={(e) => set('email', e.target.value)} /></Field>
          <Field label="Phone"><Input value={v.phone || ''} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="Country"><Input value={v.country || ''} onChange={(e) => set('country', e.target.value)} /></Field>
          <Field label="Website"><Input placeholder="example.com" value={v.website || ''} onChange={(e) => set('website', e.target.value)} /></Field>
          <Field label="LinkedIn profile"><Input value={v.linkedin || ''} onChange={(e) => set('linkedin', e.target.value)} /></Field>
          <Field label="Acquisition source"><Input placeholder="Cold email, referral, LinkedIn…" value={v.source || ''} onChange={(e) => set('source', e.target.value)} /></Field>
          <Field label="Client status"><Select options={CLIENT_STATUS} value={v.status} onChange={(e) => set('status', e.target.value)} /></Field>
          <Field label="Assigned team member"><Select placeholder="Unassigned" options={empOptions(employees)} value={v.assignedTo} onChange={(e) => set('assignedTo', e.target.value)} /></Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes || ''} onChange={(e) => set('notes', e.target.value)} /></Field>
        </div>
      )}
    </FormModal>
  );
}
