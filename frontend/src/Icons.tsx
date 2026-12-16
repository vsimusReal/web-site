import type { ReactNode } from "react";

export type IconName =
  | "grid"
  | "folder"
  | "note"
  | "users"
  | "plus"
  | "arrow"
  | "pen"
  | "link"
  | "shapes"
  | "chevron"
  | "download"
  | "trash"
  | "upload"
  | "close"
  | "check"
  | "search"
  | "settings"
  | "logout"
  | "monitor"
  | "server"
  | "router"
  | "switch"
  | "shield"
  | "cloud"
  | "expand"
  | "undo"
  | "redo"
  | "help"
  | "spark";
export function Icon({
  name,
  size = 18,
  ...props
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const paths: Record<IconName, ReactNode> = {
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="2" />
        <rect x="14" y="3" width="7" height="7" rx="2" />
        <rect x="3" y="14" width="7" height="7" rx="2" />
        <rect x="14" y="14" width="7" height="7" rx="2" />
      </>
    ),
    folder: (
      <path d="M3 7V5a2 2 0 0 1 2-2h5l3 4h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
    ),
    note: (
      <>
        <path d="M14 3H5v18h14V8Z" />
        <path d="M14 3v5h5M8 12h8M8 16h6" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 6" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    arrow: <path d="m5 3 15 9-7 2-3 7Z" />,
    pen: (
      <>
        <path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14Z" />
        <path d="M3 22h18" />
      </>
    ),
    link: (
      <>
        <circle cx="5" cy="19" r="2" />
        <circle cx="19" cy="5" r="2" />
        <path d="m7 17 10-10" />
      </>
    ),
    shapes: (
      <>
        <rect x="3" y="3" width="9" height="9" rx="2" />
        <circle cx="16" cy="16" r="5" />
      </>
    ),
    chevron: <path d="m9 5 7 7-7 7" />,
    download: (
      <>
        <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
      </>
    ),
    trash: (
      <>
        <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />
      </>
    ),
    upload: (
      <>
        <path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    check: <path d="m5 12 4 4L19 6" />,
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 6 6" />
      </>
    ),
    settings: (
      <>
        <path d="M4 7h16M4 17h16" />
        <circle cx="9" cy="7" r="3" />
        <circle cx="15" cy="17" r="3" />
      </>
    ),
    logout: (
      <>
        <path d="M9 4H4v16h5M10 12h11m-4-4 4 4-4 4" />
      </>
    ),
    monitor: (
      <>
        <rect x="3" y="3" width="18" height="13" rx="2" />
        <path d="M8 21h8M12 16v5" />
      </>
    ),
    server: (
      <>
        <rect x="5" y="2" width="14" height="20" rx="2" />
        <path d="M5 9h14M5 16h14M8 5h1M8 12h1M8 19h1" />
      </>
    ),
    router: (
      <>
        <ellipse cx="12" cy="7" rx="10" ry="4" />
        <path d="M2 7v9c0 6 20 6 20 0V7M8 6l3 2-3 2m8-6-3 2 3 2" />
      </>
    ),
    switch: (
      <>
        <rect x="2" y="6" width="20" height="12" rx="2" />
        <path d="M5 12h2m2 0h2m2 0h2m2 0h2M5 15h2m2 0h2m2 0h2" />
      </>
    ),
    shield: (
      <>
        <path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    cloud: <path d="M6 19a5 5 0 0 1-1-10 7 7 0 0 1 13-2 6 6 0 0 1 0 12Z" />,
    expand: <path d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5" />,
    undo: <path d="m8 3-5 5 5 5M3 8h11a7 7 0 0 1 0 14" />,
    redo: <path d="m16 3 5 5-5 5m5-5H10a7 7 0 0 0 0 14" />,
    help: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M9 8a3 3 0 0 1 6 0c0 3-3 2-3 5m0 3v1" />
      </>
    ),
    spark: (
      <>
        <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5ZM20 2v4m-2-2h4" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
