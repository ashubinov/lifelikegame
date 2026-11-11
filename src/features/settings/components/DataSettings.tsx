import { ArchiveRestore, FolderOpen, RotateCcw, Trash2 } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PREVIEW_TABLES,
  previewCounts,
  type ExportFile,
  type PreviewTable,
} from '@/domain/data/exportFile';
import { useBackups, useDataPaths, useRefreshData, useTrash } from '@/features/data/hooks';
import {
  applyImport,
  backupNow,
  emptyTrash,
  exportJson,
  pickImport,
  purgeFromTrash,
  restoreFromTrash,
  type TrashItem,
} from '@/features/data/service';
import { dataErrorCode, dataFiles, type BackupManifest } from '@/services/dataFiles';
import { logger } from '@/services/logger';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { IconButton } from '@/ui/IconButton';
import { Switch } from '@/ui/Switch';
import { toast } from '@/ui/toast/toastStore';
import { useSettingBinding } from '../hooks';
import { NumberSetting, SwitchSetting } from './controls';
import { reportFailure } from './reportFailure';
import { Section } from './Section';
import { SettingRow } from './SettingRow';

type Pending =
  | { kind: 'zip'; manifest: BackupManifest }
  | { kind: 'json'; file: ExportFile; counts: Record<PreviewTable, number> };

function useDateTime(): (ms: number | string) => string {
  const { i18n } = useTranslation();
  const format = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (value) => format.format(new Date(value));
}

