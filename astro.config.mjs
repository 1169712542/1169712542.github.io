import { defineConfig } from 'astro/config';

// A single Enter in a paragraph is a visible line break. Keep code and raw HTML intact.
function paragraphBreaks() {
  return function visit(node) {
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      if (child.type !== 'text' || !child.value.includes('\n')) {
        visit(child);
        return [child];
      }
      return child.value.split('\n').flatMap((value, index) => [
        ...(index ? [{ type: 'break' }] : []),
        ...(value ? [{ type: 'text', value }] : []),
      ]);
    });
  };
}

export default defineConfig({
  markdown: { remarkPlugins: [paragraphBreaks] },
  build: {
    format: 'file',
  },
});
