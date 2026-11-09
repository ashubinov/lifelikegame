// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BUILTIN_THEMES } from '@/domain/theme/builtin';
import { createI18n } from '@/i18n';
import { ThemePicker } from './ThemePicker';

let i18n: Awaited<ReturnType<typeof createI18n>>;

beforeAll(async () => {
  i18n = await createI18n('ru', { react: true });
});

function Harness({
  initial = 'graphite',
  onSelect,
}: {
  initial?: string;
  onSelect?: (id: string) => void;
}): ReactElement {
  const [selected, setSelected] = useState(initial);
  // The picker reads the cosmetics catalogue (level-locked themes); without a database the
  // query fails quietly and every theme stays selectable.
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <span id="label">Тема</span>
        <ThemePicker
          aria-labelledby="label"
          selectedId={selected}
          onSelect={(id) => {
            setSelected(id);
            onSelect?.(id);
          }}
        />
      </I18nextProvider>
    </QueryClientProvider>
  );
}

describe('ThemePicker', () => {
  it('shows a radio for every built-in theme with its localized name', () => {
    render(<Harness />);
    expect(screen.getAllByRole('radio')).toHaveLength(BUILTIN_THEMES.length);
    expect(screen.getByRole('radio', { name: /Графит/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Высокий контраст/ })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Тема' })).toBeInTheDocument();
  });

  it('marks only the selected theme as checked and tabbable', () => {
    render(<Harness initial="paper" />);
    const radios = screen.getAllByRole('radio');
    const checked = radios.filter((r) => r.getAttribute('aria-checked') === 'true');
    expect(checked).toHaveLength(1);
    expect(checked[0]).toHaveAccessibleName(/Бумага/);
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual(checked);
  });

  it('selects a theme on click', () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('radio', { name: /Лес/ }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('forest');
    expect(screen.getByRole('radio', { name: /Лес/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('moves selection and focus with the arrow keys, wrapping around', () => {
    const onSelect = vi.fn();
    render(<Harness initial="graphite" onSelect={onSelect} />);
    const group = screen.getByRole('radiogroup');

    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith('midnight');
    expect(screen.getByRole('radio', { name: /Полночь/ })).toHaveFocus();

    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith('graphite');

    fireEvent.keyDown(group, { key: 'ArrowLeft' }); // wraps to the last theme
    expect(onSelect).toHaveBeenLastCalledWith('high-contrast');
    fireEvent.keyDown(group, { key: 'ArrowRight' }); // and back to the first
    expect(onSelect).toHaveBeenLastCalledWith('graphite');
  });

  it('ignores other keys', () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'a' });
    expect(onSelect).not.toHaveBeenCalled();
  });
});