function formatSize(bytes: number, locale: string): string {
  const mb = bytes / (1024 * 1024);
  const value = mb >= 1 ? mb : bytes / 1024;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} ${mb >= 1 ? 'MB' : 'KB'}`;
}

/** The import / restore preview: what the file holds and what will happen. */
function ImportPreview({
  pending,
  onCancel,
  onConfirm,
  busy,
}: {
  pending: Pending;
  onCancel: () => void;
  onConfirm: () => void;
  busy: boolean;
}): ReactElement {
  const { t } = useTranslation('settings');
  const dateTime = useDateTime();
  const counts = pending.kind === 'zip' ? previewCounts(pending.manifest.counts) : pending.counts;
  const created = pending.kind === 'zip' ? pending.manifest.createdAt : pending.file.exportedAt;
  const version = pending.kind === 'zip' ? pending.manifest.appVersion : pending.file.appVersion;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-text-muted">
        {t('data.preview.source', { date: dateTime(created), version })}
      </p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-[13px]">
        {PREVIEW_TABLES.map((table) => (
          <div key={table} className="flex justify-between gap-2">
            <dt className="text-text-muted">{t(`data.preview.tables.${table}`)}</dt>
            <dd className="tabular text-text">{counts[table]}</dd>
          </div>
        ))}
      </dl>
      {pending.kind === 'zip' && pending.manifest.includesVault ? (
        <p className="text-[13px] text-text-muted">
          {pending.manifest.vaultBuiltin
            ? t('data.preview.vault_builtin')
            : t('data.preview.vault_obsidian')}
        </p>
      ) : null}
      <p className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-text">
        {pending.kind === 'zip' ? t('data.preview.warning_zip') : t('data.preview.warning_json')}
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t('data.preview.cancel')}
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>
          {busy ? t('data.preview.working') : t('data.preview.confirm')}
        </Button>
      </div>
    </div>
  );
}

function TrashList(): ReactElement {
  const { t } = useTranslation('settings');
  const trash = useTrash();
  const refresh = useRefreshData();
  const dateTime = useDateTime();
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const items = trash.data ?? [];

  const act = (run: () => Promise<unknown>, done: string): void => {
    run()
      .then(() => {
        toast.success(done);
        refresh();
      })
      .catch((error: unknown) => {
        logger.error('trash action failed', error);
        toast.error(t('data.trash.failed'));
      });
  };

  const describe = (item: TrashItem): string =>
    item.parentTitle
      ? `${t(`data.trash.types.${item.type}`)} · ${item.parentTitle}`
      : t(`data.trash.types.${item.type}`);

  return (
    <div className="flex w-full flex-col gap-2">
      {items.length === 0 ? (
        <p className="py-2 text-[13px] text-text-faint">{t('data.trash.empty')}</p>
      ) : (
        <ul className="flex max-h-72 flex-col overflow-y-auto rounded-md border border-border">
          {items.map((item) => (
            <li
              key={`${item.type}:${item.id}`}
              className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] text-text">{item.title}</div>
                <div className="truncate text-[12px] text-text-faint">
                  {describe(item)} ·{' '}
                  {t('data.trash.deleted_at', { date: dateTime(item.deletedAt) })}
                </div>
              </div>
              <IconButton
                size="sm"
                label={t('data.trash.restore', { title: item.title })}
                icon={<RotateCcw size={14} strokeWidth={1.75} />}
                onClick={() => {
                  act(() => restoreFromTrash(item.type, item.id), t('data.trash.restored'));
                }}
              />
              <IconButton
                size="sm"
                label={t('data.trash.purge', { title: item.title })}
                icon={<Trash2 size={14} strokeWidth={1.75} />}
                onClick={() => {
                  act(() => purgeFromTrash(item.type, item.id), t('data.trash.purged'));
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 ? (
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setConfirmEmpty(true);
            }}
          >
            {t('data.trash.empty_all')}
          </Button>
        </div>
      ) : null}
      <Dialog
        open={confirmEmpty}
        onOpenChange={setConfirmEmpty}
        title={t('data.trash.empty_title')}
        description={t('data.trash.empty_confirm', { count: items.length })}
        showTitle
      >
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setConfirmEmpty(false);
            }}
          >
            {t('data.preview.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmEmpty(false);
              act(emptyTrash, t('data.trash.emptied'));
            }}
          >
            {t('data.trash.empty_all')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/** Settings → Данные (docs/features/settings.md "Data", docs/build-release.md "Backup & restore"). */
export function DataSettings(): ReactElement {
  const { t, i18n } = useTranslation('settings');
  const folder = useSettingBinding('backup.folder');
  const autoEnabled = useSettingBinding('backup.enabled');
  const backups = useBackups(folder.value);
  const paths = useDataPaths(folder.value);
  const refresh = useRefreshData();
  const dateTime = useDateTime();
  const desktop = dataFiles.available();
  const [includeVault, setIncludeVault] = useState(true);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (context: string) => (error: unknown) => {
    logger.error(`${context} failed`, error);
    const code = dataErrorCode(error);
    toast.error(code ? t(`data.errors.${code}`) : t('data.errors.generic'));
  };

  const inspect = (
    source: { type: 'dialog' } | { type: 'listed'; folder: string | null; name: string },
  ): void => {
    dataFiles
      .inspect(source)
      .then((manifest) => {
        if (manifest) setPending({ kind: 'zip', manifest });
      })
      .catch(fail('inspecting a backup'));
  };

  const confirm = (): void => {
    if (!pending) return;
    setBusy(true);
    if (pending.kind === 'zip') {
      // The app restarts when the files are staged; nothing else to do here.
      dataFiles.restore(folder.value).catch((error: unknown) => {
        setBusy(false);
        fail('restoring a backup')(error);
      });
      return;
    }
    applyImport(pending.file)
      .then(() => {
        window.location.reload();
      })
      .catch((error: unknown) => {
        setBusy(false);
        fail('importing JSON')(error);
      });
  };

  const latest = (backups.data ?? []).slice(0, 8);

  return (
    <Section title={t('sections.data')}>
      <SettingRow
        label={t('data.backup_now.label')}
        description={t('data.backup_now.description')}
        keywords="backup бэкап резервная копия zip экспорт"
      >
        {() => (
          <span className="flex flex-wrap items-center justify-end gap-2">
            <label className="flex items-center gap-2 text-[13px] text-text-muted">
              <Switch
                checked={includeVault}
                onCheckedChange={setIncludeVault}
                aria-label={t('data.backup_now.include_vault')}
              />
              {t('data.backup_now.include_vault')}
            </label>
            <Button
              disabled={!desktop || busy}
              onClick={() => {
                backupNow(includeVault)
                  .then((entry) => {
                    toast.success(t('data.backup_now.done'), entry.name);
                    refresh();
                  })
                  .catch(fail('backup'));
              }}
            >
              {t('data.backup_now.button')}
            </Button>
            <Button
              variant="ghost"
              disabled={!desktop}
              onClick={() => {
                dataFiles
                  .exportBackup(includeVault)
                  .then((path) => {
                    if (path) toast.success(t('data.saved'), path);
                  })
                  .catch(fail('backup export'));
              }}
            >
              {t('data.backup_now.export')}
            </Button>
          </span>
        )}
      </SettingRow>

      <SettingRow
        label={t('data.export_json.label')}
        description={t('data.export_json.description')}
        keywords="json export экспорт"
      >
        {() => (
          <Button
            disabled={!desktop}
            onClick={() => {
              exportJson()
                .then((path) => {
                  if (path) toast.success(t('data.saved'), path);
                })
                .catch(fail('JSON export'));
            }}
          >
            {t('data.export_json.button')}
          </Button>
        )}
      </SettingRow>

      <SettingRow
        label={t('data.import.label')}
        description={t('data.import.description')}
        keywords="import импорт восстановить restore"
      >
        {() => (
          <span className="flex gap-2">
            <Button
              disabled={!desktop}
              onClick={() => {
                inspect({ type: 'dialog' });
              }}
            >
              <ArchiveRestore size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('data.import.zip')}
            </Button>
            <Button
              variant="ghost"
              disabled={!desktop}
              onClick={() => {
                pickImport()
                  .then((result) => {
                    if (!result) return;
                    if (result.ok) {
                      setPending({ kind: 'json', file: result.file, counts: result.counts });
                    } else {
                      toast.error(t(`data.errors.${result.reason}`));
                    }
                  })
                  .catch(fail('JSON import'));
              }}
            >
              {t('data.import.json')}
            </Button>
          </span>
        )}
      </SettingRow>

      <SwitchSetting
        setting="backup.enabled"
        label={t('data.auto.label')}
        description={t('data.auto.description')}
      />
      {autoEnabled.value ? (
        <>
          <NumberSetting
            setting="backup.interval_hours"
            label={t('data.auto.interval')}
            min={1}
            max={720}
            suffix={t('data.auto.hours')}
          />
          <NumberSetting
            setting="backup.keep"
            label={t('data.auto.keep')}
            description={t('data.auto.keep_hint')}
            min={1}
            max={365}
            suffix={t('data.auto.copies')}
          />
        </>
      ) : null}

      <SettingRow
        label={t('data.folder.label')}
        description={paths.data?.backupsDir ?? t('data.folder.default')}
        keywords="папка folder onedrive"
        canReset={!folder.isDefault}
        onReset={() => {
          folder.reset().catch(reportFailure('backup.folder'));
        }}
      >
        {() => (
          <span className="flex gap-2">
            <Button
              disabled={!desktop}
              onClick={() => {
                dataFiles
                  .pickFolder()
                  .then((picked) => {
                    if (picked) return folder.set(picked);
                    return undefined;
                  })
                  .catch(fail('choosing the backup folder'));
              }}
            >
              {t('data.folder.choose')}
            </Button>
            <IconButton
              label={t('data.folder.open')}
              disabled={!desktop}
              icon={<FolderOpen size={14} strokeWidth={1.75} />}
              onClick={() => {
                dataFiles.openBackupFolder(folder.value).catch(fail('opening the backup folder'));
              }}
            />
          </span>
        )}
      </SettingRow>

      <SettingRow
        stacked
        label={t('data.list.label')}
        description={desktop ? undefined : t('data.desktop_only')}
        keywords="копии backups список восстановить"
      >
        {() =>
          latest.length === 0 ? (
            <p className="text-[13px] text-text-faint">{t('data.list.empty')}</p>
          ) : (
            <ul className="flex flex-col rounded-md border border-border">
              {latest.map((entry) => (
                <li
                  key={entry.name}
                  className="flex items-center gap-3 border-b border-border px-3 py-2 last:border-b-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] text-text">{dateTime(entry.modified)}</div>
                    <div className="text-[12px] text-text-faint">
                      {t(`data.list.kinds.${entry.kind}`)} · {formatSize(entry.size, i18n.language)}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      inspect({ type: 'listed', folder: folder.value, name: entry.name });
                    }}
                  >
                    {t('data.list.restore')}
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </SettingRow>

      <SettingRow
        stacked
        label={t('data.trash.label')}
        description={t('data.trash.description')}
        keywords="корзина trash удалённые восстановить"
      >
        {() => <TrashList />}
      </SettingRow>
      <NumberSetting
        setting="trash.auto_purge_days"
        label={t('data.trash.auto_purge')}
        min={1}
        max={3650}
        suffix={t('data.trash.days')}
      />

      <SettingRow
        label={t('data.data_folder.label')}
        description={paths.data?.dataDir}
        keywords="appdata папка данных folder"
      >
        {() => (
          <Button
            disabled={!desktop}
            onClick={() => {
              dataFiles.openDataFolder().catch(fail('opening the data folder'));
            }}
          >
            {t('data.data_folder.open')}
          </Button>
        )}
      </SettingRow>

      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
        title={pending?.kind === 'zip' ? t('data.preview.title_zip') : t('data.preview.title_json')}
        showTitle
        className="w-[480px]"
      >
        {pending ? (
          <ImportPreview
            pending={pending}
            busy={busy}
            onCancel={() => {
              setPending(null);
            }}
            onConfirm={confirm}
          />
        ) : null}
      </Dialog>
    </Section>
  );
}
