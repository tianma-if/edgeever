import type { APIRoute } from "astro";
import { getEntry } from "astro:content";

export const GET: APIRoute = async () => {
  const entry = await getEntry("repo_docs", "plugin-marketplace-policy-en");
  if (!entry) {
    return new Response("Not found", { status: 404 });
  }
  return new Response(entry.data.rawMarkdown, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
    },
  });
};
