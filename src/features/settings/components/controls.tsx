/**
 * Generic settings rows for the common control kinds (a switch, a number, a time of day, a
 * segmented choice). Each row binds one setting key: value, live save, "reset to default".
 */
import type { ReactElement } from 'react';
import type { SettingKey, SettingValue } from '@/domain/settings/schema';
import { NativeSelect, TextInput } from '@/ui/Input';
import { SegmentedControl } from '@/ui/SegmentedControl';
import { Switch } from '@/ui/Switch';
import { useSettingBinding } from '../hooks';
import { reportFailure } from './reportFailure';
import { SettingRow } from './SettingRow';

type KeysOf<T> = { [K in SettingKey]: SettingValue<K> extends T ? K : never }[SettingKey];

interface RowText {
  label: string;
  description?: string;
  disabled?: boolean;
}

export function SwitchSetting({
  setting,
  label,
  description,
  disabled,
}: RowText & { setting: KeysOf<boolean> }): ReactElement {
  const binding = useSettingBinding(setting);
  return (
    <SettingRow
      label={label}
      description={description}
      canReset={!binding.isDefault}
      onReset={() => {
        binding.reset().catch(reportFailure(setting));
      }}
    >
      {(labelId) => (
        <Switch
          aria-labelledby={labelId}
          checked={binding.value}
          disabled={disabled}
          onCheckedChange={(next) => {
            binding.set(next).catch(reportFailure(setting));
          }}
        />
      )}
    </SettingRow>
  );
}

export function NumberSetting({
  setting,
  label,
  description,
  disabled,
  min,
  max,
  step = 1,
  suffix,
}: RowText & {
  setting: KeysOf<number>;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
}): ReactElement {
  const binding = useSettingBinding(setting);
  const value = binding.value;
  return (
    <SettingRow
      label={label}
      description={description}
      canReset={!binding.isDefault}
      onReset={() => {
        binding.reset().catch(reportFailure(setting));
      }}
    >
      {(labelId) => (
        <span className="flex items-center gap-2">
          <TextInput
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            aria-labelledby={labelId}
            key={value}
            defaultValue={value}
            onBlur={(event) => {
              const next = Number(event.target.value);
              const rounded = step >= 1 ? Math.round(next) : next;
              if (Number.isFinite(rounded) && rounded >= min && rounded <= max) {
                if (rounded !== value) {
                  binding.set(rounded).catch(reportFailure(setting));
                }
              } else {
                event.target.value = String(value);
              }
            }}
            className="tabular w-20 text-right"
          />
          {suffix ? <span className="text-[13px] text-text-muted">{suffix}</span> : null}
        </span>
      )}
    </SettingRow>
  );
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function TimeSetting({
  setting,
  label,
  description,
  disabled,
}: RowText & { setting: KeysOf<string> }): ReactElement {
  const binding = useSettingBinding(setting);
  const value = binding.value;
  return (
    <SettingRow
      label={label}
      description={description}
      canReset={!binding.isDefault}
      onReset={() => {
        binding.reset().catch(reportFailure(setting));
      }}
    >
      {(labelId) => (
        <TextInput
          type="time"
          aria-labelledby={labelId}
          disabled={disabled}
          key={value}
          defaultValue={value}
          onBlur={(event) => {
            const next = event.target.value;
            if (TIME.test(next)) {
              if (next !== value) {
                binding.set(next).catch(reportFailure(setting));
              }
            } else {
              event.target.value = value;
            }
          }}
          className="tabular w-28"
        />
      )}
    </SettingRow>
  );
}

export function ChoiceSetting<K extends KeysOf<string>>({
  setting,
  label,
  description,
  options,
  select,
}: RowText & {
  setting: K;
  options: readonly { value: SettingValue<K> & string; label: string }[];
  /** A drop-down instead of segments (for long lists). */
  select?: boolean;
}): ReactElement {
  const binding = useSettingBinding(setting);
  const value = binding.value;
  const set = (next: string): void => {
    (binding.set as (v: string) => Promise<void>)(next).catch(reportFailure(setting));
  };
  return (
    <SettingRow
      label={label}
      description={description}
      canReset={!binding.isDefault}
      onReset={() => {
        binding.reset().catch(reportFailure(setting));
      }}
    >
      {(labelId) =>
        select ? (
          <NativeSelect
            aria-labelledby={labelId}
            value={value}
            onChange={(event) => {
              set(event.target.value);
            }}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <SegmentedControl
            aria-label={label}
            value={value}
            onValueChange={set}
            options={options.map((option) => ({ value: option.value, label: option.label }))}
          />
        )
      }
    </SettingRow>
  );
}
