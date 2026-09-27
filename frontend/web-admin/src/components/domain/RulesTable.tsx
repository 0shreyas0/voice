'use client';

import { Pencil, Trash2 } from 'lucide-react';
import type { RoutingRule } from '../../api';
import { RULE_TYPE_LABELS } from '../../format';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { DataTable, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '../ui/Table';
import { Mono } from '../ui/Text';

interface RulesTableProps {
  rules: RoutingRule[];
  canEdit: boolean;
  emptyContent: string;
  onEdit: (rule: RoutingRule) => void;
  onDelete: (rule: RoutingRule) => void;
}

/** Rules in the order the backend evaluates them (priority, then id). */
export function RulesTable({ rules, canEdit, emptyContent, onEdit, onDelete }: RulesTableProps) {
  const columns = [
    { key: 'priority', label: 'Priority' },
    { key: 'name', label: 'Name' },
    { key: 'type', label: 'Type' },
    { key: 'state', label: 'State' },
    { key: 'config', label: 'Config' },
    ...(canEdit ? [{ key: 'actions', label: 'Actions' }] : []),
  ];

  return (
    <DataTable aria-label="Routing rules" maxHeightClass="max-h-[640px]">
      <TableHeader columns={columns}>
        {(c) => (
          <TableColumn key={c.key} align={c.key === 'priority' ? 'end' : c.key === 'actions' ? 'end' : 'start'}>
            {c.label}
          </TableColumn>
        )}
      </TableHeader>
      <TableBody items={rules} emptyContent={emptyContent}>
        {(rule) => (
          <TableRow key={rule.id}>
            {(columnKey) => {
              switch (columnKey) {
                case 'priority':
                  return (
                    <TableCell className="text-right">
                      <Mono>{rule.priority}</Mono>
                    </TableCell>
                  );
                case 'name':
                  return <TableCell className="font-medium">{rule.name}</TableCell>;
                case 'type':
                  return <TableCell>{RULE_TYPE_LABELS[rule.rule_type] ?? rule.rule_type}</TableCell>;
                case 'state':
                  return (
                    <TableCell>
                      <Chip tone={rule.active ? 'accent-soft' : 'outline'}>{rule.active ? 'Active' : 'Inactive'}</Chip>
                    </TableCell>
                  );
                case 'config':
                  return (
                    <TableCell>
                      <code className="block max-w-[480px] font-mono text-sm wrap-anywhere text-ink-2">{JSON.stringify(rule.config)}</code>
                    </TableCell>
                  );
                default:
                  return (
                    <TableCell>
                      <span className="flex justify-end gap-1">
                        <Button
                          tone="quiet"
                          aria-label={`Edit ${rule.name}`}
                          startContent={<Pencil size={16} strokeWidth={2} aria-hidden />}
                          onPress={() => onEdit(rule)}
                        >
                          Edit
                        </Button>
                        <Button
                          tone="quiet"
                          aria-label={`Delete ${rule.name}`}
                          startContent={<Trash2 size={16} strokeWidth={2} aria-hidden />}
                          onPress={() => onDelete(rule)}
                        >
                          Delete
                        </Button>
                      </span>
                    </TableCell>
                  );
              }
            }}
          </TableRow>
        )}
      </TableBody>
    </DataTable>
  );
}
