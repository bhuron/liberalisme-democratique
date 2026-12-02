import { type CollectionEntry, getCollection } from 'astro:content';

export interface TagCount {
  tag: string;
  count: number;
}

/** Return all published posts sorted newest-first. */
export async function getPublishedPosts(): Promise<CollectionEntry<'blog'>[]> {
  return (await getCollection('blog'))
    .filter((post) => !post.data.draft)
    .sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

/** Return unique tags sorted by article count descending, then alphabetically (fr). */
export function getSortedTags(posts: CollectionEntry<'blog'>[]): TagCount[] {
  const counts = new Map<string, number>();

  for (const post of posts) {
    for (const tag of post.data.tags ?? []) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.tag.localeCompare(b.tag, 'fr', { sensitivity: 'base' });
    });
}

/** Return related posts scored by number of shared tags, then recency. */
export function getRelatedPosts(
  currentPost: CollectionEntry<'blog'>,
  allPosts: CollectionEntry<'blog'>[],
  limit = 3,
): CollectionEntry<'blog'>[] {
  const currentTags = new Set(currentPost.data.tags ?? []);
  if (currentTags.size === 0) return [];

  return allPosts
    .filter((post) => post.id !== currentPost.id && !post.data.draft)
    .map((post) => {
      const sharedCount = (post.data.tags ?? []).filter((tag) =>
        currentTags.has(tag),
      ).length;
      return { post, sharedCount };
    })
    .filter((item) => item.sharedCount > 0)
    .sort((a, b) => {
      if (b.sharedCount !== a.sharedCount) {
        return b.sharedCount - a.sharedCount;
      }
      return b.post.data.pubDate.valueOf() - a.post.data.pubDate.valueOf();
    })
    .slice(0, limit)
    .map((item) => item.post);
}

/** Format a date in compact French editorial form (e.g. "2 déc. 2026"). */
export function formatShortDate(date: Date): string {
  return date.toLocaleDateString('fr-FR', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
