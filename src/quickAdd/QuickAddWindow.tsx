import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Check, CornerDownLeft, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { parseQuickAdd } from '@/domain/parse/quickAdd';
import type { LogicalDate, WeekStart } from '@/domain/time';
import { setLanguage } from '@/i18n';
import { Chip } from '@/ui/Chip';
import { Kbd } from '@/ui/Kbd';

interface InitPayload {
  style: string;
  className: string;
  dataset: Record<string, string>;
  language: 'ru' | 'en';
  today: LogicalDate;
  weekStart: WeekStart;
}

interface ResultPayload {
  requestId: string;
  ok: boolean;
  title: string | null;
}

/** Copies the main window's theme (CSS variables and attributes) onto this page. */
function applyTheme(payload: InitPayload): void {
  const root = document.documentElement;
  root.style.cssText = payload.style;
  root.className = payload.className;
  for (const [key, value] of Object.entries(payload.dataset)) root.dataset[key] = value;
}

function hide(): void {
  void getCurrentWindow().hide();
}

/**
 * The global Quick Add window (Ctrl+Shift+Space from any program): one line with the same
 * natural-language parser as the task lists. The main window owns the database, so Enter sends
 * the text there and closes on success; Esc (or leaving the window) just hides it.
 */
export function QuickAddWindow(): ReactElement {
  const { t } = useTranslation(['tasks', 'shell']);
  const [init, setInit] = useState<InitPayload | null>(null);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'failed'>('idle');
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<string | null>(null);

  useEffect(() => {
    const offs = [
      listen<InitPayload>('quick-add:init', (event) => {
        applyTheme(event.payload);
        void setLanguage(event.payload.language);
        setInit(event.payload);
      }),
      listen<ResultPayload>('quick-add:result', (event) => {
        if (event.payload.requestId !== pending.current) return;
        pending.current = null;
        if (event.payload.ok) {
          setState('done');
          setText('');
          setTimeout(() => {
            setState('idle');
            hide();
          }, 450);
        } else setState('failed');
      }),
    ];
    const hello = (): void => {
      void emitTo('main', 'quick-add:hello');
      input.current?.focus();
      input.current?.select();
    };
    hello();
    const onFocus = (): void => {
      hello();
    };
    const onBlur = (): void => {
      if (pending.current === null) hide();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      for (const off of offs)
        void off.then((fn) => {
          fn();
        });
    };
  }, []);

  const parsed = useMemo(
    () =>
      init
        ? parseQuickAdd(text, {
            today: init.today,
            weekStart: init.weekStart,
            links: { goals: true, skills: true },
          })
        : null,
    [text, init],
  );

  const submit = (): void => {
    if (!text.trim() || pending.current !== null) return;
    const requestId = `${String(Date.now())}-${String(Math.random()).slice(2, 8)}`;
    pending.current = requestId;
    setState('sending');
    void emitTo('main', 'quick-add:submit', { text, requestId });
  };

  return (
    <div className="flex h-full flex-col justify-center gap-2 border border-border-strong bg-bg-overlay px-4 py-3 text-text">
      <div className="flex items-center gap-2">
        {state === 'done' ? (
          <Check size={16} strokeWidth={1.75} className="text-success" aria-hidden="true" />
        ) : (
          <Plus size={16} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
        )}
        <input
          ref={input}
          autoFocus
          value={text}
          aria-label={t('shell:quick_add_window.label')}
          placeholder={t('shell:quick_add_window.placeholder')}
          onChange={(event) => {
            setText(event.target.value);
            if (state === 'failed') setState('idle');
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              hide();
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-text placeholder:text-text-faint focus:outline-none"
        />
        <span className="flex items-center gap-1 text-[11px] text-text-faint">
          <Kbd>
            <CornerDownLeft size={11} strokeWidth={1.75} aria-hidden="true" />
          </Kbd>
          <Kbd>Esc</Kbd>
        </span>
      </div>
      <div className="flex min-h-6 flex-wrap items-center gap-1.5 pl-6 text-[12px]">
        {state === 'failed' ? (
          <span className="text-danger">{t('shell:quick_add_window.failed')}</span>
        ) : state === 'done' ? (
          <span className="text-success">{t('shell:quick_add_window.added')}</span>
        ) : parsed && parsed.tokens.length > 0 ? (
          parsed.tokens.map((token, index) => (
            <Chip key={`${token.raw}-${String(index)}`} tone="accent" className="h-5 text-[11px]">
              {token.raw}
            </Chip>
          ))
        ) : (
          <span className="text-text-faint">{t('shell:quick_add_window.hint')}</span>
        )}
      </div>
    </div>
  );
}
