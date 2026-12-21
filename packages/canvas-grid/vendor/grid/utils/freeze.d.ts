export declare const MIN_FREEZE_SCROLLABLE_WIDTH = 240;
export interface IFreezeColumnLimitOptions {
    containerWidth: number;
    columnInitSize: number;
    columnCount: number;
    getColumnWidth: (index: number) => number;
    minScrollableWidth?: number;
}
export declare const getMaxFreezeColumnCount: ({ containerWidth, columnInitSize, columnCount, getColumnWidth, minScrollableWidth, }: IFreezeColumnLimitOptions) => number;
export declare const canFreezeColumnCount: (freezeColumnCount: number, options: IFreezeColumnLimitOptions) => boolean;
