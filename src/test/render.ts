import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** Runs the async parts of a page first, since this renderer can't wait for them. */
async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!node || typeof node !== "object" || !("props" in node)) return node;
  const element = node as ReactElement<Record<string, ReactNode>>;
  if (typeof element.type === "function" && element.type.constructor.name === "AsyncFunction") {
    return resolve(await (element.type as (props: unknown) => Promise<ReactNode>)(element.props));
  }
  // Any prop can hold part of the page, not only children. Anything else comes back as it was.
  const props = await Promise.all(Object.entries(element.props).map(async ([name, value]) => [name, await resolve(value)]));
  return { ...element, props: Object.fromEntries(props) } as ReactElement;
}

export const markup = async (page: ReactElement | Promise<ReactElement>) => renderToStaticMarkup(await resolve(await page));

/** What a page says, without its markup. */
export const words = async (page: ReactElement | Promise<ReactElement>) =>
  (await markup(page)).replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
