// @vitest-environment jsdom
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '@/domain/settings/schema';
import { useSettingsStore } from '@/features/settings/store';
import { bus } from '@/services/bus';
import { applyTheme } from './applyTheme';
import { ThemeProvider } from './ThemeProvider';

const root = document.documentElement;
const cssVar = (name: string): string => root.style.getPropertyValue(name);
const patch = (
  values: Parameters<ReturnType<typeof useSettingsStore.getState>['patch']>[0],
): void => {
  act(() => {
    useSettingsStore.getState().patch(values);
  });
};

beforeEach(() => {
  useSettingsStore.getState().hydrate(defaultSettings());
});

afterEach(() => {
  bus.clear();
  root.removeAttribute('style');
  for (const attr of ['data-theme', 'data-mode', 'data-motion']) root.removeAttribute(attr);
});

describe('applyTheme', () => {
  it('writes variables and state attributes to the root element', () => {
    applyTheme(root, {
      variables: { '--bg': '#112233', '--accent': '#ff0000' },
      themeId: 'custom',
      mode: 'light',
      motion: 'reduced',
    });
    expect(cssVar('--bg')).toBe('#112233');
    expect(cssVar('--accent')).toBe('#ff0000');
    expect(root.dataset.theme).toBe('custom');
    expect(root.dataset.mode).toBe('light');
    expect(root.dataset.motion).toBe('reduced');
  });
});

describe('ThemeProvider', () => {
  it('applies the default theme (graphite, dark) on mount', () => {
    render(
      <ThemeProvider>
        <p>child</p>
      </ThemeProvider>,
    );
    expect(root.dataset.theme).toBe('graphite');
    expect(root.dataset.mode).toBe('dark');
    expect(cssVar('--bg')).toBe('#0E0F11');
    expect(cssVar('--bg-elevated')).toBe('#16181C');
    expect(cssVar('--accent')).toBe('#7C8CFF');
    expect(cssVar('--font-size-base')).toBe('14px');
    expect(cssVar('--space-unit')).toBe('4px');
  });

  it('renders its children', () => {
    const { getByText } = render(
      <ThemeProvider>
        <p>hello</p>
      </ThemeProvider>,
    );
    expect(getByText('hello')).toBeInTheDocument();
  });

  it('switches theme live when the settings change (no remount)', () => {
    render(<ThemeProvider>{null}</ThemeProvider>);
    patch({ 'appearance.theme_id': 'paper', 'appearance.mode': 'light' });
    expect(root.dataset.theme).toBe('paper');
    expect(root.dataset.mode).toBe('light');
    expect(cssVar('--bg')).toBe('#F6F2EA');
    expect(cssVar('--text')).toBe('#1F2430');

    patch({ 'appearance.theme_id': 'ember', 'appearance.mode': 'dark' });
    expect(root.dataset.theme).toBe('ember');
    expect(cssVar('--accent')).toBe('#F2A93B');
  });

  it('falls back to the default theme of the mode when theme and mode disagree', () => {
    render(<ThemeProvider>{null}</ThemeProvider>);
    patch({ 'appearance.theme_id': 'paper', 'appearance.mode': 'dark' });
    expect(root.dataset.theme).toBe('graphite');
  });

  it('applies appearance overrides: accent, font size, density and radius', () => {
    render(<ThemeProvider>{null}</ThemeProvider>);
    patch({
      'appearance.accent_override': '#ff8800',
      'appearance.font_size': 16,
      'appearance.density': 'compact',
      'appearance.radius_scale': 1.5,
    });
    expect(cssVar('--accent')).toBe('#FF8800');
    expect(cssVar('--ring')).toBe('#FF8800');
    expect(cssVar('--font-size-base')).toBe('16px');
    expect(cssVar('--space-unit')).toBe('3.5px');
    expect(cssVar('--radius-md')).toBe('15px');
  });

  it('removes motion when set to none', () => {
    render(<ThemeProvider>{null}</ThemeProvider>);
    patch({ 'appearance.motion': 'none' });
    expect(root.dataset.motion).toBe('none');
    expect(cssVar('--motion-base')).toBe('0ms');
    expect(cssVar('--motion-distance')).toBe('0px');
  });

  it('announces real theme changes on the bus, but not the initial apply', () => {
    const changed = vi.fn();
    bus.on('theme.changed', changed);
    render(<ThemeProvider>{null}</ThemeProvider>);
    expect(changed).not.toHaveBeenCalled();

    patch({ 'appearance.theme_id': 'midnight' });
    expect(changed).toHaveBeenCalledExactlyOnceWith({ type: 'theme.changed', themeId: 'midnight' });

    patch({ 'general.language': 'en' }); // unrelated change
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
