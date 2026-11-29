import type { NextConfig } from "next";

/** Empty for localhost root. GitHub Pages project sites set BASE_PATH=/<repo>. */
const basePath = process.env.BASE_PATH ?? "";

const nextConfig: NextConfig = {
  output: "export",
  ...(basePath ? { basePath } : {}),
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
};

export default nextConfig;
