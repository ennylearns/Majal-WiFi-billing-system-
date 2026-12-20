import React from "react";

interface MajalLogoProps {
  showWordmark?: boolean;
  wordmarkClassName?: string;
  markClassName?: string;
  label?: string;
}

export const MajalMark: React.FC<{ className?: string }> = ({
  className = "w-6 h-6",
}) => (
  <svg
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <rect width="32" height="32" rx="7" fill="#175CD3" />
    <path
      d="M9.5 25V13.8H12.7L18 18.8L23.3 13.8H26.5V25H23.3V18.3L18 23.1L12.7 18.3V25H9.5Z"
      fill="#FFFFFF"
    />
    <circle cx="11.2" cy="11.6" r="1.45" fill="#FFFFFF" />
    <path
      d="M7.6 13.8a5.4 5.4 0 0 1 5.4-5.4"
      stroke="#FFFFFF"
      strokeWidth="2.0"
      strokeLinecap="round"
    />
    <path
      d="M4.4 13.8a8.6 8.6 0 0 1 8.6-8.6"
      stroke="#FFFFFF"
      strokeWidth="2.0"
      strokeLinecap="round"
    />
  </svg>
);

export const MajalLogo: React.FC<MajalLogoProps> = ({
  showWordmark = true,
  wordmarkClassName = "flex items-baseline gap-1.5 min-w-0",
  markClassName = "w-6 h-6",
  label,
}) => {
  const customLabel = label?.trim();

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <MajalMark className={markClassName} />
      {showWordmark && (
        <div className={wordmarkClassName}>
          {customLabel ? (
            <span
              title={customLabel}
              className="font-display font-semibold text-sm text-admin-text tracking-tight truncate"
            >
              {customLabel}
            </span>
          ) : (
            <>
              <span className="font-display font-semibold text-sm text-admin-text tracking-tight truncate">
                MAJAL
              </span>
              <span className="font-display font-semibold text-sm text-admin-text tracking-tight">
                ISP
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
