import type { ICellError, IScrollState } from '../interface';
import type { CoordinateManager } from '../managers';
export interface IErrorIndicatorProps {
    cellErrors: ICellError[];
    coordInstance: CoordinateManager;
    scrollState: IScrollState;
    real2RowIndex: (index: number) => number;
}
export declare const ErrorIndicator: (props: IErrorIndicatorProps) => import("react").JSX.Element | null;
