import { Copy, RefreshCw, Shuffle } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { AiMessageRecord } from '@/domain/ai/types';
import { cn } from '@/lib/cn';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { toast } from '@/ui/toast/toastStore';
import { useProviders } from '../hooks';
import { Markdown } from './Markdown';

export function UserBubble({ message }: { message: AiMessageRecord }): ReactElement {
  return (
    <div className="flex justify-end">
      <div className="max-w-[88%] rounded-lg rounded-br-sm bg-accent-soft px-3 py-2 text-[13px] leading-relaxed break-words whitespace-pre-wrap text-text">
        {message.content}
      </div>
    </div>
  );
}

interface AssistantBubbleProps {
  text: string;
  /** The stored message (absent while the answer is still streaming). */
  message?: AiMessageRecord | undefined;
  streaming?: boolean;
  providerLabel?: string | undefined;
  /** The newest answer can be regenerated through another provider. */
  canRegenerate?: boolean;
  onRegenerate?: (providerId?: string) => void;
}

/** An answer of the assistant: Markdown, a muted provider/model footer, small actions. */
export function AssistantBubble({
  text,
  message,
  streaming,
  providerLabel,
  canRegenerate,
  onRegenerate,
}: AssistantBubbleProps): ReactElement {
  const { t } = useTranslation('ai');
  const providers = useProviders();
  const [copied, setCopied] = useState(false);

  const stored = providers?.find((provider) => provider.id === message?.providerId);
  const footer =
    providerLabel ??
    (message?.model ? `${stored?.name ?? t('message.unknown_provider')} · ${message.model}` : null);

  const copy = (): void => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => {
          setCopied(false);
        }, 1500);
      })
      .catch(() => {
        toast.error(t('message.copy_failed'));
      });
  };

  return (
    <div className="group">
      <Markdown text={text} />
      {streaming ? (
        <span
          className="mt-1 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-accent/70"
          aria-hidden="true"
        />
      ) : null}
      {!streaming ? (
        <div className={cn('mt-1 flex items-center gap-1 text-[11px] text-text-faint')}>
          {footer ? <span className="truncate">{footer}</span> : null}
          <span className="ml-auto flex items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            <IconButton
              size="sm"
              label={copied ? t('message.copied') : t('message.copy')}
              onClick={copy}
              icon={<Copy size={12} strokeWidth={1.75} />}
            />
            {canRegenerate && onRegenerate ? (
              <>
                <IconButton
                  size="sm"
                  label={t('message.regenerate')}
                  onClick={() => {
                    onRegenerate();
                  }}
                  icon={<RefreshCw size={12} strokeWidth={1.75} />}
                />
                {providers && providers.filter((provider) => provider.enabled).length > 1 ? (
                  <MenuRoot>
                    <MenuTrigger asChild>
                      <IconButton
                        size="sm"
                        label={t('message.another_provider')}
                        icon={<Shuffle size={12} strokeWidth={1.75} />}
                      />
                    </MenuTrigger>
                    <MenuContent>
                      {providers
                        .filter((provider) => provider.enabled)
                        .map((provider) => (
                          <MenuItem
                            key={provider.id}
                            onSelect={() => {
                              onRegenerate(provider.id);
                            }}
                          >
                            {provider.name}
                          </MenuItem>
                        ))}
                    </MenuContent>
                  </MenuRoot>
                ) : null}
              </>
            ) : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}
