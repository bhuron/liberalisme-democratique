import type { APIRoute } from 'astro';
import { formatShortDate, getPublishedPosts } from '../lib/posts';

/** Strip MDX imports, JSX blocks, and Markdown punctuation for compact search indexing. */
function toPlainText(markdown: string): string {
  return markdown
    .replace(/^import\s+.*$/gm, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|>|\*|-|\d+\.)\s+/gm, ' ')
    .replace(/[*_~]+/g, '')
    .replace(/\$\$?[\s\S]*?\$\$?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const GET: APIRoute = async () => {
  const posts = await getPublishedPosts();

  const items = posts.map((post) => ({
    slug: post.id,
    url: `/blog/${post.id}/`,
    title: post.data.title,
    description: post.data.description,
    tags: post.data.tags ?? [],
    date: formatShortDate(post.data.pubDate),
    isoDate: post.data.pubDate.toISOString(),
    excerpt: toPlainText(post.body ?? '').slice(0, 1200),
  }));

  return new Response(JSON.stringify(items), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
};
