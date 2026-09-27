'use client';

import { useEffect, useState } from 'react';
import type { SharedSelection } from '@heroui/react';
import { Check } from 'lucide-react';
import { actionError, api, errorMessage, hasRole, ROLE_LABELS, type AdminAlert, type AlertStatus, type Operator, type Role } from '../../api';
import { STATUS_LABELS } from '../../format';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Select, SelectItem } from '../ui/Field';
import { Notice } from '../ui/Notice';
import { Caption, Mono } from '../ui/Text';

// Mirrors the transition table in CONTRACTS.md §6 so only sensible options are offered; the backend still
// validates (a 409 `detail` is shown verbatim). "assigned" is omitted: it needs an operator, via PATCH /assign.
const NEXT_STATUSES: Record<AlertStatus, AlertStatus[]> = {
  new: ['acknowledged', 'escalated', 'closed'],
  assigned: ['acknowledged', 'escalated', 'closed'],
  acknowledged: ['escalated', 'closed'],
  escalated: ['acknowledged', 'closed'],
  closed: [],
};
const ACKNOWLEDGEABLE: AlertStatus[] = ['new', 'assigned', 'escalated'];

const firstKey = (keys: SharedSelection): string => (keys === 'all' ? '' : String(Array.from(keys)[0] ?? ''));

interface IncidentActionsProps {
  alert: AdminAlert;
  role: Role | undefined;
  /** Reload the incident after a successful change. */
  onChanged: () => Promise<void>;
}

export function IncidentActions({ alert, role, onChanged }: IncidentActionsProps) {
  const isAdmin = hasRole(role, 'admin');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [nextStatus, setNextStatus] = useState<AlertStatus | ''>('');
  const [operatorId, setOperatorId] = useState('');
  const [operators, setOperators] = useState<Operator[] | null>(null);
  const [operatorsError, setOperatorsError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    api
      .listOperators()
      .then((rows) => {
        setOperators(rows);
        setOperatorsError(null);
      })
      .catch((err) => setOperatorsError(errorMessage(err)));
  }, [isAdmin]);

  /** Runs one PATCH; returns the error text (or null) so the close dialog can show it in place. */
  async function run(action: () => Promise<unknown>, success: string): Promise<string | null> {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage({ ok: true, text: success });
      setNextStatus('');
      setOperatorId('');
      await onChanged();
      return null;
    } catch (err) {
      const text = actionError(err, role);
      setMessage({ ok: false, text });
      return text;
    } finally {
      setBusy(false);
    }
  }

  function submitStatus() {
    if (!nextStatus) return;
    if (nextStatus === 'closed') {
      setCloseError(null);
      setConfirmClose(true);
      return;
    }
    const target = nextStatus;
    run(() => api.setStatus(alert.id, target), `Status changed to ${STATUS_LABELS[target]}.`);
  }

  async function confirmClosing() {
    const error = await run(() => api.setStatus(alert.id, 'closed'), 'Alert closed.');
    if (error) setCloseError(error);
    else setConfirmClose(false);
  }

  function submitAssign() {
    const op = operators?.find((o) => o.id === operatorId);
    if (!op) return;
    run(() => api.assign(alert.id, op.id), `Assigned to ${op.email}.`);
  }

  const next = NEXT_STATUSES[alert.status] ?? [];
  const canAcknowledge = ACKNOWLEDGEABLE.includes(alert.status);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {canAcknowledge ? (
          <Button
            tone="primary"
            isLoading={busy}
            startContent={!busy && <Check size={16} strokeWidth={2} aria-hidden />}
            onPress={() => run(() => api.acknowledge(alert.id), 'Alert acknowledged.')}
          >
            Acknowledge
          </Button>
        ) : (
          <Caption>{alert.status === 'closed' ? 'This alert is closed.' : 'Already acknowledged.'}</Caption>
        )}
        {canAcknowledge && !alert.assigned_operator_id && <Caption>Acknowledging assigns the alert to you.</Caption>}
      </div>

      {isAdmin && alert.status !== 'closed' && (
        <div className="flex flex-col gap-4 border-t border-hairline pt-4">
          <div className="flex items-end gap-2">
            <Select
              label="Assign to"
              placeholder={operators ? 'Choose operator' : 'Loading operators…'}
              className="min-w-0 flex-1"
              isDisabled={busy || !operators}
              selectedKeys={operatorId ? [operatorId] : []}
              onSelectionChange={(keys) => setOperatorId(firstKey(keys))}
              isInvalid={!!operatorsError}
              errorMessage={operatorsError ? `Couldn’t load operators: ${operatorsError}` : undefined}
            >
              {(operators ?? []).map((o) => (
                <SelectItem key={o.id} textValue={o.email} description={`${o.active_assignments} active`}>
                  {o.email}
                </SelectItem>
              ))}
            </Select>
            <Button isDisabled={busy || !operatorId} onPress={submitAssign}>
              Assign
            </Button>
          </div>

          {next.length > 0 && (
            <div className="flex items-end gap-2">
              <Select
                label="Change status"
                placeholder="Choose status"
                className="min-w-0 flex-1"
                isDisabled={busy}
                selectedKeys={nextStatus ? [nextStatus] : []}
                onSelectionChange={(keys) => setNextStatus(firstKey(keys) as AlertStatus | '')}
              >
                {next.map((s) => (
                  <SelectItem key={s} description={s === 'closed' ? 'Final: a closed alert cannot be reopened' : undefined}>
                    {STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </Select>
              <Button isDisabled={busy || !nextStatus} onPress={submitStatus}>
                Update
              </Button>
            </div>
          )}
        </div>
      )}

      {!isAdmin && (
        <Caption>
          Assigning and status changes need the Admin role (you’re signed in as {role ? ROLE_LABELS[role] : 'unknown'}).
        </Caption>
      )}

      {message && <Notice tone={message.ok ? 'success' : 'caution'}>{message.text}</Notice>}

      <ConfirmDialog
        isOpen={confirmClose}
        onClose={() => setConfirmClose(false)}
        title="Close this alert?"
        confirmLabel="Close alert"
        onConfirm={confirmClosing}
        isBusy={busy}
        error={closeError}
      >
        <p>
          Alert <Mono className="text-ink">{alert.id.slice(0, 8)}</Mono> moves to Closed. Closed is final: the backend
          allows no further status changes or assignment.
        </p>
      </ConfirmDialog>
    </div>
  );
}
