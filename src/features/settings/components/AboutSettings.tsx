import { useQuery } from '@tanstack/react-query';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useDataPaths } from '@/features/data/hooks';
import { Button } from '@/ui/Button';
import { TextInput } from '@/ui/Input';
import { useSetting } from '../hooks';
import { Section } from './Section';
import { SettingRow } from './SettingRow';

/** The generated list (`pnpm licenses:gen`) is loaded only when the user opens it. */
function useLicenses(enabled: boolean) {
  return useQuery({
    queryKey: ['about', 'licenses'],
    queryFn: async () => (await import('@/assets/licenses.json')).default,
    enabled,
    staleTime: Infinity,
  });
}

function LicenseList(): ReactElement {
  const { t } = useTranslation('settings');
  const licenses = useLicenses(true);
  const [filter, setFilter] = useState('');
  if (!licenses.data) return <p className="text-[13px] text-text-faint">{t('about.loading')}</p>;
  const needle = filter.trim().toLowerCase();
  const groups = [
    ['javascript', licenses.data.javascript],
    ['rust', licenses.data.rust],
  ] as const;
  return (
    <div className="flex flex-col gap-3">
      <TextInput
        type="search"
        aria-label={t('about.licenses_filter')}
        placeholder={t('about.licenses_filter')}
        value={filter}
        onChange={(event) => {
          setFilter(event.target.value);
        }}
        className="max-w-xs"
      />
      {groups.map(([group, entries]) => {
        const shown = entries.filter(
          (entry) =>
            !needle ||
            entry.name.toLowerCase().includes(needle) ||
            entry.license.toLowerCase().includes(needle),
        );
        return (
          <div key={group}>
            <h3 className="mb-1 text-[13px] text-text-muted">
              {t(`about.groups.${group}`, { count: entries.length })}
            </h3>
            <ul className="max-h-60 overflow-y-auto rounded-md border border-border text-[12px]">
              {shown.map((entry) => (
                <li
                  key={`${entry.name}@${entry.version}`}
                  className="flex justify-between gap-3 border-b border-border px-3 py-1 last:border-b-0"
                >
                  <span className="truncate text-text">
                    {entry.name} <span className="text-text-faint">{entry.version}</span>
                  </span>
                  <span className="shrink-0 text-text-muted">{entry.license}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Settings → О программе (docs/features/settings.md "About"). */
export function AboutSettings(): ReactElement {
  const { t } = useTranslation('settings');
  const folder = useSetting('backup.folder');
  const paths = useDataPaths(folder);
  const [showLicenses, setShowLicenses] = useState(false);

  return (
    <Section title={t('sections.about')}>
      <SettingRow label={t('about.version')} keywords="версия version">
        {() => (
          <span className="tabular text-[13px] text-text-muted">
            {paths.data
              ? t('about.version_value', {
                  version: paths.data.appVersion,
                  schema: paths.data.schemaVersion,
                })
              : t('about.dev_build')}
          </span>
        )}
      </SettingRow>
      <SettingRow
        label={t('about.updates.label')}
        description={t('about.updates.description')}
        keywords="обновления updates"
      >
        {() => <span className="text-[13px] text-text-faint">{t('about.updates.off')}</span>}
      </SettingRow>
      <SettingRow
        label={t('about.docs.label')}
        description={t('about.docs.description')}
        keywords="документация docs readme"
      >
        {() => null}
      </SettingRow>
      <SettingRow
        stacked
        label={t('about.licenses')}
        description={t('about.licenses_hint')}
        keywords="лицензии licenses open source"
      >
        {() =>
          showLicenses ? (
            <LicenseList />
          ) : (
            <div>
              <Button
                onClick={() => {
                  setShowLicenses(true);
                }}
              >
                {t('about.show_licenses')}
              </Button>
            </div>
          )
        }
      </SettingRow>
    </Section>
  );
}
