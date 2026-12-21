import type { ICellItem, IRectangle } from '../../interface';
export interface IGlobalImageManager {
    setWindow(newWindow: IRectangle, freezeCols: number): void;
    loadOrGetImage(url: string, col: number, row: number): HTMLImageElement | ImageBitmap | undefined;
    /** Whether loading `url` has failed, as opposed to still being in flight. */
    hasFailed(url: string): boolean;
    setCallback(imageLoaded: (locations: ICellItem[]) => void): void;
}
export declare class ImageManager implements IGlobalImageManager {
    private imageLoaded;
    private loadedLocations;
    private visibleWindow;
    private freezeColumnCount;
    private readonly isInWindow;
    private cache;
    setCallback(imageLoaded: (locations: ICellItem[]) => void): void;
    private readonly sendLoaded;
    private readonly clearOutOfWindow;
    setWindow(newWindow: IRectangle, freezeColumnCount: number): void;
    private loadImage;
    hasFailed(url: string): boolean;
    loadOrGetImage(url: string, col: number, row: number): HTMLImageElement | ImageBitmap | undefined;
}
