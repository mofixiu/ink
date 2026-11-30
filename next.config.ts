import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    // Next 16 wants the allowed qualities listed; the pixel art only ever uses the default.
    qualities: [75],
  },
};

export default nextConfig;
