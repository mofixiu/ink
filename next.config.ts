import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    // Next 16 wants the allowed qualities listed; the pixel art only ever uses the default.
    qualities: [75],
  },
  // Dev only: lets a phone on the same Wi-Fi open the dev server by this computer's address
  // (http://192.168.x.x:3000). Without it the page loads but its scripts are refused, so nothing
  // works. Home networks hand out 192.168.x.x; `*` stands for one part of the address.
  allowedDevOrigins: ["192.168.*.*"],
};

export default nextConfig;
