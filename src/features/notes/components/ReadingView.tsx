import { createContext, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { toggleCheckboxLine } from '@/domain/notes/checkbox';
import { splitFrontmatter } from '@/domain/notes/frontmatter';
import { cn } from '@/lib/cn';
import type { NoteContext } from '../cm/context';
import {
  EMBED_SCHEME,
  remarkWikilinks,
  TAG_SCHEME,
  WIKILINK_SCHEME,
} from '../reading/remarkWikilinks';
import { openExternalUrl } from '../actions';

interface Props {
  text: string;
  context: NoteContext;
  onChange: (text: string) => void;
  onTag: (tag: string) => void;
}

/** Only these URL schemes survive; everything else (`javascript:`…) is dropped. */
function safeUrl(url: string): string {
  if (/^(wikilink|wikiembed|tag):/i.test(url)) return url;
  if (/^(https?:|mailto:|#|\/|\.)/i.test(url) || !/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  return '';
}

function EmbeddedImage({ name, context }: { name: string; context: NoteContext }): ReactElement {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    context
      .loadImage(name)
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [name, context]);
  if (src) return <img src={src} alt={name} className="max-w-full rounded-md" />;
  return <span className="text-text-faint">{name}</span>;
}

/** The (body-relative, 1-based) line of the list item being rendered. */
const ListLine = createContext(0);

function TaskCheckbox({
  checked,
  disabled,
  onToggle,
}: {
  checked: boolean;
  disabled: boolean;
  onToggle: (line: number) => void;
}): ReactElement {
  const line = useContext(ListLine);
  return (
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      className="mr-1.5 align-middle accent-(--accent)"
      onChange={() => {
        onToggle(line);
      }}
    />
  );
}

/**
 * Reading mode: Markdown rendered with GFM, wikilinks, embedded images, tags, syntax highlighting
 * and clickable checkboxes. Links to missing notes are dimmed; clicking one creates the note.
 */
export function ReadingView({ text, context, onChange, onTag }: Props): ReactElement {
  const split = useMemo(() => splitFrontmatter(text), [text]);
  const bodyOffset = useMemo(
    () => (split.bodyStart === 0 ? 0 : text.slice(0, split.bodyStart).split('\n').length - 1),
    [split, text],
  );

  const components = useMemo<Components>(
    () => ({
      a({ href = '', children }) {
        if (href.startsWith(WIKILINK_SCHEME)) {
          const target = decodeURIComponent(href.slice(WIKILINK_SCHEME.length));
          const missing = target !== '' && context.resolveLink(target) === 'missing';
          return (
            <a
              href="#"
              data-wikilink={target}
              onClick={(event) => {
                event.preventDefault();
                context.openLink(target, null);
              }}
              className={cn(
                'text-accent underline underline-offset-2',
                missing && 'text-text-muted decoration-dashed',
              )}
            >
              {children}
            </a>
          );
        }
        if (href.startsWith(TAG_SCHEME)) {
          const tag = decodeURIComponent(href.slice(TAG_SCHEME.length));
          return (
            <button
              type="button"
              onClick={() => {
                onTag(tag);
              }}
              className="rounded-full bg-accent-soft px-1.5 text-[0.92em] text-accent"
            >
              {children}
            </button>
          );
        }
        return (
          <a
            href={href}
            onClick={(event) => {
              event.preventDefault();
              if (/^https?:/i.test(href)) void openExternalUrl(href);
              else if (href !== '' && !href.startsWith('#'))
                context.openLink(decodeURI(href.replace(/\.md$/i, '')), null);
            }}
            className="text-accent underline underline-offset-2"
          >
            {children}
          </a>
        );
      },
      img({ src = '', alt }) {
        if (src.startsWith(EMBED_SCHEME)) {
          return (
            <EmbeddedImage
              name={decodeURIComponent(src.slice(EMBED_SCHEME.length))}
              context={context}
            />
          );
        }
        return <span className="text-text-faint">{alt ?? ''}</span>;
      },
      li({ node, className, children }) {
        // The synthesised checkbox has no position of its own: it takes its list item's line.
        return (
          <ListLine.Provider value={node?.position?.start.line ?? 0}>
            <li className={className}>{children}</li>
          </ListLine.Provider>
        );
      },
      input({ checked, type }) {
        if (type !== 'checkbox') return <input type={type} readOnly />;
        return (
          <TaskCheckbox
            checked={Boolean(checked)}
            disabled={context.readOnly}
            onToggle={(line) => {
              const next = toggleCheckboxLine(text, line - 1 + bodyOffset);
              if (next !== null) onChange(next);
            }}
          />
        );
      },
    }),
    [context, onChange, onTag, text, bodyOffset],
  );

  return (
    <article className="reading-prose mx-auto w-full max-w-[760px] px-3 pb-16">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkWikilinks]}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        urlTransform={safeUrl}
        components={components}
      >
        {split.body}
      </ReactMarkdown>
    </article>
  );
}
