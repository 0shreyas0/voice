'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { actionError, api, errorMessage, hasRole, type RoutingRule, type RoutingRuleInput } from '../../../api';
import { useAuth } from '../../../auth';
import { CONFIG_TEMPLATES, RuleEditor } from '../../../components/domain/RuleEditor';
import { RulesTable } from '../../../components/domain/RulesTable';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Notice } from '../../../components/ui/Notice';
import { Panel } from '../../../components/ui/Panel';
import { Caption, PageHeader } from '../../../components/ui/Text';

const NEW_RULE: RoutingRuleInput = {
  name: '',
  rule_type: 'escalate_unacknowledged',
  config: CONFIG_TEMPLATES.escalate_unacknowledged,
  priority: 0,
  active: true,
};

export default function RoutingRulesPage() {
  const { session } = useAuth();
  const role = session?.admin.role;
  const canEdit = hasRole(role, 'admin');

  const [rules, setRules] = useState<RoutingRule[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<RoutingRule | 'new' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, setDeleting] = useState<RoutingRule | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .listRules()
      .then((rows) => {
        setRules(rows);
        setLoadError(null);
      })
      .catch((err) => setLoadError(errorMessage(err)));
  }, []);

  useEffect(load, [load]);

  async function save(rule: RoutingRuleInput) {
    if (editing && editing !== 'new') {
      await api.updateRule(editing.id, rule);
      setMessage({ ok: true, text: `Rule “${rule.name}” updated.` });
    } else {
      await api.createRule(rule);
      setMessage({ ok: true, text: `Rule “${rule.name}” created.` });
    }
    setEditing(null);
    load();
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await api.deleteRule(deleting.id);
      setMessage({ ok: true, text: `Rule “${deleting.name}” deleted.` });
      if (editing !== 'new' && editing?.id === deleting.id) setEditing(null);
      setDeleteOpen(false);
      load();
    } catch (err) {
      setDeleteError(actionError(err, role));
    } finally {
      setDeleteBusy(false);
    }
  }

  const startEdit = (target: RoutingRule | 'new') => {
    setEditing(target);
    setMessage(null);
  };

  return (
    <>
      <PageHeader
        eyebrow="Configuration"
        title="Routing rules"
        description={
          <>
            Active rules run in priority order when an alert arrives (and on each escalation sweep); the first match
            assigns or escalates it.{!canEdit && ' Editing requires the Admin role.'}
          </>
        }
        aside={
          canEdit &&
          editing === null && (
            <Button tone="primary" startContent={<Plus size={16} strokeWidth={2} aria-hidden />} onPress={() => startEdit('new')}>
              New rule
            </Button>
          )
        }
      />

      {message && <Notice tone={message.ok ? 'success' : 'caution'}>{message.text}</Notice>}
      {loadError && <Notice tone="caution">{loadError}</Notice>}

      {editing !== null && (
        <Panel
          title={editing === 'new' ? 'New rule' : `Edit “${editing.name}”`}
          titleId="rule-editor-title"
          eyebrow="Rule editor"
        >
          <RuleEditor
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? NEW_RULE : editing}
            submitLabel={editing === 'new' ? 'Create rule' : 'Save changes'}
            role={role}
            onSubmit={save}
            onCancel={() => setEditing(null)}
          />
        </Panel>
      )}

      <Panel title="Rules" titleId="rules-title" actions={rules && <Caption>{rules.length} total</Caption>} flush>
        {rules ? (
          <RulesTable
            rules={rules}
            canEdit={canEdit}
            emptyContent="No routing rules yet. Alerts stay unassigned until an operator picks them up."
            onEdit={startEdit}
            onDelete={(rule) => {
              setDeleteError(null);
              setDeleting(rule);
              setDeleteOpen(true);
            }}
          />
        ) : (
          <Caption className="p-4">{loadError ? 'No rule data.' : 'Loading…'}</Caption>
        )}
      </Panel>

      <ConfirmDialog
        isOpen={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete this routing rule?"
        confirmLabel="Delete rule"
        onConfirm={confirmDelete}
        isBusy={deleteBusy}
        error={deleteError}
      >
        <p>
          “{deleting?.name}” is removed permanently. Alerts that arrive afterwards are routed by the remaining rules. The
          deletion is recorded in the audit log.
        </p>
      </ConfirmDialog>
    </>
  );
}
