"use client";
import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import ProductVideo from "./product-video";

const PLACEHOLDER = "/placeholder-image.jpg";

const LABEL_STYLES: Record<string, string> = {
  trending: "bg-orange-500 text-white",
  "new-arrival": "bg-blue-500 text-white",
  "best-seller": "bg-purple-500 text-white",
  "limited-edition": "bg-black text-white",
  sale: "bg-red-500 text-white",
};

const LABEL_TITLES: Record<string, string> = {
  trending: "Trending",
  "new-arrival": "New Arrival",
  "best-seller": "Best Seller",
  "limited-edition": "Limited Edition",
  sale: "Sale",
};

interface ProductCardProps {
  product: any;
  className?: string;
  noLink?: boolean;
  onClick?: () => void;
}

export default function ProductCard2({
  product,
  className = "",
  onClick,
}: ProductCardProps) {
  const { productName, imageUrl, productLabel, hasVideo, videoUrl, videoPoster } =
    product;

  const src =
    typeof imageUrl === "string" && imageUrl.trim() ? imageUrl : PLACEHOLDER;

  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  // Reset when the product changes
  useEffect(() => {
    setImageLoaded(false);
    setImageError(false);
  }, [src]);
console.log("IMG:", productName, imageUrl);
  // Catch images that finished loading before React attached onLoad
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) {
      if (img.naturalWidth > 0) setImageLoaded(true);
      else setImageError(true);
    }
  }, [src]);

  return (
    <div onClick={onClick} className={`rounded-md cursor-pointer ${className}`}>
      <div className="aspect-square relative bg-gray-100 rounded-md overflow-hidden">
        {productLabel?.length > 0 && (
          <div className="absolute top-2 left-2 z-10 flex flex-col gap-1">
            {productLabel.slice(0, 2).map((label: string) => (
              <span
                key={label}
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  LABEL_STYLES[label] || "bg-gray-800 text-white"
                }`}
              >
                {LABEL_TITLES[label] || label}
              </span>
            ))}
          </div>
        )}

        {hasVideo && videoUrl && (
          <ProductVideo
            src={videoUrl}
            poster={videoPoster}
            className="mt-2 text-xs absolute bottom-2 right-2 z-10"
          />
        )}

        {!imageError ? (
          <>
            <Image
              ref={imgRef}
              src={src}
              alt={productName || "Product image"}
              width={280}
              height={280}
              className={`w-full h-full object-cover transition-opacity duration-300 ${
                imageLoaded ? "opacity-100" : "opacity-0"
              }`}
              loading="lazy"
              sizes="(max-width: 640px) 45vw, (max-width: 1024px) 23vw, 280px"
              onLoad={() => setImageLoaded(true)}
              onError={() => {
                setImageError(true);
                setImageLoaded(true);
              }}
            />

            {!imageLoaded && (
              <div className="absolute inset-0 bg-gray-200 animate-pulse pointer-events-none" />
            )}
          </>
        ) : (
          <div className="w-full h-full bg-gray-200 flex items-center justify-center">
            <span className="text-gray-400 text-sm">Image not available</span>
          </div>
        )}
      </div>
    </div>
  );
}