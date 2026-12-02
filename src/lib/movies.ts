import pb, { authenticate } from "./pocketbase";
import type { RecordModel } from "pocketbase";
import fs from "node:fs";
import path from "node:path";
import { slugify } from "@/utils/slugify";

export type MovieStatus = "watched" | "watching" | "planned" | "dropped";

interface ShishoMediaRecord extends RecordModel {
  owner?: string;
  mediaType?: string;
  media_type?: string;
  title?: string;
  creator?: string;
  status?: string;
  releaseDate?: string;
  release_date?: string;
  tmdbId?: string;
  tmdb_id?: string;
  imdbId?: string;
  imdb_id?: string;
  rating?: number | string;
  startDate?: string;
  start_date?: string;
  endDate?: string;
  end_date?: string;
  runtime?: number | string;
  rewatchCount?: number | string;
  rewatch_count?: number | string;
  description?: string;
  review?: string;
  imageUrl?: string;
  image_url?: string;
  cover?: string;
}

export interface EnrichedMovie {
  id: string;
  slug: string;
  title: string;
  director: string;
  status: MovieStatus;
  releaseDate: string;
  releaseYear: string;
  tmdbId: string;
  imdbId: string;
  rating: number;
  runtime: number;
  rewatchCount: number;
  startDate?: string;
  endDate?: string;
  created: string;
  poster: string | null;
  description: string;
  review: string;
}

const PUBLIC_POSTERS_DIR = path.resolve(process.cwd(), "public/posters");
const DIST_DIR = path.resolve(process.cwd(), "dist");
const DIST_POSTERS_DIR = path.resolve(process.cwd(), "dist/posters");

const STATUS_PRIORITY: Record<MovieStatus, number> = {
  watching: 0,
  watched: 1,
  planned: 2,
  dropped: 3,
};

let moviesPromise: Promise<EnrichedMovie[]> | null = null;

function normalizeMediaType(value?: string): "movie" | "tv" {
  const clean = String(value || "").trim().toLowerCase();
  if (
    clean === "tv" ||
    clean === "show" ||
    clean === "shows" ||
    clean === "series" ||
    clean === "tv show"
  ) {
    return "tv";
  }
  return "movie";
}

function normalizeStatus(value?: string): MovieStatus {
  const clean = String(value || "").trim().toLowerCase();
  if (
    clean === "watched" ||
    clean === "watching" ||
    clean === "planned" ||
    clean === "dropped"
  ) {
    return clean;
  }
  return "planned";
}

function normalizeRating(value: unknown): number {
  if (value === null || value === undefined || value === "") return 0;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const clamped = Math.max(0, Math.min(5, num));
  return Math.round(clamped * 2) / 2;
}

function toNonNegativeInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num);
}

/** Formats a runtime in minutes into e.g. "2h 46m" or "45m". */
export function formatRuntime(minutes: number): string {
  const mins = toNonNegativeInt(minutes);
  if (mins <= 0) return "";
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours > 0 && rem > 0) return `${hours}h ${rem}m`;
  if (hours > 0) return `${hours}h`;
  return `${rem}m`;
}

/** Breaks a half-star rating [0, 5] into star counts and a formatted score. */
export function getRatingStars(rating: number): {
  full: number;
  half: boolean;
  empty: number;
  formatted: string;
} {
  const r = normalizeRating(rating);
  if (r <= 0) {
    return { full: 0, half: false, empty: 5, formatted: "" };
  }
  const full = Math.floor(r);
  const half = r - full >= 0.5;
  const empty = Math.max(0, 5 - full - (half ? 1 : 0));
  return { full, half, empty, formatted: `${r}/5` };
}

function buildUniqueSlug(
  title: string,
  releaseYear: string,
  tmdbId: string,
  imdbId: string,
  recordId: string,
  usedSlugs: Set<string>,
): string {
  const fallbackBase = tmdbId
    ? `tmdb-${tmdbId}`
    : imdbId || recordId;
  const base = slugify(title) || slugify(fallbackBase) || recordId;

  let candidate = base;
  if (usedSlugs.has(candidate) && releaseYear) {
    candidate = `${base}-${releaseYear}`;
  }
  if (usedSlugs.has(candidate)) {
    candidate = `${candidate}-${recordId.slice(0, 6)}`;
  }
  usedSlugs.add(candidate);
  return candidate;
}

