import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import './styles/index.css';
import { App } from '@/app/App';
import { ErrorFallback } from '@/app/ErrorFallback';
import { bootstrap } from '@/app/bootstrap';
import { getI18n } from '@/i18n';
import { logger } from '@/services/logger';
import { windowService } from '@/services/window';

/** The window starts hidden; reveal it once the first frame has actually been painted. */
function revealWindowAfterFirstPaint(): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      void windowService.appReady();
    });
  });
}

async function main(): Promise<void> {
  const container = document.getElementById('root');
  if (!container) throw new Error('Missing #root element');
  const root = createRoot(container);

  try {
    const { queryClient } = await bootstrap();
    root.render(
      <StrictMode>
        <App queryClient={queryClient} />
      </StrictMode>,
    );
  } catch (error) {
    logger.error('fatal: start-up failed', error);
    // i18n is initialised first in `bootstrap`, so the message is translated when possible.
    let content = <ErrorFallback error={error} fatal />;
    try {
      content = <I18nextProvider i18n={getI18n()}>{content}</I18nextProvider>;
    } catch {
      // i18n itself failed: show the fallback untranslated rather than nothing.
    }
    root.render(content);
  }
  revealWindowAfterFirstPaint();
}

void main();
