import { useId } from "react";

type SecondHomeLogoProps = {
  className?: string;
  label?: string;
  decorative?: boolean;
};

export function SecondHomeLogo({
  className = "h-11 w-11",
  label = "Second Home logo",
  decorative = false,
}: SecondHomeLogoProps) {
  const gradientId = useId();

  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
    >
      <defs>
        <radialGradient id={gradientId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#F6B84C" />
          <stop offset="55%" stopColor="#D9822B" />
          <stop offset="100%" stopColor="#973311" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Outer circular globe arcs: terracotta left, saffron right */}
      <path
        d="M 32 82 A 38 38 0 0 1 50 14"
        stroke="#973311"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M 50 14 A 38 38 0 0 1 68 82"
        stroke="#D9822B"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      {/* Saffron upper-left to lower-right meridian arc */}
      <path
        d="M 16 37 C 34 22, 66 36, 72 78"
        stroke="#D9822B"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      {/* Cardamom teal sweeping meridian arcs */}
      <path
        d="M 27 72 C 26 26, 48 13, 62 19 C 74 25, 76 58, 63 72"
        stroke="#32685A"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M 18 63 C 24 38, 62 20, 84 37"
        stroke="#32685A"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      {/* House silhouette: terracotta left & gable, cardamom teal right pillar, open peaked doorway */}
      <path
        d="M 28 84 L 28 53 L 50 37 L 64 47 L 56 53 L 56 69 L 50 62 L 42 69 L 42 84 Z"
        fill="#973311"
      />
      <path d="M 56 53 L 64 47 L 72 53 L 72 84 L 56 84 Z" fill="#32685A" />
      {/* Warm glowing hearth dot in the gable */}
      <circle cx="50" cy="52" r="7.5" fill={`url(#${gradientId})`} />
      <circle cx="50" cy="52" r="4" fill="#F3A83B" />
    </svg>
  );
}
