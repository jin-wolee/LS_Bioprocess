// For the unit tests of the page (src/**/*.test.ts), as fixture.ts is: a component read as the elements and texts it draws, without a DOM. Every function component is called, so a test that reads one
// with a context replaces `useContext` of preact/hooks, and a component that holds state is not read this way.

export interface TreeNode {
  tag: string;
  props: Record<string, unknown>;
  kids: Tree;
}
export type Tree = (TreeNode | string)[];

export const expand = (x: unknown): Tree => {
  if (Array.isArray(x)) return x.flatMap(expand);
  if (x === null || x === undefined || typeof x === "boolean") return [];
  if (typeof x !== "object") return [String(x)];
  const v = x as { type: unknown; props: Record<string, unknown> };
  if (typeof v.type === "function") return expand((v.type as (props: unknown) => unknown)(v.props));
  return [{ tag: String(v.type), props: v.props, kids: expand(v.props.children) }];
};

/** The elements that pass a test, in the order of the page, at any depth. */
export const all = (tree: Tree, test: (n: TreeNode) => boolean): TreeNode[] => tree.flatMap((n) => (typeof n === "string" ? [] : [...(test(n) ? [n] : []), ...all(n.kids, test)]));

/** The elements that carry an attribute. */
export const having = (tree: Tree, attribute: string): TreeNode[] => all(tree, (n) => n.props[attribute] !== undefined);

export const textOf = (n: TreeNode | string): string => (typeof n === "string" ? n : n.kids.map(textOf).join(""));
