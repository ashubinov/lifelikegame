/**
 * Entry of the global Quick Add window (`quick-add.html`). It never opens the database: the
 * theme, the language and "today" come from the main window, and the text goes back to it.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import '../styles/index.css';
import { DEFAULT_LANGUAGE, getI18n, initI18n } from '@/i18n';
import { installGlobalErrorLogging } from '@/services/logger';
import { QuickAddWindow } from './QuickAddWindow';

async function main(): Promise<void> {
  installGlobalErrorLogging();
  await initI18n(DEFAULT_LANGUAGE);
  const container = document.getElementById('root');
  if (!container) throw new Error('Missing #root element');
  createRoot(container).render(
    <StrictMode>
      <I18nextProvider i18n={getI18n()}>
        <QuickAddWindow />
      </I18nextProvider>
    </StrictMode>,
  );
}

void main();
