'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { cn } from '@heroui/react';
import { api, ApiError, errorMessage, hasRole, ROLE_LABELS, type AuditEntry } from '../../../api';
import { useAuth } from '../../../auth';
import { AuditTable, TARGET_TYPE_LABELS } from '../../../components/domain/AuditTable';
import { Button } from '../../../components/ui/Button';
import { Input, Select, SelectItem } from '../../../components/ui/Field';
import { Notice } from '../../../components/ui/Notice';
import { Panel } from '../../../components/ui/Panel';
import { Caption, PageHeader } from '../../../components/ui/Text';

const ANY = 'any';
const TARGET_TYPES = Object.keys(TARGET_TYPE_LABELS);
const LIMITS = [50, 100, 250];

interface Filters {
  target_type: string;
  target_id: string;
  limit: number;
}

export default function AuditPage() {
  const { session } = useAuth();
  const role = session?.admin.role;
  const allowed = hasRole(role, 'admin');

  const [draft, setDraft] = useState<Filters>({ target_type: '', target_id: '', limit: 100 });
  const [filters, setFilters] = useState<Filters>(draft);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [targetIdError, setTargetIdError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    setLoading(true);
    api
      .audit({ limit: filters.limit, target_type: filters.target_type, target_id: filters.target_id.trim() })
      .then((rows) => {
        if (cancelled) return;
        setEntries(rows);
        setError(null);
        setTargetIdError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        // The backend rejects a malformed target_id with 422 "target_id must be a UUID": show it on that field.
        if (err instanceof ApiError && err.status === 422 && err.message.includes('target_id')) {
          setTargetIdError(err.message);
          setError(null);
          return;
        }
        setError(
          err instanceof ApiError && err.status === 403 ? `The audit log needs the Admin role. ${err.message}` : errorMessage(err),
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters, allowed]);

  function apply(e: FormEvent) {
    e.preventDefault();
    setFilters({ ...draft });
  }

  if (!allowed) {
    return (
      <>
        <PageHeader eyebrow="Compliance" title="Audit log" />
        <Notice tone="info">The audit log is available to admins. You’re signed in as {role ? ROLE_LABELS[role] : 'unknown'}.</Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Compliance"
        title="Audit log"
        description="Every admin, operator and automated (System) action, newest first. Entries are read-only."
      />

      <form onSubmit={apply} className="grid gap-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,10rem)_auto] md:items-start">
        <Select
          label="Target type"
          selectedKeys={[draft.target_type || ANY]}
          disallowEmptySelection
          onSelectionChange={(keys) => {
            const key = keys === 'all' ? ANY : String(Array.from(keys)[0] ?? ANY);
            setDraft({ ...draft, target_type: key === ANY ? '' : key });
          }}
        >
          {[
            <SelectItem key={ANY}>Any</SelectItem>,
            ...TARGET_TYPES.map((t) => (
              <SelectItem key={t} description={t}>
                {TARGET_TYPE_LABELS[t]}
              </SelectItem>
            )),
          ]}
        </Select>
        <Input
          label="Target ID"
          placeholder="Any (full UUID)"
          value={draft.target_id}
          onValueChange={(v) => {
            setDraft({ ...draft, target_id: v });
            setTargetIdError(null);
          }}
          classNames={{ input: 'font-mono' }}
          isInvalid={!!targetIdError}
          errorMessage={targetIdError}
          spellCheck="false"
        />
        <Select
          label="Show"
          selectedKeys={[String(draft.limit)]}
          disallowEmptySelection
          onSelectionChange={(keys) => {
            const key = keys === 'all' ? '' : String(Array.from(keys)[0] ?? '');
            if (key) setDraft({ ...draft, limit: Number(key) });
          }}
        >
          {LIMITS.map((l) => (
            <SelectItem key={String(l)}>{`${l} entries`}</SelectItem>
          ))}
        </Select>
        <Button type="submit" className="md:mt-6" isLoading={loading}>
          Apply
        </Button>
      </form>

      {error && <Notice tone="caution">{error}</Notice>}

      <Panel
        title="Entries"
        titleId="audit-entries-title"
        actions={entries && <Caption>{entries.length.toLocaleString()} shown</Caption>}
        flush
      >
        {entries ? (
          <div className={cn('transition-opacity duration-200 ease-snap', loading && 'opacity-60')}>
            <AuditTable entries={entries} />
          </div>
        ) : (
          <Caption className="p-4">{error || targetIdError ? 'No entries loaded.' : 'Loading…'}</Caption>
        )}
      </Panel>
    </>
  );
}
