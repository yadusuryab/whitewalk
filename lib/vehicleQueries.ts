// lib/vehicleQueries.ts
import { cache } from "react";

const BASE =
  typeof window === "undefined"
    ? process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:3000"
    : "";

async function load<T>(url: string, revalidate = 600): Promise<T | undefined> {
  try {
    const res = await fetch(`${BASE}${url}`, { next: { revalidate } });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch (e) {
    console.error("Fetch error:", url, e);
    return undefined;
  }
}

export const getAllShoes = (
  price?: string | null,
  limit = 12,
  offset = 0,
  includeDisabled = false,
  pairs?: number | null,
): Promise<any[] | undefined> => {
  const qs = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    ...(price ? { price } : {}),
    ...(includeDisabled ? { all: "1" } : {}),
    ...(pairs ? { pairs: String(pairs) } : {}),
  }).toString();
  return load(`/api/shoes?${qs}`);
};

// React cache() dedupes the call between generateMetadata and the page
export const getShoeById = cache((id: string) =>
  load<any>(`/api/shoes/${encodeURIComponent(id)}`)
);

export const getReviewImages = async (): Promise<string[]> =>
  (await load<string[]>("/api/reviews2")) ?? [];