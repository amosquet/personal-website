import type { APIRoute } from "astro";
import { generateOgImage } from "@/utils/generateOgImage";
import { uiStrings } from "@/i18n/uiStrings";
import { cleanText } from "@/utils/cleanText";

export const prerender = true;

export function getStaticPaths() {
  return [
    { params: { lang: "en" } },
    { params: { lang: "fr" } },
    { params: { lang: "ja" } },
  ];
}

export const GET: APIRoute = async ({ params }) => {
  const lang = (params.lang || "en") as "en" | "fr" | "ja";
  const author = uiStrings.siteTitle[lang] || "Artus Mosquet";

  const rawTitle = uiStrings.navMovies?.[lang] || "Movies";
  const title = cleanText(rawTitle);

  const subtitle =
    lang === "fr"
      ? "Journal Cinéma & Watchlist"
      : lang === "ja"
        ? "映画ログ & ウォッチリスト"
        : "Film Log & Watchlist";

  const rawDesc =
    uiStrings.moviesDescription?.[lang] ||
    "Movies Artus Mosquet has watched, is currently watching, or plans to watch, tracked with Shisho.";
  const description = cleanText(rawDesc);

  const buffer = await generateOgImage({
    title,
    subtitle,
    description,
    tags: ["movies", "cinema", "watchlist", "shisho"],
    lang,
    author,
    badge: "MOVIES",
    section: "MOVIES",
  });

  return new Response(buffer, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};
