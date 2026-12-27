import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { refuseSecretKeyInBrowser } from "./src/lib/supabase-key";

// Next.js has read the .env files by now and is about to copy this value into the browser's code.
refuseSecretKeyInBrowser(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // `next dev` prints the arguments of server actions, and the details screen sends a PC password.
  logging: { serverFunctions: false },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
