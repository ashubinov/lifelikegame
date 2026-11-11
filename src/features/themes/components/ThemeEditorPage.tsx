import { Link } from '@tanstack/react-router';
import { ArrowLeft, Check, Copy, Download, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { isHexColor } from '@/domain/theme/color';
import { resolveThemeTokens } from '@/domain/theme/resolve';
import {
  TOKEN_KEYS,
  themeTokensSchema,
  type ThemeDefinition,
  type TokenKey,
} from '@/domain/theme/tokens';
import { contrastChecks, isBuiltinThemeId } from '@/domain/theme/userThemes';
import { useSetting } from '@/features/settings/hooks';
import { chooseTheme } from '@/features/settings/themeActions';
import { cn } from '@/lib/cn';
import { logger } from '@/services/logger';
import { Button } from '@/ui/Button';
import { buttonVariants } from '@/ui/buttonVariants';
import { Dialog } from '@/ui/Dialog';
import { IconButton } from '@/ui/IconButton';
import { TextInput } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { toast } from '@/ui/toast/toastStore';
import { deleteTheme, duplicate, exportTheme, importTheme, saveTheme } from '../actions';
import { useAllThemes } from '../store';

/** Token groups in the order of docs/03-design-system.md §2. */
const GROUPS: readonly { id: string; prefix: (key: TokenKey) => boolean }[] = [
  { id: 'surfaces', prefix: (k) => k.startsWith('bg') },
  { id: 'borders', prefix: (k) => k === 'border' || k === 'border-strong' || k === 'ring' },
  { id: 'text', prefix: (k) => k.startsWith('text') },
  { id: 'accent', prefix: (k) => k.startsWith('accent') },
  { id: 'status', prefix: (k) => /^(success|warning|danger|info)/.test(k) },
  { id: 'rarity', prefix: (k) => k.startsWith('rarity') },
  { id: 'xp', prefix: (k) => k.startsWith('xp') },
  { id: 'graph', prefix: (k) => k.startsWith('graph') },
  {
    id: 'other',
    prefix: (k) => /^(radius|shadow|glass|font|line|space|motion|ease)/.test(k),
  },
];

const tokenSchema = themeTokensSchema.shape.bg;
const SAVE_DELAY_MS = 400;

function useThemeName(): (theme: ThemeDefinition) => string {
  const { t } = useTranslation('settings');
  return (theme) =>
    isBuiltinThemeId(theme.id) ? t(`themes.${theme.id as 'graphite'}`) : theme.name;
}

function TokenField({
  token,
  value,
  onChange,
}: {
  token: TokenKey;
  value: string;
  onChange: (value: string) => void;
}): ReactElement {
  // An invalid value being typed stays local; a valid one goes straight to the theme.
  const [typing, setTyping] = useState<string | null>(null);
  const text = typing ?? value;
  const invalid = !tokenSchema.safeParse(text).success;
  const id = `token-${token}`;
  return (
    <div className="flex items-center gap-2 py-1">
      <label htmlFor={id} className="w-40 shrink-0 truncate font-mono text-[12px] text-text-muted">
        --{token}
      </label>
      {isHexColor(value) ? (
        <input
          type="color"
          aria-label={token}
          value={value}
          onChange={(event) => {
            setTyping(null);
            onChange(event.target.value.toUpperCase());
          }}
          className="h-7 w-9 shrink-0 cursor-pointer rounded border border-border bg-transparent"
        />
      ) : (
        <span
          className="h-7 w-9 shrink-0 rounded border border-border"
          style={{ background: value }}
        />
      )}
      <TextInput
        id={id}
        value={text}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        onChange={(event) => {
          const next = event.target.value;
          if (tokenSchema.safeParse(next).success) {
            setTyping(null);
            onChange(next);
          } else {
            setTyping(next);
          }
        }}
        className="h-7 font-mono text-[12px]"
      />
    </div>
  );
}

/** A small sample of the UI drawn with the edited tokens only (scoped CSS variables). */
function Preview({ theme }: { theme: ThemeDefinition }): ReactElement {
  const { t } = useTranslation('settings');
  const style = useMemo(() => {
    const vars: CSSProperties & Record<string, string> = {};
    for (const [key, value] of Object.entries(resolveThemeTokens(theme))) vars[`--${key}`] = value;
    return vars;
  }, [theme]);
  return (
    <div style={style} className="rounded-lg border border-border bg-bg p-4 text-text">
      <div className="rounded-md border border-border bg-bg-elevated p-3 shadow-sm">
        <div className="text-[14px] text-text">{t('theme_editor.preview.title')}</div>
        <div className="mt-0.5 text-[12px] text-text-muted">{t('theme_editor.preview.muted')}</div>
        <div className="mt-0.5 text-[12px] text-text-faint">{t('theme_editor.preview.faint')}</div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-bg-sunken">
          <div
            className="h-full w-2/3 rounded-full"
            style={{ background: 'linear-gradient(90deg, var(--xp-bar-from), var(--xp-bar-to))' }}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <span className="rounded-md bg-accent px-2.5 py-1 text-[12px] text-text-on-accent">
            {t('theme_editor.preview.primary')}
          </span>
          <span className="rounded-md border border-border bg-bg-hover px-2.5 py-1 text-[12px]">
            {t('theme_editor.preview.secondary')}
          </span>
          <span className="rounded-md bg-danger-soft px-2.5 py-1 text-[12px] text-danger">
            {t('theme_editor.preview.danger')}
          </span>
        </div>
        <div className="mt-3 flex gap-1.5">
          {(['common', 'uncommon', 'rare', 'epic', 'legendary'] as const).map((rarity) => (
            <span
              key={rarity}
              className="size-4 rounded-full border-2"
              style={{ borderColor: `var(--rarity-${rarity})` }}
            />
          ))}
          <span className="ml-auto flex gap-1.5">
            {(['success', 'warning', 'danger', 'info'] as const).map((status) => (
              <span
                key={status}
                className="size-4 rounded-full"
                style={{ background: `var(--${status})` }}
              />
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

function Editor({ theme }: { theme: ThemeDefinition }): ReactElement {
  const { t } = useTranslation('settings');
  const activeId = useSetting('appearance.theme_id');
  const [draft, setDraft] = useState(theme);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(draft);

  useEffect(
    () => () => {
      // Never lose the last edit when leaving the page.
      if (timer.current !== undefined) {
        window.clearTimeout(timer.current);
        saveTheme(latest.current).catch((error: unknown) => {
          logger.error('saving the theme failed', error);
        });
      }
    },
    [],
  );

  const update = (next: ThemeDefinition): void => {
    setDraft(next);
    latest.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      saveTheme(next)
        .then(() => (next.id === activeId ? chooseTheme(next.id) : undefined))
        .catch((error: unknown) => {
          logger.error('saving the theme failed', error);
          toast.error(t('theme_editor.save_failed'));
        });
    }, SAVE_DELAY_MS);
  };

  const tokens = resolveThemeTokens(draft);
  const checks = contrastChecks(draft);
  const failing = checks.filter((check) => !check.passes);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-1 flex-col gap-1 text-[12px] text-text-muted">
          {t('theme_editor.name')}
          <TextInput
            value={draft.name}
            maxLength={64}
            onChange={(event) => {
              if (event.target.value.trim()) update({ ...draft, name: event.target.value });
              else setDraft({ ...draft, name: event.target.value });
            }}
          />
        </label>
        <SegmentedControl
          aria-label={t('theme_editor.mode')}
          value={draft.mode}
          onValueChange={(mode) => {
            update({ ...draft, mode });
          }}
          options={[
            { value: 'dark', label: t('theme_mode.dark') },
            { value: 'light', label: t('theme_mode.light') },
          ]}
        />
        <Button
          variant={draft.id === activeId ? 'secondary' : 'primary'}
          disabled={draft.id === activeId}
          onClick={() => {
            chooseTheme(draft.id).catch((error: unknown) => {
              logger.error('choosing the theme failed', error);
            });
          }}
        >
          {draft.id === activeId ? (
            <>
              <Check size={14} strokeWidth={1.75} aria-hidden="true" />
              {t('theme_editor.in_use')}
            </>
          ) : (
            t('theme_editor.use')
          )}
        </Button>
      </div>

      <Preview theme={draft} />

      <div
        role="status"
        className={cn(
          'flex items-start gap-2 rounded-md px-3 py-2 text-[12px]',
          failing.length > 0 ? 'bg-warning-soft text-text' : 'bg-success-soft text-text',
        )}
      >
        {failing.length > 0 ? (
          <TriangleAlert
            size={14}
            strokeWidth={1.75}
            aria-hidden="true"
            className="mt-0.5 text-warning"
          />
        ) : (
          <Check size={14} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 text-success" />
        )}
        <span>
          {failing.length > 0
            ? t('theme_editor.contrast_fail', {
                pairs: failing
                  .map(
                    (check) =>
                      `${check.foreground} / ${check.background} ${check.ratio?.toFixed(1) ?? ''}:1`,
                  )
                  .join(', '),
              })
            : t('theme_editor.contrast_ok')}
        </span>
      </div>

      {GROUPS.map((group) => (
        <fieldset
          key={group.id}
          className="rounded-lg border border-border bg-bg-elevated px-4 py-3"
        >
          <legend className="px-1 text-[13px] text-text">
            {t(`theme_editor.groups.${group.id}` as 'theme_editor.groups.surfaces')}
          </legend>
          {TOKEN_KEYS.filter(group.prefix).map((token) => (
            <TokenField
              key={token}
              token={token}
              value={tokens[token]}
              onChange={(value) => {
                update({ ...draft, tokens: { ...tokens, [token]: value } });
              }}
            />
          ))}
        </fieldset>
      ))}
    </div>
  );
}

/** Settings → Внешний вид → Редактор тем (docs/03-design-system.md §3). */
export function ThemeEditorPage(): ReactElement {
  const { t } = useTranslation('settings');
  const themes = useAllThemes();
  const nameOf = useThemeName();
  const activeId = useSetting('appearance.theme_id');
  const [selectedId, setSelectedId] = useState<string>(activeId);
  const [confirmDelete, setConfirmDelete] = useState<ThemeDefinition | null>(null);
  const selected = themes.find((theme) => theme.id === selectedId) ?? themes[0];

  const fail = (context: string) => (error: unknown) => {
    logger.error(`${context} failed`, error);
    toast.error(t('theme_editor.failed'));
  };

  const makeCopy = (theme: ThemeDefinition): void => {
    duplicate(theme.id, t('theme_editor.copy_name', { name: nameOf(theme) }))
      .then((copy) => {
        setSelectedId(copy.id);
      })
      .catch(fail('duplicating the theme'));
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Link
          to="/settings"
          hash="appearance"
          className={buttonVariants({ variant: 'ghost', size: 'sm' })}
        >
          <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('theme_editor.back')}
        </Link>
        <h1 className="flex-1 text-[24px] text-text">{t('theme_editor.title')}</h1>
        <Button
          onClick={() => {
            importTheme()
              .then((result) => {
                if (!result) return;
                if (result.ok) {
                  setSelectedId(result.theme.id);
                  toast.success(t('theme_editor.imported', { name: result.theme.name }));
                } else {
                  toast.error(t('theme_editor.import_invalid'));
                }
              })
              .catch(fail('importing a theme'));
          }}
        >
          <Upload size={14} strokeWidth={1.75} aria-hidden="true" />
          {t('theme_editor.import')}
        </Button>
      </div>

      <div className="grid grid-cols-[220px_minmax(0,1fr)] gap-6">
        <ul aria-label={t('theme_editor.list')} className="flex flex-col gap-0.5 self-start">
          {themes.map((theme) => {
            const tokens = resolveThemeTokens(theme);
            const builtin = isBuiltinThemeId(theme.id);
            return (
              <li key={theme.id} className="group flex items-center gap-1">
                <button
                  type="button"
                  aria-current={theme.id === selected?.id ? 'true' : undefined}
                  onClick={() => {
                    setSelectedId(theme.id);
                  }}
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]',
                    theme.id === selected?.id
                      ? 'bg-bg-active text-text'
                      : 'text-text-muted hover:bg-bg-hover hover:text-text',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="flex size-5 shrink-0 items-center justify-center rounded border"
                    style={{ background: tokens.bg, borderColor: tokens.border }}
                  >
                    <span className="size-2 rounded-full" style={{ background: tokens.accent }} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{nameOf(theme)}</span>
                  {theme.id === activeId ? (
                    <Check size={12} strokeWidth={1.75} aria-label={t('theme_editor.in_use')} />
                  ) : null}
                </button>
                <IconButton
                  size="sm"
                  label={t('theme_editor.duplicate', { name: nameOf(theme) })}
                  icon={<Copy size={12} strokeWidth={1.75} />}
                  onClick={() => {
                    makeCopy(theme);
                  }}
                />
                <IconButton
                  size="sm"
                  label={t('theme_editor.export', { name: nameOf(theme) })}
                  icon={<Download size={12} strokeWidth={1.75} />}
                  onClick={() => {
                    exportTheme(theme.id)
                      .then((path) => {
                        if (path) toast.success(t('theme_editor.exported'), path);
                      })
                      .catch(fail('exporting the theme'));
                  }}
                />
                {builtin ? null : (
                  <IconButton
                    size="sm"
                    label={t('theme_editor.delete', { name: nameOf(theme) })}
                    icon={<Trash2 size={12} strokeWidth={1.75} />}
                    onClick={() => {
                      setConfirmDelete(theme);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>

        {selected ? (
          isBuiltinThemeId(selected.id) ? (
            <div className="flex flex-col gap-4">
              <Preview theme={selected} />
              <p className="text-[13px] text-text-muted">{t('theme_editor.builtin_hint')}</p>
              <div>
                <Button
                  variant="primary"
                  onClick={() => {
                    makeCopy(selected);
                  }}
                >
                  <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
                  {t('theme_editor.duplicate_to_edit')}
                </Button>
              </div>
            </div>
          ) : (
            <Editor key={selected.id} theme={selected} />
          )
        ) : null}
      </div>

      <Dialog
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
        title={t('theme_editor.delete_title')}
        description={
          confirmDelete ? t('theme_editor.delete_confirm', { name: confirmDelete.name }) : undefined
        }
        showTitle
      >
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setConfirmDelete(null);
            }}
          >
            {t('data.preview.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              const theme = confirmDelete;
              setConfirmDelete(null);
              if (!theme) return;
              deleteTheme(theme.id)
                .then(() => {
                  setSelectedId(activeId === theme.id ? 'graphite' : activeId);
                })
                .catch(fail('deleting the theme'));
            }}
          >
            {t('theme_editor.delete_button')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
