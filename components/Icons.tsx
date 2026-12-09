type Name = "home" | "user" | "settings" | "plus" | "chev" | "search" | "heart" | "compass" | "chevLeft" | "today" | "food" | "ask" | "data" | "camera" | "mic" | "bowl" | "scale" | "image" | "pulse" | "file" | "workout";
const PATHS: Record<Name, React.ReactNode> = {
  home: <path d="M4 11.5 12 5l8 6.5V20h-5v-5h-6v5H4z" />,
  user: <><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20.5c1.4-3.6 4.2-5.5 7.5-5.5s6.1 1.9 7.5 5.5" /></>,
  settings: <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  chev: <path d="M9 6l6 6-6 6" />,
  chevLeft: <path d="M15 18l-6-6 6-6" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>,
  heart: <path d="M12 20.5s-7.2-4.4-9.2-8.8C1.3 8.4 3.3 4.8 6.9 4.8c2 0 3.4 1 5.1 2.9 1.7-1.9 3.1-2.9 5.1-2.9 3.6 0 5.6 3.6 4.1 6.9-2 4.4-9.2 8.8-9.2 8.8z" />,
  compass: <><circle cx="12" cy="12" r="8.5" /><path d="M15 9l-2 4-4 2 2-4z" /></>,
  today: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  food: <path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M17 21V3c-2.5 1-4 4-4 7v3h4" />,
  ask: <><path d="M4 5.5h16v10.5H9.5L5 19.5V16H4z" /><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" strokeWidth={2.4} /></>,
  data: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  camera: <><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
  bowl: <><path d="M3.5 11h17a8.5 8.5 0 0 1-17 0z" /><path d="M8 20h8" /></>,
  scale: <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M9 10a3 3 0 0 1 6 0" /></>,
  image: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 15l4.5-4 4 3.5L15 12l5 4" /></>,
  pulse: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  file: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4" /></>,
  workout: <><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9.5v5M20.5 9.5v5M6.5 12h11" /></>,
};
export function Icon({ name, size = 20 }: { name: Name; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {PATHS[name]}
    </svg>
  );
}
