import { useNavigate } from '@tanstack/react-router';
import { useEffect, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { bus } from '@/services/bus';
import { toast } from '@/ui/toast/toastStore';
import { setSetting } from '../settings/actions';
import { useSettingsStore } from '../settings/store';
import { notesActions } from './actions';
import { useNotesUi } from './store';

/**
 * Calm notices about the vault: a mirror note edited outside the app (once, explaining which
 * fields are editable) and a mirror that had to be recreated.
 */
export function NotesEffects(): ReactElement | null {
  const { t } = useTranslation('notes');
  const navigate = useNavigate();
  const request = useNotesUi((state) => state.openRequest);

  // Goal pages, skill panels and the like ask to open a note; this runs inside the router.
  useEffect(() => {
    if (!request) return;
    useNotesUi.getState().clearOpenRequest();
    void navigate({ to: '/notes' }).then(() => notesActions.open(request.path));
  }, [request, navigate]);

  useEffect(() => {
    const offs = [
      bus.on('mirror.notice', () => {
        if (useSettingsStore.getState().settings['notes.mirror_notice_shown']) return;
        void setSetting('notes.mirror_notice_shown', true);
        toast.show({
          kind: 'info',
          title: t('effects.mirror_notice_title'),
          description: t('effects.mirror_notice_body'),
          duration: 12000,
        });
      }),
      bus.on('mirror.recreated', () => {
        toast.show({ kind: 'info', title: t('effects.mirror_recreated') });
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [t]);

  return null;
}
