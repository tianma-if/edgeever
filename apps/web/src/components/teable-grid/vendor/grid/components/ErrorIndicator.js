import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/* eslint-disable jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */
import { AlertCircle, RefreshCcw, X } from '@/components/teable-grid/shims/teable-icons';
import { Button, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/teable-grid/shims/teable-ui-lib';
import { useTranslation } from '@/components/teable-grid/shims/teable-hooks';
export const ErrorIndicator = (props) => {
    const { cellErrors, coordInstance, scrollState, real2RowIndex } = props;
    const { t } = useTranslation();
    if (!cellErrors.length)
        return null;
    const { scrollLeft, scrollTop } = scrollState;
    const { rowInitSize, freezeColumnCount, freezeRegionWidth, containerWidth, containerHeight } = coordInstance;
    return (_jsx(TooltipProvider, { delayDuration: 100, children: _jsx("div", { className: "pointer-events-none absolute start-0 top-0", children: cellErrors.map(({ cellItem, errorMsg, onRetry, onDismiss }) => {
                const [columnIndex, realRowIndex] = cellItem;
                if (realRowIndex >= coordInstance.pureRowCount)
                    return null;
                const rowIndex = real2RowIndex(realRowIndex);
                if (rowIndex == null)
                    return null;
                const rowHeight = coordInstance.getRowHeight(rowIndex);
                const rowOffset = coordInstance.getRowOffset(rowIndex);
                const columnWidth = coordInstance.getColumnWidth(columnIndex);
                const columnOffset = coordInstance.getColumnRelativeOffset(columnIndex, scrollLeft);
                const y = rowOffset - scrollTop;
                const isFreeze = columnIndex < freezeColumnCount;
                const isColumnVisible = isFreeze ||
                    (columnOffset + columnWidth - 24 >= freezeRegionWidth &&
                        columnOffset <= containerWidth);
                const isRowVisible = y >= rowInitSize - 4 && y <= containerHeight - rowInitSize + 4;
                if (!isColumnVisible || !isRowVisible)
                    return null;
                const key = `error-${columnIndex}-${realRowIndex}`;
                return (_jsx("div", { className: "absolute", style: {
                        left: columnOffset,
                        top: rowOffset - scrollTop,
                        width: columnWidth,
                        height: rowHeight,
                    }, children: _jsxs(Tooltip, { children: [_jsx(TooltipTrigger, { asChild: true, children: _jsx("div", { className: "pointer-events-auto absolute end-1 top-1 cursor-pointer", children: _jsx("div", { className: "relative flex size-6 items-center justify-center rounded-full bg-red-100 dark:bg-red-900/30", children: _jsx(AlertCircle, { className: "size-4 text-red-500" }) }) }) }), _jsx(TooltipContent, { side: "bottom", align: "end", className: "pointer-events-auto max-w-[280px]", children: _jsxs("div", { className: "space-y-2", children: [_jsx("p", { className: "text-sm font-medium", children: t('aiError.title') }), _jsx("p", { className: "break-words text-xs text-muted-foreground", children: errorMsg }), _jsxs("div", { className: "flex gap-2 pt-1", children: [onRetry && (_jsxs(Button, { size: "xs", variant: "ghost", className: "h-6 text-xs", onClick: (e) => {
                                                        e.stopPropagation();
                                                        onRetry();
                                                    }, children: [_jsx(RefreshCcw, { className: "me-1 size-3" }), t('aiError.retry')] })), onDismiss && (_jsxs(Button, { size: "xs", variant: "ghost", className: "h-6 text-xs", onClick: (e) => {
                                                        e.stopPropagation();
                                                        onDismiss();
                                                    }, children: [_jsx(X, { className: "me-1 size-3" }), t('aiError.dismiss')] }))] })] }) })] }) }, key));
            }) }) }));
};
