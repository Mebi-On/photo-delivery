/** Rounded five-point star. Filled yellow when on, white outline when off. */
export function StarIcon({ on, size = 26 }: { on: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={`star-svg${on ? " on" : ""}`}>
      <path
        d="M12 2.8l2.75 5.95 6.45.62-4.85 4.35 1.4 6.38L12 16.85l-5.75 3.25 1.4-6.38L2.8 9.37l6.45-.62z"
        strokeLinejoin="round" strokeWidth={2}
      />
    </svg>
  );
}
