import * as RadixDialog from '@radix-ui/react-dialog';
import { Sparkles } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SyntheticEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { Density } from '@/domain/theme/resolve';
import { parseDailyNotesConfig, type DailyNotesConfig } from '@/domain/notes/daily';
import { getVaultRuntime } from '@/features/notes/runtime';
import { cn } from '@/lib/cn';
import { chooseFolder, isDesktopApp } from '@/services/platform';
import { Button } from '@/ui/Button';
import { Kbd } from '@/ui/Kbd';
import { TextInput } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { toast } from '@/ui/toast/toastStore';
import { goalActions } from '../../goals/actions';
import { setSettings } from '../../settings/actions';
import { ThemePicker } from '../../settings/components/ThemePicker';
import { useSettingBinding } from '../../settings/hooks';
import { chooseTheme } from '../../settings/themeActions';
import { OnboardingAiStep } from '../../ai/components/OnboardingAiStep';
import { aiEntries } from '../../ai/entries';
import { useAiConfigured } from '../../ai/hooks';
import { profileActions } from '../actions';
import { useProfile } from '../hooks';
import { useOnboardingUi } from '../onboardingStore';
import { AvatarEditor } from './AvatarEditor';

const STEPS = ['welcome', 'you', 'look', 'vault', 'ai', 'goal', 'done'] as const;
type Step = (typeof STEPS)[number];

const ACCENTS = ['#7C8CFF', '#22D3EE', '#34D399', '#F59E0B', '#F472B6', '#A78BFA'] as const;

function Dots({ index }: { index: number }): ReactElement {
  const { t } = useTranslation('profile');
  return (
    <div
      role="img"
      aria-label={t('onboarding.step', { current: index + 1, total: STEPS.length })}
      className="flex items-center gap-1.5"
    >
      {STEPS.map((step, i) => (
        <span
          key={step}
          className={cn(
            'size-1.5 rounded-full transition-colors',
            i === index ? 'bg-accent' : i < index ? 'bg-text-faint' : 'bg-border-strong',
          )}
        />
      ))}
    </div>
  );
}

