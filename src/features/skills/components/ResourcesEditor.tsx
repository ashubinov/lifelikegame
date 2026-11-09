import { BookOpen, Copy, GraduationCap, Link2, Newspaper, Play, Plus, X } from 'lucide-react';
import { useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RESOURCE_KINDS,
  type ResourceKind,
  type Skill,
  type SkillResource,
} from '@/domain/skills/types';
import { Button } from '@/ui/Button';
import { Checkbox } from '@/ui/Checkbox';
import { IconButton } from '@/ui/IconButton';
import { NativeSelect, TextInput } from '@/ui/Input';
import { toast } from '@/ui/toast/toastStore';
import { useSetting } from '../../settings/hooks';
import { skillActions } from '../actions';

const KIND_ICONS: Record<ResourceKind, ReactNode> = {
  book: <BookOpen size={14} strokeWidth={1.75} />,
  course: <GraduationCap size={14} strokeWidth={1.75} />,
  video: <Play size={14} strokeWidth={1.75} />,
  article: <Newspaper size={14} strokeWidth={1.75} />,
  other: <Link2 size={14} strokeWidth={1.75} />,
};

/** Only the host of a link is shown; the full address is copied on request. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * The learning resources of a skill: a checklist (ticking one pays `skills.resource_xp`), with
 * add and remove. Links are shown as text with a copy button — the app never navigates away.
 */
export function ResourcesEditor({ skill }: { skill: Skill }): ReactElement {
  const { t } = useTranslation('skills');
  const reward = useSetting('skills.resource_xp');
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ResourceKind>('book');
  const [url, setUrl] = useState('');

  const save = (resources: SkillResource[]): void => {
    void skillActions.updateSkill(skill.id, { resources });
  };

  const add = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (title.trim() === '') return;
    save([
      ...skill.resources,
      { title, kind, done: false, ...(url.trim() === '' ? {} : { url: url.trim() }) },
    ]);
    setTitle('');
    setUrl('');
    setAdding(false);
  };

  const copy = (value: string): void => {
    navigator.clipboard.writeText(value).then(
      () => {
        toast.show({ title: t('resources.copied'), duration: 1800 });
      },
      () => {
        toast.error(t('resources.copy_failed'));
      },
    );
  };

  return (
    <div>
      {skill.resources.length === 0 && !adding ? (
        <p className="text-[12px] text-text-faint">{t('resources.empty')}</p>
      ) : (
        <ul className="space-y-1">
          {skill.resources.map((resource, index) => (
            <li
              key={resource.id ?? `${resource.title}-${String(index)}`}
              className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-bg-hover"
            >
              <Checkbox
                size="sm"
                checked={resource.done}
                disabled={!resource.id && skill.resources.length === 0}
                label={t(resource.done ? 'resources.untick' : 'resources.tick', {
                  title: resource.title,
                })}
                onCheckedChange={(done) => {
                  if (resource.id) {
                    void skillActions.setResourceDone(skill.id, resource.id, done);
                    return;
                  }
                  // A resource saved before ids existed: saving assigns one, then tick it.
                  void skillActions
                    .updateSkill(skill.id, { resources: skill.resources })
                    .then((updated) => {
                      const id = updated?.resources[index]?.id;
                      if (id) void skillActions.setResourceDone(skill.id, id, done);
                    });
                }}
              />
              <span
                className="shrink-0 text-text-faint"
                title={t(`resources.kind_${resource.kind}`)}
              >
                {KIND_ICONS[resource.kind]}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={
                    resource.done
                      ? 'block truncate text-[13px] text-text-faint line-through'
                      : 'block truncate text-[13px] text-text'
                  }
                >
                  {resource.title}
                </span>
                {resource.url ? (
                  <span className="block truncate text-[11px] text-text-faint">
                    {hostOf(resource.url)}
                  </span>
                ) : null}
              </span>
              {resource.url ? (
                <IconButton
                  size="sm"
                  label={t('resources.copy_link')}
                  icon={<Copy size={12} strokeWidth={1.75} />}
                  onClick={() => {
                    copy(resource.url ?? '');
                  }}
                />
              ) : null}
              <IconButton
                size="sm"
                label={t('resources.remove', { title: resource.title })}
                icon={<X size={12} strokeWidth={1.75} />}
                className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                onClick={() => {
                  save(skill.resources.filter((_, i) => i !== index));
                }}
              />
            </li>
          ))}
        </ul>
      )}

      {reward > 0 && skill.resources.length > 0 ? (
        <p className="mt-1.5 text-[11px] text-text-faint">
          {t('resources.reward', { xp: reward })}
        </p>
      ) : null}

      {adding ? (
        <form onSubmit={add} className="mt-2 flex flex-col gap-1.5">
          <TextInput
            autoFocus
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            placeholder={t('resources.title_placeholder')}
            aria-label={t('resources.title_placeholder')}
            maxLength={200}
          />
          <div className="flex gap-1.5">
            <NativeSelect
              aria-label={t('resources.kind')}
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as ResourceKind);
              }}
            >
              {RESOURCE_KINDS.map((value) => (
                <option key={value} value={value}>
                  {t(`resources.kind_${value}`)}
                </option>
              ))}
            </NativeSelect>
            <TextInput
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
              }}
              placeholder={t('resources.url_placeholder')}
              aria-label={t('resources.url_placeholder')}
              maxLength={2000}
              className="min-w-0 flex-1"
            />
          </div>
          <div className="flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setAdding(false);
              }}
            >
              {t('resources.cancel')}
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={title.trim() === ''}>
              {t('resources.add')}
            </Button>
          </div>
        </form>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          className="mt-1.5"
          onClick={() => {
            setAdding(true);
          }}
        >
          <Plus size={13} strokeWidth={2} aria-hidden="true" />
          {t('resources.add_resource')}
        </Button>
      )}
    </div>
  );
}
