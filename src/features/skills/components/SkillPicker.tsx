import { Lock } from 'lucide-react';
import { useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { matchSkills } from '@/domain/skills/match';
import { cn } from '@/lib/cn';
import { TextInput } from '@/ui/Input';
import { useSetting } from '../../settings/hooks';
import { useSkillEntries, type SkillEntry } from '../hooks';
import { SkillIcon } from '../SkillIcon';

interface SkillPickerProps {
  /** Skills that are already chosen: they are left out of the list. */
  exclude?: readonly string[];
  onPick: (entry: SkillEntry) => void;
  autoFocus?: boolean;
}

/**
 * A searchable list of every skill, grouped by tree. With `skills.strict_locks` on, locked skills
 * are shown but cannot be picked.
 */
export function SkillPicker({ exclude = [], onPick, autoFocus }: SkillPickerProps): ReactElement {
  const { t } = useTranslation('skills');
  const entries = useSkillEntries();
  const strict = useSetting('skills.strict_locks');
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const left = entries.filter((entry) => !exclude.includes(entry.skill.id));
    const named = matchSkills(
      query,
      left.map((entry) => ({ name: entry.skill.name, entry })),
    );
    return named.map((item) => item.entry);
  }, [entries, exclude, query]);

  const groups = useMemo(() => {
    const map = new Map<string, SkillEntry[]>();
    for (const entry of visible) {
      const list = map.get(entry.skill.treeId) ?? [];
      list.push(entry);
      map.set(entry.skill.treeId, list);
    }
    return [...map.values()];
  }, [visible]);

  if (entries.length === 0) {
    return <p className="px-1 py-2 text-[12px] text-text-faint">{t('picker.no_skills')}</p>;
  }

  return (
    <div>
      <TextInput
        autoFocus={autoFocus}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        placeholder={t('picker.search')}
        aria-label={t('picker.search')}
        className="mb-1.5"
      />
      <div className="max-h-56 overflow-y-auto" role="listbox" aria-label={t('picker.list')}>
        {groups.length === 0 ? (
          <p className="px-1 py-2 text-[12px] text-text-faint">{t('picker.nothing')}</p>
        ) : null}
        {groups.map((group) => (
          <div key={group[0]?.skill.treeId} className="mb-1">
            <div className="px-1.5 py-1 text-[11px] tracking-wider text-text-faint uppercase">
              {group[0]?.treeName}
            </div>
            {group.map((entry) => {
              const locked = entry.status.state === 'locked';
              const blocked = strict && locked;
              return (
                <button
                  key={entry.skill.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  disabled={blocked}
                  title={blocked ? t('picker.locked_strict') : undefined}
                  onClick={() => {
                    onPick(entry);
                  }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] text-text',
                    'enabled:hover:bg-bg-hover disabled:opacity-45',
                  )}
                >
                  <SkillIcon name={entry.skill.icon} color={entry.skill.color} size={22} />
                  <span className="min-w-0 flex-1 truncate">{entry.skill.name}</span>
                  {locked ? (
                    <span className="flex shrink-0 items-center gap-1 text-[11px] text-text-faint">
                      <Lock size={11} strokeWidth={1.75} aria-hidden="true" />
                      {t('picker.locked')}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
