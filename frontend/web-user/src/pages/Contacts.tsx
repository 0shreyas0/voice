import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type Contact, type ContactRole } from '../api';
import { humanize } from '../format';

const ROLES: { value: ContactRole; label: string }[] = [
  { value: 'primary', label: 'Primary' },
  { value: 'secondary', label: 'Secondary' },
  { value: 'workplace', label: 'Workplace' },
  { value: 'other', label: 'Other' },
];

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
      <h1>Trusted contacts</h1>
      <p className="lede">
        If an alert is sent, these people receive a discreet message with the time and your location. Nothing is sent
        to them otherwise.
      </p>

      {notice && (
        <div className="notice notice-success" role="status">
          {notice}
        </div>
      )}

      <section className="card" aria-labelledby="contact-list-title">
        <h2 id="contact-list-title">Your contacts</h2>
        {loadError && (
          <div className="notice notice-error" role="alert">
            {loadError}
          </div>
        )}
        {listError && (
          <div className="notice notice-error" role="alert">
            {listError}
          </div>
        )}
        {!contacts && !loadError && <p className="muted">Loading…</p>}
        {contacts && contacts.length === 0 && (
          <p className="muted">You haven't added anyone yet. Add at least one person you trust below.</p>
        )}
        {contacts && contacts.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Phone</th>
                  <th scope="col">Role</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td className="mono">{c.phone}</td>
                    <td>{c.role ? humanize(c.role) : '—'}</td>
                    <td className="actions">
                      <button
                        type="button"
                        className="link-button"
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

      <section className="card" aria-labelledby="add-contact-title">
        <h2 id="add-contact-title">Add a contact</h2>
        <form onSubmit={onAdd}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="contact-name">Name</label>
              <input id="contact-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="contact-phone">Phone number</label>
              <input
                id="contact-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+15555550100"
                autoComplete="off"
                aria-describedby="contact-phone-hint"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="contact-role">Role</label>
              <select id="contact-role" value={role} onChange={(e) => setRole(e.target.value as ContactRole)}>
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <button type="submit" disabled={saving}>
                {saving ? 'Adding…' : 'Add contact'}
              </button>
            </div>
          </div>
          <p id="contact-phone-hint" className="hint">
            Include the country code, for example +1 555 555 0100.
          </p>
          {formError && (
            <div className="notice notice-error" role="alert">
              <strong>Couldn't add this contact</strong>
              <p>{formError}</p>
            </div>
          )}
        </form>
      </section>
    </>
  );
}
