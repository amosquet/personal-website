// @ts-check
import { defineConfig } from "astro/config";
import icon from "astro-icon";
import tailwindcss from "@tailwindcss/vite";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sitemap from "@astrojs/sitemap";

/** @returns {import("astro").AstroIntegration} */
function bookCoversSync() {
  return {
    name: "book-covers-sync",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        try {
          const outDir = fileURLToPath(dir);
          for (const folder of ["covers", "posters"]) {
            const srcDir = path.resolve("public", folder);
            const destDir = path.join(outDir, folder);
            if (fs.existsSync(srcDir)) {
              fs.mkdirSync(destDir, { recursive: true });
              fs.cpSync(srcDir, destDir, { recursive: true });
            }
          }
        } catch (err) {
          console.error(
            "[covers-sync] Error copying media covers/posters to dist:",
            err,
          );
        }
      },
    },
  };
}

const emptyBlogLocaleUrls = new Set(
  ["en", "fr", "ja"]
    .filter((locale) => {
      const dir = path.resolve("src/content/blog", locale);
      if (!fs.existsSync(dir)) return true;
      return fs
        .readdirSync(dir)
        .filter((file) => /\.(md|mdx)$/.test(file)).length === 0;
    })
    .map((locale) => `https://artusmosquet.com/${locale}/blog/`),
);

// https://astro.build/config
export default defineConfig({
  site: "https://artusmosquet.com",
  output: "static",
  trailingSlash: "always",
  prerenderConflictBehavior: "ignore",

  redirects: {
    "/resume": "/Artus_Mosquet_Resume.pdf",
    "/cv": "/Artus_Mosquet_Resume.pdf",
  },

  i18n: {
    locales: ["en", "fr", "ja"],
    defaultLocale: "en",
    fallback: {
      fr: "en",
      ja: "en",
    },
    routing: {
      prefixDefaultLocale: true,
      redirectToDefaultLocale: false,
      fallbackType: "rewrite",
    },
  },

  prefetch: {
    prefetchAll: true,
    defaultStrategy: "hover",
  },

  vite: {
    plugins: [tailwindcss()],
  },

  integrations: [
    icon(),
    bookCoversSync(),
    sitemap({
      i18n: {
        defaultLocale: "en",
        locales: {
          en: "en",
          fr: "fr",
          ja: "ja",
        },
      },
      filter: (page) =>
        page !== "https://artusmosquet.com/" &&
        page !== "https://artusmosquet.com/404/" &&
        page !== "https://artusmosquet.com/404" &&
        page !== "https://artusmosquet.com/resume/" &&
        page !== "https://artusmosquet.com/cv/" &&
        !emptyBlogLocaleUrls.has(page) &&
        !page.endsWith("/music/album/") &&
        !page.endsWith("/music/artist/") &&
        !/\/reading\/[0-9Xx]+\/$/.test(page) &&
        !/\/movies\/[^/]+\/$/.test(page),
    }),
  ],
});
