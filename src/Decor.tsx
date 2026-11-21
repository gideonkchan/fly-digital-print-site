/** Icons drawn in code, and photo slots. Colors follow the theme. */
import { createContext, useContext, type CSSProperties } from 'react';

/**
 * The page's relative path to the site root ("./" on the homepage, "../" one level down). Root-relative image paths
 * such as "/images/x.webp" resolve against it, so photos load at a subdomain root, under the builder preview's
 * /v/<token>/ prefix, and from a ZIP alike (issue #38). Absolute URLs are left alone.
 */
export const SiteRoot = createContext('./');
/** This page's photo descriptions in its own language, by subject (#313): a Chinese page reads its photos out in Chinese. */
export const PhotoAlts = createContext<Record<string, string>>({});
export const resolveSrc = (src: string, root: string) => (src.startsWith('/') && !src.startsWith('//') ? `${root}${src.slice(1)}` : src);
const PATHS: Record<string, string> = {
  arrow: 'M5 12h14M13 6l6 6-6 6',
  camera: 'M3 8h4l2-3h6l2 3h4v12H3zM12 17a3.5 3.5 0 100-7 3.500 3.500 0 000 7z',
  sun: 'M12 3v3M5.600 5.600l2.100 2.100M3 12h3M18 12h3M16.300 7.700l2.100-2.100M5 18h14M8 18a4 4 0 018 0',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  menu: 'M4 7h16M4 12h16M4 17h16',
  globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
  spark: 'M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z',
  bread: 'M6 10a3.5 3.5 0 01-1-6.8C6.200 2.700 8.500 2.500 12 2.500s5.800.2 7 .7A3.500 3.500 0 0118 10v9a2 2 0 01-2 2H8a2 2 0 01-2-2v-9zM10 8v5M14 8v5',
  cake: 'M4 21h16M5 21v-8a2 2 0 012-2h10a2 2 0 012 2v8M5 16c1.500 1.300 3 1.300 4.500 0s3-1.300 4.500 0 3.500 1.300 5 0M12 11V7M12 4v.01',
  cup: 'M4 9h13v6a5 5 0 01-5 5H9a5 5 0 01-5-5V9zM17 10h1.500a2.500 2.500 0 010 5H17M8 3v2.500M12.500 3v2.500',
  bowl: 'M3 11h18a9 9 0 01-6 8.500V21H9v-1.500A9 9 0 013 11zM8 7c0-1.500 1-1.500 1-3M12.500 7c0-1.500 1-1.500 1-3',
  chili: 'M15.500 6.500c2.500 1 3.500 3.500 2.500 6-1.500 4-6.500 7.500-13 8 3.500-2.500 5-5.500 5.500-9 .4-3 2.500-6 5-5zM15.500 6.500c0-2 1-3.500 3-4',
  flame: 'M12 3c1 3.500 5.500 5.500 5.500 11a5.500 5.500 0 01-11 0c0-2.500 1.200-4 2.500-5 .2 1.500 1 2.500 2 3 .5-3 0-6 1-9z',
  utensils: 'M7 3v7a2.500 2.500 0 002.500 2.500M4.500 3v7A2.500 2.500 0 007 12.500V21M9.500 3v7M17 21v-7h-3V8c0-2.800 1.300-5 3-5v18',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3.500 2',
  map: 'M12 21c4.500-4.500 7-8 7-11a7 7 0 10-14 0c0 3 2.500 6.500 7 11zM12 12.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z',
  phone: 'M5 3h4l1.500 5-2.500 1.500a12 12 0 006.500 6.500L16 13.500l5 1.500v4a2 2 0 01-2 2C10.700 21 3 13.300 3 5a2 2 0 012-2z',
  mail: 'M3 6h18v12H3zM3 7l9 6.500L21 7',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  book: 'M4 5c2.500-1.500 5.500-1.500 8 0 2.500-1.500 5.500-1.500 8 0v14c-2.500-1.500-5.500-1.500-8 0-2.500-1.500-5.500-1.500-8 0V5zM12 5v14',
  chat: 'M4 5h16v11H9.500L5 20v-4H4V5zM8 9h8M8 12.500h5',
  download: 'M12 4v11M7 10.500l5 5 5-5M5 19.500h14',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6.500 7-6.500s7 2.500 7 6.500M16 3.500a4 4 0 010 7M18 14.800c2.400.7 4 2.800 4 6.200',
  leaf: 'M20 4C10 4 4 9 4 15c0 2 .8 3.800 2 5 1.200-5.500 5-9 10-11-4 3-6.500 6.500-7.500 11.500 1 .3 2 .5 3 .5 6 0 8.500-7 8.500-17z',
  heart: 'M12 20.500C6 16 3 12.800 3 9a4.800 4.800 0 019-2.300A4.800 4.800 0 0121 9c0 3.800-3 7-9 11.500z',
  shield: 'M12 3l8 3v6c0 4.500-3.200 7.800-8 9-4.800-1.200-8-4.500-8-9V6l8-3zM8.500 12l2.500 2.500 4.500-5',
  chart: 'M4 20V4M4 20h16M8 16v-4M12.500 16V8M17 16v-6',
  dumbbell: 'M3 9.500v5M6 7v10M18 7v10M21 9.500v5M6 12h12',
  star: 'M12 3l2.800 5.800 6.200.9-4.500 4.400 1 6.300L12 17.500 6.500 20.400l1-6.300L3 9.700l6.200-.9L12 3z',
  home: 'M3 11l9-8 9 8M6 9.500V21h12V9.500M10 21v-6h4v6',
  scissors: 'M8.500 7a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0zM8.500 17a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0zM8 8.500L20 18M8 15.500L20 6',
  drop: 'M12 3s6 6.500 6 11a6 6 0 01-12 0c0-4.500 6-11 6-11z',
  wind: 'M3 9h11a3 3 0 10-3-3M3 15h15a3 3 0 11-3 3M3 12h7',
};

