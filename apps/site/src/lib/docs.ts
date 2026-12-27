import { getCollection } from "astro:content";
export const docs = (await getCollection("docs")).sort((a, b) => a.data.order - b.data.order);
