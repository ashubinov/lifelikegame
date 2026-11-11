import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { TrashItem } from '@/db/repositories/dataRepo';
import { BACKUPS_ROOT, TRASH_ROOT } from '@/services/queryInvalidation';
import { dataFiles, type BackupEntry, type DataPaths } from '@/services/dataFiles';
import { listTrash } from './service';

export function useTrash(): UseQueryResult<TrashItem[]> {
  return useQuery({ queryKey: [TRASH_ROOT], queryFn: listTrash, staleTime: 0 });
}

export function useBackups(folder: string | null): UseQueryResult<BackupEntry[]> {
  return useQuery({
    queryKey: [BACKUPS_ROOT, folder],
    queryFn: () => dataFiles.listBackups(folder),
    enabled: dataFiles.available(),
    staleTime: 0,
  });
}

export function useDataPaths(folder: string | null): UseQueryResult<DataPaths> {
  return useQuery({
    queryKey: [BACKUPS_ROOT, 'paths', folder],
    queryFn: () => dataFiles.paths(folder),
    enabled: dataFiles.available(),
  });
}

/** Refreshes the trash and backup lists after an action on this page. */
export function useRefreshData(): () => void {
  const client = useQueryClient();
  return useCallback(() => {
    void client.invalidateQueries({ queryKey: [TRASH_ROOT] });
    void client.invalidateQueries({ queryKey: [BACKUPS_ROOT] });
  }, [client]);
}
