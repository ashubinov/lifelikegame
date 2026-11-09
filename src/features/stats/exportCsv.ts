import { csvFileName, toCsv, type CsvTable } from '@/domain/stats/csv';
import type { DateRange } from '@/domain/stats/range';
import { getI18n } from '@/i18n';
import { logger } from '@/services/logger';
import { saveTextFile } from '@/services/platform';
import { toast } from '@/ui/toast/toastStore';
import { useSettingsStore } from '../settings/store';

/**
 * "Export CSV" of a chart: the data behind it, as text, saved wherever the user picks in the
 * system dialog. Cancelling does nothing; a failure shows an error toast.
 */
export async function exportCsv(table: CsvTable, range: DateRange): Promise<void> {
  const { t } = getI18n();
  try {
    const delimiter = useSettingsStore.getState().settings['stats.csv_delimiter'];
    const saved = await saveTextFile(
      csvFileName(table, range.from, range.to),
      toCsv(table, delimiter),
    );
    if (saved) toast.success(t('stats:export.saved'), saved);
  } catch (error) {
    logger.warn('csv export failed', error);
    toast.error(t('stats:export.failed'), error instanceof Error ? error.message : String(error));
  }
}
