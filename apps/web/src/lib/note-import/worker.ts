import { NoteImportSession } from "@edgeever/shared/note-import";
import type { ImportFile, ImportSourceFormat, ImportNote, ImportOptions, ImportResource } from "@edgeever/shared/note-import/types";
import { BrowserImportIndex } from "./browser-index";

const scope = globalThis as unknown as { onmessage: ((event: MessageEvent) => void) | null; postMessage: (value: unknown, transfer?: Transferable[]) => void };
let session: NoteImportSession | undefined;
let spreadsheet: import("./spreadsheet-session").SpreadsheetSession | undefined;
let abort = new AbortController();
let queue = Promise.resolve();
async function closeSession() {
  await session?.close();
  await spreadsheet?.close();
  session = undefined;
  spreadsheet = undefined;
}
scope.onmessage = ({ data }) => {
  if (data.method === "abort") { abort.abort(); return; }
  queue = queue.then(async () => {
    try {
      let result: unknown;
      switch (data.method) {
        case "scan": {
          abort = new AbortController();
          await closeSession();
          const args = data.args as { id: string; format: ImportSourceFormat; files: ImportFile[]; options?: ImportOptions & { selectedSheets?: string[] } };
          const index = new BrowserImportIndex(args.id);
          const progress = (path: string) => scope.postMessage({ progress: path });
          if (args.format === "yuque") {
            const { scanYuque } = await import("./yuque");
            try {
              const scan = await scanYuque(args.files, index, args.id, args.options?.selectedSheets ?? [], abort.signal, progress);
              session = scan.session;
              result = scan.summary;
            } catch {
              abort.signal.throwIfAborted();
              throw new Error("invalidLakebook");
            }
          } else if (args.format === "spreadsheet") {
            const { SpreadsheetSession } = await import("./spreadsheet-session");
            spreadsheet = new SpreadsheetSession(args.files, index, args.id);
            result = await spreadsheet.scan(abort.signal, progress);
          } else {
            session = new NoteImportSession(args.format, args.files, index, args.id, args.options);
            result = await session.scan(abort.signal, progress);
          }
          break;
        }
        case "configureSheet": result = await spreadsheet!.configure(data.args); break;
        case "reset": await session?.finishReading(); abort = new AbortController(); break;
        case "finish": await session?.finishReading(); break;
        case "note": result = spreadsheet ? await spreadsheet.readNote(data.args) : await session!.readNote(data.args as string, abort.signal); break;
        case "part": {
          const { resource, start, end } = data.args as { resource: ImportResource; start: number; end: number };
          result = await session!.readResourcePart(resource, start, end, abort.signal); break;
        }
        case "release": await session?.releaseNote(data.args as ImportNote); break;
        case "close": await closeSession(); break;
      }
      scope.postMessage({ requestId: data.requestId, result }, result instanceof Uint8Array ? [result.buffer] : []);
    } catch (error) {
      scope.postMessage({ requestId: data.requestId, error: { message: error instanceof Error ? error.message : String(error), name: error instanceof Error ? error.name : "Error" } });
    }
  });
};
