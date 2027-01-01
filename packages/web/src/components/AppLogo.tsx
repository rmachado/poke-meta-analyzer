import { useId } from "react";
import { cn } from "../lib/utils";

interface AppLogoProps {
  className?: string;
}

export default function AppLogo({ className }: AppLogoProps) {
  const uid = useId().replace(/:/g, "");
  const bgId = `pma-bg-${uid}`;
  const ringId = `pma-ring-${uid}`;
  const topId = `pma-top-${uid}`;
  const barId = `pma-bar-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={cn("h-10 w-10 shrink-0", className)}
    >
      <defs>
        <linearGradient id={bgId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#070c17" />
        </linearGradient>
        <linearGradient id={ringId} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="55%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
        <linearGradient id={topId} x1="14" y1="12" x2="50" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>
        <linearGradient id={barId} x1="20" y1="50" x2="46" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
      </defs>

      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        stroke={`url(#${ringId})`}
        strokeOpacity="0.6"
        strokeWidth="1.5"
      />
      <path
        d="M12.5 31C13.1 20.6 21.6 12.5 32 12.5C42.4 12.5 50.9 20.6 51.5 31H41.8C40.9 26.4 36.9 23 32 23C27.1 23 23.1 26.4 22.2 31H12.5Z"
        fill={`url(#${topId})`}
        fillOpacity="0.94"
      />
      <path
        d="M12.5 34.5C13.6 44.3 21.9 51.8 32 51.8C42.1 51.8 50.4 44.3 51.5 34.5"
        stroke="#334155"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <rect x="20.5" y="40" width="5" height="7" rx="2.5" fill={`url(#${barId})`} fillOpacity="0.85" />
      <rect x="29.5" y="36" width="5" height="11" rx="2.5" fill={`url(#${barId})`} fillOpacity="0.95" />
      <rect x="38.5" y="31" width="5" height="16" rx="2.5" fill="#34d399" />
      <circle cx="32" cy="31" r="8.5" fill="#090d16" stroke={`url(#${ringId})`} strokeWidth="2.75" />
      <circle cx="32" cy="31" r="3.4" fill="#e0f2fe" />
    </svg>
  );
}
