import React from "react";

const WORD = "WHITEWALK";

type BrandProps = {
  /** Controls size, e.g. "text-xl" or "text-lg" */
  className?: string;
};

export default function Brand({ className = "text-2xl" }: BrandProps) {
  return (
    <span
      className={` font-bold  tracking-tighter ${className}`}
    >
      {WORD}
    </span>
  );
}