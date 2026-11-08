import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { bus } from '@/services/bus';
import { useSetting } from '../../settings/hooks';
import { takeXpOrigin, type Point } from '../xpOrigin';

interface Float {
  id: number;
  amount: number;
  at: Point;
  /** Particle destinations relative to `at` (empty when particles are off). */
  dots: { dx: number; dy: number; delay: number }[];
}

const FLOAT_MS = 1100;

function barCenter(): Point | undefined {
  const bar = document.querySelector('[data-xp-bar]');
  if (!bar) return undefined;
  const rect = bar.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/**
 * The XP feedback layer: a small "+25 XP" that floats up from the checkbox, and (optionally) a
 * few dots that travel to the sidebar XP bar. It also announces every gain to screen readers,
 * whatever the celebration setting. Subscribes to the bus; actions never call it.
 */
export function XpEffects(): ReactElement {
  const { t } = useTranslation('gamification');
  const celebration = useSetting('appearance.celebration');
  const particles = useSetting('appearance.xp_particles');
  const [floats, setFloats] = useState<Float[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const counter = useRef(0);

  useEffect(() => {
    const offGained = bus.on('xp.gained', (event) => {
      setAnnouncement(t('xp_gained_sr', { amount: event.amount }));
      if (celebration === 'off') return;

      const target = barCenter();
      // Tasks record their checkbox under the task id; milestones under their own id.
      const origin = takeXpOrigin(event.taskId ?? event.sourceId) ??
        target ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      const count = celebration === 'full' ? 5 : 3;
      const dots =
        particles && target
          ? Array.from({ length: count }, (_, index) => ({
              dx: target.x - origin.x + (index - (count - 1) / 2) * 6,
              dy: target.y - origin.y + (index % 2 === 0 ? -4 : 4),
              delay: index * 70,
            }))
          : [];

      counter.current += 1;
      const id = counter.current;
      setFloats((list) => [...list, { id, amount: event.amount, at: origin, dots }]);
      setTimeout(() => {
        setFloats((list) => list.filter((item) => item.id !== id));
      }, FLOAT_MS + 600);
    });
    const offReverted = bus.on('xp.reverted', (event) => {
      setAnnouncement(t('xp_reverted_sr', { amount: Math.abs(event.amount) }));
    });
    return () => {
      offGained();
      offReverted();
    };
  }, [celebration, particles, t]);

  return (
    <>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[65]">
        {floats.map((item) => (
          <div key={item.id}>
            <span
              className="xp-float tabular absolute -translate-x-1/2 text-[13px] font-medium text-accent"
              style={{
                left: item.at.x,
                top: item.at.y - 10,
                textShadow: '0 0 12px var(--xp-glow)',
              }}
            >
              {t('xp_float', { amount: item.amount })}
            </span>
            {item.dots.map((dot, index) => (
              <span
                key={index}
                className="xp-dot absolute size-1 rounded-full bg-accent"
                style={
                  {
                    left: item.at.x,
                    top: item.at.y,
                    '--dx': `${String(dot.dx)}px`,
                    '--dy': `${String(dot.dy)}px`,
                    animationDelay: `${String(dot.delay)}ms`,
                    boxShadow: '0 0 6px var(--xp-glow)',
                  } as CSSProperties
                }
              />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
