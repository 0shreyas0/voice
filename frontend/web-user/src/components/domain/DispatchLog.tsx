'use client';

import { useState } from 'react';
import type { Dispatch } from '@/api';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/table';
import { Mono } from '@/components/ui/text';
import { CHANNEL_LABELS, formatDateTime } from '@/format';
import { DeliveryChip } from './AlertChips';

/** Who was notified for one alert: contact, channel, message (expandable), delivery and time. */
export default function DispatchLog({ dispatches }: { dispatches: Dispatch[] }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  function toggle(dispatchId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dispatchId)) next.delete(dispatchId);
      else next.add(dispatchId);
      return next;
    });
  }

  if (dispatches.length === 0) {
    return <p className="text-medium text-ink-2">No one was contacted for this alert.</p>;
  }

  return (
    <Table aria-label="Messages sent for this alert">
      <TableHeader>
        <TableColumn>Contact</TableColumn>
        <TableColumn>Channel</TableColumn>
        <TableColumn>Message</TableColumn>
        <TableColumn>Delivery</TableColumn>
        <TableColumn>Sent</TableColumn>
      </TableHeader>
      <TableBody items={dispatches}>
        {(d) => (
          <TableRow key={d.id}>
            <TableCell className="align-top font-medium">
              {d.contact_name ?? <span className="font-normal text-ink-2">Removed contact</span>}
            </TableCell>
            <TableCell className="align-top">{d.sent_via ? (CHANNEL_LABELS[d.sent_via] ?? d.sent_via) : '—'}</TableCell>
            <TableCell className="min-w-64 align-top">
              <div className="flex flex-col items-start gap-2">
                <Chip
                  tone={d.used_fallback_template ? 'neutral' : 'accent'}
                  title={
                    d.used_fallback_template
                      ? 'Standard pre-written message sent.'
                      : 'Personalised message drafted by AI for this contact.'
                  }
                >
                  {d.used_fallback_template ? 'Template' : 'Personalised'}
                </Chip>
                <Button tone="route" className="-ms-3 px-3" aria-expanded={expanded.has(d.id)} onPress={() => toggle(d.id)}>
                  {expanded.has(d.id) ? 'Hide message' : 'Show message'}
                </Button>
                {expanded.has(d.id) && (
                  <pre className="w-full whitespace-pre-wrap break-words rounded-medium bg-surface-muted p-3 font-mono text-small text-ink-2">
                    {d.message_sent}
                  </pre>
                )}
                {d.contact_reply && (
                  <p className="text-small text-ink-2">
                    <span className="text-ink-3">Reply: </span>
                    {d.contact_reply}
                  </p>
                )}
              </div>
            </TableCell>
            <TableCell className="align-top">
              <DeliveryChip status={d.delivery_status} />
            </TableCell>
            <TableCell className="align-top whitespace-nowrap">
              <Mono tabular className="text-small text-ink-2">
                {formatDateTime(d.sent_at)}
              </Mono>
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}
