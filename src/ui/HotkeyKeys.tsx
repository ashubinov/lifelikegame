import { Fragment, type ReactElement } from 'react';
import { chordLabels, splitSequence } from '@/domain/hotkeyCatalog';
import { Kbd } from './Kbd';

/** A combo or sequence as key chips: `Ctrl` `K`, or `G` then `T`. */
export function HotkeyKeys({
  combo,
  thenLabel,
}: {
  combo: string;
  thenLabel: string;
}): ReactElement | null {
  if (!combo) return null;
  let chords: string[][];
  try {
    chords = splitSequence(combo).map((chord) => chordLabels(chord));
  } catch {
    return <Kbd>{combo}</Kbd>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {chords.map((keys, index) => (
        <Fragment key={index}>
          {index > 0 ? <span className="text-[11px] text-text-faint">{thenLabel}</span> : null}
          <span className="inline-flex gap-0.5">
            {keys.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
