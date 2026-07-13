import type { NextConfig } from "next";

/** Empty for Render / localhost root. Set BASE_PATH=/guild only if hosting under a subpath. */
const basePath = process.env.BASE_PATH ?? "";

const nextConfig: NextConfig = {
  ...(basePath ? { basePath } : {}),
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
};

export default nextConfig;
