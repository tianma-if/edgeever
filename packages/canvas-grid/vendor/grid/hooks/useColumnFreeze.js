import { useState } from 'react';
import { DEFAULT_FREEZE_COLUMN_STATE } from '../configs';
import { RegionType } from '../interface';
import { canFreezeColumnCount, inRange } from '../utils';
export const useColumnFreeze = (coordInstance, scrollState) => {
    const [columnFreezeState, setColumnFreezeState] = useState(DEFAULT_FREEZE_COLUMN_STATE);
    const onColumnFreezeStart = (mouseState) => {
        const { type } = mouseState;
        if (type !== RegionType.ColumnFreezeHandler)
            return;
        const { freezeColumnCount } = coordInstance;
        setColumnFreezeState({
            sourceIndex: freezeColumnCount - 1,
            targetIndex: freezeColumnCount - 1,
            isFreezing: true,
        });
    };
    const onColumnFreezeMove = (mouseState) => {
        const { sourceIndex, isFreezing } = columnFreezeState;
        if (!isFreezing)
            return;
        const { scrollLeft } = scrollState;
        const { columnIndex, x } = mouseState;
        const { columnCount } = coordInstance;
        const columnWidth = coordInstance.getColumnWidth(columnIndex);
        const columnOffsetX = coordInstance.getColumnRelativeOffset(columnIndex, scrollLeft);
        const targetIndex = inRange(x, columnOffsetX, columnOffsetX + columnWidth / 2)
            ? columnIndex - 1
            : columnIndex;
        setColumnFreezeState({
            sourceIndex,
            targetIndex: Math.min(targetIndex, columnCount - 1),
            isFreezing: true,
        });
    };
    const onColumnFreezeEnd = (callbackFn, onFreezeFailed) => {
        const { targetIndex, isFreezing } = columnFreezeState;
        if (!isFreezing)
            return;
        setColumnFreezeState(() => DEFAULT_FREEZE_COLUMN_STATE);
        const columnCount = Math.max(targetIndex + 1, 0);
        if (!canFreezeColumnCount(columnCount, {
            containerWidth: coordInstance.containerWidth,
            columnInitSize: coordInstance.columnInitSize,
            columnCount: coordInstance.columnCount,
            getColumnWidth: (index) => coordInstance.getColumnWidth(index),
        })) {
            onFreezeFailed?.();
            return;
        }
        callbackFn?.(columnCount);
    };
    return {
        columnFreezeState,
        onColumnFreezeStart,
        onColumnFreezeMove,
        onColumnFreezeEnd,
    };
};
