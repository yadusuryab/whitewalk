"use client";

import { useState } from "react";

type Props = {
  subtotal: number;
  applied: { code: string; discount: number } | null;
  onApply: (promo: { code: string; discount: number }) => void;
  onRemove: () => void;
  disabled?: boolean;
};

export function PromoCodeInput({
  subtotal,
  applied,
  onApply,
  onRemove,
  disabled,
}: Props) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const apply = async () => {
    const code = value.trim();
    if (!code || loading) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/checkout/validate-promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, subtotal }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Invalid promo code");
      onApply({ code: data.code, discount: data.discount });
      setValue("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid promo code");
    } finally {
      setLoading(false);
    }
  };

  if (applied) {
    return (
      <div className="mt-6 flex items-center justify-between rounded-3xl bg-green-50 px-4 py-3">
        <div>
          <p className="text-sm font-bold text-green-700">
            {applied.code} applied
          </p>
          <p className="text-xs font-medium text-green-700/80">
            You save ₹{applied.discount}
          </p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          className="text-sm font-semibold text-neutral-500 underline-offset-4 hover:text-neutral-950 hover:underline"
        >
          Remove
        </button>
      </div>
    );
  }

  return (
    <div className="mt-6">
      <div className="flex gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => {
            setValue(e.target.value.toUpperCase());
            if (error) setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
          placeholder="Promo code"
          autoCapitalize="characters"
          autoComplete="off"
          disabled={disabled || loading}
          className="min-w-0 flex-1 rounded-full border border-neutral-200 bg-white px-5 py-3 text-sm font-semibold uppercase tracking-wide outline-none transition-colors placeholder:normal-case placeholder:tracking-normal focus:border-neutral-950"
        />
        <button
          type="button"
          onClick={apply}
          disabled={disabled || loading || !value.trim()}
          className="rounded-full bg-neutral-950 px-6 py-3 text-sm font-bold text-white transition-opacity disabled:opacity-40"
        >
          {loading ? "Checking…" : "Apply"}
        </button>
      </div>
      {error && (
        <p className="mt-2 px-2 text-xs font-semibold text-red-500">{error}</p>
      )}
    </div>
  );
}