export const Icon = ({ name }: { name: string }) => (
  <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name] ?? PATHS.spark} />
  </svg>
);

/**
 * `focus`: where the subject is, in percent (flag photo_focus), so a crop to a strip or card keeps it in view.
 * `zoomAt`: the point a zoomed frame scales from, in percent of the frame (flag hero_side_frame); the page's own CSS
 * decides whether and how much to zoom.
 */
export type PhotoInput = string | { subject: string; alt?: string; src?: string; credit?: string; focus?: { x: number; y: number }; zoomAt?: { x: number; y: number } };

/** A real image when one has been supplied, otherwise a slot that says plainly what photo belongs there. */
export const Photo = ({ photo, n = 0, className = '', label = 'Photo', small, priority, pill }: { photo?: PhotoInput; n?: number; className?: string; label?: string; small?: boolean; priority?: boolean; pill?: 'end' }) => {
  const p = typeof photo === 'string' ? { subject: photo } : photo;
  const subject = p?.subject ?? '';
  const classes = `ph ph-${n % 4} ${className}`;
  const root = useContext(SiteRoot);
  const local = useContext(PhotoAlts)[subject];
  if (p?.src) {
    return (
      <div className={classes}>
        <img src={resolveSrc(p.src, root)} alt={local ?? p.alt ?? subject} loading={priority ? 'eager' : 'lazy'} decoding="async" style={p.focus ? { objectPosition: `${p.focus.x}% ${p.focus.y}%`, ...(p.zoomAt ? { '--zoom-at': `${p.zoomAt.x}% ${p.zoomAt.y}%` } : {}) } as CSSProperties : undefined} />
        {p.credit && <span className="ph-credit">{p.credit}</span>}
      </div>
    );
  }
  return (
    <div role="img" aria-label={`${label}: ${local ?? subject}`} className={classes}>
      <span className={`ph-pill${small ? ' ph-pill-small' : ''}${pill === 'end' ? ' ph-pill-end' : ''}`}>
        {!small && <Icon name="camera" />}{label}: {local ?? subject}
      </span>
    </div>
  );
};
