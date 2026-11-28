import { twMerge, type ClassNameValue } from 'tailwind-merge';

/** Join class names, dropping falsy values; later classes win over conflicting earlier ones. */
export const cn = (...classes: ClassNameValue[]) => twMerge(classes);
