import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { getI18n } from '@/i18n';
import { ThemeProvider } from '@/ui/theme/ThemeProvider';
import { TooltipProvider } from '@/ui/Tooltip';
import { router } from './router';

export function App({ queryClient }: { queryClient: QueryClient }): ReactElement {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={getI18n()}>
        <ThemeProvider>
          <TooltipProvider>
            <RouterProvider router={router} />
          </TooltipProvider>
        </ThemeProvider>
      </I18nextProvider>
    </QueryClientProvider>
  );
}
