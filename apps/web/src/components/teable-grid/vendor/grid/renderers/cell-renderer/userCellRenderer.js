import { LRUCache } from 'lru-cache';
import { isAppUserId } from '@/components/teable-grid/shims/teable-hooks';
import { GRID_DEFAULT } from '../../configs';
import { GridInnerIcon } from '../../managers';
import { isPointInsideRectangle } from '../../utils';
import { drawAvatar, drawRect, drawSingleLineText } from '../base-renderer';
import { CellRegionType, CellType } from './interface';
const ITEM_HEIGHT = 24;
const ITEM_HORIZONTAL_GAP = 6;
const ITEM_PADDING_LEFT = 2;
const CELL_VERTICAL_PADDING = 4;
var IUserRegionType;
(function (IUserRegionType) {
    IUserRegionType["DeleteBtn"] = "DeleteBtn";
    IUserRegionType["Chip"] = "Chip";
})(IUserRegionType || (IUserRegionType = {}));
const positionCache = new LRUCache({
    max: 10,
});
const { cellHorizontalPadding, cellVerticalPaddingSM, maxRowCount } = GRID_DEFAULT;
const getCacheKey = (width, userSets) => {
    return `${String(width)}-${userSets.map((u) => u.id).join(',')}`;
};
const getVisibleRows = (isActive, drawAreaHeight) => {
    if (isActive)
        return Infinity;
    return Math.max(1, Math.floor((drawAreaHeight - ITEM_HEIGHT) / (ITEM_HEIGHT + cellVerticalPaddingSM)) + 1);
};
const clipInactiveCell = (ctx, x, y, width, height, isActive) => {
    if (isActive)
        return;
    ctx.rect(x, y, width, height);
    ctx.clip();
};
const getDeleteRegionResult = (positions, hoverX, adjustedY, data, shouldCalculate) => {
    for (const pos of positions) {
        if (pos.type !== IUserRegionType.DeleteBtn)
            continue;
        const { x, y, width, height } = pos;
        if (isPointInsideRectangle([hoverX, adjustedY], [x, y], [x + width, y + height])) {
            if (!shouldCalculate)
                return { type: CellRegionType.Update, data: null };
            const result = data.filter((_, index) => index !== pos.index);
            return {
                type: CellRegionType.Update,
                data: result.length ? result : null,
            };
        }
    }
    return null;
};
const getChipRegionResult = (positions, hoverX, adjustedY, scrollTop, data) => {
    for (const pos of positions) {
        if (pos.type !== IUserRegionType.Chip)
            continue;
        const { x, y, width, height } = pos;
        if (isPointInsideRectangle([hoverX, adjustedY], [x, y], [x + width, y + height])) {
            return {
                type: CellRegionType.Hover,
                data: { x, y: y - scrollTop, width, height, user: data[pos.index] },
            };
        }
    }
    return null;
};
const drawUserAvatar = (ctx, props, avatar) => {
    const { theme, spriteManager, imageManager, columnIndex, rowIndex } = props;
    const { iconSizeSM, fontSizeSM, fontFamily, avatarBg, avatarTextColor } = theme;
    const { appUserAvatarBg, staticWhite } = theme;
    const { x, y, name, isAppUser, stroke, avatarUrl } = avatar;
    const img = avatarUrl ? imageManager.loadOrGetImage(avatarUrl, columnIndex, rowIndex) : undefined;
    drawAvatar(ctx, {
        x,
        y,
        width: iconSizeSM,
        height: iconSizeSM,
        fill: isAppUser ? appUserAvatarBg : avatarBg,
        stroke,
        // App users without a picture get the App icon below instead of an initial.
        defaultText: isAppUser ? '' : name,
        textColor: avatarTextColor,
        fontSize: fontSizeSM,
        fontFamily,
        img,
    });
    if (!isAppUser || img)
        return;
    const iconSize = Math.round(iconSizeSM * 0.6);
    spriteManager.drawSprite(ctx, {
        sprite: GridInnerIcon.AppUser,
        x: x + (iconSizeSM - iconSize) / 2,
        y: y + (iconSizeSM - iconSize) / 2,
        size: iconSize,
        theme,
        colors: [staticWhite, appUserAvatarBg],
    });
};
export const userCellRenderer = {
    type: CellType.User,
    needsHover: false,
    needsHoverPosition: false,
    needsHoverPositionWhenActive: true,
    measure: (cell, props) => {
        const { data: userSets, readonly } = cell;
        const { ctx, theme, width, height } = props;
        const { fontSizeXS, iconSizeSM, cellOptionTextColor, fontFamily } = theme;
        if (!userSets.length)
            return { width, height, totalHeight: height };
        const drawArea = {
            x: cellHorizontalPadding,
            y: CELL_VERTICAL_PADDING,
            width: width - 2 * cellHorizontalPadding,
            height: height - CELL_VERTICAL_PADDING,
        };
        let lineCount = 1;
        let x = drawArea.x;
        let y = drawArea.y;
        const deleteBtnWidth = !readonly ? fontSizeXS : 0;
        const fixedWidthWithoutText = ITEM_PADDING_LEFT +
            iconSizeSM +
            ITEM_HORIZONTAL_GAP +
            (deleteBtnWidth ? ITEM_HORIZONTAL_GAP + deleteBtnWidth : 0) +
            cellHorizontalPadding;
        const maxTextWidth = Math.max(0, drawArea.width - fixedWidthWithoutText);
        const rightEdgeOfDrawArea = drawArea.x + drawArea.width;
        const lineHeight = ITEM_HEIGHT + cellVerticalPaddingSM;
        const cacheKey = getCacheKey(width, userSets);
        const positions = [];
        for (let i = 0; i < userSets.length; i++) {
            const user = userSets[i];
            const text = user.name;
            ctx.font = `${fontSizeXS}px ${fontFamily}`;
            const { width: displayWidth } = drawSingleLineText(ctx, {
                text,
                fill: cellOptionTextColor,
                maxWidth: maxTextWidth,
                needRender: false,
                fontSize: fontSizeXS,
            });
            const textWidth = displayWidth;
            const chipWidth = Math.min(fixedWidthWithoutText + textWidth, drawArea.width);
            if (x !== drawArea.x && x + chipWidth > rightEdgeOfDrawArea) {
                lineCount++;
                x = drawArea.x;
                y += lineHeight;
            }
            const rectX = x;
            const rectY = y;
            positions.push({
                type: IUserRegionType.Chip,
                index: i,
                x: rectX,
                y: rectY,
                width: chipWidth,
                height: ITEM_HEIGHT,
            });
            if (!readonly) {
                const deleteX = rectX + chipWidth - cellHorizontalPadding - fontSizeXS;
                positions.push({
                    type: IUserRegionType.DeleteBtn,
                    index: i,
                    x: deleteX,
                    y: rectY + (ITEM_HEIGHT - fontSizeXS) / 2,
                    width: fontSizeXS,
                    height: fontSizeXS,
                });
            }
            x += chipWidth + 8;
        }
        positionCache.set(cacheKey, positions);
        const totalHeight = CELL_VERTICAL_PADDING + lineCount * lineHeight;
        const displayRowCount = Math.min(maxRowCount, lineCount);
        return {
            width,
            height: Math.max(height, CELL_VERTICAL_PADDING + displayRowCount * lineHeight),
            totalHeight,
        };
    },
    draw: (cell, props) => {
        const { ctx, rect, theme, spriteManager, isActive } = props;
        const { data: userSets, readonly } = cell;
        const { x: _x, y: _y, width, height } = rect;
        const { fontSizeXS, fontFamily, iconSizeSM, cellOptionBg, cellOptionTextColor, appUserChipBg } = theme;
        if (!userSets.length)
            return;
        const drawArea = {
            x: _x + cellHorizontalPadding,
            y: _y + CELL_VERTICAL_PADDING,
            width: width - 2 * cellHorizontalPadding,
            height: height - 2 * CELL_VERTICAL_PADDING,
        };
        const rows = getVisibleRows(!!isActive, drawArea.height);
        const editable = !readonly && !!isActive;
        const deleteBtnWidth = editable ? fontSizeXS : 0;
        const fixedWidthWithoutText = ITEM_PADDING_LEFT +
            iconSizeSM +
            ITEM_HORIZONTAL_GAP +
            (deleteBtnWidth ? ITEM_HORIZONTAL_GAP + deleteBtnWidth : 0) +
            cellHorizontalPadding;
        const maxTextWidth = Math.max(0, drawArea.width - fixedWidthWithoutText);
        ctx.save();
        ctx.beginPath();
        clipInactiveCell(ctx, _x, _y, width, height, !!isActive);
        ctx.font = `${fontSizeXS}px ${fontFamily}`;
        let row = 1;
        let x = drawArea.x;
        let y = drawArea.y;
        for (const user of userSets) {
            const { id, name: text, avatarUrl } = user;
            const isAppUser = isAppUserId(id);
            const chipBg = (isAppUser && appUserChipBg) || cellOptionBg;
            const { width: displayWidth, text: displayText } = drawSingleLineText(ctx, {
                text,
                fill: cellOptionTextColor,
                maxWidth: maxTextWidth,
                needRender: false,
                fontSize: fontSizeXS,
            });
            const textWidth = displayWidth;
            const chipWidth = Math.min(fixedWidthWithoutText + textWidth, drawArea.width);
            if (x !== drawArea.x && x + chipWidth > drawArea.x + drawArea.width && row < rows) {
                row++;
                y += ITEM_HEIGHT + cellVerticalPaddingSM;
                x = drawArea.x;
            }
            const rectX = x;
            const rectY = y;
            drawRect(ctx, {
                x: rectX,
                y: rectY,
                width: chipWidth,
                height: ITEM_HEIGHT,
                radius: ITEM_HEIGHT / 2,
                fill: chipBg,
            });
            drawSingleLineText(ctx, {
                text: displayText,
                x: rectX + ITEM_PADDING_LEFT + iconSizeSM + ITEM_HORIZONTAL_GAP,
                y: rectY + (ITEM_HEIGHT - fontSizeXS) / 2 + 0.5,
                fill: cellOptionTextColor,
                // The width this text was actually given, not the cell-wide budget it
                // was truncated against: the chip was sized to `textWidth`, and RTL text
                // anchors to the far side of whatever width it is handed — passing the
                // budget here would park an Arabic name outside its own chip.
                maxWidth: textWidth,
            });
            if (editable) {
                spriteManager.drawSprite(ctx, {
                    sprite: GridInnerIcon.Close,
                    x: rectX + chipWidth - cellHorizontalPadding - fontSizeXS,
                    y: rectY + (ITEM_HEIGHT - fontSizeXS) / 2,
                    size: fontSizeXS,
                    theme,
                    colors: [cellOptionTextColor, cellOptionTextColor],
                });
            }
            drawUserAvatar(ctx, props, {
                x: rectX + ITEM_PADDING_LEFT,
                y: rectY + (ITEM_HEIGHT - iconSizeSM) / 2,
                name: text,
                isAppUser,
                stroke: chipBg,
                avatarUrl,
            });
            x += chipWidth + 8;
            if (x > drawArea.x + drawArea.width && row >= rows)
                break;
        }
        ctx.restore();
    },
    checkRegion: (cell, props, shouldCalculate) => {
        const { data, readonly } = cell;
        const { width, isActive, hoverCellPosition, activeCellBound } = props;
        const [hoverX, hoverY] = hoverCellPosition;
        const cacheKey = getCacheKey(width, data);
        const positions = positionCache.get(cacheKey);
        if (!positions)
            return { type: CellRegionType.Blank };
        const editable = !readonly && isActive && activeCellBound;
        const scrollTop = activeCellBound?.scrollTop ?? 0;
        const adjustedY = scrollTop + hoverY;
        if (editable) {
            const deleteRegion = getDeleteRegionResult(positions, hoverX, adjustedY, data, shouldCalculate);
            if (deleteRegion)
                return deleteRegion;
        }
        const chipRegion = getChipRegionResult(positions, hoverX, adjustedY, scrollTop, data);
        if (chipRegion)
            return chipRegion;
        return { type: CellRegionType.Blank };
    },
    onClick: (cell, props, callback) => {
        const cellRegion = userCellRenderer.checkRegion?.(cell, props, true);
        if (!cellRegion)
            return;
        if (cellRegion.type === CellRegionType.Update) {
            return callback(cellRegion);
        }
    },
};
