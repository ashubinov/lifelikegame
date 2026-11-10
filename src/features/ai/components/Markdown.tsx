import { memo, type ReactElement } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { openExternalUrl } from '../../notes/actions';

/** Links open in the system browser; a plain `<a>` would navigate the app's window away. */
const components: Components = {
  a: ({ href, children }) => (
    <a
      href={href}
      className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
      onClick={(event) => {
        event.preventDefault();
        if (href) void openExternalUrl(href);
      }}
    >
      {children}
    </a>
  ),
  p: ({ children }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-1.5 list-disc space-y-0.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-1.5 list-decimal space-y-0.5 pl-5">{children}</ol>,
  h1: ({ children }) => <h3 className="mt-3 mb-1 text-[15px] text-text">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-3 mb-1 text-[14px] text-text">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-2 mb-1 text-[13px] text-text">{children}</h4>,
  code: ({ children, className }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded bg-bg-hover px-1 py-px font-mono text-[12px]">{children}</code>
    ),
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-md bg-bg-sunken p-2.5 font-mono text-[12px]">
      {children}
    </pre>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full border-collapse text-[12px]">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-border px-2 py-1 text-left font-medium">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-border/60 px-2 py-1">{children}</td>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-border-strong pl-3 text-text-muted">
      {children}
    </blockquote>
  ),
};

/** Chat-sized Markdown (GFM) without raw HTML. */
export const Markdown = memo(function Markdown({ text }: { text: string }): ReactElement {
  return (
    <div className="text-[13px] leading-relaxed break-words text-text">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
