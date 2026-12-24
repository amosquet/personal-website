import pb, { authenticate } from "./pocketbase";
import type { RecordModel } from "pocketbase";
import fs from "node:fs";
import path from "node:path";

interface ShishoMovieRecord extends RecordModel {
  mediaType?: string;
  title?: string;
  creator?: string;
  status?: string;
  rating?: number | string;
  releaseDate?: string;
  startDate?: string;
  endDate?: string;
  runtime?: number | string;
  rewatchCount?: number | string;
  tmdbId?: string;
  imdbId?: string;
  description?: string;
  review?: string;
  cover?: string;
  imageUrl?: string;
  owner?: string;
}

export interface EnrichedMovie {
  id: string;
  slug: string;
  title: string;
  creator: string;
  status: string;
  rating: number;
  releaseDate: string;
  startDate: string;
  endDate: string;
  runtime: number;
  rewatchCount: number;
  tmdbId: string;
  imdbId: string;
  created: string;
  cover: string | null;
  description: string;
  review: string;
}

const PUBLIC_MOVIE_COVERS_DIR = path.resolve(
  process.cwd(),
  "public/covers/movies",
);
const DIST_DIR = path.resolve(process.cwd(), "dist");
const DIST_MOVIE_COVERS_DIR = path.resolve(process.cwd(), "dist/covers/movies");

const ALLOWED_COVER_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const STATUS_RANK: Record<string, number> = {
  watching: 0,
  planned: 1,
  watched: 2,
  dropped: 3,
};

let moviesPromise: Promise<EnrichedMovie[]> | null = null;

function normalizeRating(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const clamped = Math.min(5, Math.max(0, num));
  return Math.round(clamped * 2) / 2;
}

export function formatRuntime(minutes: number): string {
  const total = Math.floor(Number(minutes) || 0);
  if (total <= 0) return "";
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}

export function formatRatingStars(rating: number): string {
  const r = normalizeRating(rating);
  if (r <= 0) return "";
  const full = Math.floor(r);
  const hasHalf = r - full >= 0.5;
  return "★".repeat(full) + (hasHalf ? "½" : "");
}

function buildMovieSlug(
  pbMovie: ShishoMovieRecord,
  usedSlugs: Set<string>,
): string {
  const title = (pbMovie.title || "").trim();
  const normalized = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  const cleanTmdbId = (pbMovie.tmdbId || "").replace(/[^a-zA-Z0-9]/g, "").trim();
  const cleanImdbId = (pbMovie.imdbId || "").replace(/[^a-zA-Z0-9]/g, "").trim();
  const fallbackSlug = cleanTmdbId
    ? `tmdb-${cleanTmdbId}`
    : cleanImdbId || pbMovie.id;
  const base = normalized || fallbackSlug;

  let candidate = base;
  if (usedSlugs.has(candidate)) {
    const yearMatch = (pbMovie.releaseDate || "").match(/^(\d{4})/);
    const withYear = yearMatch ? `${base}-${yearMatch[1]}` : "";
    if (withYear && !usedSlugs.has(withYear)) {
      candidate = withYear;
    } else {
      candidate = `${base}-${pbMovie.id}`;
    }
  }

  usedSlugs.add(candidate);
  return candidate;
}

function getCoverExtension(coverField?: string): string {
  if (!coverField) return "jpg";
  const ext = path.extname(coverField).toLowerCase();
  if (ALLOWED_COVER_EXTS.has(ext)) {
    return ext.slice(1);
  }
  return "jpg";
}

async function cachePoster(
  pbMovie: ShishoMovieRecord,
  imageUrl: string | null,
): Promise<string | null> {
  if (!imageUrl) return null;

  const ext = getCoverExtension(pbMovie.cover);
  const localFileName = `${pbMovie.id}.${ext}`;
  const localFilePath = path.join(PUBLIC_MOVIE_COVERS_DIR, localFileName);
  const distFilePath = path.join(DIST_MOVIE_COVERS_DIR, localFileName);
  const publicCoverUrl = `/covers/movies/${localFileName}`;

  try {
    if (
      fs.existsSync(localFilePath) &&
      fs.statSync(localFilePath).size > 0
    ) {
      if (fs.existsSync(DIST_DIR) && !fs.existsSync(distFilePath)) {
        fs.copyFileSync(localFilePath, distFilePath);
      }
      return publicCoverUrl;
    }

    const res = await fetch(imageUrl);
    if (res.ok) {
      const arrayBuffer = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      fs.writeFileSync(localFilePath, buffer);
      if (fs.existsSync(DIST_DIR)) {
        fs.writeFileSync(distFilePath, buffer);
      }
      return publicCoverUrl;
    }
  } catch {
    // Fall back to remote image URL if local caching fails.
  }

  return imageUrl;
}