function StepFrame({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <RadixDialog.Title className="text-[20px] text-text">{title}</RadixDialog.Title>
        {body ? (
          <RadixDialog.Description className="mt-1.5 text-[13px] text-text-muted">
            {body}
          </RadixDialog.Description>
        ) : (
          <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * First-launch wizard (docs/features/profile-and-onboarding.md "Onboarding wizard"). Every step
 * can be skipped, Enter moves on, and Esc means "Skip setup". Everything it changes is a normal
 * setting or profile field, so nothing is lost by skipping.
 */
export function OnboardingWizard(): ReactElement | null {
  const { t } = useTranslation(['profile', 'common', 'ai']);
  const profile = useProfile();
  const forced = useOnboardingUi((state) => state.forced);
  const closeForced = useOnboardingUi((state) => state.close);
  const navigate = useNavigate();
  const theme = useSettingBinding('appearance.theme_id');
  const accent = useSettingBinding('appearance.accent_override');
  const density = useSettingBinding('appearance.density');
  const vaultMode = useSettingBinding('vault.mode');
  const vaultPath = useSettingBinding('vault.path');
  const vaultFolder = useSettingBinding('vault.app_folder');

  const formRef = useRef<HTMLFormElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(0);
  const [name, setName] = useState('');
  const [nameLoaded, setNameLoaded] = useState(false);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalCreated, setGoalCreated] = useState(false);
  const aiConfigured = useAiConfigured() === true;
  const [pathDraft, setPathDraft] = useState('');
  const [folderDraft, setFolderDraft] = useState('');
  const [probeMessage, setProbeMessage] = useState<string | null>(null);
  const [dailyConfig, setDailyConfig] = useState<DailyNotesConfig>({});

  const due = profile !== undefined && !profile.onboardingCompleted;
  const open = due || forced;

  // Every step puts the keyboard where the next action is: its first field, or the main button.
  const focusAction = useCallback((): void => {
    const target =
      formRef.current?.querySelector<HTMLElement>('[data-autofocus]') ?? submitRef.current;
    target?.focus();
  }, []);
  useEffect(() => {
    if (open) focusAction();
  }, [open, index, focusAction]);

  if (!open) return null;

  // Seed the drafts once from the stored values (the wizard may be run again later).
  if (!nameLoaded && profile) {
    setNameLoaded(true);
    setName(profile.displayName);
    setPathDraft(vaultPath.value ?? '');
    setFolderDraft(vaultFolder.value);
  }

  /** Looks at the chosen folder: is it an Obsidian vault, and what are its Daily Notes settings? */
  const probeVault = async (folder: string): Promise<void> => {
    if (folder.trim() === '') {
      setProbeMessage(null);
      setDailyConfig({});
      return;
    }
    try {
      const info = await getVaultRuntime().fs.probe(folder.trim());
      const config = info.dailyNotesConfig ? parseDailyNotesConfig(info.dailyNotesConfig) : {};
      setDailyConfig(config);
      setProbeMessage(
        info.hasObsidian
          ? Object.keys(config).length > 0
            ? t('profile:onboarding.vault.found_daily')
            : t('profile:onboarding.vault.found_obsidian')
          : t('profile:onboarding.vault.found_folder'),
      );
    } catch {
      setDailyConfig({});
      setProbeMessage(t('profile:onboarding.vault.not_found'));
    }
  };

  const choosePath = async (): Promise<void> => {
    const picked = await chooseFolder();
    if (picked !== null) {
      setPathDraft(picked);
      await probeVault(picked);
    }
  };

  const step: Step = STEPS[index] ?? 'welcome';
  const last = index === STEPS.length - 1;

  const finish = (): void => {
    void profileActions.setOnboardingCompleted(true);
    closeForced();
    setIndex(0);
    setNameLoaded(false);
  };

  const saveStep = async (): Promise<void> => {
    if (step === 'you' && name.trim() !== (profile?.displayName ?? '')) {
      await profileActions.update({ displayName: name });
    }
    if (step === 'vault') {
      await setSettings({
        'vault.path':
          vaultMode.value === 'obsidian' && pathDraft.trim() !== '' ? pathDraft.trim() : null,
        ...(folderDraft.trim() !== '' ? { 'vault.app_folder': folderDraft.trim() } : {}),
        // The Daily Notes settings of the user's Obsidian, so both apps use the same files.
        ...(vaultMode.value === 'obsidian' && dailyConfig.folder
          ? { 'vault.daily_folder': dailyConfig.folder }
          : {}),
        ...(vaultMode.value === 'obsidian' && dailyConfig.format
          ? { 'vault.daily_format': dailyConfig.format }
          : {}),
        ...(vaultMode.value === 'obsidian' && dailyConfig.template
          ? { 'vault.daily_template': dailyConfig.template }
          : {}),
      });
    }
  };

  const next = async (): Promise<void> => {
    await saveStep();
    if (last) {
      finish();
      void navigate({ to: '/today' });
      return;
    }
    setIndex((value) => value + 1);
  };

  const createGoal = async (): Promise<void> => {
    if (goalTitle.trim() === '') return;
    const goal = await goalActions.create({ title: goalTitle.trim() });
    if (goal) {
      setGoalCreated(true);
      // The field is done: the next Enter moves on.
      submitRef.current?.focus();
      toast.success(t('profile:onboarding.goal.created', { title: goal.title }));
    }
  };

  const onSubmit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (step === 'goal' && goalTitle.trim() !== '' && !goalCreated) {
      void createGoal();
      return;
    }
    void next();
  };

  return (
    <RadixDialog.Root
      open
      onOpenChange={(value) => {
        if (!value) finish();
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="overlay-enter fixed inset-0 z-[80] bg-black/60 backdrop-blur-[6px]" />
        <RadixDialog.Content
          aria-label={t('profile:onboarding.label')}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            focusAction();
          }}
          className="page-enter fixed top-1/2 left-1/2 z-[81] w-[600px] max-w-[94vw] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-bg-overlay p-7 shadow-lg outline-none"
        >
          <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-6">
            {step === 'welcome' ? (
              <StepFrame
                title={t('profile:onboarding.welcome.title')}
                body={t('profile:onboarding.welcome.body')}
              />
            ) : null}

            {step === 'you' ? (
              <StepFrame
                title={t('profile:onboarding.you.title')}
                body={t('profile:onboarding.you.body')}
              >
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-text-muted">{t('profile:edit.name')}</span>
                  <TextInput
                    data-autofocus=""
                    value={name}
                    maxLength={60}
                    placeholder={t('profile:edit.name_placeholder')}
                    onChange={(event) => {
                      setName(event.target.value);
                    }}
                  />
                </label>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[12px] text-text-muted">
                    {t('profile:onboarding.you.avatar')}
                  </span>
                  <AvatarEditor compact />
                </div>
              </StepFrame>
            ) : null}

            {step === 'look' ? (
              <StepFrame
                title={t('profile:onboarding.look.title')}
                body={t('profile:onboarding.look.body')}
              >
                <div className="flex flex-col gap-1.5">
                  <span id="ob-theme" className="text-[12px] text-text-muted">
                    {t('profile:onboarding.look.theme')}
                  </span>
                  <ThemePicker
                    aria-labelledby="ob-theme"
                    selectedId={theme.value}
                    onSelect={(id) => {
                      void chooseTheme(id);
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-6">
                  <div className="flex flex-col gap-1.5">
                    <span id="ob-accent" className="text-[12px] text-text-muted">
                      {t('profile:onboarding.look.accent')}
                    </span>
                    <div role="radiogroup" aria-labelledby="ob-accent" className="flex gap-2">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={accent.value === null}
                        aria-label={t('profile:onboarding.look.accent_default')}
                        title={t('profile:onboarding.look.accent_default')}
                        onClick={() => {
                          void accent.set(null);
                        }}
                        className={cn(
                          'size-6 rounded-full border bg-bg-sunken',
                          accent.value === null
                            ? 'border-accent ring-1 ring-accent'
                            : 'border-border',
                        )}
                      />
                      {ACCENTS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          role="radio"
                          aria-checked={accent.value?.toLowerCase() === color.toLowerCase()}
                          aria-label={color}
                          onClick={() => {
                            void accent.set(color);
                          }}
                          style={{ background: color }}
                          className={cn(
                            'size-6 rounded-full border',
                            accent.value?.toLowerCase() === color.toLowerCase()
                              ? 'border-text ring-1 ring-text'
                              : 'border-transparent',
                          )}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12px] text-text-muted">
                      {t('profile:onboarding.look.density')}
                    </span>
                    <SegmentedControl<Density>
                      aria-label={t('profile:onboarding.look.density')}
                      value={density.value}
                      onValueChange={(value) => {
                        void density.set(value);
                      }}
                      options={[
                        { value: 'compact', label: t('profile:onboarding.look.density_compact') },
                        { value: 'default', label: t('profile:onboarding.look.density_default') },
                        {
                          value: 'comfortable',
                          label: t('profile:onboarding.look.density_comfortable'),
                        },
                      ]}
                    />
                  </div>
                </div>
              </StepFrame>
            ) : null}

            {step === 'vault' ? (
              <StepFrame
                title={t('profile:onboarding.vault.title')}
                body={t('profile:onboarding.vault.body')}
              >
                <div
                  role="radiogroup"
                  aria-label={t('profile:onboarding.vault.title')}
                  className="flex flex-col gap-2"
                >
                  {(['builtin', 'obsidian'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={vaultMode.value === mode}
                      onClick={() => {
                        void vaultMode.set(mode);
                      }}
                      className={cn(
                        'rounded-lg border bg-bg-elevated p-3 text-left',
                        vaultMode.value === mode
                          ? 'border-accent ring-1 ring-accent'
                          : 'border-border',
                      )}
                    >
                      <span className="block text-[13px] text-text">
                        {t(`profile:onboarding.vault.${mode}`)}
                      </span>
                      <span className="block text-[12px] text-text-muted">
                        {t(`profile:onboarding.vault.${mode}_hint`)}
                      </span>
                    </button>
                  ))}
                </div>
                {vaultMode.value === 'obsidian' ? (
                  <label className="flex flex-col gap-1">
                    <span className="text-[12px] text-text-muted">
                      {t('profile:onboarding.vault.path')}
                    </span>
                    <span className="flex gap-2">
                      <TextInput
                        value={pathDraft}
                        placeholder={t('profile:onboarding.vault.path_placeholder')}
                        onChange={(event) => {
                          setPathDraft(event.target.value);
                        }}
                        onBlur={() => {
                          void probeVault(pathDraft);
                        }}
                      />
                      {isDesktopApp() ? (
                        <Button
                          onClick={() => {
                            choosePath().catch(() => undefined);
                          }}
                        >
                          {t('profile:onboarding.vault.choose')}
                        </Button>
                      ) : null}
                    </span>
                    {probeMessage ? (
                      <span className="text-[12px] text-text-muted" role="status">
                        {probeMessage}
                      </span>
                    ) : null}
                  </label>
                ) : null}
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-text-muted">
                    {t('profile:onboarding.vault.folder')}
                  </span>
                  <TextInput
                    value={folderDraft}
                    onChange={(event) => {
                      setFolderDraft(event.target.value);
                    }}
                  />
                </label>
                <p className="text-[12px] text-text-faint">{t('profile:onboarding.vault.note')}</p>
              </StepFrame>
            ) : null}

            {step === 'ai' ? (
              <StepFrame
                title={t('profile:onboarding.ai.title')}
                body={t('profile:onboarding.ai.body')}
              >
                <OnboardingAiStep />
              </StepFrame>
            ) : null}

            {step === 'goal' ? (
              <StepFrame
                title={t('profile:onboarding.goal.title')}
                body={t('profile:onboarding.goal.body')}
              >
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-text-muted">
                    {t('profile:onboarding.goal.name')}
                  </span>
                  <TextInput
                    data-autofocus=""
                    value={goalTitle}
                    readOnly={goalCreated}
                    placeholder={t('profile:onboarding.goal.name_placeholder')}
                    onChange={(event) => {
                      setGoalTitle(event.target.value);
                    }}
                  />
                </label>
                {aiConfigured ? (
                  <div>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        finish();
                        aiEntries.newGoal();
                      }}
                    >
                      <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
                      {t('ai:onboarding.goals')}
                    </Button>
                  </div>
                ) : null}
                <div>
                  <Button
                    disabled={goalTitle.trim() === '' || goalCreated}
                    onClick={() => {
                      void createGoal();
                    }}
                  >
                    {t('profile:onboarding.goal.create')}
                  </Button>
                </div>
              </StepFrame>
            ) : null}

            {step === 'done' ? (
              <StepFrame
                title={t('profile:onboarding.done.title')}
                body={t('profile:onboarding.done.body')}
              >
                <ul className="flex flex-col gap-2 text-[13px] text-text">
                  {(
                    [
                      ['Ctrl+K', 'palette'],
                      ['N', 'quick_add'],
                      ['Ctrl+J', 'panel'],
                      ['Ctrl+Shift+Space', 'global'],
                    ] as const
                  ).map(([keys, action]) => (
                    <li key={action} className="flex items-center gap-3">
                      <Kbd>{keys}</Kbd>
                      <span className="text-text-muted">
                        {t(`profile:onboarding.done.hotkeys.${action}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              </StepFrame>
            ) : null}

            <div className="flex items-center justify-between gap-3">
              <Dots index={index} />
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={finish}>
                  {t('profile:onboarding.skip')}
                </Button>
                {index > 0 ? (
                  <Button
                    onClick={() => {
                      setIndex((value) => value - 1);
                    }}
                  >
                    {t('profile:onboarding.back')}
                  </Button>
                ) : null}
                <Button ref={submitRef} type="submit" variant="primary">
                  {step === 'welcome'
                    ? t('profile:onboarding.welcome.start')
                    : last
                      ? t('profile:onboarding.done.finish')
                      : step === 'ai' ||
                          (step === 'goal' && !goalCreated && goalTitle.trim() === '')
                        ? t('profile:onboarding.later')
                        : t('profile:onboarding.next')}
                </Button>
              </div>
            </div>
          </form>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
