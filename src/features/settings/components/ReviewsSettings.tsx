import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { BUILTIN_QUESTIONS } from '@/domain/reviews/questions';
import { WEEKDAY_NAMES } from '@/domain/reviews/periods';
import { TextInput, Textarea } from '@/ui/Input';
import { useSettingBinding } from '../hooks';
import { ChoiceSetting, SwitchSetting, TimeSetting } from './controls';
import { reportFailure } from './reportFailure';
import { Section } from './Section';
import { SettingRow } from './SettingRow';

function QuestionsRow({
  setting,
  label,
  builtin,
}: {
  setting: 'reviews.daily_questions' | 'reviews.weekly_questions';
  label: string;
  builtin: readonly string[];
}): ReactElement {
  const { t } = useTranslation(['settings', 'journal']);
  const binding = useSettingBinding(setting);
  const translate = t as unknown as (key: string) => string;
  const placeholder = builtin.map((key) => translate(`journal:questions.${key}`)).join('\n');
  return (
    <SettingRow
      label={label}
      description={t('settings:reviews.questions_description')}
      canReset={!binding.isDefault}
      onReset={() => {
        binding.reset().catch(reportFailure(setting));
      }}
      stacked
    >
      {(labelId) => (
        <Textarea
          aria-labelledby={labelId}
          key={binding.value.join('\n')}
          defaultValue={binding.value.join('\n')}
          placeholder={placeholder}
          rows={4}
          onBlur={(event) => {
            const lines = event.target.value
              .split('\n')
              .map((line) => line.trim())
              .filter((line) => line.length > 0)
              .slice(0, 12);
            if (lines.join('\n') !== binding.value.join('\n')) {
              binding.set(lines).catch(reportFailure(setting));
            }
          }}
        />
      )}
    </SettingRow>
  );
}

/** Settings → Итоги (docs/features/settings.md "Reviews"). */
export function ReviewsSettings(): ReactElement {
  const { t } = useTranslation(['settings', 'journal']);
  const heading = useSettingBinding('reviews.daily_heading');
  return (
    <Section title={t('settings:sections.reviews')}>
      <TimeSetting
        setting="reviews.daily_time"
        label={t('settings:reviews.daily_time.label')}
        description={t('settings:reviews.daily_time.description')}
      />
      <ChoiceSetting
        setting="reviews.weekly_day"
        label={t('settings:reviews.weekly_day')}
        select
        options={WEEKDAY_NAMES.map((value) => ({ value, label: t(`settings:weekdays.${value}`) }))}
      />
      <QuestionsRow
        setting="reviews.daily_questions"
        label={t('settings:reviews.daily_questions')}
        builtin={BUILTIN_QUESTIONS.daily}
      />
      <QuestionsRow
        setting="reviews.weekly_questions"
        label={t('settings:reviews.weekly_questions')}
        builtin={BUILTIN_QUESTIONS.weekly}
      />
      <SettingRow
        label={t('settings:reviews.heading.label')}
        description={t('settings:reviews.heading.description')}
        canReset={!heading.isDefault}
        onReset={() => {
          heading.reset().catch(reportFailure('reviews.daily_heading'));
        }}
      >
        {(labelId) => (
          <TextInput
            aria-labelledby={labelId}
            key={heading.value}
            defaultValue={heading.value}
            placeholder={t('journal:markdown.heading_daily')}
            maxLength={80}
            className="w-56"
            onBlur={(event) => {
              const value = event.target.value.trim();
              if (value !== heading.value)
                heading.set(value).catch(reportFailure('reviews.daily_heading'));
            }}
          />
        )}
      </SettingRow>
      <SwitchSetting
        setting="reviews.ai_summary"
        label={t('settings:reviews.ai_summary.label')}
        description={t('settings:reviews.ai_summary.description')}
      />
    </Section>
  );
}
