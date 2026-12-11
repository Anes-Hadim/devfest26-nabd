import type { NextConfig } from "next";

// Static export: `npm run build` writes plain HTML/JS to ./out, which each
// department's FastAPI can serve as static files. No Node server at runtime.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true, // /login/ -> out/login/index.html, friendly to StaticFiles(html=True)
  images: { unoptimized: true },
  devIndicators: false,
  // Staff may open the dev server as 127.0.0.1 as well as localhost.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
