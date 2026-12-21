import { RowControlType } from '../interface';
export const getRowControlExtraWidth = (theme, rowControlPaddingX) => {
    if (!rowControlPaddingX)
        return 0;
    return Math.max(rowControlPaddingX - (theme.iconSizeMD - theme.iconSizeXS) / 2, 0);
};
export const getRowControlLayoutWidth = (width, theme, rowControlPaddingX) => {
    return Math.max(width - getRowControlExtraWidth(theme, rowControlPaddingX) * 2, 0);
};
export const getRowControlOffsetX = (width, theme, rowControlPaddingX, rowControlCount, rowControlIndex) => {
    const leadingExtraWidth = getRowControlExtraWidth(theme, rowControlPaddingX);
    const layoutWidth = getRowControlLayoutWidth(width, theme, rowControlPaddingX);
    return leadingExtraWidth + (layoutWidth / (rowControlCount || 1)) * (rowControlIndex + 0.5);
};
// The comment badge is drawn in place of the expand icon, so it has to sit in
// the expand control's slot. Hardcoding a slot index breaks as soon as a control
// is missing — there is no drag handle without `view|update` (a base share, or a
// read-only collaborator), and the badge then lands on top of the first cell.
export const getCommentCountOffsetX = (width, theme, rowControlPaddingX, rowControls) => {
    const expandIndex = rowControls.findIndex(({ type }) => type === RowControlType.Expand);
    if (expandIndex === -1)
        return null;
    return getRowControlOffsetX(width, theme, rowControlPaddingX, rowControls.length, expandIndex);
};
export const getRowControlCheckboxOffsetX = ({ width, theme, rowControls, rowControlPaddingX, }) => {
    if (!rowControlPaddingX)
        return width / 2;
    const checkboxIndex = rowControls.findIndex((item) => item.type === RowControlType.Checkbox);
    if (checkboxIndex < 0)
        return width / 2;
    return getRowControlOffsetX(width, theme, rowControlPaddingX, rowControls.length, checkboxIndex);
};
