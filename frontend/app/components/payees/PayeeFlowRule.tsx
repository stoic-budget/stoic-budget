'use client';

import Button from '@mui/material/Button';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { ReadOnlyHint } from '@/app/components/versions/ReadOnlyHint';
import { useIntlayer } from '@/app/i18n';
import { usePayeeFlowRule, useSetPayeeFlowRule } from './usePayeeFlowRule';

/**
 * "Count all transfers with this address": under a crypto row's tick in its
 * drawer, and on the address's payee page. Before it changes anything it says
 * how many past transfers change; inline, since a dialog over the drawer would
 * open under it. Shows nothing for a payee that is no crypto address.
 */
export function PayeeFlowRuleSwitch({ payeeId }: { payeeId: string }) {
  const t = useIntlayer('payeeFlowRule');
  const rule = usePayeeFlowRule(payeeId);
  const set = useSetPayeeFlowRule();
  const [asking, setAsking] = useState(false);
  const data = rule.data;
  if (!(data && (data.isAddress || data.countsAsFlow))) {
    return null;
  }
  const target = !data.countsAsFlow;
  const apply = () =>
    set.mutateAsync({ payeeId, countsAsFlow: target }).then(
      () => setAsking(false),
      () => toast.error(t.failed.value),
    );

  return (
    // minWidth 0 and wrapping buttons: the payee page's side column is 220px wide.
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        alignItems: 'flex-start',
        minWidth: 0,
      }}
    >
      {data.countsAsFlow && <span style={{ fontSize: 13 }}>{t.counting}</span>}
      {asking ? (
        <div role="group" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 13 }}>
            {t.changes.value.replace('{count}', String(data.willChange))}
          </span>
          <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            {target ? t.noteOn : t.noteOff}
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            <Button variant="contained" size="small" disabled={set.isPending} onClick={apply}>
              {target ? t.apply : t.stop}
            </Button>
            <Button variant="text" size="small" onClick={() => setAsking(false)}>
              {t.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <ReadOnlyHint>
          <Button
            variant="text"
            size="small"
            sx={{ px: 0, minWidth: 0, whiteSpace: 'normal', textAlign: 'left' }}
            onClick={() => setAsking(true)}
          >
            {target ? t.toggle : t.stop}
          </Button>
        </ReadOnlyHint>
      )}
    </div>
  );
}

/** The payee page's card for the same switch; nothing for a payee that is no crypto address. */
export function PayeeFlowRuleSection({ payeeId }: { payeeId: string }) {
  const t = useIntlayer('payeeFlowRule');
  const rule = usePayeeFlowRule(payeeId);
  if (!(rule.data && (rule.data.isAddress || rule.data.countsAsFlow))) {
    return null;
  }
  return (
    <section className="seneca-all-tx__card seneca-payees__section">
      <h2 className="seneca-all-tx__card-title">{t.title}</h2>
      <PayeeFlowRuleSwitch payeeId={payeeId} />
    </section>
  );
}
