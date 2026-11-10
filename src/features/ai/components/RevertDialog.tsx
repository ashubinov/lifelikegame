import { useEffect, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { AiProposalRecord } from '@/domain/ai/types';
import type { RevertPreview } from '@/services/ai/applyProposal';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { aiActions } from '../actions';

interface RevertDialogProps {
  proposal: AiProposalRecord;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** "Отменить применение": what will be removed, and what the user changed meanwhile. */
export function RevertDialog({
  proposal,
  open,
  onOpenChange,
}: RevertDialogProps): ReactElement | null {
  // Mounted only while open, so every opening checks the data afresh.
  return open ? <RevertBody proposal={proposal} onOpenChange={onOpenChange} /> : null;
}

function RevertBody({ proposal, onOpenChange }: Omit<RevertDialogProps, 'open'>): ReactElement {
  const { t } = useTranslation('ai');
  const [preview, setPreview] = useState<RevertPreview | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void aiActions.proposals.previewRevert(proposal.id).then((value) => {
      setPreview(value ?? { untouched: [], modified: [] });
    });
  }, [proposal.id]);

  const run = async (includeModified: boolean): Promise<void> => {
    setBusy(true);
    const ok = await aiActions.proposals.revert(proposal.id, includeModified);
    setBusy(false);
    if (ok) onOpenChange(false);
  };

  const modified = preview?.modified ?? [];
  const untouched = preview?.untouched ?? [];

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={t('revert.title')}
      description={t('revert.description')}
      showTitle
      className="w-[460px]"
    >
      {preview === null ? (
        <p className="mt-3 text-[13px] text-text-muted">{t('revert.loading')}</p>
      ) : (
        <div className="mt-3 flex flex-col gap-3 text-[13px]">
          <p className="text-text-muted">{t('revert.will_remove', { count: untouched.length })}</p>
          {modified.length > 0 ? (
            <div className="rounded-md border border-warning/40 bg-warning-soft p-3">
              <p className="mb-1.5 text-text">
                {t('revert.modified_title', { count: modified.length })}
              </p>
              <ul className="max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5 text-text-muted">
                {modified.map((item) => (
                  <li key={`${item.entityType}-${item.entityId}`}>
                    {t('revert.modified_item', { name: item.label || item.entityId })}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="mt-1 flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('revert.cancel')}
            </Button>
            <Button
              variant={modified.length > 0 ? 'secondary' : 'danger'}
              disabled={busy}
              onClick={() => void run(false)}
            >
              {modified.length > 0 ? t('revert.only_untouched') : t('revert.confirm')}
            </Button>
            {modified.length > 0 ? (
              <Button variant="danger" disabled={busy} onClick={() => void run(true)}>
                {t('revert.with_modified')}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </Dialog>
  );
}
