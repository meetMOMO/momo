import type { ReactElement, ReactNode } from 'react';

// One page of the app without a phone: as much of React as it takes to run the page's own code. What is inside the
// parts it is made of does not run. Use it with `vi.mock('react', …)`.
type Cell = { value?: any; deps?: unknown[]; end?: () => void };
let page: { cells: Cell[]; at: number; effects: (() => void)[]; draw: () => void };
const cell = () => (page.cells[page.at++] ??= {});
function renewed(mine: Cell, deps?: unknown[]) {
  const same = mine.deps && deps?.every((dep, i) => Object.is(dep, mine.deps![i]));
  mine.deps = deps ?? [];
  return !same;
}
export const hooks = {
  useState(first: any) {
    const mine = cell();
    const { draw } = page;
    if (!('value' in mine)) mine.value = typeof first === 'function' ? first() : first;
    const set = (next: any) => {
      mine.value = typeof next === 'function' ? next(mine.value) : next;
      draw();
    };
    return [mine.value, set];
  },
  useRef: (first: any) => (cell().value ??= { current: first }),
  useMemo(make: () => any, deps: unknown[]) {
    const mine = cell();
    if (renewed(mine, deps)) mine.value = make();
    return mine.value;
  },
  useCallback: (run: any, deps: unknown[]) => hooks.useMemo(() => run, deps),
  useEffect(run: () => any, deps?: unknown[]) {
    const mine = cell();
    if (!renewed(mine, deps)) return;
    page.effects.push(() => {
      mine.end?.();
      mine.end = run();
    });
  },
  useSyncExternalStore(subscribe: (draw: () => void) => () => void, get: () => any) {
    const { draw } = page;
    hooks.useEffect(() => subscribe(draw), [subscribe]);
    return get();
  }
};
export function show(Page: () => ReactNode) {
  let shown: ReactNode;
  let drawing = false;
  let again = false;
  const mine: typeof page = { cells: [], at: 0, effects: [], draw };
  function draw() {
    again = true;
    if (drawing) return;
    drawing = true;
    while (again) {
      again = false;
      page = mine;
      mine.at = 0;
      shown = Page();
      for (const effect of mine.effects.splice(0)) effect();
    }
    drawing = false;
  }
  draw();
  return {
    // Every part of this kind that the page shows now.
    all(kind: unknown) {
      const found: ReactElement<any>[] = [];
      const look = (node: any): void => {
        if (Array.isArray(node)) return node.forEach(look);
        if (!node?.props) return;
        if (node.type === kind) found.push(node);
        // What stands above a list belongs to the page too.
        look(node.props.ListHeaderComponent);
        look(node.props.children);
      };
      look(shown);
      return found;
    },
    close: () => mine.cells.forEach(({ end }) => end?.())
  };
}
