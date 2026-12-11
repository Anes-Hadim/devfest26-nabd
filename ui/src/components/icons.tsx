import type { SVGProps } from "react";

/** A small hand-drawn icon set on a 20px grid, 1.6 stroke: drawn for this UI, no icon font to download. */
type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, ...rest }: P) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconTodo = (p: P) => (
  <Svg {...p}>
    <rect x="3.5" y="3" width="13" height="14.5" rx="2" />
    <path d="m6.8 8 1.4 1.4L10.8 6.8M6.8 13.2h6.4M12.4 8.2h1.2" />
  </Svg>
);
export const IconPatients = (p: P) => (
  <Svg {...p}>
    <circle cx="8" cy="7" r="3" />
    <path d="M2.8 16.5c.6-2.7 2.7-4.3 5.2-4.3s4.6 1.6 5.2 4.3M13.2 4.3a3 3 0 0 1 0 5.4M15.2 12.6c1 .7 1.7 2 2 3.9" />
  </Svg>
);
export const IconBed = (p: P) => (
  <Svg {...p}>
    <path d="M2.5 5v11M2.5 12.5h15V16M17.5 12.5V10a2 2 0 0 0-2-2H9v4.5" />
    <circle cx="5.6" cy="9.6" r="1.6" />
  </Svg>
);
export const IconNetwork = (p: P) => (
  <Svg {...p}>
    <circle cx="10" cy="4.5" r="2" />
    <circle cx="4" cy="15" r="2" />
    <circle cx="16" cy="15" r="2" />
    <path d="M9 6.3 5 13.2M11 6.3l4 6.9M6 15h8" />
  </Svg>
);
export const IconLog = (p: P) => (
  <Svg {...p}>
    <path d="M6 3.5h8.5a1.5 1.5 0 0 1 1.5 1.5v10.5a1.5 1.5 0 0 1-1.5 1.5H6" />
    <path d="M6 3.5A1.5 1.5 0 0 0 4.5 5v10.5A1.5 1.5 0 0 0 6 17M8.5 7.5h5M8.5 10.5h5M8.5 13.5h3" />
  </Svg>
);
export const IconReport = (p: P) => (
  <Svg {...p}>
    <path d="M3.5 16.5h13M5.5 13.5V9M9 13.5V5M12.5 13.5v-6M16 13.5V10" />
  </Svg>
);
export const IconPlus = (p: P) => (
  <Svg {...p}>
    <path d="M10 4.5v11M4.5 10h11" />
  </Svg>
);
export const IconSearch = (p: P) => (
  <Svg {...p}>
    <circle cx="9" cy="9" r="5" />
    <path d="m16 16-3.4-3.4" />
  </Svg>
);
export const IconChevron = (p: P) => (
  <Svg {...p}>
    <path d="m8 5 5 5-5 5" />
  </Svg>
);
export const IconBack = (p: P) => (
  <Svg {...p}>
    <path d="m12 5-5 5 5 5" />
  </Svg>
);
export const IconClose = (p: P) => (
  <Svg {...p}>
    <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />
  </Svg>
);
export const IconLogout = (p: P) => (
  <Svg {...p}>
    <path d="M8 16.5H5a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 5 3.5h3M12.5 13.5 16 10l-3.5-3.5M16 10H8" />
  </Svg>
);
export const IconGlobe = (p: P) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="6.5" />
    <path d="M3.5 10h13M10 3.5c1.8 1.8 2.6 4 2.6 6.5s-.8 4.7-2.6 6.5c-1.8-1.8-2.6-4-2.6-6.5s.8-4.7 2.6-6.5Z" />
  </Svg>
);
export const IconClock = (p: P) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="6.5" />
    <path d="M10 6.5V10l2.3 1.6" />
  </Svg>
);
export const IconAlert = (p: P) => (
  <Svg {...p}>
    <path d="M10 3.2 17.2 16H2.8L10 3.2Z" />
    <path d="M10 8.3v3.3M10 13.9v.1" />
  </Svg>
);
export const IconCheck = (p: P) => (
  <Svg {...p}>
    <path d="m4.5 10.5 3.5 3.5 7.5-8" />
  </Svg>
);
export const IconHistory = (p: P) => (
  <Svg {...p}>
    <path d="M3.5 10a6.5 6.5 0 1 0 1.9-4.6L3.5 7.3" />
    <path d="M3.5 3.8v3.5H7M10 7v3.2l2.2 1.4" />
  </Svg>
);
export const IconShield = (p: P) => (
  <Svg {...p}>
    <path d="M10 2.8 16 5v4.6c0 3.6-2.5 6.3-6 7.6-3.5-1.3-6-4-6-7.6V5l6-2.2Z" />
    <path d="m7.4 10 1.8 1.8 3.4-3.6" />
  </Svg>
);
export const IconPulse = (p: P) => (
  <Svg {...p}>
    <path d="M2.5 10.5h3.2l1.8-4.5 3 8.5 2-5.5 1.2 1.5h3.8" />
  </Svg>
);

export const IconShare = (p: P) => (
  <Svg {...p}>
    <path d="M3 6.5h11.5M11.5 3.5l3 3-3 3M17 13.5H5.5M8.5 10.5l-3 3 3 3" />
  </Svg>
);

export const IconHelp = (p: P) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="7.25" />
    <path d="M7.9 7.8a2.2 2.2 0 0 1 4.25.75c0 1.45-2.15 1.9-2.15 3.2M10 14.4v.1" />
  </Svg>
);

export const IconPlay = (p: P) => (
  <Svg {...p}>
    <rect x="2.75" y="3.75" width="14.5" height="10.5" rx="1.5" />
    <path d="M8.5 6.75v4.5l3.75-2.25zM6.5 17h7" />
  </Svg>
);

/** Two lines that meet: two versions waiting for one decision. */
export const IconMerge = (p: P) => (
  <Svg {...p}>
    <path d="M5 3v4.5c0 2 1.2 3 3 3.8L10 12v5M15 3v4.5c0 2-1.2 3-3 3.8" />
    <circle cx="5" cy="3" r="0.6" />
    <circle cx="15" cy="3" r="0.6" />
  </Svg>
);

/** Buildings of the network: hospitals and partners. */
export const IconBuildings = (p: P) => (
  <Svg {...p}>
    <path d="M2.75 17h14.5M4.5 17V6.5l5-2.5v13M9.5 8h6v9M6.75 8.5h.5M6.75 11.5h.5M12 11h1M12 14h1" />
  </Svg>
);

/** A board of lamps: every node at once. */
export const IconRadar = (p: P) => (
  <Svg {...p}>
    <rect x="2.75" y="3.25" width="14.5" height="13.5" rx="1.75" />
    <path d="M6 7h.01M10 7h.01M14 7h.01M6 10h.01M10 10h.01M14 10h.01M6 13h.01M10 13h4" strokeWidth={2.2} />
  </Svg>
);

/** A tablet held at the bedside. */
export const IconTablet = (p: P) => (
  <Svg {...p}>
    <rect x="4.25" y="2.5" width="11.5" height="15" rx="1.75" />
    <path d="M9 15h2" />
  </Svg>
);
