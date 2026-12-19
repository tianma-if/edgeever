import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import {
  getRepoFileAbsolutePath,
  getRepoGithubBlobUrl,
  prepareRepoDocForRaw,
  prepareRepoDocForSite,
  readRepoDocSource,
  REPO_DOCS,
  type RepoDocId,
} from './utils/repo-docs';

const blogSchema = z.object({
  draft: z.boolean(),
  title: z.string(),
  snippet: z.string(),
  image: z.object({
    src: z.string(),
    alt: z.string(),
  }),
  publishDate: z.string().transform(str => new Date(str)),
  author: z.string().default('EdgeEver Team'),
  category: z.string(),
  tags: z.array(z.string()),
});

const repoDocSchema = z.object({
  docId: z.string(),
  slug: z.enum(['plugins', 'plugin-marketplace-policy']),
  locale: z.enum(['zh-CN', 'en-US']),
  title: z.string(),
  description: z.string(),
  eyebrow: z.string(),
  repoFile: z.string(),
  sourceUrl: z.string(),
  sitePath: z.string(),
  rawPath: z.string(),
  relatedDocPath: z.string(),
  relatedDocLabel: z.string(),
  showAiPrompt: z.boolean(),
  rawMarkdown: z.string(),
});

export const collections = {
  'blog': defineCollection({
    loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/blog' }),
    schema: blogSchema,
  }),
  'blog_en': defineCollection({
    loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/blog_en' }),
    schema: blogSchema,
  }),
  'repo_docs': defineCollection({
    schema: repoDocSchema,
    loader: {
      name: 'edgeever-repo-docs',
      async load({ store, parseData, renderMarkdown, generateDigest, watcher }) {
        const loadSingleDoc = async (id: RepoDocId) => {
          const def = REPO_DOCS[id];
          const rawSource = readRepoDocSource(id);
          const { title, markdown } = prepareRepoDocForSite(rawSource, {
            repoFile: def.repoFile,
          });
          const rawMarkdown = prepareRepoDocForRaw(rawSource, {
            repoFile: def.repoFile,
          });
          const data = await parseData({
            id,
            data: {
              docId: id,
              slug: def.slug,
              locale: def.locale,
              title: title || def.slug,
              description: def.description,
              eyebrow: def.eyebrow,
              repoFile: def.repoFile,
              sourceUrl: getRepoGithubBlobUrl(def.repoFile),
              sitePath: def.sitePath,
              rawPath: def.rawPath,
              relatedDocPath: def.relatedDocPath,
              relatedDocLabel: def.relatedDocLabel,
              showAiPrompt: def.showAiPrompt,
              rawMarkdown,
            },
          });
          const rendered = await renderMarkdown(markdown);
          store.set({
            id,
            data,
            body: markdown,
            rendered,
            digest: generateDigest(rawSource),
          });
        };

        const ids = Object.keys(REPO_DOCS) as RepoDocId[];
        for (const id of ids) {
          await loadSingleDoc(id);
        }

        if (watcher) {
          const watchedFiles = new Map<string, RepoDocId>(
            ids.map((id) => [getRepoFileAbsolutePath(REPO_DOCS[id].repoFile), id]),
          );
          for (const absPath of watchedFiles.keys()) {
            watcher.add(absPath);
          }
          watcher.on('change', async (changedPath) => {
            const matchedId = watchedFiles.get(changedPath);
            if (matchedId) {
              await loadSingleDoc(matchedId);
            }
          });
        }
      },
    },
  }),
};
