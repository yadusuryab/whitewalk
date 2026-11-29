import imageUrlBuilder from "@sanity/image-url";
import { client } from "@/sanity/lib/client"; // adjust to your sanity client path

const builder = imageUrlBuilder(client);

const PLACEHOLDER = "/placeholder-image.jpg";

export const getProductImageUrl = (product: any): string => {
  if (!product) return PLACEHOLDER;

  const candidate =
    product.image ??
    product.imageUrl ??
    product.images?.[0]?.asset?.url ??
    product.images?.[0]?.url ??
    product.images?.[0];

  let url = "";

  if (typeof candidate === "string") {
    // Plain URL string (Cloudinary, Sanity CDN, etc.)
    url = candidate;
  } else if (candidate?.asset?.url) {
    // Sanity image with asset-> expanded in the query
    url = candidate.asset.url;
  } else if (candidate?.asset?._ref || candidate?._ref) {
    // Raw Sanity reference, so build the URL from it
    try {
      url = builder.image(candidate).width(400).auto("format").url();
    } catch {
      url = "";
    }
  } else if (candidate?.url) {
    url = candidate.url;
  }

  if (!url) return PLACEHOLDER;

  if (url.includes("cloudinary.com")) {
    return url.replace("/upload/", "/upload/w_200,h_200,q_50,f_auto/");
  }

  return url;
};

export const formatDeliveryDate = (date: Date): string =>
  date.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

export const getExpectedDelivery = (
  minDays: number,
  maxDays: number,
  from: Date = new Date(),
) => {
  const start = new Date(from);
  start.setDate(start.getDate() + minDays);
  const end = new Date(from);
  end.setDate(end.getDate() + maxDays);
  return {
    start,
    end,
    label: `${formatDeliveryDate(start)} - ${formatDeliveryDate(end)}`,
  };
};