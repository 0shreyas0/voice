'use client';

import { useState, type FormEvent } from 'react';
import { actionError, ApiError, type Role, type RoutingRuleInput, type RuleType } from '../../api';
import { RULE_TYPE_LABELS } from '../../format';
import { Button } from '../ui/Button';
import { Input, Select, SelectItem, Textarea, Toggle } from '../ui/Field';
import { Notice } from '../ui/Notice';

const RULE_TYPES = Object.keys(RULE_TYPE_LABELS) as RuleType[];

// Starting configs matching the backend's per-type validation (placeholders must be replaced).
export const CONFIG_TEMPLATES: Record<RuleType, Record<string, unknown>> = {
  assign_available_operator: {},
  escalate_unacknowledged: { timeout_seconds: 120 },
  route_by_location: {
    regions: [{ name: 'Downtown', min_lat: 0, max_lat: 0, min_lng: 0, max_lng: 0, operator_id: '<operator uuid>' }],
  },
  route_by_severity: { min_severity: 'high', action: 'escalate' },
};

const RULE_HINTS: Record<RuleType, string> = {
  assign_available_operator: 'Assigns the operator with the fewest active alerts. Config: {}',
  escalate_unacknowledged: 'Escalates an alert still new or assigned after timeout_seconds.',
  route_by_location: 'Assigns to the operator of the first region whose bounding box contains the alert.',
  route_by_severity: 'At or above min_severity: assign to operator_id, or escalate.',
};

const prettyConfig = (config: Record<string, unknown>) => JSON.stringify(config, null, 2);

type FieldErrors = Partial<Record<'name' | 'rule_type' | 'priority' | 'config' | 'active', string>>;

/** Maps a backend error onto the field it names; anything else stays a form-level message. */
function toFieldErrors(err: unknown): FieldErrors | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  const out: FieldErrors = {};
  for (const [field, msg] of Object.entries(err.fields)) {
    const key = field.split('.')[0] as keyof FieldErrors;
    if (['name', 'rule_type', 'priority', 'config', 'active'].includes(key)) out[key] = msg;
  }
  // Config validation (validate_rule_config) returns a plain string: "invalid config for <type>: <reason>".
  if (Object.keys(out).length === 0 && err.message.startsWith('invalid config')) out.config = err.message;
  return Object.keys(out).length ? out : null;
}

interface RuleEditorProps {
  initial: RoutingRuleInput;
  submitLabel: string;
  role: Role | undefined;
  onSubmit: (rule: RoutingRuleInput) => Promise<void>;
  onCancel: () => void;
}

export function RuleEditor({ initial, submitLabel, role, onSubmit, onCancel }: RuleEditorProps) {
  const [name, setName] = useState(initial.name);
  const [ruleType, setRuleType] = useState<RuleType>(initial.rule_type);
  const [priority, setPriority] = useState(String(initial.priority));
  const [active, setActive] = useState(initial.active);
  const [configText, setConfigText] = useState(prettyConfig(initial.config));
  const [configTouched, setConfigTouched] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function changeType(next: RuleType) {
    setRuleType(next);
    setFieldErrors((f) => ({ ...f, rule_type: undefined, config: undefined }));
    if (!configTouched) setConfigText(prettyConfig(CONFIG_TEMPLATES[next]));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});
    // Only syntax is checked here (the request needs a JSON object); the backend validates the shape.
    let config: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(configText.trim() || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      config = parsed as Record<string, unknown>;
    } catch {
      setFieldErrors({ config: 'Config must be a JSON object, for example {"timeout_seconds": 120}.' });
      return;
    }
    const pr = Number(priority);
    if (priority.trim() === '' || !Number.isInteger(pr)) {
      setFieldErrors({ priority: 'Priority must be a whole number.' });
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ name: name.trim(), rule_type: ruleType, config, priority: pr, active });
    } catch (err) {
      const fields = toFieldErrors(err);
      if (fields) setFieldErrors(fields);
      else setFormError(actionError(err, role));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_auto] md:items-start">
        <Input
          label="Name"
          value={name}
          onValueChange={setName}
          isRequired
          isInvalid={!!fieldErrors.name}
          errorMessage={fieldErrors.name}
        />
        <Select
          label="Type"
          selectedKeys={[ruleType]}
          disallowEmptySelection
          onSelectionChange={(keys) => {
            const next = keys === 'all' ? null : (Array.from(keys)[0] as RuleType | undefined);
            if (next) changeType(next);
          }}
          isInvalid={!!fieldErrors.rule_type}
          errorMessage={fieldErrors.rule_type}
          description={RULE_HINTS[ruleType]}
        >
          {RULE_TYPES.map((t) => (
            <SelectItem key={t}>{RULE_TYPE_LABELS[t]}</SelectItem>
          ))}
        </Select>
        <Input
          label="Priority"
          type="number"
          step={1}
          value={priority}
          onValueChange={setPriority}
          description="Lower runs first."
          classNames={{ input: 'font-mono' }}
          isInvalid={!!fieldErrors.priority}
          errorMessage={fieldErrors.priority}
        />
        <div className="md:pt-6">
          <Toggle isSelected={active} onValueChange={setActive}>
            Active
          </Toggle>
        </div>
      </div>
      <Textarea
        label="Config (JSON)"
        minRows={5}
        maxRows={16}
        value={configText}
        onValueChange={(v) => {
          setConfigText(v);
          setConfigTouched(true);
        }}
        spellCheck="false"
        classNames={{ input: 'font-mono text-sm' }}
        isInvalid={!!fieldErrors.config}
        errorMessage={fieldErrors.config}
      />
      {formError && <Notice tone="caution">{formError}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" tone="primary" isLoading={busy}>
          {submitLabel}
        </Button>
        <Button tone="quiet" onPress={onCancel} isDisabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