async function fetchMovies(): Promise<EnrichedMovie[]> {
  try {
    await authenticate();
    const records = await pb
      .collection("shisho_media")
      .getFullList<ShishoMovieRecord>({
        filter: 'mediaType = "movie"',
      });

    if (typeof fs !== "undefined" && fs.mkdirSync) {
      fs.mkdirSync(PUBLIC_MOVIE_COVERS_DIR, { recursive: true });
      if (fs.existsSync(DIST_DIR)) {
        fs.mkdirSync(DIST_MOVIE_COVERS_DIR, { recursive: true });
      }
    }

    const usedSlugs = new Set<string>();
    const prepared = records.map((pbMovie) => {
      let imageUrl: string | null = null;
      if (pbMovie.cover) {
        imageUrl = pb.files.getURL(pbMovie, pbMovie.cover);
      } else if (pbMovie.imageUrl) {
        imageUrl = pbMovie.imageUrl;
      }
      return {
        pbMovie,
        slug: buildMovieSlug(pbMovie, usedSlugs),
        imageUrl,
      };
    });

    const BATCH_SIZE = 10;
    const enrichedMovies: EnrichedMovie[] = [];

    for (let i = 0; i < prepared.length; i += BATCH_SIZE) {
      const batch = prepared.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(async ({ pbMovie, slug, imageUrl }) => {
          const coverPath = await cachePoster(pbMovie, imageUrl);
          return {
            id: pbMovie.id,
            slug,
            title: pbMovie.title || "Untitled",
            creator: (pbMovie.creator || "").trim(),
            status: (pbMovie.status || "planned").toLowerCase(),
            rating: normalizeRating(pbMovie.rating),
            releaseDate: (pbMovie.releaseDate || "").trim(),
            startDate: (pbMovie.startDate || "").trim(),
            endDate: (pbMovie.endDate || "").trim(),
            runtime: Math.max(0, Math.floor(Number(pbMovie.runtime) || 0)),
            rewatchCount: Math.max(
              0,
              Math.floor(Number(pbMovie.rewatchCount) || 0),
            ),
            tmdbId: (pbMovie.tmdbId || "").trim(),
            imdbId: (pbMovie.imdbId || "").trim(),
            created: pbMovie.created || "",
            cover: coverPath,
            description: (pbMovie.description || "").trim(),
            review: (pbMovie.review || "").trim(),
          } satisfies EnrichedMovie;
        }),
      );
      enrichedMovies.push(...batchResults);
    }

    enrichedMovies.sort((a, b) => {
      const rankA = STATUS_RANK[a.status] ?? 4;
      const rankB = STATUS_RANK[b.status] ?? 4;
      if (rankA !== rankB) return rankA - rankB;

      const getSortKey = (item: EnrichedMovie) => {
        if (item.status === "watched") {
          return item.endDate || item.startDate || item.created;
        }
        return item.startDate || item.endDate || item.created;
      };

      const keyA = getSortKey(a);
      const keyB = getSortKey(b);
      if (keyA < keyB) return 1;
      if (keyA > keyB) return -1;

      if (a.releaseDate < b.releaseDate) return 1;
      if (a.releaseDate > b.releaseDate) return -1;

      return a.title.localeCompare(b.title, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    });

    return enrichedMovies;
  } catch (error) {
    console.warn("Notice: Could not fetch movies from PocketBase:", error);
    return [];
  }
}

export function getMovies(): Promise<EnrichedMovie[]> {
  if (!moviesPromise) {
    moviesPromise = fetchMovies();
  }
  return moviesPromise;
}
