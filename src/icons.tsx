const s = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const svg = (p: React.ReactNode, filled = false) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" {...(filled ? { fill: "currentColor" } : s)}>
    {p}
  </svg>
);

export const I = {
  play: svg(<path d="M17.5 5.5v13L6.5 12z" />, true),
  pause: svg(<><rect x="6" y="5" width="4" height="14" rx="1.2" /><rect x="14" y="5" width="4" height="14" rx="1.2" /></>, true),
  heart: svg(<path d="M12 20.5s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3z" />),
  heartFill: svg(<path d="M12 20.5s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3z" />, true),
  bubble: svg(<><path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4A8 8 0 1 1 20 12z" /><path d="M9 10.5v3M12 9v6M15 10.5v3" /></>),
  save: svg(<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" />),
  saveFill: svg(<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z" />, true),
  share: svg(<><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>),
  more: svg(<><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></>, true),
  mic: svg(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>),
  home: svg(<path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5" />),
  explore: svg(<><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>),
  inbox: svg(<><path d="M4 5h16v11H9l-5 4z" /><path d="M9 9.5v2M12 8.5v4M15 9.5v2" /></>),
  me: svg(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>),
  close: svg(<path d="M6 6l12 12M18 6 6 18" />),
  back: svg(<path d="M9 5l7 7-7 7" />),
  send: svg(<path d="M20 4 3 11l7 2.5L12.5 21z" />),
  flag: svg(<path d="M5 21V4h11l-2 4 2 4H5" />),
  block: svg(<><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></>),
  trash: svg(<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />),
  search: svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>),
  bell: svg(<><path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" /><path d="M10 20a2 2 0 0 0 4 0" /></>),
  edit: svg(<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />),
  gear: svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 9.8 3.4V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1.3z" /></>),
  plus: svg(<path d="M12 5v14M5 12h14" />),
  bolt: svg(<path d="M13 3 5 13h6l-1 8 8-10h-6z" />, true),
  stop: svg(<rect x="6" y="6" width="12" height="12" rx="2.5" />, true),
  redo: svg(<><path d="M4 12a8 8 0 1 0 2.3-5.7" /><path d="M4 4v4h4" /></>),
  check: svg(<path d="m5 12.5 4.5 4.5L19 7" />),
  text: svg(<path d="M5 6h14M12 6v13M9 19h6" />),
};
