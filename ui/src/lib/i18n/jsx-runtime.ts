// Every component is compiled against this JSX runtime (`jsxImportSource` in
// tsconfig.json). Results, the catalog and saved teams hold Chinese game text,
// and it can surface in any label, so it is translated here, on its way to the page.
import * as react from 'react/jsx-runtime'
import { localizeProps } from './game'

export type { JSX } from 'react/jsx-runtime'
export const Fragment = react.Fragment

export const jsx: typeof react.jsx = (type, props, key) => react.jsx(type, localizeProps(props), key)
export const jsxs: typeof react.jsxs = (type, props, key) => react.jsxs(type, localizeProps(props), key)
