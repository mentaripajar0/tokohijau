interface BrandLogoProps {
  size?: number;
  variant?: 'theme' | 'print';
  className?: string;
}

export default function BrandLogo({
  size = 28,
  variant = 'theme',
  className = '',
}: BrandLogoProps) {
  const barFill = variant === 'print' ? '#065F46' : 'var(--th-logo-bar, #065F46)';
  const dotFill = variant === 'print' ? '#34D399' : 'var(--th-logo-dot, #34D399)';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <rect
        x="4"
        y="15.25"
        width="34"
        height="11.5"
        rx="5.75"
        fill={barFill}
        transform="rotate(-45 21 21)"
      />
      <rect
        x="26"
        y="37.25"
        width="34"
        height="11.5"
        rx="5.75"
        fill={barFill}
        transform="rotate(-45 43 43)"
      />
      <circle cx="32" cy="32" r="6.5" fill={dotFill} />
    </svg>
  );
}
