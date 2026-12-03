const PATHS: Record<string, string> = {
  overview: '<circle cx="8" cy="8" r="5.9"/><path d="M8 4.9v3.3l2 1.3"/>',
  plugins:
    '<path d="M6 2.6v2.1a1.4 1.4 0 0 1-1.4 1.4H2.6v4.4h2a1.4 1.4 0 0 1 1.4 1.4v1.5h4.4v-1.5a1.4 1.4 0 0 1 1.4-1.4h2V6.1h-2A1.4 1.4 0 0 0 10.4 4.7V2.6z"/>',
  commands: '<path d="M5.6 4.4 2.8 8l2.8 3.6M10.4 4.4 13.2 8l-2.8 3.6"/>',
  settings:
    '<circle cx="8" cy="8" r="2.1"/><path d="M8 2.2v1.4M8 12.4v1.4M2.2 8h1.4M12.4 8h1.4M3.9 3.9l1 1M11.1 11.1l1 1M12.1 3.9l-1 1M4.9 11.1l-1 1"/>',
  about: '<circle cx="8" cy="8" r="5.9"/><path d="M8 7.2v3.4M8 5.3v.3"/>',
  sun: '<circle cx="8" cy="8" r="2.8"/><path d="M8 1.8v1M8 13.2v1M1.8 8h1M13.2 8h1M3.7 3.7l.7.7M11.6 11.6l.7.7M12.3 3.7l-.7.7M4.4 11.6l-.7.7"/>',
  moon: '<path d="M9.4 2.5a5.4 5.4 0 1 0 4.1 8 4.4 4.4 0 0 1-4.1-8Z"/>',
  check: '<path d="m3.2 8.3 2.9 2.9 6.7-6.7"/>',
  out: '<path d="M6.4 4.6V3.2H2.8v9.6h3.6v-1.4M9.4 5.6 11.8 8l-2.4 2.4M11.4 8H6.2"/>',
  brand: '<path d="M3.5 3.5h9v9h-9z"/><path d="M6.3 6.3h3.4v3.4H6.3z"/>',
};

export function Icon({ name, size = 14 }: { name: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.3}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Paths are trusted constants from PATHS, never user input. */}
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static icon path */}
      <g dangerouslySetInnerHTML={{ __html: PATHS[name] ?? '' }} />
    </svg>
  );
}
