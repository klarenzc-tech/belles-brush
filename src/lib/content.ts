/**
 * Content access layer.
 *
 * Published Supabase content replaces (rather than mixes with) demonstration
 * content. Until Supabase is configured and a content type has at least one
 * published record, the original labelled previews remain visible.
 */
import { createClient } from "@supabase/supabase-js";
import { cache } from "react";
import { artworks, categories } from "@/data/artworks";
import { posts } from "@/data/posts";
import type { Artwork, ArtworkCategory, CategoryInfo, Post, PostBlock } from "@/types/content";

type ContentKind = "artwork" | "journal";

type BbContentRow = {
  id: string;
  kind: ContentKind;
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  category: string;
  medium: string;
  dimensions: string;
  tags: string[];
  image_path: string | null;
  image_alt: string;
  featured: boolean;
  status: "published";
  published_at: string;
};

const artworkCategories = new Set<ArtworkCategory>(categories.map((category) => category.slug));

function publicClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) return null;

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

const getPublishedRows = cache(async function getPublishedRows(
  kind: ContentKind,
): Promise<{ rows: BbContentRow[]; imageUrl: (path: string) => string } | null> {
  const client = publicClient();
  if (!client) return null;

  const { data, error } = await client
    .from("bb_content")
    .select("id,kind,title,slug,excerpt,body,category,medium,dimensions,tags,image_path,image_alt,featured,status,published_at")
    .eq("kind", kind)
    .eq("status", "published")
    .order("published_at", { ascending: false });

  if (error) {
    console.error(`Could not load published ${kind} content from Supabase:`, error.message);
    return null;
  }

  return {
    rows: (data ?? []) as BbContentRow[],
    imageUrl: (path) => client.storage.from("bb-media").getPublicUrl(path).data.publicUrl,
  };
});

function publishedDate(value: string) {
  return value.slice(0, 10);
}

function paragraphs(value: string) {
  return value
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

function articleBlocks(value: string): PostBlock[] {
  return paragraphs(value).map((text) => ({ type: "paragraph", text }));
}

function readingMinutes(value: string) {
  const words = value.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

const byNewest = <T extends { publishedAt: string }>(a: T, b: T) =>
  b.publishedAt.localeCompare(a.publishedAt);

export async function getCategories(): Promise<CategoryInfo[]> {
  return categories;
}

export async function getCategory(slug: ArtworkCategory): Promise<CategoryInfo | undefined> {
  return categories.find((c) => c.slug === slug);
}

export async function getArtworks(): Promise<Artwork[]> {
  const published = await getPublishedRows("artwork");
  if (!published?.rows.length) return [...artworks].sort(byNewest);

  return published.rows
    .filter((row) => artworkCategories.has(row.category as ArtworkCategory))
    .map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      category: row.category as ArtworkCategory,
      excerpt: row.excerpt,
      story: paragraphs(row.body),
      medium: row.medium || undefined,
      dimensions: row.dimensions || undefined,
      image: row.image_path
        ? { src: published.imageUrl(row.image_path), width: 1600, height: 1200, alt: row.image_alt }
        : undefined,
      alt: row.image_alt,
      featured: row.featured,
      isDemo: false,
      publishedAt: publishedDate(row.published_at),
    }));
}

export async function getFeaturedArtworks(limit = 6): Promise<Artwork[]> {
  return (await getArtworks()).filter((a) => a.featured).slice(0, limit);
}

export async function getArtworkBySlug(slug: string): Promise<Artwork | undefined> {
  return (await getArtworks()).find((artwork) => artwork.slug === slug);
}

export async function getRelatedArtworks(artwork: Artwork, limit = 3): Promise<Artwork[]> {
  const all = await getArtworks();
  const same = all.filter((a) => a.slug !== artwork.slug && a.category === artwork.category);
  const others = all.filter((a) => a.slug !== artwork.slug && a.category !== artwork.category);
  return [...same, ...others].slice(0, limit);
}

export async function getPosts(): Promise<Post[]> {
  const published = await getPublishedRows("journal");
  if (!published?.rows.length) return [...posts].sort(byNewest);

  return published.rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    publishedAt: publishedDate(row.published_at),
    readingMinutes: readingMinutes(row.body),
    tags: row.tags,
    coverImage: row.image_path
      ? { src: published.imageUrl(row.image_path), width: 1600, height: 900, alt: row.image_alt }
      : undefined,
    coverAlt: row.image_alt,
    body: articleBlocks(row.body),
    isDemo: false,
  }));
}

export async function getPostBySlug(slug: string): Promise<Post | undefined> {
  return (await getPosts()).find((post) => post.slug === slug);
}

export async function getAdjacentPosts(slug: string) {
  const all = await getPosts();
  const i = all.findIndex((p) => p.slug === slug);
  return { newer: i > 0 ? all[i - 1] : undefined, older: i >= 0 ? all[i + 1] : undefined };
}
