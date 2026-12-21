import type { IGridTheme } from '../configs';
import { type IRowControlItem } from '../interface';
export declare const getRowControlExtraWidth: (theme: IGridTheme, rowControlPaddingX: number | undefined) => number;
export declare const getRowControlLayoutWidth: (width: number, theme: IGridTheme, rowControlPaddingX: number | undefined) => number;
export declare const getRowControlOffsetX: (width: number, theme: IGridTheme, rowControlPaddingX: number | undefined, rowControlCount: number, rowControlIndex: number) => number;
export declare const getCommentCountOffsetX: (width: number, theme: IGridTheme, rowControlPaddingX: number | undefined, rowControls: IRowControlItem[]) => number | null;
export declare const getRowControlCheckboxOffsetX: ({ width, theme, rowControls, rowControlPaddingX, }: {
    width: number;
    theme: IGridTheme;
    rowControls: IRowControlItem[];
    rowControlPaddingX?: number;
}) => number;
