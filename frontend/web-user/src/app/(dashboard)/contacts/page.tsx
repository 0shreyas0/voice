'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type Contact, type ContactRole } from '../../../api';
import { humanize } from '../../../format';

const ROLES: { value: ContactRole; label: string; description: string }[] = [
  { value: 'primary', label: 'Primary', description: 'First person contacted in an alert' },
  { value: 'secondary', label: 'Secondary', description: 'Contacted after the primary contact' },
  { value: 'workplace', label: 'Workplace', description: 'Work-related emergency contact' },
  { value: 'other', label: 'Other', description: 'Another trusted person' },
];

function RolePill({ role }: { role: ContactRole | null }) {
  if (!role) return <span style={{ color: 'var(--text-3)' }}>—</span>;
  const colors: Record<ContactRole, { bg: string; color: string }> = {
    primary:   { bg: 'var(--accent-bg)', color: 'var(--accent)' },
    secondary: { bg: 'var(--surface-3)', color: 'var(--text-2)' },
    workplace: { bg: 'var(--warn-bg)', color: 'var(--warn)' },
    other:     { bg: 'var(--surface-3)', color: 'var(--text-2)' },
  };
  const style = colors[role] ?? { bg: 'var(--surface-3)', color: 'var(--text-2)' };
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '0.1rem 0.5rem',
        borderRadius: '999px',
        fontSize: '0.72rem',
        fontWeight: 600,
        background: style.bg,
        color: style.color,
        whiteSpace: 'nowrap',
      }}
    >
      {humanize(role)}
    </span>
  );
}

export default function ContactsPage() {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<ContactRole>('primary');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    api
      .listContacts()
      .then((rows) => {
        setContacts(rows);
        setLoadError(null);
      })
      .catch((err) => setLoadError(errorMessage(err)));
  }, []);

  useEffect(load, [load]);

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setNotice(null);
    setSaving(true);
    try {
      const created = await api.addContact({ name: name.trim(), phone: phone.trim(), role });
      setName('');
      setPhone('');
      setNotice(`${created.name} was added to your trusted contacts.`);
      load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(contact: Contact) {
    if (!window.confirm(`Remove ${contact.name} from your trusted contacts?`)) return;
    setListError(null);
    setNotice(null);
    try {
      await api.deleteContact(contact.id);
      setContacts((prev) => prev?.filter((c) => c.id !== contact.id) ?? null);
      setNotice(`${contact.name} was removed.`);
    } catch (err) {
      setListError(errorMessage(err));
    }
  }

  return (
    <>
      <div className="page-header">
        <h1>Trusted contacts</h1>
        <p>
          When an alert is sent, these people receive a discreet message with the time and your location.
          Nothing is sent to them otherwise.
        </p>
      </div>

      {notice && (
        <div className="notice notice-ok" role="status" style={{ marginBottom: '1rem' }}>
          {notice}
        </div>
      )}

      {/* Contact list */}
      <section className="card" aria-labelledby="contact-list-title" style={{ marginBottom: '0.875rem' }}>
        <h2 id="contact-list-title" style={{ marginBottom: '0.875rem' }}>Your contacts</h2>

        {loadError && <div className="notice notice-error" role="alert">{loadError}</div>}
        {listError && <div className="notice notice-error" role="alert">{listError}</div>}

        {!contacts && !loadError && (
          <div style={{ color: 'var(--text-3)', fontSize: '0.9rem' }}>Loading…</div>
        )}

        {contacts && contacts.length === 0 && (
          <div className="empty-state" style={{ padding: '1.5rem 0' }}>
            <h2>No contacts yet</h2>
            <p>Add at least one person you trust below. They'll only be contacted if an alert is triggered.</p>
          </div>
        )}

        {contacts && contacts.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Phone</th>
                  <th scope="col">Role</th>
                  <th scope="col"><span className="visually-hidden">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 500 }}>{c.name}</td>
                    <td><code className="mono">{c.phone}</code></td>
                    <td><RolePill role={c.role} /></td>
                    <td className="actions">
                      <button
                        type="button"
                        className="ghost sm danger"
                        onClick={() => onDelete(c)}
                        aria-label={`Remove ${c.name}`}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add contact form */}
      <section className="card" aria-labelledby="add-contact-title">
        <h2 id="add-contact-title" style={{ marginBottom: '0.875rem' }}>Add a contact</h2>
        <form onSubmit={onAdd}>
          <div className="form-row">
            <div className="field">
              <label htmlFor="contact-name">Full name</label>
              <input
                id="contact-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Johnson"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="contact-phone">Phone number</label>
              <input
                id="contact-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 555 555 0100"
                autoComplete="off"
                aria-describedby="contact-phone-hint"
                required
              />
            </div>
            <div className="field short">
              <label htmlFor="contact-role">Role</label>
              <select
                id="contact-role"
                value={role}
                onChange={(e) => setRole(e.target.value as ContactRole)}
              >
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </div>
          </div>

          <p id="contact-phone-hint" className="hint" style={{ marginBottom: '0.875rem' }}>
            Include the country code — e.g. +1 555 555 0100 or +91 98765 43210.
          </p>

          {formError && (
            <div className="notice notice-error" role="alert" style={{ marginBottom: '0.75rem' }}>
              <div><strong>Couldn't add this contact</strong>{formError}</div>
            </div>
          )}

          <button type="submit" disabled={saving}>
            {saving ? 'Adding…' : 'Add contact'}
          </button>
        </form>
      </section>
    </>
  );
}