async function resolvePoster(
  rec: ShishoMediaRecord,
  tmdbId: string,
  imdbId: string,
): Promise<string | null> {
  let imageUrl: string | null = null;
  if (rec.cover) {
    imageUrl = pb.files.getURL(rec, rec.cover);
  } else if (rec.imageUrl || rec.image_url) {
    imageUrl = String(rec.imageUrl || rec.image_url).trim() || null;
  }

  if (!imageUrl) return null;

  const rawKey = tmdbId
    ? `tmdb-${tmdbId}`
    : imdbId
      ? `imdb-${imdbId}`
      : rec.id;
  const cacheKey = rawKey.replace(/[^a-zA-Z0-9_-]/g, "").trim() || rec.id;

  const localFileName = `${cacheKey}.jpg`;
  const localFilePath = path.join(PUBLIC_POSTERS_DIR, localFileName);
  const distFilePath = path.join(DIST_POSTERS_DIR, localFileName);
  const publicPosterUrl = `/posters/${localFileName}`;

  try {
    if (fs.existsSync(localFilePath) && fs.statSync(localFilePath).size > 0) {
      if (fs.existsSync(DIST_DIR) && !fs.existsSync(distFilePath)) {
        fs.copyFileSync(localFilePath, distFilePath);
      }
      return publicPosterUrl;
    }

    const res = await fetch(imageUrl);
    if (res.ok) {
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length > 0) {
        fs.writeFileSync(localFilePath, buffer);
        if (fs.existsSync(DIST_DIR)) {
          fs.writeFileSync(distFilePath, buffer);
        }
        return publicPosterUrl;
      }
    }
  } catch {
    return imageUrl;
  }

  return imageUrl;
}

async function fetchMovies(): Promise<EnrichedMovie[]> {
  try {
    await authenticate();
    const ownerId = pb.authStore.record?.id;
    const records = await pb
      .collection("shisho_media")
      .getFullList<ShishoMediaRecord>(
        ownerId ? { filter: `owner = "${ownerId}"` } : undefined,
      );

    if (typeof fs !== "undefined" && fs.mkdirSync) {
      fs.mkdirSync(PUBLIC_POSTERS_DIR, { recursive: true });
      if (fs.existsSync(DIST_DIR)) {
        fs.mkdirSync(DIST_POSTERS_DIR, { recursive: true });
      }
    }

    const movieRecords = records.filter(
      (rec) => normalizeMediaType(rec.mediaType ?? rec.media_type) === "movie",
    );

    const usedSlugs = new Set<string>();
    const enrichedMovies: EnrichedMovie[] = [];

    for (const rec of movieRecords) {
      const title = String(rec.title || "Untitled").trim() || "Untitled";
      const director = String(rec.creator || "").trim();
      const status = normalizeStatus(rec.status);
      const releaseDate = String(
        rec.releaseDate ?? rec.release_date ?? "",
      ).trim();
      const releaseYear = releaseDate.length >= 4 ? releaseDate.slice(0, 4) : "";
      const tmdbId = String(rec.tmdbId ?? rec.tmdb_id ?? "").trim();
      const imdbId = String(rec.imdbId ?? rec.imdb_id ?? "").trim();
      const startDate =
        String(rec.startDate ?? rec.start_date ?? "").trim() || undefined;
      const endDate =
        String(rec.endDate ?? rec.end_date ?? "").trim() || undefined;

      const poster = await resolvePoster(rec, tmdbId, imdbId);
      const slug = buildUniqueSlug(
        title,
        releaseYear,
        tmdbId,
        imdbId,
        rec.id,
        usedSlugs,
      );

      enrichedMovies.push({
        id: rec.id,
        slug,
        title,
        director,
        status,
        releaseDate,
        releaseYear,
        tmdbId,
        imdbId,
        rating: normalizeRating(rec.rating),
        runtime: toNonNegativeInt(rec.runtime),
        rewatchCount: toNonNegativeInt(rec.rewatchCount ?? rec.rewatch_count),
        startDate,
        endDate,
        created: rec.created,
        poster,
        description: String(rec.description || "").trim(),
        review: String(rec.review || "").trim(),
      });
    }

    enrichedMovies.sort((a, b) => {
      const statusDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
      if (statusDiff !== 0) return statusDiff;

      const activityA = a.endDate || a.startDate || a.created || "";
      const activityB = b.endDate || b.startDate || b.created || "";
      if (activityA < activityB) return 1;
      if (activityA > activityB) return -1;

      if (b.rating !== a.rating) return b.rating - a.rating;

      if (a.releaseDate < b.releaseDate) return 1;
      if (a.releaseDate > b.releaseDate) return -1;

      return a.title.localeCompare(b.title);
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
