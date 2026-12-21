import type { IGridTheme } from '../configs';
import type { ICellItem, IColumnLoading, IScrollState } from '../interface';
import type { CoordinateManager } from '../managers';
export interface ILoadingIndicatorProps {
    cellLoadings: ICellItem[];
    columnLoadings: IColumnLoading[];
    coordInstance: CoordinateManager;
    theme: IGridTheme;
    scrollState: IScrollState;
    real2RowIndex: (index: number) => number;
}
export declare const LoadingIndicator: (props: ILoadingIndicatorProps) => import("react").JSX.Element | null;
