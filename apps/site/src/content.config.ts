import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

export const collections = {
  docs: defineCollection({
    loader: glob({ pattern: "*.mdx", base: "src/content/docs" }),
    schema: z.object({ order: z.number(), title: z.string(), description: z.string() }),
  }),
};
