import { Colors } from '@/components/teable-grid/shims/teable-core';
import type { ISelectFieldOptions } from '@/components/teable-grid/shims/teable-core';
interface ISelectColorPair {
    color: string;
    backgroundColor: string;
}
export interface ISelectFieldDisplayChoice extends ISelectColorPair {
    id: string;
    name: string;
}
type ISelectTheme = 'light' | 'dark';
type ISelectColorMap = Record<ISelectTheme, Partial<Record<Colors, ISelectColorPair>>>;
export declare const selectColorMap: ISelectColorMap;
export declare const getSelectColorPairs: (color: Colors, theme?: string) => ISelectColorPair;
export declare const getDisplayChoiceMap: (choices?: ISelectFieldOptions["choices"], theme?: string) => Record<string, ISelectFieldDisplayChoice>;
export {};
