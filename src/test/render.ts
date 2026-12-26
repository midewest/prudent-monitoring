import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** Runs the async parts of a page first, since this renderer can't wait for them. */
async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!node || typeof node !== "object" || !("props" in node)) return node;
  const element = node as ReactElement<{ children?: ReactNode }>;
  if (typeof element.type === "function" && element.type.constructor.name === "AsyncFunction") {
    return resolve(await (element.type as (props: unknown) => Promise<ReactNode>)(element.props));
  }
  if (element.props.children === undefined) return element;
  return { ...element, props: { ...element.props, children: await resolve(element.props.children) } } as ReactElement;
}

export const markup = async (page: ReactElement | Promise<ReactElement>) => renderToStaticMarkup(await resolve(await page));

/** What a page says, without its markup. */
export const words = async (page: ReactElement | Promise<ReactElement>) =>
  (await markup(page)).replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
