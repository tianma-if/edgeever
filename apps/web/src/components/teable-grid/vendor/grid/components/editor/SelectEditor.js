import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Check } from '@/components/teable-grid/shims/teable-icons';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, } from '@/components/teable-grid/shims/teable-ui-lib';
import { noop } from 'lodash';
import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { useIsTouchDevice } from '@/components/teable-grid/shims/teable-hooks';
import { useTranslation } from "react-i18next";
const SelectEditorBase = (props, ref) => {
    const { t } = useTranslation();
    const { cell, isEditing, style, onChange, setEditing, theme } = props;
    const { data, isMultiple, choiceSorted = [], choiceMap = {} } = cell;
    const [values, setValues] = useState(data);
    const inputRef = useRef(null);
    const { cellOptionBg, cellOptionTextColor } = theme;
    // Under a finger the list opens without its search field taking focus (and the
    // keyboard with it); the field is there to be tapped.
    const isTouchDevice = useIsTouchDevice();
    useImperativeHandle(ref, () => ({
        focus: () => {
            if (!isTouchDevice)
                inputRef.current?.focus();
        },
        setValue: (data) => setValues(data),
        saveValue: noop,
    }));
    const onSelect = (v, id) => {
        const existIndex = values.findIndex((item) => {
            if (typeof item === 'string')
                return item === v;
            return id ? item.id === id : item.title === v;
        });
        const newCellValue = existIndex > -1
            ? values.filter((_, index) => index !== existIndex)
            : [...values, id ? { id, title: v } : v];
        if (!isMultiple) {
            const value = newCellValue.length ? newCellValue[newCellValue.length - 1] : null;
            setTimeout(() => setEditing?.(false));
            setValues(value ? [value] : []);
            return onChange?.(value);
        }
        const value = newCellValue.length ? newCellValue : null;
        setValues(value || []);
        return onChange?.(value);
    };
    return (_jsxs(Command, { className: "rounded-sm border p-2 shadow-sm", style: style, children: [_jsx(CommandInput, { ref: inputRef, placeholder: cell.searchPlaceholder ?? t("structuredTable.multiSelectSearch") }), _jsxs(CommandList, { children: [_jsx(CommandEmpty, { children: t("structuredTable.noOptions") }), _jsx(CommandGroup, { "aria-valuetext": "name", children: isEditing &&
                            choiceSorted.map(({ name, id, description }) => (_jsxs(CommandItem, { className: "justify-between", value: id, keywords: description ? [name, description] : [name], onSelect: () => onSelect(name, id), children: [_jsx("div", { className: "max-w-full truncate whitespace-nowrap rounded-[6px] px-2 text-[12px]", style: {
                                            backgroundColor: (choiceMap?.[id] ?? choiceMap?.[name])?.backgroundColor ?? cellOptionBg,
                                            color: (choiceMap?.[id] ?? choiceMap?.[name])?.color ?? cellOptionTextColor,
                                        }, children: name }), description && _jsx("span", { className: "min-w-0 flex-1 truncate text-xs text-muted-foreground", children: description }), values?.some(item => typeof item === "string" ? item === name : item.id === id) && _jsx(Check, { className: 'ms-2 size-4' })] }, id))) })] })] }));
};
export const SelectEditor = forwardRef(SelectEditorBase);
