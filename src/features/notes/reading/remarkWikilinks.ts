/**
 * A remark plugin for the Reading mode: turns `[[wikilinks]]`, `![[embeds]]` and `#tags` in text
 * into link / image nodes with private URL schemes (`wikilink:`, `wikiembed:`, `tag:`), which the
 * reading view renders itself. Code is never touched (it is not a text node).
 */
import type { Image, Link, Parent, PhrasingContent, Root, Text } from 'mdast';
import { visit } from 'unist-util-visit';

const PATTERN =
  /(!?)\[\[([^[\]\n]+?)\]\]|(?<=^|[\s([{,;>])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

export const WIKILINK_SCHEME = 'wikilink:';
export const EMBED_SCHEME = 'wikiembed:';
export const TAG_SCHEME = 'tag:';

export function parseWikiInner(inner: string): {
  target: string;
  heading: string | null;
  alias: string | null;
} {
  const cleaned = inner.replace(/\\\|/g, '|');
  const pipe = cleaned.indexOf('|');
  const left = pipe < 0 ? cleaned : cleaned.slice(0, pipe);
  const alias = pipe < 0 ? null : cleaned.slice(pipe + 1).trim() || null;
  const hash = left.indexOf('#');
  const target = (hash < 0 ? left : left.slice(0, hash)).trim().replace(/\.md$/i, '');
  const heading = hash < 0 ? null : left.slice(hash + 1).trim() || null;
  return { target, heading, alias };
}

function split(value: string): PhrasingContent[] | null {
  const out: PhrasingContent[] = [];
  let last = 0;
  for (const match of value.matchAll(PATTERN)) {
    if (match.index > last) out.push({ type: 'text', value: value.slice(last, match.index) });
    if (match[2] !== undefined) {
      const { target, heading, alias } = parseWikiInner(match[2]);
      if (match[1] === '!') {
        const image: Image = {
          type: 'image',
          url: `${EMBED_SCHEME}${encodeURIComponent(target)}`,
          alt: alias ?? target,
        };
        out.push(image);
      } else {
        const label = alias ?? (heading ? `${target} › ${heading}` : target);
        const link: Link = {
          type: 'link',
          url: `${WIKILINK_SCHEME}${encodeURIComponent(target)}`,
          title: heading,
          children: [{ type: 'text', value: label }],
        };
        out.push(link);
      }
    } else if (match[3] !== undefined) {
      out.push({
        type: 'link',
        url: `${TAG_SCHEME}${encodeURIComponent(match[3])}`,
        children: [{ type: 'text', value: `#${match[3]}` }],
      });
    }
    last = match.index + match[0].length;
  }
  if (out.length === 0) return null;
  if (last < value.length) out.push({ type: 'text', value: value.slice(last) });
  return out;
}

export function remarkWikilinks() {
  return (tree: Root): void => {
    visit(tree, 'text', (node: Text, index: number | undefined, parent: Parent | undefined) => {
      if (parent === undefined || index === undefined || parent.type === 'link') return undefined;
      const replacement = split(node.value);
      if (!replacement) return undefined;
      parent.children.splice(index, 1, ...replacement);
      return index + replacement.length;
    });
  };
}
