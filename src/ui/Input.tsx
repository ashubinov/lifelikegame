import {
  forwardRef,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

const fieldBase =
  'w-full rounded-md border border-border bg-bg-sunken px-2.5 text-[13px] text-text ' +
  'placeholder:text-text-faint transition-colors duration-(--motion-fast) ease-app ' +
  'hover:border-border-strong focus:border-accent focus:outline-none ' +
  'disabled:opacity-50 aria-invalid:border-danger';

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TextInput({ className, type = 'text', ...props }, ref) {
    return <input ref={ref} type={type} className={cn(fieldBase, 'h-8', className)} {...props} />;
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(fieldBase, 'min-h-20 resize-y py-1.5', className)}
      {...props}
    />
  );
});

/** A native `<select>` restyled with tokens (reliable keyboard behaviour for free). */
export const NativeSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function NativeSelect({ className, children, ...props }, ref) {
    return (
      <span className="relative inline-flex">
        <select
          ref={ref}
          className={cn(fieldBase, 'h-8 appearance-none pr-7', className)}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          size={14}
          strokeWidth={1.75}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-text-faint"
        />
      </span>
    );
  },
);
