import { FilePlus2, LayoutTemplate, Sparkles } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { aiEntries } from '../../ai/entries';
import { SKILL_TEMPLATES, type SkillTemplate } from '@/domain/skills/templates';
import { Dialog } from '@/ui/Dialog';
import { setSetting } from '../../settings/actions';
import { skillActions } from '../actions';
import { SkillIcon } from '../SkillIcon';
import { useSkillsUi } from '../store';
import { useState } from 'react';

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** Template texts are keyed by template id / skill key, so the keys are built at run time. */
function templateTexts(t: Translate, template: SkillTemplate) {
  return {
    name: t(`templates.${template.id}.name`),
    description: t(`templates.${template.id}.description`),
    skillName: (key: string) => t(`templates.${template.id}.skills.${key}`),
  };
}

function Option({
  icon,
  title,
  hint,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  disabled?: boolean;
  onClick?: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-start gap-3 rounded-lg border border-border bg-bg-elevated p-3 text-left transition-colors enabled:hover:border-border-strong enabled:hover:bg-bg-hover disabled:opacity-55"
    >
      <span className="mt-0.5 shrink-0 text-accent">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[14px] text-text">{title}</span>
        <span className="block text-[12px] text-text-muted">{hint}</span>
      </span>
    </button>
  );
}

/** "New tree": empty, from a template, or (later) built by the AI. */
export function NewTreeDialog(): ReactElement {
  const { t } = useTranslation('skills');
  const open = useSkillsUi((state) => state.newTreeOpen);
  const setOpen = useSkillsUi((state) => state.setNewTreeOpen);
  const openTreeForm = useSkillsUi((state) => state.openTreeForm);
  const [step, setStep] = useState<'choose' | 'templates'>('choose');
  const [busy, setBusy] = useState(false);

  const close = (): void => {
    setOpen(false);
    setStep('choose');
  };

  const create = async (template: SkillTemplate): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const texts = templateTexts(t as unknown as Translate, template);
    const tree = await skillActions.createTreeFromTemplate(template.id, {
      treeName: texts.name,
      description: texts.description,
      skillName: texts.skillName,
    });
    setBusy(false);
    if (!tree) return;
    useSkillsUi.getState().select(null);
    close();
    await setSetting('skills.selected_tree', tree.id).catch(() => undefined);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title={t('new_tree.title')}
      description={step === 'choose' ? t('new_tree.hint') : t('new_tree.templates_hint')}
      showTitle
      className="max-h-[90vh] w-[520px] overflow-y-auto"
    >
      {step === 'choose' ? (
        <div className="flex flex-col gap-2">
          <Option
            icon={<FilePlus2 size={18} strokeWidth={1.75} />}
            title={t('new_tree.empty')}
            hint={t('new_tree.empty_hint')}
            onClick={() => {
              close();
              openTreeForm({ mode: 'create' });
            }}
          />
          <Option
            icon={<LayoutTemplate size={18} strokeWidth={1.75} />}
            title={t('new_tree.template')}
            hint={t('new_tree.template_hint')}
            onClick={() => {
              setStep('templates');
            }}
          />
          <Option
            icon={<Sparkles size={18} strokeWidth={1.75} />}
            title={t('new_tree.ai')}
            hint={t('new_tree.ai_hint')}
            onClick={() => {
              close();
              aiEntries.buildTree();
            }}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {SKILL_TEMPLATES.map((template) => {
              const texts = templateTexts(t as unknown as Translate, template);
              return (
                <li key={template.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      void create(template);
                    }}
                    className="flex h-full w-full items-start gap-3 rounded-lg border border-border bg-bg-elevated p-3 text-left transition-colors hover:border-border-strong hover:bg-bg-hover disabled:opacity-55"
                  >
                    <SkillIcon name={template.icon} color={template.color} size={32} />
                    <span className="min-w-0">
                      <span className="block text-[13px] text-text">{texts.name}</span>
                      <span className="block text-[12px] text-text-muted">
                        {t('new_tree.template_size', { count: template.skills.length })}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={() => {
              setStep('choose');
            }}
            className="mt-1 self-start text-[12px] text-text-muted hover:text-text hover:underline"
          >
            {t('new_tree.back')}
          </button>
        </div>
      )}
    </Dialog>
  );
}
