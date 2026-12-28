declare module "pagedjs" {
  export type PagedFlow = {
    total: number;
    performance: number;
    pages: unknown[];
  };

  export class Handler {
    constructor(chunker?: unknown, polisher?: unknown, caller?: unknown);
  }

  export function registerHandlers(...handlers: Array<typeof Handler>): void;

  export class Previewer {
    preview(
      content?: DocumentFragment | Element | string,
      stylesheets?: Array<string | Record<string, string>>,
      renderTo?: Element
    ): Promise<PagedFlow>;
  }
}
